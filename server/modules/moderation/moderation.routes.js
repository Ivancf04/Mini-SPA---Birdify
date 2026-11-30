import { z } from "zod";
import { Router } from "express";
import { asyncHandler } from "../../lib/asyncHandler.js";
import { notFound } from "../../lib/httpError.js";
import { validate } from "../../middleware/validate.js";

const listModerationQuerySchema = z.object({
  status: z.enum(["flagged", "pending", "rejected", "approved", "all"]).default("flagged"),
  limit: z.coerce.number().int().min(1).max(100).default(40),
});

const patchModerationBodySchema = z.object({
  verdict: z.enum(["approved", "flagged", "rejected"]),
  notes: z.string().trim().max(500).optional().default(""),
});

const idParamSchema = z.object({
  id: z.string().uuid(),
});

export function createModerationRepository(adminClient) {
  async function listQueue({ status = "flagged", limit = 40 } = {}) {
    let query = adminClient
      .from("sightings")
      .select(
        "id, description, latitude, longitude, photo_url, sighting_date, created_at, validation_status, ai_confidence, validated_at, source, birds(id, common_name, scientific_name), users!sightings_user_id_fkey(id, username, fullname), sighting_validations(id, model_version, species_score, anomaly_score, text_score, verdict, details, reviewed_by, review_notes, created_at)"
      )
      .order("created_at", { ascending: false })
      .limit(limit);

    if (status !== "all") {
      query = query.eq("validation_status", status);
    }

    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  }

  async function applyHumanReview({ sightingId, reviewerId, verdict, notes }) {
    const { data: updated, error: updateErr } = await adminClient
      .from("sightings")
      .update({
        validation_status: verdict,
        validated_at: new Date().toISOString(),
      })
      .eq("id", sightingId)
      .select("id, validation_status, ai_confidence, validated_at")
      .maybeSingle();

    if (updateErr) throw updateErr;
    if (!updated) return null;

    await adminClient.from("sighting_validations").insert({
      sighting_id: sightingId,
      model_version: "human-moderator-v1",
      verdict,
      reviewed_by: reviewerId,
      review_notes: notes || null,
      details: { source: "human_review", notes: notes || "" },
    });

    return updated;
  }

  return { listQueue, applyHumanReview };
}

export function createModerationRouter({ moderationRepo, requireAuth, requireRole }) {
  const router = Router();
  const onlyModerators = [requireAuth, requireRole(["admin", "moderator"])];

  router.get(
    "/moderation/sightings",
    ...onlyModerators,
    validate({ query: listModerationQuerySchema }),
    asyncHandler(async (req, res) => {
      const items = await moderationRepo.listQueue(req.validatedQuery);
      res.status(200).json({ ok: true, count: items.length, items });
    })
  );

  router.patch(
    "/moderation/sightings/:id",
    ...onlyModerators,
    validate({ params: idParamSchema, body: patchModerationBodySchema }),
    asyncHandler(async (req, res) => {
      const updated = await moderationRepo.applyHumanReview({
        sightingId: req.params.id,
        reviewerId: req.user.id,
        verdict: req.body.verdict,
        notes: req.body.notes,
      });

      if (!updated) {
        throw notFound("SIGHTING_NOT_FOUND", "No se encontró el avistamiento a moderar.");
      }

      res.status(200).json({
        ok: true,
        message: `Estado actualizado a '${updated.validation_status}'.`,
        sighting: updated,
      });
    })
  );

  return router;
}

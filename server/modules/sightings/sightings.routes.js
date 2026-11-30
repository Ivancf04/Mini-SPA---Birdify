import { z } from "zod";
import { Router } from "express";
import { asyncHandler } from "../../lib/asyncHandler.js";
import { badRequest, HttpError } from "../../lib/httpError.js";
import { validate } from "../../middleware/validate.js";

const listSightingsQuerySchema = z.object({
  bird_id: z.string().uuid().optional(),
  mine: z.enum(["true", "false"]).optional().default("false"),
  source: z.enum(["mobile", "seed", "pwa", "all"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(80),
});

const createSightingBodySchema = z
  .object({
    clientRequestId: z.string().trim().min(4).max(128).optional(),
    bird_id: z.string().uuid().optional(),
    birdName: z.string().trim().max(120).optional(),
    location: z.string().trim().max(200).optional(),
    category: z.string().trim().max(60).optional(),
    date: z.string().trim().optional(),
    sighting_date: z.string().trim().optional(),
    notes: z.string().trim().max(2000).optional(),
    description: z.string().trim().max(2000).optional(),
    latitude: z.number().min(-90).max(90).nullable().optional(),
    longitude: z.number().min(-180).max(180).nullable().optional(),
    photo_url: z.string().url().max(1000).nullable().optional(),
    is_location_private: z.boolean().optional().default(false),
    simulateError: z.coerce.number().optional(),
  })
  .refine((v) => Boolean(v.bird_id || (v.birdName && v.birdName.trim())), {
    message: "Debe especificarse bird_id o birdName de una especie del catálogo.",
    path: ["bird_id"],
  });

function formatSighting(s, viewerUserId = null) {
  const isOwner = Boolean(viewerUserId && s.user_id === viewerUserId);
  const hideCoords = Boolean(s.is_location_private && !isOwner);
  return {
    id: s.id,
    serverId: s.id,
    clientRequestId: s.client_request_id || null,
    bird_id: s.bird_id,
    user_id: s.user_id,
    birdName: s.birds?.common_name || "Especie registrada",
    scientificName: s.birds?.scientific_name || null,
    birdImageUrl: s.birds?.image_url || null,
    description: s.description || "",
    notes: s.description || "",
    location:
      s.location ||
      (s.description ? s.description.split("\n")[0].replace(/^\[.*?\]\s*/, "") : "Ubicación registrada"),
    category: s.category || "General",
    date: s.sighting_date ? s.sighting_date.split("T")[0] : "",
    sighting_date: s.sighting_date,
    created_at: s.created_at,
    latitude: hideCoords ? null : s.latitude,
    longitude: hideCoords ? null : s.longitude,
    is_location_private: Boolean(s.is_location_private),
    photo_url: s.photo_url,
    validation_status: s.validation_status,
    ai_confidence: s.ai_confidence,
    validated_at: s.validated_at,
    source: s.source,
    reactionsCount: Number(s.reactions?.[0]?.count ?? s.reactions_count ?? 0),
    commentsCount: Number(s.comments?.[0]?.count ?? s.comments_count ?? 0),
    user: s.users || null,
    bird: s.birds || null,
  };
}

export function createSightingsService({ sightingsRepo, pushDispatcher }) {
  const recentRequests = new Map();

  async function listSightings({ query, viewerUser }) {
    const mineOnly = query.mine === "true" && viewerUser?.id;
    const rows = await sightingsRepo.list({
      status: mineOnly ? "all" : "approved",
      birdId: query.bird_id || null,
      userId: mineOnly ? viewerUser.id : null,
      source: query.source || null,
      limit: query.limit,
    });

    const seenKeys = new Set();
    const uniqueRows = [];
    for (const r of rows) {
      const dayKey = r.sighting_date ? String(r.sighting_date).slice(0, 10) : "";
      const compositeKey = `${r.user_id}|${r.bird_id}|${dayKey}|${(r.description || "").trim()}`;
      if (seenKeys.has(r.id) || seenKeys.has(compositeKey)) continue;
      seenKeys.add(r.id);
      seenKeys.add(compositeKey);
      uniqueRows.push(r);
    }

    return uniqueRows.map((r) => formatSighting(r, viewerUser?.id));
  }

  async function createSighting({ user, accessToken, payload, headerRequestId }) {
    const clientRequestId = payload.clientRequestId || headerRequestId;
    if (!clientRequestId || typeof clientRequestId !== "string") {
      throw badRequest(
        "CLIENT_REQUEST_ID_REQUIRED",
        "El campo clientRequestId es obligatorio para garantizar idempotencia."
      );
    }

    if (recentRequests.has(clientRequestId)) {
      return {
        idempotent: true,
        clientRequestId,
        sighting: formatSighting(recentRequests.get(clientRequestId), user.id),
      };
    }

    const existing = await sightingsRepo.findByClientRequestId(clientRequestId);
    if (existing) {
      recentRequests.set(clientRequestId, existing);
      return {
        idempotent: true,
        clientRequestId,
        sighting: formatSighting(existing, user.id),
      };
    }

    const bird = await sightingsRepo.findBirdByNameOrId({
      birdId: payload.bird_id,
      birdName: payload.birdName,
    });
    if (!bird) {
      throw badRequest(
        "BIRD_NOT_IN_CATALOG",
        `No se encontró la especie "${payload.birdName || payload.bird_id}" en el catálogo oficial de Birdify.`
      );
    }

    const rawDate = payload.sighting_date || payload.date;
    const resolvedDate = rawDate ? new Date(rawDate).toISOString() : new Date().toISOString();

    let resolvedDescription = payload.description;
    if (!resolvedDescription) {
      const parts = [];
      if (payload.category) parts.push(`[${payload.category}]`);
      if (payload.location) parts.push(`@ ${payload.location}`);
      if (payload.notes) parts.push(`- ${payload.notes}`);
      resolvedDescription = parts.join(" ") || null;
    }

    const insertRow = {
      client_request_id: clientRequestId,
      user_id: user.id,
      bird_id: bird.id,
      description: resolvedDescription,
      latitude: typeof payload.latitude === "number" ? payload.latitude : null,
      longitude: typeof payload.longitude === "number" ? payload.longitude : null,
      photo_url: payload.photo_url || null,
      sighting_date: resolvedDate,
      is_location_private: Boolean(payload.is_location_private),
      source: "pwa",
    };

    const { data: inserted, error } = await sightingsRepo.insertWithUserRls(accessToken, insertRow);
    if (error) {
      if (error.code === "23505") {
        const concurrent = await sightingsRepo.findByClientRequestId(clientRequestId);
        return {
          idempotent: true,
          clientRequestId,
          sighting: concurrent ? formatSighting(concurrent, user.id) : null,
        };
      }
      throw error;
    }

    if (recentRequests.size >= 500) {
      recentRequests.delete(recentRequests.keys().next().value);
    }
    recentRequests.set(clientRequestId, inserted);

    const pushStats = pushDispatcher
      ? await pushDispatcher.broadcastSighting({
          sightingId: inserted.id,
          birdName: bird.common_name,
          location: payload.location || "",
          clientRequestId,
        })
      : { pushDispatched: false, recipientsCount: 0, pushDelivered: 0, deadSubscriptionsCleaned: 0 };

    return {
      idempotent: false,
      clientRequestId,
      sighting: formatSighting(inserted, user.id),
      ...pushStats,
    };
  }

  async function deleteSighting({ user, accessToken, id, clientRequestId }) {
    if (!id && !clientRequestId) {
      throw badRequest("DELETE_TARGET_REQUIRED", "Proporciona el id o clientRequestId a eliminar.");
    }
    const deletedCount = await sightingsRepo.deleteOwned(accessToken, {
      id,
      clientRequestId,
      userId: user.id,
    });
    if (clientRequestId) recentRequests.delete(clientRequestId);
    return { deletedCount };
  }

  return { listSightings, createSighting, deleteSighting };
}

export function createSightingsRouter({ sightingsService, optionalAuth, requireAuth }) {
  const router = Router();

  router.get(
    "/sightings",
    optionalAuth,
    validate({ query: listSightingsQuerySchema }),
    asyncHandler(async (req, res) => {
      const sightings = await sightingsService.listSightings({
        query: req.validatedQuery,
        viewerUser: req.user,
      });
      res.status(200).json({ ok: true, count: sightings.length, sightings });
    })
  );

  router.post(
    "/sightings",
    requireAuth,
    validate({ body: createSightingBodySchema }),
    asyncHandler(async (req, res) => {
      const simError = req.headers["x-simulate-error"] || req.body.simulateError;
      if (simError) {
        const status = Number(simError) || 500;
        throw new HttpError(status, "SIMULATED_ERROR", `Error simulado HTTP ${status}.`);
      }

      const result = await sightingsService.createSighting({
        user: req.user,
        accessToken: req.accessToken,
        payload: req.body,
        headerRequestId: req.headers["x-client-request-id"],
      });

      if (result.idempotent) {
        return res.status(200).json({
          ok: true,
          status: "already_processed",
          ...result,
          message: "Avistamiento ya registrado previamente (idempotente).",
        });
      }

      return res.status(201).json({
        ok: true,
        status: "created",
        ...result,
        message: "Avistamiento registrado y encolado para validación IA.",
        serverTimestamp: new Date().toISOString(),
      });
    })
  );

  router.delete(
    "/sightings/:id",
    requireAuth,
    asyncHandler(async (req, res) => {
      const result = await sightingsService.deleteSighting({
        user: req.user,
        accessToken: req.accessToken,
        id: req.params.id,
      });
      res.status(200).json({ ok: true, ...result });
    })
  );

  router.delete(
    "/sightings",
    requireAuth,
    asyncHandler(async (req, res) => {
      const clientRequestId = req.query?.clientRequestId || req.body?.clientRequestId;
      const result = await sightingsService.deleteSighting({
        user: req.user,
        accessToken: req.accessToken,
        clientRequestId,
      });
      res.status(200).json({ ok: true, ...result });
    })
  );

  return router;
}

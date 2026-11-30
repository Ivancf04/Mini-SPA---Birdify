import { z } from "zod";
import { Router } from "express";
import { asyncHandler } from "../../lib/asyncHandler.js";
import { validate } from "../../middleware/validate.js";
import { parseBboxParam } from "../stats/stats.routes.js";

const publicBirdsQuerySchema = z.object({
  search: z.string().trim().max(80).optional().default(""),
  season: z.string().trim().max(40).optional().default(""),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});

const publicSightingsQuerySchema = z.object({
  bird_id: z.string().uuid().optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  bbox: z.string().optional(),
  cursor: z.string().datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export function createPublicDataRepository(adminClient) {
  async function listApprovedSightings({ birdId, from, to, bbox, cursor, limit = 50 }) {
    let query = adminClient
      .from("sightings")
      .select(
        "id, bird_id, sighting_date, latitude, longitude, is_location_private, ai_confidence, description, photo_url, birds(common_name, scientific_name, family_name)"
      )
      .eq("validation_status", "approved")
      .order("sighting_date", { ascending: false })
      .limit(limit + 1);

    if (birdId) query = query.eq("bird_id", birdId);
    if (from) query = query.gte("sighting_date", from);
    if (to) query = query.lte("sighting_date", to);
    if (cursor) query = query.lt("sighting_date", cursor);
    if (bbox && bbox.length === 4) {
      query = query
        .eq("is_location_private", false)
        .gte("longitude", bbox[0])
        .lte("longitude", bbox[2])
        .gte("latitude", bbox[1])
        .lte("latitude", bbox[3]);
    }

    const { data, error } = await query;
    if (error) throw error;

    const rows = data || [];
    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor = hasMore ? slice[slice.length - 1].sighting_date : null;

    return {
      items: slice.map((r) => ({
        id: r.id,
        bird_id: r.bird_id,
        common_name: r.birds?.common_name || null,
        scientific_name: r.birds?.scientific_name || null,
        family_name: r.birds?.family_name || null,
        sighting_date: r.sighting_date,
        latitude: r.is_location_private ? null : r.latitude,
        longitude: r.is_location_private ? null : r.longitude,
        ai_confidence: r.ai_confidence,
        description: r.description,
        photo_url: r.photo_url,
      })),
      nextCursor,
      hasMore,
    };
  }

  return { listApprovedSightings };
}

export function createPublicApiRouter({
  birdsService,
  statsRepo,
  publicDataRepo,
  requireApiKey,
}) {
  const router = Router();

  router.use("/data", requireApiKey);

  router.get(
    "/data/birds",
    validate({ query: publicBirdsQuerySchema }),
    asyncHandler(async (req, res) => {
      const result = await birdsService.listCatalog(req.validatedQuery);
      res.status(200).json({ ok: true, ...result });
    })
  );

  router.get(
    "/data/sightings",
    validate({ query: publicSightingsQuerySchema }),
    asyncHandler(async (req, res) => {
      const q = req.validatedQuery;
      const result = await publicDataRepo.listApprovedSightings({
        birdId: q.bird_id,
        from: q.from,
        to: q.to,
        bbox: parseBboxParam(q.bbox),
        cursor: q.cursor,
        limit: q.limit,
      });

      res.status(200).json({
        ok: true,
        count: result.items.length,
        nextCursor: result.nextCursor,
        hasMore: result.hasMore,
        sightings: result.items,
      });
    })
  );

  router.get(
    "/data/stats/species",
    validate({ query: publicSightingsQuerySchema }),
    asyncHandler(async (req, res) => {
      const q = req.validatedQuery;
      const species = await statsRepo.getTopSpecies({
        limit: q.limit,
        from: q.from,
        to: q.to,
        bbox: parseBboxParam(q.bbox),
      });
      res.status(200).json({ ok: true, count: species.length, species });
    })
  );

  router.get(
    "/data/stats/diversity",
    validate({ query: publicSightingsQuerySchema }),
    asyncHandler(async (req, res) => {
      const q = req.validatedQuery;
      const diversity = await statsRepo.getDiversityIndex({
        from: q.from,
        to: q.to,
        bbox: parseBboxParam(q.bbox),
      });
      res.status(200).json({ ok: true, diversity });
    })
  );

  return router;
}

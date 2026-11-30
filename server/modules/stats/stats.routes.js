import { z } from "zod";
import { Router } from "express";
import { asyncHandler } from "../../lib/asyncHandler.js";
import { validate } from "../../middleware/validate.js";

export function parseBboxParam(raw) {
  if (!raw || typeof raw !== "string") return undefined;
  const nums = raw.split(",").map((n) => Number(n.trim()));
  if (nums.length !== 4 || nums.some((n) => Number.isNaN(n))) return undefined;
  return nums;
}

const filterQuerySchema = z.object({
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  bird_id: z.string().uuid().optional(),
  bbox: z.string().optional(),
  granularity: z.enum(["day", "week", "month"]).optional().default("month"),
  days: z.coerce.number().int().min(7).max(365).optional().default(30),
});

function csvEscape(val) {
  if (val === null || val === undefined) return "";
  const str = String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function createStatsRouter({ statsRepo, requireAuth, loadPlan, requireFeature }) {
  const router = Router();

  // Plan Gratuito: resumen general, top 5 especies, actividad 30d y mapa aproximado (~1 km)
  router.get(
    "/stats/basic",
    validate({ query: filterQuerySchema }),
    asyncHandler(async (req, res) => {
      const q = req.validatedQuery;
      const bbox = parseBboxParam(q.bbox);
      const [summary, topSpecies, dailyActivity, geoPoints] = await Promise.all([
        statsRepo.getBasicStats({ from: q.from, to: q.to }),
        statsRepo.getTopSpecies({ limit: 5, from: q.from, to: q.to, bbox }),
        statsRepo.getDailyActivity(q.days),
        statsRepo.getSightingsGeo({
          precision: 2,
          from: q.from,
          to: q.to,
          birdId: q.bird_id,
          bbox,
          limit: 250,
        }),
      ]);

      res.status(200).json({
        ok: true,
        tier: "free",
        summary,
        topSpecies,
        dailyActivity,
        geoPoints,
      });
    })
  );

  // Plan Premium: panorama profundo (diversidad ecológica, rarezas, comunidad, calidad IA)
  router.get(
    "/stats/advanced/overview",
    requireAuth,
    loadPlan,
    requireFeature("advanced_stats"),
    validate({ query: filterQuerySchema }),
    asyncHandler(async (req, res) => {
      const q = req.validatedQuery;
      const bbox = parseBboxParam(q.bbox);

      const [topSpecies, diversity, rareAndFirst, observers, validationQuality] = await Promise.all([
        statsRepo.getTopSpecies({ limit: 25, from: q.from, to: q.to, bbox }),
        statsRepo.getDiversityIndex({ from: q.from, to: q.to, bbox }),
        statsRepo.getRareAndFirstSightings({ from: q.from, to: q.to, limit: 8 }),
        statsRepo.getObserverEngagement({ from: q.from, to: q.to, limit: 10 }),
        statsRepo.getValidationQuality({ from: q.from, to: q.to }),
      ]);

      res.status(200).json({
        ok: true,
        tier: "premium",
        topSpecies,
        diversity,
        rareAndFirst,
        observers,
        validationQuality,
      });
    })
  );

  // Plan Premium: evolución temporal por especie
  router.get(
    "/stats/advanced/timeseries",
    requireAuth,
    loadPlan,
    requireFeature("advanced_stats"),
    validate({ query: filterQuerySchema }),
    asyncHandler(async (req, res) => {
      const q = req.validatedQuery;
      const series = await statsRepo.getSpeciesTimeseries({
        birdId: q.bird_id,
        from: q.from,
        to: q.to,
        granularity: q.granularity,
      });

      res.status(200).json({ ok: true, granularity: q.granularity, series });
    })
  );

  // Plan Premium: estacionalidad (mes x especie), patrón horario y densidad geográfica exacta
  router.get(
    "/stats/advanced/patterns",
    requireAuth,
    loadPlan,
    requireFeature("advanced_stats"),
    validate({ query: filterQuerySchema }),
    asyncHandler(async (req, res) => {
      const q = req.validatedQuery;
      const bbox = parseBboxParam(q.bbox);

      const [seasonality, hourlyPattern, geoDensity, exactGeoPoints] = await Promise.all([
        statsRepo.getSeasonality({ from: q.from, to: q.to }),
        statsRepo.getHourlyPattern({ from: q.from, to: q.to, birdId: q.bird_id }),
        statsRepo.getGeoDensity({ cellSize: 0.12, from: q.from, to: q.to, birdId: q.bird_id }),
        statsRepo.getSightingsGeo({
          precision: 6,
          from: q.from,
          to: q.to,
          birdId: q.bird_id,
          bbox,
          limit: 600,
        }),
      ]);

      res.status(200).json({
        ok: true,
        seasonality,
        hourlyPattern,
        geoDensity,
        exactGeoPoints,
      });
    })
  );

  // Plan Premium: exportación CSV limpia (sin ubicaciones privadas)
  router.get(
    "/stats/export.csv",
    requireAuth,
    loadPlan,
    requireFeature("export_csv"),
    validate({ query: filterQuerySchema }),
    asyncHandler(async (req, res) => {
      const q = req.validatedQuery;
      const rows = await statsRepo.getExportRows({
        from: q.from,
        to: q.to,
        birdId: q.bird_id,
      });

      const header = [
        "sighting_id",
        "sighting_date",
        "common_name",
        "scientific_name",
        "observer_username",
        "latitude",
        "longitude",
        "ai_confidence",
        "source",
        "description",
      ].join(",");

      const lines = rows.map((r) =>
        [
          csvEscape(r.id),
          csvEscape(r.sighting_date),
          csvEscape(r.birds?.common_name),
          csvEscape(r.birds?.scientific_name),
          csvEscape(r.users?.username),
          csvEscape(r.is_location_private ? "" : r.latitude),
          csvEscape(r.is_location_private ? "" : r.longitude),
          csvEscape(r.ai_confidence),
          csvEscape(r.source),
          csvEscape(r.description),
        ].join(",")
      );

      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="birdify-sightings-${new Date().toISOString().slice(0, 10)}.csv"`
      );
      res.status(200).send(`\uFEFF${[header, ...lines].join("\r\n")}`);
    })
  );

  return router;
}

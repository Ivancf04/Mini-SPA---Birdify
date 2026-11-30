import { z } from "zod";
import { Router } from "express";
import { asyncHandler } from "../../lib/asyncHandler.js";
import { notFound } from "../../lib/httpError.js";
import { validate } from "../../middleware/validate.js";

const listQuerySchema = z.object({
  search: z.string().trim().max(80).optional().default(""),
  season: z.string().trim().max(40).optional().default(""),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(24),
});

const idParamSchema = z.object({
  id: z.string().uuid("El identificador de ave debe ser un UUID válido."),
});

function toSummaryBird(bird) {
  const shortDesc = bird.description
    ? bird.description.length > 140
      ? `${bird.description.slice(0, 140).trim()}…`
      : bird.description
    : "";

  return {
    id: bird.id,
    common_name: bird.common_name,
    scientific_name: bird.scientific_name,
    season: bird.season || "Todo el año",
    family_name: bird.family_name || null,
    conservation_status: bird.conservation_status || null,
    image_url: bird.image_url || null,
    inat_taxon_id: bird.inat_taxon_id || null,
    summary_description: shortDesc,
  };
}

export function createBirdsService({ birdsRepo }) {
  async function listCatalog(query) {
    const result = await birdsRepo.list(query);
    return {
      ...result,
      items: result.items.map(toSummaryBird),
    };
  }

  async function getBirdDetail(id, { canViewDetailed = false } = {}) {
    const bird = await birdsRepo.findById(id);
    if (!bird) {
      throw notFound("BIRD_NOT_FOUND", "La especie solicitada no existe en el catálogo.");
    }

    const base = toSummaryBird(bird);
    if (!canViewDetailed) {
      return {
        ...base,
        premiumLocked: true,
        detailed: null,
      };
    }

    const recentSightings = await birdsRepo.findApprovedSightingsForBird(bird.id, 12);
    return {
      ...base,
      premiumLocked: false,
      detailed: {
        full_description: bird.description || "",
        habitat_info: bird.habitat_info || "Información de hábitat en proceso de curación.",
        ideal_zones: bird.ideal_zones || "Baja California Sur y corredores costeros.",
        season: bird.season || "Todo el año",
        recent_sightings: recentSightings,
      },
    };
  }

  return { listCatalog, getBirdDetail };
}

export function createBirdsRouter({ birdsService, optionalAuth, loadPlan }) {
  const router = Router();

  router.get(
    "/birds",
    validate({ query: listQuerySchema }),
    asyncHandler(async (req, res) => {
      const result = await birdsService.listCatalog(req.validatedQuery);
      res.status(200).json({ ok: true, ...result });
    })
  );

  router.get(
    "/birds/:id",
    optionalAuth,
    loadPlan,
    validate({ params: idParamSchema }),
    asyncHandler(async (req, res) => {
      const canViewDetailed = Boolean(req.plan?.features?.detailed_bird);
      const bird = await birdsService.getBirdDetail(req.params.id, { canViewDetailed });
      res.status(200).json({ ok: true, bird });
    })
  );

  return router;
}

import { Router } from "express";
import { asyncHandler } from "../../lib/asyncHandler.js";

export function createHealthRouter({ env, adminClient, pushDispatcher }) {
  const router = Router();

  router.get("/", (_req, res) => {
    res.status(200).json({
      ok: true,
      service: "Birdify API Gateway",
      version: "1.0.0",
      status: "healthy",
      endpoints: {
        health: "/api/v1/health",
        publicConfig: "/api/v1/public-config",
        me: "/api/v1/me",
        birds: "/api/v1/birds",
        sightings: "/api/v1/sightings",
        statsBasic: "/api/v1/stats/basic",
        statsAdvanced: "/api/v1/stats/advanced/overview",
        plans: "/api/v1/plans",
        checkout: "/api/v1/subscriptions/checkout",
        apiKeys: "/api/v1/api-keys",
        moderation: "/api/v1/moderation/sightings",
        publicDataApi: "/api/v1/data/sightings",
      },
      timestamp: new Date().toISOString(),
    });
  });

  router.get(
    "/health",
    asyncHandler(async (_req, res) => {
      let aiService = { status: "offline", lastHeartbeat: null, modelVersion: null };

      if (adminClient) {
        const { data } = await adminClient
          .from("service_heartbeats")
          .select("status, model_version, processed_count, updated_at")
          .eq("service_name", "ai-validator")
          .maybeSingle();

        if (data) {
          const ageMs = Date.now() - new Date(data.updated_at).getTime();
          aiService = {
            status: ageMs < 90_000 ? data.status : "stale",
            lastHeartbeat: data.updated_at,
            modelVersion: data.model_version,
            processedCount: data.processed_count,
          };
        }
      }

      res.status(200).json({
        ok: true,
        status: "healthy",
        service: "Birdify API Gateway",
        timestamp: new Date().toISOString(),
        vapidConfigured: pushDispatcher ? pushDispatcher.isConfigured() : false,
        googleMapsConfigured: Boolean(env.googleMapsApiKey),
        supabaseConnected: Boolean(env.supabaseUrl && env.supabaseServiceKey),
        aiService,
      });
    })
  );

  router.get("/public-config", (_req, res) => {
    res.status(200).json({
      ok: true,
      supabaseUrl: env.supabaseUrl,
      supabasePublishableKey: env.supabasePublicKey,
      googleMapsApiKey: env.googleMapsApiKey || "",
      googleMapsMapId: env.googleMapsMapId || "",
    });
  });

  return router;
}

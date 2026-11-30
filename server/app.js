import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { loadEnv } from "./config/env.js";
import { createSupabaseFactory } from "./lib/supabase.js";
import { createPushDispatcher } from "./lib/webpush.js";
import { buildCorsMiddleware } from "./middleware/cors.js";
import { createAuthMiddlewares } from "./middleware/authenticate.js";
import { createPlanMiddlewares } from "./middleware/loadPlan.js";
import { createRoleMiddleware } from "./middleware/requireRole.js";
import { createApiKeyMiddleware } from "./middleware/apiKey.js";
import { errorHandler } from "./middleware/errorHandler.js";

import { createUsersRepository } from "./modules/users/users.repository.js";
import { createHealthRouter } from "./modules/health/health.routes.js";
import { createPaymentSimulator } from "./modules/subscriptions/paymentSimulator.js";
import { createSubscriptionsRepository } from "./modules/subscriptions/subscriptions.repository.js";
import { createSubscriptionsService } from "./modules/subscriptions/subscriptions.service.js";
import { createSubscriptionsRouter } from "./modules/subscriptions/subscriptions.routes.js";
import { createBirdsRepository } from "./modules/birds/birds.repository.js";
import { createBirdsService, createBirdsRouter } from "./modules/birds/birds.routes.js";
import { createSightingsRepository } from "./modules/sightings/sightings.repository.js";
import { createSightingsService, createSightingsRouter } from "./modules/sightings/sightings.routes.js";
import { createStatsRepository } from "./modules/stats/stats.repository.js";
import { createStatsRouter } from "./modules/stats/stats.routes.js";
import {
  createApiKeysRepository,
  createApiKeysService,
  createApiKeysRouter,
} from "./modules/apiKeys/apiKeys.routes.js";
import { createPushRouter } from "./modules/push/push.routes.js";
import {
  createModerationRepository,
  createModerationRouter,
} from "./modules/moderation/moderation.routes.js";
import {
  createPublicDataRepository,
  createPublicApiRouter,
} from "./modules/publicApi/publicApi.routes.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");

export function createApp(overrides = {}) {
  const env = overrides.env || loadEnv();
  const supabase = overrides.supabase || createSupabaseFactory(env);

  const verifyToken =
    overrides.verifyToken ||
    (async (token) => {
      const { data, error } = await supabase.public.auth.getUser(token);
      if (error || !data?.user) return null;
      return { id: data.user.id, email: data.user.email || null };
    });

  const pushDispatcher =
    overrides.pushDispatcher || createPushDispatcher(env, supabase.admin);

  const usersRepo = overrides.usersRepo || createUsersRepository(supabase.admin);
  const paymentSimulator = overrides.paymentSimulator || createPaymentSimulator();
  const subscriptionsRepo =
    overrides.subscriptionsRepo || createSubscriptionsRepository(supabase.admin);
  const subscriptionsService =
    overrides.subscriptionsService ||
    createSubscriptionsService({ subscriptionsRepo, paymentSimulator });

  const birdsRepo = overrides.birdsRepo || createBirdsRepository(supabase.admin);
  const birdsService = overrides.birdsService || createBirdsService({ birdsRepo });

  const sightingsRepo =
    overrides.sightingsRepo || createSightingsRepository(supabase.admin, supabase.forUser);
  const sightingsService =
    overrides.sightingsService || createSightingsService({ sightingsRepo, pushDispatcher });

  const statsRepo = overrides.statsRepo || createStatsRepository(supabase.admin);

  const apiKeysRepo = overrides.apiKeysRepo || createApiKeysRepository(supabase.admin);
  const apiKeysService = overrides.apiKeysService || createApiKeysService({ apiKeysRepo });

  const moderationRepo =
    overrides.moderationRepo || createModerationRepository(supabase.admin);
  const publicDataRepo =
    overrides.publicDataRepo || createPublicDataRepository(supabase.admin);

  const { optionalAuth, requireAuth } = createAuthMiddlewares({ verifyToken });
  const { loadPlan, requireFeature } = createPlanMiddlewares({ subscriptionsService });
  const requireRole = createRoleMiddleware({ usersRepo });
  const requireApiKey = createApiKeyMiddleware({ apiKeysService });

  const app = express();
  const corsMiddleware = buildCorsMiddleware(env);
  app.use(corsMiddleware);
  app.options("*", corsMiddleware);
  app.use(express.json({ limit: "1mb" }));

  const v1Router = express.Router();
  v1Router.use(createHealthRouter({ env, adminClient: overrides.adminClient ?? supabase.admin, pushDispatcher }));
  v1Router.use(
    createSubscriptionsRouter({ subscriptionsService, usersRepo, requireAuth, loadPlan })
  );
  v1Router.use(createBirdsRouter({ birdsService, optionalAuth, loadPlan }));
  v1Router.use(createSightingsRouter({ sightingsService, optionalAuth, requireAuth }));
  v1Router.use(createStatsRouter({ statsRepo, requireAuth, loadPlan, requireFeature }));
  v1Router.use(createApiKeysRouter({ apiKeysService, requireAuth, loadPlan, requireFeature }));
  v1Router.use(
    createPushRouter({ createUserClient: supabase.forUser, pushDispatcher, requireAuth })
  );
  v1Router.use(createModerationRouter({ moderationRepo, requireAuth, requireRole }));
  v1Router.use(
    createPublicApiRouter({ birdsService, statsRepo, publicDataRepo, requireApiKey })
  );

  // Primary versioned API + transitional /api alias
  app.use("/api/v1", v1Router);
  app.use("/api", v1Router);

  // Serve static PWA files in local development so single-port http://localhost:3000 works seamlessly
  if (overrides.serveStatic !== false && env.nodeEnv !== "test") {
    app.use(
      express.static(PROJECT_ROOT, {
        index: "index.html",
        dotfiles: "ignore",
      })
    );

    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api/") || req.path === "/api") {
        return next();
      }
      if (path.extname(req.path)) {
        return res.status(404).end();
      }
      return res.sendFile(path.join(PROJECT_ROOT, "index.html"));
    });
  }

  app.use((req, res) => {
    res.status(404).json({
      ok: false,
      error: {
        code: "ROUTE_NOT_FOUND",
        message: `Ruta no encontrada: ${req.method} ${req.originalUrl || req.url}`,
      },
      errorMessage: `Ruta no encontrada: ${req.method} ${req.originalUrl || req.url}`,
    });
  });

  app.use(errorHandler);
  return app;
}

export default createApp;

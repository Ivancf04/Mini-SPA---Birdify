import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { createApp } from "../server/app.js";

const BIRD_ID = "b1000000-0000-0000-0000-000000000001";
const FREE_USER = { id: "11111111-1111-4111-a111-111111111111", email: "user@birdify.app" };
const ADMIN_USER = { id: "99999999-9999-4999-a999-999999999999", email: "admin@birdify.app" };

function buildTestHarness({ quotaOverride = 2 } = {}) {
  const plans = new Map([
    [
      "free",
      {
        id: "free",
        name: "Plan Gratuito",
        price_cents: 0,
        currency: "MXN",
        billing_period: "none",
        api_daily_quota: 0,
        features: { basic_catalog: true, basic_stats: true, sightings_log: true },
      },
    ],
    [
      "premium_monthly",
      {
        id: "premium_monthly",
        name: "Premium Mensual",
        price_cents: 9900,
        currency: "MXN",
        billing_period: "month",
        api_daily_quota: quotaOverride,
        features: {
          basic_catalog: true,
          basic_stats: true,
          sightings_log: true,
          detailed_bird: true,
          advanced_stats: true,
          api_access: true,
          export_csv: true,
        },
      },
    ],
    [
      "premium_yearly",
      {
        id: "premium_yearly",
        name: "Premium Anual",
        price_cents: 80000,
        currency: "MXN",
        billing_period: "year",
        api_daily_quota: quotaOverride,
        features: {
          basic_catalog: true,
          basic_stats: true,
          sightings_log: true,
          detailed_bird: true,
          advanced_stats: true,
          api_access: true,
          export_csv: true,
        },
      },
    ],
  ]);

  const userSubs = new Map([
    [FREE_USER.id, { user_id: FREE_USER.id, plan_id: "free", status: "active" }],
  ]);

  const apiKeys = new Map();
  const keyUsage = new Map();
  const sightings = new Map();

  const testEnv = {
    nodeEnv: "test",
    port: 0,
    allowedOrigins: ["http://localhost:3000"],
    supabaseUrl: "https://example.supabase.co",
    supabasePublicKey: "sb_publishable_test",
    supabaseServiceKey: "sb_secret_test",
    hasServiceRoleKey: true,
    vapidPublicKey: "VAPID_PUB_TEST",
    vapidPrivateKey: "",
    vapidSubject: "mailto:test@birdify.app",
    hasVapid: false,
  };

  const verifyToken = async (token) => {
    if (token === "token-free") return FREE_USER;
    if (token === "token-admin") return ADMIN_USER;
    return null;
  };

  const usersRepo = {
    findById: async (id) => {
      if (id === ADMIN_USER.id) {
        return { id, email: ADMIN_USER.email, username: "admin_bcs", user_level: "admin" };
      }
      return { id, email: FREE_USER.email, username: "aves_bcs", user_level: "general" };
    },
  };

  const subscriptionsRepo = {
    listPlans: async () => Array.from(plans.values()),
    findPlanById: async (id) => plans.get(id) || null,
    findUserSubscription: async (userId) => {
      const sub = userSubs.get(userId);
      if (!sub) return null;
      return { ...sub, subscription_plans: plans.get(sub.plan_id) };
    },
    upsertSubscription: async (payload) => {
      userSubs.set(payload.user_id, payload);
      return { ...payload, subscription_plans: plans.get(payload.plan_id) };
    },
  };

  const birdsRepo = {
    list: async ({ page = 1, pageSize = 24 }) => ({
      items: [
        {
          id: BIRD_ID,
          common_name: "Colibrí de Xantus",
          scientific_name: "Basilinna xantusii",
          description: "Endémico de Baja California Sur con línea ocular blanca distintiva.",
          season: "Todo el año",
          habitat_info: "Oasis y cañones serranos.",
          ideal_zones: "Sierra de la Laguna y San José del Cabo.",
        },
      ],
      total: 1,
      page,
      pageSize,
    }),
    findById: async (id) =>
      id === BIRD_ID
        ? {
            id: BIRD_ID,
            common_name: "Colibrí de Xantus",
            scientific_name: "Basilinna xantusii",
            description: "Endémico de Baja California Sur con línea ocular blanca distintiva.",
            season: "Todo el año",
            habitat_info: "Oasis y cañones serranos.",
            ideal_zones: "Sierra de la Laguna y San José del Cabo.",
          }
        : null,
    findApprovedSightingsForBird: async () => [],
  };

  const sightingsRepo = {
    list: async () => Array.from(sightings.values()),
    findByClientRequestId: async (reqId) =>
      Array.from(sightings.values()).find((s) => s.client_request_id === reqId) || null,
    findBirdByNameOrId: async ({ birdId, birdName }) => {
      if (birdId === BIRD_ID || /xantus/i.test(birdName || "")) {
        return { id: BIRD_ID, common_name: "Colibrí de Xantus", scientific_name: "Basilinna xantusii" };
      }
      return null;
    },
    insertWithUserRls: async (_token, payload) => {
      const id = "ca000000-0000-4000-a000-000000000099";
      const record = {
        id,
        ...payload,
        validation_status: "pending",
        created_at: new Date().toISOString(),
        birds: { id: BIRD_ID, common_name: "Colibrí de Xantus", scientific_name: "Basilinna xantusii" },
      };
      sightings.set(id, record);
      return { data: record, error: null };
    },
    deleteOwned: async (_token, { id }) => (sightings.delete(id) ? 1 : 0),
  };

  const statsRepo = {
    getBasicStats: async () => ({
      total_sightings: 18,
      unique_species: 16,
      catalog_species: 21,
      active_observers: 4,
      sightings_last_30d: 18,
      avg_ai_confidence: 0.91,
    }),
    getTopSpecies: async () => [
      { bird_id: BIRD_ID, common_name: "Colibrí de Xantus", sighting_count: 5, share_pct: 27.8 },
    ],
    getDailyActivity: async () => [{ day: "2026-11-25", sighting_count: 3, species_count: 2 }],
    getSightingsGeo: async () => [],
    getSpeciesTimeseries: async () => [],
    getSeasonality: async () => [],
    getHourlyPattern: async () => [],
    getGeoDensity: async () => [],
    getDiversityIndex: async () => ({
      species_richness: 16,
      total_sightings: 18,
      shannon_wiener_h: 2.71,
      simpson_diversity: 0.93,
      pielou_evenness: 0.97,
      top_zones: [],
    }),
    getRareAndFirstSightings: async () => ({ rare_species: [], first_sightings: [] }),
    getObserverEngagement: async () => [],
    getValidationQuality: async () => ({ approved: 15, flagged: 2, rejected: 1, pending: 0 }),
    getExportRows: async () => [
      {
        id: "s1",
        sighting_date: "2026-11-25T12:00:00Z",
        latitude: 24.14,
        longitude: -110.31,
        is_location_private: true,
        ai_confidence: 0.94,
        source: "mobile",
        description: "Nido oculto",
        birds: { common_name: "Colibrí de Xantus", scientific_name: "Basilinna xantusii" },
        users: { username: "carlos_bcs" },
      },
    ],
  };

  const apiKeysRepo = {
    listByUser: async (userId) =>
      Array.from(apiKeys.values())
        .filter((k) => k.user_id === userId)
        .map((k) => ({ ...k, requestsToday: keyUsage.get(k.id) || 0 })),
    countActiveByUser: async (userId) =>
      Array.from(apiKeys.values()).filter((k) => k.user_id === userId && !k.revoked_at).length,
    insert: async (row) => {
      const created = {
        id: "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa",
        ...row,
        last_used_at: null,
        revoked_at: null,
        created_at: new Date().toISOString(),
      };
      apiKeys.set(created.key_hash, created);
      return created;
    },
    revokeOwned: async (id, userId) => {
      for (const k of apiKeys.values()) {
        if (k.id === id && k.user_id === userId && !k.revoked_at) {
          k.revoked_at = new Date().toISOString();
          return { id: k.id, revoked_at: k.revoked_at };
        }
      }
      return null;
    },
    consumeByHash: async (hash) => {
      const k = apiKeys.get(hash);
      if (!k || k.revoked_at) return { valid: false, reason: "INVALID_OR_REVOKED_KEY" };
      const sub = userSubs.get(k.user_id);
      const plan = plans.get(sub?.plan_id || "free");
      if (!plan?.features?.api_access) return { valid: false, reason: "PLAN_API_ACCESS_REQUIRED" };
      const used = keyUsage.get(k.id) || 0;
      if (used >= plan.api_daily_quota) {
        return { valid: false, reason: "DAILY_QUOTA_EXCEEDED", daily_quota: plan.api_daily_quota };
      }
      const next = used + 1;
      keyUsage.set(k.id, next);
      return {
        valid: true,
        key_id: k.id,
        user_id: k.user_id,
        plan_id: plan.id,
        daily_quota: plan.api_daily_quota,
        request_count: next,
      };
    },
  };

  const moderationRepo = {
    listQueue: async () => [],
    applyHumanReview: async ({ sightingId, verdict }) => ({
      id: sightingId,
      validation_status: verdict,
      validated_at: new Date().toISOString(),
    }),
  };

  const publicDataRepo = {
    listApprovedSightings: async () => ({
      items: [{ id: "s-pub-1", bird_id: BIRD_ID, common_name: "Colibrí de Xantus" }],
      nextCursor: null,
      hasMore: false,
    }),
  };

  return createApp({
    env: testEnv,
    supabase: { admin: null, public: null, forUser: () => null },
    adminClient: null,
    verifyToken,
    pushDispatcher: {
      isConfigured: () => true,
      publicKey: "VAPID_PUB_TEST",
      broadcastSighting: async () => ({
        pushDispatched: false,
        recipientsCount: 0,
        pushDelivered: 0,
        deadSubscriptionsCleaned: 0,
      }),
    },
    usersRepo,
    subscriptionsRepo,
    birdsRepo,
    sightingsRepo,
    statsRepo,
    apiKeysRepo,
    moderationRepo,
    publicDataRepo,
    serveStatic: false,
  });
}

test("Freemium gating: free user gets summary bird and 403 on advanced stats", async () => {
  const app = buildTestHarness();

  const birdRes = await request(app).get(`/api/v1/birds/${BIRD_ID}`);
  assert.equal(birdRes.status, 200);
  assert.equal(birdRes.body.bird.premiumLocked, true);
  assert.equal(birdRes.body.bird.detailed, null);

  const advRes = await request(app)
    .get("/api/v1/stats/advanced/overview")
    .set("Authorization", "Bearer token-free");
  assert.equal(advRes.status, 403);
  assert.equal(advRes.body.error.code, "PREMIUM_FEATURE_REQUIRED");
});

test("Anonymous sighting creation is rejected with 401; authenticated POST is idempotent", async () => {
  const app = buildTestHarness();

  const unauth = await request(app).post("/api/v1/sightings").send({
    clientRequestId: "req-unauth-1",
    birdName: "Colibrí de Xantus",
  });
  assert.equal(unauth.status, 401);

  const first = await request(app)
    .post("/api/v1/sightings")
    .set("Authorization", "Bearer token-free")
    .send({
      clientRequestId: "req-idem-001",
      birdName: "Colibrí de Xantus",
      location: "Sierra de la Laguna",
      category: "Montaña",
      date: "2026-11-25",
    });
  assert.equal(first.status, 201);
  assert.equal(first.body.sighting.validation_status, "pending");

  const duplicate = await request(app)
    .post("/api/v1/sightings")
    .set("Authorization", "Bearer token-free")
    .send({
      clientRequestId: "req-idem-001",
      birdName: "Colibrí de Xantus",
    });
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.body.idempotent, true);
});

test("Simulated checkout: declines 0002, approves 4242 ($800 yearly), unlocks Premium + API keys + quota", async () => {
  const app = buildTestHarness({ quotaOverride: 2 });

  const declined = await request(app)
    .post("/api/v1/subscriptions/checkout")
    .set("Authorization", "Bearer token-free")
    .send({
      planId: "premium_yearly",
      card: { holderName: "Ivan Cota", number: "4000000000000002", expMonth: 12, expYear: 2029, cvc: "123" },
    });
  assert.equal(declined.status, 402);
  assert.equal(declined.body.error.code, "PAYMENT_DECLINED");

  const approved = await request(app)
    .post("/api/v1/subscriptions/checkout")
    .set("Authorization", "Bearer token-free")
    .send({
      planId: "premium_yearly",
      card: { holderName: "Ivan Cota", number: "4242424242424242", expMonth: 12, expYear: 2029, cvc: "123" },
    });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.subscription.planId, "premium_yearly");
  assert.equal(approved.body.subscription.priceCents, 80000);

  // Detailed bird & CSV export unlocked immediately (privacy respected in CSV)
  const birdDetail = await request(app)
    .get(`/api/v1/birds/${BIRD_ID}`)
    .set("Authorization", "Bearer token-free");
  assert.equal(birdDetail.status, 200);
  assert.equal(birdDetail.body.bird.premiumLocked, false);
  assert.ok(birdDetail.body.bird.detailed.habitat_info.includes("Oasis"));

  const csvRes = await request(app)
    .get("/api/v1/stats/export.csv")
    .set("Authorization", "Bearer token-free");
  assert.equal(csvRes.status, 200);
  assert.ok(!csvRes.text.includes("24.14"), "Private coordinates must be masked in CSV export");

  // Create API key & consume up to daily quota (2 requests)
  const keyRes = await request(app)
    .post("/api/v1/api-keys")
    .set("Authorization", "Bearer token-free")
    .send({ name: "Tesis UABCS" });
  assert.equal(keyRes.status, 201);
  const rawKey = keyRes.body.rawKey;
  assert.ok(rawKey.startsWith("bfy_live_"));

  const data1 = await request(app).get("/api/v1/data/sightings").set("x-api-key", rawKey);
  assert.equal(data1.status, 200);
  assert.equal(data1.headers["x-ratelimit-remaining"], "1");

  const data2 = await request(app).get("/api/v1/data/sightings").set("x-api-key", rawKey);
  assert.equal(data2.status, 200);
  assert.equal(data2.headers["x-ratelimit-remaining"], "0");

  const quotaHit = await request(app).get("/api/v1/data/sightings").set("x-api-key", rawKey);
  assert.equal(quotaHit.status, 429);
  assert.equal(quotaHit.body.error.code, "DAILY_QUOTA_EXCEEDED");

  // Revoke key -> 401
  const revokeRes = await request(app)
    .delete(`/api/v1/api-keys/${keyRes.body.apiKey.id}`)
    .set("Authorization", "Bearer token-free");
  assert.equal(revokeRes.status, 200);

  const afterRevoke = await request(app).get("/api/v1/data/sightings").set("x-api-key", rawKey);
  assert.equal(afterRevoke.status, 401);
});

test("Moderation endpoint enforces admin/moderator role", async () => {
  const app = buildTestHarness();

  const forbiddenRes = await request(app)
    .patch(`/api/v1/moderation/sightings/${BIRD_ID}`)
    .set("Authorization", "Bearer token-free")
    .send({ verdict: "approved" });
  assert.equal(forbiddenRes.status, 403);

  const okRes = await request(app)
    .patch(`/api/v1/moderation/sightings/${BIRD_ID}`)
    .set("Authorization", "Bearer token-admin")
    .send({ verdict: "approved", notes: "Especie confirmada en campo" });
  assert.equal(okRes.status, 200);
  assert.equal(okRes.body.sighting.validation_status, "approved");
});

test("Service Worker v14 APP_SHELL precache paths all exist on disk", () => {
  const swSource = fs.readFileSync(path.resolve("sw.js"), "utf8");
  const blockMatch = swSource.match(/const APP_SHELL = \[([\s\S]*?)\];/);
  assert.ok(blockMatch, "APP_SHELL array must exist in sw.js");

  const entries = [...blockMatch[1].matchAll(/"\.\/([^"]*)"/g)]
    .map((m) => m[1])
    .filter(Boolean);

  assert.ok(entries.length >= 40, "APP_SHELL should list all modular assets");
  for (const relPath of entries) {
    assert.ok(fs.existsSync(path.resolve(relPath)), `Missing APP_SHELL file: ${relPath}`);
  }
});

test("Classroom PWA functions, DiagnosticView IDs, DevTools globals, and SW logs are preserved", () => {
  const diagFeature = fs.readFileSync(
    path.resolve("src/features/admin/DiagnosticFeature.js"),
    "utf8"
  );
  const requiredDiagIds = [
    "clear-theme-btn",
    "clear-search-btn",
    "clear-visits-btn",
    "refresh-sw-btn",
    "test-invalid-scope-btn",
    "refresh-cache-btn",
    "delete-cache-entry-btn",
    "diag-install-prompt-btn",
    "diag-install-guide-btn",
    "btn-toggle-planb-force",
    "btn-save-endpoint",
    "btn-ping-backend",
    "btn-diag-process-planb",
    "btn-diag-clear-server",
    "btn-diag-subscribe-push",
    "btn-diag-unsubscribe-push",
    "btn-diag-resync-push",
    "btn-diag-check-vapid",
  ];
  for (const id of requiredDiagIds) {
    assert.ok(diagFeature.includes(id), `DiagnosticFeature missing classroom control '${id}'`);
  }

  const devTools = fs.readFileSync(path.resolve("src/pwa/devToolsConsole.js"), "utf8");
  for (const fnName of [
    "window.checkSW",
    "window.listCacheEntries",
    "window.deleteCacheEntry",
    "window.promptInstall",
    "window.pwaInstall",
    "window.birdifySync",
    "window.birdifyNotifications",
    "window.birdifyPush",
  ]) {
    assert.ok(devTools.includes(fnName), `Missing classroom DevTools helper '${fnName}'`);
  }

  const sightingsSrc = fs.readFileSync(
    path.resolve("src/features/sightings/SightingsFeature.js"),
    "utf8"
  );
  assert.ok(
    !sightingsSrc.includes('id="sighting-form"'),
    "PWA must NOT render a sighting creation form (read-only mobile feed)"
  );
  assert.ok(sightingsSrc.includes("new-posts-banner"), "Mobile newPostsBanner pill preserved");
  const baseCss = fs.readFileSync(path.resolve("styles/base.css"), "utf8");
  assert.ok(
    baseCss.includes("[hidden]") && baseCss.includes("display: none !important"),
    "[hidden] attribute must override display:flex/grid components like .new-posts-banner"
  );
  assert.ok(sightingsSrc.includes("coordenadas.lat"), "Geolocation must use { lat, lng }");
  assert.ok(sightingsSrc.includes("contenedor-alternativa"), "Geolocation fallback container preserved");

  const swSrc = fs.readFileSync(path.resolve("sw.js"), "utf8");
  assert.ok(swSrc.includes("[sw.js] service worker corriendo"), "SW classroom boot logs preserved");
  assert.ok(swSrc.includes('console.log("[SW] sync"'), "SW Background Sync log preserved");
  assert.ok(swSrc.includes("BIRDIFY_NOTIFICATION_CLICK"), "SW notification click message preserved");
});

test("Google Maps public-config endpoint and privacy-safe coordinate normalizer work cleanly", async () => {
  const { normalizeMapPoints } = await import("../src/services/googleMapsService.js");
  const app = buildTestHarness();
  const cfgRes = await request(app).get("/api/v1/public-config");
  assert.equal(cfgRes.status, 200);
  assert.equal(typeof cfgRes.body.googleMapsApiKey, "string");

  const pts = normalizeMapPoints([
    { id: "1", latitude: 24.1426, longitude: -110.3128, is_location_private: false, birdName: "Garza Rojiza" },
    { id: "2", latitude: 24.2, longitude: -110.4, is_location_private: true, birdName: "Privada" },
  ]);
  assert.equal(pts.length, 1);
  assert.equal(pts[0].title, "Garza Rojiza");

  const devViewSrc = fs.readFileSync(
    path.resolve("src/features/developer/DeveloperView.js"),
    "utf8"
  );
  assert.ok(
    devViewSrc.includes('id="revoke-key-dialog"') && devViewSrc.includes("showModal()"),
    "DeveloperView must open a native <dialog> confirmation modal before revoking an API key"
  );
  assert.ok(
    devViewSrc.includes('command="--copy"') && devViewSrc.includes("isLatestCopyableRow"),
    "DeveloperView must expose Copy API Key only for the latest generated active key"
  );
  const gmapsSrc = fs.readFileSync(path.resolve("src/services/googleMapsService.js"), "utf8");
  assert.ok(
    gmapsSrc.includes("data-gmap-show-all") && gmapsSrc.includes("Todas las aves registradas"),
    "Map module must include 'Todas las aves registradas' multi-pin action"
  );
});



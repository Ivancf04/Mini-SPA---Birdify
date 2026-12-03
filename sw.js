// sw.js — Service Worker de Birdify (conserva logs, estrategias y eventos vistos en clase)

console.log("[sw.js] service worker corriendo");
console.log("[sw.js] contexto global (self.constructor.name):", self.constructor.name);
console.log("[sw.js] typeof window:", typeof window);
console.log("[sw.js] typeof document:", typeof document);
console.log("[sw.js] typeof localStorage:", typeof localStorage);
console.log("[sw.js] scope (self.registration.scope):", self.registration.scope);

const CACHE_PREFIX = "birdify-shell";
const CACHE_VERSION = "v27";
const CACHE_NAME = `${CACHE_PREFIX}-${CACHE_VERSION}`;

const CDN_ORIGIN = "https://cdn.jsdelivr.net";
const INATURALIST_API_ORIGIN = "https://api.inaturalist.org";

const IDB_MODULE_URL = `${CDN_ORIGIN}/npm/idb@8.0.4/+esm`;
const SUPABASE_ESM_URL = `${CDN_ORIGIN}/npm/@supabase/supabase-js@2.48.1/+esm`;

const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.json",
  // Estilos
  "./styles/tokens.css",
  "./styles/base.css",
  "./styles/layout.css",
  "./styles/components.css",
  "./styles/shell.css",
  "./styles/home.css",
  "./styles/detail.css",
  "./styles/sightings.css",
  "./styles/diagnostic.css",
  // Fuentes locales para modo sin conexión
  "./fonts/PlusJakartaSans-SemiBold.woff2",
  "./fonts/PlusJakartaSans-Bold.woff2",
  "./fonts/BeVietnamPro-Regular.woff2",
  "./fonts/BeVietnamPro-Medium.woff2",
  // Configuración, arranque y router
  "./src/config.js",
  "./src/main.js",
  "./src/core/dom.js",
  "./src/core/eventBus.js",
  "./src/core/store.js",
  "./src/router/router.js",
  "./src/app/routes.js",
  "./src/app/shell.js",
  "./src/components/icons.js",
  "./src/components/ui.js",
  // Servicios
  "./src/services/dbService.js",
  "./src/services/supabaseClient.js",
  "./src/services/apiClient.js",
  "./src/services/authService.js",
  "./src/services/birdsService.js",
  "./src/services/statsService.js",
  "./src/services/subscriptionService.js",
  "./src/services/contentService.js",
  "./src/services/googleMapsService.js",
  "./src/services/syncService.js",
  // Módulos PWA vistos en clase
  "./src/pwa/registerSW.js",
  "./src/pwa/networkStatus.js",
  "./src/pwa/installPrompt.js",
  "./src/pwa/notifications.js",
  "./src/pwa/pushNotifications.js",
  "./src/pwa/pwaShellController.js",
  "./src/pwa/devToolsConsole.js",
  // Vistas modulares
  "./src/features/home/LandingView.js",
  "./src/features/auth/AuthViews.js",
  "./src/features/catalog/CatalogViews.js",
  "./src/features/analytics/charts.js",
  "./src/features/analytics/AnalyticsView.js",
  "./src/features/plans/PlansViews.js",
  "./src/features/developer/DeveloperView.js",
  "./src/features/account/AccountView.js",
  "./src/features/sightings/SightingsFeature.js",
  "./src/features/admin/ModerationView.js",
  "./src/features/admin/DiagnosticFeature.js",
  "./src/views/AboutView.js",
  "./src/views/DiagnosticView.js",
  "./src/views/NotFoundView.js",
  // Utilidades y datos propios
  "./src/utils/format.js",
  "./src/utils/geolocation.js",
  "./src/utils/share.js",
  "./src/utils/slugify.js",
  "./src/utils/storage.js",
  "./data/boletin.json",
  "./data/consejos.json",
  "./icons/logo-mobile.png",
  "./icons/bird-mark-white.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon-180.png",
  "./icons/favicon-32.png",
];

const PRECACHE_LOCAL = APP_SHELL;
const PRECACHE_EXTERNAL = [IDB_MODULE_URL, SUPABASE_ESM_URL];

const SAME_ORIGIN = self.location.origin;
const SCOPE_PATH = new URL(self.registration.scope).pathname;

function shortUrl(url) {
  return String(url).replace(SAME_ORIGIN, "") || "/";
}

function log(strategy, label, message, url) {
  console.log(`[SW][${strategy}] ${label} → ${message}: ${shortUrl(url)}`);
}

self.addEventListener("install", (event) => {
  console.log(`[SW] instalando ${CACHE_NAME}`);
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const required = PRECACHE_LOCAL.map((url) => new Request(url, { cache: "reload" }));
      await cache.addAll(required);
      console.log(`[SW] precache obligatorio listo (${required.length} recursos)`);

      await Promise.allSettled(
        PRECACHE_EXTERNAL.map(async (url) => {
          const response = await fetch(url, { cache: "reload" });
          if (response.ok) await cache.put(url, response);
        })
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  console.log(`[SW] activando ${CACHE_NAME}`);
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
          .map((name) => {
            console.log(`[SW] borrando caché vieja: ${name}`);
            return caches.delete(name);
          })
      );
      await self.clients.claim();
      console.log("[SW] caches activas tras activate:", await caches.keys());
    })()
  );
});

function sanitizeResponse(response) {
  if (!response || !response.redirected) return response;
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: new Headers(response.headers),
  });
}

function withSource(response, source) {
  const headers = new Headers(response.headers);
  headers.set("X-Birdify-Source", source);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function notifyClients(message) {
  const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const client of clients) {
    client.postMessage(message);
  }
}

function offlineFallback(request, label) {
  console.warn(`[SW][Fallback] ${label} → sin red y sin copia en caché, respondo 503: ${shortUrl(request.url)}`);
  if (request.destination === "image") {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200"><rect width="320" height="200" fill="#1F3131"/><text x="160" y="105" text-anchor="middle" fill="#90D880" font-family="sans-serif" font-size="14">Sin conexión</text></svg>`;
    return new Response(svg, { status: 200, headers: { "Content-Type": "image/svg+xml" } });
  }
  return new Response(
    JSON.stringify({ ok: false, offline: true, errorMessage: "Recurso no disponible sin conexión." }),
    { status: 503, headers: { "Content-Type": "application/json; charset=utf-8" } }
  );
}

async function cacheFirst(event, request, label, options = {}) {
  const cache = await caches.open(CACHE_NAME);
  const keys = options.cacheKeys || [request];
  for (const key of keys) {
    const cached = await cache.match(key, { ignoreVary: true });
    if (cached) {
      log("Cache First", label, "CACHÉ", request.url);
      return sanitizeResponse(cached);
    }
  }
  try {
    const response = await fetch(request);
    if (response.ok || (options.allowOpaque && response.type === "opaque")) {
      event.waitUntil(cache.put(keys[0], response.clone()));
      log("Cache First", label, "RED (guardado en caché)", request.url);
    } else {
      log("Cache First", label, `RED (no se guarda, status ${response.status})`, request.url);
    }
    return sanitizeResponse(response);
  } catch {
    return offlineFallback(request, label);
  }
}

async function networkFirst(event, request, label, options = {}) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request, { cache: "no-cache" });
    if (response.ok) {
      event.waitUntil(cache.put(request, response.clone()));
      log("Network First", label, "RED (caché actualizada)", request.url);
    } else {
      log("Network First", label, `RED con status ${response.status} (no se guarda)`, request.url);
    }
    return options.tagSource ? withSource(response, "red") : response;
  } catch (error) {
    const cached = await cache.match(request, { ignoreVary: true });
    if (cached) {
      log("Network First", label, `CACHÉ (la red falló: ${error.name})`, request.url);
      return options.tagSource ? withSource(cached, "cache") : cached;
    }
    return offlineFallback(request, label);
  }
}

async function staleWhileRevalidate(event, request, label, options = {}) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request, { ignoreVary: true });

  const revalidation = fetch(request, { cache: "no-cache" })
    .then(async (response) => {
      if (response.ok) {
        await cache.put(request, response.clone());
        log("SWR", label, "revalidado, caché actualizada para la próxima vez", request.url);
      }
      return response;
    })
    .catch((error) => {
      log("SWR", label, `no se pudo revalidar (${error.name})`, request.url);
      return null;
    });

  if (cached) {
    event.waitUntil(revalidation);
    log("SWR", label, "CACHÉ (puede estar desactualizada, revalidando)", request.url);
    return options.tagSource ? withSource(cached, "cache (revalidando en segundo plano)") : cached;
  }

  const fresh = await revalidation;
  if (fresh) {
    log("SWR", label, "RED (no había copia)", request.url);
    return options.tagSource ? withSource(fresh, "red (primera vez)") : fresh;
  }
  return offlineFallback(request, label);
}

const ROUTES = [
  {
    label: "Navegación (App Shell)",
    test: ({ request }) => request.mode === "navigate",
    handler: (event, request, label) =>
      cacheFirst(event, request, label, { cacheKeys: ["./", "./index.html"] }),
  },
  {
    label: "Boletín de campo (JSON)",
    test: ({ url }) => url.origin === SAME_ORIGIN && url.pathname === `${SCOPE_PATH}data/boletin.json`,
    handler: (event, request, label) => networkFirst(event, request, label, { tagSource: true }),
  },
  {
    label: "Consejos de observación (JSON)",
    test: ({ url }) => url.origin === SAME_ORIGIN && url.pathname === `${SCOPE_PATH}data/consejos.json`,
    handler: (event, request, label) => staleWhileRevalidate(event, request, label, { tagSource: true }),
  },
  {
    label: "API iNaturalist",
    test: ({ url }) => url.origin === INATURALIST_API_ORIGIN,
    handler: (event, request, label) => networkFirst(event, request, label),
  },
  {
    label: "Librerías ESM (CDN)",
    test: ({ url }) => url.origin === CDN_ORIGIN,
    handler: (event, request, label) => cacheFirst(event, request, label),
  },
  {
    label: "Tipografías locales",
    test: ({ request, url }) => request.destination === "font" || /\.woff2$/i.test(url.pathname),
    handler: (event, request, label) => cacheFirst(event, request, label),
  },
  {
    label: "Fotos de aves",
    test: ({ request }) => request.destination === "image",
    handler: (event, request, label) => cacheFirst(event, request, label, { allowOpaque: true }),
  },
  {
    label: "Código y estilos propios",
    test: ({ request, url }) =>
      url.origin === SAME_ORIGIN &&
      (["script", "style"].includes(request.destination) || /\.(js|css)$/.test(url.pathname)),
    handler: (event, request, label) => cacheFirst(event, request, label),
  },
  {
    label: "Otro recurso propio",
    test: ({ url }) => url.origin === SAME_ORIGIN,
    handler: (event, request, label) => networkFirst(event, request, label),
  },
];

function chooseStrategy(request) {
  if (request.method !== "GET") return null;
  if (request.headers.has("range")) return null;

  // Nunca almacenar en Cache Storage peticiones autenticadas o con API key
  if (request.headers.has("authorization") || request.headers.has("x-api-key")) {
    return null;
  }

  const url = new URL(request.url);
  if (!url.protocol.startsWith("http")) return null;

  // Excluir SDK y tiles dinámicos de mapas de Cache Storage
  if (
    url.hostname.endsWith("googleapis.com") ||
    url.hostname.endsWith("gstatic.com") ||
    url.hostname.endsWith("google.com") ||
    url.hostname.endsWith("cartocdn.com")
  ) {
    return null;
  }

  // Excluir llamadas dinámicas a /api/ de Cache Storage (la persistencia offline de vistas usa IndexedDB)
  if (url.pathname.includes("/api/")) return null;

  return ROUTES.find((r) => r.test({ request, url })) || null;
}

self.addEventListener("fetch", (event) => {
  const route = chooseStrategy(event.request);
  if (!route) return;
  event.respondWith(route.handler(event, event.request, route.label));
});

// ---------------------------------------------------------------------------
// Background Sync Outbox
// ---------------------------------------------------------------------------
const SYNC_TAG_NAME = "birdify-sync-sightings";
let configuredBackendEndpoint = `${SAME_ORIGIN}/api/v1/sightings`;

self.addEventListener("message", (event) => {
  if (event.data?.type === "BIRDIFY_SET_BACKEND_ENDPOINT" && event.data.endpoint) {
    configuredBackendEndpoint = event.data.endpoint;
    console.log("[SW] Endpoint de backend configurado:", configuredBackendEndpoint);
  }
});

function swOpenDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("BirdifyDB", 3);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains("sightings")) {
        const s = db.createObjectStore("sightings", { keyPath: "id", autoIncrement: true });
        s.createIndex("by_category", "category", { unique: false });
      }
      if (!db.objectStoreNames.contains("outbox")) {
        const ob = db.createObjectStore("outbox", { keyPath: "clientRequestId" });
        ob.createIndex("by_status", "status", { unique: false });
        ob.createIndex("by_createdAt", "createdAt", { unique: false });
      }
      if (!db.objectStoreNames.contains("auth_kv")) {
        db.createObjectStore("auth_kv");
      }
      if (!db.objectStoreNames.contains("user_cache")) {
        const uc = db.createObjectStore("user_cache", { keyPath: "cacheKey" });
        uc.createIndex("by_userScope", "userScope", { unique: false });
      }
    };
  });
}

function swGetAccessToken() {
  return swOpenDB().then(
    (db) =>
      new Promise((resolve) => {
        if (!db.objectStoreNames.contains("auth_kv")) return resolve(null);
        const tx = db.transaction("auth_kv", "readonly");
        const req = tx.objectStore("auth_kv").get("birdify_active_access_token");
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      })
  );
}

function swGetAllOutbox() {
  return swOpenDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction("outbox", "readonly");
        const req = tx.objectStore("outbox").getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      })
  );
}

function swMarkSightingAsSynced(clientRequestId, serverResponse) {
  return swOpenDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(["sightings", "outbox"], "readwrite");
        const sightingsStore = tx.objectStore("sightings");
        tx.objectStore("outbox").delete(clientRequestId);

        const getReq = sightingsStore.getAll();
        getReq.onsuccess = () => {
          const target = (getReq.result || []).find((s) => s.clientRequestId === clientRequestId);
          if (target) {
            target.syncStatus = "synced";
            target.serverConfirmed = true;
            target.syncError = null;
            target.syncedAt = new Date().toISOString();
            if (serverResponse?.sighting?.serverId) {
              target.serverId = serverResponse.sighting.serverId;
              target.validation_status = serverResponse.sighting.validation_status || "pending";
            }
            sightingsStore.put(target);
          }
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      })
  );
}

function swUpdateOutboxAttempt(clientRequestId, errorMessage) {
  return swOpenDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(["sightings", "outbox"], "readwrite");
        const sightingsStore = tx.objectStore("sightings");
        const outboxStore = tx.objectStore("outbox");

        const getOutbox = outboxStore.get(clientRequestId);
        getOutbox.onsuccess = () => {
          const item = getOutbox.result;
          if (item) {
            item.attempts = (item.attempts || 0) + 1;
            item.lastError = errorMessage;
            item.status = "failed";
            item.lastAttemptAt = new Date().toISOString();
            outboxStore.put(item);
          }
        };

        const getSightings = sightingsStore.getAll();
        getSightings.onsuccess = () => {
          const target = (getSightings.result || []).find(
            (s) => s.clientRequestId === clientRequestId
          );
          if (target) {
            target.syncStatus = "failed";
            target.syncError = errorMessage;
            sightingsStore.put(target);
          }
        };

        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      })
  );
}

async function swShowSyncNotification(syncedItems = []) {
  try {
    if (typeof Notification !== "undefined" && Notification.permission !== "granted") {
      return false;
    }
    if (!self.registration || typeof self.registration.showNotification !== "function") {
      return false;
    }
    if (!Array.isArray(syncedItems) || syncedItems.length === 0) return false;

    const count = syncedItems.length;
    const first = syncedItems[0] || {};
    const title =
      count === 1 ? "Avistamiento sincronizado" : `Avistamientos sincronizados (${count})`;
    const body =
      count === 1 && first.birdName
        ? `Se confirmó en el servidor el registro de «${first.birdName}».`
        : `Se sincronizaron ${count} avistamiento(s) pendiente(s) con el servidor.`;

    await self.registration.showNotification(title, {
      body,
      icon: `${SCOPE_PATH}icons/icon-192.png`,
      badge: `${SCOPE_PATH}icons/favicon-32.png`,
      tag: SYNC_TAG_NAME,
      data: {
        url: `${SCOPE_PATH}avistamientos`,
        syncedCount: count,
        clientRequestId: first.clientRequestId || null,
        timestamp: new Date().toISOString(),
      },
    });
    return true;
  } catch (err) {
    console.warn("[SW] No se pudo mostrar la notificación local tras Background Sync:", err);
    return false;
  }
}

async function processOutboxQueueInSW() {
  console.log("[SW] Iniciando procesamiento de outbox desde Background Sync...");
  const items = await swGetAllOutbox();
  if (!items || items.length === 0) {
    console.log("[SW] outbox vacío, nada que sincronizar.");
    return;
  }

  const accessToken = await swGetAccessToken();
  if (!accessToken) {
    await notifyClients({ type: "BIRDIFY_SYNC_AUTH_REQUIRED" });
    return;
  }

  let failedCount = 0;
  let lastFatalError = null;
  const syncedItems = [];

  for (const item of items) {
    try {
      console.log(`[SW] Enviando avistamiento ${item.clientRequestId} a ${configuredBackendEndpoint}`);
      const response = await fetch(configuredBackendEndpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
          "X-Client-Request-Id": item.clientRequestId,
        },
        body: JSON.stringify(item.payload),
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        const errorMsg =
          data?.error?.message || data?.errorMessage || `HTTP ${response.status}`;
        await swUpdateOutboxAttempt(item.clientRequestId, errorMsg);
        failedCount++;
        lastFatalError = new Error(errorMsg);
        await notifyClients({
          type: "BIRDIFY_SYNC_ITEM_ERROR",
          clientRequestId: item.clientRequestId,
          error: errorMsg,
        });
        continue;
      }

      await swMarkSightingAsSynced(item.clientRequestId, data);
      syncedItems.push({
        clientRequestId: item.clientRequestId,
        birdName: data?.sighting?.birdName || item.payload?.birdName,
        location: data?.sighting?.location || item.payload?.location,
      });
      await notifyClients({
        type: "BIRDIFY_SYNC_ITEM_SUCCESS",
        clientRequestId: item.clientRequestId,
        sighting: data?.sighting,
      });
    } catch (networkError) {
      await swUpdateOutboxAttempt(item.clientRequestId, networkError.message);
      failedCount++;
      lastFatalError = networkError;
      await notifyClients({
        type: "BIRDIFY_SYNC_ITEM_ERROR",
        clientRequestId: item.clientRequestId,
        error: networkError.message,
      });
    }
  }

  const notificationShownBySW =
    syncedItems.length > 0 ? await swShowSyncNotification(syncedItems) : false;

  await notifyClients({
    type: "BIRDIFY_SYNC_BATCH_FINISHED",
    total: items.length,
    failed: failedCount,
    synced: syncedItems.length,
    syncedItems,
    notificationShownBySW,
  });

  if (failedCount > 0 && lastFatalError) throw lastFatalError;
  console.log(`[SW] Background Sync completado exitosamente (${items.length} operaciones sincronizadas).`);
}

self.addEventListener("sync", (event) => {
  if (event.tag === SYNC_TAG_NAME) {
    // Requisito 4: Imprime "[SW] sync" junto con la tag
    console.log("[SW] sync", event.tag);
    event.waitUntil(processOutboxQueueInSW());
  }
});

// ---------------------------------------------------------------------------
// Notificaciones y Web Push
// ---------------------------------------------------------------------------
const VALID_APP_ROUTES = new Set([
  "/",
  "/index.html",
  "/catalogo",
  "/estadisticas",
  "/avistamientos",
  "/diagnostico",
  "/planes",
  "/checkout",
  "/desarrolladores",
  "/cuenta",
  "/login",
  "/registro",
  "/admin/moderacion",
  "/admin/diagnostico",
  "/acerca",
]);

function isValidInternalRoutePath(routePath) {
  if (VALID_APP_ROUTES.has(routePath)) return true;
  if (/^\/aves\/[^/]+$/.test(routePath)) return true;
  return false;
}

function normalizeScopedUrl(rawUrl, scopePath = SCOPE_PATH) {
  if (!rawUrl || typeof rawUrl !== "string") return `${scopePath}avistamientos`;
  const trimmed = rawUrl.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith(scopePath)) return trimmed;
  return `${scopePath}${trimmed.replace(/^(?:\.\/)+/, "").replace(/^\/+/, "")}`;
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const rawUrl = event.notification?.data?.url || "/avistamientos";
  const candidate = new URL(normalizeScopedUrl(rawUrl), self.location.origin);
  const rel =
    SCOPE_PATH !== "/" && candidate.pathname.startsWith(SCOPE_PATH)
      ? "/" + candidate.pathname.slice(SCOPE_PATH.length)
      : candidate.pathname;
  const targetUrl = isValidInternalRoutePath(rel)
    ? candidate.href
    : new URL(`${SCOPE_PATH}avistamientos`, self.location.origin).href;

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const appClient = windowClients.find((c) => new URL(c.url).origin === self.location.origin);
      if (appClient) {
        if ("focus" in appClient) await appClient.focus();
        appClient.postMessage({ type: "BIRDIFY_NOTIFICATION_CLICK", url: targetUrl });
        return;
      }
      if (self.clients.openWindow) await self.clients.openWindow(targetUrl);
    })()
  );
});

self.addEventListener("push", (event) => {
  console.log("[sw.js] Evento 'push' recibido del servidor.");
  let payload = {
    title: "Birdify",
    body: "¡Nuevo avistamiento registrado en Birdify!",
    icon: `${SCOPE_PATH}icons/icon-192.png`,
    badge: `${SCOPE_PATH}icons/favicon-32.png`,
    tag: "birdify-sighting-push",
    data: { url: `${SCOPE_PATH}avistamientos`, timestamp: new Date().toISOString() },
  };

  if (event.data) {
    try {
      const json = event.data.json();
      payload = { ...payload, ...json, data: { ...payload.data, ...(json.data || {}) } };
    } catch {
      const text = event.data.text();
      if (text) payload.body = text;
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: normalizeScopedUrl(payload.icon),
      badge: normalizeScopedUrl(payload.badge),
      tag: payload.tag || "birdify-sighting-push",
      data: payload.data,
      vibrate: [100, 50, 100],
      renotify: true,
    })
  );
});

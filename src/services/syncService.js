import {
  getAllOutbox,
  getOutboxCount,
  markSightingAsSynced,
  updateOutboxAttempt,
  markSightingAsSyncing,
} from "./dbService.js";
import { notifySightingsSynced } from "../pwa/notifications.js";
import { API_ENDPOINTS } from "../config.js";
import { store } from "../core/store.js";

export const SYNC_TAG = "birdify-sync-sightings";
export const STORAGE_KEY_API_ENDPOINT = "birdify_api_endpoint";
export const STORAGE_KEY_FORCE_PLAN_B = "birdify_force_plan_b";

let isProcessingQueue = false;
let isCoordinatorInitialized = false;

export function getApiEndpoint() {
  if (typeof localStorage !== "undefined") {
    const custom = localStorage.getItem(STORAGE_KEY_API_ENDPOINT);
    if (custom && custom.trim()) return custom.trim();
  }
  return API_ENDPOINTS.sightings();
}

export function setApiEndpoint(url) {
  if (typeof localStorage !== "undefined") {
    if (!url) localStorage.removeItem(STORAGE_KEY_API_ENDPOINT);
    else localStorage.setItem(STORAGE_KEY_API_ENDPOINT, url.trim());
    dispatchSyncStatusChange();
  }
}

export function isPlanBForced() {
  if (typeof window === "undefined") return false;
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get("forcePlanB") === "1" || urlParams.get("planb") === "true") return true;
  if (typeof localStorage !== "undefined") {
    return localStorage.getItem(STORAGE_KEY_FORCE_PLAN_B) === "true";
  }
  return false;
}

export function setForcePlanB(force) {
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(STORAGE_KEY_FORCE_PLAN_B, force ? "true" : "false");
    dispatchSyncStatusChange();
  }
}

export function isNativeBackgroundSyncSupported() {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "SyncManager" in window;
}

export function isBackgroundSyncActive() {
  if (isPlanBForced()) return false;
  return isNativeBackgroundSyncSupported();
}

export function getSyncModeLabel() {
  return isBackgroundSyncActive()
    ? "Modo Background Sync"
    : "Modo compatible: reintentos al abrir, recuperar conexión o pulsar el botón";
}

export function dispatchSyncStatusChange(detail = {}) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("birdify-sync-change", { detail }));
  }
}

export async function scheduleOrTriggerSync() {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    if (isBackgroundSyncActive()) {
      try {
        const registration = await navigator.serviceWorker.ready;
        if ("sync" in registration && typeof registration.sync.register === "function") {
          await registration.sync.register(SYNC_TAG);
        }
      } catch {
        // Ignore offline registration warning
      }
    }
    dispatchSyncStatusChange({ mode: "offline-waiting", offline: true });
    return { success: true, mode: "offline-waiting", reason: "offline" };
  }

  if (!isBackgroundSyncActive()) {
    return processOutboxQueuePlanB("plan-b-triggered");
  }

  try {
    const registration = await navigator.serviceWorker.ready;
    if ("sync" in registration && typeof registration.sync.register === "function") {
      await registration.sync.register(SYNC_TAG);
      dispatchSyncStatusChange({ mode: "background-sync", registered: true });
      return { success: true, mode: "background-sync" };
    }
    return processOutboxQueuePlanB("fallback-no-sync-on-reg");
  } catch (error) {
    dispatchSyncStatusChange({ mode: "plan-b-fallback", error: error.message });
    return processOutboxQueuePlanB("fallback-on-error");
  }
}

export async function processOutboxQueuePlanB(triggerReason = "manual") {
  if (isProcessingQueue) {
    return { skipped: true, reason: "in_progress" };
  }

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    dispatchSyncStatusChange({ isSyncing: false, offline: true });
    return { total: 0, synced: 0, failed: 0, offline: true };
  }

  const accessToken = store.getState().session?.access_token;
  if (!accessToken) {
    dispatchSyncStatusChange({ isSyncing: false, authRequired: true });
    return { total: 0, synced: 0, failed: 0, authRequired: true };
  }

  isProcessingQueue = true;
  dispatchSyncStatusChange({ isSyncing: true, triggerReason });

  const endpoint = getApiEndpoint();
  const results = { total: 0, synced: 0, failed: 0, errors: [], syncedItems: [] };

  try {
    const items = await getAllOutbox();
    results.total = items.length;
    if (items.length === 0) return results;

    for (const item of items) {
      try {
        await markSightingAsSyncing(item.clientRequestId);
        dispatchSyncStatusChange({ syncingId: item.clientRequestId });

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 8000);

        const response = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${accessToken}`,
            "X-Client-Request-Id": item.clientRequestId,
          },
          body: JSON.stringify(item.payload),
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        const data = await response.json().catch(() => null);

        if (response.status === 401) {
          await updateOutboxAttempt(item.clientRequestId, "Inicia sesión para sincronizar este avistamiento.");
          results.failed++;
          break;
        }

        if (!response.ok) {
          const errMsg =
            data?.error?.message || data?.errorMessage || `HTTP ${response.status} al sincronizar`;
          await updateOutboxAttempt(item.clientRequestId, errMsg);
          results.failed++;
          results.errors.push({ id: item.clientRequestId, error: errMsg });
          continue;
        }

        await markSightingAsSynced(item.clientRequestId, data);
        results.synced++;
        results.syncedItems.push({
          clientRequestId: item.clientRequestId,
          birdName: data?.sighting?.birdName || item.payload?.birdName,
          location: data?.sighting?.location || item.payload?.location,
        });
      } catch (err) {
        const errorMsg =
          err.name === "AbortError"
            ? "Timeout de red al conectar con el servidor"
            : err.message || "Fallo de red";
        await updateOutboxAttempt(item.clientRequestId, errorMsg);
        results.failed++;
        results.errors.push({ id: item.clientRequestId, error: errorMsg });
      }
    }

    if (results.synced > 0) {
      await notifySightingsSynced(results.syncedItems);
    }
  } finally {
    isProcessingQueue = false;
    dispatchSyncStatusChange({ isSyncing: false, results });
  }

  return results;
}

export function initSyncCoordinator() {
  if (typeof window === "undefined" || isCoordinatorInitialized) return;
  isCoordinatorInitialized = true;

  if (navigator.onLine) {
    getOutboxCount().then((count) => {
      if (count > 0 && store.isAuthenticated()) {
        scheduleOrTriggerSync();
      }
    });
  }

  window.addEventListener("online", () => {
    if (store.isAuthenticated()) {
      scheduleOrTriggerSync();
    }
  });

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("message", async (event) => {
      const data = event.data;
      if (data?.type?.startsWith("BIRDIFY_SYNC_")) {
        if (
          data.type === "BIRDIFY_SYNC_BATCH_FINISHED" &&
          data.synced > 0 &&
          !data.notificationShownBySW &&
          Array.isArray(data.syncedItems)
        ) {
          await notifySightingsSynced(data.syncedItems);
        }
        dispatchSyncStatusChange({ fromSW: true, message: data });
      }
    });
  }
}

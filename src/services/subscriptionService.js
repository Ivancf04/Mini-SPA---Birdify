import { apiClient } from "./apiClient.js";
import { refreshMe } from "./authService.js";
import { store } from "../core/store.js";

const LATEST_API_KEY_PREFIX = "birdify_latest_api_key:";

export function getLatestGeneratedApiKey(userId = store.getState().user?.id) {
  if (!userId || typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(`${LATEST_API_KEY_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.id && parsed?.rawKey ? parsed : null;
  } catch {
    return null;
  }
}

export function saveLatestGeneratedApiKey(userId, id, rawKey) {
  if (!userId || !id || !rawKey || typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(
      `${LATEST_API_KEY_PREFIX}${userId}`,
      JSON.stringify({ id, rawKey, savedAt: Date.now() })
    );
  } catch {
    // Storage unavailable
  }
}

export function clearLatestGeneratedApiKey(userId = null) {
  if (typeof localStorage === "undefined") return;
  try {
    if (userId) {
      localStorage.removeItem(`${LATEST_API_KEY_PREFIX}${userId}`);
      return;
    }
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith(LATEST_API_KEY_PREFIX)) {
        localStorage.removeItem(k);
      }
    }
  } catch {
    // Storage unavailable
  }
}

export async function fetchPlans() {
  const res = await apiClient.get("/api/v1/plans");
  return res.plans || [];
}

export async function submitSimulatedCheckout({ planId, card }) {
  const res = await apiClient.post("/api/v1/subscriptions/checkout", { planId, card });
  await refreshMe();
  return res;
}

export async function cancelActiveSubscription({ immediate = false } = {}) {
  const res = await apiClient.post("/api/v1/subscriptions/cancel", { immediate });
  await refreshMe();
  return res;
}

export async function fetchMyApiKeys() {
  return apiClient.get("/api/v1/api-keys");
}

export async function createNewApiKey(name) {
  const res = await apiClient.post("/api/v1/api-keys", { name });
  const userId = store.getState().user?.id;
  if (userId && res?.apiKey?.id && res?.rawKey) {
    // Solo se conserva la última API key generada (reemplaza cualquier anterior)
    saveLatestGeneratedApiKey(userId, res.apiKey.id, res.rawKey);
  }
  return res;
}

export async function revokeExistingApiKey(id) {
  const res = await apiClient.delete(`/api/v1/api-keys/${encodeURIComponent(id)}`);
  const userId = store.getState().user?.id;
  const latest = getLatestGeneratedApiKey(userId);
  if (latest?.id === id) {
    clearLatestGeneratedApiKey(userId);
  }
  return res;
}

export async function fetchModerationQueue(status = "flagged") {
  return apiClient.get(`/api/v1/moderation/sightings?status=${encodeURIComponent(status)}`);
}

export async function submitModerationVerdict(id, { verdict, notes = "" }) {
  return apiClient.patch(`/api/v1/moderation/sightings/${encodeURIComponent(id)}`, {
    verdict,
    notes,
  });
}

import { apiClient, apiRequest } from "./apiClient.js";
import { getScopedCache, setScopedCache } from "./dbService.js";
import { store } from "../core/store.js";

function toQuery(params = {}) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
  }
  const str = qs.toString();
  return str ? `?${str}` : "";
}

export async function fetchBasicStats(params = {}) {
  const q = toQuery(params);
  const cacheKey = `stats:basic:${q}`;
  try {
    const res = await apiClient.get(`/api/v1/stats/basic${q}`);
    await setScopedCache("public", cacheKey, res);
    return { ...res, fromCache: false };
  } catch (err) {
    const cached = await getScopedCache("public", cacheKey);
    if (cached?.data) return { ...cached.data, fromCache: true };
    throw err;
  }
}

export async function fetchAdvancedOverview(params = {}) {
  const q = toQuery(params);
  const userId = store.getState().user?.id || "anon";
  const cacheKey = `stats:adv-overview:${q}`;
  try {
    const res = await apiClient.get(`/api/v1/stats/advanced/overview${q}`);
    await setScopedCache(userId, cacheKey, res);
    return { ...res, fromCache: false };
  } catch (err) {
    if (err.status === 401 || err.status === 403) throw err;
    const cached = await getScopedCache(userId, cacheKey);
    if (cached?.data) return { ...cached.data, fromCache: true };
    throw err;
  }
}

export async function fetchAdvancedTimeseries(params = {}) {
  const q = toQuery(params);
  return apiClient.get(`/api/v1/stats/advanced/timeseries${q}`);
}

export async function fetchAdvancedPatterns(params = {}) {
  const q = toQuery(params);
  return apiClient.get(`/api/v1/stats/advanced/patterns${q}`);
}

export async function downloadApprovedCsv(params = {}) {
  const q = toQuery(params);
  const response = await apiRequest(`/api/v1/stats/export.csv${q}`, {
    method: "GET",
    rawResponse: true,
    retries: 0,
  });
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `birdify-avistamientos-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

import { apiClient } from "./apiClient.js";
import { getScopedCache, setScopedCache } from "./dbService.js";
import { store } from "../core/store.js";

export async function fetchCatalog({ search = "", season = "", page = 1, pageSize = 30 } = {}) {
  const qs = new URLSearchParams();
  if (search) qs.set("search", search);
  if (season) qs.set("season", season);
  qs.set("page", String(page));
  qs.set("pageSize", String(pageSize));
  const cacheKey = `catalog:${qs.toString()}`;

  try {
    const res = await apiClient.get(`/api/v1/birds?${qs.toString()}`);
    await setScopedCache("public", cacheKey, res);
    return { ...res, fromCache: false };
  } catch (err) {
    const cached = await getScopedCache("public", cacheKey);
    if (cached?.data) {
      return { ...cached.data, fromCache: true };
    }
    throw err;
  }
}

export async function fetchBirdDetail(id) {
  const userId = store.getState().user?.id;
  const isPrem = store.hasFeature("detailed_bird");
  const scope = isPrem && userId ? userId : "public";
  const cacheKey = `bird:${id}:${isPrem ? "full" : "summary"}`;

  try {
    const res = await apiClient.get(`/api/v1/birds/${encodeURIComponent(id)}`);
    await setScopedCache(scope, cacheKey, res.bird);
    return { bird: res.bird, fromCache: false };
  } catch (err) {
    const cached = await getScopedCache(scope, cacheKey);
    if (cached?.data) {
      return { bird: cached.data, fromCache: true };
    }
    const pubCached = await getScopedCache("public", `bird:${id}:summary`);
    if (pubCached?.data) {
      return { bird: pubCached.data, fromCache: true };
    }
    throw err;
  }
}

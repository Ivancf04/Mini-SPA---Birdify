/**
 * src/config.js — Centralized Configuration for Birdify PWA
 * Zero hardcoded user UUIDs or secret keys. Only public publishable metadata.
 */

const isGithubPages =
  typeof window !== "undefined" && window.location.hostname.endsWith("github.io");

const pathSegments =
  typeof window !== "undefined" ? window.location.pathname.split("/").filter(Boolean) : [];

export const BASE_PATH =
  isGithubPages && pathSegments.length > 0 ? `/${pathSegments[0]}/` : "/";

export const SW_PATH = `${BASE_PATH}sw.js`;
export const SW_SCOPE = BASE_PATH;

export const STORAGE_KEY_API_BASE = "birdify_api_base_url";
export const STORAGE_KEY_GMAPS_KEY = "birdify_google_maps_api_key";

// Shared Birdify Supabase project (Publishable key — safe for public clients, governed by RLS)
export const SUPABASE_URL = "https://fkeqiaunrfgvkpfuenpp.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_w_mvqFYpGFZPsNNGbofEfQ_Lyp5JjVq";

export const DEFAULT_PRODUCTION_BACKEND_URL = "https://mini-spa-birdify.vercel.app";

export function getApiBaseUrl() {
  if (typeof localStorage !== "undefined") {
    try {
      const custom = localStorage.getItem(STORAGE_KEY_API_BASE);
      if (custom && custom.trim() && !custom.includes("github.io")) {
        return custom.trim().replace(/\/+$/, "");
      }
    } catch {
      // Storage unavailable
    }
  }

  if (typeof window !== "undefined" && window.location) {
    const hostname = window.location.hostname;
    const isLocalhost = hostname === "localhost" || hostname === "127.0.0.1";
    if (isLocalhost) {
      return window.location.port === "3000" ? window.location.origin : "http://localhost:3000";
    }
    return DEFAULT_PRODUCTION_BACKEND_URL;
  }

  return "http://localhost:3000";
}

export function setApiBaseUrl(url) {
  if (typeof localStorage === "undefined") return;
  try {
    if (!url || !url.trim()) {
      localStorage.removeItem(STORAGE_KEY_API_BASE);
    } else {
      localStorage.setItem(STORAGE_KEY_API_BASE, url.trim().replace(/\/+$/, ""));
    }
  } catch (err) {
    console.warn("[config] Unable to persist API base URL:", err);
  }
}

export const API_ENDPOINTS = {
  health: () => `${getApiBaseUrl()}/api/v1/health`,
  publicConfig: () => `${getApiBaseUrl()}/api/v1/public-config`,
  me: () => `${getApiBaseUrl()}/api/v1/me`,
  birds: () => `${getApiBaseUrl()}/api/v1/birds`,
  sightings: () => `${getApiBaseUrl()}/api/v1/sightings`,
  statsBasic: () => `${getApiBaseUrl()}/api/v1/stats/basic`,
  statsAdvancedOverview: () => `${getApiBaseUrl()}/api/v1/stats/advanced/overview`,
  statsAdvancedTimeseries: () => `${getApiBaseUrl()}/api/v1/stats/advanced/timeseries`,
  statsAdvancedPatterns: () => `${getApiBaseUrl()}/api/v1/stats/advanced/patterns`,
  statsExportCsv: () => `${getApiBaseUrl()}/api/v1/stats/export.csv`,
  plans: () => `${getApiBaseUrl()}/api/v1/plans`,
  checkout: () => `${getApiBaseUrl()}/api/v1/subscriptions/checkout`,
  cancelSubscription: () => `${getApiBaseUrl()}/api/v1/subscriptions/cancel`,
  apiKeys: () => `${getApiBaseUrl()}/api/v1/api-keys`,
  moderation: () => `${getApiBaseUrl()}/api/v1/moderation/sightings`,
  vapidPublicKey: () => `${getApiBaseUrl()}/api/v1/vapid-public-key`,
  subscribe: () => `${getApiBaseUrl()}/api/v1/push/subscribe`,
  unsubscribe: () => `${getApiBaseUrl()}/api/v1/push/unsubscribe`,
};

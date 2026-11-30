import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.48.1/+esm";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "../config.js";
import { setAuthKv, getAuthKv, removeAuthKv } from "./dbService.js";

export const AUTH_TOKEN_IDB_KEY = "birdify_active_access_token";

/**
 * Dual storage adapter: persists session in IndexedDB (readable by Service Worker
 * during Background Sync) with synchronous localStorage mirror for fast tab boot.
 */
const idbAuthStorage = {
  async getItem(key) {
    try {
      const fromIdb = await getAuthKv(key);
      if (fromIdb !== undefined && fromIdb !== null) return fromIdb;
    } catch {
      // Fallback to localStorage
    }
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  async setItem(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Ignore quota errors
    }
    try {
      await setAuthKv(key, value);
      const parsed = JSON.parse(value);
      if (parsed?.access_token) {
        await setAuthKv(AUTH_TOKEN_IDB_KEY, parsed.access_token);
      }
    } catch {
      // Ignore parse/idb errors
    }
  },
  async removeItem(key) {
    try {
      localStorage.removeItem(key);
    } catch {
      // Ignore
    }
    try {
      await removeAuthKv(key);
      await removeAuthKv(AUTH_TOKEN_IDB_KEY);
    } catch {
      // Ignore
    }
  },
};

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    storage: idbAuthStorage,
    storageKey: "birdify-auth-session",
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
});

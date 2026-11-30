import { supabase, AUTH_TOKEN_IDB_KEY } from "./supabaseClient.js";
import { apiClient } from "./apiClient.js";
import {
  clearPrivateUserCaches,
  getScopedCache,
  setScopedCache,
  setAuthKv,
  removeAuthKv,
} from "./dbService.js";
import { store, DEFAULT_PLAN } from "../core/store.js";
import { eventBus } from "../core/eventBus.js";
import { scheduleOrTriggerSync } from "./syncService.js";

let initialized = false;

export async function refreshMe() {
  const { session } = store.getState();
  if (!session?.user?.id) {
    store.resetAuth();
    return null;
  }

  try {
    const data = await apiClient.get("/api/v1/me", { retries: 0 });
    store.setState({
      user: data.user,
      plan: data.plan || DEFAULT_PLAN,
    });
    await setScopedCache(session.user.id, "me", { user: data.user, plan: data.plan });
    return data;
  } catch (err) {
    const cached = await getScopedCache(session.user.id, "me");
    if (cached?.data) {
      store.setState({
        user: cached.data.user,
        plan: cached.data.plan || DEFAULT_PLAN,
      });
      return cached.data;
    }
    store.setState({
      user: {
        id: session.user.id,
        email: session.user.email,
        username: session.user.email?.split("@")[0] || "usuario",
        user_level: "general",
      },
      plan: DEFAULT_PLAN,
    });
    console.warn("[authService] Loaded fallback offline profile:", err.message);
    return null;
  }
}

export async function initAuth() {
  if (initialized) return store.getState();
  initialized = true;

  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (session?.access_token) {
    await setAuthKv(AUTH_TOKEN_IDB_KEY, session.access_token);
    store.setState({ session });
    await refreshMe();
  }

  store.setState({ ready: true });

  supabase.auth.onAuthStateChange(async (event, nextSession) => {
    if (nextSession?.access_token) {
      await setAuthKv(AUTH_TOKEN_IDB_KEY, nextSession.access_token);
      store.setState({ session: nextSession });
      await refreshMe();
      if (event === "SIGNED_IN") {
        scheduleOrTriggerSync().catch(() => {});
      }
    } else {
      await removeAuthKv(AUTH_TOKEN_IDB_KEY);
      await clearPrivateUserCaches();
      store.resetAuth();
    }
    eventBus.emit("auth:changed", store.getState());
  });

  return store.getState();
}

/**
 * Shared login compatible with Birdify Mobile App:
 * Supports signing in with either email OR mobile username via public.resolve_login_email RPC.
 */
export async function signInWithIdentifier(identifier, password) {
  const clean = String(identifier || "").trim();
  let email = clean;

  if (!clean.includes("@")) {
    const { data: resolvedEmail, error: rpcErr } = await supabase.rpc("resolve_login_email", {
      p_username: clean,
    });
    if (rpcErr || !resolvedEmail) {
      throw new Error("No encontramos una cuenta con ese nombre de usuario.");
    }
    email = resolvedEmail;
  }

  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    throw new Error(
      error.message.includes("Invalid login")
        ? "Credenciales incorrectas. Verifica tu correo/usuario y contraseña."
        : error.message
    );
  }

  store.setState({ session: data.session });
  await refreshMe();
  return store.getState();
}

/**
 * Shared registration compatible with Birdify Mobile App:
 * Triggers public.handle_new_user() + private.assign_default_subscription() in Supabase without duplicating users.
 */
export async function registerAccount({ email, password, username, fullname }) {
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: {
      data: {
        username: username.trim().toLowerCase(),
        fullname: fullname.trim(),
      },
    },
  });

  if (error) {
    throw new Error(error.message);
  }

  if (data.session) {
    store.setState({ session: data.session });
    await refreshMe();
  }

  return data;
}

export async function signOut() {
  try {
    if (typeof localStorage !== "undefined") {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && k.startsWith("birdify_latest_api_key:")) {
          localStorage.removeItem(k);
        }
      }
    }
  } catch {
    // Storage bloqueado
  }
  await clearPrivateUserCaches();
  await removeAuthKv(AUTH_TOKEN_IDB_KEY);
  await supabase.auth.signOut();
  store.resetAuth();
}

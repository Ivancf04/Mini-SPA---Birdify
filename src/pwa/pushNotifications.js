import { API_ENDPOINTS, getApiBaseUrl } from "../config.js";
import { store } from "../core/store.js";

const pushStateListeners = new Set();

export function isPushManagerSupported() {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function doesSubscriptionMatchServerKey(subscription, serverPublicKey) {
  const keyBuffer = subscription?.options?.applicationServerKey;
  if (!keyBuffer || !serverPublicKey) return false;

  const existingBytes =
    keyBuffer instanceof ArrayBuffer
      ? new Uint8Array(keyBuffer)
      : ArrayBuffer.isView(keyBuffer)
        ? new Uint8Array(keyBuffer.buffer, keyBuffer.byteOffset, keyBuffer.byteLength)
        : null;

  if (!existingBytes) return false;
  const serverBytes = urlBase64ToUint8Array(serverPublicKey);
  if (existingBytes.length !== serverBytes.length) return false;

  for (let i = 0; i < existingBytes.length; i++) {
    if (existingBytes[i] !== serverBytes[i]) return false;
  }
  return true;
}

export async function getPushSubscription() {
  if (!isPushManagerSupported()) return null;
  try {
    const registration = await navigator.serviceWorker.ready;
    return (await registration?.pushManager?.getSubscription()) || null;
  } catch {
    return null;
  }
}

export function onPushStateChange(callback) {
  pushStateListeners.add(callback);
  return () => pushStateListeners.delete(callback);
}

export async function dispatchPushStateChange(detail = {}) {
  const state = await getPushDiagnosticState();
  const fullDetail = { ...state, ...detail };
  pushStateListeners.forEach((cb) => {
    try {
      cb(fullDetail);
    } catch {
      // Ignore listener error
    }
  });
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("birdify-push-change", { detail: fullDetail }));
  }
}

export async function subscribeToPush() {
  if (!isPushManagerSupported()) {
    return { ok: false, error: "Web Push no soportado en este navegador.", reason: "unsupported" };
  }

  const accessToken = store.getState().session?.access_token;
  if (!accessToken) {
    return {
      ok: false,
      reason: "auth_required",
      error: "Inicia sesión para vincular las notificaciones push a tu cuenta Birdify.",
    };
  }

  let permission = Notification.permission;
  if (permission === "denied") {
    return {
      ok: false,
      reason: "permission_denied",
      error: "Las notificaciones están bloqueadas en la configuración del navegador.",
    };
  }
  if (permission !== "granted") {
    permission = await Notification.requestPermission();
    if (permission !== "granted") {
      await dispatchPushStateChange({ permission });
      return { ok: false, reason: "permission_denied", error: "Permiso denegado." };
    }
  }

  try {
    const vapidResponse = await fetch(API_ENDPOINTS.vapidPublicKey());
    if (!vapidResponse.ok) throw new Error(`HTTP ${vapidResponse.status} al consultar clave VAPID.`);
    const vapidData = await vapidResponse.json();
    const applicationServerKey = urlBase64ToUint8Array(vapidData.publicKey);

    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (subscription && !doesSubscriptionMatchServerKey(subscription, vapidData.publicKey)) {
      await subscription.unsubscribe();
      subscription = null;
    }

    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });
    }

    const rawSub = subscription.toJSON();
    const serverResponse = await fetch(API_ENDPOINTS.subscribe(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        endpoint: subscription.endpoint,
        keys: { p256dh: rawSub.keys?.p256dh, auth: rawSub.keys?.auth },
      }),
    });

    const serverData = await serverResponse.json();
    if (!serverResponse.ok) {
      throw new Error(serverData?.error?.message || serverData?.errorMessage || "Error en servidor");
    }

    await dispatchPushStateChange({ subscribed: true, subscription });
    return { ok: true, subscription, serverData };
  } catch (error) {
    await dispatchPushStateChange({ error: error.message });
    return { ok: false, error: error.message, reason: "subscription_failed" };
  }
}

export async function unsubscribeFromPush() {
  if (!isPushManagerSupported()) return { ok: false, error: "PushManager no soportado." };
  try {
    const subscription = await getPushSubscription();
    if (!subscription) {
      await dispatchPushStateChange({ subscribed: false });
      return { ok: true };
    }

    const accessToken = store.getState().session?.access_token;
    if (accessToken) {
      await fetch(API_ENDPOINTS.unsubscribe(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ endpoint: subscription.endpoint }),
      }).catch(() => {});
    }

    const unsubscribed = await subscription.unsubscribe();
    await dispatchPushStateChange({ subscribed: false, subscription: null });
    return { ok: true, unsubscribed };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

export async function syncPushSubscriptionOnStartup() {
  if (!isPushManagerSupported() || Notification.permission !== "granted") {
    return { ok: false, reason: "not_ready" };
  }
  if (!store.isAuthenticated()) {
    return { ok: false, reason: "unauthenticated" };
  }
  const existing = await getPushSubscription();
  if (!existing) return { ok: false, reason: "no_subscription" };
  return subscribeToPush();
}

export async function getPushDiagnosticState() {
  const supported = isPushManagerSupported();
  const permission = typeof Notification !== "undefined" ? Notification.permission : "unsupported";
  const subscription = supported ? await getPushSubscription() : null;

  return {
    supported,
    permission,
    isSubscribed: Boolean(subscription),
    endpoint: subscription?.endpoint || null,
    keys: subscription ? subscription.toJSON()?.keys || null : null,
    userId: store.getState().user?.id || "sin-sesion",
    apiBaseUrl: getApiBaseUrl(),
    endpoints: {
      vapid: API_ENDPOINTS.vapidPublicKey(),
      subscribe: API_ENDPOINTS.subscribe(),
      unsubscribe: API_ENDPOINTS.unsubscribe(),
      sightings: API_ENDPOINTS.sightings(),
    },
  };
}

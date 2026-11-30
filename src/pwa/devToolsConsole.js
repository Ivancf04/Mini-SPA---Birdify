/**
 * Funciones utilitarias expuestas en window para las pruebas en consola de DevTools
 * vistas en clase (Service Worker, Cache API, Instalación PWA, Background Sync y Push).
 */

import { getOutboxCount, getAllOutbox } from "../services/dbService.js";
import {
  scheduleOrTriggerSync,
  processOutboxQueuePlanB,
  setForcePlanB,
  isPlanBForced,
  getApiEndpoint,
  setApiEndpoint,
} from "../services/syncService.js";
import {
  getNotificationDiagnosticState,
  requestNotificationPermission,
  notifySightingsSynced,
} from "./notifications.js";
import {
  isPushManagerSupported,
  getPushDiagnosticState,
  getPushSubscription,
  subscribeToPush,
  unsubscribeFromPush,
  syncPushSubscriptionOnStartup,
} from "./pushNotifications.js";
import { getSWDiagnosticData, getCachedUrls, deleteCachedUrl } from "./registerSW.js";
import {
  promptInstall,
  isInstallPromptAvailable,
  isRunningStandalone,
  isIOSDevice,
  getInstallDiagnosticState,
} from "./installPrompt.js";
import { API_ENDPOINTS, getApiBaseUrl } from "../config.js";
import { store } from "../core/store.js";

export function registerClassroomDevToolsHelpers() {
  if (typeof window === "undefined") return;

  window.birdifySync = {
    scheduleOrTrigger: scheduleOrTriggerSync,
    processPlanB: processOutboxQueuePlanB,
    setForcePlanB,
    isPlanBForced,
    getOutboxCount,
    getAllOutbox,
    getEndpoint: getApiEndpoint,
    setEndpoint: setApiEndpoint,
  };

  window.birdifyNotifications = {
    getState: getNotificationDiagnosticState,
    requestPermission: requestNotificationPermission,
    notifySynced: notifySightingsSynced,
  };

  window.birdifyPush = {
    isSupported: isPushManagerSupported,
    getState: getPushDiagnosticState,
    getSubscription: getPushSubscription,
    subscribe: subscribeToPush,
    unsubscribe: unsubscribeFromPush,
    resync: syncPushSubscriptionOnStartup,
    getUserId: () => store.getState().user?.id || "sin-sesion",
    getApiBaseUrl,
    endpoints: API_ENDPOINTS,
  };

  window.deleteCacheEntry = async function (url) {
    const ok = await deleteCachedUrl(url);
    console.log(`[Cache Delete] Eliminación de '${url}': ${ok ? "EXITOSA" : "FALLIDA / NO ENCONTRADA"}`);
    return ok;
  };

  window.listCacheEntries = async function () {
    const entries = await getCachedUrls();
    console.log("=== ENTRADAS EN CACHE STORAGE ===");
    if (entries.length === 0) {
      console.warn("No hay entradas en caché todavía o el SW aún se está instalando.");
    } else {
      console.table(entries);
    }
    return entries;
  };

  window.checkSW = async function () {
    const data = await getSWDiagnosticData();
    console.log("=== DIAGNÓSTICO DEL SERVICE WORKER ===");
    console.table(data);
    return data;
  };

  // Requisito 3: Función global que llama a prompt() y devuelve lo que el usuario eligió
  window.promptInstall = promptInstall;
  window.pwaInstall = {
    prompt: promptInstall,
    isAvailable: isInstallPromptAvailable,
    isStandalone: isRunningStandalone,
    isIOS: isIOSDevice,
    getState: getInstallDiagnosticState,
  };
}

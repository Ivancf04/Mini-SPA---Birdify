/**
 * src/main.js — Punto de entrada modular de Birdify PWA
 * Conserva todas las inicializaciones y helpers de consola vistos en clase.
 */

import Router from "./router/router.js";
import { routes } from "./app/routes.js";
import { renderDynamicNav, initThemeToggle } from "./app/shell.js";
import { store } from "./core/store.js";
import { initAuth } from "./services/authService.js";
import { initSyncCoordinator } from "./services/syncService.js";
import { registerServiceWorker } from "./pwa/registerSW.js";
import { initNetworkStatus } from "./pwa/networkStatus.js";
import { syncPushSubscriptionOnStartup } from "./pwa/pushNotifications.js";
import { initPwaShellControls } from "./pwa/pwaShellController.js";
import { registerClassroomDevToolsHelpers } from "./pwa/devToolsConsole.js";
import { KEYS, getCookie, setCookie } from "./utils/storage.js";

function trackVisit() {
  const current = Number(getCookie(KEYS.VISITS_COOKIE)) || 0;
  setCookie(KEYS.VISITS_COOKIE, current + 1, 30);
}

async function initSW() {
  try {
    await registerServiceWorker();
    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      await syncPushSubscriptionOnStartup();
    }
  } catch (error) {
    console.error("[main.js] No se pudo registrar el Service Worker:", error);
  }
}

async function bootstrap() {
  registerClassroomDevToolsHelpers();
  initThemeToggle();
  trackVisit();
  initNetworkStatus();

  const appRoot = document.getElementById("app");
  const router = new Router(routes, appRoot, {
    onAfterNavigate: (currentPath) => renderDynamicNav(currentPath),
  });

  store.subscribe(() => {
    renderDynamicNav(router.normalizeCurrentPath());
  });

  initPwaShellControls({
    onNavigate: (url) => router.navigate(url),
  });

  await initAuth();
  initSyncCoordinator();

  renderDynamicNav(router.normalizeCurrentPath());
  router.init();

  if (document.readyState === "complete" || document.readyState === "interactive") {
    initSW();
  } else {
    window.addEventListener("load", initSW);
  }
}

bootstrap();

import {
  initInstallPrompt,
  promptInstall,
  isIOSDevice,
  onInstallStateChange,
} from "./installPrompt.js";
import {
  initNotificationPermissionMonitor,
  requestNotificationPermission,
  onNotificationPermissionChange,
  getNotificationDiagnosticState,
} from "./notifications.js";
import {
  isPushManagerSupported,
  getPushSubscription,
  subscribeToPush,
  onPushStateChange,
} from "./pushNotifications.js";
import { BASE_PATH } from "./registerSW.js";
import { showToast } from "../core/dom.js";

let notificationBannerTimer = null;

export function showNotificationBanner(text, variant, autoHideMs = 0, clickUrl = null) {
  const notifBanner = document.getElementById("notification-banner");
  if (!notifBanner) return;
  if (notificationBannerTimer) clearTimeout(notificationBannerTimer);
  notifBanner.textContent = text;
  notifBanner.dataset.variant = variant;
  if (clickUrl) {
    notifBanner.dataset.clickUrl = clickUrl;
    notifBanner.style.cursor = "pointer";
  } else {
    delete notifBanner.dataset.clickUrl;
    notifBanner.style.cursor = "";
  }
  notifBanner.hidden = false;
  if (autoHideMs > 0) {
    notificationBannerTimer = setTimeout(() => {
      notifBanner.hidden = true;
    }, autoHideMs);
  }
}

export function hideNotificationBanner() {
  const notifBanner = document.getElementById("notification-banner");
  if (!notifBanner) return;
  if (notificationBannerTimer) clearTimeout(notificationBannerTimer);
  notifBanner.hidden = true;
}

export function openInstallGuideModal() {
  const modal = document.getElementById("install-modal");
  const content = document.getElementById("install-modal-content");
  if (!modal || !content) return;

  if (isIOSDevice()) {
    content.innerHTML = `
      <h4>Instalación en iPhone / iPad (Safari)</h4>
      <p>Agrega Birdify a tu pantalla de inicio en tres pasos:</p>
      <ol>
        <li>Toca el botón <strong>Compartir</strong> (⎋) en la barra de Safari.</li>
        <li>Selecciona <strong>"Agregar a pantalla de inicio"</strong> (➕).</li>
        <li>Pulsa <strong>"Agregar"</strong> en la esquina superior derecha.</li>
      </ol>
    `;
  } else {
    content.innerHTML = `
      <h4>Instalación en tu navegador</h4>
      <p>Para abrir Birdify en ventana independiente:</p>
      <ol>
        <li>Abre el menú de opciones de tu navegador (<strong>⋮</strong> o <strong>⋯</strong>).</li>
        <li>Selecciona <strong>"Instalar Birdify"</strong> o <strong>"Instalar aplicación"</strong>.</li>
        <li>Confirma la instalación.</li>
      </ol>
    `;
  }
  modal.hidden = false;
}

export function closeInstallGuideModal() {
  const modal = document.getElementById("install-modal");
  if (modal) modal.hidden = true;
}

export function initPwaShellControls({ onNavigate }) {
  initInstallPrompt();
  initNotificationPermissionMonitor();

  const installBtn = document.getElementById("install-btn");
  const guideBtn = document.getElementById("install-guide-btn");
  const installedBadge = document.getElementById("installed-badge");
  const modal = document.getElementById("install-modal");
  const notifBtn = document.getElementById("notification-permission-btn");
  const notifBanner = document.getElementById("notification-banner");

  onInstallStateChange((state) => {
    if (state.isStandalone) {
      if (installBtn) installBtn.hidden = true;
      if (guideBtn) guideBtn.hidden = true;
      if (installedBadge) installedBadge.hidden = false;
    } else {
      if (installedBadge) installedBadge.hidden = true;
      if (state.canPrompt) {
        if (installBtn) installBtn.hidden = false;
        if (guideBtn) guideBtn.hidden = true;
      } else {
        if (installBtn) installBtn.hidden = true;
        if (guideBtn) {
          guideBtn.hidden = false;
          guideBtn.title = state.isIOS ? "Instalar en iOS" : "Cómo instalar Birdify";
        }
      }
    }
  });

  installBtn?.addEventListener("click", async () => {
    try {
      const choice = await promptInstall();
      if (choice && choice.outcome === "accepted") {
        showToast("¡Gracias por instalar Birdify!");
      }
    } catch (err) {
      console.error("[InstallUI] Error al solicitar instalación:", err);
    }
  });

  guideBtn?.addEventListener("click", openInstallGuideModal);
  document.getElementById("close-install-modal-btn")?.addEventListener("click", closeInstallGuideModal);
  document.getElementById("dismiss-install-modal-btn")?.addEventListener("click", closeInstallGuideModal);
  modal?.addEventListener("click", (e) => {
    if (e.target === modal) closeInstallGuideModal();
  });

  notifBanner?.addEventListener("click", () => {
    const target = notifBanner.dataset.clickUrl;
    if (target) {
      hideNotificationBanner();
      onNavigate?.(target);
    }
  });

  onNotificationPermissionChange((state) => {
    if (!notifBtn) return;
    const permission = state.permission;
    notifBtn.dataset.permissionState = permission;

    if (permission === "unsupported") {
      notifBtn.disabled = true;
      notifBtn.title = "Notificaciones no soportadas";
      hideNotificationBanner();
      return;
    }

    notifBtn.disabled = false;
    if (permission === "granted") {
      notifBtn.title = "Avisos permitidos";
      notifBtn.style.color = "var(--color-primary)";
      if (notifBanner?.dataset.variant === "denied") hideNotificationBanner();
      getPushSubscription()
        .then((sub) => {
          if (sub && notifBtn) notifBtn.title = "Notificaciones Web Push activas";
        })
        .catch(() => {});
    } else if (permission === "denied") {
      notifBtn.title = "Notificaciones bloqueadas";
      notifBtn.style.color = "var(--color-danger)";
      showNotificationBanner(
        "🔕 Las notificaciones están bloqueadas. Habilítalas desde la configuración de permisos del sitio en tu navegador.",
        "denied"
      );
    } else {
      notifBtn.title = "Activar avisos de nuevos avistamientos";
      notifBtn.style.color = "";
      if (notifBanner?.dataset.variant === "denied") hideNotificationBanner();
    }
  });

  onPushStateChange((pushState) => {
    if (notifBtn && pushState.isSubscribed) {
      notifBtn.title = "Notificaciones Web Push activas";
      notifBtn.style.color = "var(--color-primary)";
    }
  });

  notifBtn?.addEventListener("click", async () => {
    const currentState = getNotificationDiagnosticState();
    if (currentState.permission === "denied") {
      showNotificationBanner(
        "🔕 Las notificaciones están bloqueadas por el navegador. Debes habilitarlas manualmente en los permisos del sitio.",
        "denied"
      );
      return;
    }

    if (currentState.permission === "granted") {
      const activeSub = await getPushSubscription();
      if (activeSub) {
        showNotificationBanner(
          "✅ Notificaciones Web Push activas. Recibirás alertas de nuevos avistamientos de la app móvil.",
          "granted",
          4500
        );
      } else if (isPushManagerSupported()) {
        const subResult = await subscribeToPush();
        if (subResult.ok) {
          showNotificationBanner("✅ ¡Suscripción Web Push completada!", "granted", 4500);
        } else {
          showNotificationBanner(`⚠️ ${subResult.error || "No se pudo suscribir a Push."}`, "denied", 5000);
        }
      } else {
        showNotificationBanner("✅ Notificaciones locales permitidas.", "granted", 4000);
      }
      return;
    }

    if (currentState.permission === "default") {
      if (isPushManagerSupported()) {
        const result = await subscribeToPush();
        if (result.ok) {
          showNotificationBanner("✅ ¡Notificaciones Web Push activadas!", "granted", 4500);
          return;
        }
        if (result.reason === "permission_denied") {
          showNotificationBanner("🔕 Has bloqueado las notificaciones.", "denied");
          return;
        }
      }
      const outcome = await requestNotificationPermission();
      if (outcome.state === "granted") {
        showNotificationBanner("✅ ¡Notificaciones activadas!", "granted", 4500);
      } else if (outcome.state === "denied") {
        showNotificationBanner("🔕 Has bloqueado las notificaciones.", "denied");
      }
    }
  });

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("message", (event) => {
      if (
        event.data?.type === "BIRDIFY_NOTIFICATION_CLICK" ||
        event.data?.type === "BIRDIFY_NAVIGATE"
      ) {
        const targetUrl = event.data.url || `${BASE_PATH}avistamientos`;
        try {
          const parsed = new URL(targetUrl, window.location.origin);
          onNavigate?.(parsed.pathname);
        } catch {
          onNavigate?.("/avistamientos");
        }
      }
    });
  }

  window.addEventListener("birdify-db-blocked", () => {
    const alertEl = document.getElementById("db-blocked-alert");
    if (alertEl) alertEl.style.display = "block";
  });

  window.addEventListener("birdify-db-blocking", () => {
    const alertEl = document.getElementById("db-blocked-alert");
    if (alertEl) {
      alertEl.innerHTML =
        "⚠️ <strong>Aviso:</strong> La base de datos se cerró temporalmente para permitir la actualización en otra pestaña.";
      alertEl.style.display = "block";
    }
  });
}

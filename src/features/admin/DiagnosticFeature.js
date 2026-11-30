/**
 * Controlador de la vista DiagnosticView.js:
 * Conecta TODOS los botones e IDs originales de los ejercicios vistos en clase
 * (Service Worker, Scope inválido, Cache API, Instalación PWA, Persistencia Ejercicio 3,
 * Background Sync / Plan B y Web Push VAPID Ejercicio 6).
 */

import DiagnosticView from "../../views/DiagnosticView.js";
import { KEYS, removeLocal, removeSession, deleteCookie } from "../../utils/storage.js";
import {
  getSWDiagnosticData,
  registerInvalidScope,
  deleteCachedUrl,
} from "../../pwa/registerSW.js";
import { promptInstall } from "../../pwa/installPrompt.js";
import { openInstallGuideModal } from "../../pwa/pwaShellController.js";
import {
  isPlanBForced,
  setForcePlanB,
  getApiEndpoint,
  setApiEndpoint,
  processOutboxQueuePlanB,
} from "../../services/syncService.js";
import {
  subscribeToPush,
  unsubscribeFromPush,
  syncPushSubscriptionOnStartup,
} from "../../pwa/pushNotifications.js";
import { API_ENDPOINTS } from "../../config.js";
import { store } from "../../core/store.js";
import { renderThemeButtonIcon } from "../../app/shell.js";

export const DiagnosticFeature = {
  async render() {
    return DiagnosticView();
  },

  mount(root, _params, { router }) {
    const onClick = async (event) => {
      const target = event.target?.closest?.("button") || event.target;
      if (!target) return;

      // Ejercicio 3: Limpiar localStorage, sessionStorage y Cookie
      if (target.id === "clear-theme-btn") {
        removeLocal(KEYS.THEME);
        const prefersDark =
          typeof window !== "undefined" &&
          window.matchMedia?.("(prefers-color-scheme: dark)").matches;
        if (prefersDark) {
          document.documentElement.setAttribute("data-theme", "dark");
        } else {
          document.documentElement.removeAttribute("data-theme");
        }
        const meta = document.querySelector('meta[name="color-scheme"]');
        if (meta) meta.content = "light dark";
        renderThemeButtonIcon(prefersDark ? "dark" : "light");
        const out = document.getElementById("diag-theme-value");
        if (out) out.textContent = "(sin definir — sigue preferencia del sistema)";
        return;
      }

      if (target.id === "clear-search-btn") {
        removeSession(KEYS.HOME_SEARCH);
        const out = document.getElementById("diag-search-value");
        if (out) out.textContent = "(vacío)";
        return;
      }

      if (target.id === "clear-visits-btn") {
        deleteCookie(KEYS.VISITS_COOKIE);
        const out = document.getElementById("diag-visits-value");
        if (out) out.textContent = "0";
        return;
      }

      // 1. Actualizar estado del Service Worker
      if (target.id === "refresh-sw-btn") {
        const swData = await getSWDiagnosticData();
        const supEl = document.getElementById("diag-sw-supported");
        const secEl = document.getElementById("diag-sw-secure");
        const regEl = document.getElementById("diag-sw-registered");
        const ctrlEl = document.getElementById("diag-sw-controls");
        const scopeEl = document.getElementById("diag-sw-scope");
        const scriptEl = document.getElementById("diag-sw-script");
        const stateEl = document.getElementById("diag-sw-state");

        if (supEl) supEl.textContent = swData.supported ? "Sí" : "No";
        if (secEl) secEl.textContent = swData.isSecure ? "Sí (isSecureContext)" : "No";
        if (regEl) regEl.textContent = swData.registered ? "Sí" : "No";
        if (ctrlEl) {
          ctrlEl.textContent = swData.controlsPage
            ? "Sí (navigator.serviceWorker.controller activo)"
            : "No (normal en primera carga, recarga con F5)";
        }
        if (scopeEl) scopeEl.textContent = swData.scope;
        if (scriptEl) scriptEl.textContent = swData.scriptURL;
        if (stateEl) {
          stateEl.textContent = swData.state.toUpperCase();
          stateEl.className = `badge-status badge-state-${swData.state}`;
        }
        return;
      }

      // 3. Experimento: Scope inválido a propósito
      if (target.id === "test-invalid-scope-btn") {
        const feedbackEl = document.getElementById("invalid-scope-feedback");
        if (!feedbackEl) return;
        feedbackEl.style.display = "block";
        feedbackEl.className = "feedback-box feedback-box--error";
        feedbackEl.innerHTML = "Intentando registrar con scope no permitido...";

        try {
          await registerInvalidScope();
          feedbackEl.className = "feedback-box";
          feedbackEl.innerHTML = "El navegador permitió el registro.";
        } catch (error) {
          feedbackEl.className = "feedback-box feedback-box--error";
          feedbackEl.innerHTML = `
            <strong>Error de seguridad capturado (${error.name || "Error"}):</strong>
            <p>El navegador rechazó el registro porque el scope solicitado está fuera del alcance máximo permitido para este script.</p>
            <pre>${error.name}: ${error.message}</pre>
          `;
        }
        return;
      }

      // 4. Gestión de Cache Storage (Cache API)
      if (target.id === "refresh-cache-btn") {
        router.render();
        return;
      }

      const deleteCacheBtn = target.closest(".delete-cache-entry-btn");
      if (deleteCacheBtn) {
        const url = deleteCacheBtn.dataset.cacheUrl;
        if (url) {
          await deleteCachedUrl(url);
          router.render();
        }
        return;
      }

      // 5. Instalabilidad y Plataforma PWA
      if (target.id === "diag-install-prompt-btn") {
        try {
          const res = await promptInstall();
          alert(`Resultado de la instalación: ${res.outcome}`);
          router.render();
        } catch (err) {
          alert(`Error al solicitar instalación: ${err.message}`);
        }
        return;
      }

      if (target.id === "diag-install-guide-btn") {
        openInstallGuideModal();
        return;
      }

      // 6. Sincronización Offline-First & Plan B
      if (target.id === "btn-toggle-planb-force") {
        const nextForced = !isPlanBForced();
        setForcePlanB(nextForced);
        alert(
          nextForced
            ? "Modo Plan B forzado activo. Se simula falta de Background Sync sin alterar APIs globales del navegador."
            : "Modo automático restaurado. Background Sync se utilizará si el navegador lo soporta."
        );
        router.render();
        return;
      }

      if (target.id === "btn-save-endpoint") {
        const input = document.getElementById("diag-backend-endpoint-input");
        if (input) {
          const newUrl = input.value.trim();
          setApiEndpoint(newUrl);
          if (navigator.serviceWorker?.controller) {
            navigator.serviceWorker.controller.postMessage({
              type: "BIRDIFY_SET_BACKEND_ENDPOINT",
              endpoint: newUrl,
            });
          }
          alert(`Endpoint actualizado a: ${newUrl}`);
          router.render();
        }
        return;
      }

      if (target.id === "btn-ping-backend") {
        const feedbackEl = document.getElementById("backend-ping-feedback");
        if (!feedbackEl) return;
        feedbackEl.style.display = "block";
        feedbackEl.className = "feedback-box";
        feedbackEl.innerHTML = "Verificando conexión con el servidor backend...";

        try {
          const healthUrl = API_ENDPOINTS.health();
          const res = await fetch(healthUrl, { method: "GET" });
          const data = await res.json();
          feedbackEl.className = "feedback-box feedback-box--success";
          feedbackEl.innerHTML = `
            <strong>Servidor conectado exitosamente (HTTP ${res.status}):</strong>
            <p>${data.service || "Servicio activo"} — ${data.status || "OK"}</p>
            <small>Timestamp: ${data.timestamp || new Date().toISOString()}</small>
          `;
        } catch (err) {
          feedbackEl.className = "feedback-box feedback-box--error";
          feedbackEl.innerHTML = `<strong>Error de conexión con el backend:</strong><p>${err.message}</p>`;
        }
        return;
      }

      if (target.id === "btn-diag-process-planb") {
        const results = await processOutboxQueuePlanB("diagnostic-view");
        alert(
          `Procesamiento finalizado:\nTotal: ${results.total}\nSincronizados: ${results.synced}\nFallidos: ${results.failed}`
        );
        router.render();
        return;
      }

      if (target.id === "btn-diag-clear-server") {
        if (confirm("¿Deseas ejecutar prueba de limpieza en el endpoint de avistamientos?")) {
          const token = store.getState().session?.access_token;
          await fetch(getApiEndpoint(), {
            method: "DELETE",
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          }).catch(() => {});
          router.render();
        }
        return;
      }

      // 8. Web Push Notifications & VAPID (Ejercicio 6)
      if (target.id === "btn-diag-subscribe-push") {
        const feedbackEl = document.getElementById("push-diag-feedback");
        if (feedbackEl) {
          feedbackEl.style.display = "block";
          feedbackEl.innerHTML = "Solicitando permiso y suscribiendo con PushManager...";
        }
        const result = await subscribeToPush();
        if (feedbackEl) {
          feedbackEl.className = result.ok
            ? "feedback-box feedback-box--success"
            : "feedback-box feedback-box--error";
          feedbackEl.innerHTML = result.ok
            ? `<strong>Suscripción Push exitosa:</strong><p style="word-break:break-all;"><code>${result.subscription?.endpoint}</code></p>`
            : `<strong>Error de suscripción:</strong><p>${result.error || result.reason}</p>`;
        }
        router.render();
        return;
      }

      if (target.id === "btn-diag-unsubscribe-push") {
        const result = await unsubscribeFromPush();
        const feedbackEl = document.getElementById("push-diag-feedback");
        if (feedbackEl) {
          feedbackEl.style.display = "block";
          feedbackEl.innerHTML = result.ok
            ? "<strong>Suscripción cancelada correctamente.</strong>"
            : `<strong>Error:</strong> ${result.error}`;
        }
        router.render();
        return;
      }

      if (target.id === "btn-diag-resync-push") {
        const res = await syncPushSubscriptionOnStartup();
        const feedbackEl = document.getElementById("push-diag-feedback");
        if (feedbackEl) {
          feedbackEl.style.display = "block";
          feedbackEl.innerHTML = res.ok
            ? "<strong>Resincronización con backend completada.</strong>"
            : `<strong>Aviso:</strong> ${res.error || res.reason}`;
        }
        return;
      }

      if (target.id === "btn-diag-check-vapid") {
        const feedbackEl = document.getElementById("push-diag-feedback");
        if (!feedbackEl) return;
        feedbackEl.style.display = "block";
        try {
          const res = await fetch(API_ENDPOINTS.vapidPublicKey());
          const data = await res.json();
          feedbackEl.className = "feedback-box feedback-box--success";
          feedbackEl.innerHTML = `<strong>Clave pública VAPID recibida:</strong><p style="word-break:break-all;"><code>${data.publicKey}</code></p>`;
        } catch (err) {
          feedbackEl.className = "feedback-box feedback-box--error";
          feedbackEl.innerHTML = `<strong>Error consultando VAPID:</strong> ${err.message}`;
        }
      }
    };

    root.addEventListener("click", onClick);
    return () => root.removeEventListener("click", onClick);
  },
};

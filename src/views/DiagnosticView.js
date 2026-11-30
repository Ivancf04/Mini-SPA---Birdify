import { KEYS, getLocal, getSession, getCookie } from "../utils/storage.js";
import {
  BASE_PATH,
  SW_SCOPE,
  getSWDiagnosticData,
  checkRouteInScope,
  getCachedUrls,
} from "../pwa/registerSW.js";
import { getInstallDiagnosticState } from "../pwa/installPrompt.js";
import { getAllOutbox } from "../services/dbService.js";
import {
  isNativeBackgroundSyncSupported,
  isBackgroundSyncActive,
  isPlanBForced,
  getSyncModeLabel,
  getApiEndpoint,
  SYNC_TAG,
} from "../services/syncService.js";
import { getNotificationDiagnosticState } from "../pwa/notifications.js";
import { getPushDiagnosticState } from "../pwa/pushNotifications.js";
import { icon } from "../components/icons.js";

/**
 * Vista de diagnóstico:
 * 1. Estado y contexto del Service Worker.
 * 2. Verificador de Scope (al menos 5 rutas).
 * 3. Experimento de Scope inválido a propósito.
 * 4. Gestión de Cache Storage (Cache API).
 * 5. Instalabilidad y Plataforma PWA.
 * 6. Sincronización Offline-First y Background Sync (Cola outbox y Plan B).
 * 7. Mecanismos de persistencia (localStorage, sessionStorage, Cookie).
 */
export default async function DiagnosticView() {
  const theme = getLocal(KEYS.THEME);
  const search = getSession(KEYS.HOME_SEARCH);
  const visits = getCookie(KEYS.VISITS_COOKIE);

  const installState = getInstallDiagnosticState();
  const swData = await getSWDiagnosticData();
  const cachedEntries = await getCachedUrls();

  let outboxItems = [];
  try {
    outboxItems = await getAllOutbox();
  } catch (err) {
    console.error("Error al obtener cola outbox en diagnóstico:", err);
  }

  const nativeSyncSupported = isNativeBackgroundSyncSupported();
  const planBForced = isPlanBForced();
  const bgSyncActive = isBackgroundSyncActive();
  const currentModeLabel = getSyncModeLabel();
  const apiEndpoint = getApiEndpoint();
  const notifState = getNotificationDiagnosticState();
  const pushDiag = await getPushDiagnosticState();

  const testRoutes = [
    {
      label: "La raiz del proyecto",
      path: BASE_PATH,
      expected: true,
    },
    {
      label: "Una ruta del router",
      path: `${BASE_PATH}avistamientos`,
      expected: true,
    },
    {
      label: "Un archivo interno",
      path: `${BASE_PATH}src/main.js`,
      expected: true,
    },
    {
      label: "La raiz sin diagonal final",
      path: BASE_PATH === "/" ? "" : BASE_PATH.slice(0, -1),
      expected: false,
    },
    {
      label: "Una ruta fuera de tu proyecto",
      path: "/otra-app/panel",
      expected: false,
    },
  ];

  return `
    <section class="view-diagnostic">
      <div class="page-header">
        <div>
          <h2>Centro de Diagnóstico Técnico</h2>
          <p class="page-subtitle">
            Inspección en tiempo real del Service Worker, Cache API, IndexedDB Outbox, Background Sync y suscripciones Web Push VAPID.
          </p>
        </div>
      </div>

      <!-- 1. Diagnostico del Service Worker -->
      <div class="card diagnostic-panel">
        <div class="diagnostic-panel-header">
          <h2>1. Diagnóstico de Service Worker</h2>
          <button id="refresh-sw-btn" type="button" class="btn-action">
            ${icon("refresh-cw", { size: 14 })}
            <span>Actualizar estado</span>
          </button>
        </div>
        <p class="subtitle">Inspección en vivo del registro, contexto seguro y control del Service Worker.</p>

        <div class="diagnostic-row">
          <div>
            <strong>¿Navegador soporta Service Workers?</strong>
            <p id="diag-sw-supported">${swData.supported ? "Sí" : "No"}</p>
          </div>
        </div>

        <div class="diagnostic-row">
          <div>
            <strong>¿Contexto seguro (HTTPS o localhost)?</strong>
            <p id="diag-sw-secure">${swData.isSecure ? "Sí (isSecureContext)" : "No"}</p>
          </div>
        </div>

        <div class="diagnostic-row">
          <div>
            <strong>¿SW registrado?</strong>
            <p id="diag-sw-registered">${swData.registered ? "Sí" : "No"}</p>
          </div>
        </div>

        <div class="diagnostic-row">
          <div>
            <strong>¿Controla esta página?</strong>
            <p id="diag-sw-controls">${swData.controlsPage ? "Sí (navigator.serviceWorker.controller activo)" : "No (normal en primera carga, recarga con F5)"}</p>
          </div>
        </div>

        <div class="diagnostic-row">
          <div>
            <strong>Scope del Service Worker:</strong>
            <p id="diag-sw-scope">${swData.scope}</p>
          </div>
        </div>

        <div class="diagnostic-row">
          <div>
            <strong>URL del script del SW:</strong>
            <p id="diag-sw-script">${swData.scriptURL}</p>
          </div>
        </div>

        <div class="diagnostic-row">
          <div>
            <strong>Estado del worker:</strong>
            <p>
              <span id="diag-sw-state" class="badge-status badge-state-${swData.state}">
                ${swData.state.toUpperCase()}
              </span>
            </p>
          </div>
        </div>
      </div>

      <!-- 6. Sincronización Offline-First y Background Sync -->
      <div class="card diagnostic-panel">
        <div class="diagnostic-panel-header">
          <h2>2. Sincronización Offline-First &amp; Background Sync</h2>
          <span class="badge-status ${bgSyncActive ? "badge-state-activated" : "badge-state-installing"}">
            ${bgSyncActive ? "BACKGROUND SYNC ACTIVO" : "PLAN B ACTIVO"}
          </span>
        </div>
        <p class="subtitle">Inspección de la cola Outbox en IndexedDB, tag de Background Sync y modo de sincronización.</p>

        <div class="diagnostic-row">
          <div>
            <strong>Soporte nativo de Background Sync ('SyncManager' in window):</strong>
            <p class="diagnostic-value ${nativeSyncSupported ? "badge-success" : "badge-warning"}">
              ${nativeSyncSupported ? "Sí — Soportado por este navegador (Chromium/Edge)" : "No — No soportado (Safari / Firefox). Se usará Plan B."}
            </p>
          </div>
        </div>

        <div class="diagnostic-row">
          <div>
            <strong>Tag propia registrada:</strong>
            <p><code>${SYNC_TAG}</code></p>
          </div>
        </div>

        <div class="diagnostic-row">
          <div>
            <strong>Modo actual de sincronización:</strong>
            <p class="diagnostic-value ${bgSyncActive ? "badge-success" : "badge-warning"}">
              ${currentModeLabel}
            </p>
          </div>
        </div>

        <div class="diagnostic-row">
          <div>
            <strong>Notificaciones locales de sincronización:</strong>
            <p id="diag-notif-permission">
              Permiso: <code>${notifState.permission}</code> |
              Tag: <code>${notifState.tag}</code> |
              Icono: <code>${notifState.iconPath}</code> |
              Destino: <code>${notifState.targetUrl}</code>
            </p>
          </div>
        </div>

        <div class="diagnostic-row">
          <div>
            <strong>Simulación reversible: Forzar modo sin Background Sync</strong>
            <p class="subtitle" style="margin: 0.25rem 0;">
              Desactiva centralizadamente todas las rutas que registrarían Background Sync sin modificar APIs globales.
              Estado actual: <strong>${planBForced ? "FORZADO (Plan B activo)" : "NORMAL (Automático)"}</strong>.
            </p>
          </div>
          <div>
            ${
              planBForced
                ? `<button id="btn-toggle-planb-force" type="button" class="btn-action">Restaurar Automático</button>`
                : `<button id="btn-toggle-planb-force" type="button" class="btn-warning">Simular Falta de Soporte (Plan B)</button>`
            }
          </div>
        </div>

        <div class="diagnostic-row">
          <div style="flex: 1;">
            <strong>Endpoint del servidor de avistamientos:</strong>
            <p class="subtitle" style="margin: 0.25rem 0;">Configura la URL real del backend receptor.</p>
            <input type="text" id="diag-backend-endpoint-input" class="diagnostic-input" value="${apiEndpoint}" />
          </div>
          <div style="display: flex; gap: 0.5rem; align-items: flex-end; flex-wrap: wrap;">
            <button id="btn-save-endpoint" type="button" class="btn-action">Guardar URL</button>
            <button id="btn-ping-backend" type="button" class="btn-clear">Probar Ping</button>
          </div>
        </div>
        <div id="backend-ping-feedback" class="feedback-box" style="display: none;"></div>

        <div style="margin-top: 1.5rem;">
          <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 0.5rem;">
            <strong>Cola de Operaciones Pendientes (Store 'outbox'): ${outboxItems.length} elementos</strong>
            <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
              <button id="btn-diag-process-planb" type="button" class="btn-action" title="Procesar cola manualmente ahora">
                ${icon("refresh-cw", { size: 13 })}
                <span>Procesar Cola (Plan B)</span>
              </button>
              <button id="btn-diag-clear-server" type="button" class="btn-warning" title="Limpiar avistamientos en el servidor para reiniciar pruebas">
                ${icon("trash-2", { size: 13 })}
                <span>Limpiar Servidor</span>
              </button>
            </div>
          </div>

          <div class="table-container" tabindex="0" role="region" aria-label="Cola de operaciones pendientes outbox">
            <table class="scope-table">
              <thead>
                <tr>
                  <th>ClientRequestId (Op)</th>
                  <th>Ave / Hábitat</th>
                  <th>Fecha de creación</th>
                  <th>Estado</th>
                  <th>Intentos</th>
                  <th>Último error</th>
                </tr>
              </thead>
              <tbody id="outbox-table-body">
                ${
                  outboxItems.length === 0
                    ? `<tr><td colspan="6" style="text-align: center; color: var(--text-muted);">No hay operaciones pendientes en la cola outbox.</td></tr>`
                    : outboxItems
                        .map(
                          (item) => `
                      <tr>
                        <td><code>${item.clientRequestId.slice(0, 12)}…</code></td>
                        <td><strong>${item.payload?.birdName || "N/A"}</strong> (${item.payload?.category || ""})</td>
                        <td><small>${new Date(item.createdAt).toLocaleTimeString()}</small></td>
                        <td><span class="badge ${item.status === "failed" ? "badge-scope-out" : "badge-scope-in"}">${item.status}</span></td>
                        <td style="text-align: center;">${item.attempts || 0}</td>
                        <td><small style="color: var(--color-danger);">${item.lastError || "Ninguno"}</small></td>
                      </tr>
                    `
                        )
                        .join("")
                }
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- 2. Verificador de Scope -->
      <div class="card diagnostic-panel">
        <h2>3. Verificador de Scope</h2>
        <p class="subtitle">
          Scope activo: <code>${SW_SCOPE}</code>. Comprobación de qué rutas quedan dentro o fuera del alcance de control del SW.
        </p>

        <div class="table-container" tabindex="0" role="region" aria-label="Verificador de rutas en scope">
          <table class="scope-table">
            <thead>
              <tr>
                <th>Tipo de ruta</th>
                <th>Ruta probada</th>
                <th>Estado del scope</th>
              </tr>
            </thead>
            <tbody id="scope-table-body">
              ${testRoutes
                .map((route) => {
                  const inScope = checkRouteInScope(route.path);
                  return `
                    <tr>
                      <td><strong>${route.label}</strong></td>
                      <td><code>${route.path || "(raiz vacia sin /)"}</code></td>
                      <td>
                        <span class="badge ${inScope ? "badge-scope-in" : "badge-scope-out"}">
                          ${inScope ? "Dentro del scope" : "Fuera del scope"}
                        </span>
                      </td>
                    </tr>
                  `;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      </div>

      <!-- 3. Experimento de Scope Invalido a Proposito -->
      <div class="card diagnostic-panel">
        <h2>4. Experimento: Scope inválido a propósito</h2>
        <p class="subtitle">
          Intenta registrar el Service Worker con un scope superior o más amplio que su carpeta, provocando un error de seguridad (<code>SecurityError</code>).
        </p>

        <div class="experiment-actions">
          <button id="test-invalid-scope-btn" type="button" class="btn-warning">
            ${icon("shield-alert", { size: 14 })}
            <span>Intentar registrar con scope inválido</span>
          </button>
        </div>

        <div id="invalid-scope-feedback" class="feedback-box" style="display: none;"></div>
      </div>

      <!-- 4. Gestion de Cache Storage -->
      <div class="card diagnostic-panel">
        <div class="diagnostic-panel-header">
          <h2>5. Gestión de Cache Storage (Cache API)</h2>
          <button id="refresh-cache-btn" type="button" class="btn-action">
            ${icon("refresh-cw", { size: 14 })}
            <span>Actualizar lista</span>
          </button>
        </div>
        <p class="subtitle">
          Recursos guardados en la caché activa. Usa <code>cache.delete()</code> para eliminar una entrada y probar revalidación.
        </p>

        <div class="table-container" tabindex="0" role="region" aria-label="Entradas almacenadas en Cache Storage">
          <table class="scope-table">
            <thead>
              <tr>
                <th>Recurso en Cache</th>
                <th style="width: 120px; text-align: center;">Acción</th>
              </tr>
            </thead>
            <tbody id="cache-table-body">
              ${
                cachedEntries.length === 0
                  ? `<tr><td colspan="2" style="text-align: center; color: var(--text-muted);">No hay entradas en caché todavía.</td></tr>`
                  : cachedEntries
                      .map(
                        (entry) => `
                    <tr>
                      <td><code>${entry.path}</code></td>
                      <td style="text-align: center;">
                        <button
                          type="button"
                          class="btn-clear delete-cache-entry-btn"
                          data-cache-url="${entry.url}"
                          title="Eliminar esta entrada de Cache Storage"
                        >
                          Eliminar
                        </button>
                      </td>
                    </tr>
                  `
                      )
                      .join("")
              }
            </tbody>
          </table>
        </div>
      </div>

      <!-- 5. Instalabilidad y Plataforma PWA -->
      <div class="card diagnostic-panel">
        <div class="diagnostic-panel-header">
          <h2>6. Instalabilidad y Plataforma PWA</h2>
          <span class="badge-status ${installState.isStandalone ? "badge-state-activated" : "badge-state-installing"}">
            ${installState.isStandalone ? "STANDALONE (INSTALADA)" : "MODO NAVEGADOR"}
          </span>
        </div>
        <p class="subtitle">Detección de modo de ejecución (display-mode y standalone), captura de evento y Plan B.</p>

        <div class="diagnostic-row">
          <div>
            <strong>¿La app corre instalada (standalone)?</strong>
            <p class="diagnostic-value ${installState.isStandalone ? "badge-success" : "badge-warning"}">
              ${installState.isStandalone ? "Sí — Ejecutándose en ventana propia sin barra de direcciones" : "No — Ejecutándose dentro de la pestaña del navegador"}
            </p>
          </div>
        </div>

        <div class="diagnostic-row">
          <div>
            <strong>Método de comprobación del modo instalado:</strong>
            <p>
              <code>matchMedia('(display-mode: standalone)'): ${window.matchMedia("(display-mode: standalone)").matches ? "true" : "false"}</code><br/>
              <code>navigator.standalone (iOS Safari): ${window.navigator.standalone === true ? "true" : "false"}</code>
            </p>
          </div>
        </div>

        <div class="diagnostic-row">
          <div>
            <strong>Evento beforeinstallprompt disponible:</strong>
            <p class="diagnostic-value ${installState.canPrompt ? "badge-success" : "badge-warning"}">
              ${installState.canPrompt ? "Sí — Evento diferido capturado y listo para invocar" : "No — No emitido por el navegador o ya consumido"}
            </p>
          </div>
        </div>

        <div class="diagnostic-row">
          <div>
            <strong>Dispositivo iOS / iPadOS detectado:</strong>
            <p>${installState.isIOS ? "Sí (Plan B activo: Instrucciones de Safari Compartir → Pantalla de inicio)" : "No (Chromium o navegador de escritorio estándar)"}</p>
          </div>
        </div>

        <div class="diagnostic-row">
          <div>
            <strong>Acción de prueba de instalación:</strong>
            <p class="subtitle" style="margin: 0.25rem 0 0.5rem 0;">Prueba el prompt nativo o abre la guía del Plan B según la disponibilidad.</p>
          </div>
          <div>
            ${
              installState.canPrompt
                ? `<button id="diag-install-prompt-btn" type="button" class="btn-action">Llamar promptInstall()</button>`
                : `<button id="diag-install-guide-btn" type="button" class="btn-clear">Ver Guía Plan B</button>`
            }
          </div>
        </div>
      </div>

      <!-- 7. Diagnóstico de Almacenamiento -->
      <div class="card diagnostic-panel">
        <h2>7. Diagnóstico de Almacenamiento</h2>
        <p class="subtitle">Valores actuales guardados en el cliente (Ejercicio 3 — Persistencia).</p>

        <div class="diagnostic-row">
          <div>
            <strong>localStorage</strong> — tema
            <p id="diag-theme-value">${theme ?? "(sin definir — sigue preferencia del sistema)"}</p>
          </div>
          <button id="clear-theme-btn" type="button" class="btn-clear">Limpiar</button>
        </div>

        <div class="diagnostic-row">
          <div>
            <strong>sessionStorage</strong> — última búsqueda en Catálogo
            <p id="diag-search-value">${search || "(vacío)"}</p>
          </div>
          <button id="clear-search-btn" type="button" class="btn-clear">Limpiar</button>
        </div>

        <div class="diagnostic-row">
          <div>
            <strong>Cookie</strong> — visitas registradas (expira en 30 días)
            <p id="diag-visits-value">${visits ?? "0"}</p>
          </div>
          <button id="clear-visits-btn" type="button" class="btn-clear">Limpiar</button>
        </div>
      </div>

      <!-- 8. Web Push Notifications, VAPID y Supabase -->
      <div class="card diagnostic-panel">
        <div class="diagnostic-panel-header">
          <h2>8. Web Push Notifications &amp; VAPID (Ejercicio 6)</h2>
          <span class="badge-status ${pushDiag.isSubscribed ? "badge-state-activated" : "badge-state-installing"}">
            ${pushDiag.isSubscribed ? "PUSH ACTIVO (SUSCRITO)" : "SIN SUSCRIPCIÓN"}
          </span>
        </div>
        <p class="subtitle">Gestión en vivo de PushManager, intercambio de llaves VAPID y registro en Supabase.</p>

        <div class="diagnostic-row">
          <div>
            <strong>Soporte PushManager en navegador:</strong>
            <p class="diagnostic-value ${pushDiag.supported ? "badge-success" : "badge-warning"}">
              ${pushDiag.supported ? "Sí ('PushManager' in window && 'Notification' in window)" : "No soportado en este navegador"}
            </p>
          </div>
        </div>

        <div class="diagnostic-row">
          <div>
            <strong>Permiso de Notificaciones:</strong>
            <p>
              <code>Notification.permission = "${pushDiag.permission}"</code>
            </p>
          </div>
        </div>

        <div class="diagnostic-row">
          <div>
            <strong>Estado de Suscripción Web Push:</strong>
            <p>
              <span class="badge ${pushDiag.isSubscribed ? "badge-scope-in" : "badge-scope-out"}">
                ${pushDiag.isSubscribed ? "Activa (PushSubscription presente en Service Worker)" : "Inactiva"}
              </span>
            </p>
          </div>
        </div>

        <div class="diagnostic-row">
          <div>
            <strong>Endpoint de suscripción:</strong>
            <p style="word-break: break-all;">
              ${pushDiag.endpoint ? pushDiag.endpoint : "(sin suscripción activa)"}
            </p>
          </div>
        </div>

        <div class="diagnostic-row">
          <div>
            <strong>Usuario activo en Supabase (public.users):</strong>
            <p><code>${pushDiag.userId}</code></p>
          </div>
        </div>

        <div class="diagnostic-row">
          <div>
            <strong>Endpoints de la API de Notificaciones:</strong>
            <p style="line-height: 1.5;">
              <code>GET ${pushDiag.endpoints.vapid}</code><br/>
              <code>POST ${pushDiag.endpoints.subscribe}</code><br/>
              <code>POST ${pushDiag.endpoints.unsubscribe}</code><br/>
              <code>GET/POST ${pushDiag.endpoints.sightings}</code>
            </p>
          </div>
        </div>

        <div class="diagnostic-row">
          <div>
            <strong>Acciones de prueba Web Push:</strong>
            <p class="subtitle" style="margin: 0.25rem 0 0.5rem 0;">Prueba suscribirte, desuscribirte o sincronizar con Supabase.</p>
          </div>
          <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
            ${
              pushDiag.isSubscribed
                ? `<button id="btn-diag-unsubscribe-push" type="button" class="btn-warning">${icon("bell-off", { size: 13 })}<span>Cancelar Suscripción</span></button>`
                : `<button id="btn-diag-subscribe-push" type="button" class="btn-action">${icon("bell", { size: 13 })}<span>Suscribirse a Push</span></button>`
            }
            <button id="btn-diag-resync-push" type="button" class="btn-clear">${icon("refresh-cw", { size: 13 })}<span>Resincronizar</span></button>
            <button id="btn-diag-check-vapid" type="button" class="btn-clear">${icon("key", { size: 13 })}<span>Probar VAPID Key</span></button>
          </div>
        </div>

        <div id="push-diag-feedback" class="feedback-box" style="display: none;"></div>
      </div>
    </section>
  `;
}

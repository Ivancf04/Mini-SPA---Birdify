import { escapeHtml, delegate, showToast } from "../../core/dom.js";
import { getApiBaseUrl } from "../../config.js";
import { store } from "../../core/store.js";
import {
  fetchMyApiKeys,
  createNewApiKey,
  revokeExistingApiKey,
  getLatestGeneratedApiKey,
} from "../../services/subscriptionService.js";
import { ErrorCard } from "../../components/ui.js";
import { icon } from "../../components/icons.js";
import { formatDate, formatNumber } from "../../utils/format.js";

const copyTimers = new WeakMap();
let lastAnnouncedCopyMsg = "";

function legacyClipboardCopy(text) {
  const previousFocus = document.activeElement;
  const field = Object.assign(document.createElement("textarea"), { value: text });
  field.setAttribute("readonly", "");
  field.style.cssText = "position:fixed;inset-block-start:0;opacity:0";
  document.body.append(field);
  field.select();
  try {
    return document.execCommand("copy");
  } finally {
    field.remove();
    previousFocus?.focus({ preventScroll: true });
  }
}

function reportCopyResult(button, ok) {
  const tip = button.nextElementSibling;
  clearTimeout(copyTimers.get(button));
  button.removeAttribute("data-copied");
  button.removeAttribute("data-failed");
  let message = ok ? "Copiada" : "Error al copiar";
  if (message === lastAnnouncedCopyMsg) message += "\u00A0";
  lastAnnouncedCopyMsg = message;

  if (tip) tip.textContent = "";
  void button.offsetWidth;
  button.setAttribute(ok ? "data-copied" : "data-failed", "");
  if (tip) {
    window.requestAnimationFrame(() => {
      tip.textContent = message;
    });
  }
  copyTimers.set(
    button,
    setTimeout(() => {
      button.removeAttribute("data-copied");
      button.removeAttribute("data-failed");
      if (tip) tip.textContent = "";
    }, 2000)
  );
}

async function copyFromTarget(button, target) {
  if (!target) return;
  const text = target.matches("input, textarea")
    ? target.value.trim()
    : (target.innerText || target.textContent || "").trim();
  if (!text) return;

  try {
    await navigator.clipboard.writeText(text);
    reportCopyResult(button, true);
  } catch {
    const ok = legacyClipboardCopy(text);
    reportCopyResult(button, ok);
  }
}

function renderCopyApiKeyButton(targetId = "latest-api-key-source", label = "Copiar API Key") {
  return `
    <span class="copy-wrap">
      <button
        type="button"
        class="btn btn--secondary btn--sm copy-button"
        command="--copy"
        commandfor="${escapeHtml(targetId)}"
      >
        <span class="copy-icon copy-icon--default" aria-hidden="true">${icon("copy", { size: 14 })}</span>
        <span class="copy-icon copy-icon--done" aria-hidden="true">${icon("check-circle", { size: 14 })}</span>
        <span>${escapeHtml(label)}</span>
      </button>
      <span class="copy-tip" role="status"></span>
    </span>
  `;
}

export const DeveloperView = {
  async render() {
    try {
      const data = await fetchMyApiKeys();
      const baseUrl = getApiBaseUrl();
      const keys = data.keys || [];
      const dailyQuota = data.dailyQuota || 10000;
      const userId = store.getState().user?.id;

      // Solo la última llave activa generada puede copiarse completa
      const latestActiveKey = keys.find((k) => !k.revoked_at) || null;
      const storedLatest = getLatestGeneratedApiKey(userId);
      const hasCopyableLatest = Boolean(
        latestActiveKey &&
          storedLatest &&
          storedLatest.id === latestActiveKey.id &&
          storedLatest.rawKey
      );

      return `
        <section>
          <div class="page-header">
            <div>
              <h2>Consola de Desarrolladores y API de Datos</h2>
              <p class="page-subtitle">
                Consume el repositorio validado mediante REST. Cuota diaria de tu plan:
                <strong>${escapeHtml(formatNumber(dailyQuota))} peticiones / día</strong>.
              </p>
            </div>
          </div>

          ${
            hasCopyableLatest
              ? `
            <div id="new-key-reveal" class="card card--highlight" style="margin-bottom: var(--sp-lg);">
              <h3 style="margin:0 0 6px;">Última API Key generada (${escapeHtml(latestActiveKey.name)})</h3>
              <p class="page-subtitle" style="font-size: var(--fs-sm);">
                Solo la última llave activa generada puede copiarse completa. Si generas otra llave nueva, reemplazará el acceso de copiado de esta.
              </p>
              <div style="display:flex; gap:10px; align-items:center; flex-wrap:wrap; margin-top:12px;">
                <input
                  id="latest-api-key-source"
                  type="text"
                  class="api-key-readonly-input"
                  value="${escapeHtml(storedLatest.rawKey)}"
                  readonly
                  aria-label="Última API Key generada completa"
                />
                ${renderCopyApiKeyButton("latest-api-key-source", "Copiar API Key")}
              </div>
            </div>
          `
              : ""
          }

          <div class="grid-2col" style="margin-bottom: var(--sp-lg);">
            <article class="card">
              <h3 style="margin:0 0 var(--sp-md);">Generar nueva llave</h3>
              <form id="create-key-form" style="display:flex; gap:10px; flex-wrap:wrap; align-items:flex-end;">
                <div style="flex:1 1 220px;">
                  <label for="key-name-input">Etiqueta del proyecto o tesis *</label>
                  <input id="key-name-input" name="name" type="text" placeholder="Ej. Análisis Migratorio UABCS" required />
                </div>
                <button type="submit" id="btn-create-key" class="btn btn--primary">
                  ${icon("plus", { size: 15 })}
                  <span>Crear API Key</span>
                </button>
              </form>
            </article>

            <article class="card">
              <h3 style="margin:0 0 8px;">Probar endpoint en vivo</h3>
              <p class="page-subtitle" style="margin-bottom:10px; font-size: var(--fs-sm);">
                Pega tu API key completa para consultar <code>GET /api/v1/data/sightings?limit=3</code>:
              </p>
              <div style="display:flex; gap:8px;">
                <input
                  id="live-test-key"
                  type="text"
                  placeholder="bfy_live_..."
                  value="${hasCopyableLatest ? escapeHtml(storedLatest.rawKey) : ""}"
                />
                <button type="button" id="btn-run-live-api" class="btn btn--secondary">
                  ${icon("activity", { size: 15 })}
                  <span>Probar</span>
                </button>
              </div>
              <pre id="live-api-output" hidden style="margin-top:10px; max-height:180px;"></pre>
            </article>
          </div>

          <article class="card" style="margin-bottom: var(--sp-lg);">
            <h3 style="margin:0 0 var(--sp-md);">Mis API Keys (${keys.length})</h3>
            ${
              keys.length === 0
                ? `<p class="page-subtitle">Aún no has creado ninguna llave de acceso.</p>`
                : `
                  <div class="data-table-wrap" tabindex="0" role="region" aria-label="Listado de llaves de API">
                    <table class="data-table">
                      <thead>
                        <tr>
                          <th>Nombre</th>
                          <th>Llave</th>
                          <th>Uso hoy</th>
                          <th>Último uso</th>
                          <th>Estado</th>
                          <th>Acciones</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${keys
                          .map((k) => {
                            const isLatestCopyableRow =
                              hasCopyableLatest && !k.revoked_at && k.id === latestActiveKey.id;
                            return `
                              <tr>
                                <td><strong>${escapeHtml(k.name)}</strong></td>
                                <td><code>${escapeHtml(k.key_prefix)}••••••••••••</code></td>
                                <td>${escapeHtml(formatNumber(k.requestsToday))} / ${escapeHtml(formatNumber(dailyQuota))}</td>
                                <td>${k.last_used_at ? escapeHtml(formatDate(k.last_used_at, { withTime: true })) : "Nunca"}</td>
                                <td>
                                  ${
                                    k.revoked_at
                                      ? `<span style="color:var(--color-danger); font-weight:600;">Revocada</span>`
                                      : `<span style="color:var(--color-primary); font-weight:600;">Activa</span>`
                                  }
                                </td>
                                <td>
                                  ${
                                    !k.revoked_at
                                      ? `
                                        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                                          ${
                                            isLatestCopyableRow
                                              ? renderCopyApiKeyButton("latest-api-key-source", "Copiar API Key")
                                              : ""
                                          }
                                          <button
                                            type="button"
                                            class="btn btn--danger btn--sm"
                                            data-revoke-key="${escapeHtml(k.id)}"
                                            data-revoke-name="${escapeHtml(k.name)}"
                                            data-revoke-prefix="${escapeHtml(k.key_prefix)}"
                                          >
                                            Eliminar
                                          </button>
                                        </div>
                                      `
                                      : "—"
                                  }
                                </td>
                              </tr>
                            `;
                          })
                          .join("")}
                      </tbody>
                    </table>
                  </div>
                `
            }
          </article>

          <article class="card">
            <h3 style="margin:0 0 8px;">Documentación rápida de la API REST v1</h3>
            <p class="page-subtitle" style="margin-bottom: var(--sp-md);">
              Todos los endpoints bajo <code>/api/v1/data/*</code> devuelven únicamente registros con
              <code>validation_status = 'approved'</code> y omiten coordenadas privadas.
            </p>
            <pre>curl -H "x-api-key: bfy_live_TU_LLAVE" "${escapeHtml(baseUrl)}/api/v1/data/sightings?limit=25&amp;bbox=-111.0,23.8,-109.8,24.6"

curl -H "x-api-key: bfy_live_TU_LLAVE" "${escapeHtml(baseUrl)}/api/v1/data/birds?search=Xantus"

curl -H "x-api-key: bfy_live_TU_LLAVE" "${escapeHtml(baseUrl)}/api/v1/data/stats/diversity"</pre>
          </article>

          <dialog id="revoke-key-dialog" class="confirm-dialog" closedby="any" aria-labelledby="revoke-dialog-title">
            <h1 id="revoke-dialog-title" class="confirm-dialog__title">¿Eliminar esta API Key?</h1>
            <p class="page-subtitle" style="font-size: var(--fs-sm); margin-bottom: 10px;">
              Estás a punto de revocar permanentemente la llave <strong id="revoke-dialog-key-name"></strong>
              (<code id="revoke-dialog-key-prefix"></code>).
            </p>
            <p style="margin:0; font-size: var(--fs-xs); color: var(--text-muted);">
              Cualquier script o integración que utilice esta API Key dejará de funcionar de inmediato. Esta acción no se puede deshacer.
            </p>
            <form method="dialog" class="confirm-dialog__actions">
              <button value="cancel" class="btn btn--secondary" autofocus>Cancelar</button>
              <button value="confirm" class="btn btn--danger">Sí, eliminar API Key</button>
            </form>
          </dialog>
        </section>
      `;
    } catch (err) {
      return ErrorCard({
        title: "No se pudo cargar la consola de API",
        message: err.message,
        retryHref: "/desarrolladores",
      });
    }
  },

  mount(root, _params, { router }) {
    const form = root.querySelector("#create-key-form");
    const testInput = root.querySelector("#live-test-key");
    const testBtn = root.querySelector("#btn-run-live-api");
    const testOut = root.querySelector("#live-api-output");
    const revokeDialog = root.querySelector("#revoke-key-dialog");
    const dialogNameEl = root.querySelector("#revoke-dialog-key-name");
    const dialogPrefixEl = root.querySelector("#revoke-dialog-key-prefix");

    let pendingRevokeBtn = null;
    let pendingRevokeId = null;

    const onCreate = async (e) => {
      e.preventDefault();
      const name = new FormData(form).get("name");
      try {
        await createNewApiKey(name);
        showToast("API Key creada. Ya puedes copiarla completa.");
        await router.render();
      } catch (err) {
        showToast(err.message || "Error al generar API key", "error");
      }
    };

    // Soporte Invoker Commands (--copy) + respaldo click para navegadores sin CommandEvent
    let offCopyListener = () => {};
    if ("CommandEvent" in window) {
      const onCommand = (event) => {
        if (
          event.command?.startsWith("--copy") &&
          event.source &&
          root.contains(event.source)
        ) {
          copyFromTarget(event.source, event.target);
        }
      };
      document.addEventListener("command", onCommand, true);
      offCopyListener = () => document.removeEventListener("command", onCommand, true);
    } else {
      offCopyListener = delegate(root, "click", 'button[command^="--copy"]', (event, button) => {
        if (event.defaultPrevented) return;
        const targetId = button.getAttribute("commandfor");
        const target = targetId ? document.getElementById(targetId) : null;
        if (target) copyFromTarget(button, target);
      });
    }

    const onLiveTest = async () => {
      const key = testInput?.value.trim();
      if (!key) {
        showToast("Ingresa una API key para ejecutar la prueba.", "error");
        return;
      }
      testOut.hidden = false;
      testOut.textContent = "Consultando /api/v1/data/sightings?limit=3 …";
      try {
        const res = await fetch(`${getApiBaseUrl()}/api/v1/data/sightings?limit=3`, {
          headers: { "x-api-key": key },
        });
        const remaining = res.headers.get("x-ratelimit-remaining");
        const body = await res.json();
        testOut.textContent = `HTTP ${res.status} (Cuota restante hoy: ${remaining ?? "—"})\n${JSON.stringify(body, null, 2)}`;
      } catch (err) {
        testOut.textContent = `Error: ${err.message}`;
      }
    };

    // Abrir modal nativo de confirmación antes de revocar la API Key
    const offRevokeClick = delegate(root, "click", "[data-revoke-key]", (_e, btn) => {
      pendingRevokeId = btn.dataset.revokeKey;
      pendingRevokeBtn = btn;
      if (dialogNameEl) dialogNameEl.textContent = btn.dataset.revokeName || "API Key";
      if (dialogPrefixEl) dialogPrefixEl.textContent = `${btn.dataset.revokePrefix || "bfy_live_"}…`;

      if (revokeDialog && typeof revokeDialog.showModal === "function") {
        revokeDialog.returnValue = "";
        revokeDialog.showModal();
      }
    });

    const onDialogClose = async () => {
      if (!revokeDialog) return;
      const choice = revokeDialog.returnValue;
      revokeDialog.returnValue = "";
      if (choice !== "confirm" || !pendingRevokeId) {
        pendingRevokeId = null;
        pendingRevokeBtn = null;
        return;
      }

      const idToRevoke = pendingRevokeId;
      const triggerBtn = pendingRevokeBtn;
      pendingRevokeId = null;
      pendingRevokeBtn = null;

      try {
        if (triggerBtn) triggerBtn.disabled = true;
        await revokeExistingApiKey(idToRevoke);
        showToast("API Key eliminada correctamente.");
        router.render();
      } catch (err) {
        showToast(err.message || "No se pudo eliminar la llave", "error");
        if (triggerBtn) triggerBtn.disabled = false;
      }
    };

    revokeDialog?.addEventListener("close", onDialogClose);

    // Respaldo light-dismiss cuando closedBy no está disponible en HTMLDialogElement
    let offBackdropDismiss = () => {};
    if (
      revokeDialog &&
      typeof window.HTMLDialogElement !== "undefined" &&
      !("closedBy" in window.HTMLDialogElement.prototype)
    ) {
      const isOutside = (e) => {
        const r = revokeDialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      const onDown = (e) => {
        pressedOutside = isOutside(e);
      };
      const onUp = (e) => {
        if (pressedOutside && isOutside(e)) revokeDialog.close();
      };
      revokeDialog.addEventListener("pointerdown", onDown);
      revokeDialog.addEventListener("pointerup", onUp);
      offBackdropDismiss = () => {
        revokeDialog.removeEventListener("pointerdown", onDown);
        revokeDialog.removeEventListener("pointerup", onUp);
      };
    }

    form?.addEventListener("submit", onCreate);
    testBtn?.addEventListener("click", onLiveTest);

    return () => {
      offCopyListener();
      offRevokeClick();
      offBackdropDismiss();
      revokeDialog?.removeEventListener("close", onDialogClose);
      form?.removeEventListener("submit", onCreate);
      testBtn?.removeEventListener("click", onLiveTest);
    };
  },
};

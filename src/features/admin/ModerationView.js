import { escapeHtml, delegate, showToast } from "../../core/dom.js";
import { fetchModerationQueue, submitModerationVerdict } from "../../services/subscriptionService.js";
import { ValidationBadge, ErrorCard, EmptyState } from "../../components/ui.js";
import { icon } from "../../components/icons.js";
import { formatDate } from "../../utils/format.js";

const STATUS_TABS = [
  { value: "flagged", label: "En revisión (Flagged)", iconName: "flag" },
  { value: "pending", label: "Pendientes IA", iconName: "clock" },
  { value: "rejected", label: "Rechazados", iconName: "x-circle" },
  { value: "approved", label: "Aprobados", iconName: "check-circle" },
];

export const ModerationView = {
  async render() {
    const status = new URLSearchParams(window.location.search).get("status") || "flagged";

    try {
      const data = await fetchModerationQueue(status);
      const items = data.items || [];

      return `
        <section>
          <div class="page-header">
            <div>
              <h2>Cola de Revisión de Avistamientos</h2>
              <p class="page-subtitle">
                Ningún rechazo automático es irreversible: revisa los puntajes de imagen, anomalía y texto y confirma el veredicto final.
              </p>
            </div>
          </div>

          <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom: var(--sp-lg);" role="group" aria-label="Bandejas de moderación">
            ${STATUS_TABS.map(
              (t) => `
                <button
                  type="button"
                  class="chip ${status === t.value ? "chip--active" : ""}"
                  data-mod-tab="${escapeHtml(t.value)}"
                >
                  ${icon(t.iconName, { size: 13 })}
                  <span>${escapeHtml(t.label)}</span>
                </button>
              `
            ).join("")}
          </div>

          ${
            items.length === 0
              ? EmptyState({
                  title: "Sin avistamientos en esta bandeja",
                  subtitle: "Selecciona otra pestaña de estado para inspeccionar registros.",
                  iconName: "shield-check",
                })
              : `
                <div class="grid-moderation">
                  ${items
                    .map((s) => {
                      const latestVal = (s.sighting_validations || [])[0] || null;
                      return `
                        <article class="card" data-sighting-row="${escapeHtml(s.id)}" style="display:flex; flex-direction:column; gap:10px;">
                          <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:8px;">
                            <div>
                              <h3 style="margin:0;">
                                ${escapeHtml(s.birds?.common_name || "Especie")} <em style="font-weight:500; color:var(--text-secondary);">(${escapeHtml(s.birds?.scientific_name || "")})</em>
                              </h3>
                              <small style="color: var(--text-secondary);">
                                Por @${escapeHtml(s.users?.username || "usuario")} · ${escapeHtml(formatDate(s.sighting_date, { withTime: true }))} · Fuente: ${escapeHtml(s.source)}
                              </small>
                            </div>
                            ${ValidationBadge(s.validation_status, s.ai_confidence)}
                          </div>

                          <p style="color: var(--text-secondary); margin:0;">${escapeHtml(s.description || "Sin descripción textual.")}</p>

                          ${
                            latestVal
                              ? `
                              <div class="card card--compact card--subtle" style="font-size: var(--fs-xs); display:flex; flex-wrap:wrap; gap:12px;">
                                <span>${icon("cpu", { size: 13 })} <strong>Modelo:</strong> ${escapeHtml(latestVal.model_version)}</span>
                                <span><strong>Imagen:</strong> <code>${escapeHtml(latestVal.species_score ?? "N/A")}</code></span>
                                <span><strong>Anomalía:</strong> <code>${escapeHtml(latestVal.anomaly_score ?? "N/A")}</code></span>
                                <span><strong>Texto:</strong> <code>${escapeHtml(latestVal.text_score ?? "N/A")}</code></span>
                              </div>
                            `
                              : ""
                          }

                          <div style="display:flex; gap:8px; flex-wrap:wrap; margin-block-start:auto;">
                            <button type="button" class="btn btn--primary btn--sm" data-verdict="approved" data-id="${escapeHtml(s.id)}">
                              ${icon("check-circle", { size: 14 })}
                              <span>Aprobar para repositorio</span>
                            </button>
                            <button type="button" class="btn btn--secondary btn--sm" data-verdict="flagged" data-id="${escapeHtml(s.id)}">
                              ${icon("flag", { size: 14 })}
                              <span>Mantener en revisión</span>
                            </button>
                            <button type="button" class="btn btn--danger btn--sm" data-verdict="rejected" data-id="${escapeHtml(s.id)}">
                              ${icon("x-circle", { size: 14 })}
                              <span>Rechazar avistamiento</span>
                            </button>
                          </div>
                        </article>
                      `;
                    })
                    .join("")}
                </div>
              `
          }
        </section>
      `;
    } catch (err) {
      return ErrorCard({
        title: "No se pudo cargar la cola de moderación",
        message: err.message,
        retryHref: "/admin/moderacion",
      });
    }
  },

  mount(root, _params, { router }) {
    const offTab = delegate(root, "click", "[data-mod-tab]", (_e, btn) => {
      router.navigate(`/admin/moderacion?status=${btn.dataset.modTab}`, { replace: true });
    });

    const offVerdict = delegate(root, "click", "[data-verdict]", async (_e, btn) => {
      const id = btn.dataset.id;
      const verdict = btn.dataset.verdict;
      try {
        btn.disabled = true;
        await submitModerationVerdict(id, { verdict });
        showToast(`Veredicto '${verdict}' aplicado.`);
        router.render();
      } catch (err) {
        showToast(err.message || "Error al actualizar veredicto", "error");
        btn.disabled = false;
      }
    });

    return () => {
      offTab();
      offVerdict();
    };
  },
};

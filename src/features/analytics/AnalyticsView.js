import { escapeHtml, showToast } from "../../core/dom.js";
import { store } from "../../core/store.js";
import {
  fetchBasicStats,
  fetchAdvancedOverview,
  fetchAdvancedTimeseries,
  fetchAdvancedPatterns,
  downloadApprovedCsv,
} from "../../services/statsService.js";
import { apiClient } from "../../services/apiClient.js";
import { fetchCatalog } from "../../services/birdsService.js";
import { StatCard, PremiumGate, ErrorCard, ObserverAvatar } from "../../components/ui.js";
import { icon } from "../../components/icons.js";
import {
  renderBarList,
  renderLineChartSvg,
  renderSeasonalityMatrix,
} from "./charts.js";
import {
  renderGoogleMapSection,
  mountGoogleMapSection,
} from "../../services/googleMapsService.js";
import { formatNumber } from "../../utils/format.js";

export const AnalyticsView = {
  async render() {
    const qs = new URLSearchParams(window.location.search);
    const selectedBird = qs.get("bird_id") || "";
    const granularity = qs.get("granularity") || "month";
    const canAdvanced = store.hasFeature("advanced_stats");

    try {
      const sightingQs = new URLSearchParams({ limit: "200" });
      if (selectedBird) sightingQs.set("bird_id", selectedBird);
      const [basic, mapSightingsRes] = await Promise.all([
        fetchBasicStats({ bird_id: selectedBird || undefined }),
        apiClient.get(`/api/v1/sightings?${sightingQs.toString()}`).catch(() => ({ sightings: [] })),
      ]);

      let advOverview = null;
      let advSeries = null;
      let advPatterns = null;
      let birdsList = [];

      if (canAdvanced) {
        const [ov, ts, pat, cat] = await Promise.all([
          fetchAdvancedOverview(),
          fetchAdvancedTimeseries({ bird_id: selectedBird || undefined, granularity }),
          fetchAdvancedPatterns({ bird_id: selectedBird || undefined }),
          fetchCatalog({ pageSize: 50 }),
        ]);
        advOverview = ov;
        advSeries = ts;
        advPatterns = pat;
        birdsList = cat.items || [];
      }

      const s = basic.summary || {};
      const richSightings = mapSightingsRes.sightings || [];
      this._lastMapPoints =
        richSightings.length > 0 ? richSightings : basic.geoPoints || [];
      this._lastTotalAll = Number(s.total_sightings || this._lastMapPoints.length);
      this._lastHasFilter = Boolean(selectedBird);
      this._lastIsDensity = false;

      return `
        <section>
          <div class="page-header">
            <div>
              <h2>Analíticas del Repositorio de Avistamientos</h2>
              <p class="page-subtitle">
                Métricas calculadas sobre <code>public.sightings</code> (únicamente registros validados como
                <code>approved</code> y con ubicaciones privadas protegidas).
              </p>
            </div>
            ${
              canAdvanced && store.hasFeature("export_csv")
                ? `<button type="button" id="btn-export-csv" class="btn btn--primary btn--sm">${icon("download", { size: 15 })}<span>Exportar dataset limpio (CSV)</span></button>`
                : ""
            }
          </div>

          <div class="grid-stats">
            ${StatCard({
              label: "Total Avistamientos Limpios",
              value: formatNumber(s.total_sightings),
              hint: "Registros aprobados por IA",
              iconName: "shield-check",
            })}
            ${StatCard({
              label: "Riqueza Observada",
              value: `${formatNumber(s.unique_species)} especies`,
              hint: `De ${formatNumber(s.catalog_species)} en catálogo`,
              iconName: "feather",
            })}
            ${StatCard({
              label: "Últimos 30 Días",
              value: formatNumber(s.sightings_last_30d),
              hint: "Actividad reciente confirmada",
              iconName: "trending-up",
            })}
            ${StatCard({
              label: "Observadores Activos",
              value: formatNumber(s.active_observers),
              hint: `Confianza IA media: ${Math.round(Number(s.avg_ai_confidence || 0) * 100)}%`,
              iconName: "users",
            })}
          </div>

          <div class="grid-2col" style="margin-bottom: var(--sp-lg);">
            <article class="card">
              <h3 style="margin:0 0 var(--sp-md);">Top 5 especies más observadas</h3>
              ${renderBarList(basic.topSpecies, {
                labelKey: "common_name",
                valueKey: "sighting_count",
              })}
            </article>

            <article class="card">
              <h3 style="margin:0 0 var(--sp-md);">Actividad diaria (últimos 30 días)</h3>
              ${renderLineChartSvg(basic.dailyActivity, {
                xKey: "day",
                yKey: "sighting_count",
              })}
            </article>
          </div>

          <article class="card" style="margin-bottom: var(--sp-xl);">
            <h3 style="margin:0 0 12px;">Ubicación geográfica de aves registradas</h3>
            ${renderGoogleMapSection({
              mapId: "analytics-geo-map",
              points: this._lastMapPoints,
              totalAllCount: this._lastTotalAll,
              hasActiveFilter: this._lastHasFilter,
              isDensity: false,
              height: 430,
            })}
          </article>

          ${
            !canAdvanced
              ? PremiumGate({
                  title: "Desbloquea Analíticas Científicas Profundas (Plan Premium)",
                  description:
                    "Accede a índices ecológicos de Shannon-Wiener y Simpson, series temporales por especie, matriz de estacionalidad anual, patrón horario, especies raras, ranking de engagement comunitario, auditoría de calidad IA y descarga CSV.",
                })
              : `
                <div class="card card--compact card--subtle" style="margin-bottom: var(--sp-lg); display:flex; flex-wrap:wrap; gap:14px; align-items:flex-end;">
                  <div style="flex: 1 1 260px;">
                    <label for="adv-bird-select">Filtrar evolución y patrón horario por especie</label>
                    <select id="adv-bird-select">
                      <option value="">Todas las especies del repositorio</option>
                      ${birdsList
                        .map(
                          (b) => `
                          <option value="${escapeHtml(b.id)}" ${selectedBird === b.id ? "selected" : ""}>
                            ${escapeHtml(b.common_name)} (${escapeHtml(b.scientific_name)})
                          </option>
                        `
                        )
                        .join("")}
                    </select>
                  </div>
                  <div style="flex: 0 1 200px;">
                    <label for="adv-granularity-select">Granularidad temporal</label>
                    <select id="adv-granularity-select">
                      <option value="month" ${granularity === "month" ? "selected" : ""}>Mensual</option>
                      <option value="week" ${granularity === "week" ? "selected" : ""}>Semanal</option>
                      <option value="day" ${granularity === "day" ? "selected" : ""}>Diaria</option>
                    </select>
                  </div>
                </div>

                <div class="grid-stats">
                  ${StatCard({
                    label: "Índice Shannon-Wiener (H')",
                    value: formatNumber(advOverview.diversity?.shannon_wiener_h, 3),
                    hint: "Diversidad alfa del ecosistema",
                    iconName: "layers",
                  })}
                  ${StatCard({
                    label: "Índice de Simpson (1 - D)",
                    value: formatNumber(advOverview.diversity?.simpson_diversity, 3),
                    hint: "Probabilidad interespecífica",
                    iconName: "sparkles",
                  })}
                  ${StatCard({
                    label: "Equitatividad de Pielou (J')",
                    value: formatNumber(advOverview.diversity?.pielou_evenness, 3),
                    hint: "Uniformidad entre especies",
                    iconName: "bar-chart",
                  })}
                  ${StatCard({
                    label: "Tasa de Aprobación IA",
                    value: `${
                      advOverview.validationQuality?.total_evaluated_pool
                        ? Math.round(
                            (advOverview.validationQuality.approved /
                              advOverview.validationQuality.total_evaluated_pool) *
                              100
                          )
                        : 0
                    }%`,
                    hint: `${advOverview.validationQuality?.flagged || 0} marcados · ${
                      advOverview.validationQuality?.rejected || 0
                    } rechazados`,
                    iconName: "cpu",
                  })}
                </div>

                <div class="grid-2col" style="margin-bottom: var(--sp-lg);">
                  <article class="card">
                    <h3 style="margin:0 0 var(--sp-md);">Serie temporal de avistamientos (${escapeHtml(granularity)})</h3>
                    ${renderLineChartSvg(advSeries?.series || [], {
                      xKey: "period_start",
                      yKey: "sighting_count",
                    })}
                  </article>

                  <article class="card">
                    <h3 style="margin:0 0 var(--sp-md);">Patrón de actividad por hora del día (BCS)</h3>
                    ${renderLineChartSvg(advPatterns?.hourlyPattern || [], {
                      xKey: "hour_of_day",
                      yKey: "sighting_count",
                    })}
                  </article>
                </div>

                <article class="card" style="margin-bottom: var(--sp-lg);">
                  <h3 style="margin:0 0 var(--sp-md);">Matriz de Estacionalidad (Mes × Especie)</h3>
                  ${renderSeasonalityMatrix(advPatterns?.seasonality || [])}
                </article>

                <div class="grid-2col" style="margin-bottom: var(--sp-lg);">
                  <article class="card">
                    <h3 style="margin:0 0 var(--sp-md);">Especies menos frecuentes (Rarezas)</h3>
                    ${renderBarList(advOverview.rareAndFirst?.rare_species || [], {
                      labelKey: "common_name",
                      valueKey: "sighting_count",
                    })}
                  </article>

                  <article class="card">
                    <h3 style="margin:0 0 8px;">Auditoría de validación por fuente</h3>
                    <p class="page-subtitle" style="margin-bottom:12px;">
                      Pool evaluado: <strong>${advOverview.validationQuality?.total_evaluated_pool || 0}</strong> reportes ·
                      Aprobados: <strong>${advOverview.validationQuality?.approved || 0}</strong> ·
                      En revisión: <strong>${advOverview.validationQuality?.flagged || 0}</strong> ·
                      Rechazados: <strong>${advOverview.validationQuality?.rejected || 0}</strong>
                    </p>
                    ${renderBarList(
                      Object.entries(advOverview.validationQuality?.by_source || {}).map(
                        ([source, count]) => ({ source: `Fuente: ${source}`, count })
                      ),
                      { labelKey: "source", valueKey: "count" }
                    )}
                  </article>
                </div>

                <article class="card">
                  <h3 style="margin:0 0 var(--sp-md);">Ranking de Observadores y Engagement Comunitario</h3>
                  <div class="data-table-wrap" tabindex="0" role="region" aria-label="Ranking de observadores y engagement comunitario">
                    <table class="data-table">
                      <thead>
                        <tr>
                          <th>Observador</th>
                          <th>Nivel</th>
                          <th>Avistamientos IA</th>
                          <th>Especies únicas</th>
                          <th>Reacciones</th>
                          <th>Comentarios</th>
                          <th>Engagement / avist.</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${(advOverview.observers || [])
                          .map(
                            (o) => `
                            <tr>
                              <td>
                                <div style="display:flex; align-items:center; gap:8px;">
                                  ${ObserverAvatar({ userId: o.user_id, username: o.username })}
                                  <strong>@${escapeHtml(o.username)}</strong>
                                </div>
                              </td>
                              <td><span class="badge badge--free">${escapeHtml(o.user_level)}</span></td>
                              <td>${escapeHtml(formatNumber(o.approved_sightings))}</td>
                              <td>${escapeHtml(formatNumber(o.unique_species))}</td>
                              <td><span style="display:inline-flex; align-items:center; gap:4px;">${icon("heart", { size: 13 })} ${escapeHtml(formatNumber(o.reactions_received))}</span></td>
                              <td><span style="display:inline-flex; align-items:center; gap:4px;">${icon("message-circle", { size: 13 })} ${escapeHtml(formatNumber(o.comments_received))}</span></td>
                              <td><strong>${escapeHtml(o.engagement_per_sighting)}</strong></td>
                            </tr>
                          `
                          )
                          .join("")}
                      </tbody>
                    </table>
                  </div>
                </article>
              `
          }
        </section>
      `;
    } catch (err) {
      return ErrorCard({
        title: "No se pudieron cargar las analíticas",
        message: err.message,
        retryHref: "/estadisticas",
      });
    }
  },

  mount(root, _params, { router }) {
    const unmountMap = mountGoogleMapSection(root, {
      mapId: "analytics-geo-map",
      points: this._lastMapPoints || [],
      isDensity: false,
      onShowAll: () => {
        if (this._lastHasFilter) {
          router.navigate("/estadisticas", { replace: true });
          return true;
        }
        return false;
      },
    });
    const birdSel = root.querySelector("#adv-bird-select");
    const granSel = root.querySelector("#adv-granularity-select");
    const exportBtn = root.querySelector("#btn-export-csv");

    const updateRoute = () => {
      const qs = new URLSearchParams();
      if (birdSel?.value) qs.set("bird_id", birdSel.value);
      if (granSel?.value) qs.set("granularity", granSel.value);
      router.navigate(`/estadisticas${qs.toString() ? `?${qs.toString()}` : ""}`, {
        replace: true,
      });
    };

    const onExport = async () => {
      try {
        exportBtn.disabled = true;
        exportBtn.innerHTML = `${icon("clock", { size: 15 })}<span>Generando CSV…</span>`;
        await downloadApprovedCsv({ bird_id: birdSel?.value || undefined });
        showToast("Dataset CSV descargado exitosamente.");
      } catch (err) {
        showToast(err.message || "Error al exportar CSV", "error");
      } finally {
        exportBtn.disabled = false;
        exportBtn.innerHTML = `${icon("download", { size: 15 })}<span>Exportar dataset limpio (CSV)</span>`;
      }
    };

    birdSel?.addEventListener("change", updateRoute);
    granSel?.addEventListener("change", updateRoute);
    exportBtn?.addEventListener("click", onExport);

    return () => {
      unmountMap();
      birdSel?.removeEventListener("change", updateRoute);
      granSel?.removeEventListener("change", updateRoute);
      exportBtn?.removeEventListener("click", onExport);
    };
  },
};

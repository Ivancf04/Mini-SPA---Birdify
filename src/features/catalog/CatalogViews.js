import { escapeHtml, delegate } from "../../core/dom.js";
import { KEYS, getSession, setSession } from "../../utils/storage.js";
import { fetchCatalog, fetchBirdDetail } from "../../services/birdsService.js";
import {
  BirdCard,
  ErrorCard,
  EmptyState,
  PremiumGate,
  ObserverAvatar,
  ValidationBadge,
} from "../../components/ui.js";
import { icon } from "../../components/icons.js";
import { formatDate } from "../../utils/format.js";
import { compartirFicha } from "../../utils/share.js";
import {
  renderGoogleMapSection,
  mountGoogleMapSection,
} from "../../services/googleMapsService.js";

const SEASONS = [
  { value: "", label: "Todas" },
  { value: "Residente", label: "Residentes" },
  { value: "Invierno", label: "Invierno" },
  { value: "Verano", label: "Primavera / Verano" },
];

export const CatalogView = {
  async render() {
    const params = new URLSearchParams(window.location.search);
    // Conserva persistencia en sessionStorage vista en clase (Ejercicio 3)
    const search = params.has("q") ? params.get("q") : getSession(KEYS.HOME_SEARCH, "");
    const season = params.get("season") || "";

    try {
      const data = await fetchCatalog({ search, season, pageSize: 50 });
      return `
        <section>
          <div class="page-header">
            <div>
              <h2>Catálogo Ornitológico</h2>
              <p class="page-subtitle">
                ${escapeHtml(data.total)} especies registradas en el repositorio Birdify
                ${data.fromCache ? " · Mostrando copia offline guardada" : ""}
              </p>
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <a href="/avistamientos?view=map" data-link class="btn btn--secondary btn--sm">
                <span>Mapa de todas las aves</span>
              </a>
              <a href="/avistamientos" data-link class="btn btn--primary btn--sm">
                ${icon("binoculars", { size: 15 })}
                <span>Ver feed de avistamientos</span>
              </a>
            </div>
          </div>

          <div class="catalog-toolbar card card--compact">
            <div class="search-box input-with-icon">
              <span class="input-icon" aria-hidden="true">${icon("search", { size: 17 })}</span>
              <input
                type="search"
                id="home-search"
                placeholder="Buscar por nombre común o científico (ej. Xantus, Pandion)…"
                value="${escapeHtml(search)}"
                aria-label="Buscar especie"
              />
            </div>
            <div class="catalog-chips" role="group" aria-label="Filtrar por temporada">
              ${SEASONS.map(
                (s) => `
                  <button
                    type="button"
                    class="chip ${season === s.value ? "chip--active" : ""}"
                    data-season="${escapeHtml(s.value)}"
                  >
                    ${escapeHtml(s.label)}
                  </button>
                `
              ).join("")}
            </div>
          </div>

          <div id="catalog-grid">
            ${
              data.items.length > 0
                ? `<div class="grid-cards">${data.items.map((b) => BirdCard(b)).join("")}</div>`
                : EmptyState({
                    title: "Sin coincidencias en el catálogo",
                    subtitle: "Prueba con otro término taxonómico o limpia el filtro de temporada.",
                    iconName: "search",
                  })
            }
          </div>
        </section>
      `;
    } catch (err) {
      return ErrorCard({
        title: "No fue posible cargar el catálogo",
        message: err.message,
        retryHref: "/catalogo",
      });
    }
  },

  mount(root, _params, { router }) {
    let debounceId = null;
    const searchInput = root.querySelector("#home-search");

    const applyFilters = (nextSearch, nextSeason) => {
      setSession(KEYS.HOME_SEARCH, nextSearch);
      const qs = new URLSearchParams();
      if (nextSearch) qs.set("q", nextSearch);
      if (nextSeason) qs.set("season", nextSeason);
      const suffix = qs.toString() ? `?${qs.toString()}` : "";
      router.navigate(`/catalogo${suffix}`, { replace: true });
    };

    const onInput = () => {
      const val = searchInput.value;
      setSession(KEYS.HOME_SEARCH, val);
      clearTimeout(debounceId);
      debounceId = setTimeout(() => {
        const activeChip = root.querySelector(".chip--active");
        applyFilters(val.trim(), activeChip?.dataset.season || "");
      }, 320);
    };

    searchInput?.addEventListener("input", onInput);
    const offChip = delegate(root, "click", "[data-season]", (_e, btn) => {
      applyFilters(searchInput?.value.trim() || "", btn.dataset.season || "");
    });

    return () => {
      clearTimeout(debounceId);
      searchInput?.removeEventListener("input", onInput);
      offChip();
    };
  },
};

export const BirdDetailView = {
  async render(params) {
    try {
      const { bird, fromCache } = await fetchBirdDetail(params.id);
      this._lastSightings = (bird.detailed?.recent_sightings || []).map((s) => ({
        ...s,
        bird_id: bird.id,
        birdName: bird.common_name,
        scientific_name: bird.scientific_name,
        user: s.observer,
      }));

      return `
        <section>
          <div style="margin-bottom: var(--sp-md);">
            <a href="/catalogo" data-link class="btn btn--secondary btn--sm">
              ${icon("arrow-left", { size: 15 })}
              <span>Volver al catálogo</span>
            </a>
          </div>

          <div class="card bird-detail-hero">
            <div class="bird-detail-photo">
              ${
                bird.image_url
                  ? `<img src="${escapeHtml(bird.image_url)}" alt="${escapeHtml(bird.common_name)}" />`
                  : `<div class="bird-card__placeholder"><img src="icons/bird-mark-white.png" alt="" aria-hidden="true" /></div>`
              }
            </div>
            <div>
              <h2 class="bird-detail-title">${escapeHtml(bird.common_name)}</h2>
              <p class="bird-detail-scientific">
                ${escapeHtml(bird.scientific_name)}
                <span style="font-style:normal; color:var(--text-muted); font-size:var(--fs-sm);">
                  · ${escapeHtml(bird.season || "Residente")}
                  ${bird.family_name ? ` · Familia ${escapeHtml(bird.family_name)}` : ""}
                  ${bird.conservation_status ? ` · UICN ${escapeHtml(bird.conservation_status)}` : ""}
                  ${fromCache ? " · Copia offline" : ""}
                </span>
              </p>
              <p style="color: var(--text-secondary); margin-bottom:0;">
                ${escapeHtml(bird.detailed ? bird.detailed.full_description : bird.summary_description)}
              </p>
              <div class="bird-detail-actions">
                <a
                  href="/avistamientos?bird_id=${encodeURIComponent(bird.id)}"
                  data-link
                  class="btn btn--primary"
                >
                  ${icon("binoculars", { size: 16 })}
                  <span>Ver avistamientos móviles</span>
                </a>
                <button
                  type="button"
                  class="btn btn--secondary"
                  data-share-bird="${escapeHtml(bird.common_name)}"
                  data-share-sci="${escapeHtml(bird.scientific_name)}"
                >
                  ${icon("share-2", { size: 16 })}
                  <span>Compartir ficha</span>
                </button>
              </div>
            </div>
          </div>

          ${
            bird.premiumLocked || !bird.detailed
              ? PremiumGate({
                  title: `Desbloquea la ficha científica completa de ${bird.common_name}`,
                  description:
                    "El Plan Premium incluye hábitat detallado, zonas ideales de observación, estado de conservación y el historial reciente de avistamientos validados por IA.",
                })
              : `
                <div class="detail-meta-grid">
                  <article class="card card--compact detail-meta-card">
                    <h3 style="margin:0;">Hábitat y ecología</h3>
                    <p>${escapeHtml(bird.detailed.habitat_info)}</p>
                  </article>
                  <article class="card card--compact detail-meta-card">
                    <h3 style="margin:0;">Zonas ideales</h3>
                    <p>${escapeHtml(bird.detailed.ideal_zones)}</p>
                  </article>
                  <article class="card card--compact detail-meta-card">
                    <h3 style="margin:0;">Fenología / Temporada</h3>
                    <p>${escapeHtml(bird.detailed.season)}</p>
                  </article>
                </div>

                <section class="card" style="margin-bottom: var(--sp-lg);">
                  <h3 style="margin:0 0 var(--sp-md);">Ubicación de avistamientos de ${escapeHtml(bird.common_name)}</h3>
                  ${renderGoogleMapSection({
                    mapId: "bird-detail-map",
                    points: this._lastSightings,
                    hasActiveFilter: true,
                    height: 360,
                    emptyMessage:
                      "Los avistamientos aprobados de esta especie tienen ubicación reservada o aún no registran coordenadas públicas.",
                  })}
                </section>

                <section class="card">
                  <h3 style="margin:0 0 var(--sp-md);">Avistamientos recientes aprobados (${bird.detailed.recent_sightings.length})</h3>
                  ${
                    bird.detailed.recent_sightings.length === 0
                      ? `<p class="page-subtitle">Aún no hay avistamientos aprobados para esta especie.</p>`
                      : `
                        <div class="data-table-wrap" tabindex="0" role="region" aria-label="Historial de avistamientos aprobados">
                          <table class="data-table">
                            <thead>
                              <tr>
                                <th>Observador</th>
                                <th>Fecha</th>
                                <th>Coordenadas</th>
                                <th>Confianza IA</th>
                                <th>Notas de campo</th>
                              </tr>
                            </thead>
                            <tbody>
                              ${bird.detailed.recent_sightings
                                .map(
                                  (s) => `
                                  <tr>
                                    <td>
                                      <div style="display:flex; align-items:center; gap:8px;">
                                        ${ObserverAvatar({
                                          userId: s.observer?.id,
                                          username: s.observer?.username,
                                          profilePicUrl: s.observer?.profile_pic_url,
                                        })}
                                        <strong>@${escapeHtml(s.observer?.username || "comunidad")}</strong>
                                      </div>
                                    </td>
                                    <td>${escapeHtml(formatDate(s.sighting_date))}</td>
                                    <td>
                                      ${
                                        s.latitude != null
                                          ? `<code>${Number(s.latitude).toFixed(4)}, ${Number(s.longitude).toFixed(4)}</code>`
                                          : `<span class="badge badge--free">${icon("lock", { size: 12 })}<span>Privada</span></span>`
                                      }
                                    </td>
                                    <td>${ValidationBadge("approved", s.ai_confidence)}</td>
                                    <td>${escapeHtml(s.description || "—")}</td>
                                  </tr>
                                `
                                )
                                .join("")}
                            </tbody>
                          </table>
                        </div>
                      `
                  }
                </section>
              `
          }
        </section>
      `;
    } catch (err) {
      return ErrorCard({
        title: "No se pudo abrir la ficha del ave",
        message: err.message,
        retryHref: "/catalogo",
      });
    }
  },

  mount(root, _params, { router }) {
    const unmountMap = mountGoogleMapSection(root, {
      mapId: "bird-detail-map",
      points: this._lastSightings || [],
      onShowAll: () => {
        router.navigate("/avistamientos?view=map");
        return true;
      },
    });
    const offShare = delegate(root, "click", "[data-share-bird]", (_e, btn) => {
      const name = btn.dataset.shareBird || "Especie Birdify";
      const sci = btn.dataset.shareSci || "";
      compartirFicha(
        `Ficha ornitológica: ${name}`,
        `Explora la ficha científica de ${name} (${sci}) en el repositorio Birdify.`,
        window.location.href
      );
    });
    return () => {
      unmountMap();
      offShare();
    };
  },
};

/**
 * Catálogo / Feed de Avistamientos realizados desde la App Móvil Birdify:
 * - Solo lectura en la PWA (la captura de avistamientos ocurre exclusivamente en la app móvil).
 * - Diseño responsivo: columna móvil idéntica al StyleSheet de React Native y vista de escritorio
 *   multicolumna con panel lateral fijo de resumen, especies frecuentes y observadores activos.
 * - Persistencia Offline-First en IndexedDB + filtro de cercanía con Geolocalización ({ lat, lng })
 *   + compartirFicha(titulo, texto, url) + alertas Web Push.
 */

import { BASE_PATH } from "../../config.js";
import { escapeHtml, delegate, showToast } from "../../core/dom.js";
import { apiClient } from "../../services/apiClient.js";
import { getScopedCache, setScopedCache } from "../../services/dbService.js";
import { fetchCatalog } from "../../services/birdsService.js";
import {
  isPushManagerSupported,
  getPushSubscription,
  subscribeToPush,
  unsubscribeFromPush,
} from "../../pwa/pushNotifications.js";
import { obtenerUbicacion } from "../../utils/geolocation.js";
import { compartirFicha } from "../../utils/share.js";
import {
  renderGoogleMapSection,
  mountGoogleMapSection,
} from "../../services/googleMapsService.js";
import { ObserverAvatar, EmptyState } from "../../components/ui.js";
import { formatDate } from "../../utils/format.js";

function distanceKm(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function deduplicateSightings(items = []) {
  const seen = new Set();
  const out = [];
  for (const s of items) {
    const dayKey = s.date || (s.sighting_date ? String(s.sighting_date).slice(0, 10) : "");
    const composite = `${s.user_id}|${s.bird_id}|${dayKey}|${(s.description || "").trim()}`;
    if (seen.has(s.id) || seen.has(composite)) continue;
    seen.add(s.id);
    seen.add(composite);
    out.push(s);
  }
  return out;
}

async function loadMobileSightings({ birdId = "" } = {}) {
  const qs = new URLSearchParams({ limit: "80" });
  if (birdId) qs.set("bird_id", birdId);
  const cacheKey = `mobile-sightings:${qs.toString()}`;

  try {
    const res = await apiClient.get(`/api/v1/sightings?${qs.toString()}`);
    const list = deduplicateSightings(res.sightings || []);
    await setScopedCache("public", cacheKey, list);
    return { sightings: list, fromCache: false };
  } catch (err) {
    const cached = await getScopedCache("public", cacheKey);
    if (cached?.data) {
      return { sightings: deduplicateSightings(cached.data), fromCache: true };
    }
    throw err;
  }
}

function renderFeedSidebar(items = [], activeBirdId = "") {
  const uniqueBirds = new Map();
  const observers = new Map();
  let confidenceSum = 0;
  let confidenceCount = 0;

  for (const s of items) {
    if (s.bird_id) {
      const prev = uniqueBirds.get(s.bird_id) || {
        id: s.bird_id,
        name: s.birdName || "Especie",
        count: 0,
      };
      prev.count += 1;
      uniqueBirds.set(s.bird_id, prev);
    }

    const uname = s.user?.username || "observador";
    const obsPrev = observers.get(uname) || {
      userId: s.user_id,
      username: uname,
      fullname: s.user?.fullname || `@${uname}`,
      profilePicUrl: s.user?.profile_pic_url || null,
      count: 0,
    };
    obsPrev.count += 1;
    observers.set(uname, obsPrev);

    if (s.ai_confidence != null && !Number.isNaN(Number(s.ai_confidence))) {
      confidenceSum += Number(s.ai_confidence);
      confidenceCount += 1;
    }
  }

  const avgConf = confidenceCount > 0 ? `${Math.round((confidenceSum / confidenceCount) * 100)}%` : "—";
  const topSpecies = [...uniqueBirds.values()].sort((a, b) => b.count - a.count).slice(0, 6);
  const topObservers = [...observers.values()].sort((a, b) => b.count - a.count).slice(0, 5);

  return `
    <div class="feed-aside-card">
      <h3 class="feed-aside-card__title">Resumen del feed</h3>
      <div class="feed-kpi-grid">
        <div class="feed-kpi-tile">
          <strong>${escapeHtml(items.length)}</strong>
          <span>Avistamientos</span>
        </div>
        <div class="feed-kpi-tile">
          <strong>${escapeHtml(uniqueBirds.size)}</strong>
          <span>Especies</span>
        </div>
        <div class="feed-kpi-tile">
          <strong>${escapeHtml(observers.size)}</strong>
          <span>Observadores</span>
        </div>
        <div class="feed-kpi-tile">
          <strong>${escapeHtml(avgConf)}</strong>
          <span>Confianza IA</span>
        </div>
      </div>
    </div>

    ${
      topSpecies.length > 0
        ? `
      <div class="feed-aside-card feed-aside__secondary">
        <h3 class="feed-aside-card__title">
          <span>Especies en este feed</span>
          ${
            activeBirdId
              ? `<button type="button" class="btn btn--ghost btn--sm" data-quick-bird="">Ver todas</button>`
              : ""
          }
        </h3>
        <div class="feed-quick-list">
          ${topSpecies
            .map(
              (sp) => `
            <button
              type="button"
              class="chip ${activeBirdId === sp.id ? "chip--active" : ""}"
              data-quick-bird="${escapeHtml(sp.id)}"
            >
              ${escapeHtml(sp.name)} · ${escapeHtml(sp.count)}
            </button>
          `
            )
            .join("")}
        </div>
      </div>
    `
        : ""
    }

    ${
      topObservers.length > 0
        ? `
      <div class="feed-aside-card feed-aside__secondary">
        <h3 class="feed-aside-card__title">
          <span>Comunidad móvil activa</span>
        </h3>
        <ul class="feed-observer-list">
          ${topObservers
            .map(
              (obs) => `
            <li>
              <button type="button" class="feed-observer-btn" data-quick-user="${escapeHtml(obs.username)}">
                <span style="display:inline-flex; align-items:center; gap:8px; min-width:0;">
                  ${ObserverAvatar({
                    userId: obs.userId,
                    username: obs.username,
                    profilePicUrl: obs.profilePicUrl,
                    size: "sm",
                  })}
                  <span style="overflow:clip; text-overflow:ellipsis; white-space:nowrap;">
                    <strong>${escapeHtml(obs.fullname)}</strong>
                    <span style="color:var(--text-muted);"> · @${escapeHtml(obs.username)}</span>
                  </span>
                </span>
                <strong style="color:var(--text-secondary); font-size:var(--fs-xs);">${escapeHtml(obs.count)}</strong>
              </button>
            </li>
          `
            )
            .join("")}
        </ul>
      </div>
    `
        : ""
    }
  `;
}

export function renderFeedPosts(items, userCoords = null) {
  if (!items || items.length === 0) {
    return EmptyState({
      title: "No se encontraron avistamientos móviles",
      subtitle:
        "Aún no hay reportes validados que coincidan con el filtro seleccionado.",
    });
  }

  return items
    .map((s) => {
      const username = s.user?.username || "observador";
      const fullname = s.user?.fullname || `@${username}`;
      const isVerified = Boolean(s.user?.is_verified);
      const photo = s.photo_url || s.birdImageUrl || null;
      const hasCoords = s.latitude != null && s.longitude != null && !s.is_location_private;

      let distanceLabel = "";
      if (userCoords && hasCoords) {
        const km = distanceKm(
          userCoords.lat,
          userCoords.lng,
          Number(s.latitude),
          Number(s.longitude)
        );
        distanceLabel = ` · a ${km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`}`;
      }

      const locationLabel = s.is_location_private
        ? "🔒 Ubicación protegida"
        : hasCoords
          ? `📍 ${Number(s.latitude).toFixed(4)}, ${Number(s.longitude).toFixed(4)}${distanceLabel}`
          : "📍 Baja California Sur";

      return `
        <article class="feed-post" data-sighting-id="${escapeHtml(s.id)}">
          <div class="feed-post__header">
            <div class="feed-post__author">
              ${ObserverAvatar({
                userId: s.user_id,
                username,
                profilePicUrl: s.user?.profile_pic_url,
              })}
              <div class="feed-post__author-meta">
                <span class="feed-post__username">
                  ${escapeHtml(fullname)}
                  ${isVerified ? `<span title="Observador verificado" style="color:var(--color-primary);">✓</span>` : ""}
                </span>
                <span class="feed-post__timestamp">
                  @${escapeHtml(username)} · ${escapeHtml(formatDate(s.sighting_date, { withTime: true }))}
                </span>
              </div>
            </div>
          </div>

          <div class="feed-post__media">
            ${
              photo
                ? `<img src="${escapeHtml(photo)}" alt="${escapeHtml(s.birdName)}" loading="lazy" decoding="async" />`
                : `<div class="bird-card__placeholder"><img src="icons/bird-mark-white.png" alt="" aria-hidden="true" /></div>`
            }
          </div>

          <div class="feed-post__body">
            <div>
              <a href="/aves/${escapeHtml(s.bird_id)}" data-link style="font-family:var(--font-display); font-weight:700; font-size:var(--fs-md); color:var(--color-primary);">
                ${escapeHtml(s.birdName)}
              </a>
              ${s.scientificName ? `<span style="color:var(--text-muted); font-size:var(--fs-xs); font-style:italic;"> · ${escapeHtml(s.scientificName)}</span>` : ""}
            </div>
            ${
              s.description
                ? `<p class="feed-post__description">${escapeHtml(s.description)}</p>`
                : ""
            }
            <span style="font-size:var(--fs-xs); color:var(--text-muted); margin-block-start:auto;">${escapeHtml(locationLabel)}</span>
          </div>

          <footer class="feed-post__footer">
            <div class="feed-post__stats">
              <span class="feed-stat-item" title="Reacciones en la app móvil">
                ♥ ${escapeHtml(s.reactionsCount ?? 0)}
              </span>
              <span class="feed-stat-item" title="Comentarios en la app móvil">
                💬 ${escapeHtml(s.commentsCount ?? 0)}
              </span>
            </div>

            <div style="display:flex; gap:8px; align-items:center;">
              <button
                type="button"
                class="btn btn--secondary btn--sm"
                data-share-bird="${escapeHtml(s.birdName)}"
                data-share-author="${escapeHtml(username)}"
                data-share-bird-id="${escapeHtml(s.bird_id)}"
              >
                Compartir
              </button>
              <a href="/aves/${escapeHtml(s.bird_id)}" data-link class="btn btn--ghost btn--sm">
                Ficha →
              </a>
            </div>
          </footer>
        </article>
      `;
    })
    .join("");
}

export const SightingsFeature = {
  async render() {
    const qs = new URLSearchParams(window.location.search);
    const selectedBirdId = qs.get("bird_id") || "";

    const [feedRes, catalogRes, sub] = await Promise.all([
      loadMobileSightings({ birdId: selectedBirdId }).catch((err) => ({
        sightings: [],
        fromCache: false,
        error: err.message,
      })),
      fetchCatalog({ pageSize: 50 }).catch(() => ({ items: [] })),
      isPushManagerSupported() ? getPushSubscription() : Promise.resolve(null),
    ]);

    const birds = catalogRes.items || [];
    const isPushSubscribed = Boolean(sub);

    return `
      <section class="feed-shell">
        <!-- Píldora flotante idéntica a newPostsBanner del StyleSheet móvil -->
        <button type="button" id="new-posts-banner" class="new-posts-banner" hidden>
          ↑ Nuevos avistamientos móviles disponibles · Actualizar
        </button>

        <div class="feed-toolbar">
          <div>
            <h2 style="margin-bottom:2px;">Avistamientos de la Comunidad Móvil</h2>
            <p class="page-subtitle">
              Registros capturados en campo desde la app móvil Birdify y validados automáticamente por IA
              ${feedRes.fromCache ? " · Mostrando copia local sin conexión" : ""}
            </p>
          </div>

          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            <div class="view-mode-switch" role="group" aria-label="Modo de visualización del feed">
              <button type="button" class="chip chip--active" data-feed-mode="cards">
                Tarjetas
              </button>
              <button type="button" class="chip" data-feed-mode="map">
                Mapa de todas las aves
              </button>
            </div>
            <button type="button" id="btn-ubicacion" class="chip" title="Ordenar por cercanía a mi ubicación actual">
              📍 Cercanos a mí
            </button>
            ${
              isPushManagerSupported()
                ? `
              <button type="button" id="btn-toggle-push" class="chip ${isPushSubscribed ? "chip--active" : ""}">
                ${isPushSubscribed ? "🔔 Push activo" : "🔕 Avisarme nuevos"}
              </button>
            `
                : ""
            }
          </div>
        </div>

        <div id="contenedor-alternativa" style="margin-bottom: 8px;"></div>
        <div id="push-feedback-alert" class="feedback-banner" style="display: none;" role="alert"></div>
        <div id="db-blocked-alert" class="feedback-banner feedback-banner--error" style="display: none;" role="alert">
          ⚠️ Hay otra pestaña abierta con una versión anterior de la base de datos local.
        </div>

        <div class="feed-filters">
          <div class="feed-filters__search">
            <input
              type="search"
              id="feed-search-input"
              placeholder="Filtrar por especie, @observador o descripción…"
              aria-label="Filtrar avistamientos"
            />
          </div>
          <div class="feed-filters__select">
            <select id="feed-bird-filter" aria-label="Filtrar por especie">
              <option value="">Todas las especies (${birds.length})</option>
              ${birds
                .map(
                  (b) => `
                <option value="${escapeHtml(b.id)}" ${selectedBirdId === b.id ? "selected" : ""}>
                  ${escapeHtml(b.common_name)}
                </option>
              `
                )
                .join("")}
            </select>
          </div>
        </div>

        <hr class="header-divider" />

        <div class="feed-workspace">
          <div class="feed-main">
            <div id="feed-map-panel" class="card card--compact" hidden style="margin-bottom: var(--sp-lg);">
              ${renderGoogleMapSection({
                mapId: "sightings-feed-map",
                points: feedRes.sightings,
                totalAllCount: feedRes.sightings.length,
                hasActiveFilter: Boolean(selectedBirdId),
                height: 450,
                emptyMessage:
                  "Los avistamientos actuales tienen ubicación privada o sin coordenadas públicas.",
              })}
            </div>

            <div id="feed-stream" class="feed-stream" data-initial-count="${feedRes.sightings.length}">
              ${renderFeedPosts(feedRes.sightings)}
            </div>
          </div>

          <aside id="feed-aside" class="feed-aside" aria-label="Resumen de actividad del feed">
            ${renderFeedSidebar(feedRes.sightings, selectedBirdId)}
          </aside>
        </div>
      </section>
    `;
  },

  async mount(root, _params, { router }) {
    const qs = new URLSearchParams(window.location.search);
    const selectedBirdId = qs.get("bird_id") || "";

    let allSightings = [];
    let userCoords = null;

    try {
      const initial = await loadMobileSightings({ birdId: selectedBirdId });
      allSightings = initial.sightings;
    } catch {
      allSightings = [];
    }

    const streamEl = root.querySelector("#feed-stream");
    const mapPanelEl = root.querySelector("#feed-map-panel");
    const asideEl = root.querySelector("#feed-aside");
    const searchInput = root.querySelector("#feed-search-input");
    const birdFilter = root.querySelector("#feed-bird-filter");
    const gpsBtn = root.querySelector("#btn-ubicacion");
    const pushBtn = root.querySelector("#btn-toggle-push");
    const newPostsBtn = root.querySelector("#new-posts-banner");
    const altContainer = root.querySelector("#contenedor-alternativa");

    const resetToAllBirds = () => {
      const hadText = Boolean(searchInput?.value.trim());
      if (searchInput) searchInput.value = "";
      if (selectedBirdId) {
        router.navigate("/avistamientos?view=map", { replace: true });
        return true;
      }
      if (hadText) {
        applyLocalFilters();
        return true;
      }
      return false;
    };

    let unmountMap = mountGoogleMapSection(root, {
      mapId: "sightings-feed-map",
      points: allSightings,
      onShowAll: resetToAllBirds,
    });

    const remountFeedMap = (list) => {
      if (!mapPanelEl) return;
      unmountMap();
      const hasFilter = Boolean(selectedBirdId || searchInput?.value.trim());
      mapPanelEl.innerHTML = renderGoogleMapSection({
        mapId: "sightings-feed-map",
        points: list,
        totalAllCount: allSightings.length,
        hasActiveFilter: hasFilter,
        height: 450,
        emptyMessage:
          "Ningún avistamiento filtrado tiene coordenadas públicas para mostrar en el mapa.",
      });
      unmountMap = mountGoogleMapSection(root, {
        mapId: "sightings-feed-map",
        points: list,
        onShowAll: resetToAllBirds,
      });
    };

    if (qs.get("view") === "map" && mapPanelEl && streamEl) {
      mapPanelEl.hidden = false;
      streamEl.hidden = true;
      root.querySelectorAll("[data-feed-mode]").forEach((b) => {
        b.classList.toggle("chip--active", b.dataset.feedMode === "map");
      });
      remountFeedMap(allSightings);
    }

    const applyLocalFilters = () => {
      const term = (searchInput?.value || "").trim().toLowerCase().replace(/^@/, "");
      let list = [...allSightings];

      if (term) {
        list = list.filter(
          (s) =>
            (s.birdName || "").toLowerCase().includes(term) ||
            (s.scientificName || "").toLowerCase().includes(term) ||
            (s.description || "").toLowerCase().includes(term) ||
            (s.user?.username || "").toLowerCase().includes(term) ||
            (s.user?.fullname || "").toLowerCase().includes(term)
        );
      }

      if (userCoords) {
        list.sort((a, b) => {
          const aHas = a.latitude != null && !a.is_location_private;
          const bHas = b.latitude != null && !b.is_location_private;
          if (!aHas && !bHas) return 0;
          if (!aHas) return 1;
          if (!bHas) return -1;
          const dA = distanceKm(userCoords.lat, userCoords.lng, Number(a.latitude), Number(a.longitude));
          const dB = distanceKm(userCoords.lat, userCoords.lng, Number(b.latitude), Number(b.longitude));
          return dA - dB;
        });
      }

      if (streamEl) {
        streamEl.innerHTML = renderFeedPosts(list, userCoords);
      }
      if (asideEl) {
        asideEl.innerHTML = renderFeedSidebar(list, selectedBirdId);
      }
      if (mapPanelEl && !mapPanelEl.hidden) {
        remountFeedMap(list);
      }
    };

    const onBirdChange = () => {
      const nextBird = birdFilter?.value || "";
      router.navigate(
        nextBird ? `/avistamientos?bird_id=${encodeURIComponent(nextBird)}` : "/avistamientos",
        { replace: true }
      );
    };

    // Filtro de cercanía usando obtenerUbicacion() ({ lat, lng }) visto en clase
    const onGps = async () => {
      if (userCoords) {
        userCoords = null;
        gpsBtn.classList.remove("chip--active");
        if (altContainer) altContainer.innerHTML = "";
        applyLocalFilters();
        return;
      }

      if (navigator.permissions?.query) {
        const estadoPermiso = await navigator.permissions.query({ name: "geolocation" });
        if (estadoPermiso.state === "denied") {
          altContainer.innerHTML =
            '<p style="color: var(--color-danger); font-size: 13px; margin:0;">Ubicación bloqueada en el navegador. Habilítala en permisos del sitio para ordenar por cercanía.</p>';
          return;
        }
      }

      if (confirm("Birdify usará tu ubicación actual para mostrarte primero los avistamientos móviles más cercanos. ¿Continuar?")) {
        try {
          const coordenadas = await obtenerUbicacion();
          userCoords = { lat: coordenadas.lat, lng: coordenadas.lng };
          gpsBtn.classList.add("chip--active");
          altContainer.innerHTML = `<p style="color: var(--color-primary); font-size: 13px; margin:0;">Ordenando avistamientos cercanos a (${coordenadas.lat.toFixed(3)}, ${coordenadas.lng.toFixed(3)}).</p>`;
          applyLocalFilters();
        } catch (error) {
          alert(error.message);
          altContainer.innerHTML =
            '<p style="color: var(--color-danger); font-size: 13px; margin:0;">No fue posible obtener la ubicación GPS.</p>';
        }
      }
    };

    const onPush = async () => {
      const feedbackEl = root.querySelector("#push-feedback-alert");
      pushBtn.disabled = true;
      try {
        const currentSub = await getPushSubscription();
        if (currentSub) {
          const res = await unsubscribeFromPush();
          if (res.ok) {
            pushBtn.textContent = "🔕 Avisarme nuevos";
            pushBtn.classList.remove("chip--active");
            if (feedbackEl) {
              feedbackEl.style.display = "block";
              feedbackEl.className = "feedback-banner";
              feedbackEl.textContent = "Avisos push desactivados en este dispositivo.";
            }
          }
        } else {
          const res = await subscribeToPush();
          if (res.ok) {
            pushBtn.textContent = "🔔 Push activo";
            pushBtn.classList.add("chip--active");
            if (feedbackEl) {
              feedbackEl.style.display = "block";
              feedbackEl.className = "feedback-banner";
              feedbackEl.textContent =
                "¡Listo! Recibirás notificaciones cuando se registren nuevos avistamientos desde la app móvil.";
            }
          } else if (feedbackEl) {
            feedbackEl.style.display = "block";
            feedbackEl.className = "feedback-banner feedback-banner--error";
            feedbackEl.textContent = res.error || "No se pudo activar Push.";
          }
        }
      } finally {
        pushBtn.disabled = false;
      }
    };

    // Web Share API con los 3 parámetros vistos en clase
    const offShare = delegate(root, "click", "[data-share-bird]", (_e, btn) => {
      const birdName = btn.dataset.shareBird || "Ave en Birdify";
      const author = btn.dataset.shareAuthor || "comunidad";
      const birdId = btn.dataset.shareBirdId || "";
      const relativePath = birdId ? `aves/${encodeURIComponent(birdId)}` : "avistamientos";
      const shareUrl = new URL(`${BASE_PATH}${relativePath}`, window.location.origin).href;
      compartirFicha(
        `Avistamiento de ${birdName} en Birdify`,
        `Observación móvil de ${birdName} reportada por @${author} y validada en Birdify.`,
        shareUrl
      );
    });

    const offQuickBird = delegate(root, "click", "[data-quick-bird]", (_e, btn) => {
      const nextBird = btn.dataset.quickBird || "";
      router.navigate(
        nextBird ? `/avistamientos?bird_id=${encodeURIComponent(nextBird)}` : "/avistamientos",
        { replace: true }
      );
    });

    const offQuickUser = delegate(root, "click", "[data-quick-user]", (_e, btn) => {
      const uname = btn.dataset.quickUser || "";
      if (searchInput) {
        const current = searchInput.value.trim().replace(/^@/, "");
        searchInput.value = current.toLowerCase() === uname.toLowerCase() ? "" : `@${uname}`;
        applyLocalFilters();
      }
    });

    const offMode = delegate(root, "click", "[data-feed-mode]", (_e, btn) => {
      const mode = btn.dataset.feedMode;
      root.querySelectorAll("[data-feed-mode]").forEach((b) => {
        b.classList.toggle("chip--active", b.dataset.feedMode === mode);
      });
      if (mapPanelEl && streamEl) {
        if (mode === "map") {
          mapPanelEl.hidden = false;
          streamEl.hidden = true;
          applyLocalFilters();
        } else {
          mapPanelEl.hidden = true;
          streamEl.hidden = false;
        }
      }
    });

    const onRefreshNewPosts = async () => {
      if (newPostsBtn) {
        newPostsBtn.hidden = true;
        newPostsBtn.setAttribute("hidden", "");
      }
      try {
        const fresh = await loadMobileSightings({ birdId: selectedBirdId });
        allSightings = fresh.sightings;
        latestTopId = allSightings[0]?.id || latestTopId;
        applyLocalFilters();
        root.scrollIntoView({ behavior: "smooth", block: "start" });
        showToast("Feed actualizado con los avistamientos más recientes.");
      } catch {
        showToast("Sin conexión: mostrando copia local guardada.", "error");
      }
    };

    const onSwPushReceived = (event) => {
      if (event.data?.type === "PUSH_RECEIVED" && newPostsBtn) {
        newPostsBtn.hidden = false;
        newPostsBtn.removeAttribute("hidden");
      }
    };

    let latestTopId = allSightings[0]?.id || null;
    const pollTimer = setInterval(async () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      try {
        const qsPoll = new URLSearchParams({ limit: "1" });
        if (selectedBirdId) qsPoll.set("bird_id", selectedBirdId);
        const res = await apiClient.get(`/api/v1/sightings?${qsPoll.toString()}`);
        const newestId = res.sightings?.[0]?.id || null;
        if (newestId && latestTopId && newestId !== latestTopId && newPostsBtn) {
          newPostsBtn.hidden = false;
          newPostsBtn.removeAttribute("hidden");
        }
      } catch {
        // Silencioso en sondeo de fondo
      }
    }, 45_000);

    searchInput?.addEventListener("input", applyLocalFilters);
    birdFilter?.addEventListener("change", onBirdChange);
    gpsBtn?.addEventListener("click", onGps);
    pushBtn?.addEventListener("click", onPush);
    newPostsBtn?.addEventListener("click", onRefreshNewPosts);
    navigator.serviceWorker?.addEventListener("message", onSwPushReceived);

    return () => {
      clearInterval(pollTimer);
      searchInput?.removeEventListener("input", applyLocalFilters);
      birdFilter?.removeEventListener("change", onBirdChange);
      gpsBtn?.removeEventListener("click", onGps);
      pushBtn?.removeEventListener("click", onPush);
      newPostsBtn?.removeEventListener("click", onRefreshNewPosts);
      navigator.serviceWorker?.removeEventListener("message", onSwPushReceived);
      unmountMap();
      offMode();
      offShare();
      offQuickBird();
      offQuickUser();
    };
  },
};

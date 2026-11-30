/**
 * src/services/googleMapsService.js
 * Mapa interactivo multipin para Birdify PWA:
 * - Muestra TODAS las aves registradas con ubicación pública de forma simultánea en el mapa.
 * - Al hacer clic en cualquier pin del mapa, abre un popup y ficha con los datos exactos del
 *   avistamiento al que corresponde (especie, foto, @observador, fecha, notas y enlace a la ficha).
 * - Incluye botón "Todas las aves registradas" para limpiar filtros individuales y encuadrar todos los pines.
 * - Motor primario: Google Maps JavaScript API cuando `GOOGLE_MAPS_API_KEY` está configurada.
 * - Motor multipin inmediato sin llave: Leaflet 1.9.4 (ESM) para que todos los pines interactivos
 *   funcionen de inmediato sin depender de un iframe de un solo punto.
 * - Modo Offline (`!navigator.onLine`): respaldo vectorial local (`renderGeoMapSvg`).
 */

import { escapeHtml, delegate, showToast } from "../core/dom.js";
import { API_ENDPOINTS, STORAGE_KEY_GMAPS_KEY } from "../config.js";
import { obtenerUbicacion } from "../utils/geolocation.js";
import { formatDate } from "../utils/format.js";
import { renderGeoMapSvg } from "../features/analytics/charts.js";

const LEAFLET_ESM_URL = "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/+esm";
const LEAFLET_CSS_URL = "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css";

const BIRDIFY_DARK_MAP_STYLE = [
  { elementType: "geometry", stylers: [{ color: "#151d17" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#121212" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#9eb0a0" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#0e222d" }] },
  { featureType: "landscape.natural", elementType: "geometry", stylers: [{ color: "#19261b" }] },
  { featureType: "poi.park", elementType: "geometry", stylers: [{ color: "#154212" }] },
  { featureType: "road", elementType: "geometry", stylers: [{ color: "#263128" }] },
];

let cachedRemoteConfig = null;
let gmapsSdkPromise = null;
let loadedGmapsKey = null;
let leafletPromise = null;

export function getStoredGoogleMapsKey() {
  try {
    return (localStorage.getItem(STORAGE_KEY_GMAPS_KEY) || "").trim();
  } catch {
    return "";
  }
}

export function setStoredGoogleMapsKey(key) {
  try {
    const clean = (key || "").trim();
    if (!clean) {
      localStorage.removeItem(STORAGE_KEY_GMAPS_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY_GMAPS_KEY, clean);
    }
    gmapsSdkPromise = null;
    loadedGmapsKey = null;
  } catch {
    // Storage bloqueado
  }
}

export async function resolveGoogleMapsConfig() {
  const localKey = getStoredGoogleMapsKey();
  if (localKey) {
    return { apiKey: localKey, mapId: "", source: "local" };
  }

  if (!cachedRemoteConfig) {
    try {
      const res = await fetch(API_ENDPOINTS.publicConfig());
      if (res.ok) {
        cachedRemoteConfig = await res.json();
      }
    } catch {
      cachedRemoteConfig = null;
    }
  }

  return {
    apiKey: (cachedRemoteConfig?.googleMapsApiKey || "").trim(),
    mapId: (cachedRemoteConfig?.googleMapsMapId || "").trim(),
    source: cachedRemoteConfig?.googleMapsApiKey ? "env" : "none",
  };
}

export function loadGoogleMapsSdk(apiKey) {
  if (!apiKey) return Promise.reject(new Error("Falta GOOGLE_MAPS_API_KEY"));
  if (typeof window !== "undefined" && window.google?.maps?.Map && loadedGmapsKey === apiKey) {
    return Promise.resolve(window.google.maps);
  }
  if (gmapsSdkPromise && loadedGmapsKey === apiKey) {
    return gmapsSdkPromise;
  }

  loadedGmapsKey = apiKey;
  gmapsSdkPromise = new Promise((resolve, reject) => {
    const prevAuthFailure = window.gm_authFailure;
    window.gm_authFailure = () => {
      gmapsSdkPromise = null;
      if (typeof prevAuthFailure === "function") prevAuthFailure();
      reject(new Error("API Key inválida en Google Maps"));
    };

    const existing = document.querySelector('script[data-birdify-gmaps="1"]');
    if (existing) existing.remove();

    const callbackName = `__birdifyGmapsInit_${Date.now()}`;
    window[callbackName] = () => {
      delete window[callbackName];
      if (window.google?.maps) {
        resolve(window.google.maps);
      } else {
        gmapsSdkPromise = null;
        reject(new Error("No se inicializó window.google.maps."));
      }
    };

    const script = document.createElement("script");
    script.dataset.birdifyGmaps = "1";
    script.async = true;
    script.defer = true;
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(
      apiKey
    )}&libraries=visualization&v=weekly&callback=${callbackName}`;
    script.onerror = () => {
      delete window[callbackName];
      gmapsSdkPromise = null;
      reject(new Error("No se pudo descargar Google Maps SDK."));
    };
    document.head.appendChild(script);
  });

  return gmapsSdkPromise;
}

async function loadLeafletFallback() {
  if (typeof document !== "undefined" && !document.querySelector('link[data-birdify-leaflet="1"]')) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = LEAFLET_CSS_URL;
    link.dataset.birdifyLeaflet = "1";
    document.head.appendChild(link);
  }
  if (!leafletPromise) {
    leafletPromise = import(LEAFLET_ESM_URL).then((m) => m.default || m);
  }
  return leafletPromise;
}

export function normalizeMapPoints(rawPoints = [], { isDensity = false } = {}) {
  const normalized = [];
  for (const p of rawPoints) {
    const lat = Number(p.latitude ?? p.lat ?? p.cell_lat);
    const lng = Number(p.longitude ?? p.lon ?? p.lng ?? p.cell_lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (p.is_location_private) continue;

    const count = Number(p.sighting_count || 1);
    const birdName = p.birdName || p.common_name || p.bird?.common_name || "Avistamiento registrado";
    const scientificName = p.scientificName || p.scientific_name || p.bird?.scientific_name || "";
    const username = p.user?.username || p.observer?.username || "";
    const fullname = p.user?.fullname || p.observer?.fullname || (username ? `@${username}` : "");
    const rawDate = p.sighting_date || p.date || "";
    const dateText = rawDate ? formatDate(rawDate, { withTime: String(rawDate).includes("T") }) : "";

    const title = isDensity ? `Cuadrante (${lat.toFixed(2)}, ${lng.toFixed(2)})` : birdName;
    const subtitle = isDensity
      ? `${count} avistamientos · ${p.species_richness || 1} especies`
      : [username ? `@${username}` : "", dateText].filter(Boolean).join(" · ") ||
        scientificName ||
        `${lat.toFixed(4)}, ${lng.toFixed(4)}`;

    normalized.push({
      id: p.id || p.sighting_id || `${lat}_${lng}`,
      lat,
      lng,
      title,
      scientificName,
      username,
      fullname,
      dateText,
      subtitle,
      description: p.description || p.notes || "",
      birdId: p.bird_id || p.bird?.id || null,
      photoUrl: p.photo_url || p.birdImageUrl || p.bird?.image_url || null,
      count,
      confidence: p.ai_confidence != null ? Math.round(Number(p.ai_confidence) * 100) : null,
    });
  }
  return normalized;
}

function buildPopupHtml(pt, { isDensity = false } = {}) {
  if (isDensity) {
    return `
      <div style="color:#1F3131;font-family:system-ui,sans-serif;min-width:190px;padding:2px;">
        <strong style="font-size:13px;">${escapeHtml(pt.title)}</strong>
        <div style="font-size:12px;color:#555;margin-top:3px;">${escapeHtml(pt.subtitle)}</div>
      </div>
    `;
  }

  return `
    <div style="color:#1F3131;font-family:system-ui,sans-serif;max-width:250px;padding:2px;">
      ${
        pt.photoUrl
          ? `<img src="${escapeHtml(pt.photoUrl)}" alt="${escapeHtml(pt.title)}" style="width:100%;height:110px;object-fit:cover;border-radius:6px;margin-bottom:6px;display:block;" />`
          : ""
      }
      <strong style="font-size:14px;display:block;line-height:1.25;">${escapeHtml(pt.title)}</strong>
      ${pt.scientificName ? `<div style="font-size:12px;font-style:italic;color:#5F6B5F;">${escapeHtml(pt.scientificName)}</div>` : ""}
      <div style="font-size:11px;color:#555;margin-top:4px;">${escapeHtml(pt.subtitle)}</div>
      ${pt.description ? `<p style="font-size:12px;margin:6px 0 0;line-height:1.4;color:#1F3131;">${escapeHtml(pt.description)}</p>` : ""}
      <div style="font-size:11px;color:#77796E;margin-top:5px;font-family:monospace;">${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)}</div>
      ${
        pt.birdId
          ? `<div style="margin-top:7px;"><a href="/aves/${escapeHtml(pt.birdId)}" data-link style="color:#154212;font-weight:700;font-size:12px;">Ver ficha del ave →</a></div>`
          : ""
      }
    </div>
  `;
}

function renderSelectedSightingSummary(pt, { isDensity = false } = {}) {
  if (!pt || isDensity) return "";
  return `
    ${
      pt.photoUrl
        ? `<img src="${escapeHtml(pt.photoUrl)}" alt="${escapeHtml(pt.title)}" loading="lazy" />`
        : ""
    }
    <div style="min-inline-size:0; flex:1;">
      <div style="display:flex; justify-content:space-between; align-items:baseline; gap:8px; flex-wrap:wrap;">
        <strong style="font-family:var(--font-display);">${escapeHtml(pt.title)}</strong>
        <span style="font-size:var(--fs-xs); color:var(--text-muted);">${escapeHtml(pt.subtitle)}</span>
      </div>
      ${pt.description ? `<p style="margin:4px 0 6px; font-size:var(--fs-sm); color:var(--text-secondary);">${escapeHtml(pt.description)}</p>` : ""}
      <div style="display:flex; gap:12px; align-items:center; flex-wrap:wrap; font-size:var(--fs-xs);">
        <span style="font-family:monospace; color:var(--text-muted);">${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)}</span>
        ${
          pt.birdId
            ? `<a href="/aves/${escapeHtml(pt.birdId)}" data-link style="color:var(--color-primary); font-weight:700;">Abrir ficha de ${escapeHtml(pt.title)} →</a>`
            : ""
        }
      </div>
    </div>
  `;
}

export function renderGoogleMapSection({
  mapId = "birdify-map",
  points = [],
  totalAllCount = null,
  hasActiveFilter = false,
  isDensity = false,
  height = 430,
  emptyMessage = "No hay coordenadas públicas aprobadas para mostrar en el mapa.",
} = {}) {
  const cleanPoints = normalizeMapPoints(points, { isDensity });
  if (cleanPoints.length === 0) {
    return `
      <div>
        <p class="page-subtitle" style="margin-bottom:10px;">${escapeHtml(emptyMessage)}</p>
        ${
          hasActiveFilter
            ? `<button type="button" class="btn btn--primary btn--sm" data-gmap-show-all>Ver todas las aves registradas${totalAllCount != null ? ` (${escapeHtml(totalAllCount)})` : ""}</button>`
            : ""
        }
      </div>
    `;
  }

  const allLabelCount = totalAllCount != null ? totalAllCount : cleanPoints.length;

  return `
    <div class="gmap-explorer" data-gmap-root="${escapeHtml(mapId)}">
      <div class="gmap-stage-wrap">
        <div class="gmap-toolbar">
          <span style="font-size:var(--fs-xs); color:var(--text-secondary); font-weight:600;" data-gmap-status>
            Cargando ${cleanPoints.length} ubicaciones en el mapa…
          </span>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn btn--primary btn--sm" data-gmap-show-all>
              Todas las aves registradas (${escapeHtml(allLabelCount)})
            </button>
            <button type="button" class="btn btn--secondary btn--sm" data-gmap-locate>
              Mi ubicación
            </button>
            <button type="button" class="btn btn--ghost btn--sm" data-gmap-toggle-key title="Configurar Google Maps JavaScript API Key">
              Google API Key
            </button>
          </div>
        </div>

        <div class="card card--compact" data-gmap-key-drawer hidden>
          <p style="margin:0 0 8px; font-size: var(--fs-xs); color: var(--text-secondary);">
            Opcional: ingresa tu <code>GOOGLE_MAPS_API_KEY</code> (o configúrala en <code>.env</code>) para usar el motor nativo de Google Maps JS SDK:
          </p>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <input
              type="text"
              data-gmap-key-input
              placeholder="AIzaSy..."
              value="${escapeHtml(getStoredGoogleMapsKey())}"
              style="flex:1 1 220px;"
              aria-label="Google Maps API Key"
            />
            <button type="button" class="btn btn--primary btn--sm" data-gmap-key-save>Guardar llave</button>
            <button type="button" class="btn btn--secondary btn--sm" data-gmap-key-clear>Limpiar</button>
          </div>
        </div>

        <div
          class="gmap-canvas"
          data-gmap-canvas
          style="min-block-size:${Number(height)}px;"
          aria-label="Mapa interactivo con todas las aves registradas"
        ></div>

        <div class="gmap-selected-card" data-gmap-selected hidden></div>

        <div data-gmap-offline hidden>
          ${renderGeoMapSvg(points, { isDensity })}
        </div>
      </div>

      <aside class="gmap-pin-panel" aria-label="Avistamientos en el mapa">
        <div class="gmap-pin-panel__header">
          <strong>Avistamientos en mapa (${cleanPoints.length})</strong>
        </div>
        <ul class="gmap-pin-list" data-gmap-list>
          ${cleanPoints
            .map(
              (pt, idx) => `
            <li>
              <button
                type="button"
                class="gmap-pin-btn"
                data-gmap-select="${idx}"
              >
                <span class="gmap-pin-btn__title">${escapeHtml(pt.title)}</span>
                <span class="gmap-pin-btn__meta">${escapeHtml(pt.subtitle)}</span>
                <span class="gmap-pin-btn__coords">${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)}</span>
              </button>
            </li>
          `
            )
            .join("")}
        </ul>
      </aside>
    </div>
  `;
}

export function mountGoogleMapSection(
  root,
  { mapId = "birdify-map", points = [], isDensity = false, onShowAll = null } = {}
) {
  const showAllFallbackOff = delegate(root, "click", "[data-gmap-show-all]", () => {
    if (typeof onShowAll === "function") onShowAll();
  });

  const container = root.querySelector(`[data-gmap-root="${mapId}"]`);
  if (!container) return () => showAllFallbackOff();

  showAllFallbackOff();

  const cleanPoints = normalizeMapPoints(points, { isDensity });
  if (cleanPoints.length === 0) return () => {};

  const canvasEl = container.querySelector("[data-gmap-canvas]");
  const selectedEl = container.querySelector("[data-gmap-selected]");
  const offlineEl = container.querySelector("[data-gmap-offline]");
  const statusEl = container.querySelector("[data-gmap-status]");
  const keyDrawer = container.querySelector("[data-gmap-key-drawer]");
  const keyToggleBtn = container.querySelector("[data-gmap-toggle-key]");
  const keyInput = container.querySelector("[data-gmap-key-input]");

  let engine = null; // "gmaps" | "leaflet"
  let gmapInstance = null;
  let gmapInfoWindow = null;
  let gmapItems = [];
  let gmapUserMarker = null;

  let leafletLib = null;
  let leafletMap = null;
  let leafletItems = [];
  let leafletUserMarker = null;
  let disposed = false;

  const selectSightingFeedback = (idx) => {
    container.querySelectorAll("[data-gmap-select]").forEach((btn) => {
      const active = Number(btn.dataset.gmapSelect) === idx;
      btn.classList.toggle("gmap-pin-btn--active", active);
      if (active) {
        btn.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    });

    if (selectedEl) {
      if (idx == null || idx < 0 || isDensity) {
        selectedEl.hidden = true;
        selectedEl.innerHTML = "";
      } else {
        selectedEl.innerHTML = renderSelectedSightingSummary(cleanPoints[idx], { isDensity });
        selectedEl.hidden = false;
      }
    }
  };

  const destroyLeaflet = () => {
    if (leafletMap) {
      leafletMap.remove();
      leafletMap = null;
      leafletItems = [];
      leafletUserMarker = null;
    }
  };

  const fitAllPins = () => {
    selectSightingFeedback(-1);
    if (engine === "gmaps" && gmapInstance && window.google?.maps) {
      if (gmapInfoWindow) gmapInfoWindow.close();
      if (cleanPoints.length === 1) {
        gmapInstance.panTo({ lat: cleanPoints[0].lat, lng: cleanPoints[0].lng });
        gmapInstance.setZoom(11);
      } else {
        const bounds = new window.google.maps.LatLngBounds();
        cleanPoints.forEach((p) => bounds.extend({ lat: p.lat, lng: p.lng }));
        gmapInstance.fitBounds(bounds, 48);
      }
    } else if (engine === "leaflet" && leafletMap && leafletLib) {
      leafletMap.closePopup();
      if (cleanPoints.length === 1) {
        leafletMap.setView([cleanPoints[0].lat, cleanPoints[0].lng], 11);
      } else {
        const bounds = leafletLib.latLngBounds(cleanPoints.map((p) => [p.lat, p.lng]));
        leafletMap.fitBounds(bounds, { padding: [36, 36] });
      }
    }
  };

  const initLeafletMultiPinMap = async () => {
    try {
      const L = await loadLeafletFallback();
      if (disposed || !canvasEl) return;
      leafletLib = L;
      destroyLeaflet();
      canvasEl.innerHTML = "";

      const isDark = document.documentElement.dataset.theme === "dark";
      const tileUrl = isDark
        ? "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
        : "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png";

      leafletMap = L.map(canvasEl, {
        scrollWheelZoom: true,
      }).setView([cleanPoints[0].lat, cleanPoints[0].lng], 7);

      L.tileLayer(tileUrl, {
        maxZoom: 19,
        attribution: "&copy; OpenStreetMap &copy; CARTO",
      }).addTo(leafletMap);

      const maxCount = Math.max(...cleanPoints.map((p) => p.count || 1), 1);

      leafletItems = cleanPoints.map((pt, idx) => {
        const ratio = (pt.count || 1) / maxCount;
        const marker = isDensity
          ? L.circle([pt.lat, pt.lng], {
              radius: 2500 + ratio * 9500,
              color: isDark ? "#c2e8b8" : "#154212",
              weight: 1.5,
              fillColor: "#305A27",
              fillOpacity: 0.35 + ratio * 0.42,
            })
          : L.circleMarker([pt.lat, pt.lng], {
              radius: 8,
              color: "#FEFEFE",
              weight: 2,
              fillColor: isDark ? "#1f7a00" : "#154212",
              fillOpacity: 0.95,
            });

        marker.bindPopup(buildPopupHtml(pt, { isDensity }), { maxWidth: 270 });
        marker.on("click", () => {
          selectSightingFeedback(idx);
        });
        marker.addTo(leafletMap);
        return marker;
      });

      engine = "leaflet";
      if (cleanPoints.length > 1) {
        const bounds = L.latLngBounds(cleanPoints.map((p) => [p.lat, p.lng]));
        leafletMap.fitBounds(bounds, { padding: [36, 36] });
      }
      if (statusEl) {
        statusEl.textContent = `${cleanPoints.length} ubicaciones visibles · Haz clic en cualquier pin para ver su avistamiento`;
      }
    } catch {
      if (canvasEl) canvasEl.hidden = true;
      if (offlineEl) offlineEl.hidden = false;
      if (statusEl) statusEl.textContent = "Mapa vectorial local";
    }
  };

  const initMap = async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      if (canvasEl) canvasEl.hidden = true;
      if (offlineEl) offlineEl.hidden = false;
      if (statusEl) statusEl.textContent = "Sin conexión · Mostrando mapa vectorial local";
      return;
    }

    if (canvasEl) canvasEl.hidden = false;
    if (offlineEl) offlineEl.hidden = true;

    const cfg = await resolveGoogleMapsConfig();
    if (disposed) return;

    if (cfg.source === "env" && keyToggleBtn) {
      keyToggleBtn.hidden = true;
      if (keyDrawer) keyDrawer.hidden = true;
    }

    if (!cfg.apiKey) {
      await initLeafletMultiPinMap();
      return;
    }

    try {
      const gmaps = await loadGoogleMapsSdk(cfg.apiKey);
      if (disposed || !canvasEl) return;

      destroyLeaflet();
      const isDark = document.documentElement.dataset.theme === "dark";
      canvasEl.innerHTML = "";

      gmapInstance = new gmaps.Map(canvasEl, {
        center: { lat: cleanPoints[0].lat, lng: cleanPoints[0].lng },
        zoom: isDensity ? 7 : 9,
        mapTypeControl: true,
        streetViewControl: false,
        fullscreenControl: true,
        styles: isDark ? BIRDIFY_DARK_MAP_STYLE : undefined,
        ...(cfg.mapId ? { mapId: cfg.mapId } : {}),
      });

      gmapInfoWindow = new gmaps.InfoWindow();
      const bounds = new gmaps.LatLngBounds();
      const maxCount = Math.max(...cleanPoints.map((p) => p.count || 1), 1);

      gmapItems = cleanPoints.map((pt, idx) => {
        const pos = { lat: pt.lat, lng: pt.lng };
        bounds.extend(pos);

        if (isDensity) {
          const ratio = (pt.count || 1) / maxCount;
          const circle = new gmaps.Circle({
            strokeColor: "#154212",
            strokeOpacity: 0.9,
            strokeWeight: 1.5,
            fillColor: "#305A27",
            fillOpacity: 0.35 + ratio * 0.45,
            map: gmapInstance,
            center: pos,
            radius: 2500 + ratio * 9500,
          });
          circle.addListener("click", () => {
            selectSightingFeedback(idx);
            gmapInfoWindow.setPosition(pos);
            gmapInfoWindow.setContent(buildPopupHtml(pt, { isDensity: true }));
            gmapInfoWindow.open(gmapInstance);
          });
          return circle;
        }

        const marker = new gmaps.Marker({
          position: pos,
          map: gmapInstance,
          title: pt.title,
          icon: {
            path: gmaps.SymbolPath.CIRCLE,
            scale: 8.5,
            fillColor: "#154212",
            fillOpacity: 0.96,
            strokeColor: "#FEFEFE",
            strokeWeight: 2,
          },
        });

        marker.addListener("click", () => {
          selectSightingFeedback(idx);
          gmapInfoWindow.setContent(buildPopupHtml(pt, { isDensity: false }));
          gmapInfoWindow.open({ anchor: marker, map: gmapInstance });
        });

        return marker;
      });

      engine = "gmaps";
      if (cleanPoints.length > 1) {
        gmapInstance.fitBounds(bounds, 48);
      }

      if (statusEl) {
        statusEl.textContent = `${cleanPoints.length} ubicaciones en Google Maps · Haz clic en cualquier pin para ver su avistamiento`;
      }
    } catch {
      await initLeafletMultiPinMap();
    }
  };

  initMap();

  const offSelect = delegate(container, "click", "[data-gmap-select]", (_e, btn) => {
    const idx = Number(btn.dataset.gmapSelect);
    const pt = cleanPoints[idx];
    if (!pt) return;
    selectSightingFeedback(idx);

    if (engine === "gmaps" && gmapInstance && window.google?.maps) {
      gmapInstance.panTo({ lat: pt.lat, lng: pt.lng });
      gmapInstance.setZoom(isDensity ? 10 : 12);
      const marker = gmapItems[idx];
      if (marker && !isDensity) {
        window.google.maps.event.trigger(marker, "click");
      }
    } else if (engine === "leaflet" && leafletMap && leafletItems[idx]) {
      leafletMap.setView([pt.lat, pt.lng], isDensity ? 10 : 12, { animate: true });
      leafletItems[idx].openPopup();
    }
  });

  const offShowAll = delegate(container, "click", "[data-gmap-show-all]", () => {
    if (typeof onShowAll === "function") {
      const handled = onShowAll();
      if (handled === true) return;
    }
    fitAllPins();
  });

  const offLocate = delegate(container, "click", "[data-gmap-locate]", async () => {
    try {
      const coords = await obtenerUbicacion();
      if (engine === "gmaps" && gmapInstance && window.google?.maps) {
        const pos = { lat: coords.lat, lng: coords.lng };
        gmapInstance.panTo(pos);
        gmapInstance.setZoom(12);
        if (gmapUserMarker) gmapUserMarker.setMap(null);
        gmapUserMarker = new window.google.maps.Marker({
          position: pos,
          map: gmapInstance,
          title: "Tu ubicación actual",
          icon: {
            path: window.google.maps.SymbolPath.CIRCLE,
            scale: 8,
            fillColor: "#30628A",
            fillOpacity: 1,
            strokeColor: "#FFFFFF",
            strokeWeight: 2.5,
          },
        });
      } else if (engine === "leaflet" && leafletMap && leafletLib) {
        leafletMap.setView([coords.lat, coords.lng], 12, { animate: true });
        if (leafletUserMarker) leafletUserMarker.remove();
        leafletUserMarker = leafletLib
          .circleMarker([coords.lat, coords.lng], {
            radius: 8,
            color: "#FFFFFF",
            weight: 2.5,
            fillColor: "#30628A",
            fillOpacity: 1,
          })
          .bindPopup("<strong>Tu ubicación actual</strong>")
          .addTo(leafletMap)
          .openPopup();
      }
      showToast(`Mapa centrado en (${coords.lat.toFixed(3)}, ${coords.lng.toFixed(3)})`);
    } catch (err) {
      showToast(err.message || "No se pudo obtener tu ubicación GPS.", "error");
    }
  });

  const offToggleKey = delegate(container, "click", "[data-gmap-toggle-key]", () => {
    if (keyDrawer) keyDrawer.hidden = !keyDrawer.hidden;
  });

  const offSaveKey = delegate(container, "click", "[data-gmap-key-save]", () => {
    const val = keyInput?.value.trim() || "";
    setStoredGoogleMapsKey(val);
    if (keyDrawer) keyDrawer.hidden = true;
    showToast(val ? "Google Maps API Key guardada." : "Llave eliminada.");
    initMap();
  });

  const offClearKey = delegate(container, "click", "[data-gmap-key-clear]", () => {
    setStoredGoogleMapsKey("");
    if (keyInput) keyInput.value = "";
    gmapInstance = null;
    initMap();
  });

  return () => {
    disposed = true;
    destroyLeaflet();
    offSelect();
    offShowAll();
    offLocate();
    offToggleKey();
    offSaveKey();
    offClearKey();
  };
}

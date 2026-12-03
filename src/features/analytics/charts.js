import { escapeHtml } from "../../core/dom.js";
import { MONTH_NAMES_SHORT, formatNumber } from "../../utils/format.js";

let chartSeq = 0;

export function renderBarList(items, { labelKey, valueKey, suffix = "" }) {
  if (!items || items.length === 0) {
    return `<p class="page-subtitle">Sin registros aprobados en el rango seleccionado.</p>`;
  }
  const max = Math.max(...items.map((i) => Number(i[valueKey] || 0)), 1);
  return `
    <div class="bar-list">
      ${items
        .map((item) => {
          const val = Number(item[valueKey] || 0);
          const pct = Math.max(5, Math.round((val / max) * 100));
          return `
            <div class="bar-row">
              <span style="font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                ${escapeHtml(item[labelKey])}
              </span>
              <div class="bar-track">
                <div class="bar-fill" style="width:${pct}%;"></div>
              </div>
              <strong style="font-variant-numeric:tabular-nums;">${escapeHtml(formatNumber(val))}${escapeHtml(suffix)}</strong>
            </div>
          `;
        })
        .join("")}
    </div>
  `;
}

export function renderLineChartSvg(points, { xKey, yKey, height = 185 }) {
  if (!points || points.length === 0) {
    return `<p class="page-subtitle">Sin serie temporal disponible.</p>`;
  }

  const gradId = `bfy-area-grad-${++chartSeq}`;
  const width = 640;
  const padX = 38;
  const padY = 24;
  const values = points.map((p) => Number(p[yKey] || 0));
  const maxVal = Math.max(...values, 1);
  const midVal = Math.round(maxVal / 2);

  const coords = points.map((p, idx) => {
    const x =
      points.length === 1
        ? width / 2
        : padX + (idx / (points.length - 1)) * (width - padX * 2);
    const y = height - padY - (Number(p[yKey] || 0) / maxVal) * (height - padY * 2);
    return { x: x.toFixed(1), y: y.toFixed(1), label: p[xKey], val: Number(p[yKey] || 0) };
  });

  const polyline = coords.map((c) => `${c.x},${c.y}`).join(" ");
  const area = `${coords[0].x},${height - padY} ${polyline} ${coords[coords.length - 1].x},${height - padY}`;
  const firstLabel = escapeHtml(String(points[0][xKey]).slice(0, 10));
  const lastLabel = escapeHtml(String(points[points.length - 1][xKey]).slice(0, 10));
  const midY = (height / 2).toFixed(1);

  return `
    <svg viewBox="0 0 ${width} ${height}" style="width:100%; height:auto; display:block;" role="img" aria-label="Gráfica de tendencia de avistamientos">
      <defs>
        <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--color-sub-container)" stop-opacity="0.42" />
          <stop offset="100%" stop-color="var(--color-sub-container)" stop-opacity="0.02" />
        </linearGradient>
      </defs>
      <line x1="${padX}" y1="${padY}" x2="${width - padX}" y2="${padY}" stroke="var(--border-subtle)" stroke-dasharray="4 4" />
      <line x1="${padX}" y1="${midY}" x2="${width - padX}" y2="${midY}" stroke="var(--border-subtle)" stroke-dasharray="4 4" />
      <line x1="${padX}" y1="${height - padY}" x2="${width - padX}" y2="${height - padY}" stroke="var(--border-strong)" />
      <polygon points="${area}" fill="url(#${gradId})" />
      <polyline points="${polyline}" fill="none" stroke="var(--color-primary)" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round" />
      ${coords
        .map(
          (c) =>
            `<circle cx="${c.x}" cy="${c.y}" r="3.8" fill="var(--color-canvas)" stroke="var(--color-primary)" stroke-width="2.2"><title>${escapeHtml(c.label)}: ${c.val}</title></circle>`
        )
        .join("")}
      <text x="${padX}" y="${height - 5}" font-size="11" fill="var(--text-muted)">${firstLabel}</text>
      <text x="${width - padX}" y="${height - 5}" text-anchor="end" font-size="11" fill="var(--text-muted)">${lastLabel}</text>
      <text x="6" y="${padY + 4}" font-size="11" fill="var(--text-muted)">${maxVal}</text>
      <text x="6" y="${Number(midY) + 4}" font-size="11" fill="var(--text-muted)">${midVal}</text>
    </svg>
  `;
}

export function renderGeoMapSvg(points, { isDensity = false } = {}) {
  const validPoints = (points || [])
    .map((p) => {
      const lat = Number(p.lat ?? p.latitude ?? p.cell_lat);
      const lon = Number(p.lon ?? p.lng ?? p.longitude ?? p.cell_lon);
      return { raw: p, lat, lon };
    })
    .filter((item) => Number.isFinite(item.lat) && Number.isFinite(item.lon));

  if (validPoints.length === 0) {
    return `<p class="page-subtitle">No hay coordenadas públicas aprobadas para mostrar en el mapa.</p>`;
  }

  const lats = validPoints.map((item) => item.lat);
  const lons = validPoints.map((item) => item.lon);
  const minLat = Math.min(22.7, ...lats) - 0.15;
  const maxLat = Math.max(28.0, ...lats) + 0.15;
  const minLon = Math.min(-115.0, ...lons) - 0.2;
  const maxLon = Math.max(-109.3, ...lons) + 0.2;

  const w = 640;
  const h = 340;
  const maxCount = isDensity
    ? Math.max(...validPoints.map((item) => Number(item.raw.sighting_count || 1)), 1)
    : 1;

  const circles = validPoints
    .map(({ raw: p, lat, lon }) => {
      const x = ((lon - minLon) / (maxLon - minLon)) * (w - 48) + 24;
      const y = h - (((lat - minLat) / (maxLat - minLat)) * (h - 48) + 24);
      if (isDensity) {
        const cnt = Number(p.sighting_count || 1);
        const r = 7 + (cnt / maxCount) * 17;
        const alpha = (0.34 + (cnt / maxCount) * 0.54).toFixed(2);
        return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="rgba(43, 89, 35, ${alpha})" stroke="#90D880" stroke-width="1.4"><title>Celda (${lat}, ${lon}): ${cnt} avistamientos · ${escapeHtml(p.species_richness)} especies</title></circle>`;
      }
      const label = escapeHtml(p.common_name || p.title || p.birdName || "Avistamiento");
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5" fill="var(--color-primary)" stroke="#FEFEFE" stroke-width="1.6"><title>${label} (${lat}, ${lon})</title></circle>`;
    })
    .join("");

  return `
    <div class="geo-scatter">
      <svg viewBox="0 0 ${w} ${h}" style="width:100%; height:100%; display:block;" role="img" aria-label="Distribución geográfica de avistamientos">
        <line x1="20" y1="${h * 0.33}" x2="${w - 20}" y2="${h * 0.33}" stroke="var(--border-subtle)" stroke-dasharray="4 4" />
        <line x1="20" y1="${h * 0.66}" x2="${w - 20}" y2="${h * 0.66}" stroke="var(--border-subtle)" stroke-dasharray="4 4" />
        <line x1="${w * 0.33}" y1="20" x2="${w * 0.33}" y2="${h - 20}" stroke="var(--border-subtle)" stroke-dasharray="4 4" />
        <line x1="${w * 0.66}" y1="20" x2="${w * 0.66}" y2="${h - 20}" stroke="var(--border-subtle)" stroke-dasharray="4 4" />
        ${circles}
        <text x="16" y="20" font-size="11" font-weight="600" fill="var(--text-secondary)">Norte BCS (${maxLat.toFixed(1)}°N)</text>
        <text x="${w - 16}" y="${h - 12}" text-anchor="end" font-size="11" font-weight="600" fill="var(--text-secondary)">Los Cabos / Golfo (${minLat.toFixed(1)}°N)</text>
      </svg>
    </div>
  `;
}

export function renderSeasonalityMatrix(rows) {
  if (!rows || rows.length === 0) {
    return `<p class="page-subtitle">Sin datos suficientes para construir la matriz estacional.</p>`;
  }

  const bySpecies = new Map();
  let maxCell = 1;
  for (const r of rows) {
    if (!bySpecies.has(r.bird_id)) {
      bySpecies.set(r.bird_id, { name: r.common_name, counts: Array(12).fill(0) });
    }
    const cnt = Number(r.sighting_count || 0);
    if (cnt > maxCell) maxCell = cnt;
    const idx = Number(r.month_num) - 1;
    if (idx >= 0 && idx < 12) {
      bySpecies.get(r.bird_id).counts[idx] = cnt;
    }
  }

  const speciesList = Array.from(bySpecies.values()).slice(0, 12);

  return `
    <div class="data-table-wrap" tabindex="0" role="region" aria-label="Matriz de estacionalidad mensual por especie">
      <table class="data-table">
        <thead>
          <tr>
            <th>Especie</th>
            ${MONTH_NAMES_SHORT.map((m) => `<th style="text-align:center;">${m}</th>`).join("")}
          </tr>
        </thead>
        <tbody>
          ${speciesList
            .map(
              (sp) => `
              <tr>
                <td><strong>${escapeHtml(sp.name)}</strong></td>
                ${sp.counts
                  .map((c) => {
                    const alpha = c === 0 ? 0 : (0.2 + (c / maxCell) * 0.72).toFixed(2);
                    const style =
                      c === 0
                        ? "text-align:center; color: var(--text-muted);"
                        : `text-align:center; background: rgba(43, 89, 35, ${alpha}); color: ${c / maxCell > 0.45 ? "#FEFEFE" : "var(--text-primary)"}; font-weight:700; border-radius:6px;`;
                    return `<td style="${style}">${c || "·"}</td>`;
                  })
                  .join("")}
              </tr>
            `
            )
            .join("")}
        </tbody>
      </table>
    </div>
  `;
}

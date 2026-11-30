import { escapeHtml } from "../../core/dom.js";
import { store } from "../../core/store.js";
import { fetchBasicStats } from "../../services/statsService.js";
import { fetchCatalog } from "../../services/birdsService.js";
import { getBoletin } from "../../services/contentService.js";
import { StatCard, BirdCard } from "../../components/ui.js";
import { formatNumber, formatDate } from "../../utils/format.js";

function renderBoletinCard(settled) {
  if (settled.status !== "fulfilled") {
    return `
      <aside class="card content-panel" style="margin-top: var(--sp-xl);" aria-label="Boletín de campo">
        <h3>Boletín de campo</h3>
        <p>No hay boletín disponible por ahora (sin red y sin copia guardada).</p>
      </aside>
    `;
  }
  const { data, fuente } = settled.value;
  return `
    <aside class="card content-panel" style="margin-top: var(--sp-xl);" aria-label="Boletín de campo">
      <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:baseline; gap:8px;">
        <h3 style="margin:0;">${escapeHtml(data.titulo)} · edición ${escapeHtml(data.edicion)}</h3>
        <small style="color: var(--text-muted);">
          ${escapeHtml(formatDate(data.actualizado))} · ${escapeHtml(fuente)}
        </small>
      </div>
      <ul>
        ${data.avisos
          .map((a) => `<li><strong>${escapeHtml(a.tipo)}:</strong> ${escapeHtml(a.texto)}</li>`)
          .join("")}
      </ul>
    </aside>
  `;
}

export default async function LandingView() {
  const [statsRes, catalogRes, boletinRes] = await Promise.allSettled([
    fetchBasicStats(),
    fetchCatalog({ pageSize: 6 }),
    getBoletin(),
  ]);

  const summary =
    statsRes.status === "fulfilled"
      ? statsRes.value.summary
      : {
          total_sightings: 0,
          unique_species: 0,
          catalog_species: 21,
          active_observers: 0,
          avg_ai_confidence: 0,
        };

  const featuredBirds = catalogRes.status === "fulfilled" ? catalogRes.value.items : [];
  const isPrem = store.isPremium();

  return `
    <section class="hero-banner">
      <img src="icons/bird-mark-white.png" alt="" aria-hidden="true" class="hero-banner__watermark" />
      <div style="position:relative; z-index:1;">
        <h2 style="margin-top: 0;">
          Consulta y analítica de los avistamientos enviados desde la app móvil Birdify
        </h2>
        <p>
          Cada reporte capturado en campo desde la aplicación móvil pasa por nuestro pipeline de
          validación automática antes de integrarse al repositorio científico y a la API de datos.
        </p>
        <div style="display:flex; flex-wrap:wrap; gap:10px; margin-top: 18px;">
          <a href="/avistamientos" data-link class="btn" style="background:#FFFFFF; color:#154212;">
            Ver feed de avistamientos móviles
          </a>
          <a href="/catalogo" data-link class="btn" style="background:rgba(255,255,255,0.16); color:#FFFFFF; border:1px solid rgba(255,255,255,0.34);">
            Catálogo (${escapeHtml(summary.catalog_species)} especies)
          </a>
          ${
            !isPrem
              ? `<a href="/planes" data-link class="btn" style="background:rgba(144,216,128,0.22); color:#FFFFFF; border:1px solid rgba(144,216,128,0.5);">Planes Premium</a>`
              : `<a href="/desarrolladores" data-link class="btn" style="background:rgba(144,216,128,0.22); color:#FFFFFF; border:1px solid rgba(144,216,128,0.5);">Consola API</a>`
          }
        </div>
      </div>

      <aside class="hero-banner__aside" aria-label="Flujo de validación en tiempo real">
        <strong style="font-family:var(--font-display); font-size:var(--fs-sm);">Flujo del repositorio</strong>
        <ul class="hero-pipeline-steps">
          <li><span>1. Captura en App Móvil</span><strong>Supabase Sync</strong></li>
          <li><span>2. Limpieza de datos</span><strong>TensorFlow V2</strong></li>
          <li><span>3. Repositorio &amp; API REST</span><strong>${escapeHtml(formatNumber(summary.total_sightings))} aprobados</strong></li>
        </ul>
      </aside>
    </section>

    <div class="grid-stats">
      ${StatCard({
        label: "Avistamientos Móviles",
        value: formatNumber(summary.total_sightings),
        hint: "Validados por el pipeline IA",
      })}
      ${StatCard({
        label: "Especies Observadas",
        value: `${formatNumber(summary.unique_species)} / ${formatNumber(summary.catalog_species)}`,
        hint: "Riqueza confirmada en campo",
      })}
      ${StatCard({
        label: "Observadores Activos",
        value: formatNumber(summary.active_observers),
        hint: "Comunidad móvil Birdify",
      })}
      ${StatCard({
        label: "Confianza Media IA",
        value: `${Math.round(Number(summary.avg_ai_confidence || 0) * 100)}%`,
        hint: "Índice compuesto imagen + anomalía + texto",
      })}
    </div>

    <div class="page-header">
      <div>
        <h2>Especies destacadas del repositorio</h2>
        <p class="page-subtitle">
          Catálogo oficial de Birdify sincronizado con la app móvil e ilustrado con taxonomía verificada.
        </p>
      </div>
      <a href="/catalogo" data-link class="btn btn--secondary btn--sm">Ver todas →</a>
    </div>

    <div class="grid-cards">
      ${
        featuredBirds.length > 0
          ? featuredBirds.map((b) => BirdCard(b)).join("")
          : `<div class="card"><p>Conéctate a la red para sincronizar el catálogo inicial.</p></div>`
      }
    </div>

    ${renderBoletinCard(boletinRes)}
  `;
}

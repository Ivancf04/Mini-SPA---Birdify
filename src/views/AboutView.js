import { escapeHtml } from "../core/dom.js";
import { getConsejos } from "../services/contentService.js";

// "Nosotros" + consejos de observación (data/consejos.json → Stale-While-Revalidate en sw.js)
export default async function AboutView() {
  let consejosHtml = "";
  try {
    const { data, fuente } = await getConsejos();
    consejosHtml = `
      <section class="card bulletin-panel">
        <div class="bulletin-header">
          <h3 style="margin:0;">Consejos de observación en campo · v${escapeHtml(data.version)}</h3>
          <small style="color: var(--text-muted);">Fuente: ${escapeHtml(fuente)}</small>
        </div>
        <ul class="bulletin-grid">
          ${data.consejos
            .map(
              (c) => `
              <li class="bulletin-item">
                <strong>${escapeHtml(c.titulo)}</strong>
                <span>${escapeHtml(c.texto)}</span>
              </li>
            `
            )
            .join("")}
        </ul>
      </section>
    `;
  } catch (error) {
    console.warn("[AboutView] No se pudieron cargar los consejos:", error);
    consejosHtml = `
      <section class="card bulletin-panel">
        <h3 style="margin:0 0 6px;">Consejos para observar aves</h3>
        <p class="page-subtitle" style="margin:0;">Los consejos no están disponibles sin conexión todavía.</p>
      </section>
    `;
  }

  return `
    <section>
      <div class="hero-banner">
        <img src="icons/bird-mark-white.png" alt="" aria-hidden="true" class="hero-banner__watermark" />
        <div style="position:relative; z-index:1;">
          <h2 style="margin-top:0;">Acerca del Ecosistema Birdify</h2>
          <p>
            Birdify une a observadores de campo, investigadores y desarrolladores mediante una aplicación
            móvil conectada a este repositorio web progresivo (PWA Offline-First) y a su API de datos.
          </p>
        </div>

        <aside class="hero-banner__aside" aria-label="Componentes del sistema">
          <strong style="font-family:var(--font-display); font-size:var(--fs-sm);">Arquitectura Integrada</strong>
          <ul class="hero-pipeline-steps">
            <li><span>App Móvil React Native</span><strong>Captura GPS</strong></li>
            <li><span>Servicio Python</span><strong>MobileNet V2</strong></li>
            <li><span>PWA + Google Maps + API</span><strong>Freemium / Pro</strong></li>
          </ul>
        </aside>
      </div>

      <div class="grid-3col" style="margin-bottom: var(--sp-lg);">
        <article class="card card--compact">
          <h3 style="margin:0 0 8px;">Captura en campo</h3>
          <p class="page-subtitle" style="font-size: var(--fs-sm);">
            Las observaciones se registran desde la app móvil en humedales, costas o sierras y se consultan aquí incluso sin conexión mediante IndexedDB.
          </p>
        </article>

        <article class="card card--compact">
          <h3 style="margin:0 0 8px;">Limpieza automática</h3>
          <p class="page-subtitle" style="font-size: var(--fs-sm);">
            Cada avistamiento atraviesa verificación visual (MobileNet), coherencia espacio-temporal en BCS y revisión humana asistida.
          </p>
        </article>

        <article class="card card--compact">
          <h3 style="margin:0 0 8px;">Consulta y privacidad</h3>
          <p class="page-subtitle" style="font-size: var(--fs-sm);">
            Analíticas de diversidad ecológica (Shannon y Simpson) y API REST académica protegiendo automáticamente coordenadas sensibles.
          </p>
        </article>
      </div>

      ${consejosHtml}
    </section>
  `;
}

import { escapeHtml } from "../core/dom.js";
import { getSenderColor } from "../utils/format.js";

export function StatCard({ label, value, hint = "" }) {
  return `
    <article class="stat-card">
      <span class="stat-card__label">${escapeHtml(label)}</span>
      <strong class="stat-card__value">${escapeHtml(value)}</strong>
      ${hint ? `<span class="stat-card__hint">${escapeHtml(hint)}</span>` : ""}
    </article>
  `;
}

export function ValidationBadge(status, confidence = null) {
  const map = {
    approved: { cls: "badge--approved", label: "✓ Validado IA" },
    flagged: { cls: "badge--flagged", label: "⚑ En revisión" },
    rejected: { cls: "badge--rejected", label: "✕ Rechazado" },
    pending: { cls: "badge--pending", label: "⏳ Pendiente IA" },
  };
  const cfg = map[status] || map.pending;
  const pct = confidence != null ? ` · ${Math.round(Number(confidence) * 100)}%` : "";
  return `<span class="badge ${cfg.cls}">${cfg.label}${escapeHtml(pct)}</span>`;
}

export function PremiumGate({
  title = "Contenido exclusivo del Plan Premium",
  description = "Desbloquea fichas ornitológicas completas, analíticas profundas, exportación CSV y acceso a la API de datos.",
}) {
  return `
    <section class="premium-gate" aria-label="Funcionalidad Premium">
      <h3 style="margin-top:0;">${escapeHtml(title)}</h3>
      <p class="page-subtitle" style="margin: 8px auto 18px;">${escapeHtml(description)}</p>
      <div style="display:flex; gap:10px; justify-content:center; flex-wrap:wrap;">
        <a href="/planes" data-link class="btn btn--primary">Ver planes desde $99 MXN</a>
      </div>
    </section>
  `;
}

export function ErrorCard({ title = "No pudimos cargar esta sección", message = "", retryHref = "" }) {
  return `
    <div class="card" role="alert">
      <h3>${escapeHtml(title)}</h3>
      <p class="page-subtitle">${escapeHtml(message)}</p>
      ${
        retryHref
          ? `<div style="margin-top:12px;"><a href="${escapeHtml(retryHref)}" data-link class="btn btn--secondary btn--sm">↺ Reintentar</a></div>`
          : ""
      }
    </div>
  `;
}

export function EmptyState({ title, subtitle = "", actionHref = "", actionLabel = "" }) {
  return `
    <div class="card" style="text-align:center; padding: var(--sp-xl);">
      <h3>${escapeHtml(title)}</h3>
      ${subtitle ? `<p class="page-subtitle" style="margin: 6px auto 16px;">${escapeHtml(subtitle)}</p>` : ""}
      ${
        actionHref
          ? `<a href="${escapeHtml(actionHref)}" data-link class="btn btn--primary">${escapeHtml(actionLabel)}</a>`
          : ""
      }
    </div>
  `;
}

export function ObserverAvatar({ userId, username = "?", profilePicUrl = null, size = "md" }) {
  const sizeCls = size === "sm" ? " avatar-pill--sm" : size === "lg" ? " avatar-pill--lg" : "";
  if (profilePicUrl) {
    return `<span class="avatar-pill${sizeCls}"><img src="${escapeHtml(profilePicUrl)}" alt="@${escapeHtml(username)}" loading="lazy" /></span>`;
  }
  const isDark =
    typeof document !== "undefined" && document.documentElement.dataset.theme === "dark";
  const bg = getSenderColor(userId || username, isDark);
  const initials = escapeHtml(String(username || "?").slice(0, 2).toUpperCase());
  return `<span class="avatar-pill${sizeCls}" style="background:${bg};" aria-hidden="true">${initials}</span>`;
}

export function BirdCard(bird, { eager = false, highPriority = false } = {}) {
  const imgAttrs = eager
    ? `${highPriority ? 'fetchpriority="high" ' : ""}decoding="async"`
    : 'loading="lazy" decoding="async"';

  return `
    <article class="bird-card" data-title="${escapeHtml((bird.common_name || "").toLowerCase())}">
      <div class="bird-card__media">
        ${
          bird.image_url
            ? `<img src="${escapeHtml(bird.image_url)}" alt="${escapeHtml(bird.common_name)}" ${imgAttrs} />`
            : `<div class="bird-card__placeholder"><img src="icons/bird-mark-white.png" alt="" aria-hidden="true" width="120" height="120" /></div>`
        }
      </div>
      <div class="bird-card__body">
        <h3 style="margin-bottom:2px;">${escapeHtml(bird.common_name)}</h3>
        <div class="bird-card__scientific">
          ${escapeHtml(bird.scientific_name)}${bird.season ? ` · <span style="font-style:normal; color:var(--text-muted); font-size:var(--fs-xs);">${escapeHtml(bird.season)}</span>` : ""}
        </div>
        <p class="bird-card__desc">${escapeHtml(bird.summary_description || "Especie registrada en el repositorio Birdify.")}</p>
        <div style="margin-top:12px;">
          <a href="/aves/${escapeHtml(bird.id)}" data-link class="btn btn--secondary btn--sm" style="width:100%;">
            Ver ficha ornitológica →
          </a>
        </div>
      </div>
    </article>
  `;
}

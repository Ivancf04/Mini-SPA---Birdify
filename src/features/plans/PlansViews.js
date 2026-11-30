import { escapeHtml, delegate, showToast } from "../../core/dom.js";
import { store } from "../../core/store.js";
import { fetchPlans, submitSimulatedCheckout } from "../../services/subscriptionService.js";
import { formatCurrency } from "../../utils/format.js";
import { ErrorCard } from "../../components/ui.js";
import { icon } from "../../components/icons.js";

const PLAN_HIGHLIGHTS = {
  free: [
    "Exploración del catálogo general de especies",
    "Estadísticas básicas y top 5 especies",
    "Mapa aproximado (~1 km) con privacidad",
    "Feed de avistamientos de la app móvil (con caché offline)",
  ],
  premium_monthly: [
    "Todo lo incluido en el Plan Gratuito",
    "Fichas ornitológicas completas (hábitat, zonas, historial)",
    "Analíticas profundas (Shannon H', Simpson, estacionalidad, horario)",
    "Exportación de datasets limpios en CSV",
    "API de datos comercial/académica (10,000 req/día)",
  ],
  premium_yearly: [
    "Ahorra ~33% frente al pago mensual ($66.67 MXN/mes)",
    "Fichas ornitológicas completas sin límites",
    "Analíticas científicas profundas + mapas de densidad",
    "Exportación CSV ilimitada",
    "API de datos comercial/académica (10,000 req/día)",
  ],
};

export async function PlansView() {
  try {
    const plans = await fetchPlans();
    const currentPlanId = store.getState().plan?.planId || "free";
    const isAuth = store.isAuthenticated();

    return `
      <section>
        <div class="page-header">
          <div>
            <h2>Planes de Suscripción Birdify</h2>
            <p class="page-subtitle">
              Elige el nivel de acceso ideal para observación recreativa, investigación académica o integración vía API.
              <em>(Facturación en modo demostración académica: sin cargos reales).</em>
            </p>
          </div>
        </div>

        <div class="plans-grid">
          ${plans
            .map((plan) => {
              const isCurrent = isAuth && currentPlanId === plan.id;
              const isYearly = plan.id === "premium_yearly";
              const periodLabel =
                plan.billing_period === "month"
                  ? "/ mes"
                  : plan.billing_period === "year"
                    ? "/ año"
                    : "para siempre";
              const bullets = PLAN_HIGHLIGHTS[plan.id] || [];

              let ctaHtml = "";
              if (plan.price_cents === 0) {
                ctaHtml = isAuth
                  ? `<span class="btn btn--secondary btn--block" style="cursor:default;">Incluido en tu cuenta</span>`
                  : `<a href="/registro" data-link class="btn btn--secondary btn--block">Comenzar gratis</a>`;
              } else if (isCurrent) {
                ctaHtml = `<a href="/cuenta" data-link class="btn btn--secondary btn--block">${icon("user", { size: 15 })}<span>Administrar suscripción</span></a>`;
              } else {
                ctaHtml = `<a href="/checkout?plan=${escapeHtml(plan.id)}" data-link class="btn btn--primary btn--block">${icon("sparkles", { size: 15 })}<span>Suscribirme (${escapeHtml(formatCurrency(plan.price_cents))})</span></a>`;
              }

              return `
                <article class="card plan-card ${isYearly ? "card--highlight" : ""}">
                  <div>
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                      <h3 style="margin:0;">${escapeHtml(plan.name)}</h3>
                      ${isYearly ? `<span class="badge badge--premium">${icon("gem", { size: 12 })}<span>Mejor valor (-33%)</span></span>` : ""}
                      ${isCurrent ? `<span class="badge badge--approved">${icon("check-circle", { size: 12 })}<span>Tu plan actual</span></span>` : ""}
                    </div>
                    <div class="plan-price">
                      ${escapeHtml(formatCurrency(plan.price_cents, plan.currency))}
                      <small style="font-size: var(--fs-sm); font-weight:500; color: var(--text-secondary);">
                        ${escapeHtml(periodLabel)}
                      </small>
                    </div>
                    <p class="page-subtitle" style="font-size: var(--fs-sm);">${escapeHtml(plan.description)}</p>
                    <ul class="plan-features">
                      ${bullets
                        .map(
                          (b) => `
                          <li>
                            ${icon("check-circle", { size: 16 })}
                            <span>${escapeHtml(b)}</span>
                          </li>
                        `
                        )
                        .join("")}
                    </ul>
                  </div>
                  <div>${ctaHtml}</div>
                </article>
              `;
            })
            .join("")}
        </div>
      </section>
    `;
  } catch (err) {
    return ErrorCard({
      title: "No fue posible cargar los planes",
      message: err.message,
      retryHref: "/planes",
    });
  }
}

export const CheckoutView = {
  async render() {
    const qs = new URLSearchParams(window.location.search);
    const planId = qs.get("plan") === "premium_yearly" ? "premium_yearly" : "premium_monthly";
    const priceText = planId === "premium_yearly" ? "$800 MXN / año" : "$99 MXN / mes";
    const planLabel = planId === "premium_yearly" ? "Premium Anual" : "Premium Mensual";

    return `
      <div class="split-showcase">
        <aside class="split-showcase__aside">
          <h2>Desbloquea el potencial completo del repositorio</h2>
          <p>
            Estás activando <strong>${escapeHtml(planLabel)} (${escapeHtml(priceText)})</strong> en entorno de demostración académica (sin cobros bancarios reales).
          </p>
          <ul class="split-showcase__bullets">
            <li>✓ Fichas ornitológicas completas + mapa Google por especie</li>
            <li>✓ Analíticas de Shannon H', Simpson (1 - D) y Pielou J'</li>
            <li>✓ Mapa Google de densidad exacta + exportación CSV limpia</li>
            <li>✓ Consola de API Keys con cuota de 10,000 req/día</li>
          </ul>
        </aside>

        <section class="card auth-card">
          <h2 style="margin-top: 0;">Activar ${escapeHtml(planLabel)}</h2>
          <p class="page-subtitle" style="margin-bottom: var(--sp-md);">
            Total simulado: <strong>${escapeHtml(priceText)}</strong>. No se realizará ningún cargo bancario real.
          </p>

          <div class="card card--compact card--subtle" style="margin-bottom: var(--sp-md);">
            <strong style="font-size: var(--fs-xs); text-transform:uppercase; letter-spacing:0.04em;">Tarjetas de prueba rápida:</strong>
            <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:8px;">
              <button type="button" class="btn btn--secondary btn--sm" data-fill-card="approve">
                ${icon("check-circle", { size: 14 })}
                <span>4242… (Aprobar)</span>
              </button>
              <button type="button" class="btn btn--secondary btn--sm" data-fill-card="decline">
                ${icon("x-circle", { size: 14 })}
                <span>4000…0002 (Rechazar)</span>
              </button>
            </div>
          </div>

          <div id="checkout-error" class="feedback-banner feedback-banner--error" hidden role="alert"></div>

          <form id="checkout-form">
            <div class="form-field">
              <label for="co-plan">Plan seleccionado</label>
              <select id="co-plan" name="planId">
                <option value="premium_monthly" ${planId === "premium_monthly" ? "selected" : ""}>
                  Premium Mensual — $99 MXN / mes
                </option>
                <option value="premium_yearly" ${planId === "premium_yearly" ? "selected" : ""}>
                  Premium Anual — $800 MXN / año (Ahorra ~33%)
                </option>
              </select>
            </div>

            <div class="form-field">
              <label for="co-holder">Nombre del titular *</label>
              <input id="co-holder" name="holderName" type="text" autocomplete="cc-name" placeholder="Nombre como aparece en la tarjeta" required />
            </div>

            <div class="form-field">
              <label for="co-number">Número de tarjeta *</label>
              <input id="co-number" name="number" type="text" inputmode="numeric" autocomplete="cc-number" placeholder="4242 4242 4242 4242" required />
            </div>

            <div style="display:grid; grid-template-columns: 1fr 1fr 1fr; gap:10px;" class="form-field">
              <div>
                <label for="co-month">Mes (MM) *</label>
                <input id="co-month" name="expMonth" type="number" min="1" max="12" autocomplete="cc-exp-month" placeholder="12" required />
              </div>
              <div>
                <label for="co-year">Año (AAAA) *</label>
                <input id="co-year" name="expYear" type="number" min="2026" max="2045" autocomplete="cc-exp-year" placeholder="2029" required />
              </div>
              <div>
                <label for="co-cvc">CVC *</label>
                <input id="co-cvc" name="cvc" type="text" maxlength="4" inputmode="numeric" autocomplete="cc-csc" placeholder="123" required />
              </div>
            </div>

            <button type="submit" id="co-submit-btn" class="btn btn--primary btn--block">
              ${icon("lock", { size: 15 })}
              <span>Confirmar suscripción simulada</span>
            </button>
          </form>
        </section>
      </div>
    `;
  },

  mount(root, _params, { router }) {
    const form = root.querySelector("#checkout-form");
    const errBox = root.querySelector("#checkout-error");
    const submitBtn = root.querySelector("#co-submit-btn");

    const offFill = delegate(root, "click", "[data-fill-card]", (_e, btn) => {
      const mode = btn.dataset.fillCard;
      root.querySelector("#co-holder").value = "Observador Birdify";
      root.querySelector("#co-number").value =
        mode === "approve" ? "4242 4242 4242 4242" : "4000 0000 0000 0002";
      root.querySelector("#co-month").value = "12";
      root.querySelector("#co-year").value = "2029";
      root.querySelector("#co-cvc").value = "123";
    });

    const onSubmit = async (e) => {
      e.preventDefault();
      errBox.hidden = true;
      submitBtn.disabled = true;
      submitBtn.textContent = "Procesando pago simulado…";

      const fd = new FormData(form);
      try {
        const res = await submitSimulatedCheckout({
          planId: fd.get("planId"),
          card: {
            holderName: fd.get("holderName"),
            number: fd.get("number"),
            expMonth: Number(fd.get("expMonth")),
            expYear: Number(fd.get("expYear")),
            cvc: fd.get("cvc"),
          },
        });
        showToast(`¡${res.subscription.name} activado! Ref: ${res.receipt.paymentRef}`);
        router.navigate("/estadisticas", { replace: true });
      } catch (err) {
        errBox.textContent = err.message || "El pago simulado no pudo completarse.";
        errBox.hidden = false;
        submitBtn.disabled = false;
        submitBtn.innerHTML = `${icon("lock", { size: 15 })}<span>Confirmar suscripción simulada</span>`;
      }
    };

    form?.addEventListener("submit", onSubmit);
    return () => {
      offFill();
      form?.removeEventListener("submit", onSubmit);
    };
  },
};

import { escapeHtml, showToast } from "../../core/dom.js";
import { store } from "../../core/store.js";
import { signOut } from "../../services/authService.js";
import { cancelActiveSubscription } from "../../services/subscriptionService.js";
import { ObserverAvatar } from "../../components/ui.js";
import { icon } from "../../components/icons.js";
import { formatDate, formatCurrency } from "../../utils/format.js";

export const AccountView = {
  async render() {
    const { user, plan } = store.getState();

    return `
      <section>
        <div class="page-header">
          <div>
            <h2>Mi Cuenta Birdify</h2>
            <p class="page-subtitle">
              Perfil sincronizado entre la aplicación móvil Birdify y el repositorio web PWA.
            </p>
          </div>
          <button type="button" id="btn-sign-out" class="btn btn--danger btn--sm">
            ${icon("log-out", { size: 14 })}
            <span>Cerrar sesión</span>
          </button>
        </div>

        <div class="grid-2col">
          <article class="card">
            <div style="display:flex; align-items:center; gap:16px; margin-bottom: var(--sp-sm);">
              ${ObserverAvatar({
                userId: user?.id,
                username: user?.username,
                profilePicUrl: user?.profile_pic_url,
                size: "lg",
              })}
              <div>
                <h3 style="margin:0;">${escapeHtml(user?.fullname || `@${user?.username}`)}</h3>
                <span style="color: var(--text-secondary); font-size: var(--fs-sm);">
                  @${escapeHtml(user?.username)} · ${escapeHtml(user?.email)}
                </span>
              </div>
            </div>
            <p style="margin:0; font-size: var(--fs-sm); color: var(--text-secondary);">
              Nivel: <strong>${escapeHtml(user?.user_level || "general")}</strong>${user?.is_verified ? " · Observador verificado ✓" : ""}
            </p>
            ${user?.bio ? `<p style="margin-top: var(--sp-md); margin-bottom:0; color: var(--text-secondary);">${escapeHtml(user.bio)}</p>` : ""}
          </article>

          <article class="card ${plan?.isPremium ? "card--highlight" : ""}">
            <div style="display:flex; justify-content:space-between; align-items:baseline; gap:8px; flex-wrap:wrap;">
              <h3 style="margin:0;">Suscripción actual</h3>
              <strong style="color: var(--color-primary); font-size: var(--fs-sm);">
                ${escapeHtml(plan?.name || "Plan Gratuito")}
              </strong>
            </div>

            ${
              plan?.isPremium
                ? `
                  <p style="margin-top:12px; margin-bottom:6px;">
                    Importe simulado: <strong>${escapeHtml(formatCurrency(plan.priceCents, plan.currency))}</strong> ·
                    Estado: <strong>${escapeHtml(plan.status)}</strong>
                  </p>
                  <p class="page-subtitle" style="font-size: var(--fs-sm);">
                    Vigente hasta: <strong>${escapeHtml(formatDate(plan.currentPeriodEnd))}</strong>
                    ${plan.paymentRef ? ` · Ref: <code>${escapeHtml(plan.paymentRef)}</code>` : ""}
                  </p>
                  <div style="display:flex; gap:10px; flex-wrap:wrap; margin-top: var(--sp-md);">
                    <a href="/desarrolladores" data-link class="btn btn--primary btn--sm">
                      ${icon("key", { size: 14 })}
                      <span>Mis API Keys</span>
                    </a>
                    <button type="button" id="btn-cancel-sub" class="btn btn--secondary btn--sm">
                      Volver al Plan Gratuito
                    </button>
                  </div>
                `
                : `
                  <p class="page-subtitle" style="margin: 12px 0 var(--sp-md); font-size: var(--fs-sm);">
                    Actualiza a Premium Mensual ($99 MXN) o Anual ($800 MXN) para desbloquear analíticas científicas avanzadas, fichas completas y la API REST de datos.
                  </p>
                  <a href="/planes" data-link class="btn btn--primary btn--sm">
                    ${icon("sparkles", { size: 14 })}
                    <span>Explorar planes Premium</span>
                  </a>
                `
            }
          </article>
        </div>

        <div class="grid-stats" style="margin-top: var(--sp-lg);">
          <a href="/avistamientos" data-link class="card card--compact" style="text-decoration:none; color:inherit;">
            <h3 style="margin:0 0 4px; font-size:var(--fs-md);">Feed Móvil</h3>
            <p class="page-subtitle" style="font-size:var(--fs-xs);">Explorar avistamientos y mapa Google en tiempo real.</p>
          </a>
          <a href="/catalogo" data-link class="card card--compact" style="text-decoration:none; color:inherit;">
            <h3 style="margin:0 0 4px; font-size:var(--fs-md);">Catálogo BCS</h3>
            <p class="page-subtitle" style="font-size:var(--fs-xs);">Consultar fichas taxonómicas y distribución por especie.</p>
          </a>
          <a href="/estadisticas" data-link class="card card--compact" style="text-decoration:none; color:inherit;">
            <h3 style="margin:0 0 4px; font-size:var(--fs-md);">Analíticas</h3>
            <p class="page-subtitle" style="font-size:var(--fs-xs);">Índices de diversidad, estacionalidad y exportación CSV.</p>
          </a>
          <a href="${plan?.isPremium ? "/desarrolladores" : "/planes"}" data-link class="card card--compact" style="text-decoration:none; color:inherit;">
            <h3 style="margin:0 0 4px; font-size:var(--fs-md);">${plan?.isPremium ? "Consola API" : "Planes Premium"}</h3>
            <p class="page-subtitle" style="font-size:var(--fs-xs);">${plan?.isPremium ? "Gestionar llaves REST y cuota diaria." : "Activar acceso completo y API de datos."}</p>
          </a>
        </div>
      </section>
    `;
  },

  mount(root, _params, { router }) {
    const signOutBtn = root.querySelector("#btn-sign-out");
    const cancelBtn = root.querySelector("#btn-cancel-sub");

    const onSignOut = async () => {
      await signOut();
      showToast("Sesión cerrada y caché privada limpiada.");
      router.navigate("/", { replace: true });
    };

    const onCancel = async () => {
      try {
        cancelBtn.disabled = true;
        await cancelActiveSubscription({ immediate: true });
        showToast("Tu cuenta regresó al Plan Gratuito.");
        router.render();
      } catch (err) {
        showToast(err.message || "Error al cancelar suscripción", "error");
        cancelBtn.disabled = false;
      }
    };

    signOutBtn?.addEventListener("click", onSignOut);
    cancelBtn?.addEventListener("click", onCancel);

    return () => {
      signOutBtn?.removeEventListener("click", onSignOut);
      cancelBtn?.removeEventListener("click", onCancel);
    };
  },
};

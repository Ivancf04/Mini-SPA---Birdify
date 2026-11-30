import { showToast } from "../../core/dom.js";
import { signInWithIdentifier, registerAccount } from "../../services/authService.js";
import { icon } from "../../components/icons.js";

export const LoginView = {
  async render() {
    return `
      <div class="split-showcase">
        <aside class="split-showcase__aside">
          <div style="display:inline-flex; align-items:center; gap:10px;">
            <img src="icons/logo-mobile.png" alt="" width="40" height="40" style="border-radius:var(--r-full);" />
            <strong style="font-family:var(--font-display); font-size:1.25rem;">Birdify Ecosistema</strong>
          </div>
          <h2>Tu misma cuenta de la app móvil en el repositorio web</h2>
          <p>
            Consulta el feed de avistamientos validados por IA, explora mapas interactivos en Google Maps,
            revisa índices ecológicos y administra tu acceso a la API REST sin crear usuarios duplicados.
          </p>
          <ul class="split-showcase__bullets">
            <li>✓ Inicio de sesión con <strong>@usuario</strong> o correo electrónico</li>
            <li>✓ Sincronización directa con <code>public.users</code> en Supabase</li>
            <li>✓ Mapas georreferenciados y fichas ornitológicas de BCS</li>
          </ul>
        </aside>

        <section class="card auth-card">
          <h2 style="margin-top:0;">Iniciar sesión en Birdify</h2>
          <p class="page-subtitle" style="margin-bottom: var(--sp-lg); font-size: var(--fs-sm);">
            Accede con el mismo correo o nombre de usuario que utilizas en la app móvil Birdify.
          </p>

          <div id="auth-error" class="feedback-banner feedback-banner--error" hidden role="alert"></div>

          <form id="login-form">
            <div class="form-field">
              <label for="login-identifier">Correo electrónico o usuario *</label>
              <input
                id="login-identifier"
                name="identifier"
                type="text"
                autocomplete="username"
                placeholder="ej. carlos_bcs o tu@correo.com"
                required
              />
            </div>

            <div class="form-field">
              <label for="login-password">Contraseña *</label>
              <input
                id="login-password"
                name="password"
                type="password"
                autocomplete="current-password"
                placeholder="••••••••"
                required
              />
            </div>

            <button type="submit" id="login-submit-btn" class="btn btn--primary btn--block">
              <span>Entrar a mi cuenta</span>
              ${icon("arrow-right", { size: 16 })}
            </button>
          </form>

          <p style="margin-top: var(--sp-md); margin-bottom:0; font-size: var(--fs-sm); text-align:center;">
            ¿Aún no tienes cuenta?
            <a href="/registro" data-link><strong>Regístrate aquí</strong></a>
          </p>
        </section>
      </div>
    `;
  },

  mount(root, _params, { router }) {
    const form = root.querySelector("#login-form");
    const errBox = root.querySelector("#auth-error");
    const submitBtn = root.querySelector("#login-submit-btn");

    const onSubmit = async (e) => {
      e.preventDefault();
      errBox.hidden = true;
      submitBtn.disabled = true;
      submitBtn.textContent = "Verificando credenciales…";

      const fd = new FormData(form);
      try {
        await signInWithIdentifier(fd.get("identifier"), fd.get("password"));
        showToast("¡Bienvenido de vuelta a Birdify!");
        const redirect = new URLSearchParams(window.location.search).get("redirect") || "/";
        router.navigate(redirect, { replace: true });
      } catch (err) {
        errBox.textContent = err.message || "Error al iniciar sesión.";
        errBox.hidden = false;
        submitBtn.disabled = false;
        submitBtn.innerHTML = `<span>Entrar a mi cuenta</span>${icon("arrow-right", { size: 16 })}`;
      }
    };

    form?.addEventListener("submit", onSubmit);
    return () => form?.removeEventListener("submit", onSubmit);
  },
};

export const RegisterView = {
  async render() {
    return `
      <div class="split-showcase">
        <aside class="split-showcase__aside">
          <div style="display:inline-flex; align-items:center; gap:10px;">
            <img src="icons/logo-mobile.png" alt="" width="40" height="40" style="border-radius:var(--r-full);" />
            <strong style="font-family:var(--font-display); font-size:1.25rem;">Únete a Birdify</strong>
          </div>
          <h2>Una sola identidad para campo e investigación</h2>
          <p>
            Al crear tu cuenta gratuita obtienes acceso inmediato al repositorio web PWA y podrás iniciar sesión
            en la aplicación móvil Birdify para capturar avistamientos en campo.
          </p>
          <ul class="split-showcase__bullets">
            <li>✓ Plan Gratuito activado de forma automática</li>
            <li>✓ Consulta offline del catálogo y del feed comunitario</li>
            <li>✓ Escala cuando quieras a Plan Mensual ($99) o Anual ($800)</li>
          </ul>
        </aside>

        <section class="card auth-card">
          <h2 style="margin-top:0;">Crear cuenta</h2>
          <p class="page-subtitle" style="margin-bottom: var(--sp-lg); font-size: var(--fs-sm);">
            Tu cuenta funcionará automáticamente tanto en esta PWA como en la app móvil Birdify.
          </p>

          <div id="reg-error" class="feedback-banner feedback-banner--error" hidden role="alert"></div>
          <div id="reg-success" class="feedback-banner" hidden role="status"></div>

          <form id="register-form">
            <div class="form-field">
              <label for="reg-fullname">Nombre completo *</label>
              <input id="reg-fullname" name="fullname" type="text" autocomplete="name" placeholder="Ej. Ana López" required />
            </div>

            <div class="form-field">
              <label for="reg-username">Nombre de usuario *</label>
              <input
                id="reg-username"
                name="username"
                type="text"
                autocomplete="username"
                pattern="[a-zA-Z0-9_]{3,24}"
                title="3 a 24 caracteres alfanuméricos o guion bajo"
                placeholder="ej. ana_aves"
                required
              />
            </div>

            <div class="form-field">
              <label for="reg-email">Correo electrónico *</label>
              <input id="reg-email" name="email" type="email" autocomplete="email" placeholder="ana@ejemplo.com" required />
            </div>

            <div class="form-field">
              <label for="reg-password">Contraseña (mín. 6 caracteres) *</label>
              <input id="reg-password" name="password" type="password" autocomplete="new-password" minlength="6" placeholder="Mínimo 6 caracteres" required />
            </div>

            <button type="submit" id="reg-submit-btn" class="btn btn--primary btn--block">
              ${icon("check-circle", { size: 16 })}
              <span>Crear cuenta gratuita</span>
            </button>
          </form>

          <p style="margin-top: var(--sp-md); margin-bottom:0; font-size: var(--fs-sm); text-align:center;">
            ¿Ya tienes cuenta en la app móvil?
            <a href="/login" data-link><strong>Inicia sesión</strong></a>
          </p>
        </section>
      </div>
    `;
  },

  mount(root, _params, { router }) {
    const form = root.querySelector("#register-form");
    const errBox = root.querySelector("#reg-error");
    const okBox = root.querySelector("#reg-success");
    const btn = root.querySelector("#reg-submit-btn");

    const onSubmit = async (e) => {
      e.preventDefault();
      errBox.hidden = true;
      okBox.hidden = true;
      btn.disabled = true;
      btn.textContent = "Creando cuenta…";

      const fd = new FormData(form);
      try {
        const res = await registerAccount({
          fullname: fd.get("fullname"),
          username: fd.get("username"),
          email: fd.get("email"),
          password: fd.get("password"),
        });

        if (res.session) {
          showToast("Cuenta creada e iniciada en Plan Gratuito.");
          router.navigate("/", { replace: true });
        } else {
          okBox.textContent =
            "Cuenta registrada. Revisa tu correo electrónico para confirmar el enlace de activación.";
          okBox.hidden = false;
          form.reset();
          btn.disabled = false;
          btn.innerHTML = `${icon("check-circle", { size: 16 })}<span>Crear cuenta gratuita</span>`;
        }
      } catch (err) {
        errBox.textContent = err.message || "No fue posible crear la cuenta.";
        errBox.hidden = false;
        btn.disabled = false;
        btn.innerHTML = `${icon("check-circle", { size: 16 })}<span>Crear cuenta gratuita</span>`;
      }
    };

    form?.addEventListener("submit", onSubmit);
    return () => form?.removeEventListener("submit", onSubmit);
  },
};

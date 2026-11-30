import { BASE_PATH } from "../pwa/registerSW.js";
import { store } from "../core/store.js";
import { PremiumGate, EmptyState } from "../components/ui.js";

export default class Router {
  constructor(routes, rootElement, { onAfterNavigate } = {}) {
    this.routes = routes;
    this.root = rootElement;
    this.onAfterNavigate = onAfterNavigate;
    this.activeCleanup = null;
    this.hasRenderedOnce = false;

    window.addEventListener("popstate", () => this.render({ isNavigation: true }));

    document.addEventListener("click", (event) => {
      const link = event.target?.closest?.("[data-link]");
      if (!link) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      this.navigate(link.getAttribute("href"));
    });
  }

  navigate(path, { replace = false } = {}) {
    const target = this.toAppPath(path);
    if (replace) {
      window.history.replaceState({}, "", target);
    } else {
      window.history.pushState({}, "", target);
      window.scrollTo({ top: 0, behavior: "instant" });
    }
    this.render({ isNavigation: !replace, preserveInputFocus: replace });
  }

  toAppPath(path) {
    if (BASE_PATH === "/" || path.startsWith(BASE_PATH)) return path;
    return BASE_PATH + path.replace(/^\//, "");
  }

  normalizeCurrentPath() {
    const rawPath = window.location.pathname;
    if (BASE_PATH !== "/" && rawPath.startsWith(BASE_PATH)) {
      return "/" + rawPath.slice(BASE_PATH.length).replace(/^\/+/, "");
    }
    return rawPath || "/";
  }

  matchRoute(path) {
    const direct = this._findMatch(path);
    if (direct) return direct;
    const stripped = path.replace(/^\/[^/]+/, "") || "/";
    return this._findMatch(stripped);
  }

  _findMatch(path) {
    const cleanPath = path.length > 1 ? path.replace(/\/+$/, "") : path;
    for (const route of this.routes) {
      if (route.path === cleanPath) return { route, params: {} };

      const routeSegs = route.path.split("/");
      const pathSegs = cleanPath.split("/");
      if (routeSegs.length !== pathSegs.length) continue;

      let matched = true;
      const params = {};
      for (let i = 0; i < routeSegs.length; i++) {
        if (routeSegs[i].startsWith(":")) {
          params[routeSegs[i].slice(1)] = decodeURIComponent(pathSegs[i]);
        } else if (routeSegs[i] !== pathSegs[i]) {
          matched = false;
          break;
        }
      }
      if (matched) return { route, params };
    }
    return null;
  }

  _unmountActive() {
    if (typeof this.activeCleanup === "function") {
      try {
        this.activeCleanup();
      } catch (err) {
        console.warn("[Router] View cleanup warning:", err);
      }
      this.activeCleanup = null;
    }
  }

  _routeFocusAfterUpdate({ isNavigation, focusedInputState }) {
    if (focusedInputState?.id) {
      const nextInput = document.getElementById(focusedInputState.id);
      if (nextInput && typeof nextInput.focus === "function") {
        nextInput.focus({ preventScroll: true });
        if (
          typeof nextInput.setSelectionRange === "function" &&
          typeof focusedInputState.start === "number"
        ) {
          try {
            nextInput.setSelectionRange(focusedInputState.start, focusedInputState.end);
          } catch {}
        }
        return;
      }
    }

    if (!isNavigation) return;

    const heading = this.root.querySelector("h1, h2");
    if (heading) {
      if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
      heading.focus({ preventScroll: true });
    } else {
      this.root.focus?.({ preventScroll: true });
    }
  }

  async _commitDom(applyFn, { useTransition, isNavigation, focusedInputState }) {
    if (!useTransition || typeof document.startViewTransition !== "function") {
      await applyFn();
      this._routeFocusAfterUpdate({ isNavigation, focusedInputState });
      return;
    }

    const transition = document.startViewTransition(async () => {
      await applyFn();
    });
    transition.finished.finally(() => {
      this._routeFocusAfterUpdate({ isNavigation, focusedInputState });
    });
  }

  async render({ isNavigation = false, preserveInputFocus = false } = {}) {
    const activeEl = document.activeElement;
    const focusedInputState =
      preserveInputFocus && activeEl && activeEl.id && this.root.contains(activeEl)
        ? {
            id: activeEl.id,
            start: activeEl.selectionStart,
            end: activeEl.selectionEnd,
          }
        : null;

    this._unmountActive();

    const currentPath = this.normalizeCurrentPath();
    const match = this.matchRoute(currentPath);
    const useTransition = this.hasRenderedOnce && isNavigation;

    if (!this.hasRenderedOnce) {
      this.root.innerHTML = `
        <div class="skeleton-loader" aria-label="Cargando contenido…" role="status">
          <div class="skeleton-block title"></div>
          <div class="skeleton-block card"></div>
          <div class="skeleton-block card"></div>
        </div>
      `;
    }

    if (!match) {
      const { default: NotFoundView } = await import("../views/NotFoundView.js");
      await this._commitDom(
        () => {
          this.root.innerHTML = `<div class="view-enter">${NotFoundView()}</div>`;
        },
        { useTransition, isNavigation, focusedInputState }
      );
      this.hasRenderedOnce = true;
      this.onAfterNavigate?.(currentPath);
      return;
    }

    const { route, params } = match;
    const meta = route.meta || {};

    // Guard 1: Guest-only routes (login/registro)
    if (meta.guestOnly && store.isAuthenticated()) {
      return this.navigate("/cuenta", { replace: true });
    }

    // Guard 2: Authenticated routes
    if (meta.requiresAuth && !store.isAuthenticated()) {
      const returnTo = encodeURIComponent(currentPath + window.location.search);
      return this.navigate(`/login?redirect=${returnTo}`, { replace: true });
    }

    // Guard 3: Admin / Moderator RBAC
    if (meta.roles && !store.hasRole(meta.roles)) {
      await this._commitDom(
        () => {
          this.root.innerHTML = `<div class="view-enter">${EmptyState({
            title: "Acceso restringido",
            subtitle:
              "Esta sección está reservada para moderadores y administradores científicos de Birdify.",
            actionHref: "/",
            actionLabel: "Volver al inicio",
            iconName: "shield-alert",
          })}</div>`;
        },
        { useTransition, isNavigation, focusedInputState }
      );
      this.hasRenderedOnce = true;
      this.onAfterNavigate?.(currentPath);
      return;
    }

    // Guard 4: Feature flag gating (e.g., Developer API Keys)
    if (meta.requiredFeature && !store.hasFeature(meta.requiredFeature)) {
      await this._commitDom(
        () => {
          this.root.innerHTML = `<div class="view-enter">${PremiumGate({
            title: meta.gateTitle || "Función exclusiva de Birdify Premium",
            description:
              meta.gateDescription ||
              "Actualiza tu cuenta al Plan Mensual ($99 MXN) o Anual ($800 MXN) para desbloquear este módulo.",
          })}</div>`;
        },
        { useTransition, isNavigation, focusedInputState }
      );
      this.hasRenderedOnce = true;
      this.onAfterNavigate?.(currentPath);
      return;
    }

    const viewModule = await route.load();
    const viewDef = viewModule.default || viewModule;

    if (typeof viewDef === "function") {
      const rendered = await viewDef(params, { router: this });
      await this._commitDom(
        () => {
          this.root.innerHTML = `<div class="view-enter">${String(rendered ?? "")}</div>`;
        },
        { useTransition, isNavigation, focusedInputState }
      );
    } else if (viewDef && typeof viewDef.render === "function") {
      const rendered = await viewDef.render(params, { router: this });
      await this._commitDom(
        async () => {
          this.root.innerHTML = `<div class="view-enter">${String(rendered ?? "")}</div>`;
          if (typeof viewDef.mount === "function") {
            this.activeCleanup = (await viewDef.mount(this.root, params, { router: this })) || null;
          }
        },
        { useTransition, isNavigation, focusedInputState }
      );
    }

    this.hasRenderedOnce = true;
    document.title = `Birdify — ${route.title || "Repositorio Ornitológico"}`;
    this.onAfterNavigate?.(currentPath);
  }

  init() {
    this.render({ isNavigation: false });
  }
}

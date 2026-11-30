export const routes = [
  {
    path: "/",
    title: "Inicio",
    load: () => import("../features/home/LandingView.js"),
  },
  {
    path: "/catalogo",
    title: "Catálogo de Aves",
    load: () => import("../features/catalog/CatalogViews.js").then((m) => m.CatalogView),
  },
  {
    path: "/aves/:id",
    title: "Ficha Ornitológica",
    load: () => import("../features/catalog/CatalogViews.js").then((m) => m.BirdDetailView),
  },
  {
    path: "/estadisticas",
    title: "Analíticas de Avistamientos",
    load: () => import("../features/analytics/AnalyticsView.js").then((m) => m.AnalyticsView),
  },
  {
    path: "/avistamientos",
    title: "Avistamientos",
    load: () => import("../features/sightings/SightingsFeature.js").then((m) => m.SightingsFeature),
  },
  {
    path: "/diagnostico",
    title: "Diagnóstico PWA",
    load: () => import("../features/admin/DiagnosticFeature.js").then((m) => m.DiagnosticFeature),
  },
  {
    path: "/planes",
    title: "Planes y Suscripción",
    load: () => import("../features/plans/PlansViews.js").then((m) => m.PlansView),
  },
  {
    path: "/checkout",
    title: "Activar Premium",
    meta: { requiresAuth: true },
    load: () => import("../features/plans/PlansViews.js").then((m) => m.CheckoutView),
  },
  {
    path: "/desarrolladores",
    title: "API de Datos y Llaves",
    meta: {
      requiresAuth: true,
      requiredFeature: "api_access",
      gateTitle: "Consola de API exclusiva para suscriptores Premium",
      gateDescription:
        "Activa el Plan Mensual ($99 MXN) o Anual ($800 MXN) para generar API keys y consultar el repositorio REST.",
    },
    load: () => import("../features/developer/DeveloperView.js").then((m) => m.DeveloperView),
  },
  {
    path: "/cuenta",
    title: "Mi Cuenta",
    meta: { requiresAuth: true },
    load: () => import("../features/account/AccountView.js").then((m) => m.AccountView),
  },
  {
    path: "/login",
    title: "Iniciar Sesión",
    meta: { guestOnly: true },
    load: () => import("../features/auth/AuthViews.js").then((m) => m.LoginView),
  },
  {
    path: "/registro",
    title: "Crear Cuenta",
    meta: { guestOnly: true },
    load: () => import("../features/auth/AuthViews.js").then((m) => m.RegisterView),
  },
  {
    path: "/admin/moderacion",
    title: "Moderación IA",
    meta: { requiresAuth: true, roles: ["admin", "moderator"] },
    load: () => import("../features/admin/ModerationView.js").then((m) => m.ModerationView),
  },
  {
    path: "/admin/diagnostico",
    title: "Diagnóstico PWA",
    load: () => import("../features/admin/DiagnosticFeature.js").then((m) => m.DiagnosticFeature),
  },
  {
    path: "/acerca",
    title: "Nosotros",
    load: () => import("../views/AboutView.js"),
  },
];

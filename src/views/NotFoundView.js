import { EmptyState } from "../components/ui.js";

export default function NotFoundView() {
  return EmptyState({
    title: "404 — Ruta fuera del mapa de vuelo",
    subtitle: "La página solicitada no existe en Birdify o fue movida a otra sección.",
    actionHref: "/",
    actionLabel: "Volver al inicio",
    iconName: "compass",
  });
}

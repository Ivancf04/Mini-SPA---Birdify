const SENDER_COLORS_LIGHT = [
  "#00796B",
  "#1976D2",
  "#C2185B",
  "#7B1FA2",
  "#E65100",
  "#388E3C",
  "#5D4037",
  "#0097A7",
];

const SENDER_COLORS_DARK = [
  "#4DB6AC",
  "#64B5F6",
  "#F06292",
  "#BA68C8",
  "#FFB74D",
  "#81C784",
  "#BCAAA4",
  "#4DD0E1",
];

/**
 * Deterministic sender/observer color ported from Birdify Mobile Design System
 */
export function getSenderColor(userId, isDark = false) {
  if (!userId) return isDark ? SENDER_COLORS_DARK[0] : SENDER_COLORS_LIGHT[0];
  let hash = 0;
  for (let i = 0; i < userId.length; i++) {
    hash = (hash << 5) - hash + userId.charCodeAt(i);
    hash |= 0;
  }
  const palette = isDark ? SENDER_COLORS_DARK : SENDER_COLORS_LIGHT;
  return palette[Math.abs(hash) % palette.length];
}

export function formatCurrency(cents, currency = "MXN") {
  const amount = Number(cents || 0) / 100;
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency,
    maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
  }).format(amount);
}

export function formatDate(iso, { withTime = false } = {}) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString("es-MX", {
    year: "numeric",
    month: "short",
    day: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

export function formatNumber(num, decimals = 0) {
  return new Intl.NumberFormat("es-MX", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Number(num || 0));
}

export const MONTH_NAMES_SHORT = [
  "Ene",
  "Feb",
  "Mar",
  "Abr",
  "May",
  "Jun",
  "Jul",
  "Ago",
  "Sep",
  "Oct",
  "Nov",
  "Dic",
];

import { escapeHtml } from "../core/dom.js";
import { store } from "../core/store.js";
import { KEYS, getLocal, setLocal } from "../utils/storage.js";
import { getSenderColor } from "../utils/format.js";

const NAV_ITEMS = [
  {
    path: "/",
    label: "Inicio",
    mobile: true,
    icon: `<svg viewBox="0 0 24 24"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>`,
  },
  {
    path: "/avistamientos",
    label: "Avistamientos",
    mobile: true,
    icon: `<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>`,
  },
  {
    path: "/catalogo",
    label: "Especies",
    mobile: true,
    icon: `<svg viewBox="0 0 24 24"><path d="M12 19c-4.3 0-7.8-3.4-8-7.7C3.8 6.8 7.5 3 12 3c4.4 0 8 3.6 8 8 0 4.4-3.6 8-8 8z"/><path d="M12 8v8M8 12h8"/></svg>`,
  },
  {
    path: "/estadisticas",
    label: "Analíticas",
    mobile: true,
    icon: `<svg viewBox="0 0 24 24"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>`,
  },
  {
    path: "/planes",
    label: "Planes",
    mobile: true,
    icon: `<svg viewBox="0 0 24 24"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
  },
  {
    path: "/diagnostico",
    label: "Diagnóstico",
    mobile: false,
    icon: "",
  },
];

export function renderDynamicNav(currentPath = "/") {
  const navContainer = document.getElementById("main-nav");
  const bottomNav = document.getElementById("bottom-nav");
  const authSlot = document.getElementById("header-auth-slot");
  if (!navContainer || !authSlot) return;

  const isAuth = store.isAuthenticated();
  const isPrem = store.isPremium();
  const isMod = store.hasRole(["admin", "moderator"]);
  const { user } = store.getState();

  const items = [...NAV_ITEMS];
  if (isPrem) {
    items.splice(4, 0, { path: "/desarrolladores", label: "API Datos", mobile: false, icon: "" });
  }
  if (isMod) {
    items.push({ path: "/admin/moderacion", label: "Moderación IA", mobile: false, icon: "" });
  }

  const isActivePath = (itemPath) =>
    itemPath === "/"
      ? currentPath === "/"
      : currentPath === itemPath || currentPath.startsWith(`${itemPath}/`);

  navContainer.innerHTML = items
    .map(
      (item) =>
        `<a href="${escapeHtml(item.path)}" data-link class="nav-link ${
          isActivePath(item.path) ? "nav-link--active" : ""
        }">${escapeHtml(item.label)}</a>`
    )
    .join("");

  if (bottomNav) {
    bottomNav.innerHTML = NAV_ITEMS.filter((i) => i.mobile)
      .map(
        (item) => `
        <a href="${escapeHtml(item.path)}" data-link class="bottom-nav__item ${
          isActivePath(item.path) ? "bottom-nav__item--active" : ""
        }">
          ${item.icon}
          <span>${escapeHtml(item.label)}</span>
        </a>
      `
      )
      .join("");
  }

  // Header right profileButton (32x32 circular avatar matching React Native Header StyleSheet)
  if (!isAuth) {
    authSlot.innerHTML = `
      <a href="/login" data-link class="btn btn--primary btn--sm">Entrar</a>
    `;
  } else {
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    const bg = getSenderColor(user?.id || user?.username, isDark);
    const initials = escapeHtml(String(user?.username || "U").slice(0, 2).toUpperCase());
    const avatarInner = user?.profile_pic_url
      ? `<img src="${escapeHtml(user.profile_pic_url)}" alt="@${escapeHtml(user.username)}" class="profile-image" />`
      : `<span style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:${bg};color:#fff;font-weight:700;font-size:11px;">${initials}</span>`;

    authSlot.innerHTML = `
      <a href="/cuenta" data-link class="profile-button" title="Mi cuenta (@${escapeHtml(user?.username || "cuenta")})">
        ${avatarInner}
      </a>
    `;
  }
}

export function renderThemeButtonIcon(theme) {
  const btn = document.getElementById("theme-toggle");
  if (!btn) return;
  btn.innerHTML =
    theme === "dark"
      ? `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/></svg>`
      : `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;
}

export function initThemeToggle() {
  const saved = getLocal(KEYS.THEME, "");
  const prefersDark =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  const initial = saved || (prefersDark ? "dark" : "light");

  const apply = (theme) => {
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (theme === "dark") {
      document.documentElement.setAttribute("data-theme", "dark");
      if (metaTheme) metaTheme.setAttribute("content", "#121212");
    } else {
      document.documentElement.removeAttribute("data-theme");
      if (metaTheme) metaTheme.setAttribute("content", "#154212");
    }
    renderThemeButtonIcon(theme);
  };

  apply(initial);

  document.getElementById("theme-toggle")?.addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    setLocal(KEYS.THEME, next);
    apply(next);
  });

  window.addEventListener("storage", (event) => {
    if (event.key === KEYS.THEME) {
      apply(event.newValue || "light");
    }
  });
}

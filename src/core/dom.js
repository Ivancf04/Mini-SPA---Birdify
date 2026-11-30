/**
 * Utilidades sencillas del DOM (nivel estándar ES Modules visto en clase):
 * - escapeHtml: previene inyección HTML en textos dinámicos
 * - delegate: delegación de eventos con función de limpieza al cambiar de vista
 * - showToast: aviso flotante accesible y no bloqueante
 */

import { icon } from "../components/icons.js";

const ESCAPE_MAP = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(value) {
  if (value === null || value === undefined) return "";
  return String(value).replace(/[&<>"']/g, (ch) => ESCAPE_MAP[ch]);
}

export function delegate(root, eventType, selector, handler) {
  const listener = (event) => {
    const target = event.target ? event.target.closest(selector) : null;
    if (!target || !root.contains(target)) return;
    handler(event, target);
  };
  root.addEventListener(eventType, listener);
  return () => root.removeEventListener(eventType, listener);
}

export function showToast(message, variant = "info", durationMs = 4200) {
  let stack = document.getElementById("toast-stack");
  if (!stack) {
    stack = document.createElement("div");
    stack.id = "toast-stack";
    stack.className = "toast-stack";
    stack.setAttribute("role", "status");
    stack.setAttribute("aria-live", "polite");
    document.body.appendChild(stack);
  }

  const el = document.createElement("div");
  const isError = variant === "error";
  el.className = `toast ${isError ? "toast--error" : ""}`;
  el.innerHTML = `${icon(isError ? "alert-triangle" : "check-circle", { size: 17 })}<span>${escapeHtml(message)}</span>`;
  stack.appendChild(el);

  setTimeout(() => {
    el.remove();
  }, durationMs);
}

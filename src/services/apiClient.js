import { getApiBaseUrl } from "../config.js";
import { store } from "../core/store.js";

export class ApiClientError extends Error {
  constructor(message, { status = 0, code = "NETWORK_ERROR", details = null } = {}) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * Single DRY HTTP client for Birdify PWA:
 * - Resolves base URL dynamically
 * - Injects Supabase JWT when present
 * - Applies AbortController timeout + 1 conditional network retry on GET
 * - Unifies error handling across all services
 */
export async function apiRequest(
  pathOrUrl,
  {
    method = "GET",
    body = undefined,
    headers = {},
    timeoutMs = 8000,
    retries = method === "GET" ? 1 : 0,
    rawResponse = false,
  } = {}
) {
  const url = pathOrUrl.startsWith("http")
    ? pathOrUrl
    : `${getApiBaseUrl()}${pathOrUrl.startsWith("/") ? "" : "/"}${pathOrUrl}`;

  const token = store.getState().session?.access_token || null;
  const reqHeaders = {
    ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...headers,
  };

  let attempt = 0;
  while (attempt <= retries) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        method,
        headers: reqHeaders,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (rawResponse && response.ok) {
        return response;
      }

      let payload = null;
      const contentType = response.headers.get("content-type") || "";
      if (contentType.includes("application/json")) {
        payload = await response.json();
      } else {
        const text = await response.text();
        if (response.ok) return text;
        payload = { errorMessage: text };
      }

      if (!response.ok) {
        const errObj = payload?.error;
        const message =
          (typeof errObj === "object" ? errObj?.message : errObj) ||
          payload?.errorMessage ||
          `Error HTTP ${response.status}`;
        const code = (typeof errObj === "object" && errObj?.code) || `HTTP_${response.status}`;
        throw new ApiClientError(message, {
          status: response.status,
          code,
          details: typeof errObj === "object" ? errObj?.details : null,
        });
      }

      return payload;
    } catch (err) {
      clearTimeout(timer);
      if (err instanceof ApiClientError) {
        throw err;
      }
      if (attempt < retries) {
        attempt++;
        continue;
      }
      if (err.name === "AbortError") {
        throw new ApiClientError("El servidor tardó demasiado en responder (timeout).", {
          status: 0,
          code: "TIMEOUT",
        });
      }
      throw new ApiClientError(
        navigator.onLine === false
          ? "Estás sin conexión a internet."
          : err.message || "Error de conexión con el servidor.",
        { status: 0, code: "NETWORK_ERROR" }
      );
    }
  }
}

export const apiClient = {
  get: (path, opts) => apiRequest(path, { ...opts, method: "GET" }),
  post: (path, body, opts) => apiRequest(path, { ...opts, method: "POST", body }),
  patch: (path, body, opts) => apiRequest(path, { ...opts, method: "PATCH", body }),
  delete: (path, opts) => apiRequest(path, { ...opts, method: "DELETE" }),
};

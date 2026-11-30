import { HttpError } from "../lib/httpError.js";

export function errorHandler(err, _req, res, _next) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({
      ok: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
      errorMessage: err.message,
    });
  }

  if (err && typeof err.message === "string" && err.message.includes("not permitted by CORS")) {
    return res.status(403).json({
      ok: false,
      error: { code: "CORS_FORBIDDEN", message: err.message },
      errorMessage: err.message,
    });
  }

  console.error("[Server Unhandled Error]:", err);
  const message = err?.message || "Error interno del servidor.";
  return res.status(500).json({
    ok: false,
    error: { code: "INTERNAL_ERROR", message },
    errorMessage: message,
  });
}

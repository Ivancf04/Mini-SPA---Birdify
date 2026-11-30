export class HttpError extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (code, message, details) => new HttpError(400, code, message, details);
export const unauthorized = (code = "UNAUTHORIZED", message = "Autenticación requerida.") =>
  new HttpError(401, code, message);
export const paymentRequired = (code = "PLAN_UPGRADE_REQUIRED", message = "Se requiere Plan Premium.") =>
  new HttpError(402, code, message);
export const forbidden = (code = "FORBIDDEN", message = "No tienes permisos para esta acción.", details) =>
  new HttpError(403, code, message, details);
export const notFound = (code = "NOT_FOUND", message = "Recurso no encontrado.") =>
  new HttpError(404, code, message);
export const conflict = (code = "CONFLICT", message = "Conflicto con el estado actual.") =>
  new HttpError(409, code, message);
export const tooManyRequests = (code = "QUOTA_EXCEEDED", message = "Cuota diaria de API excedida.", details) =>
  new HttpError(429, code, message, details);
export const internalError = (message = "Error interno del servidor.") =>
  new HttpError(500, "INTERNAL_ERROR", message);

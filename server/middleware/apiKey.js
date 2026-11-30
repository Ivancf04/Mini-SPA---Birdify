import crypto from "node:crypto";
import { forbidden, tooManyRequests, unauthorized } from "../lib/httpError.js";
import { asyncHandler } from "../lib/asyncHandler.js";

export function hashApiKey(rawKey) {
  return crypto.createHash("sha256").update(String(rawKey)).digest("hex");
}

function extractApiKey(req) {
  const headerKey = req.headers["x-api-key"];
  if (headerKey && typeof headerKey === "string") return headerKey.trim();

  const auth = req.headers.authorization;
  if (auth && typeof auth === "string") {
    const match = auth.match(/^ApiKey\s+(.+)$/i);
    if (match) return match[1].trim();
  }
  return null;
}

export function createApiKeyMiddleware({ apiKeysService }) {
  return asyncHandler(async (req, res, next) => {
    const rawKey = extractApiKey(req);
    if (!rawKey) {
      throw unauthorized(
        "API_KEY_MISSING",
        "Incluye tu llave en el encabezado 'x-api-key' para consumir la API de datos."
      );
    }

    const result = await apiKeysService.consumeKey(rawKey);

    if (!result.valid) {
      if (result.reason === "DAILY_QUOTA_EXCEEDED") {
        res.setHeader("X-RateLimit-Limit", String(result.daily_quota || 0));
        res.setHeader("X-RateLimit-Remaining", "0");
        throw tooManyRequests(
          "DAILY_QUOTA_EXCEEDED",
          `Has alcanzado la cuota diaria de ${result.daily_quota} peticiones de tu plan.`,
          { dailyQuota: result.daily_quota }
        );
      }
      if (result.reason === "PLAN_API_ACCESS_REQUIRED") {
        throw forbidden(
          "PLAN_API_ACCESS_REQUIRED",
          "Tu suscripción actual no incluye acceso activo a la API de datos."
        );
      }
      throw unauthorized("API_KEY_INVALID", "La API key proporcionada es inválida o fue revocada.");
    }

    const remaining = Math.max(0, Number(result.daily_quota) - Number(result.request_count));
    res.setHeader("X-RateLimit-Limit", String(result.daily_quota));
    res.setHeader("X-RateLimit-Remaining", String(remaining));

    req.apiConsumer = {
      keyId: result.key_id,
      userId: result.user_id,
      planId: result.plan_id,
      dailyQuota: result.daily_quota,
      requestCount: result.request_count,
    };

    return next();
  });
}

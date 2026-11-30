import { unauthorized } from "../lib/httpError.js";
import { asyncHandler } from "../lib/asyncHandler.js";

function extractBearerToken(req) {
  const header = req.headers.authorization || req.headers.Authorization;
  if (!header || typeof header !== "string") return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export function createAuthMiddlewares({ verifyToken }) {
  const optionalAuth = asyncHandler(async (req, _res, next) => {
    const token = extractBearerToken(req);
    if (!token) {
      req.user = null;
      req.accessToken = null;
      return next();
    }

    const user = await verifyToken(token);
    req.user = user || null;
    req.accessToken = user ? token : null;
    return next();
  });

  const requireAuth = asyncHandler(async (req, _res, next) => {
    const token = extractBearerToken(req);
    if (!token) {
      throw unauthorized("AUTH_TOKEN_MISSING", "Debes iniciar sesión para realizar esta operación.");
    }

    const user = await verifyToken(token);
    if (!user) {
      throw unauthorized("AUTH_TOKEN_INVALID", "Tu sesión expiró o el token no es válido.");
    }

    req.user = user;
    req.accessToken = token;
    return next();
  });

  return { optionalAuth, requireAuth };
}

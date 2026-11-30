import { forbidden, unauthorized } from "../lib/httpError.js";
import { asyncHandler } from "../lib/asyncHandler.js";

export function createRoleMiddleware({ usersRepo }) {
  return function requireRole(allowedRoles = ["admin", "moderator"]) {
    return asyncHandler(async (req, _res, next) => {
      if (!req.user?.id) {
        throw unauthorized();
      }
      const profile = await usersRepo.findById(req.user.id);
      if (!profile || !allowedRoles.includes(profile.user_level)) {
        throw forbidden(
          "INSUFFICIENT_ROLE",
          "Acceso restringido a moderadores y administradores de Birdify."
        );
      }
      req.userProfile = profile;
      return next();
    });
  };
}

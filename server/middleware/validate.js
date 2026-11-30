import { badRequest } from "../lib/httpError.js";

export function validate(schemas = {}) {
  return (req, _res, next) => {
    try {
      if (schemas.params) {
        const parsed = schemas.params.safeParse(req.params);
        if (!parsed.success) {
          throw badRequest("INVALID_PARAMS", "Parámetros de ruta inválidos.", parsed.error.flatten());
        }
        req.params = parsed.data;
      }

      if (schemas.query) {
        const parsed = schemas.query.safeParse(req.query);
        if (!parsed.success) {
          throw badRequest("INVALID_QUERY", "Parámetros de consulta inválidos.", parsed.error.flatten());
        }
        req.validatedQuery = parsed.data;
      }

      if (schemas.body) {
        const parsed = schemas.body.safeParse(req.body ?? {});
        if (!parsed.success) {
          throw badRequest("INVALID_BODY", "Datos de entrada inválidos.", parsed.error.flatten());
        }
        req.body = parsed.data;
      }

      return next();
    } catch (err) {
      return next(err);
    }
  };
}

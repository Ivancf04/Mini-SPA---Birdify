import { Router } from "express";
import { asyncHandler } from "../../lib/asyncHandler.js";
import { validate } from "../../middleware/validate.js";
import { checkoutBodySchema, cancelBodySchema } from "./subscriptions.schema.js";

export function createSubscriptionsRouter({
  subscriptionsService,
  usersRepo,
  requireAuth,
  loadPlan,
}) {
  const router = Router();

  router.get(
    "/plans",
    asyncHandler(async (_req, res) => {
      const plans = await subscriptionsService.getPlans();
      res.status(200).json({ ok: true, plans });
    })
  );

  router.get(
    "/me",
    requireAuth,
    loadPlan,
    asyncHandler(async (req, res) => {
      const profile = await usersRepo.findById(req.user.id);
      res.status(200).json({
        ok: true,
        user: profile || { id: req.user.id, email: req.user.email, user_level: "general" },
        plan: req.plan,
      });
    })
  );

  router.post(
    "/subscriptions/checkout",
    requireAuth,
    validate({ body: checkoutBodySchema }),
    asyncHandler(async (req, res) => {
      const result = await subscriptionsService.checkout(req.user.id, req.body);
      res.status(200).json({
        ok: true,
        message: "Suscripción Premium activada exitosamente (pago simulado).",
        ...result,
      });
    })
  );

  router.post(
    "/subscriptions/cancel",
    requireAuth,
    validate({ body: cancelBodySchema }),
    asyncHandler(async (req, res) => {
      const subscription = await subscriptionsService.cancel(req.user.id, req.body);
      res.status(200).json({
        ok: true,
        message: req.body.immediate
          ? "Suscripción cambiada al Plan Gratuito de inmediato."
          : "Renovación cancelada; conservarás beneficios hasta el fin del periodo actual.",
        subscription,
      });
    })
  );

  return router;
}

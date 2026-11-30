import { forbidden } from "../lib/httpError.js";
import { asyncHandler } from "../lib/asyncHandler.js";

export const FREE_PLAN_FALLBACK = Object.freeze({
  planId: "free",
  name: "Plan Gratuito",
  status: "active",
  isPremium: false,
  apiDailyQuota: 0,
  features: {
    basic_catalog: true,
    basic_stats: true,
    sightings_log: true,
    detailed_bird: false,
    advanced_stats: false,
    api_access: false,
    export_csv: false,
  },
});

export function createPlanMiddlewares({ subscriptionsService }) {
  const loadPlan = asyncHandler(async (req, _res, next) => {
    if (!req.user?.id) {
      req.plan = FREE_PLAN_FALLBACK;
      return next();
    }

    req.plan = await subscriptionsService.getEffectivePlan(req.user.id);
    return next();
  });

  function requireFeature(featureKey) {
    return (req, _res, next) => {
      const plan = req.plan || FREE_PLAN_FALLBACK;
      if (plan.features && plan.features[featureKey] === true) {
        return next();
      }
      return next(
        forbidden(
          "PREMIUM_FEATURE_REQUIRED",
          `Esta funcionalidad requiere un Plan Premium activo (${featureKey}).`,
          { requiredFeature: featureKey, currentPlan: plan.planId }
        )
      );
    };
  }

  return { loadPlan, requireFeature };
}

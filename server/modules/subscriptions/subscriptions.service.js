import { badRequest } from "../../lib/httpError.js";
import { FREE_PLAN_FALLBACK } from "../../middleware/loadPlan.js";

function addBillingPeriod(startDate, period) {
  const end = new Date(startDate.getTime());
  if (period === "month") {
    end.setMonth(end.getMonth() + 1);
  } else if (period === "year") {
    end.setFullYear(end.getFullYear() + 1);
  }
  return end;
}

export function createSubscriptionsService({ subscriptionsRepo, paymentSimulator, cacheTtlMs = 20_000 }) {
  const planCache = new Map();

  function invalidateCache(userId) {
    planCache.delete(userId);
  }

  async function getPlans() {
    return subscriptionsRepo.listPlans();
  }

  async function getEffectivePlan(userId) {
    const cached = planCache.get(userId);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    const row = await subscriptionsRepo.findUserSubscription(userId);
    if (!row || !row.subscription_plans) {
      return FREE_PLAN_FALLBACK;
    }

    const periodExpired =
      row.current_period_end && new Date(row.current_period_end).getTime() <= Date.now();
    if (row.status === "expired" || periodExpired) {
      return FREE_PLAN_FALLBACK;
    }

    const plan = row.subscription_plans;
    const features = {
      ...FREE_PLAN_FALLBACK.features,
      ...(plan.features || {}),
    };

    const effective = {
      planId: plan.id,
      name: plan.name,
      status: row.status,
      cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
      currentPeriodEnd: row.current_period_end || null,
      paymentRef: row.payment_ref || null,
      priceCents: plan.price_cents,
      currency: plan.currency,
      billingPeriod: plan.billing_period,
      apiDailyQuota: plan.api_daily_quota,
      isPremium: plan.price_cents > 0,
      features,
    };

    planCache.set(userId, { value: effective, expiresAt: Date.now() + cacheTtlMs });
    return effective;
  }

  async function checkout(userId, { planId, card }) {
    const plan = await subscriptionsRepo.findPlanById(planId);
    if (!plan || plan.price_cents <= 0) {
      throw badRequest("INVALID_PLAN", "Selecciona un plan Premium válido (mensual o anual).");
    }

    const receipt = paymentSimulator.charge(card, plan);
    const now = new Date();
    const periodEnd = addBillingPeriod(now, plan.billing_period);

    await subscriptionsRepo.upsertSubscription({
      user_id: userId,
      plan_id: plan.id,
      status: "active",
      cancel_at_period_end: false,
      current_period_start: now.toISOString(),
      current_period_end: periodEnd.toISOString(),
      payment_ref: receipt.paymentRef,
    });

    invalidateCache(userId);
    const updatedPlan = await getEffectivePlan(userId);
    return { subscription: updatedPlan, receipt };
  }

  async function cancel(userId, { immediate = false } = {}) {
    if (immediate) {
      await subscriptionsRepo.upsertSubscription({
        user_id: userId,
        plan_id: "free",
        status: "active",
        cancel_at_period_end: false,
        current_period_end: null,
        payment_ref: null,
      });
    } else {
      const existing = await subscriptionsRepo.findUserSubscription(userId);
      if (!existing || existing.plan_id === "free") {
        throw badRequest("NO_ACTIVE_PREMIUM", "Actualmente ya te encuentras en el Plan Gratuito.");
      }
      await subscriptionsRepo.upsertSubscription({
        user_id: userId,
        plan_id: existing.plan_id,
        status: "canceled",
        cancel_at_period_end: true,
        current_period_start: existing.current_period_start,
        current_period_end: existing.current_period_end,
        payment_ref: existing.payment_ref,
      });
    }

    invalidateCache(userId);
    return getEffectivePlan(userId);
  }

  return {
    getPlans,
    getEffectivePlan,
    checkout,
    cancel,
    invalidateCache,
  };
}

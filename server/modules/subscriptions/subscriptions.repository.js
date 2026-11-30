export function createSubscriptionsRepository(adminClient) {
  async function listPlans() {
    const { data, error } = await adminClient
      .from("subscription_plans")
      .select("*")
      .order("sort_order", { ascending: true });

    if (error) throw error;
    return data || [];
  }

  async function findPlanById(planId) {
    const { data, error } = await adminClient
      .from("subscription_plans")
      .select("*")
      .eq("id", planId)
      .maybeSingle();

    if (error) throw error;
    return data;
  }

  async function findUserSubscription(userId) {
    const { data, error } = await adminClient
      .from("user_subscriptions")
      .select("*, subscription_plans(*)")
      .eq("user_id", userId)
      .maybeSingle();

    if (error) throw error;
    return data;
  }

  async function upsertSubscription(payload) {
    const { data, error } = await adminClient
      .from("user_subscriptions")
      .upsert({ ...payload, updated_at: new Date().toISOString() }, { onConflict: "user_id" })
      .select("*, subscription_plans(*)")
      .single();

    if (error) throw error;
    return data;
  }

  return {
    listPlans,
    findPlanById,
    findUserSubscription,
    upsertSubscription,
  };
}

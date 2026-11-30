const DEFAULT_PLAN = Object.freeze({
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

const state = {
  ready: false,
  session: null,
  user: null,
  plan: DEFAULT_PLAN,
};

const subscribers = new Set();

export const store = {
  getState() {
    return state;
  },

  setState(patch) {
    Object.assign(state, patch);
    if (!state.plan) state.plan = DEFAULT_PLAN;
    for (const fn of subscribers) {
      try {
        fn(state);
      } catch (err) {
        console.error("[Store] Subscriber error:", err);
      }
    }
  },

  resetAuth() {
    this.setState({
      session: null,
      user: null,
      plan: DEFAULT_PLAN,
    });
  },

  subscribe(fn) {
    subscribers.add(fn);
    return () => subscribers.delete(fn);
  },

  isAuthenticated() {
    return Boolean(state.session?.access_token && state.user?.id);
  },

  isPremium() {
    return Boolean(state.plan?.isPremium);
  },

  hasFeature(featureKey) {
    return Boolean(state.plan?.features?.[featureKey]);
  },

  hasRole(roles = ["admin", "moderator"]) {
    return Boolean(state.user?.user_level && roles.includes(state.user.user_level));
  },
};

export { DEFAULT_PLAN };

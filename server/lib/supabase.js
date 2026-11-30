import { createClient } from "@supabase/supabase-js";

export function createSupabaseFactory(env) {
  const adminClient = createClient(env.supabaseUrl, env.supabaseServiceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const publicClient = createClient(env.supabaseUrl, env.supabasePublicKey || env.supabaseServiceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  function forUser(accessToken) {
    if (!accessToken) return publicClient;
    return createClient(env.supabaseUrl, env.supabasePublicKey || env.supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
    });
  }

  return {
    admin: adminClient,
    public: publicClient,
    forUser,
  };
}

import webpush from "web-push";

export function createPushDispatcher(env, supabaseAdmin) {
  let configured = false;

  if (env.hasVapid) {
    try {
      webpush.setVapidDetails(env.vapidSubject, env.vapidPublicKey, env.vapidPrivateKey);
      configured = true;
    } catch (err) {
      console.error("[WebPush] Failed to configure VAPID details:", err.message);
    }
  }

  async function broadcastSighting({ sightingId, birdName, location, clientRequestId }) {
    const stats = {
      pushDispatched: false,
      recipientsCount: 0,
      pushDelivered: 0,
      deadSubscriptionsCleaned: 0,
    };

    if (!configured || !supabaseAdmin) return stats;

    try {
      const { data: subscriptions, error } = await supabaseAdmin
        .from("push_subscriptions")
        .select("endpoint, p256dh, auth");

      if (error || !subscriptions || subscriptions.length === 0) {
        return stats;
      }

      stats.recipientsCount = subscriptions.length;
      stats.pushDispatched = true;

      const locationText = location ? ` en ${location}` : "";
      const payload = JSON.stringify({
        title: "¡Nuevo avistamiento en Birdify!",
        body: `Se ha registrado un avistamiento de «${birdName}»${locationText}.`,
        icon: "/icons/icon-192.png",
        badge: "/icons/favicon-32.png",
        data: {
          url: "/avistamientos",
          sightingId,
          clientRequestId,
          timestamp: new Date().toISOString(),
        },
      });

      const tasks = subscriptions.map(async (sub) => {
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            payload,
            { TTL: 3600 }
          );
          stats.pushDelivered++;
        } catch (err) {
          const code = err.statusCode || err.status;
          if (code === 404 || code === 410) {
            await supabaseAdmin.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
            stats.deadSubscriptionsCleaned++;
          }
        }
      });

      await Promise.allSettled(tasks);
    } catch (err) {
      console.error("[WebPush] Non-blocking broadcast error:", err.message);
    }

    return stats;
  }

  return {
    isConfigured: () => configured,
    publicKey: env.vapidPublicKey || null,
    broadcastSighting,
  };
}

import { Router } from "express";
import { asyncHandler } from "../../lib/asyncHandler.js";
import { badRequest, internalError } from "../../lib/httpError.js";

export function createPushRouter({ createUserClient, pushDispatcher, requireAuth }) {
  const router = Router();

  router.get("/vapid-public-key", (_req, res) => {
    if (!pushDispatcher?.publicKey) {
      throw internalError("La clave pública VAPID no está configurada en el servidor.");
    }
    res.status(200).json({ ok: true, publicKey: pushDispatcher.publicKey });
  });

  const handleSubscribe = asyncHandler(async (req, res) => {
    const body = req.body || {};
    const endpoint = body.endpoint || body.subscription?.endpoint;
    const p256dh = body.keys?.p256dh || body.subscription?.keys?.p256dh || body.p256dh;
    const auth = body.keys?.auth || body.subscription?.keys?.auth || body.auth;

    if (!endpoint || !p256dh || !auth) {
      throw badRequest(
        "INVALID_PUSH_SUBSCRIPTION",
        "Suscripción incompleta: se requieren endpoint, keys.p256dh y keys.auth."
      );
    }

    const userClient = createUserClient(req.accessToken);
    const { data, error } = await userClient
      .from("push_subscriptions")
      .upsert(
        {
          user_id: req.user.id,
          endpoint,
          p256dh,
          auth,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "endpoint" }
      )
      .select()
      .single();

    if (error) throw error;

    res.status(200).json({
      ok: true,
      status: "subscribed",
      subscription: data,
      message: "Suscripción Web Push vinculada a tu cuenta.",
    });
  });

  const handleUnsubscribe = asyncHandler(async (req, res) => {
    const endpoint = req.body?.endpoint || req.query?.endpoint;
    if (!endpoint) {
      throw badRequest("ENDPOINT_REQUIRED", "El campo endpoint es obligatorio para desuscribirse.");
    }

    const userClient = createUserClient(req.accessToken);
    const { data, error } = await userClient
      .from("push_subscriptions")
      .delete()
      .eq("endpoint", endpoint)
      .eq("user_id", req.user.id)
      .select("id");

    if (error) throw error;

    res.status(200).json({
      ok: true,
      status: "unsubscribed",
      deletedCount: data?.length || 0,
      message: "Suscripción eliminada.",
    });
  });

  router.post("/push/subscribe", requireAuth, handleSubscribe);
  router.post("/push/unsubscribe", requireAuth, handleUnsubscribe);
  router.delete("/push/subscribe", requireAuth, handleUnsubscribe);

  // Alias de transición para clientes con SW anterior
  router.post("/subscribe", requireAuth, handleSubscribe);
  router.post("/unsubscribe", requireAuth, handleUnsubscribe);
  router.delete("/subscribe", requireAuth, handleUnsubscribe);

  return router;
}

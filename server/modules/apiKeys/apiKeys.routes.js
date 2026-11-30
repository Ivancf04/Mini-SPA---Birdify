import crypto from "node:crypto";
import { z } from "zod";
import { Router } from "express";
import { asyncHandler } from "../../lib/asyncHandler.js";
import { badRequest, notFound } from "../../lib/httpError.js";
import { hashApiKey } from "../../middleware/apiKey.js";
import { validate } from "../../middleware/validate.js";

const createKeyBodySchema = z.object({
  name: z.string().trim().min(2, "Asigna un nombre descriptivo a tu API key.").max(80),
});

const keyIdParamSchema = z.object({
  id: z.string().uuid(),
});

export function createApiKeysRepository(adminClient) {
  async function listByUser(userId) {
    const today = new Date().toISOString().slice(0, 10);
    const { data: keys, error } = await adminClient
      .from("api_keys")
      .select("id, name, key_prefix, last_used_at, revoked_at, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    if (error) throw error;
    if (!keys || keys.length === 0) return [];

    const ids = keys.map((k) => k.id);
    const { data: usage } = await adminClient
      .from("api_usage")
      .select("api_key_id, request_count")
      .in("api_key_id", ids)
      .eq("day", today);

    const usageMap = new Map((usage || []).map((u) => [u.api_key_id, u.request_count]));
    return keys.map((k) => ({
      ...k,
      requestsToday: usageMap.get(k.id) || 0,
    }));
  }

  async function countActiveByUser(userId) {
    const { count, error } = await adminClient
      .from("api_keys")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .is("revoked_at", null);

    if (error) throw error;
    return count ?? 0;
  }

  async function insert(row) {
    const { data, error } = await adminClient
      .from("api_keys")
      .insert(row)
      .select("id, name, key_prefix, last_used_at, revoked_at, created_at")
      .single();

    if (error) throw error;
    return data;
  }

  async function revokeOwned(id, userId) {
    const { data, error } = await adminClient
      .from("api_keys")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", id)
      .eq("user_id", userId)
      .is("revoked_at", null)
      .select("id, revoked_at")
      .maybeSingle();

    if (error) throw error;
    return data;
  }

  async function consumeByHash(keyHash) {
    const { data, error } = await adminClient.rpc("consume_api_key", { p_key_hash: keyHash });
    if (error) throw error;
    return data;
  }

  return { listByUser, countActiveByUser, insert, revokeOwned, consumeByHash };
}

export function createApiKeysService({ apiKeysRepo }) {
  async function listKeys(userId) {
    return apiKeysRepo.listByUser(userId);
  }

  async function generateKey(userId, { name }) {
    const activeCount = await apiKeysRepo.countActiveByUser(userId);
    if (activeCount >= 5) {
      throw badRequest(
        "MAX_API_KEYS_REACHED",
        "Puedes mantener hasta 5 API keys activas simultáneamente. Revoca alguna antes de crear otra."
      );
    }

    const randomHex = crypto.randomBytes(20).toString("hex");
    const rawKey = `bfy_live_${randomHex}`;
    const keyPrefix = rawKey.slice(0, 15);
    const keyHash = hashApiKey(rawKey);

    const record = await apiKeysRepo.insert({
      user_id: userId,
      name,
      key_prefix: keyPrefix,
      key_hash: keyHash,
    });

    return {
      apiKey: { ...record, requestsToday: 0 },
      rawKey,
    };
  }

  async function revokeKey(userId, keyId) {
    const updated = await apiKeysRepo.revokeOwned(keyId, userId);
    if (!updated) {
      throw notFound("API_KEY_NOT_FOUND", "La API key no existe o ya había sido revocada.");
    }
    return updated;
  }

  async function consumeKey(rawKey) {
    const keyHash = hashApiKey(rawKey);
    return apiKeysRepo.consumeByHash(keyHash);
  }

  return { listKeys, generateKey, revokeKey, consumeKey };
}

export function createApiKeysRouter({ apiKeysService, requireAuth, loadPlan, requireFeature }) {
  const router = Router();

  router.get(
    "/api-keys",
    requireAuth,
    loadPlan,
    requireFeature("api_access"),
    asyncHandler(async (req, res) => {
      const keys = await apiKeysService.listKeys(req.user.id);
      res.status(200).json({
        ok: true,
        dailyQuota: req.plan.apiDailyQuota,
        keys,
      });
    })
  );

  router.post(
    "/api-keys",
    requireAuth,
    loadPlan,
    requireFeature("api_access"),
    validate({ body: createKeyBodySchema }),
    asyncHandler(async (req, res) => {
      const created = await apiKeysService.generateKey(req.user.id, req.body);
      res.status(201).json({
        ok: true,
        message: "API key generada. Guárdala ahora: por seguridad no volverá a mostrarse completa.",
        ...created,
      });
    })
  );

  router.delete(
    "/api-keys/:id",
    requireAuth,
    loadPlan,
    requireFeature("api_access"),
    validate({ params: keyIdParamSchema }),
    asyncHandler(async (req, res) => {
      const revoked = await apiKeysService.revokeKey(req.user.id, req.params.id);
      res.status(200).json({ ok: true, message: "API key revocada.", revoked });
    })
  );

  return router;
}

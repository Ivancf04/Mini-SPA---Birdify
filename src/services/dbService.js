import { openDB } from "https://cdn.jsdelivr.net/npm/idb@8.0.4/+esm";

export const DB_NAME = "BirdifyDB";
export const DB_VERSION = 3;
export const STORE_NAME = "sightings";
export const OUTBOX_STORE_NAME = "outbox";
export const AUTH_KV_STORE = "auth_kv";
export const USER_CACHE_STORE = "user_cache";

let dbInstance = null;

export async function getDB() {
  if (dbInstance) return dbInstance;

  dbInstance = await openDB(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, {
          keyPath: "id",
          autoIncrement: true,
        });
        store.createIndex("by_category", "category", { unique: false });
      }

      if (!db.objectStoreNames.contains(OUTBOX_STORE_NAME)) {
        const outbox = db.createObjectStore(OUTBOX_STORE_NAME, {
          keyPath: "clientRequestId",
        });
        outbox.createIndex("by_status", "status", { unique: false });
        outbox.createIndex("by_createdAt", "createdAt", { unique: false });
      }

      if (!db.objectStoreNames.contains(AUTH_KV_STORE)) {
        db.createObjectStore(AUTH_KV_STORE);
      }

      if (!db.objectStoreNames.contains(USER_CACHE_STORE)) {
        const cacheStore = db.createObjectStore(USER_CACHE_STORE, {
          keyPath: "cacheKey",
        });
        cacheStore.createIndex("by_userScope", "userScope", { unique: false });
      }
    },
    blocked(currentVersion, blockedVersion) {
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("birdify-db-blocked", { detail: { currentVersion, blockedVersion } })
        );
      }
    },
    blocking(currentVersion, blockedVersion) {
      if (dbInstance) {
        dbInstance.close();
        dbInstance = null;
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("birdify-db-blocking", { detail: { currentVersion, blockedVersion } })
        );
      }
    },
    terminated() {
      dbInstance = null;
    },
  });

  return dbInstance;
}

export function generateClientRequestId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `req_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

// Shared Auth Key-Value helpers (readable by Service Worker Background Sync)
export async function setAuthKv(key, value) {
  const db = await getDB();
  await db.put(AUTH_KV_STORE, value, key);
}

export async function getAuthKv(key) {
  const db = await getDB();
  return db.get(AUTH_KV_STORE, key);
}

export async function removeAuthKv(key) {
  const db = await getDB();
  await db.delete(AUTH_KV_STORE, key);
}

// Scoped IndexedDB Data Cache (purged on signOut for non-public scopes)
export async function getScopedCache(userScope, key) {
  const db = await getDB();
  return db.get(USER_CACHE_STORE, `${userScope || "anon"}::${key}`);
}

export async function setScopedCache(userScope, key, data) {
  const db = await getDB();
  await db.put(USER_CACHE_STORE, {
    cacheKey: `${userScope || "anon"}::${key}`,
    userScope: userScope || "anon",
    key,
    data,
    updatedAt: Date.now(),
  });
}

export async function clearPrivateUserCaches() {
  const db = await getDB();
  const tx = db.transaction(USER_CACHE_STORE, "readwrite");
  const all = await tx.store.getAll();
  for (const entry of all) {
    if (entry.userScope !== "public") {
      await tx.store.delete(entry.cacheKey);
    }
  }
  await tx.done;
}

export async function saveSightingWithOutbox(sightingData) {
  const db = await getDB();
  const tx = db.transaction([STORE_NAME, OUTBOX_STORE_NAME], "readwrite");
  const sightingsStore = tx.objectStore(STORE_NAME);
  const outboxStore = tx.objectStore(OUTBOX_STORE_NAME);

  const clientRequestId = sightingData.clientRequestId || generateClientRequestId();
  const createdAt = sightingData.createdAt || new Date().toISOString();

  const localRecord = {
    ...sightingData,
    clientRequestId,
    createdAt,
    syncStatus: "pending",
    serverConfirmed: false,
    syncError: null,
  };

  const sightingId = await sightingsStore.put(localRecord);
  localRecord.id = sightingId;

  const outboxEntry = {
    clientRequestId,
    sightingId,
    payload: {
      clientRequestId,
      bird_id: localRecord.bird_id || undefined,
      birdName: localRecord.birdName,
      location: localRecord.location,
      category: localRecord.category,
      date: localRecord.date,
      notes: localRecord.notes || "",
      latitude: typeof localRecord.latitude === "number" ? localRecord.latitude : null,
      longitude: typeof localRecord.longitude === "number" ? localRecord.longitude : null,
      is_location_private: Boolean(localRecord.is_location_private),
      createdAt,
    },
    createdAt,
    attempts: 0,
    lastError: null,
    status: "pending",
  };

  await outboxStore.put(outboxEntry);
  await tx.done;

  return { sightingId, clientRequestId, sighting: localRecord };
}

export async function getAllOutbox() {
  const db = await getDB();
  return db.getAll(OUTBOX_STORE_NAME);
}

export async function getOutboxCount() {
  const db = await getDB();
  return db.count(OUTBOX_STORE_NAME);
}

export async function markSightingAsSynced(clientRequestId, serverResponse = {}) {
  const db = await getDB();
  const tx = db.transaction([STORE_NAME, OUTBOX_STORE_NAME], "readwrite");
  const sightingsStore = tx.objectStore(STORE_NAME);
  const outboxStore = tx.objectStore(OUTBOX_STORE_NAME);

  await outboxStore.delete(clientRequestId);

  const allSightings = await sightingsStore.getAll();
  const target = allSightings.find((s) => s.clientRequestId === clientRequestId);

  if (target) {
    target.syncStatus = "synced";
    target.serverConfirmed = true;
    target.syncError = null;
    target.syncedAt = new Date().toISOString();
    if (serverResponse?.sighting?.serverId) {
      target.serverId = serverResponse.sighting.serverId;
      target.validation_status = serverResponse.sighting.validation_status || "pending";
    }
    await sightingsStore.put(target);
  }

  await tx.done;
  return target;
}

export async function updateOutboxAttempt(clientRequestId, errorMessage) {
  const db = await getDB();
  const tx = db.transaction([STORE_NAME, OUTBOX_STORE_NAME], "readwrite");
  const sightingsStore = tx.objectStore(STORE_NAME);
  const outboxStore = tx.objectStore(OUTBOX_STORE_NAME);

  const outboxItem = await outboxStore.get(clientRequestId);
  if (outboxItem) {
    outboxItem.attempts = (outboxItem.attempts || 0) + 1;
    outboxItem.lastError = errorMessage;
    outboxItem.status = "failed";
    outboxItem.lastAttemptAt = new Date().toISOString();
    await outboxStore.put(outboxItem);
  }

  const allSightings = await sightingsStore.getAll();
  const target = allSightings.find((s) => s.clientRequestId === clientRequestId);
  if (target) {
    target.syncStatus = "failed";
    target.syncError = errorMessage;
    await sightingsStore.put(target);
  }

  await tx.done;
}

export async function markSightingAsSyncing(clientRequestId) {
  const db = await getDB();
  const tx = db.transaction([STORE_NAME, OUTBOX_STORE_NAME], "readwrite");
  const sightingsStore = tx.objectStore(STORE_NAME);
  const outboxStore = tx.objectStore(OUTBOX_STORE_NAME);

  const outboxItem = await outboxStore.get(clientRequestId);
  if (outboxItem) {
    outboxItem.status = "syncing";
    await outboxStore.put(outboxItem);
  }

  const allSightings = await sightingsStore.getAll();
  const target = allSightings.find((s) => s.clientRequestId === clientRequestId);
  if (target) {
    target.syncStatus = "syncing";
    await sightingsStore.put(target);
  }

  await tx.done;
}

export async function saveSighting(sighting) {
  const db = await getDB();
  return db.put(STORE_NAME, sighting);
}

export async function getAllSightings() {
  const db = await getDB();
  return db.getAll(STORE_NAME);
}

export async function getSightingsByCategory(category) {
  const db = await getDB();
  return db.getAllFromIndex(STORE_NAME, "by_category", category);
}

export async function deleteSighting(id) {
  const db = await getDB();
  const tx = db.transaction([STORE_NAME, OUTBOX_STORE_NAME], "readwrite");
  const sightingsStore = tx.objectStore(STORE_NAME);
  const outboxStore = tx.objectStore(OUTBOX_STORE_NAME);

  const sighting = await sightingsStore.get(id);
  if (sighting?.clientRequestId) {
    await outboxStore.delete(sighting.clientRequestId);
  }
  await sightingsStore.delete(id);
  await tx.done;
  return true;
}

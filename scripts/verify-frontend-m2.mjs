import fs from "fs";
import { BASE_PATH, SW_PATH, SW_SCOPE, getApiBaseUrl, API_ENDPOINTS } from "../src/config.js";
import { urlBase64ToUint8Array } from "../src/pwa/pushNotifications.js";
import { BASE_PATH as REG_BASE, SW_PATH as REG_SW, SW_SCOPE as REG_SCOPE } from "../src/pwa/registerSW.js";

console.log("=== VERIFYING FRONTEND CONFIG, SW v14 & MODULAR ARCHITECTURE ===");

console.log("[1/4] Centralized Config verification:");
if (API_ENDPOINTS.vapidPublicKey() !== `${getApiBaseUrl()}/api/v1/vapid-public-key`) {
  throw new Error("API_ENDPOINTS.vapidPublicKey() mismatch!");
}
if (API_ENDPOINTS.sightings() !== `${getApiBaseUrl()}/api/v1/sightings`) {
  throw new Error("API_ENDPOINTS.sightings() mismatch!");
}
console.log(" -> Config assertions PASSED");

console.log("[2/4] registerSW.js re-exports verification:");
if (REG_BASE !== BASE_PATH || REG_SW !== SW_PATH || REG_SCOPE !== SW_SCOPE) {
  throw new Error("registerSW.js re-exports do not match src/config.js!");
}
console.log(" -> registerSW re-exports PASSED");

console.log("[3/4] PushManager VAPID conversion:");
global.window = {
  atob: (str) => Buffer.from(str, "base64").toString("binary"),
};
const sampleVapidKey =
  "BExamplePublicKey0000000000000000000000000000000000000000000000000000000000000000000000";
const convertedKey = urlBase64ToUint8Array(sampleVapidKey);
if (convertedKey.length !== 65) {
  throw new Error(`Expected 65 bytes for NIST P-256 public key, got ${convertedKey.length}`);
}
console.log(" -> VAPID key conversion PASSED");

console.log("[4/4] sw.js security & modular SightingsFeature inspection:");
const swCode = fs.readFileSync("./sw.js", "utf8");
if (!swCode.includes('request.headers.has("authorization")')) {
  throw new Error("sw.js must bypass Cache Storage for authenticated requests!");
}
const sightingsCode = fs.readFileSync("./src/features/sightings/SightingsFeature.js", "utf8");
if (!sightingsCode.includes("btn-toggle-push")) {
  throw new Error("SightingsFeature.js missing push toggle!");
}

console.log("\nALL FRONTEND ARCHITECTURE CHECKS PASSED!");

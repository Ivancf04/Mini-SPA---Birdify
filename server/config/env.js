import dotenv from "dotenv";
import { z } from "zod";

dotenv.config({ quiet: true });

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  ALLOWED_ORIGIN: z
    .string()
    .default(
      "http://localhost:3000,http://127.0.0.1:5500,https://ivancf04.github.io,https://ivanroko109.github.io"
    ),
  SUPABASE_URL: z.string().url(),
  SUPABASE_PUBLISHABLE_KEY: z.string().optional().default(""),
  SUPABASE_ANON_KEY: z.string().optional().default(""),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional().default(""),
  VAPID_PUBLIC_KEY: z.string().optional().default(""),
  VAPID_PRIVATE_KEY: z.string().optional().default(""),
  VAPID_SUBJECT: z.string().default("mailto:soporte@birdify.app"),
  GOOGLE_MAPS_API_KEY: z.string().optional().default(""),
  GOOGLE_MAPS_MAP_ID: z.string().optional().default(""),
});

export function loadEnv(raw = process.env) {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`[Config Error] Invalid environment configuration: ${formatted}`);
  }

  const data = parsed.data;
  const publicKey = data.SUPABASE_PUBLISHABLE_KEY || data.SUPABASE_ANON_KEY;
  if (!publicKey && data.NODE_ENV !== "test") {
    throw new Error(
      "[Config Error] Either SUPABASE_PUBLISHABLE_KEY or SUPABASE_ANON_KEY must be configured."
    );
  }

  return {
    nodeEnv: data.NODE_ENV,
    port: data.PORT,
    allowedOrigins: data.ALLOWED_ORIGIN.split(",")
      .map((o) => o.trim().replace(/\/+$/, ""))
      .filter(Boolean),
    supabaseUrl: data.SUPABASE_URL,
    supabasePublicKey: publicKey,
    supabaseServiceKey: data.SUPABASE_SERVICE_ROLE_KEY || publicKey,
    hasServiceRoleKey: Boolean(data.SUPABASE_SERVICE_ROLE_KEY),
    vapidPublicKey: data.VAPID_PUBLIC_KEY,
    vapidPrivateKey: data.VAPID_PRIVATE_KEY,
    vapidSubject: data.VAPID_SUBJECT,
    hasVapid: Boolean(data.VAPID_PUBLIC_KEY && data.VAPID_PRIVATE_KEY),
    googleMapsApiKey: data.GOOGLE_MAPS_API_KEY,
    googleMapsMapId: data.GOOGLE_MAPS_MAP_ID,
    hasGoogleMaps: Boolean(data.GOOGLE_MAPS_API_KEY),
  };
}

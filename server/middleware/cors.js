import cors from "cors";

export function buildCorsMiddleware(env) {
  const options = {
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);

      const normalized = origin.replace(/\/+$/, "");
      if (env.allowedOrigins.includes(normalized)) {
        return callback(null, true);
      }

      try {
        const parsed = new URL(origin);
        if (parsed.hostname.endsWith("github.io") || parsed.hostname.endsWith("vercel.app")) {
          return callback(null, true);
        }
        if (
          env.nodeEnv !== "production" &&
          (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
        ) {
          return callback(null, true);
        }
      } catch {
        // Invalid origin URL
      }

      return callback(new Error(`Origin ${origin} not permitted by CORS policy`));
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-Api-Key",
      "X-Client-Request-Id",
      "X-Simulate-Error",
    ],
    exposedHeaders: ["X-RateLimit-Limit", "X-RateLimit-Remaining"],
    credentials: true,
    maxAge: 86400,
  };

  return cors(options);
}

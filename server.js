import { createApp } from "./server/app.js";
import { loadEnv } from "./server/config/env.js";

const env = loadEnv();
const app = createApp({ env });

app.listen(env.port, () => {
  console.log(`\n======================================================`);
  console.log(` Birdify PWA & API Gateway activo en: http://localhost:${env.port}`);
  console.log(`   - PWA Web App:     http://localhost:${env.port}/`);
  console.log(`   - Health check:    http://localhost:${env.port}/api/v1/health`);
  console.log(`   - Catálogo Aves:   http://localhost:${env.port}/api/v1/birds`);
  console.log(`   - Estadísticas:    http://localhost:${env.port}/api/v1/stats/basic`);
  console.log(`   - API Comercial:   http://localhost:${env.port}/api/v1/data/sightings`);
  console.log(`======================================================\n`);
});

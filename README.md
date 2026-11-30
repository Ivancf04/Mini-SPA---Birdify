# Birdify — Repositorio Ornitológico PWA & Pipeline Automatizado IA

Plataforma web progresiva (**Offline-First PWA**) integrada con la red social móvil **Birdify** sobre **Supabase**, diseñada como un pipeline automatizado de validación científica de avistamientos mediante Inteligencia Artificial, consulta analítica segmentada en planes **Freemium / Premium** y comercialización académica/empresarial vía **API RESTful**.

## Características Principales

- **Usuarios unificados con la App Móvil:** inicio de sesión con correo electrónico o `username` contra el mismo proyecto Supabase Auth (sin duplicar cuentas).
- **Pipeline de Limpieza con IA (`ai-service/`):** microservicio en Python + TensorFlow Hub (*AIY Birds V1 MobileNetV2*) + `IsolationForest` + clasificador local `TF-IDF + LogisticRegression`.
- **Modelo de Negocio Freemium / Premium (Pago Simulado):**
  - **Plan Gratuito (\$0 MXN):** catálogo general, estadísticas básicas, mapa aproximado (~1 km) y bitácora personal Offline-First.
  - **Premium Mensual (\$99 MXN) / Premium Anual (\$800 MXN):** fichas ornitológicas completas, índices de Shannon-Wiener y Simpson, estacionalidad anual, patrón horario, exportación CSV y **API de datos** (10,000 req/día).
- **Diseño Birdify:** sistema de tokens unificado (`styles/tokens.css`, modo claro/oscuro AA) con fuentes locales *Plus Jakarta Sans* y *Be Vietnam Pro*.

## Requisitos y Ejecución Rápida

1. Configurar variables de entorno copiando `.env.example` a `.env`.
2. Instalar dependencias y levantar el servidor local (API Gateway + PWA en `http://localhost:3000`):
   ```bash
   npm install
   npm run dev
   ```
3. Levantar el microservicio de validación IA con Docker (o entorno virtual Python):
   ```bash
   npm run dev:ai
   ```

## Tarjetas de Prueba (Checkout Simulado)

| Tarjeta | Resultado |
|---|---|
| `4242 4242 4242 4242` (CVC `123`, fecha futura) | **Aprobada** — activa Plan Premium inmediatamente |
| `4000 0000 0000 0002` | **Rechazada** (`HTTP 402 PAYMENT_DECLINED`) |

## Scripts Útiles

- `npm test` — Ejecuta pruebas automatizadas del API Gateway (`node:test` + `supertest`).
- `npm run lint` — Ejecuta ESLint sobre `server/`, `api/`, `src/`, `scripts/` y `tests/`.
- `npm run enrich:birds` — Enriquece `public.birds` con fotos e IDs taxonómicos desde iNaturalist API v1.
- `npm run seed:demo -- --allow-prod` / `npm run seed:clean` — Genera o limpia ~500 avistamientos sintéticos (`source = 'seed'`).

## Documentación Técnica

- [Módulo de IA: Modelos, Entrenamiento, Costos, Riesgos y Métricas](docs/ai-module.md)
- [Arquitectura Modular y Seguridad RLS](docs/architecture.md)
- [Especificación OpenAPI 3.1](docs/openapi.yaml)

## Equipo

1. Angel Alberto Castro Vital
2. Christian Fiol Higuera
3. Oscar Eduardo Salazar Salas
4. Jesus Ivan Cota Figueroa

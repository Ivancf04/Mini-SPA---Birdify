# Arquitectura del Sistema — Birdify PWA & Repositorio Ornitológico

## 1. Flujo General de Datos

```mermaid
flowchart LR
  M["App Móvil Birdify"] -->|"INSERT sightings (pending)"| DB[("Supabase Postgres 17")]
  P["PWA Birdify (Offline-First)"] -->|"REST /api/v1 + JWT"| GW["API Gateway Node/Express"]
  GW -->|"RLS User Client / Service Role"| DB
  AI["Microservicio IA Python/TensorFlow (Docker)"] -->|"Poll pending + Write verdict"| DB
  EXT["Clientes Académicos / Comerciales"] -->|"x-api-key (SHA-256 + Cuota)"| GW
  GW -->|"VAPID Web Push"| P
```

## 2. Separación Modular y Prácticas de Diseño

- **Backend (`server/`):** arquitectura por capas (`routes → service → repository`) agrupada por dominio (`birds`, `sightings`, `stats`, `subscriptions`, `apiKeys`, `push`, `moderation`, `publicApi`).
  - **Adaptador aislado de pagos (`paymentSimulator.js`):** simula aprobación (`4242…`) y rechazo (`4000…0002`) sin acoplar el servicio de suscripciones a una pasarela específica.
  - **Mínimo privilegio:** escrituras de usuario usan un cliente Supabase instanciado con el JWT del usuario (respetando RLS); `service_role` se reserva estrictamente para RPCs analíticas, facturación simulada y medición de cuota de API keys.
- **Base de Datos (`supabase/migrations/`):**
  - Esquemas no expuestos `private` (triggers de seguridad) y `analytics` (`analytics.clean_sightings` como única fuente DRY de todos los análisis sobre `public.sightings`).
  - Políticas RLS con `(SELECT auth.uid())` e índices compuestos sobre claves foráneas y coordenadas públicas aprobadas.
- **Frontend PWA (`src/`):**
  - Bootstrap de 58 líneas (`src/main.js`), estado reactivo central (`src/core/store.js`), escape HTML automático contra XSS (`src/core/dom.js`) y un único cliente HTTP con timeout y reintentos (`src/services/apiClient.js`).
  - Tokens visuales compartidos con la app móvil en `styles/tokens.css` y tipografías `.woff2` locales para operación 100 % offline.
- **Microservicio IA (`ai-service/`):**
  - Patrón *Strategy* (`SightingValidator` Protocol) donde cada validador es independiente y testeable sin red ni GPU.

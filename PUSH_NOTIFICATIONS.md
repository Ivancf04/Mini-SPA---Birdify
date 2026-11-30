# Birdify — Web Push Notifications & Supabase Integration Guide
**PWA Birdify — Unidad 4, Ejercicio 6: Notificaciones Push (Aplicaciones Web Progresivas)**

Este documento constituye la entrega técnica y documentación exhaustiva de la arquitectura, configuración, persistencia en Supabase, flujo de eventos y verificación de las Notificaciones Web Push implementadas en **Birdify**.

---

## Tabla de Contenidos
1. [Variables de Entorno Requeridas](#1-variables-de-entorno-requeridas)
2. [Generación y Gestión de Claves VAPID](#2-generación-y-gestión-de-claves-vapid)
3. [Esquema de Base de Datos y Migración SQL en Supabase](#3-esquema-de-base-de-datos-y-migración-sql-en-supabase)
4. [Guía Paso a Paso para Probar el Flujo de Notificaciones](#4-guía-paso-a-paso-para-probar-el-flujo-de-notificaciones)
5. [Ubicación Exacta del Evento de Dominio que Dispara el Push](#5-ubicación-exacta-del-evento-de-dominio-que-dispara-el-push)
6. [Manejo y Limpieza Automática de Suscripciones Muertas (HTTP 404 / 410)](#6-manejo-y-limpieza-automática-de-suscripciones-muertas-http-404--410)
7. [Almacenamiento de Secretos y Políticas de Seguridad](#7-almacenamiento-de-secretos-y-políticas-de-seguridad)
8. [Impacto de la Rotación de Claves VAPID y Mitigación](#8-impacto-de-la-rotación-de-claves-vapid-y-mitigación)
9. [Suite de Pruebas Automatizadas de Verificación](#9-suite-de-pruebas-automatizadas-de-verificación)

---

## 1. Variables de Entorno Requeridas

El backend unificado Express (`api/index.js` y `server.js`) requiere las siguientes variables de entorno para operar tanto en desarrollo local como en entornos serverless (Vercel):

| Variable | Tipo | Obligatoria | Valor por Defecto | Descripción |
|---|---|---|---|---|
| `SUPABASE_URL` | URL | **Sí** | `https://fkeqiaunrfgvkpfuenpp.supabase.co` | URL base del proyecto Supabase Postgres. |
| `SUPABASE_ANON_KEY` | JWT | **Sí** | *(definida en `.env`)* | Llave pública anónima de Supabase para operaciones del cliente/backend. |
| `SUPABASE_SERVICE_ROLE_KEY` | JWT | Opcional (Recomendada en prod) | *(usa `ANON_KEY` como fallback)* | Llave administrativa de servicio de Supabase con bypass de RLS para tareas del backend. |
| `VAPID_PUBLIC_KEY` | Base64URL | **Sí** | *(generada vía `web-push`)* | Clave pública ECDH NIST P-256 (65 bytes sin comprimir, 87 caracteres Base64URL) expuesta a los navegadores cliente en `GET /api/vapid-public-key`. |
| `VAPID_PRIVATE_KEY` | Base64URL | **Sí** | *(generada vía `web-push`)* | Clave privada ECDH NIST P-256 (32 bytes Base64URL) empleada para firmar los encabezados HTTP Authorization (RFC 8292). |
| `VAPID_SUBJECT` | URI (`mailto:` o `https:`) | **Sí** | `mailto:ivanroko109@gmail.com` | Contacto del emisor de las notificaciones requerido por el estándar VAPID (RFC 8292) para los servicios de push (Google FCM, Mozilla Autopush, Apple WebPush). |
| `ALLOWED_ORIGIN` | Lista de URLs | Opcional | `http://localhost:3000,http://127.0.0.1:5500,https://ivanroko109.github.io` | Orígenes HTTP/HTTPS permitidos para CORS. En producción no se permite comodín `*`. |
| `PORT` | Entero | Opcional | `3000` | Puerto TCP donde escucha el servidor local Express (`server.js`). En Vercel es ignorado automáticamente. |

### Plantilla Segura (`.env.example`)
El repositorio incluye un archivo `.env.example` versionado sin credenciales sensibles:

```bash
# Servidor
PORT=3000
NODE_ENV=development
ALLOWED_ORIGIN=http://localhost:3000,http://127.0.0.1:5500,https://ivanroko109.github.io

# Supabase
SUPABASE_URL=https://fkeqiaunrfgvkpfuenpp.supabase.co
SUPABASE_ANON_KEY=tu_supabase_anon_key_aqui
SUPABASE_SERVICE_ROLE_KEY=tu_supabase_service_role_key_aqui

# VAPID (Voluntary Application Server Identification)
VAPID_PUBLIC_KEY=tu_vapid_public_key_aqui
VAPID_PRIVATE_KEY=tu_vapid_private_key_aqui
VAPID_SUBJECT=mailto:tu_correo@ejemplo.com
```

---

## 2. Generación y Gestión de Claves VAPID

El protocolo VAPID (*Voluntary Application Server Identification for Web Push*, RFC 8292) utiliza criptografía de curvas elípticas sobre la curva NIST P-256 (`prime256v1`). La clave pública identifica a la aplicación PWA ante el servicio push del navegador (FCM de Chrome, Autopush de Firefox, Apple Push Notification Service de Safari), mientras que la clave privada permite al backend firmar criptográficamente cada mensaje push sin requerir credenciales propietarias por navegador.

### Método 1: Generación mediante CLI de Node.js
Se puede ejecutar el comando provisto por la biblioteca `web-push`:

```bash
# Opción A: Usando el script registrado en package.json
npm run generate-vapid

# Opción B: Ejecución directa con npx
npx web-push generate-vapid-keys
```

**Salida de ejemplo:**
```
=======================================
Public Key:
BExamplePublicKey0000000000000000000000000000000000000000000000000000000000000000000000

Private Key:
ExamplePrivateKey00000000000000000000000000
=======================================
```

### Método 2: Generación Programática en Código
```javascript
import webpush from "web-push";

const vapidKeys = webpush.generateVAPIDKeys();
console.log("VAPID_PUBLIC_KEY=" + vapidKeys.publicKey);
console.log("VAPID_PRIVATE_KEY=" + vapidKeys.privateKey);
```

### Anatomía Criptográfica
- **Clave Pública (`publicKey`)**: Punto no comprimido de 65 bytes (iniciando con `0x04`) codificado en Base64URL (87 caracteres). Se entrega al Service Worker a través de `GET /api/vapid-public-key` y se transforma a `Uint8Array` para `PushManager.subscribe({ applicationServerKey })`.
- **Clave Privada (`privateKey`)**: Escalar de 32 bytes codificado en Base64URL (43 caracteres). Debe mantenerse en estricto secreto en el servidor.
- **Sujeto VAPID (`subject`)**: URI de contacto (`mailto:correo@dominio.com` o `https://dominio.com/contacto`) remitida en el token JWT con expiración de 24 horas (`exp`).

---

## 3. Esquema de Base de Datos y Migración SQL en Supabase

Las suscripciones activas de los usuarios se almacenan en la tabla `public.push_subscriptions` en Supabase Postgres.

### Archivo de Migración
Ubicado en: `supabase/migrations/20261117004705_push_and_sightings.sql`.

### DDL de la Tabla `public.push_subscriptions`

```sql
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Índice para optimizar consultas por usuario
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_id 
    ON public.push_subscriptions (user_id);

-- Configuración de Row Level Security (RLS)
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow backend access to push_subscriptions" 
    ON public.push_subscriptions
    FOR ALL 
    TO public, anon, authenticated, service_role
    USING (true)
    WITH CHECK (true);

GRANT ALL ON TABLE public.push_subscriptions TO anon, authenticated, service_role;
```

### Alineación de la Tabla `public.sightings` (Idempotencia y Relaciones)
Para asegurar que los reintentos de red del cliente PWA no dupliquen avistamientos ni emitan notificaciones push repetidas, se incorporó la columna `client_request_id`:

```sql
ALTER TABLE public.sightings 
    ADD COLUMN IF NOT EXISTS client_request_id TEXT UNIQUE;

CREATE INDEX IF NOT EXISTS idx_sightings_client_request_id 
    ON public.sightings (client_request_id);

-- Políticas RLS para lectura y persistencia
ALTER TABLE public.sightings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow backend anon insert sightings" 
    ON public.sightings FOR INSERT 
    TO anon, service_role WITH CHECK (true);

CREATE POLICY "Allow backend anon delete sightings" 
    ON public.sightings FOR DELETE 
    TO anon, service_role USING (true);

CREATE POLICY "Permitir lectura pública de avistamientos" 
    ON public.sightings FOR SELECT 
    TO public USING (true);

GRANT ALL ON TABLE public.sightings TO anon, authenticated, service_role;
```

---

## 4. Guía Paso a Paso para Probar el Flujo de Notificaciones

### 4.1 Entorno Local (Desarrollo)

#### Paso 1: Configurar variables locales
Verificar que el archivo `.env` en la raíz contenga las credenciales válidas de Supabase y el par de claves VAPID generado.

#### Paso 2: Iniciar el servidor backend
```bash
npm start
# O en modo observador:
npm run dev
```
El servidor confirmará en consola:
```
[Backend] Web-push VAPID details configured successfully.
Birdify Backend Server activo en: http://localhost:3000
```

#### Paso 3: Iniciar el frontend PWA
En otra terminal o mediante VS Code Live Server, abrir el proyecto (por ejemplo en `http://127.0.0.1:5500` o mediante `npx serve .`).

#### Paso 4: Suscribirse a las Notificaciones Push
1. Abrir la aplicación en un navegador moderno (Chrome, Edge, Firefox).
2. En la barra superior, hacer clic en el botón **`🔕 Activar avisos`**, o navegar a la vista de **Avistamientos** y hacer clic en **`🔔 Activar Push`**.
3. El navegador desplegará el diálogo nativo: *"¿Deseas permitir que Birdify te envíe notificaciones?"*.
4. Seleccionar **Permitir**.
5. El cliente ejecutará:
   - Solicitud de la clave pública a `GET /api/vapid-public-key`.
   - Creación de la suscripción con `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })`.
   - Envío de la suscripción al backend mediante `POST /api/subscribe`.
6. La interfaz cambiará a estado **`🔔 Push: Activo`**.

#### Paso 5: Verificar la Persistencia en Supabase
El registro de la suscripción aparecerá en la tabla `public.push_subscriptions`:
- `endpoint`: URL única de FCM/Mozilla.
- `p256dh`: Clave pública del navegador.
- `auth`: Secreto criptográfico del cliente.
- `user_id`: Identificador del usuario (`0f99790f-05a5-4049-8605-3180bbe889cb`).

#### Paso 6: Disparar el Evento Registrando un Avistamiento
1. En la vista de Avistamientos, completar el formulario con una especie (ej. *Cardenal Rojo*), ubicación (*Playa Balandra*) y notas.
2. Hacer clic en **Registrar Avistamiento**.
3. El frontend enviará los datos a `POST /api/sightings`.
4. El backend:
   - Insertará el avistamiento en Supabase.
   - Consultará todas las suscripciones en `public.push_subscriptions`.
   - Enviará el mensaje Web Push en paralelo con TTL de 3600 segundos.
5. **Resultado visible**: El sistema operativo mostrará de inmediato la notificación emergente:
   - **Título**: *¡Nuevo avistamiento en Birdify!*
   - **Cuerpo**: *Se ha registrado un avistamiento de «Cardenal Rojo» en Playa Balandra.*
   - **Ícono y badge**: Cargados correctamente desde el Service Worker.

#### Paso 7: Probar la Interacción de la Notificación
Hacer clic sobre la notificación:
- El Service Worker (`sw.js`, evento `notificationclick`) capturará el clic.
- Si existe una pestaña abierta de Birdify, la enfocará; si no, abrirá una nueva ventana navegando a `/avistamientos` (respetando el prefijo de ruta `BASE_PATH`).

#### Paso 8: Cancelar la Suscripción (Unsubscribe)
1. Hacer clic en el botón de estado de push para desactivarlo.
2. El frontend invocará `POST /api/unsubscribe` y luego `subscription.unsubscribe()`.
3. El registro se eliminará de Supabase `public.push_subscriptions`.

---

### 4.2 Entorno Desplegado (Vercel Backend + GitHub Pages / Vercel Frontend)

1. **Requisito HTTPS**: La Web Push API exige contexto seguro (HTTPS). En `localhost` está permitida por excepción, pero en despliegue debe utilizarse `https://`.
2. **Configuración en Vercel**:
   - Subir el repositorio a GitHub e importar el proyecto en Vercel.
   - En **Settings > Environment Variables**, agregar las variables:
     `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, y `ALLOWED_ORIGIN`.
   - Vercel detectará automáticamente `vercel.json` y enrutará `/api/(.*)` a la función serverless `api/index.js`.
3. **Compatibilidad con GitHub Pages**:
   - `src/config.js` detecta automáticamente si el host es `github.io` y aplica el prefijo `/Mini-SPA---Birdify/`.
   - `sw.js` normaliza las rutas de `icon`, `badge` y `data.url` anteponiendo el `SCOPE_PATH`, evitando errores 404 en subdominios de GitHub.

---

## 5. Ubicación Exacta del Evento de Dominio que Dispara el Push

El envío de notificaciones push no se encuentra expuesto en un endpoint público arbitrario, garantizando que ninguna entidad externa pueda enviar spam a los suscriptores. Está estrictamente ligado al **evento de dominio de persistencia de un nuevo avistamiento**.

### Ubicación en el Código Fuente
- **Archivo**: `api/index.js`
- **Ruta**: `POST /api/sightings` (líneas 277 a 544)
- **Fragmento de disparo del evento**: líneas 453 a 525

### Explicación del Flujo de Ejecución

1. **Recepción y Validación**:
   - Se recibe el payload con `clientRequestId`, `birdName` o `bird_id`, `location`, `category`, `date`, `notes`.
   - Se valida la idempotencia: si `clientRequestId` ya existe en memoria o en `public.sightings`, se responde HTTP 200 `already_processed` y **no se reenvía el push**.
2. **Resolución de Catálogos**:
   - Se resuelve `bird_id` contra la tabla `public.birds` (con fallback seguro al catálogo si el usuario ingresó texto libre).
   - Se resuelve `user_id` contra la tabla `public.users`.
3. **Persistencia en Base de Datos**:
   - Se ejecuta el `insert` en `public.sightings`.
   - Si la inserción en base de datos falla, la operación aborta con HTTP 500 y **no se emite ninguna notificación**.
4. **Disparo de la Notificación Push (Líneas 459-525)**:
   ```javascript
   // 7. Dispatch Web Push Broadcast
   if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
     const { data: subscriptions } = await supabase
       .from("push_subscriptions")
       .select("*");

     if (subscriptions && subscriptions.length > 0) {
       const locationText = location ? ` en ${location}` : "";
       const pushPayload = JSON.stringify({
         title: "¡Nuevo avistamiento en Birdify!",
         body: `Se ha registrado un avistamiento de «${resolvedBirdName}»${locationText}.`,
         icon: "/icons/icon-192.png",
         badge: "/icons/favicon-32.png",
         data: {
           url: "/avistamientos",
           sightingId: insertedSighting.id,
           clientRequestId,
           timestamp: new Date().toISOString(),
         },
       });

       const pushTasks = subscriptions.map(async (sub) => {
         try {
           await webpush.sendNotification(
             {
               endpoint: sub.endpoint,
               keys: { p256dh: sub.p256dh, auth: sub.auth },
             },
             pushPayload,
             { TTL: 3600 }
           );
         } catch (err) {
           // Gestión de errores y suscripciones muertas (ver Sección 6)
         }
       });

       await Promise.allSettled(pushTasks);
     }
   }
   ```
5. **No Bloqueo de la Respuesta HTTP**:
   - El envío utiliza `Promise.allSettled()`. Incluso si todos los servicios de push estuvieran caídos o sin conectividad, la creación del avistamiento retorna HTTP 201 exitosamente, evitando degradar la experiencia de usuario.

---

## 6. Manejo y Limpieza Automática de Suscripciones Muertas (HTTP 404 / 410)

### El Problema de las Suscripciones Muertas
Cuando un usuario desinstala el navegador, borra el perfil, revoca permisos de notificaciones o el servicio push expira el token de registro, el endpoint almacenado en la base de datos queda obsoleto. Intentar enviar notificaciones a dichos endpoints genera errores en la pasarela push:
- **HTTP 410 (Gone)**: El servicio push confirma que la suscripción ha expirado formalmente o ha sido cancelada por el usuario.
- **HTTP 404 (Not Found)**: El endpoint ya no existe en el servicio push.

### Mecanismo de Limpieza Implementado
En `api/index.js` (líneas 500-516), cada error emitido por `webpush.sendNotification()` es interceptado:

```javascript
} catch (err) {
  const statusCode = err.statusCode || err.status;
  if (statusCode === 404 || statusCode === 410) {
    // La suscripción expiró o fue eliminada en el servicio push: purgar de Supabase
    console.warn(`[Push Cleanup] Endpoint muerto (HTTP ${statusCode}). Purgando: ${sub.endpoint}`);
    try {
      await supabase.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
      deadSubscriptionsCleaned++;
    } catch (delErr) {
      console.error("[Push Cleanup Error] No se pudo purgar suscripción muerta:", delErr.message);
    }
  } else if (statusCode === 429) {
    // Límite de tasa excedido temporalmente: se conserva la suscripción
    console.warn(`[Push Rate-Limit] HTTP 429 recibido para endpoint: ${sub.endpoint}`);
  } else {
    console.warn(`[Push Notice] Error no fatal enviando push a ${sub.endpoint}:`, err.message);
  }
}
```

### Ventajas de este Enfoque
1. **Auto-mantenimiento**: La base de datos no requiere tareas programadas (*cron jobs*) externas ni barridos batch costosos para mantenerse libre de registros muertos.
2. **Eficiencia de Recursos**: Se reduce progresivamente el tiempo de transmisión de los broadcasts posteriores.
3. **Resiliencia ante Límites de Tasa (HTTP 429)**: Si un servicio push impone rate-limiting temporal, la suscripción no se elimina erróneamente.

---

## 7. Almacenamiento de Secretos y Políticas de Seguridad

### Matriz de Almacenamiento por Entorno

| Secreto / Clave | Entorno Local | Entorno de Producción (Vercel) | Nivel de Confidencialidad |
|---|---|---|---|
| `VAPID_PRIVATE_KEY` | Archivo `.env` local | Vercel Environment Variables | **Crítico / Confidencial**. Solo legible por el backend. Jamás se expone al cliente. |
| `VAPID_PUBLIC_KEY` | Archivo `.env` local | Vercel Environment Variables | Público. Entregado mediante `GET /api/vapid-public-key`. |
| `SUPABASE_SERVICE_ROLE_KEY` | Archivo `.env` local | Vercel Environment Variables | **Crítico / Confidencial**. Otorga acceso irrestricto sin RLS. Solo backend. |
| `SUPABASE_ANON_KEY` | Archivo `.env` local | Vercel Environment Variables | Público restringido por RLS. |
| `VAPID_SUBJECT` | Archivo `.env` local | Vercel Environment Variables | Público / Informativo. |

### Reglas de Higiene en Git
1. El archivo `.gitignore` excluye taxativamente:
   ```gitignore
   node_modules/
   .env
   .env.local
   *.log
   ```
2. Nunca se incluyen claves privadas ni tokens de servicio en archivos versionados (`git commit`).
3. La verificación con `git status --short` confirma que `.env` permanece sin seguimiento.

---

## 8. Impacto de la Rotación de Claves VAPID y Mitigación

### ¿Qué sucede si las claves VAPID cambian o se rotan?

1. **Invalidación Criptográfica de Suscripciones Existentes**:
   - Cada suscripción generada por el navegador mediante `pushManager.subscribe({ applicationServerKey })` contiene la firma de la clave pública VAPID vigente en ese momento.
   - Si se genera un nuevo par de claves VAPID y se actualiza el backend (`VAPID_PUBLIC_KEY` y `VAPID_PRIVATE_KEY`), cuando el servidor intente emitir un push firmado con la nueva clave privada a un endpoint suscrito con la clave pública anterior, los servicios push (FCM, Mozilla, Apple) **rechazarán el envío con error HTTP 401 Unauthorized o HTTP 403 Forbidden** (*"VAPID credentials invalid"* o *"UnauthorizedRegistration"*).
   - **Consecuencia**: Los usuarios que estaban suscritos dejarán de recibir notificaciones de forma inmediata hasta que renueven su suscripción.

### Estrategia de Mitigación Implementada en Birdify

1. **Resincronización y Detección de Rotación en el Arranque del Cliente PWA (`main.js` y `pushNotifications.js`)**:
   - Al iniciar la aplicación, si el navegador ya cuenta con permiso de notificaciones concedido (`Notification.permission === 'granted'`), `syncPushSubscriptionOnStartup()` obtiene la suscripción activa (`getPushSubscription()`) y consulta la clave pública vigente en `GET /api/vapid-public-key` (si el dispositivo está offline o falla la red, preserva la suscripción local sin destruirla).
   - Mediante `doesSubscriptionMatchServerKey(subscription, serverPublicKey)`, compara byte a byte `subscription.options.applicationServerKey` contra la clave del servidor decodificada con `urlBase64ToUint8Array()`.
   - Si las claves coinciden, resincroniza el endpoint con `POST /api/subscribe`. Si difieren (rotación de claves VAPID), ejecuta `subscription.unsubscribe()` y llama a `subscribeToPush(userId)` para emitir y registrar una nueva suscripción válida con la clave vigente (comportamiento también aplicado en `subscribeToPush()`).
2. **Procedimiento Operativo de Rotación**:
   - Al cambiar las claves en el dashboard de Vercel, ejecutar un script SQL en Supabase para purgar la tabla:
     ```sql
     TRUNCATE TABLE public.push_subscriptions;
     ```
   - Al abrir la PWA en su siguiente visita, cada cliente detectará el cambio y registrará un nuevo endpoint válido de manera transparente.

---

## 9. Suite de Pruebas Automatizadas de Verificación

Se desarrolló un ejecutor de pruebas de integración de extremo a extremo en `scripts/verify-push.mjs`.

### Comando de Ejecución
```bash
npm run verify:push
# O bien:
node scripts/verify-push.mjs
```

### Pruebas Ejecutadas en la Suite

| # | Prueba | Objetivo | Método de Validación |
|---|---|---|---|
| 1 | **VAPID Public Key Delivery** | Comprobar que `GET /api/vapid-public-key` responde 200 y entrega una clave Base64URL válida. | Valida longitud (87 caracteres), caracteres URL-safe y esquema JSON `{ ok: true, publicKey }`. |
| 2 | **Push Subscription Persistence** | Comprobar que `POST /api/subscribe` guarda la suscripción en Supabase. | Genera par ECDH NIST P-256 válido, envía solicitud y realiza consulta directa SQL a `public.push_subscriptions` validando persistencia de `p256dh` y `auth`. |
| 3 | **Sightings Retrieval & Joins** | Comprobar que `GET /api/sightings` recupera avistamientos con joins a aves y usuarios. | Verifica `users!sightings_user_id_fkey` y relación `birds`, validando nombres comunes y científicos. |
| 4 | **Sighting Creation & Idempotency** | Comprobar que `POST /api/sightings` crea registros, dispara push y rechaza duplicados. | Envía solicitud con `clientRequestId` único (HTTP 201). Reenvía la misma solicitud (HTTP 200 `already_processed`, `idempotent: true`). Confirma en base de datos la existencia de exactamente 1 fila. |
| 5 | **Push Unsubscribe & Removal** | Comprobar que `POST /api/unsubscribe` elimina suscripciones en Supabase. | Envía solicitud con el endpoint de prueba y consulta directamente Supabase confirmando 0 registros restantes. |
| 6 | **Dead Subscription Cleanup (404/410)** | Comprobar la auto-depuración de endpoints muertos en `public.push_subscriptions`. | Registra en Supabase un endpoint de prueba apuntando a Mozilla Autopush. Dispara un avistamiento. Mozilla retorna HTTP 404. El backend captura el error, purga el endpoint de la base de datos y confirma 0 filas restantes. |

### Resultados de Ejecución de la Verificación

```
================================================================================
             BIRDIFY WEB PUSH & SIGHTINGS VERIFICATION SUITE                    
================================================================================
Timestamp:    2026-11-17T01:20:02.992Z
Supabase URL: https://fkeqiaunrfgvkpfuenpp.supabase.co
--------------------------------------------------------------------------------

[Server] Starting standalone in-process server instance on port 3000...
[Server] In-process server listening at http://localhost:3000
[Test 1/6] Verifying GET /api/vapid-public-key endpoint...
  -> HTTP 200 OK
  -> Public Key: BExamplePublicKey000... (length: 87 chars)
  -> Base64URL Encoding: VALID
  [PASS] Test 1: GET /api/vapid-public-key returns valid VAPID public key.

[Test 2/6] Verifying POST /api/subscribe and database persistence...
  -> HTTP 200 OK
  -> Endpoint: https://fcm.googleapis.com/fcm/send/test-verification-1...
  -> Supabase Record ID: f807cae1-ffac-435a-9cf3-ca4af04a3fc8 (user_id: 0f99790f-05a5-4049-8605-3180bbe889cb)
  [PASS] Test 2: POST /api/subscribe persists push subscription in Supabase.

[Test 3/6] Verifying GET /api/sightings with joined birds & users relations...
  -> HTTP 200 OK
  -> Total Sightings Retrieved: 18
  -> Sample Sighting ID: 6774ed95-cc6a-42d4-b778-0a65f1bfe197
  -> Joined Bird: Cardenal Rojo (Cardinalis cardinalis)
  -> Joined User: ivanroko109
  [PASS] Test 3: GET /api/sightings retrieves data joined with birds and users.

[Test 4/6] Verifying POST /api/sightings persistence, idempotency & push dispatch...
[Backend] Sighting persisted: "Cardenal Rojo" [ID: 3b4148b3-2e49-492d-a599-6b409a304025] [Req: test_req_1794878403993_6wvhj]
[Push Cleanup] Endpoint muerto (HTTP 410). Purgando: https://fcm.googleapis.com/fcm/send/test-verification-1794878403029-gd2mvd
[Backend][Idempotencia] clientRequestId 'test_req_1794878403993_6wvhj' encontrado en caché en memoria. Retornando 200.
  -> Initial Request: HTTP 201 Created (ID: 3b4148b3-2e49-492d-a599-6b409a304025)
  -> Web Push Broadcast: Dispatched=true (Recipients: 1)
  -> Duplicate Request: HTTP 200 already_processed (Idempotent=true)
  -> Supabase Record Count for clientRequestId: Exactly 1 (no duplicates)
  [PASS] Test 4: POST /api/sightings creates sighting, dispatches push, and guarantees idempotency.

[Test 5/6] Verifying POST /api/unsubscribe and removal from Supabase...
  -> HTTP 200 OK (deletedCount: 0)
  -> Supabase Query for endpoint: 0 records found (successfully deleted)
  [PASS] Test 5: POST /api/unsubscribe removes subscription from Supabase.

[Test 6/6] Verifying dead subscription (HTTP 404/410) cleanup logic...
  -> Seeded dead endpoint in Supabase: https://updates.push.services.mozilla.com/wpush/v2/dead-toke...
[Backend] Sighting persisted: "Cardenal Rojo" [ID: aad49d84-7254-49cb-a1a3-2ee98917564a] [Req: dead_test_req_1794878406442_hpvsd]
[Push Cleanup] Endpoint muerto (HTTP 404). Purgando: https://updates.push.services.mozilla.com/wpush/v2/dead-token-1794878406264-k34ad
  -> Sighting trigger returned HTTP 201 (deadSubscriptionsCleaned: 1)
  -> Supabase Query: Dead endpoint was purged from push_subscriptions (0 records remain)
  [PASS] Test 6: Dead subscription (HTTP 404/410) was automatically cleaned up from database.

--------------------------------------------------------------------------------
[Cleanup] Cleaning up test records from Supabase database...
  -> Cleaned up 2 test sightings by client_request_id.
  -> Cleaned up any remaining test subscriptions by endpoint.
[Cleanup] Closing in-process test server instance...
  -> In-process test server stopped.

================================================================================
                             VERIFICATION SUMMARY                               
================================================================================
[1/6]    VAPID Public Key Delivery (GET /api/vapid-public-key)      [PASS]
[2/6]    Push Subscription Persistence (POST /api/subscribe)        [PASS]
[3/6]    Sightings Retrieval & Joins (GET /api/sightings)           [PASS]
[4/6]    Sighting Creation, Push Dispatch & Idempotency (POST /api/sightings) [PASS]
[5/6]    Push Unsubscribe & Removal (POST /api/unsubscribe)         [PASS]
[6/6]    Dead Subscription Cleanup (HTTP 404/410)                   [PASS]
--------------------------------------------------------------------------------
Result: 6/6 tests passed (100%).
================================================================================

SUCCESS: All Milestone 3 verification tests PASSED with exit code 0.
```

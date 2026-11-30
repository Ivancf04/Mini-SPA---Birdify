# Módulo de Limpieza y Validación con IA — Birdify

Este documento técnico responde de forma estructurada a los criterios de ingeniería, entrenamiento, costos, riesgos, métricas de beneficio y ecosistema de APIs del pipeline automatizado de Birdify.

---

## 1. ¿Qué soluciones con IA implementamos?

El repositorio central Birdify procesa automáticamente cada avistamiento entrante (`validation_status = 'pending'`) desde la aplicación móvil o desde la PWA mediante una arquitectura de validadores desacoplados (*Patrón Strategy* en `ai-service/app/validators/`):

1. **Validación Visual Taxonómica (`ImageSpeciesValidator`, peso 50 %):**
   Verifica mediante visión por computador en **Python + TensorFlow** que la fotografía adjunta corresponde realmente a un ave y que coincide a nivel de especie o género con el ave reportada, descartando imágenes falsas, memes, fondos vacíos o confusiones taxonómicas.
2. **Detección de Anomalías Geo-Temporales (`GeoTemporalAnomalyValidator`, peso 30 %):**
   Combina reglas fenológicas deterministas (ventanas migratorias de invierno vs. reproducción de verano, rechazo de fechas futuras y coordenadas nulas) con un modelo no supervisado **`IsolationForest`** alimentado directamente desde `public.sightings` (`analytics_species_zone_frequency()`).
3. **Control de Calidad Textual y Anti-Spam Local (`TextQualityValidator`, peso 20 %):**
   Normaliza las notas de campo en Unicode NFKC y aplica heurísticas estructurales (URLs de spam, *keyboard mashing*, repetición excesiva) junto con un clasificador supervisado **`TF-IDF + LogisticRegression`** entrenado sobre notas ornitológicas en español frente a ruido/spam. Incluye además un adaptador opcional desacoplado (`OptionalLlmTextValidator`, desactivado por defecto) listo para conectar un LLM generativo en futuras fases sin modificar el pipeline.

---

## 2. Modelos ya entrenados existentes que utilizamos

| Componente | Modelo / Librería | Arquitectura y Cobertura | Licencia |
|---|---|---|---|
| Visión por Computador | **Google AIY Vision Classifier Birds V1** (`tensorflow-hub`: `google/aiy/vision/classifier/birds_V1/1`) | Red neuronal convolucional ligera **MobileNet V2** entrenada sobre **964 especies de aves** + clase de fondo (`background`), entrada RGB `224 × 224`. | Apache 2.0 |
| Anomalías Espacio-Temporales | **Isolation Forest** (`scikit-learn`) | Ensamble de 80 árboles de aislamiento sobre vectores `[lat, lon, sin(mes), cos(mes)]` hidratados con los avistamientos aprobados del repositorio. | BSD-3 |
| Clasificación de Texto | **TF-IDF (1–2 n-gramas) + Regresión Logística** (`scikit-learn`) | Clasificador lineal ligero en CPU (< 5 ms por reporte) para español ornitológico. | BSD-3 |

---

## 3. ¿Cómo se entrenará y evolucionará la IA?

El ciclo de vida del entrenamiento se divide en tres etapas progresivas:

1. **Fase 1 — Inferencia Zero-Training / Preentrenada (Actual):**
   Se consume directamente el modelo preentrenado *AIY Birds V1* desde TensorFlow Hub para inferencia en CPU dentro del contenedor Docker (`python:3.11-slim`), mientras que `IsolationForest` se ajusta dinámicamente con la distribución histórica de `public.sightings`.
2. **Fase 2 — *Transfer Learning* Regional (Fine-Tuning en TensorFlow/Keras):**
   Al acumular ≥ 150 fotografías validadas por especie endémica regional (p. ej. *Basilinna xantusii*, *Geothlypis beldingi*, *Toxostoma cinereum*) combinadas con imágenes abiertas con licencia Creative Commons de **iNaturalist Open Data**, se congela el *backbone* convolucional de MobileNet V2 y se reentrena únicamente la cabecera densa `Softmax` para las especies objetivo de México / Baja California Sur.
3. **Fase 3 — *Active Learning* con Moderación Humana (*Human-in-the-Loop*):**
   Cada vez que un moderador o administrador revisa un caso dudoso (`flagged`) en `/admin/moderacion`, su veredicto queda registrado en `public.sighting_validations` (`reviewed_by`). Esas etiquetas auditadas retroalimentan los conjuntos de reentrenamiento nocturno tanto del clasificador visual como del clasificador de texto.

---

## 4. Análisis de Costos

| Rubro | Fase Actual (Demo / Desarrollo Local) | Escenario Producción Escalable (Estimado) |
|---|---|---|
| **Inferencia TensorFlow + scikit-learn** | **\$0 MXN / mes** (contenedor Docker local en CPU) | **\$0 – \$240 MXN / mes** en contenedor CPU bajo demanda (Cloud Run / Render) |
| **Validación de Texto** | **\$0 MXN / mes** (100 % local con TF-IDF + reglas, sin API de pago) | **\$0 MXN / mes** local (u opcional ~\$20 MXN por cada 10,000 reportes si se activa un LLM Flash) |
| **Base de Datos y Auth (Supabase)** | **\$0 MXN / mes** (Plan Free compartido con App Móvil) | **\$25 USD / mes** (Supabase Pro al superar 500 MB o 50k MAU) |
| **Hosting PWA + API Gateway** | **\$0 MXN / mes** (GitHub Pages + Vercel Serverless Hobby) | **\$0 – \$20 USD / mes** según ancho de banda comercial |

---

## 5. Riesgos Técnicos y Mitigaciones

| Riesgo | Impacto | Mitigación implementada en Birdify |
|---|---|---|
| **Sesgo taxonómico/geográfico del modelo base** (especies endémicas no presentes en las 964 clases de AIY Birds V1) | Falsos negativos injustos para especies locales | Si la especie reportada no figura en el `labelmap` del modelo y no se detecta clase *background*, el validador evita penalizarla como error taxonómico y pondera anomalía + texto. |
| **Falsos rechazos que desmotiven a observadores** | Pérdida de participación comunitaria | **Ningún rechazo es destructivo**: los casos dudosos (`0.40 – 0.69`) pasan a `flagged` y existe la consola `/admin/moderacion` (*Human-in-the-Loop*). |
| **Exposición de coordenadas de especies vulnerables o nidos** | Riesgo ecológico / furtivismo | Trigger `enforce_private_sighting_location` + función base `analytics.clean_sightings()` que enmascara coordenadas privadas en web, mapas, CSV y API comercial. |
| **Consumo de RAM/CPU de TensorFlow en entornos serverless** | Límite de 250 MB en Vercel Functions | Separación en **microservicio dedicado en Docker** (`ai-service`) desacoplado por cola en base de datos (`validation_status = 'pending'`). |
| **Deriva del modelo (*Model Drift*)** | Degradación estacional por cambio climático o nuevas rutas | Registro de `model_version` y puntajes individuales en `public.sighting_validations` para monitorear distribución de confianza a lo largo del tiempo. |

---

## 6. ¿Cómo medir los beneficios del módulo de IA?

Los beneficios científicos y operativos se cuantifican con 5 KPIs medibles directamente desde `public.analytics_validation_quality()` y `public.sighting_validations`:

1. **Tasa de Automatización Segura (% Auto-Approved):** porcentaje de reportes entrantes aprobados sin intervención humana (`validation_status = 'approved'` con confianza ≥ 0.70). Meta: **> 75 %**.
2. **Precisión y Recall frente a Moderación Humana:** concordancia entre el veredicto inicial del modelo y las revisiones de administradores en `/admin/moderacion`. Meta: **Precisión ≥ 90 %** en registros aprobados.
3. **Tasa de Filtrado de Ruido/Spam:** porcentaje de registros maliciosos, pruebas basura o fotos no ornitológicas interceptados antes de contaminar `analytics.*` o la API comercial (`rejected` + `flagged`).
4. **Tiempo Medio de Validación (TTV):** latencia desde `sightings.created_at` hasta `sightings.validated_at` (objetivo: **< 20 segundos** con polling cada 15 s).
5. **Ahorro de Horas de Curación Académica:** $(\text{Reportes auto-aprobados} \times 1.5\text{ min}) / 60$, cuantificando el tiempo ahorrado a biólogos y moderadores.

---

## 7. Ecosistema de APIs Utilizadas

1. **Supabase Auth & PostgREST API:** autenticación unificada JWT entre App Móvil y PWA (`resolve_login_email`, sesiones compartidas) y persistencia transaccional protegida con Row-Level Security (RLS).
2. **Birdify API Gateway REST v1 (`/api/v1/*`):** backend modular en Node.js/Express que expone el catálogo, las analíticas segmentadas por plan, el checkout simulado, la moderación y la **API Comercial/Académica** (`/api/v1/data/*`) autenticada con llaves `x-api-key` y control diario de cuota.
3. **iNaturalist REST API v1 (`https://api.inaturalist.org/v1/taxa`):** utilizada por `scripts/enrich-birds.mjs` para enriquecer el catálogo oficial con identificadores taxonómicos (`inat_taxon_id`), estado de conservación e imágenes de referencia.
4. **TensorFlow Hub (`https://tfhub.dev`):** descarga versionada y cacheada en volumen Docker del grafo preentrenado *AIY Birds V1*.
5. **Web Push Protocol (VAPID / RFC 8030) + Browser PWA APIs:** `ServiceWorker`, `CacheStorage`, `IndexedDB`, `SyncManager` (Background Sync), `Geolocation API` y `Web Share API`.

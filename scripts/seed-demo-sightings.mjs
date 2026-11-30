/**
 * scripts/seed-demo-sightings.mjs
 * Generates ~500 realistic synthetic sightings across 12 months in Baja California Sur
 * marked strictly with source = 'seed' so they can be removed with `npm run seed:clean`.
 *
 * Safety guard: refuses to write to the main production project unless `--allow-prod` is passed.
 */

import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";

dotenv.config();

const PROD_REF = "fkeqiaunrfgvkpfuenpp";
const args = new Set(process.argv.slice(2));
const isClean = args.has("--clean");
const allowProd = args.has("--allow-prod");

const supabaseUrl = process.env.SUPABASE_URL || "";
if (!isClean && supabaseUrl.includes(PROD_REF) && !allowProd) {
  console.error(
    "[seed-demo] Protección activa: SUPABASE_URL apunta al proyecto principal.\n" +
      "Usa una rama de prueba o ejecuta explícitamente:\n" +
      "  node scripts/seed-demo-sightings.mjs --allow-prod\n" +
      "Para limpiar todos los datos sintéticos en cualquier momento:\n" +
      "  npm run seed:clean"
  );
  process.exit(1);
}

const supabase = createClient(supabaseUrl, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const BCS_SPOTS = [
  { name: "Manglar de Balandra, La Paz", lat: 24.3215, lon: -110.325 },
  { name: "Estero de San José del Cabo", lat: 23.0528, lon: -109.688 },
  { name: "Sierra de la Laguna", lat: 23.541, lon: -109.984 },
  { name: "Parque Nacional Bahía de Loreto", lat: 25.998, lon: -111.335 },
  { name: "Isla Espíritu Santo", lat: 24.472, lon: -110.341 },
  { name: "Bahía Magdalena", lat: 24.635, lon: -112.012 },
  { name: "Laguna Ojo de Liebre, Guerrero Negro", lat: 27.845, lon: -114.165 },
  { name: "Oasis de Todos Santos", lat: 23.448, lon: -110.225 },
];

const NOTES = [
  "Ejemplar adulto forrajeando activamente entre manglar costero al amanecer.",
  "Pareja observada en percha rocosa con marea baja y viento ligero del noroeste.",
  "Avistamiento confirmado con binoculares 10x42 junto al canal mareal.",
  "Individuo en plumaje reproductivo alimentándose sobre cardón florecido.",
  "Grupo pequeño desplazándose por el corredor dunar antes del atardecer.",
  "Vocalización territorial clara registrada entre mezquites y lomboy.",
  "Vuelo rasante sobre espejo de agua salobre persiguiendo cardumen.",
  "Descanso en barra de arena expuesta junto a limícolas migratorias.",
  "Adulto llevando material vegetal hacia cavidad en cactácea columnar.",
  "Individuo solitario termorregulando a la sombra de matorral sarcocaule.",
  "Caza activa desde poste elevado en zona de transición desierto-estero.",
  "Dos juveniles practicando vuelos cortos cerca del palmar del oasis.",
];

async function run() {
  if (isClean) {
    const { data, error } = await supabase
      .from("sightings")
      .delete()
      .eq("source", "seed")
      .select("id");
    if (error) throw error;
    console.log(`[seed-demo] Limpieza completada: ${data?.length || 0} registros 'seed' eliminados.`);
    return;
  }

  const [{ data: birds }, { data: users }] = await Promise.all([
    supabase.from("birds").select("id, common_name, season"),
    supabase.from("users").select("id"),
  ]);

  if (!birds?.length || !users?.length) {
    throw new Error("Se requieren registros en public.birds y public.users.");
  }

  const totalToCreate = 500;
  const rows = [];
  const now = Date.now();

  for (let i = 0; i < totalToCreate; i++) {
    const bird = birds[i % birds.length];
    const user = users[i % users.length];
    const spot = BCS_SPOTS[i % BCS_SPOTS.length];

    const daysAgo = 15 + Math.floor((i / totalToCreate) * 345) + (i % 5);
    const hourUtc = 13 + (i % 11);
    const dt = new Date(now - daysAgo * 86_400_000);
    dt.setUTCHours(hourUtc, (i * 7) % 60, 0, 0);

    const jitterLat = ((i % 17) - 8) * 0.008;
    const jitterLon = ((i % 13) - 6) * 0.008;

    const roll = i % 20;
    const validation_status = roll === 19 ? "rejected" : roll >= 17 ? "flagged" : "approved";
    const ai_confidence =
      validation_status === "approved"
        ? Number((0.76 + (i % 20) * 0.01).toFixed(3))
        : validation_status === "flagged"
          ? 0.54
          : 0.22;

    rows.push({
      client_request_id: `seed-demo-v1-${String(i + 1).padStart(4, "0")}`,
      user_id: user.id,
      bird_id: bird.id,
      description: `${NOTES[i % NOTES.length]} (${spot.name})`,
      latitude: Number((spot.lat + jitterLat).toFixed(6)),
      longitude: Number((spot.lon + jitterLon).toFixed(6)),
      is_location_private: i % 15 === 0,
      sighting_date: dt.toISOString(),
      validation_status,
      ai_confidence,
      validated_at: new Date().toISOString(),
      source: "seed",
    });
  }

  for (let offset = 0; offset < rows.length; offset += 100) {
    const chunk = rows.slice(offset, offset + 100);
    const { error } = await supabase
      .from("sightings")
      .upsert(chunk, { onConflict: "client_request_id" });
    if (error) throw error;
  }

  console.log(
    `[seed-demo] Sincronizados de forma idempotente ${rows.length} avistamientos sintéticos (source = 'seed').`
  );
}

run().catch((err) => {
  console.error("[seed-demo] Error:", err);
  process.exit(1);
});

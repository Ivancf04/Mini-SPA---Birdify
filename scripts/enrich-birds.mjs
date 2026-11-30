/**
 * scripts/enrich-birds.mjs
 * Queries iNaturalist API v1 by scientific_name for each row in public.birds
 * and populates inat_taxon_id, image_url, family_name, and conservation_status idempotently.
 */

import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";

dotenv.config();

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

const TAXON_SYNONYMS = {
  "Melozone aberrans": "Kieneria fusca",
};

async function lookupTaxon(scientificName) {
  const queryName = TAXON_SYNONYMS[scientificName] || scientificName;
  const url = `https://api.inaturalist.org/v1/taxa?q=${encodeURIComponent(
    queryName
  )}&rank=species&per_page=3`;
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) return null;
  const json = await res.json();
  const results = json.results || [];
  return (
    results.find((t) => t.name?.toLowerCase() === scientificName.toLowerCase()) ||
    results[0] ||
    null
  );
}

async function main() {
  const { data: birds, error } = await supabase
    .from("birds")
    .select("id, common_name, scientific_name, image_url, inat_taxon_id");

  if (error) throw error;
  console.log(`[enrich-birds] Procesando ${birds.length} especies...`);

  let updated = 0;
  for (const bird of birds) {
    if (bird.image_url && bird.inat_taxon_id) continue;

    const taxon = await lookupTaxon(bird.scientific_name);
    if (!taxon) {
      console.warn(`[enrich-birds] Sin match en iNaturalist para ${bird.scientific_name}`);
      continue;
    }

    const patch = {
      inat_taxon_id: taxon.id,
      image_url: taxon.default_photo?.medium_url || taxon.default_photo?.url || null,
      family_name: taxon.iconic_taxon_name || "Aves",
      conservation_status: taxon.conservation_status?.status_name || "Preocupación menor (LC)",
    };

    const { error: upErr } = await supabase.from("birds").update(patch).eq("id", bird.id);
    if (!upErr) {
      updated++;
      console.log(`  ✓ ${bird.common_name} (${bird.scientific_name}) -> taxon #${taxon.id}`);
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  console.log(`[enrich-birds] Finalizado. ${updated} especies enriquecidas.`);
}

main().catch((err) => {
  console.error("[enrich-birds] Error:", err);
  process.exit(1);
});

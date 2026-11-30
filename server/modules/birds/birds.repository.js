export function createBirdsRepository(adminClient) {
  async function list({ search = "", season = "", page = 1, pageSize = 24 } = {}) {
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    let query = adminClient
      .from("birds")
      .select("*", { count: "exact" })
      .order("common_name", { ascending: true })
      .range(from, to);

    if (search) {
      const q = search.replace(/[%_]/g, "");
      query = query.or(`common_name.ilike.%${q}%,scientific_name.ilike.%${q}%`);
    }

    if (season) {
      const s = season.replace(/[%_]/g, "");
      query = query.ilike("season", `%${s}%`);
    }

    const { data, error, count } = await query;
    if (error) throw error;

    return { items: data || [], total: count ?? 0, page, pageSize };
  }

  async function findById(id) {
    const { data, error } = await adminClient
      .from("birds")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (error) throw error;
    return data;
  }

  async function findApprovedSightingsForBird(birdId, limit = 12) {
    const { data, error } = await adminClient
      .from("sightings")
      .select(
        "id, description, sighting_date, latitude, longitude, is_location_private, photo_url, ai_confidence, users!sightings_user_id_fkey(id, username, fullname, profile_pic_url)"
      )
      .eq("bird_id", birdId)
      .eq("validation_status", "approved")
      .order("sighting_date", { ascending: false })
      .limit(limit);

    if (error) throw error;
    return (data || []).map((s) => ({
      id: s.id,
      description: s.description,
      sighting_date: s.sighting_date,
      latitude: s.is_location_private ? null : s.latitude,
      longitude: s.is_location_private ? null : s.longitude,
      photo_url: s.photo_url,
      ai_confidence: s.ai_confidence,
      observer: s.users || null,
    }));
  }

  return { list, findById, findApprovedSightingsForBird };
}

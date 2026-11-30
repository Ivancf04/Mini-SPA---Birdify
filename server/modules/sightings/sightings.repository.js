export function createSightingsRepository(adminClient, createUserClient) {
  const SELECT_CORE =
    "*, birds(id, common_name, scientific_name, image_url, season), users!sightings_user_id_fkey(id, username, fullname, profile_pic_url, user_level, is_verified)";
  const SELECT_WITH_RELATIONS = `${SELECT_CORE}, reactions(count), comments(count)`;

  function applyFilters(query, { status, birdId, userId, source }) {
    let q = query;
    if (status && status !== "all") {
      q = q.eq("validation_status", status);
    }
    if (birdId) {
      q = q.eq("bird_id", birdId);
    }
    if (userId) {
      q = q.eq("user_id", userId);
    }
    if (source && source !== "all") {
      q = q.eq("source", source);
    }
    return q;
  }

  async function list({
    status = "approved",
    birdId = null,
    userId = null,
    source = null,
    limit = 100,
  } = {}) {
    const query = applyFilters(
      adminClient
        .from("sightings")
        .select(SELECT_WITH_RELATIONS)
        .order("sighting_date", { ascending: false })
        .limit(limit),
      { status, birdId, userId, source }
    );

    const { data, error } = await query;
    if (error && error.code === "42501") {
      const fallback = await applyFilters(
        adminClient
          .from("sightings")
          .select(SELECT_CORE)
          .order("sighting_date", { ascending: false })
          .limit(limit),
        { status, birdId, userId, source }
      );
      if (fallback.error) throw fallback.error;
      return fallback.data || [];
    }
    if (error) throw error;
    return data || [];
  }

  async function findByClientRequestId(clientRequestId) {
    const { data, error } = await adminClient
      .from("sightings")
      .select(SELECT_WITH_RELATIONS)
      .eq("client_request_id", clientRequestId)
      .maybeSingle();

    if (error) throw error;
    return data;
  }

  async function findBirdByNameOrId({ birdId, birdName }) {
    if (birdId) {
      const { data, error } = await adminClient
        .from("birds")
        .select("id, common_name, scientific_name")
        .eq("id", birdId)
        .maybeSingle();
      if (error) throw error;
      if (data) return data;
    }

    if (birdName) {
      const clean = String(birdName).trim().replace(/[%_]/g, "");
      const { data, error } = await adminClient
        .from("birds")
        .select("id, common_name, scientific_name")
        .or(`common_name.ilike.%${clean}%,scientific_name.ilike.%${clean}%`)
        .limit(1);
      if (error) throw error;
      if (data && data.length > 0) return data[0];
    }

    return null;
  }

  async function insertWithUserRls(accessToken, payload) {
    const userClient = createUserClient(accessToken);
    const { data, error } = await userClient
      .from("sightings")
      .insert(payload)
      .select(SELECT_WITH_RELATIONS)
      .single();

    return { data, error };
  }

  async function deleteOwned(accessToken, { id, clientRequestId, userId }) {
    const userClient = createUserClient(accessToken);
    let query = userClient.from("sightings").delete().eq("user_id", userId);
    if (id) {
      query = query.eq("id", id);
    } else if (clientRequestId) {
      query = query.eq("client_request_id", clientRequestId);
    }
    const { data, error } = await query.select("id");
    if (error) throw error;
    return data?.length || 0;
  }

  return {
    list,
    findByClientRequestId,
    findBirdByNameOrId,
    insertWithUserRls,
    deleteOwned,
  };
}

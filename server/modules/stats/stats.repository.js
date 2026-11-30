export function createStatsRepository(adminClient) {
  async function getBasicStats({ from, to } = {}) {
    const params = {};
    if (from) params.p_from = from;
    if (to) params.p_to = to;
    const { data, error } = await adminClient.rpc("analytics_basic_stats", params);
    if (error) throw error;
    return data;
  }

  async function getTopSpecies({ limit = 5, from, to, bbox } = {}) {
    const params = { p_limit: limit };
    if (from) params.p_from = from;
    if (to) params.p_to = to;
    if (bbox) params.p_bbox = bbox;
    const { data, error } = await adminClient.rpc("analytics_top_species", params);
    if (error) throw error;
    return data || [];
  }

  async function getDailyActivity(days = 30) {
    const { data, error } = await adminClient.rpc("analytics_daily_activity", { p_days: days });
    if (error) throw error;
    return data || [];
  }

  async function getSightingsGeo({ precision = 2, from, to, birdId, bbox, limit = 400 } = {}) {
    const params = { p_precision: precision, p_limit: limit };
    if (from) params.p_from = from;
    if (to) params.p_to = to;
    if (birdId) params.p_bird = birdId;
    if (bbox) params.p_bbox = bbox;
    const { data, error } = await adminClient.rpc("analytics_sightings_geo", params);
    if (error) throw error;
    return data || [];
  }

  async function getSpeciesTimeseries({ birdId, from, to, granularity = "month" } = {}) {
    const params = { p_granularity: granularity };
    if (birdId) params.p_bird = birdId;
    if (from) params.p_from = from;
    if (to) params.p_to = to;
    const { data, error } = await adminClient.rpc("analytics_species_timeseries", params);
    if (error) throw error;
    return data || [];
  }

  async function getSeasonality({ from, to } = {}) {
    const params = {};
    if (from) params.p_from = from;
    if (to) params.p_to = to;
    const { data, error } = await adminClient.rpc("analytics_seasonality", params);
    if (error) throw error;
    return data || [];
  }

  async function getHourlyPattern({ from, to, birdId } = {}) {
    const params = {};
    if (from) params.p_from = from;
    if (to) params.p_to = to;
    if (birdId) params.p_bird = birdId;
    const { data, error } = await adminClient.rpc("analytics_hourly_pattern", params);
    if (error) throw error;
    return data || [];
  }

  async function getGeoDensity({ cellSize = 0.15, from, to, birdId } = {}) {
    const params = { p_cell_size: cellSize };
    if (from) params.p_from = from;
    if (to) params.p_to = to;
    if (birdId) params.p_bird = birdId;
    const { data, error } = await adminClient.rpc("analytics_geo_density", params);
    if (error) throw error;
    return data || [];
  }

  async function getDiversityIndex({ from, to, bbox } = {}) {
    const params = {};
    if (from) params.p_from = from;
    if (to) params.p_to = to;
    if (bbox) params.p_bbox = bbox;
    const { data, error } = await adminClient.rpc("analytics_diversity_index", params);
    if (error) throw error;
    return data;
  }

  async function getRareAndFirstSightings({ from, to, limit = 8 } = {}) {
    const params = { p_limit: limit };
    if (from) params.p_from = from;
    if (to) params.p_to = to;
    const { data, error } = await adminClient.rpc("analytics_rare_and_first_sightings", params);
    if (error) throw error;
    return data;
  }

  async function getObserverEngagement({ from, to, limit = 10 } = {}) {
    const params = { p_limit: limit };
    if (from) params.p_from = from;
    if (to) params.p_to = to;
    const { data, error } = await adminClient.rpc("analytics_observer_engagement", params);
    if (error) throw error;
    return data || [];
  }

  async function getValidationQuality({ from, to } = {}) {
    const params = {};
    if (from) params.p_from = from;
    if (to) params.p_to = to;
    const { data, error } = await adminClient.rpc("analytics_validation_quality", params);
    if (error) throw error;
    return data;
  }

  async function getExportRows({ from, to, birdId, limit = 2000 } = {}) {
    let query = adminClient
      .from("sightings")
      .select(
        "id, sighting_date, latitude, longitude, is_location_private, ai_confidence, source, description, birds(common_name, scientific_name), users!sightings_user_id_fkey(username)"
      )
      .eq("validation_status", "approved")
      .order("sighting_date", { ascending: false })
      .limit(limit);

    if (from) query = query.gte("sighting_date", from);
    if (to) query = query.lte("sighting_date", to);
    if (birdId) query = query.eq("bird_id", birdId);

    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  }

  return {
    getBasicStats,
    getTopSpecies,
    getDailyActivity,
    getSightingsGeo,
    getSpeciesTimeseries,
    getSeasonality,
    getHourlyPattern,
    getGeoDensity,
    getDiversityIndex,
    getRareAndFirstSightings,
    getObserverEngagement,
    getValidationQuality,
    getExportRows,
  };
}

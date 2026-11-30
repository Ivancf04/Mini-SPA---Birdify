-- ============================================================================
-- Migration: 20261125203000_freemium_ai_pipeline.sql
-- Description:
--   1. Private & analytics schemas (least-privilege isolation)
--   2. Subscription plans (Free, Premium Monthly $99, Premium Yearly $800) & user_subscriptions
--   3. API keys & daily quota metering (atomic consume_api_key)
--   4. AI validation pipeline columns on public.sightings, audit log & service heartbeats
--   5. Enriched catalog columns on public.birds
--   6. RLS hardening (drop insecure anon/public write policies, UUID push_subscriptions)
--   7. Ornithological analytics functions over public.sightings (DRY clean_sightings base)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Schemas & Privilege Hardening on Existing Trigger Functions
-- ----------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO service_role;

CREATE SCHEMA IF NOT EXISTS analytics;
REVOKE ALL ON SCHEMA analytics FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA analytics TO service_role;

-- Harden trigger-only functions in public so they cannot be invoked via PostgREST /rpc/
ALTER FUNCTION public.handle_delete_user() SET search_path = public, pg_temp;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_delete_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_private_sighting_location() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.prevent_privilege_escalation() FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. Subscription Plans & User Subscriptions (Simulated Billing)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_plans (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    price_cents INTEGER NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
    currency TEXT NOT NULL DEFAULT 'MXN',
    billing_period TEXT NOT NULL DEFAULT 'none' CHECK (billing_period IN ('none', 'month', 'year')),
    api_daily_quota INTEGER NOT NULL DEFAULT 0 CHECK (api_daily_quota >= 0),
    features JSONB NOT NULL DEFAULT '{}'::jsonb,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.subscription_plans (id, name, description, price_cents, currency, billing_period, api_daily_quota, features, sort_order)
VALUES
  (
    'free',
    'Plan Gratuito',
    'Exploración del catálogo general, bitácora personal offline-first y estadísticas básicas.',
    0,
    'MXN',
    'none',
    0,
    '{"basic_catalog": true, "basic_stats": true, "sightings_log": true}'::jsonb,
    1
  ),
  (
    'premium_monthly',
    'Premium Mensual',
    'Fichas ornitológicas completas, analíticas avanzadas de avistamientos, exportación CSV y API de datos.',
    9900,
    'MXN',
    'month',
    10000,
    '{"basic_catalog": true, "basic_stats": true, "sightings_log": true, "detailed_bird": true, "advanced_stats": true, "api_access": true, "export_csv": true}'::jsonb,
    2
  ),
  (
    'premium_yearly',
    'Premium Anual',
    'Acceso total anual con ~33% de ahorro: analíticas profundas, fichas completas, exportación CSV y API comercial/académica.',
    80000,
    'MXN',
    'year',
    10000,
    '{"basic_catalog": true, "basic_stats": true, "sightings_log": true, "detailed_bird": true, "advanced_stats": true, "api_access": true, "export_csv": true}'::jsonb,
    3
  )
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  price_cents = EXCLUDED.price_cents,
  currency = EXCLUDED.currency,
  billing_period = EXCLUDED.billing_period,
  api_daily_quota = EXCLUDED.api_daily_quota,
  features = EXCLUDED.features,
  sort_order = EXCLUDED.sort_order;

ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "subscription_plans_select_public" ON public.subscription_plans;
CREATE POLICY "subscription_plans_select_public"
    ON public.subscription_plans
    FOR SELECT
    TO anon, authenticated
    USING (true);

REVOKE ALL ON TABLE public.subscription_plans FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.subscription_plans TO anon, authenticated;
GRANT ALL ON TABLE public.subscription_plans TO service_role;

CREATE TABLE IF NOT EXISTS public.user_subscriptions (
    user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
    plan_id TEXT NOT NULL DEFAULT 'free' REFERENCES public.subscription_plans(id),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'canceled', 'expired')),
    cancel_at_period_end BOOLEAN NOT NULL DEFAULT false,
    current_period_start TIMESTAMPTZ NOT NULL DEFAULT now(),
    current_period_end TIMESTAMPTZ,
    payment_ref TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_subscriptions_plan_id
    ON public.user_subscriptions (plan_id);

ALTER TABLE public.user_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_subscriptions_select_own" ON public.user_subscriptions;
CREATE POLICY "user_subscriptions_select_own"
    ON public.user_subscriptions
    FOR SELECT
    TO authenticated
    USING ((SELECT auth.uid()) = user_id);

-- Clients can NEVER insert/update/delete user_subscriptions directly; only service_role can
REVOKE ALL ON TABLE public.user_subscriptions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.user_subscriptions TO authenticated;
GRANT ALL ON TABLE public.user_subscriptions TO service_role;

-- Auto-assign 'free' plan to every new user created from Mobile App or PWA
CREATE OR REPLACE FUNCTION private.assign_default_subscription()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    INSERT INTO public.user_subscriptions (user_id, plan_id, status)
    VALUES (NEW.id, 'free', 'active')
    ON CONFLICT (user_id) DO NOTHING;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.assign_default_subscription() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_assign_default_subscription ON public.users;
CREATE TRIGGER trg_assign_default_subscription
    AFTER INSERT ON public.users
    FOR EACH ROW
    EXECUTE FUNCTION private.assign_default_subscription();

-- Backfill existing mobile users onto 'free' plan
INSERT INTO public.user_subscriptions (user_id, plan_id, status)
SELECT u.id, 'free', 'active'
FROM public.users u
ON CONFLICT (user_id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. API Keys & Daily Quota Metering
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.api_keys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
    key_prefix TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    last_used_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_api_keys_user_id
    ON public.api_keys (user_id);

ALTER TABLE public.api_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "api_keys_select_own" ON public.api_keys;
CREATE POLICY "api_keys_select_own"
    ON public.api_keys
    FOR SELECT
    TO authenticated
    USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "api_keys_revoke_own" ON public.api_keys;
CREATE POLICY "api_keys_revoke_own"
    ON public.api_keys
    FOR UPDATE
    TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id AND revoked_at IS NOT NULL);

REVOKE ALL ON TABLE public.api_keys FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE (revoked_at) ON TABLE public.api_keys TO authenticated;
GRANT ALL ON TABLE public.api_keys TO service_role;

CREATE TABLE IF NOT EXISTS public.api_usage (
    api_key_id UUID NOT NULL REFERENCES public.api_keys(id) ON DELETE CASCADE,
    day DATE NOT NULL DEFAULT CURRENT_DATE,
    request_count INTEGER NOT NULL DEFAULT 0 CHECK (request_count >= 0),
    PRIMARY KEY (api_key_id, day)
);

ALTER TABLE public.api_usage ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "api_usage_select_own" ON public.api_usage;
CREATE POLICY "api_usage_select_own"
    ON public.api_usage
    FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.api_keys k
            WHERE k.id = api_usage.api_key_id
              AND k.user_id = (SELECT auth.uid())
        )
    );

REVOKE ALL ON TABLE public.api_usage FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.api_usage TO authenticated;
GRANT ALL ON TABLE public.api_usage TO service_role;

-- Atomic API key validation + daily quota enforcement (service_role only)
CREATE OR REPLACE FUNCTION public.consume_api_key(p_key_hash TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_key RECORD;
    v_sub RECORD;
    v_count INTEGER;
BEGIN
    SELECT k.id, k.user_id, k.revoked_at
    INTO v_key
    FROM public.api_keys k
    WHERE k.key_hash = p_key_hash
    LIMIT 1;

    IF NOT FOUND OR v_key.revoked_at IS NOT NULL THEN
        RETURN jsonb_build_object('valid', false, 'reason', 'INVALID_OR_REVOKED_KEY');
    END IF;

    SELECT us.status, us.current_period_end, sp.api_daily_quota, sp.features, sp.id AS plan_id
    INTO v_sub
    FROM public.user_subscriptions us
    JOIN public.subscription_plans sp ON sp.id = us.plan_id
    WHERE us.user_id = v_key.user_id;

    IF NOT FOUND
       OR v_sub.status NOT IN ('active', 'canceled')
       OR (v_sub.current_period_end IS NOT NULL AND v_sub.current_period_end <= now())
       OR COALESCE((v_sub.features ->> 'api_access')::boolean, false) IS NOT true
       OR v_sub.api_daily_quota <= 0 THEN
        RETURN jsonb_build_object('valid', false, 'reason', 'PLAN_API_ACCESS_REQUIRED');
    END IF;

    INSERT INTO public.api_usage (api_key_id, day, request_count)
    VALUES (v_key.id, CURRENT_DATE, 1)
    ON CONFLICT (api_key_id, day)
    DO UPDATE SET request_count = public.api_usage.request_count + 1
    WHERE public.api_usage.request_count < v_sub.api_daily_quota
    RETURNING request_count INTO v_count;

    IF v_count IS NULL THEN
        RETURN jsonb_build_object(
            'valid', false,
            'reason', 'DAILY_QUOTA_EXCEEDED',
            'daily_quota', v_sub.api_daily_quota
        );
    END IF;

    UPDATE public.api_keys
    SET last_used_at = now()
    WHERE id = v_key.id;

    RETURN jsonb_build_object(
        'valid', true,
        'key_id', v_key.id,
        'user_id', v_key.user_id,
        'plan_id', v_sub.plan_id,
        'daily_quota', v_sub.api_daily_quota,
        'request_count', v_count
    );
END;
$$;

REVOKE ALL ON FUNCTION public.consume_api_key(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_api_key(TEXT) TO service_role;

-- ----------------------------------------------------------------------------
-- 4. AI Validation Pipeline on public.sightings & Audit Log
-- ----------------------------------------------------------------------------
ALTER TABLE public.sightings
    ADD COLUMN IF NOT EXISTS validation_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (validation_status IN ('pending', 'approved', 'flagged', 'rejected')),
    ADD COLUMN IF NOT EXISTS ai_confidence NUMERIC(4,3)
        CHECK (ai_confidence IS NULL OR (ai_confidence >= 0 AND ai_confidence <= 1)),
    ADD COLUMN IF NOT EXISTS validated_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'mobile'
        CHECK (source IN ('mobile', 'pwa', 'api', 'seed'));

-- Prevent non-privileged roles from forging AI validation fields directly
CREATE OR REPLACE FUNCTION private.protect_sighting_validation_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_jwt_role TEXT;
BEGIN
    v_jwt_role := COALESCE(
        auth.jwt() ->> 'role',
        current_setting('request.jwt.claim.role', true),
        ''
    );

    IF v_jwt_role IS DISTINCT FROM 'service_role'
       AND current_user NOT IN ('postgres', 'supabase_admin') THEN
        IF TG_OP = 'INSERT' THEN
            NEW.validation_status := 'pending';
            NEW.ai_confidence := NULL;
            NEW.validated_at := NULL;
            IF NEW.source NOT IN ('mobile', 'pwa') THEN
                NEW.source := 'mobile';
            END IF;
        ELSIF TG_OP = 'UPDATE' THEN
            IF NEW.bird_id IS DISTINCT FROM OLD.bird_id
               OR NEW.photo_url IS DISTINCT FROM OLD.photo_url THEN
                NEW.validation_status := 'pending';
                NEW.ai_confidence := NULL;
                NEW.validated_at := NULL;
            ELSE
                NEW.validation_status := OLD.validation_status;
                NEW.ai_confidence := OLD.ai_confidence;
                NEW.validated_at := OLD.validated_at;
            END IF;
            NEW.source := OLD.source;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.protect_sighting_validation_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_protect_sighting_validation_fields ON public.sightings;
CREATE TRIGGER trg_protect_sighting_validation_fields
    BEFORE INSERT OR UPDATE ON public.sightings
    FOR EACH ROW
    EXECUTE FUNCTION private.protect_sighting_validation_fields();

-- Performance & FK indexes for sightings, comments, reactions
CREATE INDEX IF NOT EXISTS idx_sightings_bird_id
    ON public.sightings (bird_id);
CREATE INDEX IF NOT EXISTS idx_sightings_bird_date
    ON public.sightings (bird_id, sighting_date DESC);
CREATE INDEX IF NOT EXISTS idx_sightings_validation_date
    ON public.sightings (validation_status, sighting_date DESC);
CREATE INDEX IF NOT EXISTS idx_sightings_validation_pending
    ON public.sightings (created_at ASC)
    WHERE validation_status = 'pending';
CREATE INDEX IF NOT EXISTS idx_sightings_geo_approved
    ON public.sightings (latitude, longitude)
    WHERE validation_status = 'approved'
      AND is_location_private = false
      AND latitude IS NOT NULL
      AND longitude IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_comments_sighting_id
    ON public.comments (sighting_id);
CREATE INDEX IF NOT EXISTS idx_reactions_sighting_id
    ON public.reactions (sighting_id);

CREATE TABLE IF NOT EXISTS public.sighting_validations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sighting_id UUID NOT NULL REFERENCES public.sightings(id) ON DELETE CASCADE,
    model_version TEXT NOT NULL,
    species_score NUMERIC(4,3),
    anomaly_score NUMERIC(4,3),
    text_score NUMERIC(4,3),
    verdict TEXT NOT NULL CHECK (verdict IN ('approved', 'flagged', 'rejected')),
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    reviewed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
    review_notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sighting_validations_sighting_id
    ON public.sighting_validations (sighting_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sighting_validations_reviewed_by
    ON public.sighting_validations (reviewed_by)
    WHERE reviewed_by IS NOT NULL;

ALTER TABLE public.sighting_validations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "sighting_validations_select_owner_or_mod" ON public.sighting_validations;
CREATE POLICY "sighting_validations_select_owner_or_mod"
    ON public.sighting_validations
    FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.sightings s
            WHERE s.id = sighting_validations.sighting_id
              AND s.user_id = (SELECT auth.uid())
        )
        OR EXISTS (
            SELECT 1
            FROM public.users u
            WHERE u.id = (SELECT auth.uid())
              AND u.user_level IN ('admin', 'moderator')
        )
    );

REVOKE ALL ON TABLE public.sighting_validations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.sighting_validations TO authenticated;
GRANT ALL ON TABLE public.sighting_validations TO service_role;

CREATE TABLE IF NOT EXISTS public.service_heartbeats (
    service_name TEXT PRIMARY KEY,
    status TEXT NOT NULL DEFAULT 'healthy',
    model_version TEXT,
    processed_count BIGINT NOT NULL DEFAULT 0,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.service_heartbeats ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.service_heartbeats FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.service_heartbeats TO service_role;

-- ----------------------------------------------------------------------------
-- 5. Enriched Catalog Columns on public.birds
-- ----------------------------------------------------------------------------
ALTER TABLE public.birds
    ADD COLUMN IF NOT EXISTS inat_taxon_id INTEGER,
    ADD COLUMN IF NOT EXISTS image_url TEXT,
    ADD COLUMN IF NOT EXISTS family_name TEXT,
    ADD COLUMN IF NOT EXISTS conservation_status TEXT;

-- ----------------------------------------------------------------------------
-- 6. RLS Hardening on public.sightings & public.push_subscriptions
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Allow backend anon insert sightings" ON public.sightings;
DROP POLICY IF EXISTS "Allow backend anon delete sightings" ON public.sightings;
DROP POLICY IF EXISTS "Users can delete own sightings" ON public.sightings;
DROP POLICY IF EXISTS "Permitir creación a usuarios autenticados" ON public.sightings;

REVOKE INSERT, UPDATE, DELETE ON TABLE public.sightings FROM anon;

-- Migrate push_subscriptions.user_id from TEXT to UUID FK (table currently has 0 rows; clean invalid rows defensively)
DROP POLICY IF EXISTS "Allow backend access to push_subscriptions" ON public.push_subscriptions;
REVOKE ALL ON TABLE public.push_subscriptions FROM PUBLIC, anon, authenticated;

DELETE FROM public.push_subscriptions
WHERE user_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   OR NOT EXISTS (
       SELECT 1 FROM public.users u WHERE u.id::text = public.push_subscriptions.user_id::text
   );

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'push_subscriptions'
          AND column_name = 'user_id'
          AND data_type <> 'uuid'
    ) THEN
        ALTER TABLE public.push_subscriptions
            ALTER COLUMN user_id TYPE UUID USING user_id::uuid;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.push_subscriptions'::regclass
          AND conname = 'push_subscriptions_user_id_fkey'
    ) THEN
        ALTER TABLE public.push_subscriptions
            ADD CONSTRAINT push_subscriptions_user_id_fkey
            FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_id
    ON public.push_subscriptions (user_id);

DROP POLICY IF EXISTS "push_subscriptions_select_own" ON public.push_subscriptions;
DROP POLICY IF EXISTS "push_subscriptions_insert_own" ON public.push_subscriptions;
DROP POLICY IF EXISTS "push_subscriptions_update_own" ON public.push_subscriptions;
DROP POLICY IF EXISTS "push_subscriptions_delete_own" ON public.push_subscriptions;

CREATE POLICY "push_subscriptions_select_own"
    ON public.push_subscriptions FOR SELECT TO authenticated
    USING ((SELECT auth.uid()) = user_id);

CREATE POLICY "push_subscriptions_insert_own"
    ON public.push_subscriptions FOR INSERT TO authenticated
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "push_subscriptions_update_own"
    ON public.push_subscriptions FOR UPDATE TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "push_subscriptions_delete_own"
    ON public.push_subscriptions FOR DELETE TO authenticated
    USING ((SELECT auth.uid()) = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.push_subscriptions TO authenticated;
GRANT ALL ON TABLE public.push_subscriptions TO service_role;

-- ----------------------------------------------------------------------------
-- 7. Ornithological Analytics Engine over public.sightings
-- ----------------------------------------------------------------------------
-- Base DRY filter: only AI-approved sightings, masking private coordinates
CREATE OR REPLACE FUNCTION analytics.clean_sightings(
    p_from TIMESTAMPTZ DEFAULT '1970-01-01'::timestamptz,
    p_to TIMESTAMPTZ DEFAULT '2100-01-01'::timestamptz,
    p_bird UUID DEFAULT NULL,
    p_bbox NUMERIC[] DEFAULT NULL
)
RETURNS TABLE (
    id UUID,
    bird_id UUID,
    user_id UUID,
    sighting_date TIMESTAMPTZ,
    lat NUMERIC,
    lon NUMERIC,
    ai_confidence NUMERIC,
    source TEXT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    SELECT
        s.id,
        s.bird_id,
        s.user_id,
        s.sighting_date,
        CASE WHEN s.is_location_private THEN NULL ELSE s.latitude END AS lat,
        CASE WHEN s.is_location_private THEN NULL ELSE s.longitude END AS lon,
        s.ai_confidence,
        s.source
    FROM public.sightings s
    WHERE s.validation_status = 'approved'
      AND s.sighting_date >= COALESCE(p_from, '1970-01-01'::timestamptz)
      AND s.sighting_date <= COALESCE(p_to, '2100-01-01'::timestamptz)
      AND (p_bird IS NULL OR s.bird_id = p_bird)
      AND (
          p_bbox IS NULL
          OR array_length(p_bbox, 1) < 4
          OR (
              s.is_location_private = false
              AND s.longitude BETWEEN p_bbox[1] AND p_bbox[3]
              AND s.latitude  BETWEEN p_bbox[2] AND p_bbox[4]
          )
      );
$$;

REVOKE ALL ON FUNCTION analytics.clean_sightings(TIMESTAMPTZ, TIMESTAMPTZ, UUID, NUMERIC[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION analytics.clean_sightings(TIMESTAMPTZ, TIMESTAMPTZ, UUID, NUMERIC[]) TO service_role;

-- 7.1 Basic Summary Stats (Free + Premium)
CREATE OR REPLACE FUNCTION public.analytics_basic_stats(
    p_from TIMESTAMPTZ DEFAULT '1970-01-01'::timestamptz,
    p_to TIMESTAMPTZ DEFAULT '2100-01-01'::timestamptz
)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    WITH cs AS (
        SELECT * FROM analytics.clean_sightings(p_from, p_to, NULL, NULL)
    )
    SELECT jsonb_build_object(
        'total_sightings', COUNT(*)::int,
        'unique_species', COUNT(DISTINCT bird_id)::int,
        'catalog_species', (SELECT COUNT(*)::int FROM public.birds),
        'active_observers', COUNT(DISTINCT user_id)::int,
        'sightings_last_30d', COUNT(*) FILTER (WHERE sighting_date >= now() - interval '30 days')::int,
        'avg_ai_confidence', ROUND(COALESCE(AVG(ai_confidence), 0), 3)
    )
    FROM cs;
$$;

-- 7.2 Top Observed Species (Free top 5 / Premium full)
CREATE OR REPLACE FUNCTION public.analytics_top_species(
    p_limit INTEGER DEFAULT 5,
    p_from TIMESTAMPTZ DEFAULT '1970-01-01'::timestamptz,
    p_to TIMESTAMPTZ DEFAULT '2100-01-01'::timestamptz,
    p_bbox NUMERIC[] DEFAULT NULL
)
RETURNS TABLE (
    bird_id UUID,
    common_name TEXT,
    scientific_name TEXT,
    image_url TEXT,
    season TEXT,
    sighting_count BIGINT,
    observer_count BIGINT,
    share_pct NUMERIC,
    last_seen_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    WITH cs AS (
        SELECT * FROM analytics.clean_sightings(p_from, p_to, NULL, p_bbox)
    ),
    tot AS (
        SELECT GREATEST(COUNT(*), 1)::numeric AS n FROM cs
    )
    SELECT
        b.id AS bird_id,
        b.common_name,
        b.scientific_name,
        b.image_url,
        b.season,
        COUNT(cs.id) AS sighting_count,
        COUNT(DISTINCT cs.user_id) AS observer_count,
        ROUND((COUNT(cs.id)::numeric * 100.0) / (SELECT n FROM tot), 2) AS share_pct,
        MAX(cs.sighting_date) AS last_seen_at
    FROM cs
    JOIN public.birds b ON b.id = cs.bird_id
    GROUP BY b.id, b.common_name, b.scientific_name, b.image_url, b.season
    ORDER BY sighting_count DESC, b.common_name ASC
    LIMIT GREATEST(COALESCE(p_limit, 5), 1);
$$;

-- 7.3 Daily Activity Series (Free + Premium)
CREATE OR REPLACE FUNCTION public.analytics_daily_activity(
    p_days INTEGER DEFAULT 30
)
RETURNS TABLE (
    day DATE,
    sighting_count BIGINT,
    species_count BIGINT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    WITH bounds AS (
        SELECT
            (CURRENT_DATE - (GREATEST(LEAST(COALESCE(p_days, 30), 365), 1) - 1))::date AS start_day,
            CURRENT_DATE AS end_day
    ),
    days AS (
        SELECT generate_series(start_day, end_day, interval '1 day')::date AS d
        FROM bounds
    ),
    cs AS (
        SELECT
            (sighting_date AT TIME ZONE 'America/Mazatlan')::date AS obs_day,
            bird_id
        FROM analytics.clean_sightings(
            ((SELECT start_day FROM bounds)::timestamptz - interval '1 day'),
            now() + interval '1 day',
            NULL,
            NULL
        )
    )
    SELECT
        days.d AS day,
        COUNT(cs.bird_id) AS sighting_count,
        COUNT(DISTINCT cs.bird_id) AS species_count
    FROM days
    LEFT JOIN cs ON cs.obs_day = days.d
    GROUP BY days.d
    ORDER BY days.d ASC;
$$;

-- 7.4 Geo Sightings Map (Free rounded ~1 km / Premium exact)
CREATE OR REPLACE FUNCTION public.analytics_sightings_geo(
    p_precision INTEGER DEFAULT 2,
    p_from TIMESTAMPTZ DEFAULT '1970-01-01'::timestamptz,
    p_to TIMESTAMPTZ DEFAULT '2100-01-01'::timestamptz,
    p_bird UUID DEFAULT NULL,
    p_bbox NUMERIC[] DEFAULT NULL,
    p_limit INTEGER DEFAULT 500
)
RETURNS TABLE (
    sighting_id UUID,
    bird_id UUID,
    common_name TEXT,
    scientific_name TEXT,
    lat NUMERIC,
    lon NUMERIC,
    sighting_date TIMESTAMPTZ,
    ai_confidence NUMERIC
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    SELECT
        cs.id AS sighting_id,
        cs.bird_id,
        b.common_name,
        b.scientific_name,
        ROUND(cs.lat, LEAST(GREATEST(COALESCE(p_precision, 2), 1), 6)) AS lat,
        ROUND(cs.lon, LEAST(GREATEST(COALESCE(p_precision, 2), 1), 6)) AS lon,
        cs.sighting_date,
        cs.ai_confidence
    FROM analytics.clean_sightings(p_from, p_to, p_bird, p_bbox) cs
    JOIN public.birds b ON b.id = cs.bird_id
    WHERE cs.lat IS NOT NULL AND cs.lon IS NOT NULL
    ORDER BY cs.sighting_date DESC
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 500), 1), 2000);
$$;

-- 7.5 Species Time Series (Premium)
CREATE OR REPLACE FUNCTION public.analytics_species_timeseries(
    p_bird UUID DEFAULT NULL,
    p_from TIMESTAMPTZ DEFAULT (now() - interval '365 days'),
    p_to TIMESTAMPTZ DEFAULT now(),
    p_granularity TEXT DEFAULT 'month'
)
RETURNS TABLE (
    period_start DATE,
    sighting_count BIGINT,
    observer_count BIGINT,
    species_count BIGINT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    WITH cs AS (
        SELECT
            date_trunc(
                CASE WHEN p_granularity IN ('day', 'week', 'month') THEN p_granularity ELSE 'month' END,
                sighting_date AT TIME ZONE 'America/Mazatlan'
            )::date AS bucket,
            id,
            user_id,
            bird_id
        FROM analytics.clean_sightings(p_from, p_to, p_bird, NULL)
    )
    SELECT
        bucket AS period_start,
        COUNT(id) AS sighting_count,
        COUNT(DISTINCT user_id) AS observer_count,
        COUNT(DISTINCT bird_id) AS species_count
    FROM cs
    GROUP BY bucket
    ORDER BY bucket ASC;
$$;

-- 7.6 Seasonality Matrix: Month x Species (Premium)
CREATE OR REPLACE FUNCTION public.analytics_seasonality(
    p_from TIMESTAMPTZ DEFAULT '1970-01-01'::timestamptz,
    p_to TIMESTAMPTZ DEFAULT '2100-01-01'::timestamptz
)
RETURNS TABLE (
    bird_id UUID,
    common_name TEXT,
    scientific_name TEXT,
    month_num INTEGER,
    sighting_count BIGINT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    SELECT
        b.id AS bird_id,
        b.common_name,
        b.scientific_name,
        EXTRACT(MONTH FROM (cs.sighting_date AT TIME ZONE 'America/Mazatlan'))::int AS month_num,
        COUNT(cs.id) AS sighting_count
    FROM analytics.clean_sightings(p_from, p_to, NULL, NULL) cs
    JOIN public.birds b ON b.id = cs.bird_id
    GROUP BY b.id, b.common_name, b.scientific_name, month_num
    ORDER BY b.common_name ASC, month_num ASC;
$$;

-- 7.7 Hourly Activity Pattern (Premium)
CREATE OR REPLACE FUNCTION public.analytics_hourly_pattern(
    p_from TIMESTAMPTZ DEFAULT '1970-01-01'::timestamptz,
    p_to TIMESTAMPTZ DEFAULT '2100-01-01'::timestamptz,
    p_bird UUID DEFAULT NULL
)
RETURNS TABLE (
    hour_of_day INTEGER,
    sighting_count BIGINT,
    species_count BIGINT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    WITH hours AS (
        SELECT generate_series(0, 23) AS h
    ),
    cs AS (
        SELECT
            EXTRACT(HOUR FROM (sighting_date AT TIME ZONE 'America/Mazatlan'))::int AS obs_hour,
            id,
            bird_id
        FROM analytics.clean_sightings(p_from, p_to, p_bird, NULL)
    )
    SELECT
        hours.h AS hour_of_day,
        COUNT(cs.id) AS sighting_count,
        COUNT(DISTINCT cs.bird_id) AS species_count
    FROM hours
    LEFT JOIN cs ON cs.obs_hour = hours.h
    GROUP BY hours.h
    ORDER BY hours.h ASC;
$$;

-- 7.8 Spatial Density Grid / Heatmap (Premium)
CREATE OR REPLACE FUNCTION public.analytics_geo_density(
    p_cell_size NUMERIC DEFAULT 0.1,
    p_from TIMESTAMPTZ DEFAULT '1970-01-01'::timestamptz,
    p_to TIMESTAMPTZ DEFAULT '2100-01-01'::timestamptz,
    p_bird UUID DEFAULT NULL
)
RETURNS TABLE (
    cell_lat NUMERIC,
    cell_lon NUMERIC,
    sighting_count BIGINT,
    species_richness BIGINT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    WITH step AS (
        SELECT GREATEST(COALESCE(p_cell_size, 0.1), 0.01) AS sz
    ),
    cs AS (
        SELECT *
        FROM analytics.clean_sightings(p_from, p_to, p_bird, NULL)
        WHERE lat IS NOT NULL AND lon IS NOT NULL
    )
    SELECT
        ROUND((FLOOR(cs.lat / (SELECT sz FROM step)) + 0.5) * (SELECT sz FROM step), 4) AS cell_lat,
        ROUND((FLOOR(cs.lon / (SELECT sz FROM step)) + 0.5) * (SELECT sz FROM step), 4) AS cell_lon,
        COUNT(cs.id) AS sighting_count,
        COUNT(DISTINCT cs.bird_id) AS species_richness
    FROM cs
    GROUP BY 1, 2
    ORDER BY sighting_count DESC;
$$;

-- 7.9 Ecological Diversity Indices: Richness, Shannon H', Simpson 1-D, Pielou J' (Premium)
CREATE OR REPLACE FUNCTION public.analytics_diversity_index(
    p_from TIMESTAMPTZ DEFAULT '1970-01-01'::timestamptz,
    p_to TIMESTAMPTZ DEFAULT '2100-01-01'::timestamptz,
    p_bbox NUMERIC[] DEFAULT NULL
)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    WITH cs AS (
        SELECT * FROM analytics.clean_sightings(p_from, p_to, NULL, p_bbox)
    ),
    counts AS (
        SELECT bird_id, COUNT(*)::numeric AS n_i
        FROM cs
        GROUP BY bird_id
    ),
    totals AS (
        SELECT
            COALESCE(SUM(n_i), 0) AS total_n,
            COUNT(*)::int AS richness
        FROM counts
    ),
    props AS (
        SELECT
            c.bird_id,
            c.n_i,
            CASE WHEN t.total_n > 0 THEN c.n_i / t.total_n ELSE 0 END AS p_i
        FROM counts c
        CROSS JOIN totals t
    ),
    indices AS (
        SELECT
            t.richness,
            t.total_n::int AS total_sightings,
            ROUND(COALESCE(-SUM(CASE WHEN p.p_i > 0 THEN p.p_i * LN(p.p_i) ELSE 0 END), 0)::numeric, 4) AS shannon_h,
            ROUND(COALESCE(1 - SUM(p.p_i * p.p_i), 0)::numeric, 4) AS simpson_1_minus_d
        FROM totals t
        LEFT JOIN props p ON true
        GROUP BY t.richness, t.total_n
    ),
    zones AS (
        SELECT
            ROUND(FLOOR(lat / 0.5) * 0.5, 2) AS zone_lat,
            ROUND(FLOOR(lon / 0.5) * 0.5, 2) AS zone_lon,
            COUNT(*)::int AS sightings,
            COUNT(DISTINCT bird_id)::int AS species_richness
        FROM cs
        WHERE lat IS NOT NULL AND lon IS NOT NULL
        GROUP BY 1, 2
        ORDER BY species_richness DESC, sightings DESC
        LIMIT 10
    )
    SELECT jsonb_build_object(
        'species_richness', i.richness,
        'total_sightings', i.total_sightings,
        'shannon_wiener_h', i.shannon_h,
        'simpson_diversity', i.simpson_1_minus_d,
        'pielou_evenness', CASE
            WHEN i.richness > 1 THEN ROUND((i.shannon_h / LN(i.richness))::numeric, 4)
            ELSE 0
        END,
        'top_zones', COALESCE((SELECT jsonb_agg(row_to_json(z)) FROM zones z), '[]'::jsonb)
    )
    FROM indices i;
$$;

-- 7.10 Rare Species & First Sightings of Period (Premium)
CREATE OR REPLACE FUNCTION public.analytics_rare_and_first_sightings(
    p_from TIMESTAMPTZ DEFAULT '1970-01-01'::timestamptz,
    p_to TIMESTAMPTZ DEFAULT '2100-01-01'::timestamptz,
    p_limit INTEGER DEFAULT 8
)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    WITH cs AS (
        SELECT * FROM analytics.clean_sightings(p_from, p_to, NULL, NULL)
    ),
    rare AS (
        SELECT
            b.id AS bird_id,
            b.common_name,
            b.scientific_name,
            b.season,
            COUNT(cs.id)::int AS sighting_count,
            MAX(cs.sighting_date) AS last_seen_at
        FROM cs
        JOIN public.birds b ON b.id = cs.bird_id
        GROUP BY b.id, b.common_name, b.scientific_name, b.season
        ORDER BY sighting_count ASC, last_seen_at DESC
        LIMIT GREATEST(COALESCE(p_limit, 8), 1)
    ),
    firsts AS (
        SELECT DISTINCT ON (cs.bird_id)
            b.id AS bird_id,
            b.common_name,
            b.scientific_name,
            cs.sighting_date AS first_seen_at,
            u.username AS observer_username
        FROM cs
        JOIN public.birds b ON b.id = cs.bird_id
        JOIN public.users u ON u.id = cs.user_id
        ORDER BY cs.bird_id, cs.sighting_date ASC
    ),
    ordered_firsts AS (
        SELECT * FROM firsts
        ORDER BY first_seen_at DESC
        LIMIT GREATEST(COALESCE(p_limit, 8), 1)
    )
    SELECT jsonb_build_object(
        'rare_species', COALESCE((SELECT jsonb_agg(row_to_json(r)) FROM rare r), '[]'::jsonb),
        'first_sightings', COALESCE((SELECT jsonb_agg(row_to_json(f)) FROM ordered_firsts f), '[]'::jsonb)
    );
$$;

-- 7.11 Observer Ranking & Community Engagement (Premium)
CREATE OR REPLACE FUNCTION public.analytics_observer_engagement(
    p_from TIMESTAMPTZ DEFAULT '1970-01-01'::timestamptz,
    p_to TIMESTAMPTZ DEFAULT '2100-01-01'::timestamptz,
    p_limit INTEGER DEFAULT 10
)
RETURNS TABLE (
    user_id UUID,
    username TEXT,
    fullname TEXT,
    user_level TEXT,
    is_verified BOOLEAN,
    approved_sightings BIGINT,
    unique_species BIGINT,
    reactions_received BIGINT,
    comments_received BIGINT,
    engagement_per_sighting NUMERIC
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    WITH cs AS (
        SELECT * FROM analytics.clean_sightings(p_from, p_to, NULL, NULL)
    ),
    rx AS (
        SELECT sighting_id, COUNT(*) AS cnt
        FROM public.reactions
        GROUP BY sighting_id
    ),
    cm AS (
        SELECT sighting_id, COUNT(*) AS cnt
        FROM public.comments
        GROUP BY sighting_id
    )
    SELECT
        u.id AS user_id,
        u.username,
        u.fullname,
        u.user_level,
        u.is_verified,
        COUNT(cs.id) AS approved_sightings,
        COUNT(DISTINCT cs.bird_id) AS unique_species,
        COALESCE(SUM(rx.cnt), 0)::bigint AS reactions_received,
        COALESCE(SUM(cm.cnt), 0)::bigint AS comments_received,
        ROUND(
            (COALESCE(SUM(rx.cnt), 0) + COALESCE(SUM(cm.cnt), 0))::numeric
            / GREATEST(COUNT(cs.id), 1),
            2
        ) AS engagement_per_sighting
    FROM cs
    JOIN public.users u ON u.id = cs.user_id
    LEFT JOIN rx ON rx.sighting_id = cs.id
    LEFT JOIN cm ON cm.sighting_id = cs.id
    GROUP BY u.id, u.username, u.fullname, u.user_level, u.is_verified
    ORDER BY approved_sightings DESC, unique_species DESC, engagement_per_sighting DESC
    LIMIT GREATEST(COALESCE(p_limit, 10), 1);
$$;

-- 7.12 AI Validation Data Quality Breakdown (Premium + Admin)
CREATE OR REPLACE FUNCTION public.analytics_validation_quality(
    p_from TIMESTAMPTZ DEFAULT '1970-01-01'::timestamptz,
    p_to TIMESTAMPTZ DEFAULT '2100-01-01'::timestamptz
)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    WITH filtered AS (
        SELECT *
        FROM public.sightings s
        WHERE s.sighting_date >= COALESCE(p_from, '1970-01-01'::timestamptz)
          AND s.sighting_date <= COALESCE(p_to, '2100-01-01'::timestamptz)
    ),
    by_status AS (
        SELECT validation_status, COUNT(*)::int AS cnt
        FROM filtered
        GROUP BY validation_status
    ),
    by_source AS (
        SELECT source, COUNT(*)::int AS cnt
        FROM filtered
        GROUP BY source
    )
    SELECT jsonb_build_object(
        'total_evaluated_pool', (SELECT COUNT(*)::int FROM filtered),
        'approved', COALESCE((SELECT cnt FROM by_status WHERE validation_status = 'approved'), 0),
        'flagged', COALESCE((SELECT cnt FROM by_status WHERE validation_status = 'flagged'), 0),
        'rejected', COALESCE((SELECT cnt FROM by_status WHERE validation_status = 'rejected'), 0),
        'pending', COALESCE((SELECT cnt FROM by_status WHERE validation_status = 'pending'), 0),
        'avg_confidence', (SELECT ROUND(COALESCE(AVG(ai_confidence), 0), 3) FROM filtered WHERE ai_confidence IS NOT NULL),
        'by_source', COALESCE((SELECT jsonb_object_agg(source, cnt) FROM by_source), '{}'::jsonb)
    );
$$;

-- 7.13 Shared Species x Zone x Month Frequency (used by Analytics & AI Anomaly Detector)
CREATE OR REPLACE FUNCTION public.analytics_species_zone_frequency()
RETURNS TABLE (
    bird_id UUID,
    scientific_name TEXT,
    month_num INTEGER,
    lat_bucket NUMERIC,
    lon_bucket NUMERIC,
    sighting_count BIGINT,
    species_total BIGINT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    WITH cs AS (
        SELECT *
        FROM analytics.clean_sightings('1970-01-01'::timestamptz, '2100-01-01'::timestamptz, NULL, NULL)
        WHERE lat IS NOT NULL AND lon IS NOT NULL
    ),
    sp_tot AS (
        SELECT bird_id, COUNT(*) AS tot
        FROM cs
        GROUP BY bird_id
    )
    SELECT
        cs.bird_id,
        b.scientific_name,
        EXTRACT(MONTH FROM (cs.sighting_date AT TIME ZONE 'America/Mazatlan'))::int AS month_num,
        ROUND(FLOOR(cs.lat / 0.5) * 0.5, 2) AS lat_bucket,
        ROUND(FLOOR(cs.lon / 0.5) * 0.5, 2) AS lon_bucket,
        COUNT(cs.id) AS sighting_count,
        st.tot AS species_total
    FROM cs
    JOIN public.birds b ON b.id = cs.bird_id
    JOIN sp_tot st ON st.bird_id = cs.bird_id
    GROUP BY cs.bird_id, b.scientific_name, month_num, lat_bucket, lon_bucket, st.tot;
$$;

-- Lock down all public.analytics_* entrypoints strictly to service_role
REVOKE ALL ON FUNCTION public.analytics_basic_stats(TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.analytics_top_species(INTEGER, TIMESTAMPTZ, TIMESTAMPTZ, NUMERIC[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.analytics_daily_activity(INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.analytics_sightings_geo(INTEGER, TIMESTAMPTZ, TIMESTAMPTZ, UUID, NUMERIC[], INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.analytics_species_timeseries(UUID, TIMESTAMPTZ, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.analytics_seasonality(TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.analytics_hourly_pattern(TIMESTAMPTZ, TIMESTAMPTZ, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.analytics_geo_density(NUMERIC, TIMESTAMPTZ, TIMESTAMPTZ, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.analytics_diversity_index(TIMESTAMPTZ, TIMESTAMPTZ, NUMERIC[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.analytics_rare_and_first_sightings(TIMESTAMPTZ, TIMESTAMPTZ, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.analytics_observer_engagement(TIMESTAMPTZ, TIMESTAMPTZ, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.analytics_validation_quality(TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.analytics_species_zone_frequency() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.analytics_basic_stats(TIMESTAMPTZ, TIMESTAMPTZ) TO service_role;
GRANT EXECUTE ON FUNCTION public.analytics_top_species(INTEGER, TIMESTAMPTZ, TIMESTAMPTZ, NUMERIC[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.analytics_daily_activity(INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.analytics_sightings_geo(INTEGER, TIMESTAMPTZ, TIMESTAMPTZ, UUID, NUMERIC[], INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.analytics_species_timeseries(UUID, TIMESTAMPTZ, TIMESTAMPTZ, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.analytics_seasonality(TIMESTAMPTZ, TIMESTAMPTZ) TO service_role;
GRANT EXECUTE ON FUNCTION public.analytics_hourly_pattern(TIMESTAMPTZ, TIMESTAMPTZ, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.analytics_geo_density(NUMERIC, TIMESTAMPTZ, TIMESTAMPTZ, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.analytics_diversity_index(TIMESTAMPTZ, TIMESTAMPTZ, NUMERIC[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.analytics_rare_and_first_sightings(TIMESTAMPTZ, TIMESTAMPTZ, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.analytics_observer_engagement(TIMESTAMPTZ, TIMESTAMPTZ, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.analytics_validation_quality(TIMESTAMPTZ, TIMESTAMPTZ) TO service_role;
GRANT EXECUTE ON FUNCTION public.analytics_species_zone_frequency() TO service_role;

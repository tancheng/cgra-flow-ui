-- Visitor analytics table (stores hashed visitor fingerprint + coarse city/country coordinates; never raw IP)
CREATE TABLE IF NOT EXISTS public.site_visits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visitor_hash TEXT NOT NULL CHECK (char_length(visitor_hash) BETWEEN 16 AND 128),
  country TEXT CHECK (country IS NULL OR char_length(country) <= 8),
  region TEXT CHECK (region IS NULL OR char_length(region) <= 64),
  city TEXT CHECK (city IS NULL OR char_length(city) <= 128),
  latitude DOUBLE PRECISION CHECK (latitude IS NULL OR (latitude >= -90 AND latitude <= 90)),
  longitude DOUBLE PRECISION CHECK (longitude IS NULL OR (longitude >= -180 AND longitude <= 180)),
  path TEXT CHECK (path IS NULL OR char_length(path) <= 256),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_site_visits_created_at ON public.site_visits (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_site_visits_country ON public.site_visits (country);

ALTER TABLE public.site_visits ENABLE ROW LEVEL SECURITY;

-- Allow serverless endpoint (using anon or service role key) to insert validated visit rows;
-- disallow direct raw row SELECT so visitor_hash is never exposed to clients.
DROP POLICY IF EXISTS "Allow validated visit inserts" ON public.site_visits;
CREATE POLICY "Allow validated visit inserts"
  ON public.site_visits
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    char_length(visitor_hash) BETWEEN 16 AND 128
    AND (latitude IS NULL OR (latitude >= -90 AND latitude <= 90))
    AND (longitude IS NULL OR (longitude >= -180 AND longitude <= 180))
  );

-- Server-side aggregation RPC for the Stats tab (never returns visitor_hash)
CREATE OR REPLACE FUNCTION public.get_visitor_stats()
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH totals AS (
    SELECT
      COUNT(*)::BIGINT AS total_visits,
      COUNT(DISTINCT visitor_hash)::BIGINT AS unique_visitors,
      COUNT(DISTINCT NULLIF(country, ''))::BIGINT AS countries_count
    FROM public.site_visits
  ),
  locs AS (
    SELECT
      COALESCE(NULLIF(country, ''), 'Unknown') AS country,
      COALESCE(NULLIF(city, ''), '') AS city,
      ROUND(latitude::NUMERIC, 2)::DOUBLE PRECISION AS latitude,
      ROUND(longitude::NUMERIC, 2)::DOUBLE PRECISION AS longitude,
      COUNT(*)::BIGINT AS visits,
      MAX(created_at) AS last_seen
    FROM public.site_visits
    WHERE latitude IS NOT NULL AND longitude IS NOT NULL
    GROUP BY 1, 2, 3, 4
    ORDER BY visits DESC, last_seen DESC
    LIMIT 300
  ),
  countries AS (
    SELECT
      COALESCE(NULLIF(country, ''), 'Unknown') AS country,
      COUNT(*)::BIGINT AS visits,
      COUNT(DISTINCT visitor_hash)::BIGINT AS unique_visitors
    FROM public.site_visits
    GROUP BY 1
    ORDER BY visits DESC
    LIMIT 15
  ),
  recent AS (
    SELECT
      COALESCE(NULLIF(country, ''), 'Unknown') AS country,
      COALESCE(NULLIF(city, ''), '') AS city,
      COALESCE(NULLIF(region, ''), '') AS region,
      created_at
    FROM public.site_visits
    ORDER BY created_at DESC
    LIMIT 15
  )
  SELECT jsonb_build_object(
    'total_visits', (SELECT total_visits FROM totals),
    'unique_visitors', (SELECT unique_visitors FROM totals),
    'countries_count', (SELECT countries_count FROM totals),
    'locations', COALESCE((SELECT jsonb_agg(row_to_json(locs)) FROM locs), '[]'::jsonb),
    'top_countries', COALESCE((SELECT jsonb_agg(row_to_json(countries)) FROM countries), '[]'::jsonb),
    'recent_visits', COALESCE((SELECT jsonb_agg(row_to_json(recent)) FROM recent), '[]'::jsonb)
  );
$$;

GRANT EXECUTE ON FUNCTION public.get_visitor_stats() TO anon, authenticated;

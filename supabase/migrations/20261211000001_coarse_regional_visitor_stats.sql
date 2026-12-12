-- Keep full geolocation (city, region, latitude, longitude, created_at) stored privately in
-- public.site_visits (protected by RLS with no public SELECT policy), while get_visitor_stats()
-- aggregates coordinates into coarse 2-degree (~200-220 km) regional clusters and never exposes
-- city names, region/state names, or per-visit timestamps to clients.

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
      (ROUND(latitude::NUMERIC / 2.0) * 2.0)::DOUBLE PRECISION AS latitude,
      (ROUND(longitude::NUMERIC / 2.0) * 2.0)::DOUBLE PRECISION AS longitude,
      COUNT(*)::BIGINT AS visits
    FROM public.site_visits
    WHERE latitude IS NOT NULL AND longitude IS NOT NULL
    GROUP BY 1, 2, 3
    ORDER BY visits DESC
    LIMIT 300
  ),
  countries AS (
    SELECT
      COALESCE(NULLIF(country, ''), 'Unknown') AS country,
      COUNT(*)::BIGINT AS visits,
      COUNT(DISTINCT visitor_hash)::BIGINT AS unique_visitors
    FROM public.site_visits
    GROUP BY 1
    ORDER BY visits DESC, country ASC
    LIMIT 100
  )
  SELECT jsonb_build_object(
    'total_visits', (SELECT total_visits FROM totals),
    'unique_visitors', (SELECT unique_visitors FROM totals),
    'countries_count', (SELECT countries_count FROM totals),
    'locations', COALESCE((SELECT jsonb_agg(row_to_json(locs)) FROM locs), '[]'::jsonb),
    'top_countries', COALESCE((SELECT jsonb_agg(row_to_json(countries)) FROM countries), '[]'::jsonb)
  );
$$;

GRANT EXECUTE ON FUNCTION public.get_visitor_stats() TO anon, authenticated;

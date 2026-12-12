-- Privacy hardening for visitor analytics:
-- 1. Scrub any stored city, region, URL path, and fine-grained coordinates from existing rows.
-- 2. Update get_visitor_stats() to return ONLY aggregate country-level counts (no city, no coordinates, no per-visit timestamps).

UPDATE public.site_visits
SET
  city = NULL,
  region = NULL,
  latitude = NULL,
  longitude = NULL,
  path = NULL;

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
    'top_countries', COALESCE((SELECT jsonb_agg(row_to_json(countries)) FROM countries), '[]'::jsonb)
  );
$$;

GRANT EXECUTE ON FUNCTION public.get_visitor_stats() TO anon, authenticated;

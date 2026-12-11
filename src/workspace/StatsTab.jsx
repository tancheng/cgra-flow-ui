import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  LinearProgress,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography
} from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import PublicIcon from '@mui/icons-material/Public';
import PeopleAltIcon from '@mui/icons-material/PeopleAlt';
import VisibilityIcon from '@mui/icons-material/Visibility';
import PlaceIcon from '@mui/icons-material/Place';
import * as d3 from 'd3';
import { supabase } from '../lib/supabase';

const MAP_WIDTH = 920;
const MAP_HEIGHT = 430;

function formatCountryName(code) {
  if (!code || code === 'Unknown') return 'Unknown';
  try {
    const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
    const full = regionNames.of(code.toUpperCase());
    return full ? `${full} (${code.toUpperCase()})` : code;
  } catch {
    return code;
  }
}

function formatRelativeTime(isoString) {
  if (!isoString) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoString).getTime()) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function StatSummaryCard({ icon, label, value, accent }) {
  return (
    <Card
      sx={{
        bgcolor: 'rgba(15, 23, 42, 0.55)',
        border: '1px solid rgba(148, 163, 184, 0.18)',
        borderRadius: 2
      }}
    >
      <CardContent sx={{ display: 'flex', alignItems: 'center', gap: 2, py: 2, '&:last-child': { pb: 2 } }}>
        <Box
          sx={{
            width: 42,
            height: 42,
            borderRadius: 2,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            bgcolor: `${accent}22`,
            color: accent
          }}
        >
          {icon}
        </Box>
        <Box>
          <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
            {label}
          </Typography>
          <Typography variant="h5" sx={{ fontWeight: 700, lineHeight: 1.2 }}>
            {value}
          </Typography>
        </Box>
      </CardContent>
    </Card>
  );
}

function VisitorWorldMap({ locations, landGeo }) {
  const svgRef = useRef(null);

  useEffect(() => {
    if (!svgRef.current) return undefined;

    const svg = d3.select(svgRef.current);
    svg.selectAll('*').remove();

    const projection = d3.geoNaturalEarth1().fitExtent(
      [
        [16, 16],
        [MAP_WIDTH - 16, MAP_HEIGHT - 16]
      ],
      { type: 'Sphere' }
    );
    const geoPath = d3.geoPath(projection);
    const graticule = d3.geoGraticule10();

    // Glow filter for visitor dots
    const defs = svg.append('defs');
    const filter = defs.append('filter').attr('id', 'visitor-dot-glow');
    filter.append('feGaussianBlur').attr('stdDeviation', '2.5').attr('result', 'coloredBlur');
    const feMerge = filter.append('feMerge');
    feMerge.append('feMergeNode').attr('in', 'coloredBlur');
    feMerge.append('feMergeNode').attr('in', 'SourceGraphic');

    const rootG = svg.append('g');

    // Zoom & pan
    const zoom = d3
      .zoom()
      .scaleExtent([1, 10])
      .on('zoom', (event) => {
        rootG.attr('transform', event.transform);
      });
    svg.call(zoom);

    // Ocean sphere background
    rootG
      .append('path')
      .datum({ type: 'Sphere' })
      .attr('d', geoPath)
      .attr('fill', 'rgba(15, 23, 42, 0.75)')
      .attr('stroke', 'rgba(56, 189, 248, 0.25)')
      .attr('stroke-width', 1);

    // Lat/lon graticule grid
    rootG
      .append('path')
      .datum(graticule)
      .attr('d', geoPath)
      .attr('fill', 'none')
      .attr('stroke', 'rgba(148, 163, 184, 0.1)')
      .attr('stroke-width', 0.6);

    // Continents
    if (landGeo) {
      rootG
        .append('path')
        .datum(landGeo)
        .attr('d', geoPath)
        .attr('fill', '#1e293b')
        .attr('stroke', '#334155')
        .attr('stroke-width', 0.7);
    }

    // Tooltip
    const tooltip = d3
      .select('body')
      .append('div')
      .attr('class', 'visitor-map-tooltip')
      .style('position', 'fixed')
      .style('pointer-events', 'none')
      .style('background', 'rgba(15, 23, 42, 0.95)')
      .style('color', '#f8fafc')
      .style('border', '1px solid rgba(56, 189, 248, 0.4)')
      .style('padding', '6px 10px')
      .style('border-radius', '6px')
      .style('font-size', '12px')
      .style('box-shadow', '0 4px 14px rgba(0,0,0,0.45)')
      .style('z-index', '10010')
      .style('opacity', 0);

    const maxVisits = Math.max(1, ...locations.map((l) => Number(l.visits) || 1));
    const radiusScale = d3.scaleSqrt().domain([1, maxVisits]).range([4, 14]);

    const dotsGroup = rootG.append('g').attr('class', 'visitor-dots');

    locations.forEach((loc) => {
      const lon = Number(loc.longitude);
      const lat = Number(loc.latitude);
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;
      const projected = projection([lon, lat]);
      if (!projected) return;
      const [cx, cy] = projected;
      const r = radiusScale(Number(loc.visits) || 1);

      // Outer halo
      dotsGroup
        .append('circle')
        .attr('cx', cx)
        .attr('cy', cy)
        .attr('r', r + 3)
        .attr('fill', 'rgba(56, 189, 248, 0.22)')
        .style('pointer-events', 'none');

      // Core glowing dot
      dotsGroup
        .append('circle')
        .attr('cx', cx)
        .attr('cy', cy)
        .attr('r', r)
        .attr('fill', '#38bdf8')
        .attr('stroke', '#bae6fd')
        .attr('stroke-width', 1)
        .attr('filter', 'url(#visitor-dot-glow)')
        .style('cursor', 'pointer')
        .on('mousemove', (event) => {
          const place = [loc.city, formatCountryName(loc.country)].filter(Boolean).join(', ');
          const count = Number(loc.visits) || 1;
          tooltip
            .style('opacity', 1)
            .text(`${place} — ${count} ${count === 1 ? 'visit' : 'visits'}`)
            .style('left', `${event.clientX + 14}px`)
            .style('top', `${event.clientY + 14}px`);
        })
        .on('mouseleave', () => {
          tooltip.style('opacity', 0);
        });
    });

    return () => {
      tooltip.remove();
    };
  }, [locations, landGeo]);

  return (
    <Box
      sx={{
        width: '100%',
        borderRadius: 2,
        overflow: 'hidden',
        border: '1px solid rgba(148, 163, 184, 0.18)',
        bgcolor: 'rgba(11, 22, 36, 0.85)',
        position: 'relative'
      }}
    >
      <svg
        ref={svgRef}
        viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
        width="100%"
        style={{ display: 'block', maxHeight: 460 }}
      />
      {locations.length === 0 && (
        <Typography
          variant="caption"
          sx={{
            position: 'absolute',
            bottom: 12,
            right: 16,
            color: 'text.secondary',
            bgcolor: 'rgba(15, 23, 42, 0.8)',
            px: 1.2,
            py: 0.4,
            borderRadius: 1
          }}
        >
          Waiting for geolocation data from incoming Vercel visits…
        </Typography>
      )}
    </Box>
  );
}

StatSummaryCard.propTypes = {
  icon: PropTypes.node.isRequired,
  label: PropTypes.string.isRequired,
  value: PropTypes.string.isRequired,
  accent: PropTypes.string.isRequired
};

VisitorWorldMap.propTypes = {
  locations: PropTypes.arrayOf(
    PropTypes.shape({
      country: PropTypes.string,
      city: PropTypes.string,
      latitude: PropTypes.number,
      longitude: PropTypes.number,
      visits: PropTypes.oneOfType([PropTypes.number, PropTypes.string])
    })
  ).isRequired,
  landGeo: PropTypes.object
};

function StatsTab() {
  const [stats, setStats] = useState(null);
  const [landGeo, setLandGeo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState(null);
  const [needsMigration, setNeedsMigration] = useState(false);

  const loadStats = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    setNeedsMigration(false);

    const { data, error } = await supabase.rpc('get_visitor_stats');
    if (error) {
      const msg = error.message || '';
      if (/get_visitor_stats|site_visits|Could not find the function/i.test(msg)) {
        setNeedsMigration(true);
      } else {
        setErrorMessage(msg || 'Failed to load visitor statistics.');
      }
      setLoading(false);
      return;
    }

    setStats(data || null);
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/world-land.geojson')
      .then((r) => (r.ok ? r.json() : null))
      .then((geo) => {
        if (active && geo) setLandGeo(geo);
      })
      .catch(() => {});

    const timer = setTimeout(() => {
      loadStats();
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [loadStats]);

  const totalVisits = Number(stats?.total_visits) || 0;
  const uniqueVisitors = Number(stats?.unique_visitors) || 0;
  const countriesCount = Number(stats?.countries_count) || 0;
  const locations = useMemo(() => (Array.isArray(stats?.locations) ? stats.locations : []), [stats]);
  const topCountries = useMemo(() => (Array.isArray(stats?.top_countries) ? stats.top_countries : []), [stats]);
  const recentVisits = useMemo(() => (Array.isArray(stats?.recent_visits) ? stats.recent_visits : []), [stats]);

  return (
    <Box
      sx={{
        height: '100%',
        overflow: 'auto',
        p: 2.5,
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        gap: 2.5
      }}
    >
      {/* Header */}
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
        <Box>
          <Typography variant="h6" sx={{ fontWeight: 700 }}>
            Visitor Statistics &amp; Global Footprint
          </Typography>
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            Privacy-preserving analytics — coarse city/country coordinates from Vercel Edge headers; raw IPs are never stored.
          </Typography>
        </Box>
        <Button
          size="small"
          variant="outlined"
          onClick={loadStats}
          disabled={loading}
          startIcon={loading ? <CircularProgress size={14} color="inherit" /> : <RefreshIcon />}
        >
          Refresh
        </Button>
      </Box>

      {needsMigration && (
        <Alert severity="warning">
          The <code>site_visits</code> table and <code>get_visitor_stats()</code> RPC have not been initialized in Supabase yet. Run{' '}
          <code>supabase/migrations/20261210000001_create_site_visits_table.sql</code> in the Supabase SQL Editor, then click Refresh.
        </Alert>
      )}

      {errorMessage && <Alert severity="error">{errorMessage}</Alert>}

      {/* Summary KPI cards */}
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: 'repeat(4, 1fr)' },
          gap: 2
        }}
      >
        <StatSummaryCard
          icon={<VisibilityIcon />}
          label="Total Visits"
          value={totalVisits.toLocaleString()}
          accent="#38bdf8"
        />
        <StatSummaryCard
          icon={<PeopleAltIcon />}
          label="Unique Visitors"
          value={uniqueVisitors.toLocaleString()}
          accent="#5ad786"
        />
        <StatSummaryCard
          icon={<PublicIcon />}
          label="Countries / Regions"
          value={countriesCount.toLocaleString()}
          accent="#a78bfa"
        />
        <StatSummaryCard
          icon={<PlaceIcon />}
          label="Mapped Cities"
          value={locations.length.toLocaleString()}
          accent="#f59e0b"
        />
      </Box>

      {/* World map with visitor dots */}
      <VisitorWorldMap locations={locations} landGeo={landGeo} />

      {/* Breakdown tables */}
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
          gap: 2
        }}
      >
        {/* Top Countries */}
        <Paper
          sx={{
            p: 2,
            bgcolor: 'rgba(15, 23, 42, 0.55)',
            border: '1px solid rgba(148, 163, 184, 0.18)',
            borderRadius: 2
          }}
        >
          <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1.5 }}>
            Top Countries / Regions
          </Typography>
          {topCountries.length === 0 ? (
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              No visits recorded yet.
            </Typography>
          ) : (
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Country / Region</TableCell>
                    <TableCell align="right">Visits</TableCell>
                    <TableCell align="right">Unique</TableCell>
                    <TableCell sx={{ width: 110 }}>Share</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {topCountries.map((row) => {
                    const share = totalVisits > 0 ? Math.round((Number(row.visits) / totalVisits) * 100) : 0;
                    return (
                      <TableRow key={row.country}>
                        <TableCell>{formatCountryName(row.country)}</TableCell>
                        <TableCell align="right">{Number(row.visits).toLocaleString()}</TableCell>
                        <TableCell align="right">{Number(row.unique_visitors).toLocaleString()}</TableCell>
                        <TableCell>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <LinearProgress
                              variant="determinate"
                              value={share}
                              sx={{ flex: 1, height: 6, borderRadius: 3 }}
                            />
                            <Typography variant="caption" sx={{ minWidth: 30, textAlign: 'right' }}>
                              {share}%
                            </Typography>
                          </Box>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Paper>

        {/* Recent Visits */}
        <Paper
          sx={{
            p: 2,
            bgcolor: 'rgba(15, 23, 42, 0.55)',
            border: '1px solid rgba(148, 163, 184, 0.18)',
            borderRadius: 2
          }}
        >
          <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1.5 }}>
            Recent Visits
          </Typography>
          {recentVisits.length === 0 ? (
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              No visits recorded yet.
            </Typography>
          ) : (
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Location</TableCell>
                    <TableCell align="right">When</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {recentVisits.map((v, idx) => {
                    const place = [v.city, v.region, formatCountryName(v.country)]
                      .filter(Boolean)
                      .join(', ');
                    return (
                      <TableRow key={`${v.created_at}-${idx}`}>
                        <TableCell>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <Chip
                              size="small"
                              label={v.country || '??'}
                              variant="outlined"
                              sx={{ height: 20, fontSize: '0.7rem' }}
                            />
                            <Typography variant="body2" noWrap>
                              {place || 'Unknown'}
                            </Typography>
                          </Box>
                        </TableCell>
                        <TableCell align="right" sx={{ color: 'text.secondary', whiteSpace: 'nowrap' }}>
                          {formatRelativeTime(v.created_at)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Paper>
      </Box>
    </Box>
  );
}

export default StatsTab;

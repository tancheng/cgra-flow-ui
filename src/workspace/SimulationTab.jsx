import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Collapse,
  Divider,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Slider,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import PauseIcon from '@mui/icons-material/Pause';
import SkipNextIcon from '@mui/icons-material/SkipNext';
import SkipPreviousIcon from '@mui/icons-material/SkipPrevious';
import ReplayIcon from '@mui/icons-material/Replay';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ErrorIcon from '@mui/icons-material/Error';
import TuneIcon from '@mui/icons-material/Tune';
import SpeedIcon from '@mui/icons-material/Speed';
import {
  fetchLatestJob,
  submitSimulateJob,
  subscribeToJob,
} from './services/verificationService';

const PE_SIZE = 74;
const PE_GAP = 42;
const SVG_PAD = 36;

function TraceCanvas({ trace, cycle }) {
  const rows = trace?.rows || 4;
  const cols = trace?.columns || 4;
  const events = trace?.events || [];

  const { instByCoord, flows } = useMemo(() => {
    const instMap = new Map();
    const flowList = [];
    for (const ev of events) {
      if (ev.cycle !== cycle) continue;
      if (ev.type === 'inst') {
        const key = `${ev.x ?? 0},${ev.y ?? 0}`;
        const prev = instMap.get(key) || [];
        prev.push(ev);
        instMap.set(key, prev);
      } else if (ev.type === 'dataflow') {
        flowList.push({
          ...ev,
          srcX: Number(ev.srcX ?? 0),
          srcY: Number(ev.srcY ?? 0),
          dstX: Number(ev.dstX ?? 0),
          dstY: Number(ev.dstY ?? 0),
          data: ev.data ?? 0,
        });
      }
    }
    return { instByCoord: instMap, flows: flowList };
  }, [events, cycle]);

  const width = SVG_PAD * 2 + cols * PE_SIZE + Math.max(0, cols - 1) * PE_GAP;
  const height = SVG_PAD * 2 + rows * PE_SIZE + Math.max(0, rows - 1) * PE_GAP;

  // Map (x, y) with y=0 at bottom (standard CGRA coordinate convention)
  const centerOf = (x, y) => {
    const cx = SVG_PAD + x * (PE_SIZE + PE_GAP) + PE_SIZE / 2;
    const cy = SVG_PAD + (rows - 1 - y) * (PE_SIZE + PE_GAP) + PE_SIZE / 2;
    return { cx, cy };
  };

  return (
    <Box
      sx={{
        width: '100%',
        overflow: 'auto',
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        bgcolor: '#0b1020',
        borderRadius: 1.5,
        border: '1px solid',
        borderColor: 'divider',
        p: 1,
      }}
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', maxWidth: Math.max(460, width), height: 'auto' }}
      >
        <defs>
          <marker
            id="zeonica-arrow-true"
            markerWidth="8"
            markerHeight="8"
            refX="7"
            refY="3.5"
            orient="auto"
          >
            <polygon points="0 0, 8 3.5, 0 7" fill="#38bdf8" />
          </marker>
          <marker
            id="zeonica-arrow-false"
            markerWidth="8"
            markerHeight="8"
            refX="7"
            refY="3.5"
            orient="auto"
          >
            <polygon points="0 0, 8 3.5, 0 7" fill="#94a3b8" />
          </marker>
        </defs>

        {/* Mesh background links */}
        {Array.from({ length: rows }).map((_, y) =>
          Array.from({ length: cols }).map((__, x) => {
            const { cx, cy } = centerOf(x, y);
            const lines = [];
            if (x + 1 < cols) {
              const r = centerOf(x + 1, y);
              lines.push(
                <line
                  key={`h-${x}-${y}`}
                  x1={cx}
                  y1={cy}
                  x2={r.cx}
                  y2={r.cy}
                  stroke="#1e293b"
                  strokeWidth="2"
                />
              );
            }
            if (y + 1 < rows) {
              const u = centerOf(x, y + 1);
              lines.push(
                <line
                  key={`v-${x}-${y}`}
                  x1={cx}
                  y1={cy}
                  x2={u.cx}
                  y2={u.cy}
                  stroke="#1e293b"
                  strokeWidth="2"
                />
              );
            }
            return lines;
          })
        )}

        {/* PE tiles */}
        {Array.from({ length: rows }).map((_, y) =>
          Array.from({ length: cols }).map((__, x) => {
            const { cx, cy } = centerOf(x, y);
            const ops = instByCoord.get(`${x},${y}`) || [];
            const active = ops.length > 0;
            const anyPredTrue = ops.some((o) => o.pred);
            const fill = !active
              ? '#111827'
              : anyPredTrue
              ? '#0f2f4a'
              : '#1f2433';
            const stroke = !active
              ? '#334155'
              : anyPredTrue
              ? '#38bdf8'
              : '#94a3b8';

            return (
              <g key={`pe-${x}-${y}`}>
                <rect
                  x={cx - PE_SIZE / 2}
                  y={cy - PE_SIZE / 2}
                  width={PE_SIZE}
                  height={PE_SIZE}
                  rx={10}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={active ? 2.5 : 1.2}
                />
                <text
                  x={cx - PE_SIZE / 2 + 6}
                  y={cy - PE_SIZE / 2 + 13}
                  fill="#64748b"
                  fontSize="9"
                  fontFamily="monospace"
                >
                  ({x},{y})
                </text>
                {active ? (
                  ops.slice(0, 2).map((o, idx) => (
                    <text
                      key={idx}
                      x={cx}
                      y={cy + 4 + idx * 13}
                      textAnchor="middle"
                      fill={o.pred ? '#e0f2fe' : '#94a3b8'}
                      fontSize="10"
                      fontWeight="700"
                      fontFamily="monospace"
                    >
                      {String(o.opcode || '').slice(0, 10)}
                    </text>
                  ))
                ) : (
                  <text
                    x={cx}
                    y={cy + 4}
                    textAnchor="middle"
                    fill="#334155"
                    fontSize="10"
                    fontFamily="monospace"
                  >
                    IDLE
                  </text>
                )}
              </g>
            );
          })
        )}

        {/* Active DataFlow arrows on this cycle */}
        {flows.map((f, idx) => {
          const s = centerOf(f.srcX, f.srcY);
          const d = centerOf(f.dstX, f.dstY);
          const dx = d.cx - s.cx;
          const dy = d.cy - s.cy;
          const dist = Math.hypot(dx, dy) || 1;
          const shrink = PE_SIZE / 2 + 3;
          const x1 = s.cx + (dx / dist) * shrink;
          const y1 = s.cy + (dy / dist) * shrink;
          const x2 = d.cx - (dx / dist) * shrink;
          const y2 = d.cy - (dy / dist) * shrink;
          const mx = (x1 + x2) / 2;
          const my = (y1 + y2) / 2;
          const color = f.pred ? '#38bdf8' : '#94a3b8';
          return (
            <g key={`flow-${idx}`}>
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={color}
                strokeWidth="2.5"
                markerEnd={`url(#zeonica-arrow-${f.pred ? 'true' : 'false'})`}
              />
              <rect
                x={mx - 18}
                y={my - 9}
                width={36}
                height={16}
                rx={4}
                fill="#020617"
                stroke={color}
                strokeWidth="1"
              />
              <text
                x={mx}
                y={my + 3}
                textAnchor="middle"
                fill={f.pred ? '#7dd3fc' : '#cbd5e1'}
                fontSize="9.5"
                fontWeight="700"
                fontFamily="monospace"
              >
                {String(f.data)}
              </text>
            </g>
          );
        })}
      </svg>
    </Box>
  );
}

TraceCanvas.propTypes = {
  trace: PropTypes.object,
  cycle: PropTypes.number.isRequired,
};

function SimulationTab({
  projectId,
  latestMappingJob = null,
  currentBenchmark = null,
  demoMode = false,
}) {
  const mappedBenchmarks = useMemo(() => {
    const bm = latestMappingJob?.info?.benchmarks || {};
    return Object.entries(bm)
      .filter(([, v]) => v?.status === 'success')
      .map(([name]) => name);
  }, [latestMappingJob]);

  const [selectedBench, setSelectedBench] = useState(currentBenchmark || '');
  const [showInputs, setShowInputs] = useState(false);
  const [customInputsJson, setCustomInputsJson] = useState('');
  const [inputsError, setInputsError] = useState(null);

  const [running, setRunning] = useState(false);
  const [jobStage, setJobStage] = useState('');
  const [simResult, setSimResult] = useState(null);
  const [simError, setSimError] = useState(null);

  const [traceData, setTraceData] = useState(null);
  const [cycle, setCycle] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speedMs, setSpeedMs] = useState(400);
  const unsubRef = useRef(null);

  useEffect(() => {
    if (currentBenchmark && mappedBenchmarks.includes(currentBenchmark)) {
      setSelectedBench(currentBenchmark);
    } else if (mappedBenchmarks.length > 0 && !mappedBenchmarks.includes(selectedBench)) {
      setSelectedBench(mappedBenchmarks[0]);
    }
  }, [currentBenchmark, mappedBenchmarks, selectedBench]);

  const loadTrace = useCallback(async (traceUrl) => {
    if (!traceUrl) {
      setTraceData(null);
      return;
    }
    try {
      const resp = await fetch(traceUrl);
      if (resp.ok) {
        const json = await resp.json();
        setTraceData(json);
        setCycle(0);
        setPlaying(false);
      }
    } catch {
      setTraceData(null);
    }
  }, []);

  // Restore latest completed simulation job on mount/project switch
  useEffect(() => {
    let active = true;
    (async () => {
      if (!projectId) return;
      const latest = await fetchLatestJob(projectId, 'simulate');
      if (!active || !latest) return;
      if (latest.status === 'success' && latest.info) {
        setSimResult(latest.info);
        if (latest.info.traceUrl) {
          loadTrace(latest.info.traceUrl);
        }
      }
    })();
    return () => {
      active = false;
      if (unsubRef.current) {
        unsubRef.current();
        unsubRef.current = null;
      }
    };
  }, [projectId, loadTrace]);

  // Playback timer for cycle-by-cycle trace animation
  useEffect(() => {
    if (!playing || !traceData) return undefined;
    const maxC = Number(traceData.totalCycles || 0);
    if (maxC <= 0) return undefined;
    const timer = setInterval(() => {
      setCycle((prev) => (prev >= maxC ? 0 : prev + 1));
    }, speedMs);
    return () => clearInterval(timer);
  }, [playing, traceData, speedMs]);

  const handleRunSimulation = async () => {
    if (!projectId || running) return;
    setSimError(null);
    setInputsError(null);

    let parsedInputs = null;
    if (customInputsJson.trim()) {
      try {
        parsedInputs = JSON.parse(customInputsJson);
      } catch (e) {
        setInputsError(`Invalid JSON: ${e.message}`);
        return;
      }
    }

    setRunning(true);
    setJobStage('submitting');
    setPlaying(false);

    try {
      const jobId = await submitSimulateJob(projectId, {
        mappingJobId: latestMappingJob?.id || null,
        benchmark: selectedBench || null,
        inputs: parsedInputs,
        enableTrace: true,
      });

      if (unsubRef.current) {
        unsubRef.current();
      }
      unsubRef.current = subscribeToJob(jobId, ({ status, result, error }) => {
        if (status === 'running') {
          setJobStage(result?.stage || 'running');
        } else if (status === 'success') {
          setRunning(false);
          setJobStage('');
          setSimResult(result || null);
          if (result?.traceUrl) {
            loadTrace(result.traceUrl);
          }
          if (unsubRef.current) {
            unsubRef.current();
            unsubRef.current = null;
          }
        } else if (status === 'failed') {
          setRunning(false);
          setJobStage('');
          setSimError(error || 'Zeonica simulation failed.');
          if (unsubRef.current) {
            unsubRef.current();
            unsubRef.current = null;
          }
        }
      });
    } catch (err) {
      setRunning(false);
      setJobStage('');
      setSimError(err.message || String(err));
    }
  };

  const maxCycle = Number(traceData?.totalCycles || 0);
  const comp = simResult?.comparison;

  return (
    <Box
      sx={{
        height: '100%',
        p: { xs: 1.5, md: 2 },
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        gap: 1.5,
        overflowY: 'auto',
      }}
    >
      {demoMode && (
        <Alert severity="info">
          Zeonica cycle-accurate simulation &amp; trace playback run in Local Docker Mode (`ghcr.io/tancheng/cgra-flow:local-web-ui`).
        </Alert>
      )}

      {/* Control Bar */}
      <Paper variant="outlined" sx={{ p: 1.5 }}>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={1.5}
          alignItems={{ xs: 'stretch', sm: 'center' }}
          justifyContent="space-between"
        >
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }}>
            <Box>
              <Typography variant="subtitle1" fontWeight="bold">
                Zeonica Functional &amp; Cycle-Accurate Simulation
              </Typography>
              <Typography variant="caption" color="text.secondary">
                Executes the Neura-mapped kernel on Zeonica and validates every memory word &amp; return value against native C/C++ Golden.
              </Typography>
            </Box>
          </Stack>

          <Stack direction="row" spacing={1} alignItems="center">
            {mappedBenchmarks.length > 0 && (
              <FormControl size="small" sx={{ minWidth: 140 }}>
                <InputLabel id="sim-bench-label">Mapped Kernel</InputLabel>
                <Select
                  labelId="sim-bench-label"
                  label="Mapped Kernel"
                  value={selectedBench}
                  onChange={(e) => setSelectedBench(e.target.value)}
                  disabled={running}
                >
                  {mappedBenchmarks.map((b) => (
                    <MenuItem key={b} value={b}>{b}</MenuItem>
                  ))}
                </Select>
              </FormControl>
            )}

            <Tooltip title="Customize input arrays / scalars (optional JSON)">
              <Button
                variant="outlined"
                size="small"
                startIcon={<TuneIcon />}
                onClick={() => setShowInputs((v) => !v)}
              >
                Inputs
              </Button>
            </Tooltip>

            <Button
              variant="contained"
              size="small"
              startIcon={running ? <CircularProgress size={16} color="inherit" /> : <PlayArrowIcon />}
              onClick={handleRunSimulation}
              disabled={running || demoMode || mappedBenchmarks.length === 0}
            >
              {running ? `Running (${jobStage || 'zeonica'})...` : 'Run Zeonica Simulation'}
            </Button>
          </Stack>
        </Stack>

        {mappedBenchmarks.length === 0 && !simResult && (
          <Alert severity="warning" sx={{ mt: 1.5 }}>
            No mapped kernel found yet. Go to <strong>2. Mapping</strong> and map a built-in benchmark or custom C/C++ file first.
          </Alert>
        )}

        <Collapse in={showInputs}>
          <Box sx={{ mt: 1.5 }}>
            <TextField
              fullWidth
              multiline
              minRows={3}
              size="small"
              label="Optional Custom Inputs JSON (leave blank for auto-inferred inputs)"
              placeholder='{"array_len": 8, "args": [{"values": [1,2,3,4,5,6,7,8]}, {"values": [10,20,30,40,50,60,70,80]}, {"values": [0,0,0,0,0,0,0,0]}, {"value": 3}]}'
              value={customInputsJson}
              onChange={(e) => setCustomInputsJson(e.target.value)}
              error={Boolean(inputsError)}
              helperText={inputsError || 'Pointer args are laid out automatically in shared memory with guard words.'}
            />
          </Box>
        </Collapse>
      </Paper>

      {simError && <Alert severity="error">{simError}</Alert>}

      {/* Summary Banner */}
      {simResult && comp && (
        <Paper variant="outlined" sx={{ p: 1.5 }}>
          <Stack direction="row" flexWrap="wrap" gap={1.25} alignItems="center">
            <Chip
              icon={comp.passed ? <CheckCircleIcon /> : <ErrorIcon />}
              label={comp.passed ? 'PASS vs C Golden' : 'MISMATCH vs C Golden'}
              color={comp.passed ? 'success' : 'error'}
              size="small"
            />
            <Chip label={`Kernel: ${simResult.benchmark || simResult.kernel_name}`} size="small" variant="outlined" />
            <Chip label={`Array: ${simResult.rows}×${simResult.columns}`} size="small" variant="outlined" />
            <Chip label={`Compiled II: ${simResult.compiled_ii}`} size="small" variant="outlined" />
            <Chip label={`Cycles: ${simResult.cycles ?? '-'}`} size="small" color="primary" variant="outlined" />
            <Chip
              label={`Sim Time: ${simResult.sim_wall_seconds != null ? `${(simResult.sim_wall_seconds * 1000).toFixed(1)} ms` : `${simResult.wall_seconds}s`}`}
              size="small"
              variant="outlined"
            />
            {comp.return && (
              <Chip
                label={`Return: ${comp.return.actual} (expected ${comp.return.expected})`}
                size="small"
                color={comp.return.passed ? 'success' : 'error'}
                variant="outlined"
              />
            )}
            <Chip
              label={comp.stray_writes?.length ? `Stray Writes: ${comp.stray_writes.length}` : 'Guard Words: Clean'}
              size="small"
              color={comp.stray_writes?.length ? 'error' : 'default'}
              variant="outlined"
            />
          </Stack>
        </Paper>
      )}

      {/* Main Split: Trace Player + Golden Memory Table */}
      {(traceData || comp) && (
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', lg: '1.15fr 0.85fr' },
            gap: 1.5,
            flex: 1,
            minHeight: 0,
          }}
        >
          {/* Left: Cycle-by-Cycle Trace Visualizer */}
          <Paper variant="outlined" sx={{ p: 1.5, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Typography variant="subtitle2" fontWeight="bold">
                Zeonica Cycle-by-Cycle Execution Trace
              </Typography>
              {traceData && (
                <Typography variant="caption" color="text.secondary" fontFamily="monospace">
                  Cycle {cycle} / {maxCycle} ({traceData.events?.length || 0} events{traceData.truncated ? ', capped' : ''})
                </Typography>
              )}
            </Stack>

            {traceData ? (
              <>
                <Stack direction="row" spacing={1} alignItems="center">
                  <IconButton size="small" onClick={() => { setPlaying(false); setCycle(0); }}>
                    <ReplayIcon fontSize="small" />
                  </IconButton>
                  <IconButton size="small" onClick={() => { setPlaying(false); setCycle((c) => Math.max(0, c - 1)); }}>
                    <SkipPreviousIcon fontSize="small" />
                  </IconButton>
                  <IconButton
                    size="small"
                    color="primary"
                    onClick={() => setPlaying((p) => !p)}
                  >
                    {playing ? <PauseIcon fontSize="small" /> : <PlayArrowIcon fontSize="small" />}
                  </IconButton>
                  <IconButton size="small" onClick={() => { setPlaying(false); setCycle((c) => Math.min(maxCycle, c + 1)); }}>
                    <SkipNextIcon fontSize="small" />
                  </IconButton>
                  <Slider
                    size="small"
                    min={0}
                    max={Math.max(1, maxCycle)}
                    value={cycle}
                    onChange={(_, val) => { setPlaying(false); setCycle(Number(val)); }}
                    sx={{ flex: 1, mx: 1 }}
                  />
                  <Stack direction="row" spacing={0.5} alignItems="center">
                    <SpeedIcon fontSize="small" color="action" />
                    <Select
                      size="small"
                      value={speedMs}
                      onChange={(e) => setSpeedMs(Number(e.target.value))}
                      sx={{ fontSize: 12, height: 28 }}
                    >
                      <MenuItem value={800}>0.5x</MenuItem>
                      <MenuItem value={400}>1x</MenuItem>
                      <MenuItem value={200}>2x</MenuItem>
                      <MenuItem value={80}>5x</MenuItem>
                    </Select>
                  </Stack>
                </Stack>

                <TraceCanvas trace={traceData} cycle={cycle} />
              </>
            ) : (
              <Typography variant="body2" color="text.secondary">
                Run simulation to inspect cycle-by-cycle PE operations and inter-PE dataflow packets.
              </Typography>
            )}
          </Paper>

          {/* Right: Shared Memory & Golden Comparison */}
          <Paper variant="outlined" sx={{ p: 1.5, display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Typography variant="subtitle2" fontWeight="bold">
              Shared Memory vs C Golden
            </Typography>
            <Divider />
            {comp?.arrays?.length ? (
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Array</TableCell>
                      <TableCell>Base</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell>Values (first 8)</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {comp.arrays.map((arr) => (
                      <TableRow key={arr.name}>
                        <TableCell sx={{ fontFamily: 'monospace', fontWeight: 600 }}>
                          {arr.name}
                          {arr.modified && (
                            <Chip label="out" size="small" color="info" sx={{ ml: 0.5, height: 18, fontSize: 10 }} />
                          )}
                        </TableCell>
                        <TableCell sx={{ fontFamily: 'monospace' }}>#{arr.base}</TableCell>
                        <TableCell>
                          <Chip
                            label={arr.passed ? 'PASS' : `${arr.mismatches?.length || 0} diff`}
                            color={arr.passed ? 'success' : 'error'}
                            size="small"
                            sx={{ height: 20, fontSize: 11 }}
                          />
                        </TableCell>
                        <TableCell sx={{ fontFamily: 'monospace', fontSize: 11 }}>
                          <div>exp: [{(arr.expected_preview || []).slice(0, 8).join(', ')}]</div>
                          <div style={{ color: arr.passed ? '#4ade80' : '#f87171' }}>
                            got: [{(arr.actual_preview || []).slice(0, 8).join(', ')}]
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            ) : (
              <Typography variant="body2" color="text.secondary">
                No array memory comparison available yet.
              </Typography>
            )}
          </Paper>
        </Box>
      )}
    </Box>
  );
}

SimulationTab.propTypes = {
  projectId: PropTypes.string,
  latestMappingJob: PropTypes.object,
  currentBenchmark: PropTypes.string,
  demoMode: PropTypes.bool,
};

export default SimulationTab;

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
  Link,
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
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import {
  fetchLatestJob,
  submitSimulateJob,
  subscribeToJob,
} from '../services/verificationService';

const PE_SIZE = 66;
const PE_GAP = 36;
const SVG_PAD = 28;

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
        p: 0.75,
      }}
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', maxWidth: Math.max(360, width), height: 'auto' }}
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

        {Array.from({ length: rows }).map((_, y) =>
          Array.from({ length: cols }).map((__, x) => {
            const { cx, cy } = centerOf(x, y);
            const lines = [];
            if (x + 1 < cols) {
              const r = centerOf(x + 1, y);
              lines.push(
                <line key={`h-${x}-${y}`} x1={cx} y1={cy} x2={r.cx} y2={r.cy} stroke="#1e293b" strokeWidth="2" />
              );
            }
            if (y + 1 < rows) {
              const u = centerOf(x, y + 1);
              lines.push(
                <line key={`v-${x}-${y}`} x1={cx} y1={cy} x2={u.cx} y2={u.cy} stroke="#1e293b" strokeWidth="2" />
              );
            }
            return lines;
          })
        )}

        {Array.from({ length: rows }).map((_, y) =>
          Array.from({ length: cols }).map((__, x) => {
            const { cx, cy } = centerOf(x, y);
            const ops = instByCoord.get(`${x},${y}`) || [];
            const active = ops.length > 0;
            const anyPredTrue = ops.some((o) => o.pred);
            const fill = !active ? '#111827' : anyPredTrue ? '#0f2f4a' : '#1f2433';
            const stroke = !active ? '#334155' : anyPredTrue ? '#38bdf8' : '#94a3b8';

            return (
              <g key={`pe-${x}-${y}`}>
                <rect
                  x={cx - PE_SIZE / 2}
                  y={cy - PE_SIZE / 2}
                  width={PE_SIZE}
                  height={PE_SIZE}
                  rx={9}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={active ? 2.5 : 1.2}
                />
                <text
                  x={cx - PE_SIZE / 2 + 5}
                  y={cy - PE_SIZE / 2 + 12}
                  fill="#64748b"
                  fontSize="8.5"
                  fontFamily="monospace"
                >
                  ({x},{y})
                </text>
                {active ? (
                  ops.slice(0, 2).map((o, idx) => (
                    <text
                      key={idx}
                      x={cx}
                      y={cy + 4 + idx * 12}
                      textAnchor="middle"
                      fill={o.pred ? '#e0f2fe' : '#94a3b8'}
                      fontSize="9.5"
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
                    fontSize="9.5"
                    fontFamily="monospace"
                  >
                    IDLE
                  </text>
                )}
              </g>
            );
          })
        )}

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
                x={mx - 16}
                y={my - 8}
                width={32}
                height={15}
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
                fontSize="9"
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

function ZeonicaSimPanel({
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
  const prevCurrentBenchRef = useRef(currentBenchmark);
  const traceReqIdRef = useRef(0);
  const userStartedRef = useRef(false);

  useEffect(() => {
    const currentChanged = prevCurrentBenchRef.current !== currentBenchmark;
    prevCurrentBenchRef.current = currentBenchmark;
    if (currentChanged && currentBenchmark && mappedBenchmarks.includes(currentBenchmark)) {
      setSelectedBench(currentBenchmark);
    } else if (mappedBenchmarks.length > 0 && !mappedBenchmarks.includes(selectedBench)) {
      setSelectedBench(
        currentBenchmark && mappedBenchmarks.includes(currentBenchmark)
          ? currentBenchmark
          : mappedBenchmarks[0]
      );
    }
  }, [currentBenchmark, mappedBenchmarks, selectedBench]);

  const loadTrace = useCallback(async (traceUrl) => {
    const reqId = ++traceReqIdRef.current;
    if (!traceUrl) {
      setTraceData(null);
      return;
    }
    try {
      const resp = await fetch(traceUrl);
      if (reqId !== traceReqIdRef.current) return;
      if (resp.ok) {
        const json = await resp.json();
        if (reqId !== traceReqIdRef.current) return;
        setTraceData(json);
        setCycle(0);
        setPlaying(false);
      }
    } catch {
      if (reqId === traceReqIdRef.current) {
        setTraceData(null);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    userStartedRef.current = false;
    (async () => {
      if (!projectId) return;
      const latest = await fetchLatestJob(projectId, 'simulate');
      if (!active || userStartedRef.current || !latest) return;
      if (latest.status === 'success' && latest.info) {
        setSimResult(latest.info);
        if (latest.info.traceUrl) {
          loadTrace(latest.info.traceUrl);
        }
      } else if (latest.status === 'queued' || latest.status === 'running') {
        setRunning(true);
        setJobStage(latest.info?.stage || latest.status);
        unsubRef.current?.();
        unsubRef.current = subscribeToJob(latest.id, ({ status, result, error }) => {
          if (!active) return;
          if (status === 'running') {
            setJobStage(result?.stage || 'running');
          } else if (status === 'success') {
            setRunning(false);
            setJobStage('');
            setSimResult(result || null);
            if (result?.traceUrl) {
              loadTrace(result.traceUrl);
            }
            unsubRef.current?.();
            unsubRef.current = null;
          } else if (status === 'failed') {
            setRunning(false);
            setJobStage('');
            setSimError(error || 'Zeonica simulation failed.');
            unsubRef.current?.();
            unsubRef.current = null;
          }
        });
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

    userStartedRef.current = true;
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
    <Paper variant="outlined" sx={{ p: 1.5, mb: 1.5 }}>
      {/* Header & Controls */}
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1}
        justifyContent="space-between"
        alignItems={{ xs: 'stretch', sm: 'center' }}
      >
        <Box>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
            <Typography variant="subtitle2" fontWeight="bold">
              Zeonica Dataflow Simulation
            </Typography>
            <Link
              href="https://github.com/sarchlab/zeonica"
              target="_blank"
              rel="noopener noreferrer"
              underline="hover"
              sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.35, fontSize: 12 }}
            >
              sarchlab/zeonica
              <OpenInNewIcon sx={{ fontSize: 13 }} />
            </Link>
          </Stack>
          <Typography variant="caption" color="text.secondary">
            Cycle-accurate dataflow simulation of the mapped kernel validated against native C/C++ Golden.
          </Typography>
        </Box>

        <Stack direction="row" spacing={1} alignItems="center">
          {mappedBenchmarks.length > 0 && (
            <FormControl size="small" sx={{ minWidth: 115 }}>
              <InputLabel id="sim-bench-label">Kernel</InputLabel>
              <Select
                labelId="sim-bench-label"
                label="Kernel"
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
              sx={{ whiteSpace: 'nowrap', flexShrink: 0 }}
              startIcon={<TuneIcon />}
              onClick={() => setShowInputs((v) => !v)}
            >
              Inputs
            </Button>
          </Tooltip>
          <Button
            variant="contained"
            size="small"
            sx={{ whiteSpace: 'nowrap', flexShrink: 0 }}
            startIcon={running ? <CircularProgress size={16} color="inherit" /> : <PlayArrowIcon />}
            onClick={handleRunSimulation}
            disabled={running || demoMode || mappedBenchmarks.length === 0}
          >
            {running ? `Simulating (${jobStage || 'zeonica'})...` : 'Run Simulation'}
          </Button>
        </Stack>
      </Stack>

      {demoMode && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
          Zeonica dataflow simulation runs in Local Docker Mode.
        </Typography>
      )}

      {!demoMode && mappedBenchmarks.length === 0 && !simResult && (
        <Typography variant="caption" color="warning.main" sx={{ display: 'block', mt: 1 }}>
          Map a kernel in <strong>2. Mapping</strong> first to run Zeonica simulation.
        </Typography>
      )}

      <Collapse in={showInputs}>
        <Box sx={{ mt: 1.25 }}>
          <TextField
            fullWidth
            multiline
            minRows={2}
            size="small"
            label="Optional Custom Inputs JSON (leave blank for auto-inferred inputs)"
            placeholder='{"array_len": 8, "args": [{"values": [1,2,3,4,5,6,7,8]}, {"values": [10,20,30,40,50,60,70,80]}, {"values": [0,0,0,0,0,0,0,0]}, {"value": 3}]}'
            value={customInputsJson}
            onChange={(e) => setCustomInputsJson(e.target.value)}
            error={Boolean(inputsError)}
            helperText={inputsError || 'Pointer args are placed in shared memory separated by guard words.'}
          />
        </Box>
      </Collapse>

      {simError && (
        <Alert severity="error" sx={{ mt: 1 }}>
          {simError}
        </Alert>
      )}

      {simResult && selectedBench && simResult.benchmark && simResult.benchmark !== selectedBench && !running && (
        <Alert severity="info" sx={{ mt: 1, py: 0.25, fontSize: '0.8rem' }}>
          Showing previous simulation for <strong>{simResult.benchmark}</strong>. Click <strong>Run Simulation</strong> to simulate <strong>{selectedBench}</strong>.
        </Alert>
      )}

      {/* Results + Trace + Memory */}
      {simResult && comp && (
        <Box sx={{ mt: 1.25, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
          <Stack direction="row" flexWrap="wrap" gap={0.75} alignItems="center">
            <Chip
              icon={comp.passed ? <CheckCircleIcon /> : <ErrorIcon />}
              label={comp.passed ? 'PASS vs C Golden' : 'MISMATCH'}
              color={comp.passed ? 'success' : 'error'}
              size="small"
            />
            <Chip label={`Kernel: ${simResult.benchmark || simResult.kernel_name}`} size="small" variant="outlined" />
            <Chip label={`${simResult.rows}×${simResult.columns}`} size="small" variant="outlined" />
            <Chip label={`II: ${simResult.compiled_ii}`} size="small" variant="outlined" />
            <Chip label={`Cycles: ${simResult.cycles ?? '-'}`} size="small" color="primary" variant="outlined" />
            <Chip
              label={simResult.sim_wall_seconds != null ? `${(simResult.sim_wall_seconds * 1000).toFixed(1)} ms` : `${simResult.wall_seconds}s`}
              size="small"
              variant="outlined"
            />
            {comp.return && (
              <Chip
                label={`Return: ${comp.return.actual} (exp ${comp.return.expected})`}
                size="small"
                color={comp.return.passed ? 'success' : 'error'}
                variant="outlined"
              />
            )}
            <Chip
              label={comp.stray_writes?.length ? `Stray Writes: ${comp.stray_writes.length}` : 'Guards: Clean'}
              size="small"
              color={comp.stray_writes?.length ? 'error' : 'default'}
              variant="outlined"
            />
          </Stack>

          {traceData && (
            <Box>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 0.5 }}>
                <Typography variant="caption" fontWeight="bold" color="text.secondary">
                  Cycle-by-Cycle Execution Trace
                </Typography>
                <Typography variant="caption" color="text.secondary" fontFamily="monospace">
                  Cycle {cycle} / {maxCycle} ({traceData.events?.length || 0} events)
                </Typography>
              </Stack>
              <Stack direction="row" spacing={0.5} alignItems="center" sx={{ mb: 0.75 }}>
                <IconButton size="small" aria-label="Reset trace to cycle 0" onClick={() => { setPlaying(false); setCycle(0); }}>
                  <ReplayIcon fontSize="small" />
                </IconButton>
                <IconButton size="small" aria-label="Previous cycle" onClick={() => { setPlaying(false); setCycle((c) => Math.max(0, c - 1)); }}>
                  <SkipPreviousIcon fontSize="small" />
                </IconButton>
                <IconButton size="small" color="primary" aria-label={playing ? 'Pause trace' : 'Play trace'} onClick={() => setPlaying((p) => !p)}>
                  {playing ? <PauseIcon fontSize="small" /> : <PlayArrowIcon fontSize="small" />}
                </IconButton>
                <IconButton size="small" aria-label="Next cycle" onClick={() => { setPlaying(false); setCycle((c) => Math.min(maxCycle, c + 1)); }}>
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
                    sx={{ fontSize: 11, height: 26 }}
                  >
                    <MenuItem value={800}>0.5x</MenuItem>
                    <MenuItem value={400}>1x</MenuItem>
                    <MenuItem value={200}>2x</MenuItem>
                    <MenuItem value={80}>5x</MenuItem>
                  </Select>
                </Stack>
              </Stack>
              <TraceCanvas trace={traceData} cycle={cycle} />
            </Box>
          )}

          {comp.arrays?.length > 0 && (
            <Box>
              <Divider sx={{ mb: 0.75 }} />
              <Typography variant="caption" fontWeight="bold" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
                Shared Memory vs C Golden
              </Typography>
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ py: 0.5 }}>Array</TableCell>
                      <TableCell sx={{ py: 0.5 }}>Base</TableCell>
                      <TableCell sx={{ py: 0.5 }}>Status</TableCell>
                      <TableCell sx={{ py: 0.5 }}>Values (first 8)</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {comp.arrays.map((arr) => (
                      <TableRow key={arr.name}>
                        <TableCell sx={{ py: 0.5, fontFamily: 'monospace', fontWeight: 600 }}>
                          {arr.name}
                          {arr.modified && (
                            <Chip label="out" size="small" color="info" sx={{ ml: 0.5, height: 16, fontSize: 10 }} />
                          )}
                        </TableCell>
                        <TableCell sx={{ py: 0.5, fontFamily: 'monospace' }}>#{arr.base}</TableCell>
                        <TableCell sx={{ py: 0.5 }}>
                          <Chip
                            label={arr.passed ? 'PASS' : `${arr.mismatches?.length || 0} diff`}
                            color={arr.passed ? 'success' : 'error'}
                            size="small"
                            sx={{ height: 18, fontSize: 10 }}
                          />
                        </TableCell>
                        <TableCell sx={{ py: 0.5, fontFamily: 'monospace', fontSize: 11 }}>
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
            </Box>
          )}
        </Box>
      )}
    </Paper>
  );
}

ZeonicaSimPanel.propTypes = {
  projectId: PropTypes.string,
  latestMappingJob: PropTypes.object,
  currentBenchmark: PropTypes.string,
  demoMode: PropTypes.bool,
};

export default ZeonicaSimPanel;

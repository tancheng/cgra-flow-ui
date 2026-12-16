import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  LinearProgress,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  Paper,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ErrorIcon from '@mui/icons-material/Error';
import HourglassEmptyIcon from '@mui/icons-material/HourglassEmpty';
import {
  fetchLatestJob,
  submitRunTestsJob,
  submitVerifyKernelRtlJob,
  subscribeToJob,
} from '../services/verificationService';

// status: 'idle' | 'pending' | 'running' | 'done' | 'error'

function StatusIcon({ status }) {
  if (status === 'pass') return <CheckCircleIcon color="success" fontSize="small" />;
  if (status === 'fail') return <ErrorIcon color="error" fontSize="small" />;
  if (status === 'running') return <CircularProgress size={16} />;
  return <HourglassEmptyIcon color="disabled" fontSize="small" />;
}

StatusIcon.propTypes = {
  status: PropTypes.string.isRequired,
};

function normalizeKernelCases(info) {
  if (!info) return [];
  if (Array.isArray(info.cases) && info.cases.length > 0) {
    return info.cases;
  }
  if (info.benchmark || info.kernel_name) {
    const passed = Boolean(info.comparison?.passed ?? info.passed);
    return [
      {
        benchmark: info.benchmark || info.kernel_name,
        kernel_name: info.kernel_name,
        status: passed ? 'pass' : 'fail',
        passed,
        cycles: info.cycles,
        wall_seconds: info.wall_seconds,
        comparison: info.comparison,
      },
    ];
  }
  return [];
}

function TestsPanel({
  projectId,
  demoMode = false,
  autoTriggerKey = 0,
  latestMappingJob = null,
  currentBenchmark = null,
}) {
  // Existing component pytest state
  const [status, setStatus] = useState('idle');
  const [cases, setCases] = useState([]);
  const [total, setTotal] = useState(0);
  const [completed, setCompleted] = useState(0);
  const [errorMessage, setErrorMessage] = useState(null);
  const unsubscribeRef = useRef(null);

  // Mapped kernel RTL verification state (supports multiple mapped kernels)
  const [kernelStatus, setKernelStatus] = useState('idle'); // 'idle' | 'running' | 'done' | 'error'
  const [kernelCases, setKernelCases] = useState([]);
  const [kernelTotal, setKernelTotal] = useState(0);
  const [kernelCompleted, setKernelCompleted] = useState(0);
  const [kernelError, setKernelError] = useState(null);
  const kernelUnsubRef = useRef(null);

  const lastAutoTriggerRef = useRef(0);
  const userStartedRef = useRef(false);

  // Collect all successfully mapped kernels (put currentBenchmark first if present)
  const targetKernels = useMemo(() => {
    const bm = latestMappingJob?.info?.benchmarks || {};
    const okNames = Object.entries(bm)
      .filter(([, v]) => v?.status === 'success')
      .map(([name]) => name);
    if (currentBenchmark && okNames.includes(currentBenchmark)) {
      return [currentBenchmark, ...okNames.filter((n) => n !== currentBenchmark)];
    }
    return okNames;
  }, [latestMappingJob, currentBenchmark]);

  // Restore latest completed kernel RTL verification result on mount/project switch
  useEffect(() => {
    let active = true;
    userStartedRef.current = false;
    (async () => {
      if (!projectId) return;
      const latest = await fetchLatestJob(projectId, 'verify_kernel_rtl');
      if (!active || userStartedRef.current || !latest) return;
      if (latest.status === 'success' && latest.info) {
        const restored = normalizeKernelCases(latest.info);
        setKernelCases(restored);
        setKernelTotal(restored.length);
        setKernelCompleted(restored.length);
        setKernelStatus('done');
      } else if (latest.status === 'queued' || latest.status === 'running') {
        const restored = normalizeKernelCases(latest.info);
        if (restored.length > 0) setKernelCases(restored);
        if (typeof latest.info?.total === 'number') setKernelTotal(latest.info.total);
        if (typeof latest.info?.completed === 'number') setKernelCompleted(latest.info.completed);
        setKernelStatus('running');
        kernelUnsubRef.current?.();
        kernelUnsubRef.current = subscribeToJob(latest.id, ({ status: kStatus, result, error }) => {
          if (!active) return;
          if (result) {
            const nextCases = normalizeKernelCases(result);
            if (nextCases.length > 0) setKernelCases(nextCases);
            if (typeof result.total === 'number') setKernelTotal(result.total);
            if (typeof result.completed === 'number') setKernelCompleted(result.completed);
          }
          if (kStatus === 'success') {
            kernelUnsubRef.current?.();
            kernelUnsubRef.current = null;
            setKernelStatus('done');
          } else if (kStatus === 'failed') {
            kernelUnsubRef.current?.();
            kernelUnsubRef.current = null;
            setKernelStatus('error');
            setKernelError(error || 'Mapped-kernel RTL verification failed.');
          }
        });
      }
    })();
    return () => {
      active = false;
      unsubscribeRef.current?.();
      kernelUnsubRef.current?.();
    };
  }, [projectId]);

  const handleRunTests = useCallback(async () => {
    if (!projectId) return;
    userStartedRef.current = true;

    unsubscribeRef.current?.();
    unsubscribeRef.current = null;
    kernelUnsubRef.current?.();
    kernelUnsubRef.current = null;

    // 1. Start existing VectorCGRA pytest suite
    setStatus('pending');
    setCases([]);
    setTotal(0);
    setCompleted(0);
    setErrorMessage(null);

    const runPytest = async () => {
      let jobId;
      try {
        jobId = await submitRunTestsJob(projectId);
      } catch (err) {
        setStatus('error');
        setErrorMessage(err.message || 'Failed to submit run-tests job.');
        return;
      }

      setStatus('running');
      unsubscribeRef.current = subscribeToJob(jobId, ({ status: jobStatus, result, error }) => {
        if (result) {
          if (Array.isArray(result.cases)) setCases(result.cases);
          if (typeof result.total === 'number') setTotal(result.total);
          if (typeof result.completed === 'number') setCompleted(result.completed);
        }

        if (jobStatus === 'success') {
          unsubscribeRef.current?.();
          unsubscribeRef.current = null;
          setStatus('done');
        } else if (jobStatus === 'failed') {
          unsubscribeRef.current?.();
          unsubscribeRef.current = null;
          setStatus('error');
          setErrorMessage(error || 'Test run failed.');
        }
      });
    };

    // 2. Automatically run ALL mapped kernels (built-in & custom) on VectorCGRA RTL
    const runMappedKernels = async () => {
      if (demoMode || targetKernels.length === 0) return;
      setKernelStatus('running');
      setKernelCases(targetKernels.map((b) => ({ benchmark: b, status: 'pending' })));
      setKernelTotal(targetKernels.length);
      setKernelCompleted(0);
      setKernelError(null);

      let kJobId;
      try {
        kJobId = await submitVerifyKernelRtlJob(projectId, {
          mappingJobId: latestMappingJob?.id || null,
          benchmarks: targetKernels,
        });
      } catch (err) {
        setKernelStatus('error');
        setKernelError(err.message || 'Failed to submit mapped-kernel RTL verification.');
        return;
      }

      kernelUnsubRef.current = subscribeToJob(kJobId, ({ status: kStatus, result, error }) => {
        if (result) {
          const nextCases = normalizeKernelCases(result);
          if (nextCases.length > 0) setKernelCases(nextCases);
          if (typeof result.total === 'number') setKernelTotal(result.total);
          if (typeof result.completed === 'number') setKernelCompleted(result.completed);
        }

        if (kStatus === 'success') {
          kernelUnsubRef.current?.();
          kernelUnsubRef.current = null;
          setKernelStatus('done');
        } else if (kStatus === 'failed') {
          kernelUnsubRef.current?.();
          kernelUnsubRef.current = null;
          setKernelStatus('error');
          setKernelError(error || 'Mapped-kernel RTL verification failed.');
        }
      });
    };

    runPytest();
    runMappedKernels();
  }, [projectId, demoMode, targetKernels, latestMappingJob]);

  useEffect(() => {
    if (autoTriggerKey > 0 && autoTriggerKey !== lastAutoTriggerRef.current && projectId) {
      lastAutoTriggerRef.current = autoTriggerKey;
      const timer = setTimeout(() => {
        handleRunTests();
      }, 0);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [autoTriggerKey, projectId, handleRunTests]);

  const isRunning = status === 'pending' || status === 'running' || kernelStatus === 'running';
  const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
  const passCount = cases.filter((c) => c.status === 'pass').length;
  const failCount = cases.filter((c) => c.status === 'fail').length;

  const kernelPct = kernelTotal > 0 ? Math.round((kernelCompleted / kernelTotal) * 100) : 0;
  const kernelPassCount = kernelCases.filter((c) => c.status === 'pass').length;
  const kernelFailCount = kernelCases.filter((c) => c.status === 'fail').length;

  // Always show one dedicated row per mapped kernel (merging live/completed results by name)
  const displayKernelRows = useMemo(() => {
    const byName = new Map(kernelCases.map((c) => [c.benchmark, c]));
    const rows = targetKernels.map(
      (k) => byName.get(k) || { benchmark: k, status: 'idle' }
    );
    // Include any historical completed cases not in current targetKernels
    for (const kc of kernelCases) {
      if (!targetKernels.includes(kc.benchmark)) {
        rows.push(kc);
      }
    }
    return rows;
  }, [targetKernels, kernelCases]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      {/* Single unified Run Tests button */}
      <Box>
        <Tooltip
          title={
            demoMode
              ? 'Runs pure-Python PyMTL3 RTL component simulation tests on the cloud runner'
              : 'Runs both Mapped Kernel RTL verification (for all mapped kernels against C Golden) and the VectorCGRA pytest suite'
          }
        >
          <span style={{ display: 'inline-block' }}>
            <Button
              variant="contained"
              size="small"
              startIcon={isRunning ? <CircularProgress size={14} color="inherit" /> : <PlayArrowIcon />}
              onClick={handleRunTests}
              disabled={isRunning || !projectId}
            >
              {isRunning ? 'Running Tests…' : 'Run Tests'}
            </Button>
          </span>
        </Tooltip>
      </Box>

      {/* Box 1: Mapped Kernel RTL Verification (one dedicated row per mapped kernel) */}
      <Paper variant="outlined" sx={{ p: 1.5 }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={0.75} sx={{ mb: 0.5 }}>
          <Typography variant="subtitle2" fontWeight="bold">
            Mapped Kernel RTL Verification (VectorCGRA vs C Golden)
          </Typography>
          {targetKernels.length > 0 && (
            <Chip
              label={`${targetKernels.length} ${targetKernels.length === 1 ? 'kernel' : 'kernels'}`}
              size="small"
              variant="outlined"
              sx={{ height: 22, fontSize: 11 }}
            />
          )}
        </Stack>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
          Automatically runs each mapped kernel (e.g. <code>fir</code>, multi-benchmark selections, or uploaded C/C++) on VectorCGRA <code>CgraRTL</code> and verifies memory &amp; return value against C Golden.
        </Typography>

        {demoMode && (
          <Typography variant="caption" color="text.secondary">
            Requires Local Docker Mode (skipped in Online Demo Mode).
          </Typography>
        )}

        {!demoMode && displayKernelRows.length === 0 && (
          <Typography variant="caption" color="warning.main">
            No mapped kernels yet — map one or more kernels in <strong>2. Mapping</strong> to include them when clicking Run Tests.
          </Typography>
        )}

        {(kernelStatus === 'running' || kernelStatus === 'done') && kernelTotal > 0 && (
          <Box sx={{ mb: 1 }}>
            <LinearProgress
              variant="determinate"
              value={kernelPct}
              sx={{ height: 6, borderRadius: 1, mb: 0.5 }}
            />
            <Typography variant="caption" color="text.secondary">
              {kernelCompleted} / {kernelTotal} kernels ({kernelPct}%)
            </Typography>
          </Box>
        )}

        {kernelStatus === 'done' && kernelCases.length > 0 && (
          <Typography
            variant="body2"
            sx={{ mb: 0.75, fontWeight: 'bold', color: kernelFailCount === 0 ? 'success.main' : 'error.main' }}
          >
            {kernelPassCount} passed, {kernelFailCount} failed
          </Typography>
        )}

        {kernelStatus === 'error' && kernelError && (
          <Alert severity="error" sx={{ mb: 1, fontSize: '0.8rem' }}>
            {kernelError}
          </Alert>
        )}

        {!demoMode && displayKernelRows.length > 0 && (
          <List dense disablePadding sx={{ overflow: 'auto', maxHeight: 280 }}>
            {displayKernelRows.map((kc, idx) => {
              const comp = kc.comparison;
              return (
                <ListItem key={kc.benchmark || idx} divider alignItems="flex-start" sx={{ px: 0.5, py: 0.75 }}>
                  <ListItemIcon sx={{ minWidth: 30, mt: 0.35 }}>
                    <StatusIcon status={kc.status || 'idle'} />
                  </ListItemIcon>
                  <ListItemText
                    primary={
                      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                        <Typography variant="body2" sx={{ fontFamily: 'monospace', fontWeight: 600, fontSize: '0.8rem' }}>
                          {kc.benchmark}
                        </Typography>
                        {kc.status === 'idle' && (
                          <Typography variant="caption" color="text.secondary">
                            Ready (click Run Tests)
                          </Typography>
                        )}
                        {kc.status === 'pending' && (
                          <Typography variant="caption" color="text.secondary">
                            Queued…
                          </Typography>
                        )}
                        {kc.status === 'running' && (
                          <Typography variant="caption" color="text.secondary">
                            Running ({kc.stage || 'vectorcgra_rtl'})…
                          </Typography>
                        )}
                        {kc.wall_seconds != null && (
                          <Typography variant="caption" color="text.secondary">
                            {kc.wall_seconds}s
                          </Typography>
                        )}
                      </Stack>
                    }
                    secondary={
                      kc.error ? (
                        <Typography variant="caption" color="error.main">
                          {kc.error}
                        </Typography>
                      ) : comp ? (
                        <Stack direction="row" flexWrap="wrap" gap={0.5} sx={{ mt: 0.5 }}>
                          <Chip
                            label={comp.passed ? 'PASS vs C Golden' : 'MISMATCH'}
                            color={comp.passed ? 'success' : 'error'}
                            size="small"
                            sx={{ height: 20, fontSize: 10.5 }}
                          />
                          {kc.backend && (
                            <Tooltip title={kc.fallback_reason || ''}>
                              <Chip
                                tabIndex={kc.fallback_reason ? 0 : undefined}
                                label={
                                  kc.backend === 'verilator'
                                    ? 'Verilator'
                                    : kc.fallback_reason
                                      ? 'PyMTL3 (fallback)'
                                      : 'PyMTL3'
                                }
                                size="small"
                                color={
                                  kc.backend === 'verilator'
                                    ? 'info'
                                    : kc.fallback_reason
                                      ? 'warning'
                                      : 'default'
                                }
                                variant="outlined"
                                sx={{ height: 20, fontSize: 10.5 }}
                              />
                            </Tooltip>
                          )}
                          <Chip label={`Cycles: ${kc.cycles ?? '-'}`} size="small" variant="outlined" sx={{ height: 20, fontSize: 10.5 }} />
                          {comp.return && (
                            <Chip
                              label={`Ret: ${comp.return.actual} (exp ${comp.return.expected})`}
                              color={comp.return.passed ? 'success' : 'error'}
                              size="small"
                              variant="outlined"
                              sx={{ height: 20, fontSize: 10.5 }}
                            />
                          )}
                          <Chip
                            label={`Mem diffs: ${comp.mismatched_words ?? 0}`}
                            color={comp.mismatched_words ? 'error' : 'success'}
                            size="small"
                            variant="outlined"
                            sx={{ height: 20, fontSize: 10.5 }}
                          />
                        </Stack>
                      ) : null
                    }
                  />
                </ListItem>
              );
            })}
          </List>
        )}
      </Paper>

      {/* Box 2: Existing VectorCGRA Component Pytest Suite */}
      <Paper variant="outlined" sx={{ p: 1.5 }}>
        <Typography variant="subtitle2" fontWeight="bold" sx={{ mb: 0.25 }}>
          Existing VectorCGRA Pytest Suite
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
          Static PyMTL3 unit &amp; component RTL tests for the configured architecture.
        </Typography>

        {/* Progress bar */}
        {(status === 'running' || status === 'done') && total > 0 && (
          <Box sx={{ mb: 1 }}>
            <LinearProgress
              variant="determinate"
              value={pct}
              sx={{ height: 8, borderRadius: 1, mb: 0.5 }}
            />
            <Typography variant="caption" color="text.secondary">
              {completed} / {total} ({pct}%)
            </Typography>
          </Box>
        )}

        {/* Overall summary */}
        {status === 'done' && (
          <Typography
            variant="body2"
            sx={{ mb: 1, fontWeight: 'bold', color: failCount === 0 ? 'success.main' : 'error.main' }}
          >
            {passCount} passed, {failCount} failed
          </Typography>
        )}

        {/* Error alert */}
        {status === 'error' && errorMessage && (
          <Alert severity="error" sx={{ mb: 1, fontSize: '0.8rem' }}>
            {errorMessage}
          </Alert>
        )}

        {/* Per-test list */}
        {cases.length > 0 && (
          <List dense disablePadding sx={{ overflow: 'auto', maxHeight: 360 }}>
            {cases.map((tc, idx) => (
              <ListItem key={idx} divider alignItems="flex-start">
                <ListItemIcon sx={{ minWidth: 32, mt: 0.5 }}>
                  <StatusIcon status={tc.status} />
                </ListItemIcon>
                <ListItemText
                  primary={
                    <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, flexWrap: 'wrap' }}>
                      <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: '0.75rem' }}>
                        {tc.file}
                        {tc.caseName && (
                          <Typography
                            component="span"
                            sx={{ color: 'primary.main', fontFamily: 'monospace', fontSize: '0.75rem' }}
                          >
                            ::{tc.caseName}
                          </Typography>
                        )}
                      </Typography>
                      {tc.durationMs != null && (
                        <Typography variant="caption" color="text.secondary">
                          {(tc.durationMs / 1000).toFixed(1)}s
                        </Typography>
                      )}
                    </Box>
                  }
                  secondary={
                    <Typography variant="caption" color="text.secondary">
                      {tc.label}
                    </Typography>
                  }
                />
              </ListItem>
            ))}
          </List>
        )}

        {status === 'idle' && (
          <Typography variant="caption" color="text.secondary">
            {projectId ? 'Click Run Tests above to execute the component pytest suite.' : 'Open a project to run tests.'}
          </Typography>
        )}
      </Paper>
    </Box>
  );
}

TestsPanel.propTypes = {
  projectId: PropTypes.string,
  demoMode: PropTypes.bool,
  autoTriggerKey: PropTypes.number,
  latestMappingJob: PropTypes.object,
  currentBenchmark: PropTypes.string,
};

export default TestsPanel;

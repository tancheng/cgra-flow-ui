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

  // Mapped kernel RTL verification state
  const [kernelStatus, setKernelStatus] = useState('idle'); // 'idle' | 'running' | 'done' | 'error'
  const [kernelStage, setKernelStage] = useState('');
  const [kernelResult, setKernelResult] = useState(null);
  const [kernelError, setKernelError] = useState(null);
  const kernelUnsubRef = useRef(null);

  const lastAutoTriggerRef = useRef(0);

  // Pick the newly added/mapped kernel (prefer currentBenchmark, else first mapped kernel)
  const targetKernel = useMemo(() => {
    const bm = latestMappingJob?.info?.benchmarks || {};
    const okNames = Object.entries(bm)
      .filter(([, v]) => v?.status === 'success')
      .map(([name]) => name);
    if (okNames.length === 0) return null;
    if (currentBenchmark && okNames.includes(currentBenchmark)) return currentBenchmark;
    return okNames[0];
  }, [latestMappingJob, currentBenchmark]);

  // Restore latest completed kernel RTL verification result on mount/project switch
  useEffect(() => {
    let active = true;
    (async () => {
      if (!projectId) return;
      const latest = await fetchLatestJob(projectId, 'verify_kernel_rtl');
      if (!active || !latest) return;
      if (latest.status === 'success' && latest.info) {
        setKernelResult(latest.info);
        setKernelStatus('done');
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

    // Cancel any previous subscriptions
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

    // 2. Automatically run mapped kernel (fir or custom uploaded kernel) on VectorCGRA RTL
    const runMappedKernel = async () => {
      if (demoMode || !targetKernel) return;
      setKernelStatus('running');
      setKernelStage('submitting');
      setKernelError(null);

      let kJobId;
      try {
        kJobId = await submitVerifyKernelRtlJob(projectId, {
          mappingJobId: latestMappingJob?.id || null,
          benchmark: targetKernel,
        });
      } catch (err) {
        setKernelStatus('error');
        setKernelStage('');
        setKernelError(err.message || 'Failed to submit mapped-kernel RTL verification.');
        return;
      }

      kernelUnsubRef.current = subscribeToJob(kJobId, ({ status: kStatus, result, error }) => {
        if (kStatus === 'running') {
          setKernelStage(result?.stage || 'vectorcgra_rtl');
        } else if (kStatus === 'success') {
          kernelUnsubRef.current?.();
          kernelUnsubRef.current = null;
          setKernelStatus('done');
          setKernelStage('');
          setKernelResult(result || null);
        } else if (kStatus === 'failed') {
          kernelUnsubRef.current?.();
          kernelUnsubRef.current = null;
          setKernelStatus('error');
          setKernelStage('');
          setKernelError(error || 'Mapped-kernel RTL verification failed.');
        }
      });
    };

    runPytest();
    runMappedKernel();
  }, [projectId, demoMode, targetKernel, latestMappingJob]);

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
  const kernelComp = kernelResult?.comparison;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      {/* Single unified Run Tests button */}
      <Box>
        <Tooltip
          title={
            demoMode
              ? 'Runs pure-Python PyMTL3 RTL component simulation tests on the cloud runner'
              : 'Runs both Mapped Kernel RTL verification (against C Golden) and the VectorCGRA pytest suite'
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

      {/* Box 1: Mapped Kernel RTL Verification */}
      <Paper variant="outlined" sx={{ p: 1.5 }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 0.5 }}>
          <Typography variant="subtitle2" fontWeight="bold">
            Mapped Kernel RTL Verification (VectorCGRA vs C Golden)
          </Typography>
          {targetKernel && (
            <Chip label={`Target: ${targetKernel}`} size="small" variant="outlined" />
          )}
        </Stack>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
          Automatically runs the mapped kernel (e.g. <code>fir</code> or uploaded custom C/C++) on VectorCGRA <code>CgraRTL</code> and verifies memory &amp; return value against C Golden.
        </Typography>

        {demoMode && (
          <Typography variant="caption" color="text.secondary">
            Requires Local Docker Mode (skipped in Online Demo Mode).
          </Typography>
        )}

        {!demoMode && !targetKernel && kernelStatus === 'idle' && (
          <Typography variant="caption" color="warning.main">
            No mapped kernel yet — map <code>fir</code> or a custom C/C++ kernel in <strong>2. Mapping</strong> to include it when clicking Run Tests.
          </Typography>
        )}

        {kernelStatus === 'running' && (
          <Stack direction="row" spacing={1} alignItems="center">
            <CircularProgress size={15} />
            <Typography variant="caption" color="text.secondary">
              Running {targetKernel} on VectorCGRA RTL ({kernelStage || 'vectorcgra_rtl'})…
            </Typography>
          </Stack>
        )}

        {kernelStatus === 'error' && kernelError && (
          <Alert severity="error" sx={{ fontSize: '0.8rem' }}>
            {kernelError}
          </Alert>
        )}

        {kernelResult && kernelComp && kernelStatus !== 'running' && (
          <Stack direction="row" flexWrap="wrap" gap={0.75}>
            <Chip
              icon={kernelComp.passed ? <CheckCircleIcon /> : <ErrorIcon />}
              label={kernelComp.passed ? 'RTL PASS vs C Golden' : 'RTL MISMATCH'}
              color={kernelComp.passed ? 'success' : 'error'}
              size="small"
            />
            <Chip label={`Kernel: ${kernelResult.benchmark || kernelResult.kernel_name}`} size="small" variant="outlined" />
            <Chip label={`Complete Cycle: ${kernelResult.cycles ?? '-'}`} size="small" variant="outlined" />
            <Chip label={`Wall: ${kernelResult.wall_seconds}s`} size="small" variant="outlined" />
            {kernelComp.return && (
              <Chip
                label={`Return: ${kernelComp.return.actual} (exp ${kernelComp.return.expected})`}
                size="small"
                color={kernelComp.return.passed ? 'success' : 'error'}
                variant="outlined"
              />
            )}
            <Chip
              label={`Memory Diffs: ${kernelComp.mismatched_words ?? 0}`}
              size="small"
              color={kernelComp.mismatched_words ? 'error' : 'success'}
              variant="outlined"
            />
          </Stack>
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

import { useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  FormControl,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Typography,
} from '@mui/material';
import MemoryIcon from '@mui/icons-material/Memory';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ErrorIcon from '@mui/icons-material/Error';
import {
  fetchLatestJob,
  submitVerifyKernelRtlJob,
  subscribeToJob,
} from '../services/verificationService';

function KernelRtlVerifyPanel({
  projectId,
  latestMappingJob = null,
  currentBenchmark = null,
  demoMode = false,
  autoTriggerKey = 0,
}) {
  const mappedBenchmarks = useMemo(() => {
    const bm = latestMappingJob?.info?.benchmarks || {};
    return Object.entries(bm)
      .filter(([, v]) => v?.status === 'success')
      .map(([name]) => name);
  }, [latestMappingJob]);

  const [selectedBench, setSelectedBench] = useState(currentBenchmark || '');
  const [running, setRunning] = useState(false);
  const [stage, setStage] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const unsubRef = useRef(null);
  const lastTriggerRef = useRef(0);

  useEffect(() => {
    if (currentBenchmark && mappedBenchmarks.includes(currentBenchmark)) {
      setSelectedBench(currentBenchmark);
    } else if (mappedBenchmarks.length > 0 && !mappedBenchmarks.includes(selectedBench)) {
      setSelectedBench(mappedBenchmarks[0]);
    }
  }, [currentBenchmark, mappedBenchmarks, selectedBench]);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!projectId) return;
      const latest = await fetchLatestJob(projectId, 'verify_kernel_rtl');
      if (!active || !latest) return;
      if (latest.status === 'success' && latest.info) {
        setResult(latest.info);
      }
    })();
    return () => {
      active = false;
      if (unsubRef.current) {
        unsubRef.current();
        unsubRef.current = null;
      }
    };
  }, [projectId]);

  const handleRun = async () => {
    if (!projectId || running) return;
    setError(null);
    setRunning(true);
    setStage('submitting');

    try {
      const jobId = await submitVerifyKernelRtlJob(projectId, {
        mappingJobId: latestMappingJob?.id || null,
        benchmark: selectedBench || null,
      });
      if (unsubRef.current) {
        unsubRef.current();
      }
      unsubRef.current = subscribeToJob(jobId, ({ status, result: info, error: errMsg }) => {
        if (status === 'running') {
          setStage(info?.stage || 'vectorcgra_rtl');
        } else if (status === 'success') {
          setRunning(false);
          setStage('');
          setResult(info || null);
          if (unsubRef.current) {
            unsubRef.current();
            unsubRef.current = null;
          }
        } else if (status === 'failed') {
          setRunning(false);
          setStage('');
          setError(errMsg || 'VectorCGRA RTL kernel verification failed.');
          if (unsubRef.current) {
            unsubRef.current();
            unsubRef.current = null;
          }
        }
      });
    } catch (err) {
      setRunning(false);
      setStage('');
      setError(err.message || String(err));
    }
  };

  // Auto-run mapped kernel RTL verification when user triggers Run Tests from Mapping/Design
  useEffect(() => {
    if (
      autoTriggerKey > 0 &&
      autoTriggerKey !== lastTriggerRef.current &&
      !demoMode &&
      !running &&
      projectId &&
      mappedBenchmarks.length > 0
    ) {
      lastTriggerRef.current = autoTriggerKey;
      handleRun();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoTriggerKey, demoMode, projectId, mappedBenchmarks.length]);

  const comp = result?.comparison;

  return (
    <Paper variant="outlined" sx={{ p: 1.5, mb: 1.5 }}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1}
        justifyContent="space-between"
        alignItems={{ xs: 'stretch', sm: 'center' }}
      >
        <Box>
          <Typography variant="subtitle2" fontWeight="bold">
            Mapped Kernel RTL Verification (VectorCGRA vs C Golden)
          </Typography>
          <Typography variant="caption" color="text.secondary">
            Loads the Neura-mapped kernel into VectorCGRA <code>CgraRTL</code> via <code>ScriptFactory</code> and checks all memory words + return value against C Golden.
          </Typography>
        </Box>

        <Stack direction="row" spacing={1} alignItems="center">
          {mappedBenchmarks.length > 0 && (
            <FormControl size="small" sx={{ minWidth: 120 }}>
              <InputLabel id="rtl-bench-label">Kernel</InputLabel>
              <Select
                labelId="rtl-bench-label"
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
          <Button
            variant="contained"
            size="small"
            color="secondary"
            sx={{ whiteSpace: 'nowrap', flexShrink: 0 }}
            startIcon={running ? <CircularProgress size={16} color="inherit" /> : <MemoryIcon />}
            onClick={handleRun}
            disabled={running || demoMode || mappedBenchmarks.length === 0}
          >
            {running ? `Simulating RTL (${stage || 'rtl'})...` : 'Run Mapped Kernel on RTL'}
          </Button>
        </Stack>
      </Stack>

      {demoMode && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
          Requires Local Docker Mode (pure-Python VectorCGRA RTL simulation takes ~1–3 min for a 4×4 array).
        </Typography>
      )}

      {!demoMode && mappedBenchmarks.length === 0 && !result && (
        <Typography variant="caption" color="warning.main" sx={{ display: 'block', mt: 1 }}>
          Map a kernel in <strong>2. Mapping</strong> first to enable mapped-kernel RTL verification.
        </Typography>
      )}

      {error && (
        <Alert severity="error" sx={{ mt: 1 }}>
          {error}
        </Alert>
      )}

      {result && comp && (
        <Stack direction="row" flexWrap="wrap" gap={1} sx={{ mt: 1.25 }}>
          <Chip
            icon={comp.passed ? <CheckCircleIcon /> : <ErrorIcon />}
            label={comp.passed ? 'RTL PASS vs C Golden' : 'RTL MISMATCH'}
            color={comp.passed ? 'success' : 'error'}
            size="small"
          />
          <Chip label={`Kernel: ${result.benchmark || result.kernel_name}`} size="small" variant="outlined" />
          <Chip label={`Complete Cycle: ${result.cycles ?? '-'}`} size="small" variant="outlined" />
          <Chip label={`Wall: ${result.wall_seconds}s`} size="small" variant="outlined" />
          {comp.return && (
            <Chip
              label={`Return: ${comp.return.actual} (exp ${comp.return.expected})`}
              size="small"
              color={comp.return.passed ? 'success' : 'error'}
              variant="outlined"
            />
          )}
          <Chip
            label={`Memory Diffs: ${comp.mismatched_words ?? 0}`}
            size="small"
            color={comp.mismatched_words ? 'error' : 'success'}
            variant="outlined"
          />
        </Stack>
      )}
    </Paper>
  );
}

KernelRtlVerifyPanel.propTypes = {
  projectId: PropTypes.string,
  latestMappingJob: PropTypes.object,
  currentBenchmark: PropTypes.string,
  demoMode: PropTypes.bool,
  autoTriggerKey: PropTypes.number,
};

export default KernelRtlVerifyPanel;

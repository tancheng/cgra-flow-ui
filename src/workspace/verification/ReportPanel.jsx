import { useCallback, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  LinearProgress,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableRow,
  Tooltip,
  Typography,
} from '@mui/material';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import HelpOutlineIcon from '@mui/icons-material/HelpOutline';
import {
  fetchLatestJob,
  submitSynthesisJob,
  subscribeToJob,
} from '../services/verificationService';

// status: 'idle' | 'pending' | 'running' | 'done' | 'error'

/**
 * Format a nullable number value with a unit suffix.
 * Returns '–' when the value is null or undefined.
 */
function MetricValue({ value, unit }) {
  if (value === null || value === undefined) {
    return <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>–</Typography>;
  }
  return (
    <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>
      {value} {unit}
    </Typography>
  );
}

MetricValue.propTypes = {
  value: PropTypes.number,
  unit: PropTypes.string,
};

function MetricLabel({ label, tooltip }) {
  return (
    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
      <Typography variant="body2">{label}</Typography>
      <Tooltip title={tooltip} placement="right" arrow>
        <HelpOutlineIcon
          sx={{ fontSize: 15, color: 'text.secondary', cursor: 'help', opacity: 0.8 }}
        />
      </Tooltip>
    </Box>
  );
}

MetricLabel.propTypes = {
  label: PropTypes.string.isRequired,
  tooltip: PropTypes.string.isRequired,
};

const SYNTH_STAGE_LABELS = {
  generating_sverilog: 'Generating SVerilog from the current architecture',
  cacti: 'CACTI (SRAM area & power)',
  prepare_orfs: 'Preparing OpenROAD synthesis files',
  prepare_sv: 'Preparing SystemVerilog',
  yosys_synth: 'Yosys slang synthesis (ORFS make synth)',
  opensta_power: 'OpenSTA report_power (CGRA logic power)',
  done: 'Completed',
};

function ReportPanel({ projectId, sverilogReady, ensureSverilog, demoMode = false, platform = 'nangate45', sramTechNm = 45 }) {
  const [status, setStatus] = useState('idle');
  const [progress, setProgress] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [result, setResult] = useState(null);
  const [errorMessage, setErrorMessage] = useState(null);
  // Accumulated stage log: [{ progress, stage, timeCost }]
  const [stages, setStages] = useState([]);

  const unsubscribeRef = useRef(null);
  const intervalRef = useRef(null);

  // Stop the elapsed-time counter
  const stopTimer = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  // Start the elapsed-time counter
  const startTimer = useCallback(() => {
    stopTimer();
    setElapsedSeconds(0);
    intervalRef.current = setInterval(() => {
      setElapsedSeconds((s) => parseFloat((s + 1).toFixed(1)));
    }, 1000);
  }, [stopTimer]);

  // Clean up on unmount
  useEffect(() => {
    return () => {
      unsubscribeRef.current?.();
      stopTimer();
    };
  }, [stopTimer]);

  // Hydrate the latest synthesis job for this project on mount / reload.
  useEffect(() => {
    if (demoMode || !projectId) return undefined;
    let cancelled = false;
    fetchLatestJob(projectId, 'synthesis').then((job) => {
      if (cancelled || !job) return;
      const info = job.info || {};
      if (job.status === 'success') {
        setStatus('done');
        setProgress(100);
        setResult(info);
        if (info.timeCost != null) {
          setElapsedSeconds(Number(info.timeCost));
        }
      } else if (job.status === 'queued' || job.status === 'running') {
        setStatus('running');
        if (info.progress != null) setProgress(info.progress);
        if (info.stage) {
          setStages([{ progress: info.progress ?? 0, stage: info.stage, timeCost: info.timeCost ?? null }]);
        }
        startTimer();
        unsubscribeRef.current?.();
        unsubscribeRef.current = subscribeToJob(job.id, ({ status: jobStatus, result: jobResult, error }) => {
          if (jobStatus === 'running' || jobStatus === 'queued') {
            if (jobResult?.progress != null) {
              setProgress(jobResult.progress);
              if (jobResult.stage) {
                setStages((prev) => (
                  prev.length > 0 && prev[prev.length - 1].progress === jobResult.progress
                    ? prev
                    : [...prev, { progress: jobResult.progress, stage: jobResult.stage, timeCost: jobResult.timeCost ?? null }]
                ));
              }
            }
          } else if (jobStatus === 'success') {
            stopTimer();
            unsubscribeRef.current?.();
            unsubscribeRef.current = null;
            setProgress(100);
            setResult(jobResult ?? {});
            if (jobResult?.timeCost != null) setElapsedSeconds(Number(jobResult.timeCost));
            setStatus('done');
          } else if (jobStatus === 'failed') {
            stopTimer();
            unsubscribeRef.current?.();
            unsubscribeRef.current = null;
            setErrorMessage(error || 'Synthesis job failed.');
            setStatus('error');
          }
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [demoMode, projectId, startTimer, stopTimer]);

  const isInFlight = status === 'pending' || status === 'running';
  // Synthesis is always allowed in full mode: if the current architecture has no SVerilog yet,
  // handleSynthesize generates it first.
  const canSynthesize = !demoMode && !!projectId && !isInFlight;

  const handleSynthesize = useCallback(async () => {
    if (!canSynthesize) return;

    // Cancel any previous subscription
    unsubscribeRef.current?.();
    unsubscribeRef.current = null;

    setStatus('pending');
    setProgress(0);
    setElapsedSeconds(0);
    setResult(null);
    setErrorMessage(null);
    setStages([]);
    stopTimer();

    // Synthesize the SVerilog of the architecture on screen: generate it first when it is
    // missing or out of date.
    if (!sverilogReady && ensureSverilog) {
      setStatus('running');
      setStages([{ progress: 0, stage: 'generating_sverilog', timeCost: null }]);
      startTimer();
      try {
        await ensureSverilog();
      } catch (err) {
        stopTimer();
        setStatus('error');
        setErrorMessage(`SVerilog generation failed: ${err.message || err}`);
        return;
      }
    }

    let jobId;
    try {
      jobId = await submitSynthesisJob(projectId, platform, sramTechNm);
    } catch (err) {
      setStatus('error');
      setErrorMessage(err.message || 'Failed to submit synthesis job.');
      return;
    }

    setStatus('running');
    startTimer();

    const unsubscribe = subscribeToJob(jobId, ({ status: jobStatus, result: jobResult, error }) => {
      if (jobStatus === 'running' || jobStatus === 'queued') {
        // Update progress bar and accumulate stage log
        if (jobResult?.progress != null) {
          setProgress(jobResult.progress);
          if (jobResult.stage) {
            setStages((prev) => {
              // Avoid duplicating the same progress entry
              if (prev.length > 0 && prev[prev.length - 1].progress === jobResult.progress) {
                return prev;
              }
              return [...prev, {
                progress: jobResult.progress,
                stage: jobResult.stage,
                timeCost: jobResult.timeCost ?? null,
              }];
            });
          }
        }
        return;
      }

      if (jobStatus === 'success') {
        unsubscribeRef.current?.();
        unsubscribeRef.current = null;
        stopTimer();
        setProgress(100);
        setResult(jobResult);
        setStatus('done');
        return;
      }

      if (jobStatus === 'failed') {
        unsubscribeRef.current?.();
        unsubscribeRef.current = null;
        stopTimer();
        setStatus('error');
        setErrorMessage(error || 'Synthesis job failed.');
      }
    });

    unsubscribeRef.current = unsubscribe;
  }, [canSynthesize, sverilogReady, ensureSverilog, projectId, platform, sramTechNm, startTimer, stopTimer]);

  const synthesizeButton = (
    <Button
      variant="contained"
      size="small"
      disabled={!canSynthesize}
      onClick={handleSynthesize}
      sx={{ mb: 1 }}
      startIcon={
        isInFlight
          ? <CircularProgress size={16} color="inherit" />
          : <PlayArrowIcon />
      }
    >
      {isInFlight ? 'Synthesizing\u2026' : 'Synthesize'}
    </Button>
  );

  const tooltipTitle = demoMode
    ? 'Yosys synthesis (Area/Power) is only available with a local Docker runner'
    : !sverilogReady
      ? 'SVerilog for the current architecture will be generated first'
      : '';

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>

      {/* Synthesize button — tooltip hints about demo mode or default design */}
      {tooltipTitle ? (
        <Tooltip
          title={tooltipTitle}
          placement="top"
        >
          <span style={{ display: 'inline-block' }}>{synthesizeButton}</span>
        </Tooltip>
      ) : (
        synthesizeButton
      )}

      {/* Progress bar + percentage */}
      {(isInFlight || status === 'done') && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <LinearProgress
            variant="determinate"
            value={progress}
            sx={{ flexGrow: 1, height: 8, borderRadius: 1 }}
          />
          <Typography variant="caption" sx={{ minWidth: 36, textAlign: 'right' }}>
            {progress}%
          </Typography>
        </Box>
      )}

      {/* Stage log */}
      {(isInFlight || status === 'done') && stages.length > 0 && (
        <Box
          sx={{
            bgcolor: 'grey.900',
            borderRadius: 1,
            px: 1.5,
            py: 1,
            fontFamily: 'monospace',
            fontSize: '0.75rem',
            lineHeight: 1.8,
            display: 'flex',
            flexDirection: 'column',
            gap: 0,
          }}
        >
          {stages.map((s, i) => {
            const isCurrent = isInFlight && i === stages.length - 1;
            const desc = SYNTH_STAGE_LABELS[s.stage] || s.stage;
            return (
              <Box key={i} sx={{ display: 'flex', gap: 1, color: isCurrent ? 'grey.200' : 'grey.300' }}>
                <Box
                  component="span"
                  sx={{ color: isCurrent ? 'warning.main' : 'success.light', minWidth: 14 }}
                >
                  {isCurrent ? '⋯' : '✓'}
                </Box>
                <Box component="span" sx={{ color: 'primary.light', minWidth: 32 }}>{s.progress}%</Box>
                <Box component="span" sx={{ color: isCurrent ? 'warning.light' : 'grey.300' }}>
                  {isCurrent ? `Running ${desc}…` : desc}
                </Box>
                {!isCurrent && s.timeCost != null && (
                  <Box component="span" sx={{ color: 'grey.500' }}>({s.timeCost}s)</Box>
                )}
              </Box>
            );
          })}
          {isInFlight && stages.length === 0 && (
            <Box sx={{ display: 'flex', gap: 1, color: 'grey.400' }}>
              <Box component="span" sx={{ color: 'warning.main', minWidth: 14 }}>⋯</Box>
              <Box component="span" sx={{ color: 'grey.400' }}>Queued synthesis job…</Box>
            </Box>
          )}
        </Box>
      )}

      {/* Error alert */}
      {status === 'error' && (
        <Alert severity="error" sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
          {errorMessage}
        </Alert>
      )}

      {/* Results table — shown while running (with live time) and after done */}
      {(isInFlight || status === 'done') && (
        <TableContainer component={Paper} variant="outlined">
          <Table size="small">
            <TableBody>

              {/* Time cost — live counter while running, final value when done */}
              <TableRow hover>
                <TableCell>
                  <Typography variant="body2">Time cost</Typography>
                </TableCell>
                <TableCell align="right">
                  <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>
                    {status === 'done' && result?.timeCost != null
                      ? `${result.timeCost} s`
                      : `${elapsedSeconds.toFixed(1)} s`}
                  </Typography>
                </TableCell>
              </TableRow>

              {/* Tiles area */}
              <TableRow hover>
                <TableCell>
                  <MetricLabel
                    label="Tiles area"
                    tooltip="CGRA logic area synthesized by OpenROAD-flow-scripts Yosys slang (synth_stat.txt). Reused automatically by RTL → Layout."
                  />
                </TableCell>
                <TableCell align="right">
                  <MetricValue value={result?.tileArea} unit="mm²" />
                </TableCell>
              </TableRow>

              {/* Tiles power */}
              <TableRow hover>
                <TableCell>
                  <MetricLabel
                    label="Tiles power"
                    tooltip="Gate-level CGRA logic power (internal + switching + leakage) estimated by OpenSTA (report_power, 0.2 toggle activity) on the Yosys-synthesized netlist."
                  />
                </TableCell>
                <TableCell align="right">
                  <MetricValue value={result?.tilePower} unit="mW" />
                </TableCell>
              </TableRow>

              {/* SPM area */}
              <TableRow hover>
                <TableCell>
                  <MetricLabel
                    label="SPM area"
                    tooltip="Data Scratchpad Memory (SRAM) area estimated by CACTI from configured SRAM banks and read/write ports."
                  />
                </TableCell>
                <TableCell align="right">
                  <MetricValue value={result?.spmArea} unit="mm²" />
                </TableCell>
              </TableRow>

              {/* SPM power */}
              <TableRow hover>
                <TableCell>
                  <MetricLabel
                    label="SPM power"
                    tooltip="Data Scratchpad Memory (SRAM) power estimated by CACTI from configured SRAM banks and read/write ports."
                  />
                </TableCell>
                <TableCell align="right">
                  <MetricValue value={result?.spmPower} unit="mW" />
                </TableCell>
              </TableRow>

            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Box>
  );
}

ReportPanel.propTypes = {
  projectId: PropTypes.string,
  sverilogReady: PropTypes.bool,
  ensureSverilog: PropTypes.func,
  demoMode: PropTypes.bool,
  platform: PropTypes.string,
  sramTechNm: PropTypes.number,
};

export default ReportPanel;

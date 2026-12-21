import { useCallback, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Tooltip,
  Typography,
} from '@mui/material';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import {
  submitVerilogGenerationJob,
  subscribeToJob,
} from '../services/verificationService';

// status: 'idle' | 'pending' | 'running' | 'done' | 'error'

function SverilogPanel({ architecture, projectId, onSverilogSuccess, onBeforeGenerate, demoMode = false, autoTriggerKey = 0 }) {
  const [status, setStatus] = useState('idle');
  const [sverilogText, setSverilogText] = useState(null);
  const [errorMessage, setErrorMessage] = useState(null);
  const unsubscribeRef = useRef(null);
  const lastAutoTriggerRef = useRef(0);

  // Clean up subscription on unmount
  useEffect(() => {
    return () => {
      unsubscribeRef.current?.();
    };
  }, []);

  const multiCgraRows = architecture?.architecture?.multiCgraRows ?? 1;
  const multiCgraCols = architecture?.architecture?.multiCgraColumns ?? 1;
  const isMultiCgraInDemo = demoMode && multiCgraRows * multiCgraCols > 1;
  const multiCgraDemoMessage =
    `Online Demo (512 MB RAM) only supports 1x1 CGRA SVerilog generation (current design is ${multiCgraRows}x${multiCgraCols}). ` +
    'Please resize Multi-CGRA to 1x1, or run the local Docker image (ghcr.io/tancheng/cgra-flow:local-web-ui) for Multi-CGRA SVerilog.';

  const handleGenerate = useCallback(async () => {
    if (!architecture || !projectId) return;

    if (isMultiCgraInDemo) {
      setStatus('error');
      setSverilogText(null);
      setErrorMessage(multiCgraDemoMessage);
      return;
    }

    // Cancel any previous subscription before starting a new job
    unsubscribeRef.current?.();
    unsubscribeRef.current = null;

    setStatus('pending');
    setSverilogText(null);
    setErrorMessage(null);

    let jobId;
    let archKey;
    try {
      archKey = onBeforeGenerate ? await onBeforeGenerate() : JSON.stringify(architecture ?? null);
      jobId = await submitVerilogGenerationJob(projectId);
    } catch (err) {
      setStatus('error');
      setErrorMessage(err.message || 'Failed to submit job.');
      return;
    }

    setStatus('running');

    const unsubscribe = subscribeToJob(jobId, async ({ status: jobStatus, result, error }) => {
      if (jobStatus === 'success') {
        unsubscribeRef.current?.();
        unsubscribeRef.current = null;

        // Notify parent that SVerilog generation succeeded (enables Synthesize)
        onSverilogSuccess?.(archKey);

        // Fetch SVerilog text from the first uploaded file's public URL
        const files = result?.verilog_files ?? [];
        if (files.length > 0 && files[0].publicUrl) {
          try {
            const response = await fetch(files[0].publicUrl);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const text = await response.text();
            setSverilogText(text);
            setStatus('done');
          } catch (fetchErr) {
            setStatus('error');
            setErrorMessage(`Job completed but failed to load SVerilog file: ${fetchErr.message}`);
          }
        } else {
          // Fallback: display stdout when no files were uploaded
          setSverilogText(result?.stdout ?? '(No output)');
          setStatus('done');
        }
      } else if (jobStatus === 'failed') {
        unsubscribeRef.current?.();
        unsubscribeRef.current = null;
        setStatus('error');
        setErrorMessage(error || 'Verilog generation failed.');
      }
      // 'queued' / 'running' — keep spinner, nothing to do
    });

    unsubscribeRef.current = unsubscribe;
  }, [architecture, projectId, onSverilogSuccess, onBeforeGenerate, isMultiCgraInDemo, multiCgraDemoMessage]);

  useEffect(() => {
    if (autoTriggerKey > 0 && autoTriggerKey !== lastAutoTriggerRef.current && architecture && projectId) {
      lastAutoTriggerRef.current = autoTriggerKey;
      handleGenerate();
    }
  }, [autoTriggerKey, architecture, projectId, handleGenerate]);

  const isInFlight = status === 'pending' || status === 'running';
  const canGenerate = !!architecture && !!projectId && !isInFlight && !isMultiCgraInDemo;
  const tooltipTitle = !architecture
    ? 'No architecture loaded'
    : isMultiCgraInDemo
      ? multiCgraDemoMessage
      : demoMode
        ? 'Runs low-memory PyMTL3 SVerilog translation on the cloud runner (1x1 CGRA only)'
        : '';

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      {isMultiCgraInDemo && (
        <Alert severity="warning">{multiCgraDemoMessage}</Alert>
      )}
      {/* Generate button */}
      <Tooltip
        title={tooltipTitle}
        disableHoverListener={!tooltipTitle}
      >
        <span style={{ display: 'inline-block' }}>
          <Button
            variant="contained"
            size="small"
            disabled={!canGenerate}
            onClick={handleGenerate}
            sx={{ mb: 1 }}
            startIcon={
              isInFlight
                ? <CircularProgress size={16} color="inherit" />
                : <PlayArrowIcon />
            }
          >
            {isInFlight ? 'Generating\u2026' : 'Generate'}
          </Button>
        </span>
      </Tooltip>

      {/* Running hint */}
      {isInFlight && (
        <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'center' }}>
          This may take a minute…
        </Typography>
      )}

      {/* Error state */}
      {status === 'error' && (
        <Alert severity="error" sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
          {errorMessage}
        </Alert>
      )}

      {/* Code viewer — shown in idle (placeholder) and done (real SVerilog) states */}
      {(status === 'idle' || status === 'done') && (
        <Box
          component="pre"
          sx={{
            m: 0,
            p: 2,
            background: '#1e1e1e',
            color: '#d4d4d4',
            fontFamily: 'monospace',
            fontSize: '0.8rem',
            lineHeight: 1.6,
            overflow: 'auto',
            maxHeight: '400px',
            borderRadius: 1,
            whiteSpace: 'pre',
          }}
        >
          {status === 'done' && sverilogText
            ? sverilogText
            : '// Click Generate to produce SVerilog for the current architecture.'}
        </Box>
      )}
    </Box>
  );
}

SverilogPanel.propTypes = {
  architecture: PropTypes.object,
  projectId: PropTypes.string,
  onSverilogSuccess: PropTypes.func,
  onBeforeGenerate: PropTypes.func,
  demoMode: PropTypes.bool,
  autoTriggerKey: PropTypes.number,
};

export default SverilogPanel;


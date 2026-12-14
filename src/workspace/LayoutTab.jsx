import { useState, useRef, useEffect } from 'react';
import PropTypes from 'prop-types';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Chip,
  Divider,
  Grid,
  LinearProgress,
  Typography,
  TextField,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Button,
  Paper,
  InputAdornment,
  IconButton,
  Tab,
  Tabs,
  Tooltip,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import FolderOpenIcon from '@mui/icons-material/FolderOpen';
import ReportPanel from './verification/ReportPanel';
import ByoGitHubActionsCard from './ByoGitHubActionsCard';
import { fetchLatestJob, submitLayoutJob, subscribeToJob } from './services/verificationService';

const LAYOUT_VIEW_TABS = [
  { key: 'all',        label: 'Full Layout' },
  { key: 'routing',    label: 'Routing' },
  { key: 'congestion', label: 'Congestion' },
  { key: 'clocks',     label: 'Clock Tree' },
  { key: 'placement',  label: 'Placement' },
  { key: 'ir_drop',    label: 'IR Drop' },
];

const SAMPLE_LAYOUT_IMAGES = {
  all:        '/sample-layout/final_all.webp',
  routing:    '/sample-layout/final_routing.webp',
  congestion: '/sample-layout/final_congestion.webp',
  clocks:     '/sample-layout/final_clocks.webp',
  placement:  '/sample-layout/final_placement.webp',
};

const SAMPLE_LAYOUT_SPEC =
  'Reference spec: 2×2 single CGRA · 16-bit integer (add + mem, 4 regs/bank, 4-entry ctrl mem) · ' +
  'nangate45 · 127,634 instances · 258,321 µm² (42% util) · 0 DRC / 0 timing violations · 5.64 GB peak RAM ' +
  '(Yosys slang + OpenROAD). Run locally with Docker to generate layouts for your own architecture.';

function LayoutTab({ projectId, sverilogReady, demoMode = false, architectureData = null }) {
  const [sdcPath, setSdcPath] = useState('');
  const [mkPath, setMkPath] = useState('');
  const [sdcFile, setSdcFile] = useState(null);
  const [mkFile, setMkFile] = useState(null);
  const [process, setProcess] = useState(
    import.meta.env.VITE_LOCAL_MODE === 'true' ? 'nangate45' : 'asap7'
  );
  const [jobId, setJobId] = useState(null);
  const [jobStatus, setJobStatus] = useState(null);
  const [jobProgress, setJobProgress] = useState(0);
  const [jobStage, setJobStage] = useState('');
  const [imageUrl, setImageUrl] = useState(null);
  const [layoutImages, setLayoutImages] = useState({});
  const [activeView, setActiveView] = useState('all');
  const [jobError, setJobError] = useState(null);
  const [jobLog, setJobLog] = useState(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [timeCost, setTimeCost] = useState(null);

  const sdcInputRef = useRef(null);
  const mkInputRef = useRef(null);
  const jobStartRef = useRef(null);
  const timerRef = useRef(null);

  const formatElapsed = (sec) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return m > 0 ? `${m}m ${s}s` : `${s}s`;
  };

  const handleRun = async () => {
    if (demoMode) return;
    setJobStatus('queued');
    setJobProgress(0);
    setJobStage('');
    setImageUrl(null);
    setLayoutImages({});
    setActiveView('all');
    setJobError(null);
    setJobLog(null);
    setElapsedSec(0);
    setTimeCost(null);
    jobStartRef.current = Date.now();
    try {
      const sdcContent = sdcFile ? await sdcFile.text() : null;
      const mkContent  = mkFile  ? await mkFile.text()  : null;
      const id = await submitLayoutJob(projectId, sdcContent, mkContent, process);
      setJobId(id);
    } catch (err) {
      setJobStatus('failed');
      setJobError(err.message || 'Failed to submit layout job');
    }
  };

  // Client-side elapsed-time ticker
  useEffect(() => {
    if (jobStatus === 'queued' || jobStatus === 'running') {
      timerRef.current = setInterval(() => {
        if (jobStartRef.current) {
          setElapsedSec(Math.floor((Date.now() - jobStartRef.current) / 1000));
        }
      }, 1000);
      return () => clearInterval(timerRef.current);
    } else {
      clearInterval(timerRef.current);
    }
  }, [jobStatus]);

  // Hydrate the latest layout job for this project on mount / reload so
  // completed layout images and running P&R jobs survive page refreshes.
  useEffect(() => {
    if (demoMode || !projectId) return undefined;
    let cancelled = false;
    fetchLatestJob(projectId, 'layout').then((job) => {
      if (cancelled || !job) return;
      const info = job.info || {};
      if (job.status === 'success') {
        setJobStatus('success');
        if (info.progress !== undefined) setJobProgress(info.progress);
        if (info.stage !== undefined) setJobStage(info.stage);
        if (info.imageUrl) setImageUrl(info.imageUrl);
        if (info.images && typeof info.images === 'object') {
          setLayoutImages(info.images);
          const firstKey = LAYOUT_VIEW_TABS.find((t) => info.images[t.key])?.key;
          if (firstKey) setActiveView(firstKey);
        }
        if (info.timeCost !== undefined) setTimeCost(info.timeCost);
        if (info.log) setJobLog(info.log);
      } else if (job.status === 'queued' || job.status === 'running') {
        setJobStatus(job.status);
        if (info.progress !== undefined) setJobProgress(info.progress);
        if (info.stage !== undefined) setJobStage(info.stage);
        if (job.started_at) {
          const startedMs = Date.parse(job.started_at);
          if (!Number.isNaN(startedMs)) {
            jobStartRef.current = startedMs;
            setElapsedSec(Math.max(0, Math.floor((Date.now() - startedMs) / 1000)));
          }
        }
        setJobId(job.id);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [demoMode, projectId]);

  useEffect(() => {
    if (!jobId) return;
    const unsubscribe = subscribeToJob(jobId, (update) => {
      setJobStatus(update.status);
      if (update.result) {
        if (update.result.progress !== undefined) setJobProgress(update.result.progress);
        if (update.result.stage   !== undefined) setJobStage(update.result.stage);
        if (update.result.imageUrl)              setImageUrl(update.result.imageUrl);
        if (update.result.images && typeof update.result.images === 'object') {
          setLayoutImages(update.result.images);
          const firstKey = LAYOUT_VIEW_TABS.find((t) => update.result.images[t.key])?.key;
          if (firstKey) setActiveView(firstKey);
        }
        if (update.result.timeCost !== undefined) setTimeCost(update.result.timeCost);
        if (update.result.log)                   setJobLog(update.result.log);
      }
      if (update.error) setJobError(update.error);
    });
    return () => unsubscribe();
  }, [jobId]);

  return (
    <Box
      sx={{
        height: '100%',
        p: { xs: 1.25, md: 2 },
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        gap: 1.5,
        overflowY: { xs: 'auto', md: 'hidden' }
      }}
    >
      {demoMode && (
        <>
          <Alert severity="info" sx={{ py: { xs: 0.5, md: 1 } }}>
            Online Demo Mode: Yosys synthesis (Area/Power) and OpenROAD Place &amp; Route require a Docker runner. Use the local Docker image or dispatch on your own free GitHub Actions runner below.
          </Alert>
          <ByoGitHubActionsCard platform={process} architectureData={architectureData} />
        </>
      )}
      <Grid container spacing={2} sx={{ flex: { xs: '0 0 auto', md: 1 }, minHeight: 0 }}>
        {/* Left column: Report Area/Power */}
        <Grid
          size={{ xs: 12, md: 'grow' }}
          sx={{ height: { xs: 'auto', md: '100%' }, overflow: { xs: 'visible', md: 'auto' } }}
        >
          <Accordion defaultExpanded>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Typography variant="subtitle1" fontWeight="bold">Report Area/Power</Typography>
            </AccordionSummary>
            <AccordionDetails>
              <ReportPanel
                projectId={projectId}
                sverilogReady={sverilogReady}
                demoMode={demoMode}
              />
            </AccordionDetails>
          </Accordion>
        </Grid>

        <Divider orientation="vertical" flexItem sx={{ display: { xs: 'none', md: 'block' } }} />

        {/* Right column: Place and Route */}
        <Grid
          size={{ xs: 12, md: 'grow' }}
          sx={{ height: { xs: 'auto', md: '100%' }, overflow: { xs: 'visible', md: 'auto' } }}
        >
          <Paper elevation={2} sx={{ p: { xs: 2, md: 3 }, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Typography variant="h6">Place and Route</Typography>

            {/* Hidden file inputs */}
            <input
              ref={sdcInputRef}
              type="file"
              accept=".sdc"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files[0];
                if (f) { setSdcFile(f); setSdcPath(f.name); }
              }}
            />
            <input
              ref={mkInputRef}
              type="file"
              accept=".mk"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files[0];
                if (f) { setMkFile(f); setMkPath(f.name); }
              }}
            />

            <TextField
              label="Constraint (constraint.sdc)"
              placeholder="Click to select constraint.sdc..."
              value={sdcPath}
              disabled={demoMode}
              onClick={() => !demoMode && sdcInputRef.current.click()}
              inputProps={{ readOnly: true, style: { cursor: demoMode ? 'not-allowed' : 'pointer' } }}
              fullWidth
              size="small"
              InputProps={{
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton size="small" disabled={demoMode} onClick={() => !demoMode && sdcInputRef.current.click()}>
                      <FolderOpenIcon fontSize="small" />
                    </IconButton>
                  </InputAdornment>
                ),
              }}
            />

            <TextField
              label="Config (config.mk)"
              placeholder="Click to select config.mk..."
              value={mkPath}
              disabled={demoMode}
              onClick={() => !demoMode && mkInputRef.current.click()}
              inputProps={{ readOnly: true, style: { cursor: demoMode ? 'not-allowed' : 'pointer' } }}
              fullWidth
              size="small"
              InputProps={{
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton size="small" disabled={demoMode} onClick={() => !demoMode && mkInputRef.current.click()}>
                      <FolderOpenIcon fontSize="small" />
                    </IconButton>
                  </InputAdornment>
                ),
              }}
            />

            <FormControl fullWidth size="small" disabled={demoMode}>
              <InputLabel>Process</InputLabel>
              <Select
                value={process}
                label="Process"
                onChange={(e) => setProcess(e.target.value)}
              >
                <MenuItem value="asap7">asap7</MenuItem>
                <MenuItem value="nangate45">nangate45</MenuItem>
                <MenuItem value="sky130hd">sky130hd</MenuItem>
              </Select>
            </FormControl>

            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <Tooltip
                title={demoMode ? 'OpenROAD Place & Route is only available with a local Docker runner' : ''}
                disableHoverListener={!demoMode}
              >
                <span style={{ display: 'inline-block' }}>
                  <Button
                    variant="contained"
                    onClick={handleRun}
                    disabled={demoMode || jobStatus === 'queued' || jobStatus === 'running'}
                  >
                    RTL → Layout
                  </Button>
                </span>
              </Tooltip>
            </Box>

            {(jobStatus === 'queued' || jobStatus === 'running') && (
              <Box sx={{ mt: 1 }}>
                <LinearProgress variant="determinate" value={jobProgress} />
                <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 0.5 }}>
                  <Typography variant="caption" color="text.secondary">
                    {jobStage || 'queued'}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {formatElapsed(elapsedSec)} elapsed
                  </Typography>
                </Box>
              </Box>
            )}

            {jobStatus === 'failed' && (
              <Box sx={{ mt: 1 }}>
                {timeCost !== null && (
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
                    Failed after {formatElapsed(Math.round(timeCost))}
                  </Typography>
                )}
                {jobError && <Alert severity="error" sx={{ mb: 1 }}>{jobError}</Alert>}
                {jobLog && (
                  <Box sx={{
                    p: 1,
                    bgcolor: 'grey.900',
                    color: 'grey.100',
                    borderRadius: 1,
                    overflow: 'auto',
                    maxHeight: 300,
                    fontFamily: 'monospace',
                    fontSize: '0.75rem',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-all',
                  }}>
                    {jobLog}
                  </Box>
                )}
              </Box>
            )}
          </Paper>

          {((jobStatus === 'success' && (imageUrl || Object.keys(layoutImages).length > 0)) || demoMode) && (() => {
            const isSample = demoMode && jobStatus !== 'success';
            const displayImages = isSample ? SAMPLE_LAYOUT_IMAGES : layoutImages;
            const availableTabs = LAYOUT_VIEW_TABS.filter((t) => displayImages[t.key]);
            const currentKey = displayImages[activeView] ? activeView : (availableTabs[0]?.key || 'all');
            const currentSrc = displayImages[currentKey] || (isSample ? null : imageUrl);
            const currentLabel = LAYOUT_VIEW_TABS.find((t) => t.key === currentKey)?.label || 'Layout result';
            return (
              <Box sx={{ mt: 2 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1.5, mb: 0.75 }}>
                  <Typography variant="h6">
                    {isSample ? 'Sample Reference Layout' : 'Layout Result'}
                  </Typography>
                  {isSample ? (
                    <Chip label="Online Demo Preview" size="small" color="info" variant="outlined" />
                  ) : (
                    timeCost !== null && (
                      <Typography variant="caption" color="text.secondary">
                        Completed in {formatElapsed(Math.round(timeCost))}
                      </Typography>
                    )
                  )}
                </Box>
                {isSample && (
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1.25 }}>
                    {SAMPLE_LAYOUT_SPEC}
                  </Typography>
                )}
                {availableTabs.length > 1 && (
                  <Tabs
                    value={currentKey}
                    onChange={(_, val) => setActiveView(val)}
                    variant="scrollable"
                    scrollButtons="auto"
                    sx={{ mb: 1.5, borderBottom: 1, borderColor: 'divider', minHeight: 36 }}
                  >
                    {availableTabs.map((t) => (
                      <Tab key={t.key} value={t.key} label={t.label} sx={{ minHeight: 36, py: 0.5, textTransform: 'none' }} />
                    ))}
                  </Tabs>
                )}
                {currentSrc && (
                  <Box
                    component="img"
                    src={currentSrc}
                    alt={currentLabel}
                    sx={{ width: '100%', maxWidth: 800, display: 'block', borderRadius: 1 }}
                  />
                )}
              </Box>
            );
          })()}
        </Grid>
      </Grid>
    </Box>
  );
}

LayoutTab.propTypes = {
  projectId: PropTypes.string,
  sverilogReady: PropTypes.bool,
  demoMode: PropTypes.bool,
};

export default LayoutTab;

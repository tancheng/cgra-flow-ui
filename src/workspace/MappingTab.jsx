import { useCallback, useMemo, useRef, useState } from 'react';
import {
  Box,
  Button,
  Chip,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme
} from '@mui/material';
import PropTypes from 'prop-types';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ErrorIcon from '@mui/icons-material/Error';
import HourglassEmptyIcon from '@mui/icons-material/HourglassEmpty';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import DownloadIcon from '@mui/icons-material/Download';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import TimelineIcon from '@mui/icons-material/Timeline';
import DotGraph from './DotGraph';
import DependencyGraph from './DependencyGraph';
import MappingInstructionGrid from './MappingInstructionGrid';
import { buildDependencyGraph, findNodeIdForInstruction } from './dependencyGraphUtils';
import { supabase } from '../lib/supabase';

/**
 * Convert instruction opcode to graph node label pattern
 * Instruction opcodes like "GRANT_ONCE" map to "neura.grant_once" in the graph
 */
function opcodeToGraphPattern(opcode) {
  if (!opcode) return null;
  // Convert UPPER_CASE to lower_case and prefix with "neura."
  const lowerOpcode = opcode.toLowerCase();
  return `neura.${lowerOpcode}`;
}

/**
 * Turns the mapper's reason into what to change in the Design tab.
 */
function mappingFailureHint(error) {
  if (!error) return null;
  const minII = error.match(/minimum II (\d+)/);
  if (minII && /control memory items/.test(error)) {
    return `Set the CGRA's Configuration Memory Entries (1. Design) to at least ${minII[1]}, or add tiles to lower the II.`;
  }
  if (/is not supported by any tile/.test(error)) {
    return 'Enable that functional unit on at least one PE (1. Design).';
  }
  if (/no mapping found for any II/.test(error)) {
    return 'Try more Configuration Memory Entries, more PEs, or more links between PEs (1. Design).';
  }
  return null;
}

function MappingTab({
  latestMappingJob,
  graphData,
  instructionData,
  isLocked,
  onStartMapping,
  onGenerateSverilog,
  onRunTests,
  selectedBenchmarkNames,
  currentBenchmark,
  onSelectBenchmark,
  customKernel = null,
  onUploadCustomKernel,
  onClearCustomKernel
}) {
  const fileInputRef = useRef(null);
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const [mobilePane, setMobilePane] = useState('both');
  // Graph view mode: 'dataflow' (DotGraph) or 'dependency' (DependencyGraph)
  const [graphViewMode, setGraphViewMode] = useState('dependency');

  // Track hovered instruction to highlight corresponding graph nodes
  const [hoveredOpcodes, setHoveredOpcodes] = useState([]);
  const [highlightedNodeId, setHighlightedNodeId] = useState(null);

  // Track current animation slide (index_per_ii) from instruction grid
  const [currentAnimationSlide, setCurrentAnimationSlide] = useState(null);

  // Jump target from clicking on dependency graph nodes
  const [jumpTarget, setJumpTarget] = useState(null);

  // Build dependency graph nodes for linking (memoized)
  const dependencyNodes = useMemo(() => {
    if (!instructionData || !currentBenchmark || !instructionData[currentBenchmark]) {
      return [];
    }
    const { nodes } = buildDependencyGraph(instructionData[currentBenchmark]);
    return nodes;
  }, [instructionData, currentBenchmark]);

  // Handle hover events from the instruction grid
  const handleInstructionHover = useCallback((instruction) => {
    if (!instruction) {
      setHoveredOpcodes([]);
      setHighlightedNodeId(null);
      return;
    }
    // For DotGraph (existing) - extract opcodes for pattern matching
    const opcodes = instruction.operations
      ?.map((op) => opcodeToGraphPattern(op.opcode))
      .filter(Boolean) || [];
    setHoveredOpcodes(opcodes);

    // For DependencyGraph (new) - find exact node ID for 1-to-1 linking
    const nodeId = findNodeIdForInstruction(dependencyNodes, instruction);
    setHighlightedNodeId(nodeId);
  }, [dependencyNodes]);

  // Handle graph view mode toggle
  const handleGraphViewModeChange = useCallback((_, newMode) => {
    if (newMode !== null) {
      setGraphViewMode(newMode);
    }
  }, []);

  // Handle slide (index_per_ii) changes from the instruction grid animation
  const handleSlideChange = useCallback((slide) => {
    setCurrentAnimationSlide(slide);
  }, []);

  // Handle clicks on dependency graph nodes - jump to that slide (index_per_ii) and highlight PE
  const handleNodeClick = useCallback((nodeInfo) => {
    if (isMobile && mobilePane === 'graph') {
      setMobilePane('grid');
    }
    setJumpTarget({
      indexPerII: nodeInfo.indexPerII,
      pe: nodeInfo.pe,
      id: Date.now() // Unique ID to trigger effect even if same node clicked twice
    });
  }, [isMobile, mobilePane]);

  const getJobStatusDisplay = () => {
    if (!latestMappingJob) return null;
    const status = latestMappingJob.status;
    const rawBenchmarks = latestMappingJob.info?.benchmarks;
    const benchmarks = Array.isArray(rawBenchmarks)
      ? rawBenchmarks.join(', ')
      : rawBenchmarks && typeof rawBenchmarks === 'object' && Object.keys(rawBenchmarks).length > 0
        ? Object.keys(rawBenchmarks).join(', ')
        : 'N/A';
    const jobPackage = latestMappingJob.info?.job_package;
    const packageUrl = (() => {
      if (!jobPackage) return null;
      if (jobPackage.publicUrl) return jobPackage.publicUrl;
      if (jobPackage.path && jobPackage.bucket) {
        const { data } = supabase.storage.from(jobPackage.bucket).getPublicUrl(jobPackage.path);
        return data?.publicUrl || null;
      }
      return null;
    })();

    const statusConfig = {
      queued: { icon: <HourglassEmptyIcon fontSize="small" />, color: 'info', label: 'Queued' },
      running: { icon: <PlayArrowIcon fontSize="small" />, color: 'warning', label: 'Running' },
      success: { icon: <CheckCircleIcon fontSize="small" />, color: 'success', label: 'Success' },
      failed: { icon: <ErrorIcon fontSize="small" />, color: 'error', label: 'Failed' },
      cancelled: { icon: <ErrorIcon fontSize="small" />, color: 'default', label: 'Cancelled' }
    };

    const config = statusConfig[status] || statusConfig.cancelled;

    // Each failed kernel shows the mapper's reason (e.g. the minimum II exceeds
    // the config memory entries, or no tile has a needed functional unit).
    const failedBenchmarks =
      rawBenchmarks && typeof rawBenchmarks === 'object' && !Array.isArray(rawBenchmarks)
        ? Object.entries(rawBenchmarks).filter(([, result]) => result?.status === 'failed')
        : [];

    return (
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 2, flexWrap: 'wrap' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            Latest Job:
          </Typography>
          <Chip
            size="small"
            icon={config.icon}
            label={config.label}
            color={config.color}
            variant="outlined"
          />
        </Box>
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          Benchmarks: {benchmarks}
        </Typography>
        {failedBenchmarks.length > 0 ? (
          <Box data-testid="mapping-failure-reasons" sx={{ flexBasis: '100%', display: 'flex', flexDirection: 'column', gap: 0.5 }}>
            {failedBenchmarks.map(([name, result]) => (
              <Typography
                key={name}
                variant="body2"
                sx={{ color: 'error.main', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
              >
                <strong>{name.toUpperCase()}</strong> failed to map: {result.error || 'the mapper reported no reason'}
                {mappingFailureHint(result.error) && (
                  <Box component="span" sx={{ display: 'block', color: 'text.secondary' }}>
                    {mappingFailureHint(result.error)}
                  </Box>
                )}
              </Typography>
            ))}
          </Box>
        ) : (
          latestMappingJob.error_message && (
            <Typography variant="body2" sx={{ color: 'error.main', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
              Error: {latestMappingJob.error_message}
            </Typography>
          )
        )}
        {packageUrl && (
          <Button
            size="small"
            variant="outlined"
            startIcon={<DownloadIcon fontSize="small" />}
            href={packageUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Download
          </Button>
        )}
      </Box>
    );
  };

  const hasGraphData = Object.keys(graphData).length > 0 && currentBenchmark && graphData[currentBenchmark];
  const hasInstructionData = instructionData && currentBenchmark && instructionData[currentBenchmark];

  // Build ordered list of benchmarks with results or selection for quick switching
  const viewableBenchmarks = useMemo(() => {
    const set = new Set();
    const jobBenchmarks = latestMappingJob?.info?.benchmarks;
    if (Array.isArray(jobBenchmarks)) {
      jobBenchmarks.forEach((b) => set.add(b));
    } else if (jobBenchmarks && typeof jobBenchmarks === 'object') {
      Object.keys(jobBenchmarks).forEach((b) => set.add(b));
    }
    Object.keys(instructionData || {}).forEach((b) => set.add(b));
    Object.keys(graphData || {}).forEach((b) => set.add(b));
    selectedBenchmarkNames.forEach((b) => set.add(b));
    return Array.from(set);
  }, [latestMappingJob, instructionData, graphData, selectedBenchmarkNames]);

  const jobResultsMap =
    latestMappingJob?.info?.benchmarks && !Array.isArray(latestMappingJob.info.benchmarks)
      ? latestMappingJob.info.benchmarks
      : {};

  const showGraphPane = !isMobile || mobilePane !== 'grid' || !(hasGraphData || hasInstructionData);
  const showGridPane = (hasGraphData || hasInstructionData) && (!isMobile || mobilePane !== 'graph');

  return (
    <Box
      sx={{
        height: '100%',
        display: { xs: 'flex', md: 'grid' },
        flexDirection: 'column',
        gridTemplateRows: viewableBenchmarks.length > 1 ? 'auto 1fr auto' : '1fr auto',
        gap: 1.5,
        p: { xs: 1.25, md: 2 },
        overflowY: { xs: 'auto', md: 'hidden' },
        overflowX: 'hidden'
      }}
    >
      {viewableBenchmarks.length > 1 && (
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            flexWrap: 'wrap',
            px: 1.5,
            py: 0.75,
            borderRadius: 1,
            bgcolor: 'rgba(148, 163, 184, 0.08)',
            border: '1px solid',
            borderColor: 'divider'
          }}
        >
          <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600 }}>
            Mapped Kernels ({viewableBenchmarks.length}):
          </Typography>
          {viewableBenchmarks.map((name) => {
            const res = jobResultsMap[name];
            const ii = res?.compiled_ii ?? instructionData?.[name]?.array_config?.compiled_ii ?? null;
            const isFailed = res?.status === 'failed';
            const isSuccess = res?.status === 'success' || Boolean(instructionData?.[name]);
            const isActive = name === currentBenchmark;
            const label = ii != null ? `${name.toUpperCase()} · II=${ii}` : name.toUpperCase();
            const chip = (
              <Chip
                key={name}
                size="small"
                clickable={Boolean(onSelectBenchmark)}
                onClick={() => onSelectBenchmark?.(name)}
                icon={
                  isFailed ? (
                    <ErrorIcon fontSize="small" />
                  ) : isSuccess ? (
                    <CheckCircleIcon fontSize="small" />
                  ) : undefined
                }
                label={label}
                color={isFailed ? 'error' : isActive ? 'primary' : 'default'}
                variant={isActive ? 'filled' : 'outlined'}
                sx={{ fontWeight: isActive ? 600 : 400 }}
              />
            );
            return isFailed && res?.error ? (
              <Tooltip key={name} title={res.error}>
                {chip}
              </Tooltip>
            ) : (
              chip
            );
          })}
        </Box>
      )}

      {isMobile && (hasGraphData || hasInstructionData) && (
        <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
          <ToggleButtonGroup
            size="small"
            exclusive
            value={mobilePane}
            onChange={(_, next) => {
              if (next) setMobilePane(next);
            }}
            aria-label="Mobile mapping view mode"
            sx={{
              '& .MuiToggleButton-root': {
                py: 0.25,
                px: 1.25,
                fontSize: '0.75rem',
                textTransform: 'none'
              }
            }}
          >
            <ToggleButton value="both">Both</ToggleButton>
            <ToggleButton value="graph">Graph</ToggleButton>
            <ToggleButton value="grid">PE Grid</ToggleButton>
          </ToggleButtonGroup>
        </Box>
      )}

      {/* Top section: split left/right on desktop, stacked/switchable on mobile */}
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: {
            xs: '1fr',
            md: hasGraphData || hasInstructionData ? '1fr 1fr' : '1fr'
          },
          gap: 2,
          flex: { xs: '0 0 auto', md: 'initial' },
          minHeight: 0,
          overflow: { xs: 'visible', md: 'hidden' }
        }}
      >
        {/* Left panel: Graph View (Dataflow or Dependency) */}
        {showGraphPane && (
          <Box
            sx={{
              display: 'flex',
              flexDirection: 'column',
              height: { xs: hasGraphData || hasInstructionData ? 380 : 220, md: 'auto' },
              minHeight: 0,
              border: '1px solid',
              borderColor: 'divider',
              borderRadius: 1,
              overflow: 'hidden',
              bgcolor: 'rgba(15, 23, 42, 0.3)'
            }}
          >
            <Box
              sx={{
                p: { xs: 1, md: 1.5 },
                borderBottom: '1px solid',
                borderColor: 'divider',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center'
              }}
            >
              <Typography variant="subtitle2" sx={{ color: 'text.secondary' }}>
                {graphViewMode === 'dataflow' ? 'Dataflow Graph' : 'Dependency Graph'}
              </Typography>
              {hasInstructionData && (
                <ToggleButtonGroup
                  value={graphViewMode}
                  exclusive
                  onChange={handleGraphViewModeChange}
                  size="small"
                  sx={{ '& .MuiToggleButton-root': { py: 0.5, px: 1 } }}
                >
                  <ToggleButton value="dataflow">
                    <Tooltip title="Algorithm dataflow (graphviz)">
                      <AccountTreeIcon fontSize="small" />
                    </Tooltip>
                  </ToggleButton>
                  <ToggleButton value="dependency">
                    <Tooltip title="Compute dependencies (1-to-1 PE linking)">
                      <TimelineIcon fontSize="small" />
                    </Tooltip>
                  </ToggleButton>
                </ToggleButtonGroup>
              )}
            </Box>
            <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', p: { xs: 1, md: 1.5 } }}>
              {graphViewMode === 'dataflow' ? (
                // Dataflow Graph (existing DotGraph)
                hasGraphData ? (
                  graphData[currentBenchmark].map((g) => (
                    <Box key={g.file} sx={{ mb: 2 }}>
                      <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 1 }}>
                        {g.file}
                      </Typography>
                      <DotGraph graph={g.json} highlightedPatterns={hoveredOpcodes} />
                    </Box>
                  ))
                ) : (
                  <Box
                    sx={{
                      height: '100%',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'text.secondary',
                      textAlign: 'center',
                      p: 3
                    }}
                  >
                    <Typography variant="body2" sx={{ mb: 2 }}>
                      No mapping results available
                    </Typography>
                    <Typography variant="caption">
                      Select benchmarks and click &quot;Start Mapping&quot; to generate results
                    </Typography>
                  </Box>
                )
              ) : (
                // Dependency Graph (new)
                hasInstructionData ? (
                  <DependencyGraph
                    instructionData={instructionData[currentBenchmark]}
                    highlightedNodeId={highlightedNodeId}
                    currentSlide={currentAnimationSlide}
                    onNodeClick={handleNodeClick}
                  />
                ) : (
                  <Box
                    sx={{
                      height: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'text.secondary'
                    }}
                  >
                    <Typography variant="body2">No instruction data available</Typography>
                  </Box>
                )
              )}
            </Box>
          </Box>
        )}

        {/* Right panel: Instruction Mapping Grid (only show if we have data) */}
        {showGridPane && (
          <Box
            sx={{
              display: 'flex',
              flexDirection: 'column',
              height: { xs: 420, md: 'auto' },
              minHeight: 0,
              border: '1px solid',
              borderColor: 'divider',
              borderRadius: 1,
              overflow: 'hidden',
              bgcolor: 'rgba(15, 23, 42, 0.3)'
            }}
          >
            <Box sx={{ p: { xs: 1, md: 1.5 }, borderBottom: '1px solid', borderColor: 'divider' }}>
              <Typography variant="subtitle2" sx={{ color: 'text.secondary' }}>
                PE Instruction Mapping
              </Typography>
            </Box>
            <Box sx={{ flex: 1, minHeight: 0, overflow: 'hidden', p: { xs: 1, md: 1.5 } }}>
              {hasInstructionData ? (
                <MappingInstructionGrid
                  instructionData={instructionData[currentBenchmark]}
                  onInstructionHover={handleInstructionHover}
                  onSlideChange={handleSlideChange}
                  jumpTarget={jumpTarget}
                />
              ) : (
                <Box
                  sx={{
                    height: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'text.secondary'
                  }}
                >
                  <Typography variant="body2">No instruction data available</Typography>
                </Box>
              )}
            </Box>
          </Box>
        )}
      </Box>

      {/* Bottom section: Job Status and Controls */}
      <Box
        sx={{
          p: { xs: 1.25, md: 2 },
          bgcolor: 'rgba(148, 163, 184, 0.1)',
          borderRadius: 1,
          display: 'flex',
          flexDirection: 'column',
          gap: { xs: 1.25, md: 2 }
        }}
      >
        {/* Job status */}
        {getJobStatusDisplay()}

        {/* Benchmark selection and Start button */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
          {customKernel ? (
            <Chip
              size="small"
              color="secondary"
              label={`Custom: ${customKernel.filename}`}
              onDelete={isLocked ? undefined : onClearCustomKernel}
            />
          ) : (
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              Selected: {selectedBenchmarkNames.length > 0 ? selectedBenchmarkNames.join(', ') : 'None'}
            </Typography>
          )}
          {currentBenchmark && (
            <Chip
              size="small"
              label={`Viewing: ${currentBenchmark}`}
              color="primary"
              variant="outlined"
            />
          )}
          <Box sx={{ flex: 1 }} />
          {onUploadCustomKernel && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".c,.cpp,.cc,.cxx,.mlir"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onUploadCustomKernel(file);
                  e.target.value = '';
                }}
              />
              <Tooltip title="Upload your own .c, .cpp, or .mlir file (C/C++ function name must contain 'kernel')">
                <span>
                  <Button
                    variant="outlined"
                    size="small"
                    disabled={isLocked}
                    onClick={() => fileInputRef.current?.click()}
                    startIcon={<UploadFileIcon />}
                  >
                    Upload .c/.cpp/.mlir
                  </Button>
                </span>
              </Tooltip>
            </>
          )}
          <Button
            variant="contained"
            disabled={isLocked || (!customKernel && selectedBenchmarkNames.length === 0)}
            onClick={onStartMapping}
            startIcon={<PlayArrowIcon />}
          >
            Start Mapping
          </Button>
          {onRunTests && (
            <Tooltip title="Save and jump to 3. Verification to run PyMTL3 RTL tests">
              <span>
                <Button
                  variant="outlined"
                  color="success"
                  disabled={isLocked}
                  onClick={onRunTests}
                  startIcon={<PlayArrowIcon />}
                >
                  Run Tests
                </Button>
              </span>
            </Tooltip>
          )}
          {onGenerateSverilog && (
            <Tooltip title="Save and jump to 3. Verification to generate SVerilog">
              <span>
                <Button
                  variant="outlined"
                  color="info"
                  disabled={isLocked}
                  onClick={onGenerateSverilog}
                  startIcon={<PlayArrowIcon />}
                >
                  Generate SVerilog
                </Button>
              </span>
            </Tooltip>
          )}
        </Box>
      </Box>
    </Box>
  );
}

MappingTab.propTypes = {
  latestMappingJob: PropTypes.shape({
    status: PropTypes.string,
    error_message: PropTypes.string,
    info: PropTypes.shape({
      benchmarks: PropTypes.oneOfType([PropTypes.array, PropTypes.object]),
      job_package: PropTypes.shape({
        publicUrl: PropTypes.string,
        path: PropTypes.string,
        bucket: PropTypes.string
      })
    })
  }),
  graphData: PropTypes.object.isRequired,
  instructionData: PropTypes.object,
  isLocked: PropTypes.bool.isRequired,
  onStartMapping: PropTypes.func.isRequired,
  onGenerateSverilog: PropTypes.func,
  onRunTests: PropTypes.func,
  selectedBenchmarkNames: PropTypes.arrayOf(PropTypes.string).isRequired,
  currentBenchmark: PropTypes.string,
  onSelectBenchmark: PropTypes.func,
  customKernel: PropTypes.shape({
    name: PropTypes.string,
    filename: PropTypes.string,
    content: PropTypes.string
  }),
  onUploadCustomKernel: PropTypes.func,
  onClearCustomKernel: PropTypes.func
};

export default MappingTab;

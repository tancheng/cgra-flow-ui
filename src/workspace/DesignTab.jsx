import { useRef, useState } from 'react';
import {
  Box,
  Button,
  Chip,
  FormControl,
  IconButton,
  MenuItem,
  Select,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme
} from '@mui/material';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import PropTypes from 'prop-types';
import MainCanvas from './MainCanvas';
import SidePanel from './SidePanel';

function DesignTab({
  architecture,
  selection,
  onSelectionChange,
  onPropertyChange,
  onApplyAIConfig,
  mappingInfo,
  disabled,
  onCompileAndMap,
  selectedBenchmarkNames = [],
  availableBenchmarkNames = [],
  currentBenchmark = '',
  onSelectBenchmark,
  customKernel = null,
  onUploadCustomKernel,
  onClearCustomKernel,
  projectId = null,
  onSaveProject = null,
  onSetCustomKernel = null
}) {
  const fileInputRef = useRef(null);
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const [mobilePane, setMobilePane] = useState('split');

  const dropdownValue =
    currentBenchmark && availableBenchmarkNames.includes(currentBenchmark)
      ? currentBenchmark
      : selectedBenchmarkNames[0] || availableBenchmarkNames[0] || 'fir';
  const canCompile = !disabled && Boolean(customKernel || selectedBenchmarkNames.length > 0 || dropdownValue) && Boolean(onCompileAndMap);
  const benchmarkSummary =
    customKernel
      ? customKernel.filename
      : selectedBenchmarkNames.length > 0 ? selectedBenchmarkNames.join(', ') : dropdownValue;

  const selectionLabel = !selection
    ? 'Device'
    : selection.type === 'cgra'
      ? `CGRA: ${selection.id}`
      : selection.type === 'pe'
        ? `PE: ${selection.id}`
        : 'Device';

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file && onUploadCustomKernel) {
      onUploadCustomKernel(file);
    }
    e.target.value = '';
  };

  const showCanvas = !isMobile || mobilePane !== 'config';
  const showInspector = !isMobile || mobilePane !== 'canvas';

  return (
    <Box
      sx={{
        height: '100%',
        width: '100%',
        display: 'flex',
        flexDirection: { xs: 'column', md: 'row' },
        overflow: 'hidden'
      }}
    >
      {/* Canvas Area - 70% on desktop, adjustable height on mobile */}
      <Box
        sx={{
          display: showCanvas ? 'block' : 'none',
          flex: isMobile
            ? mobilePane === 'canvas'
              ? '1 1 auto'
              : '0 0 43%'
            : '0 0 70%',
          height: { xs: 'auto', md: '100%' },
          minHeight: 0,
          position: 'relative',
          overflow: 'hidden'
        }}
      >
        <MainCanvas
          architecture={architecture}
          selection={selection}
          onSelectionChange={onSelectionChange}
        />
      </Box>

      {/* Mobile-only pane switcher & active selection chip */}
      {isMobile && (
        <Box
          sx={{
            px: 1.25,
            py: 0.75,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 1,
            borderTop: showCanvas ? '1px solid' : 'none',
            borderBottom: showInspector ? '1px solid' : 'none',
            borderColor: 'divider',
            bgcolor: 'rgba(15, 23, 42, 0.85)'
          }}
        >
          <Chip
            size="small"
            label={selectionLabel}
            color={selection ? 'primary' : 'default'}
            variant={selection ? 'filled' : 'outlined'}
            onDelete={selection ? () => onSelectionChange(null) : undefined}
            onClick={() => {
              if (mobilePane === 'canvas') setMobilePane('split');
            }}
            sx={{ maxWidth: 165, fontSize: '0.75rem' }}
          />
          <ToggleButtonGroup
            size="small"
            exclusive
            value={mobilePane}
            onChange={(_, next) => {
              if (next) setMobilePane(next);
            }}
            aria-label="Mobile design layout mode"
            sx={{
              '& .MuiToggleButton-root': {
                py: 0.25,
                px: 1.25,
                fontSize: '0.75rem',
                textTransform: 'none'
              }
            }}
          >
            <ToggleButton value="split">Split</ToggleButton>
            <ToggleButton value="canvas">Canvas</ToggleButton>
            <ToggleButton value="config">Config</ToggleButton>
          </ToggleButtonGroup>
        </Box>
      )}

      {/* Side Panel - 30% on desktop, bottom pane on mobile */}
      <Box
        sx={{
          flex: isMobile
            ? showInspector
              ? '1 1 auto'
              : '0 0 auto'
            : '0 0 30%',
          height: { xs: 'auto', md: '100%' },
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          borderLeft: { xs: 'none', md: '1px solid' },
          borderColor: 'divider'
        }}
      >
        {showInspector && (
          <Box sx={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
            <SidePanel
              architecture={architecture}
              selection={selection}
              onPropertyChange={onPropertyChange}
              onApplyAIConfig={onApplyAIConfig}
              mappingInfo={mappingInfo}
              disabled={disabled}
              projectId={projectId}
              onSaveProject={onSaveProject}
              customKernel={customKernel}
              onSetCustomKernel={onSetCustomKernel}
            />
          </Box>
        )}

        {onCompileAndMap && (
          <Box
            sx={{
              p: { xs: 1, md: 1.5 },
              borderTop: '1px solid',
              borderColor: 'divider',
              bgcolor: 'rgba(148, 163, 184, 0.08)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 1
            }}
          >
            {customKernel ? (
              <Chip
                size="small"
                color="secondary"
                label={`Custom: ${customKernel.filename}`}
                onDelete={disabled ? undefined : onClearCustomKernel}
                sx={{ maxWidth: 165 }}
              />
            ) : availableBenchmarkNames.length > 0 && onSelectBenchmark ? (
              <FormControl size="small" sx={{ minWidth: 92, flex: 1 }} disabled={disabled}>
                <Select
                  value={dropdownValue}
                  onChange={(e) => onSelectBenchmark(e.target.value)}
                  displayEmpty
                  aria-label="Select kernel to compile and map"
                  sx={{ fontSize: '0.82rem', height: 34 }}
                >
                  {availableBenchmarkNames.map((name) => (
                    <MenuItem key={name} value={name} sx={{ fontSize: '0.85rem' }}>
                      {name.toUpperCase()}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            ) : (
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography
                  variant="caption"
                  sx={{ color: 'text.secondary', display: 'block', lineHeight: 1.2 }}
                >
                  Benchmarks
                </Typography>
                <Typography
                  variant="body2"
                  noWrap
                  title={benchmarkSummary}
                  sx={{ color: 'text.primary', fontWeight: 500 }}
                >
                  {benchmarkSummary}
                </Typography>
              </Box>
            )}
            {onUploadCustomKernel && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".c,.cpp,.cc,.cxx,.mlir"
                  style={{ display: 'none' }}
                  onChange={handleFileChange}
                />
                <Tooltip title="Upload custom .c / .cpp / .mlir kernel (function name must contain 'kernel' for C/C++)">
                  <span>
                    <IconButton
                      size="small"
                      disabled={disabled}
                      onClick={() => fileInputRef.current?.click()}
                      aria-label="Upload custom kernel"
                    >
                      <UploadFileIcon fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
              </>
            )}
            <Tooltip
              title={
                !customKernel && selectedBenchmarkNames.length === 0
                  ? 'Select a benchmark or upload a custom kernel first'
                  : 'Save architecture, compile & map, and jump to 2. Mapping'
              }
            >
              <span>
                <Button
                  variant="contained"
                  size="small"
                  disabled={!canCompile}
                  onClick={onCompileAndMap}
                  startIcon={<PlayArrowIcon />}
                  sx={{ whiteSpace: 'nowrap' }}
                >
                  Compile &amp; Map
                </Button>
              </span>
            </Tooltip>
          </Box>
        )}
      </Box>
    </Box>
  );
}

DesignTab.propTypes = {
  architecture: PropTypes.object,
  selection: PropTypes.object,
  onSelectionChange: PropTypes.func.isRequired,
  onPropertyChange: PropTypes.func.isRequired,
  onApplyAIConfig: PropTypes.func,
  mappingInfo: PropTypes.object,
  disabled: PropTypes.bool,
  onCompileAndMap: PropTypes.func,
  selectedBenchmarkNames: PropTypes.arrayOf(PropTypes.string),
  availableBenchmarkNames: PropTypes.arrayOf(PropTypes.string),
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

export default DesignTab;

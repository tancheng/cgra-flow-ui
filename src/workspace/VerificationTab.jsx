import PropTypes from 'prop-types';
import { Alert, Box, Divider, Grid, Paper, Typography } from '@mui/material';
import TestsPanel from './verification/TestsPanel';
import SverilogPanel from './verification/SverilogPanel';
import ZeonicaSimPanel from './verification/ZeonicaSimPanel';
import KernelRtlVerifyPanel from './verification/KernelRtlVerifyPanel';

function VerificationTab({
  architecture,
  projectId,
  onSverilogSuccess,
  demoMode = false,
  autoTriggerKey = 0,
  testsAutoTriggerKey = 0,
  latestMappingJob = null,
  currentBenchmark = null,
}) {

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
        <Alert severity="info" sx={{ py: { xs: 0.5, md: 1 } }}>
          Online Demo Mode: Pure-Python PyMTL3 RTL component tests and low-memory SVerilog generation run on the cloud runner (recommended: 2x2 CGRA for SVerilog due to 512MB RAM limit). Zeonica simulation, mapped-kernel RTL verification, synthesis, and layout require a local Docker runner.
        </Alert>
      )}
      <Grid container spacing={2} sx={{ flex: { xs: '0 0 auto', md: 1 }, minHeight: 0 }}>
        <Grid
          size={{ xs: 12, md: 'grow' }}
          sx={{ height: { xs: 'auto', md: '100%' }, overflow: { xs: 'visible', md: 'auto' }, pr: { md: 0.5 } }}
        >
          <Typography variant="subtitle1" fontWeight="bold" sx={{ mb: 1 }}>
            Simulation
          </Typography>
          <ZeonicaSimPanel
            projectId={projectId}
            latestMappingJob={latestMappingJob}
            currentBenchmark={currentBenchmark}
            demoMode={demoMode}
          />

          <Typography variant="subtitle1" fontWeight="bold" sx={{ mb: 1, mt: 2 }}>
            Verification
          </Typography>
          <KernelRtlVerifyPanel
            projectId={projectId}
            latestMappingJob={latestMappingJob}
            currentBenchmark={currentBenchmark}
            demoMode={demoMode}
            autoTriggerKey={testsAutoTriggerKey}
          />
          <Paper variant="outlined" sx={{ p: 1.5 }}>
            <Typography variant="subtitle2" fontWeight="bold" sx={{ mb: 0.25 }}>
              Existing VectorCGRA Pytest Suite
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
              Static PyMTL3 unit &amp; component RTL tests for the configured architecture.
            </Typography>
            <TestsPanel projectId={projectId} demoMode={demoMode} autoTriggerKey={testsAutoTriggerKey} />
          </Paper>
        </Grid>
        <Divider orientation="vertical" flexItem sx={{ display: { xs: 'none', md: 'block' } }} />
        <Grid size={12} sx={{ display: { xs: 'block', md: 'none' } }}>
          <Divider />
        </Grid>
        <Grid
          size={{ xs: 12, md: 'grow' }}
          sx={{ height: { xs: 'auto', md: '100%' }, overflow: { xs: 'visible', md: 'auto' } }}
        >
          <Typography variant="subtitle1" fontWeight="bold" sx={{ mb: 1 }}>SVerilog</Typography>
          <SverilogPanel
            architecture={architecture}
            projectId={projectId}
            onSverilogSuccess={onSverilogSuccess}
            demoMode={demoMode}
            autoTriggerKey={autoTriggerKey}
          />
        </Grid>
      </Grid>
    </Box>
  );
}

VerificationTab.propTypes = {
  architecture: PropTypes.object,
  projectId: PropTypes.string,
  onSverilogSuccess: PropTypes.func,
  demoMode: PropTypes.bool,
  autoTriggerKey: PropTypes.number,
  testsAutoTriggerKey: PropTypes.number,
  latestMappingJob: PropTypes.object,
  currentBenchmark: PropTypes.string,
};

export default VerificationTab;

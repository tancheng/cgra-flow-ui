import { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  Chip,
  Link,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import GitHubIcon from '@mui/icons-material/GitHub';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import {
  RUNNER_TEMPLATE_URL,
  dispatchGitHubActionsJob,
  fetchLatestGitHubRun,
} from './services/githubActionsService';

const STORAGE_REPO_KEY = 'cgra_flow_byo_gh_repo';

function ByoGitHubActionsCard({ platform = 'nangate45', sramTechNm = 45, architectureData = null }) {
  const [repoSlug, setRepoSlug] = useState(() => sessionStorage.getItem(STORAGE_REPO_KEY) || '');
  // Keep PAT strictly in component memory (never persist credentials in Web Storage).
  const [token, setToken] = useState('');
  const [branch, setBranch] = useState('main');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [lastDispatch, setLastDispatch] = useState(null);
  const [latestRun, setLatestRun] = useState(null);
  const reqSeqRef = useRef(0);

  useEffect(() => {
    try {
      sessionStorage.removeItem('cgra_flow_byo_gh_pat');
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleRepoChange = (nextRepo) => {
    reqSeqRef.current += 1;
    setRepoSlug(nextRepo);
    setError(null);
    setLastDispatch(null);
    setLatestRun(null);
  };

  const handleDispatch = async (jobType) => {
    const seq = ++reqSeqRef.current;
    const targetRepo = repoSlug.trim();
    const targetToken = token.trim();
    setError(null);
    setBusy(true);
    try {
      sessionStorage.setItem(STORAGE_REPO_KEY, targetRepo);
      const info = await dispatchGitHubActionsJob({
        repoSlug: targetRepo,
        token: targetToken,
        ref: branch,
        jobType,
        platform,
        sramTechNm,
        architectureData,
      });
      if (reqSeqRef.current !== seq) return;
      setLastDispatch({ ...info, jobType, at: new Date().toLocaleTimeString() });
      setTimeout(async () => {
        if (reqSeqRef.current !== seq) return;
        const run = await fetchLatestGitHubRun({ repoSlug: targetRepo, token: targetToken }).catch(() => null);
        if (reqSeqRef.current === seq && run) {
          setLatestRun(run);
        }
      }, 3000);
    } catch (err) {
      if (reqSeqRef.current === seq) {
        setError(err.message || 'Failed to dispatch GitHub Actions job.');
      }
    } finally {
      if (reqSeqRef.current === seq) {
        setBusy(false);
      }
    }
  };

  const handleRefreshRun = async () => {
    const seq = ++reqSeqRef.current;
    setError(null);
    try {
      const run = await fetchLatestGitHubRun({ repoSlug: repoSlug.trim(), token: token.trim() });
      if (reqSeqRef.current === seq) {
        setLatestRun(run);
      }
    } catch (err) {
      if (reqSeqRef.current === seq) {
        setError(err.message || 'Failed to fetch latest workflow run.');
      }
    }
  };

  return (
    <Accordion variant="outlined">
      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
        <Stack direction="row" spacing={1} alignItems="center">
          <GitHubIcon fontSize="small" />
          <Typography variant="subtitle2" fontWeight="bold">
            Run on Your Own GitHub Actions (Free 16 GB RAM)
          </Typography>
          <Chip label="BYO Runner" size="small" color="primary" variant="outlined" />
        </Stack>
      </AccordionSummary>
      <AccordionDetails>
        <Stack spacing={1.5}>
          <Typography variant="caption" color="text.secondary">
            Public GitHub repositories get free 4 vCPU / 16 GB RAM native x86_64 Linux runners — enough for
            both Area/Power (CACTI + Yosys slang + OpenSTA) and OpenROAD Layout (<code>nangate45</code>) with
            zero server cost and no shared queue.{' '}
            <Link href={RUNNER_TEMPLATE_URL} target="_blank" rel="noopener noreferrer">
              View 1-minute runner workflow setup <OpenInNewIcon sx={{ fontSize: 12, verticalAlign: 'middle' }} />
            </Link>
          </Typography>

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
            <TextField
              size="small"
              label="GitHub Repo (owner/repo)"
              placeholder="alice/my-cgra-flow-runner"
              value={repoSlug}
              onChange={(e) => handleRepoChange(e.target.value)}
              sx={{ flex: 2 }}
            />
            <TextField
              size="small"
              label="Branch"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              sx={{ flex: 0.7 }}
            />
            <TextField
              size="small"
              type="password"
              label="Fine-grained PAT (actions:write)"
              placeholder="github_pat_..."
              value={token}
              onChange={(e) => setToken(e.target.value)}
              sx={{ flex: 2 }}
            />
          </Stack>

          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
            <Button
              variant="contained"
              size="small"
              disabled={busy || !repoSlug.trim() || !token.trim()}
              onClick={() => handleDispatch('synthesis')}
            >
              Dispatch Area/Power ({platform})
            </Button>
            <Button
              variant="outlined"
              size="small"
              disabled={busy || !repoSlug.trim() || !token.trim()}
              onClick={() => handleDispatch('layout')}
            >
              Dispatch RTL → Layout ({platform})
            </Button>
            {repoSlug.trim() && (
              <Button variant="text" size="small" disabled={busy} onClick={handleRefreshRun}>
                Refresh Run Status
              </Button>
            )}
          </Box>

          {error && <Alert severity="error">{error}</Alert>}

          {lastDispatch && (
            <Alert severity="success">
              Dispatched <strong>{lastDispatch.jobType}</strong> at {lastDispatch.at}.{' '}
              <Link href={lastDispatch.actionsUrl} target="_blank" rel="noopener noreferrer">
                Open GitHub Actions runs
              </Link>
            </Alert>
          )}

          {latestRun && (
            <Typography variant="caption" color="text.secondary">
              Latest run #{latestRun.id}: <strong>{latestRun.status}</strong>
              {latestRun.conclusion ? ` (${latestRun.conclusion})` : ''} —{' '}
              <Link href={latestRun.htmlUrl} target="_blank" rel="noopener noreferrer">
                View logs &amp; download artifacts
              </Link>
            </Typography>
          )}
        </Stack>
      </AccordionDetails>
    </Accordion>
  );
}

ByoGitHubActionsCard.propTypes = {
  platform: PropTypes.string,
  sramTechNm: PropTypes.number,
  architectureData: PropTypes.object,
};

export default ByoGitHubActionsCard;

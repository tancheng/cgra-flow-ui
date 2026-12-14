/**
 * GitHub Actions BYO Runner Service
 * Allows Online Web UI users to dispatch CGRA-Flow Synthesis (Area/Power) and
 * OpenROAD Layout jobs on their own free public GitHub Actions repository
 * (4 vCPU / 16 GB RAM native x86_64 Linux) via GitHub's workflow_dispatch API.
 */

const WORKFLOW_FILE = 'cgra-flow-job.yml';

export const RUNNER_TEMPLATE_URL =
  'https://github.com/tancheng/CGRA-Flow/tree/master/templates/github-actions-runner';

function parseRepo(repoSlug) {
  const parts = String(repoSlug || '').trim().replace(/^https?:\/\/github\.com\//, '').split('/').filter(Boolean);
  if (parts.length < 2) {
    throw new Error('Repository must be in "owner/repo" format (e.g. alice/my-cgra-flow-runner).');
  }
  return { owner: parts[0], repo: parts[1].replace(/\.git$/, '') };
}

function encodeBase64Utf8(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Dispatch a CGRA-Flow job via GitHub Actions workflow_dispatch.
 */
export async function dispatchGitHubActionsJob({
  repoSlug,
  token,
  ref = 'main',
  jobType = 'synthesis',
  platform = 'nangate45',
  sramTechNm = 45,
  architectureData = null,
}) {
  const { owner, repo } = parseRepo(repoSlug);
  const cleanToken = String(token || '').trim();
  if (!cleanToken) {
    throw new Error('Please provide a GitHub Personal Access Token (Actions: Read and write).');
  }

  let archB64 = '';
  if (architectureData) {
    const jsonStr = JSON.stringify(architectureData);
    archB64 = encodeBase64Utf8(jsonStr);
    // GitHub workflow_dispatch inputs have a 65 KB total payload cap.
    if (archB64.length > 60000) {
      throw new Error('Architecture JSON exceeds GitHub workflow_dispatch 60 KB input limit.');
    }
  }

  const res = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows/${WORKFLOW_FILE}/dispatches`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${cleanToken}`,
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: JSON.stringify({
        ref: String(ref || 'main').trim(),
        inputs: {
          job_type: jobType,
          platform,
          sram_tech_nm: String(sramTechNm),
          arch_json_b64: archB64,
        },
      }),
    }
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`GitHub API error (${res.status}): ${errText.slice(0, 300) || res.statusText}`);
  }

  return {
    owner,
    repo,
    actionsUrl: `https://github.com/${owner}/${repo}/actions/workflows/${WORKFLOW_FILE}`,
  };
}

/**
 * Fetch the latest workflow run for cgra-flow-job.yml in the user's repo.
 */
export async function fetchLatestGitHubRun({ repoSlug, token }) {
  const { owner, repo } = parseRepo(repoSlug);
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token && String(token).trim()) {
    headers.Authorization = `Bearer ${String(token).trim()}`;
  }

  const res = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows/${WORKFLOW_FILE}/runs?per_page=1`,
    { headers }
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`GitHub API error (${res.status}): ${errText.slice(0, 300) || res.statusText}`);
  }
  const body = await res.json();
  const run = body?.workflow_runs?.[0];
  if (!run) return null;
  return {
    id: run.id,
    status: run.status,
    conclusion: run.conclusion,
    htmlUrl: run.html_url,
    createdAt: run.created_at,
  };
}

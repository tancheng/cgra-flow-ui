/**
 * Verification Service
 * Handles SVerilog generation job submission and realtime status subscription.
 * The runner fetches architecture from the project directly, so only project_id
 * is required in the job payload.
 */

import { supabase } from '../../lib/supabase';

/**
 * Submit a verilog-generation job for the given project.
 *
 * @param {string} projectId - The project ID
 * @returns {Promise<string>} The new job's ID
 */
export async function submitVerilogGenerationJob(projectId) {
  const {
    data: { user }
  } = await supabase.auth.getUser();

  const { data: newJob, error } = await supabase
    .from('jobs')
    .insert({
      project_id: projectId,
      user_id: user?.id,
      type: 'verilog-generation',
      status: 'queued',
      info: {}
    })
    .select()
    .single();

  if (error) {
    throw new Error(`Failed to submit verilog-generation job: ${error.message}`);
  }

  return newJob.id;
}

/**
 * Submit a run-tests job for the given project.
 * The runner reads run_tests/cases.txt and executes each pytest command in Docker.
 *
 * @param {string} projectId - The project ID
 * @returns {Promise<string>} The new job's ID
 */
export async function submitRunTestsJob(projectId) {
  const {
    data: { user }
  } = await supabase.auth.getUser();

  const { data: newJob, error } = await supabase
    .from('jobs')
    .insert({
      project_id: projectId,
      user_id: user?.id,
      type: 'run_tests',
      status: 'queued',
      info: {}
    })
    .select()
    .single();

  if (error) {
    throw new Error(`Failed to submit run-tests job: ${error.message}`);
  }

  return newJob.id;
}

/**
 * Submit a synthesis job for the given project.
 * The runner picks up the latest successful verilog-generation job for the
 * project, runs ORFS `make synth` (Yosys slang) inside Docker, and writes tile area
 * results back to this job's info column.
 *
 * @param {string} projectId - The project ID
 * @returns {Promise<string>} The new job's ID
 */
export async function submitSynthesisJob(projectId, platform = null, sramTechNm = null) {
  const {
    data: { user }
  } = await supabase.auth.getUser();

  const { data: newJob, error } = await supabase
    .from('jobs')
    .insert({
      project_id: projectId,
      user_id: user?.id,
      type: 'synthesis',
      status: 'queued',
      info: {
        ...(platform ? { platform } : {}),
        ...(sramTechNm != null ? { sramTechNm: Number(sramTechNm) } : {}),
      }
    })
    .select()
    .single();

  if (error) {
    throw new Error(`Failed to submit synthesis job: ${error.message}`);
  }

  return newJob.id;
}

/**
 * Submit a layout job for the given project.
 * The runner picks up the latest successful verilog-generation job for the
 * project, runs ORFS OpenROAD PnR (Yosys slang) inside Docker, uploads the result image
 * to Supabase Storage, and writes imageUrl to this job's info column.
 *
 * @param {string} projectId - The project ID
 * @param {string|null} sdcContent - Optional constraint.sdc file content
 * @param {string|null} mkContent  - Optional config.mk file content
 * @param {string|null} platform   - Optional OpenROAD PDK platform (e.g. 'nangate45', 'asap7')
 * @returns {Promise<string>} The new job's ID
 */
export async function submitLayoutJob(projectId, sdcContent = null, mkContent = null, platform = null) {
  const {
    data: { user }
  } = await supabase.auth.getUser();

  const { data: newJob, error } = await supabase
    .from('jobs')
    .insert({
      project_id: projectId,
      user_id: user?.id,
      type: 'layout',
      status: 'queued',
      info: {
        ...(sdcContent ? { sdcContent } : {}),
        ...(mkContent  ? { mkContent  } : {}),
        ...(platform   ? { platform   } : {}),
      }
    })
    .select()
    .single();

  if (error) {
    throw new Error(`Failed to submit layout job: ${error.message}`);
  }

  return newJob.id;
}

/**
 * Submit a Zeonica cycle-accurate simulation job against C Golden.
 *
 * @param {string} projectId
 * @param {object} options
 * @param {string|null} [options.mappingJobId]
 * @param {string|null} [options.benchmark]
 * @param {object|null} [options.inputs]
 * @param {boolean} [options.enableTrace=true]
 * @returns {Promise<string>} The new job's ID
 */
export async function submitSimulateJob(
  projectId,
  { mappingJobId = null, benchmark = null, inputs = null, enableTrace = true } = {}
) {
  const {
    data: { user }
  } = await supabase.auth.getUser();

  const { data: newJob, error } = await supabase
    .from('jobs')
    .insert({
      project_id: projectId,
      user_id: user?.id,
      type: 'simulate',
      status: 'queued',
      info: {
        ...(mappingJobId ? { mapping_job_id: mappingJobId } : {}),
        ...(benchmark ? { benchmark } : {}),
        ...(inputs ? { inputs } : {}),
        enable_trace: Boolean(enableTrace),
      }
    })
    .select()
    .single();

  if (error) {
    throw new Error(`Failed to submit simulate job: ${error.message}`);
  }

  return newJob.id;
}

/**
 * Submit a VectorCGRA RTL kernel verification job against C Golden.
 *
 * @param {string} projectId
 * @param {object} options
 * @param {string|null} [options.mappingJobId]
 * @param {string|null} [options.benchmark]
 * @param {object|null} [options.inputs]
 * @param {number} [options.maxCycles=1200]
 * @returns {Promise<string>} The new job's ID
 */
export async function submitVerifyKernelRtlJob(
  projectId,
  { mappingJobId = null, benchmark = null, benchmarks = null, inputs = null, maxCycles = 1200 } = {}
) {
  const {
    data: { user }
  } = await supabase.auth.getUser();

  const { data: newJob, error } = await supabase
    .from('jobs')
    .insert({
      project_id: projectId,
      user_id: user?.id,
      type: 'verify_kernel_rtl',
      status: 'queued',
      info: {
        ...(mappingJobId ? { mapping_job_id: mappingJobId } : {}),
        ...(Array.isArray(benchmarks) && benchmarks.length > 0 ? { benchmarks } : {}),
        ...(benchmark ? { benchmark } : {}),
        ...(inputs ? { inputs } : {}),
        max_cycles: Number(maxCycles) || 1200,
      }
    })
    .select()
    .single();

  if (error) {
    throw new Error(`Failed to submit verify_kernel_rtl job: ${error.message}`);
  }

  return newJob.id;
}

/**
 * Fetch the most recent job of a given type for a project so long-running or
 * completed jobs (e.g. synthesis, layout) persist across tab switches and page
 * reloads.
 *
 * @param {string} projectId - The project ID
 * @param {string} type - Job type ('synthesis', 'layout', etc.)
 * @returns {Promise<object|null>} The latest job row, or null if none exists
 */
export async function fetchLatestJob(projectId, type) {
  if (!projectId || !type) return null;
  const { data, error } = await supabase
    .from('jobs')
    .select('*')
    .eq('project_id', projectId)
    .eq('type', type)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    return null;
  }
  return data || null;
}

/**
 * Resolve when a job succeeds; reject when it fails or is cancelled.
 * Listens for realtime updates and also polls, so a job that finishes before the
 * subscription is established is still observed.
 *
 * @param {string} jobId - The job ID to wait for
 * @param {object} [options]
 * @param {number} [options.pollMs=5000] - Poll interval in milliseconds
 * @returns {Promise<object>} The job's final info
 */
export function waitForJob(jobId, { pollMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let unsubscribe = () => {};
    let timer = null;
    const settle = (status, info, error) => {
      if (settled) return;
      if (status === 'success') {
        settled = true;
        clearInterval(timer);
        unsubscribe();
        resolve(info ?? {});
      } else if (status === 'failed' || status === 'cancelled') {
        settled = true;
        clearInterval(timer);
        unsubscribe();
        reject(new Error(error || `Job ${status}`));
      }
    };
    const poll = async () => {
      const { data } = await supabase
        .from('jobs')
        .select('status, info, error_message')
        .eq('id', jobId)
        .maybeSingle();
      if (data) settle(data.status, data.info, data.error_message);
    };
    unsubscribe = subscribeToJob(jobId, ({ status, result, error }) => settle(status, result, error));
    timer = setInterval(() => { poll().catch(() => {}); }, pollMs);
    poll().catch(() => {});
  });
}

/**
 * Subscribe to job row updates for a specific job.
 *
 * @param {string} jobId - The job ID to watch
 * @param {function} onUpdate - Called with { status, result, error } on each update
 * @returns {function} unsubscribe function
 */
export function subscribeToJob(jobId, onUpdate) {
  const channel = supabase
    .channel(`job-${jobId}`)
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'jobs',
        filter: `id=eq.${jobId}`
      },
      (payload) => {
        const { status, info, error_message } = payload.new;
        onUpdate({ status, result: info, error: error_message });
      }
    )
    .subscribe();

  return () => {
    channel.unsubscribe();
  };
}

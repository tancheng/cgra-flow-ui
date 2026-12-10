/**
 * CGRA Flow Job Runner
 *
 * A service that polls the job queue and processes jobs.
 * Uses Supabase service role for cross-user access.
 */

import http from 'http'
import { createClient } from '@supabase/supabase-js'
import { config } from 'dotenv'
import { claimNextJob, completeJob, failJob, executeJobFake, executeJob } from './jobProcessor.js'

// Load environment variables
config()

// Configuration
const SUPABASE_URL = process.env.SUPABASE_URL
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY
const RUNNER_ID = process.env.RUNNER_ID || `runner-${Date.now()}`
const POLL_INTERVAL_MS = parseInt(process.env.POLL_INTERVAL_MS || '5000', 10)
const RUNNER_MODE = process.env.RUNNER_MODE || 'fake' // 'fake' or 'real'
const RUNNER_EXECUTION_MODE = (process.env.RUNNER_EXECUTION_MODE || 'docker').toLowerCase()
const RUNNER_PROJECT_ID = process.env.RUNNER_PROJECT_ID || null
const PORT = parseInt(process.env.PORT || '7860', 10)

// Validate required environment variables
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Error: Missing required environment variables')
  console.error('Please set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY')
  process.exit(1)
}

// Create Supabase client with service role (bypasses RLS)
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: {
    autoRefreshToken: false,
    persistSession: false
  }
})

// State
let isRunning = true
let currentJob = null
const startedAt = new Date().toISOString()
let lastPollAt = null
let lastPollOk = false
let lastPollError = null
let jobsProcessed = 0
let jobsFailed = 0

/**
 * Lightweight HTTP server for health checks (/health, /ping) required by Render / cloud hosts
 */
const healthServer = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0]

  if (urlPath === '/ping') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ok: true, status: 'pong', timestamp: new Date().toISOString() }))
    return
  }

  if (urlPath === '/health' || urlPath === '/') {
    const payload = {
      status: 'ok',
      runner_id: RUNNER_ID,
      runner_mode: RUNNER_MODE,
      execution_mode: RUNNER_EXECUTION_MODE,
      started_at: startedAt,
      uptime_seconds: Math.floor(process.uptime()),
      busy: currentJob !== null,
      current_job_id: currentJob?.id || null,
      last_poll_at: lastPollAt,
      last_poll_ok: lastPollOk,
      last_poll_error: lastPollError,
      jobs_processed: jobsProcessed,
      jobs_failed: jobsFailed
    }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(payload))
    return
  }

  res.writeHead(404, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({ error: 'Not found' }))
})

healthServer.listen(PORT, '0.0.0.0', () => {
  console.log(`Health server listening on 0.0.0.0:${PORT} (/health, /ping)`)
})

/**
 * Mark orphaned 'running' jobs left behind by a previous crashed/redeployed runner as failed
 * so users are never permanently stuck in 'running' state.
 */
async function recoverStaleRunningJobs() {
  if (RUNNER_EXECUTION_MODE !== 'direct') return
  try {
    let query = supabase
      .from('jobs')
      .select('id, type')
      .eq('status', 'running')
    if (RUNNER_PROJECT_ID) {
      query = query.eq('project_id', RUNNER_PROJECT_ID)
    }
    const { data: staleJobs, error } = await query
    if (error) {
      console.warn(`Warning: failed to check stale running jobs: ${error.message}`)
      return
    }
    for (const stale of staleJobs || []) {
      console.log(`Recovering orphaned running job ${stale.id} (${stale.type}) from previous runner instance`)
      await failJob(
        supabase,
        stale.id,
        'Cloud runner restarted while this job was in progress — please run it again.'
      )
    }
  } catch (err) {
    console.warn(`Warning: stale job recovery error: ${err.message}`)
  }
}

/**
 * Main polling loop
 */
async function runLoop() {
  console.log(`Runner ${RUNNER_ID} started`)
  console.log(`Mode: ${RUNNER_MODE} (execution: ${RUNNER_EXECUTION_MODE})`)
  console.log(`Polling interval: ${POLL_INTERVAL_MS}ms`)
  if (RUNNER_PROJECT_ID) {
    console.log(`Project scope: ${RUNNER_PROJECT_ID}`)
  }
  await recoverStaleRunningJobs()
  console.log('Waiting for jobs...\n')

  while (isRunning) {
    try {
      // Try to claim a job
      const job = await claimNextJob(supabase, RUNNER_ID, RUNNER_PROJECT_ID)
      lastPollAt = new Date().toISOString()
      lastPollOk = true
      lastPollError = null

      if (job) {
        currentJob = job
        console.log(`[${new Date().toISOString()}] Claimed job:`)
        console.log(`  ID: ${job.id}`)
        console.log(`  Type: ${job.type}`)
        console.log(`  Project: ${job.project_id}`)
        console.log(`  User: ${job.user_id}`)

        try {
          // Execute the job (fake or real based on mode)
          const resultInfo = RUNNER_MODE === 'real'
            ? await executeJob(job)
            : await executeJobFake(job)

          // Mark as completed
          await completeJob(supabase, job.id, resultInfo)
          jobsProcessed += 1
          console.log(`  ✓ Job completed successfully\n`)
        } catch (execError) {
          // Mark as failed
          console.error(`  ✗ Job execution failed: ${execError.message}`)
          if (execError.stack) {
            console.error(`  Stack trace: ${execError.stack}`)
          }
          // Use execError.jobInfo which contains job_package from the finally block
          await failJob(supabase, job.id, execError.message, execError.jobInfo || {})
          jobsFailed += 1
          console.log('')
        }

        currentJob = null
      } else {
        // No jobs available, wait before polling again
        await sleep(POLL_INTERVAL_MS)
      }
    } catch (error) {
      lastPollAt = new Date().toISOString()
      lastPollOk = false
      lastPollError = error.message
      console.error(`Error in run loop: ${error.message}`)
      // Wait before retrying on error
      await sleep(POLL_INTERVAL_MS)
    }
  }
}

/**
 * Sleep for specified milliseconds
 */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/**
 * Graceful shutdown handler
 */
async function shutdown(signal) {
  console.log(`\nReceived ${signal}, shutting down gracefully...`)
  isRunning = false

  healthServer.close()

  if (currentJob) {
    console.log(`Waiting for current job ${currentJob.id} to complete...`)
    // In a real implementation, you might want to:
    // - Wait with a timeout
    // - Or mark the job as 'queued' again so another runner can pick it up
  }

  console.log('Runner stopped')
  process.exit(0)
}

// Register shutdown handlers
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))

// Start the runner
runLoop().catch(error => {
  console.error('Fatal error:', error)
  process.exit(1)
})

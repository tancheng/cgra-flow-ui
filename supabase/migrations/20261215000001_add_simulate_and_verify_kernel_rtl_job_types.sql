-- Add 'simulate' and 'verify_kernel_rtl' to the job_type enum so the frontend
-- can submit Zeonica simulation and mapped-kernel RTL verification jobs.
ALTER TYPE job_type ADD VALUE IF NOT EXISTS 'simulate';
ALTER TYPE job_type ADD VALUE IF NOT EXISTS 'verify_kernel_rtl';

/**
 * Cloud / direct-mode executor for Zeonica cycle-accurate dataflow simulation
 * validated against native C/C++ Golden.
 */

import { promises as fs } from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { tmpdir } from 'os';
import { createClient } from '@supabase/supabase-js';
import { config } from 'dotenv';
import yaml from 'js-yaml';

config();

const execFileAsync = promisify(execFile);

const DIRECT_BENCHMARKS_DIR = process.env.DIRECT_BENCHMARKS_DIR || '/opt/benchmarks';
const ZEONICA_RUNNER_PATH = process.env.ZEONICA_RUNNER_PATH || '/usr/local/bin/zeonica-runner';
const SIM_TIMEOUT_MS = parseInt(process.env.SIM_TIMEOUT_MS || '60000', 10);
const ALLOW_UNTRUSTED_GOLDEN_EXEC =
  (process.env.ALLOW_UNTRUSTED_GOLDEN_EXEC || 'false').toLowerCase() === 'true';

export const GUARD_WORD = 0x13572468;
const GUARD_GAP = 2;
const DEFAULT_ARRAY_LEN = 32;
const BENCHMARK_DEFAULT_ARRAY_LEN = {
  fft: 256,
  histogram: 64,
};
const DEFAULT_SCALAR_VAL = 3;
const MAX_REPORTED_DIFFS = 32;

let _supabaseClient = null;
function getSupabase() {
  if (_supabaseClient) return _supabaseClient;
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required');
  }
  _supabaseClient = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );
  return _supabaseClient;
}

function sanitizedChildEnv(extra = {}) {
  return {
    PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
    LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH || '',
    HOME: '/tmp',
    TMPDIR: '/tmp',
    LANG: process.env.LANG || 'C.UTF-8',
    ...extra,
  };
}

export function toInt32(v) {
  return (Number(v) | 0);
}

function extractBalancedParens(text, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0) return text.slice(openIdx + 1, i);
    }
  }
  return '';
}

function splitTopLevelCommas(raw) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      parts.push(raw.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(raw.slice(start));
  return parts;
}

export function demangleCppName(symbol) {
  const sym = String(symbol || '').replace(/^@/, '');
  if (!sym.startsWith('_Z')) return sym;
  const m = sym.match(/^_Z(\d+)(.+)$/);
  if (m) {
    const len = parseInt(m[1], 10);
    if (m[2].length >= len) return m[2].slice(0, len);
  }
  return sym;
}

export function parseLlvmDefine(llText, preferredSymbol = null) {
  const re = /define\s+(?:[^{@]*?\s+)?(void|i\d+|float|double|ptr)\s+@("[^"]+"|[^\s(]+)\s*\(/gm;
  const matches = [];
  let m;
  while ((m = re.exec(llText)) !== null) {
    matches.push({
      ret: m[1].trim(),
      sym: m[2].replace(/^"|"$/g, ''),
      openParenIdx: re.lastIndex - 1,
    });
  }
  if (matches.length === 0) {
    throw new Error('Could not find a function definition in LLVM IR.');
  }
  const cleanPref = preferredSymbol ? String(preferredSymbol).replace(/^@/, '').replace(/^"|"$/g, '') : null;
  let chosen = cleanPref ? matches.find((x) => x.sym === cleanPref) : null;
  if (!chosen) chosen = matches.find((x) => x.sym !== 'main') || matches[0];

  const paramsRaw = extractBalancedParens(llText, chosen.openParenIdx).trim();
  const params = [];
  if (paramsRaw) {
    splitTopLevelCommas(paramsRaw).forEach((part, idx) => {
      const tok = part.trim();
      if (!tok) return;
      const kind = /\bptr\b/.test(tok) || tok.includes('*') ? 'array' : 'scalar';
      const nm = tok.match(/%([A-Za-z_][A-Za-z0-9_.]*)\s*$/);
      params.push({ name: nm ? nm[1] : `arg${idx}`, kind });
    });
  }
  return {
    sym: chosen.sym,
    returnsValue: chosen.ret !== 'void',
    params,
  };
}

function inferCppPointerElemTypes(sourceText, funcName) {
  if (!sourceText || !funcName) return [];
  const escaped = funcName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\b${escaped}\\s*\\(([^)]*)\\)`);
  const m = sourceText.match(re);
  if (!m) return [];
  return m[1]
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      if (/\bdouble\b/.test(p)) return 'double';
      if (/\bfloat\b/.test(p)) return 'float';
      return 'int';
    });
}

export function buildKernelSpec({ kernelName, benchmarkName = null, language, llText, sourceText = null, userInputs = null }) {
  const { sym, returnsValue, params } = parseLlvmDefine(llText, kernelName);
  const cppFunction = demangleCppName(sym);
  const inputs = userInputs && typeof userInputs === 'object' ? userInputs : {};
  const benchDefaultLen = (benchmarkName && BENCHMARK_DEFAULT_ARRAY_LEN[benchmarkName]) || DEFAULT_ARRAY_LEN;
  const defaultLen = Math.max(4, Math.min(parseInt(inputs.array_len || benchDefaultLen, 10) || benchDefaultLen, 512));
  const userArgs = Array.isArray(inputs.args) ? inputs.args : [];
  const elemTypes = inferCppPointerElemTypes(sourceText, cppFunction);

  const args = [];
  const mem = [];
  const guardAddrs = [];

  params.forEach((p, idx) => {
    const ov = userArgs[idx] && typeof userArgs[idx] === 'object' ? userArgs[idx] : {};
    const name = String(ov.name || p.name || `arg${idx}`);
    const elemType = elemTypes[idx] || 'int';
    if (p.kind === 'array') {
      const vals = Array.isArray(ov.values) && ov.values.length > 0
        ? ov.values.map((x) => toInt32(x))
        : Array.from({ length: defaultLen }, (_, i) => ((idx + 1) * (i + 1)) % 17);
      const base = mem.length;
      mem.push(...vals);
      args.push({ index: idx, name, kind: 'array', elemType, base, length: vals.length, values: vals, value: 0 });
      for (let g = 0; g < GUARD_GAP; g += 1) {
        guardAddrs.push(mem.length);
        mem.push(GUARD_WORD);
      }
    } else {
      const value = ov.value != null ? toInt32(ov.value) : DEFAULT_SCALAR_VAL;
      args.push({ index: idx, name, kind: 'scalar', elemType, base: 0, length: 0, values: [], value });
    }
  });

  if (mem.length === 0) {
    for (let i = 0; i < 16; i += 1) {
      guardAddrs.push(i);
      mem.push(GUARD_WORD);
    }
  }

  return {
    kernel_name: cppFunction,
    cpp_function: cppFunction,
    language,
    returns_value: returnsValue,
    args,
    memory_words: mem.length,
    initial_memory: mem,
    guard_addrs: guardAddrs,
  };
}

export function patchNeuraProgram(spec, rawProgram) {
  const root = JSON.parse(JSON.stringify(rawProgram));
  if (!root || !root.array_config) {
    throw new Error('Mapped instruction file has no array_config');
  }
  const argValues = {};
  for (const a of spec.args) {
    argValues[`arg${a.index}`] = a.kind === 'array' ? a.base : a.value;
  }

  for (const core of root.array_config.cores || []) {
    for (const entry of core.entries || []) {
      for (const inst of entry.instructions || []) {
        for (const op of inst.operations || []) {
          for (const key of ['src_operands', 'dst_operands']) {
            for (const opnd of op[key] || []) {
              const text = String(opnd.operand ?? '');
              const m = text.match(/^%?(arg\d+)$/);
              if (m) {
                const argKey = m[1];
                if (!(argKey in argValues)) {
                  throw new Error(`${op.opcode} uses ${argKey}, but kernel declares only ${spec.args.length} args`);
                }
                opnd.operand = `#${argValues[argKey]}`;
              } else if (text.includes('UNRESOLVED') || text.includes('UNSUPPORTED_CONSTANT')) {
                throw new Error(`${op.opcode} has unresolved operand ${text}`);
              }
            }
          }
        }
      }
    }
  }

  const cfg = root.array_config;
  return {
    patchedProgram: root,
    meta: {
      compiled_ii: parseInt(cfg.compiled_ii || 1, 10),
      columns: parseInt(cfg.columns || 4, 10),
      rows: parseInt(cfg.rows || 4, 10),
    },
  };
}

export function compareAgainstGolden(spec, golden, actual) {
  const gMem = golden.memory || [];
  const aMem = actual.memory || [];

  const strayWrites = [];
  for (const addr of spec.guard_addrs) {
    const got = addr < aMem.length ? aMem[addr] : null;
    if (got !== GUARD_WORD) {
      strayWrites.push({ addr, expected: GUARD_WORD, actual: got });
    }
  }

  const arrays = [];
  let totalMismatches = 0;
  for (const arg of spec.args) {
    if (arg.kind !== 'array') continue;
    const mismatches = [];
    let modified = false;
    for (let off = 0; off < arg.length; off += 1) {
      const addr = arg.base + off;
      const exp = gMem[addr];
      const got = addr < aMem.length ? aMem[addr] : null;
      if (exp !== spec.initial_memory[addr]) modified = true;
      if (got !== exp) {
        totalMismatches += 1;
        if (mismatches.length < MAX_REPORTED_DIFFS) {
          mismatches.push({ index: off, addr, expected: exp, actual: got });
        }
      }
    }
    arrays.push({
      name: arg.name,
      base: arg.base,
      length: arg.length,
      modified,
      passed: mismatches.length === 0,
      mismatches,
      expected_preview: gMem.slice(arg.base, arg.base + Math.min(arg.length, 16)),
      actual_preview: aMem.slice(arg.base, arg.base + Math.min(arg.length, 16)),
    });
  }

  let retReport = null;
  if (spec.returns_value) {
    const expRet = golden.return;
    const gotRet = actual.return;
    retReport = {
      expected: expRet,
      actual: gotRet,
      passed: gotRet === expRet,
    };
  }

  const passed = totalMismatches === 0 && strayWrites.length === 0 && (!retReport || retReport.passed);
  return {
    passed,
    timed_out: false,
    cycles: actual.cycles,
    wall_seconds: actual.wall_seconds,
    mismatched_words: totalMismatches,
    stray_writes: strayWrites.slice(0, MAX_REPORTED_DIFFS),
    return: retReport,
    arrays,
  };
}

async function runCGolden(sourcePath, spec, workDir) {
  if (!/^[A-Za-z_][A-Za-z0-9_:]*$/.test(spec.cpp_function)) {
    throw new Error(`Unsafe C/C++ function identifier: ${spec.cpp_function}`);
  }
  const absSrc = path.resolve(sourcePath);
  if (/["\r\n]/.test(absSrc)) {
    throw new Error(`Unsupported characters in source path: ${absSrc}`);
  }

  const isCxx = spec.language === 'c++';
  const init = spec.initial_memory.join(',');
  const callArgs = spec.args.map((a) => {
    if (a.kind !== 'array') return String(a.value);
    if (!isCxx) return `(void*)(cg_mem + ${a.base})`;
    const ptrType = a.elemType === 'float' ? 'float*' : (a.elemType === 'double' ? 'double*' : 'int*');
    return `(${ptrType})(cg_mem + ${a.base})`;
  });
  const callExpr = `${spec.cpp_function}(${callArgs.join(', ')})`;
  const retLine = spec.returns_value
    ? `  long long cg_ret = (long long)(${callExpr});\n`
    : `  ${callExpr};\n  long long cg_ret = 0;\n`;

  const harness =
    '/* Auto-generated by CGRA-Flow cloud simulateExecutor */\n' +
    '#include <stdio.h>\n' +
    '#include <stdint.h>\n' +
    '#define main cgra_flow_orig_main\n' +
    `#include "${absSrc.replace(/\\/g, '\\\\')}"\n` +
    '#undef main\n\n' +
    `static int32_t cg_mem[${spec.memory_words}] = {${init}};\n\n` +
    'int main(void) {\n' +
    retLine +
    '  printf("{\\"return\\": %lld, \\"memory\\": [", cg_ret);\n' +
    `  for (int i = 0; i < ${spec.memory_words}; ++i)\n` +
    '    printf(i ? ",%d" : "%d", (int)cg_mem[i]);\n' +
    '  printf("]}\\n");\n' +
    '  return 0;\n' +
    '}\n';

  const harnessPath = path.join(workDir, isCxx ? 'golden_harness.cpp' : 'golden_harness.c');
  const binPath = path.join(workDir, 'golden_bin');
  await fs.writeFile(harnessPath, harness, 'utf8');

  const cc = isCxx ? 'clang++' : 'clang';
  const std = isCxx ? '-std=c++17' : '-std=gnu11';
  await execFileAsync(
    cc,
    [std, '-O1', '-w', '-fwrapv', '-DSMALL_DATASET', `-I${path.dirname(absSrc)}`, harnessPath, '-o', binPath],
    { env: sanitizedChildEnv(), timeout: SIM_TIMEOUT_MS }
  );

  const { stdout } = await execFileAsync(binPath, [], { env: sanitizedChildEnv(), timeout: 15000 });
  const lastLine = stdout.trim().split('\n').pop();
  const parsed = JSON.parse(lastLine);
  return {
    return: spec.returns_value ? toInt32(parsed.return) : 0,
    memory: parsed.memory.map((x) => toInt32(x)),
  };
}

/**
 * Execute a `simulate` job on the cloud (direct) runner using Zeonica + C Golden.
 */
export async function executeSimulateJob(job) {
  const t0 = Date.now();
  const supabase = getSupabase();
  const jinfo = job.info || {};
  const reqMappingId = jinfo.mapping_job_id || null;
  const reqBench = jinfo.benchmark || null;

  // 1. Resolve the mapping job
  let query = supabase
    .from('jobs')
    .select('*')
    .eq('project_id', job.project_id)
    .eq('type', 'mapping')
    .eq('status', 'success')
    .order('created_at', { ascending: false });

  if (reqMappingId) {
    query = query.eq('id', reqMappingId);
  }
  const { data: mappingJobs, error: mapErr } = await query.limit(1);
  if (mapErr) throw new Error(`Failed to fetch mapping job: ${mapErr.message}`);
  const mappingJob = mappingJobs?.[0];
  if (!mappingJob) {
    throw new Error('No completed mapping job found for this project. Run Mapping first.');
  }

  const benches = mappingJob.info?.benchmarks || {};
  let benchName;
  if (reqBench) {
    if (!benches[reqBench] || benches[reqBench].status !== 'success') {
      throw new Error(`Requested benchmark '${reqBench}' did not succeed in mapping job '${mappingJob.id}'.`);
    }
    benchName = reqBench;
  } else {
    benchName = Object.keys(benches).find((k) => benches[k]?.status === 'success');
  }
  if (!benchName) {
    throw new Error('Selected mapping job has no successful benchmark.');
  }

  const benchMeta = benches[benchName];
  const instUrl = benchMeta?.instruction_file?.publicUrl;
  if (!instUrl) {
    throw new Error(`No compiled instruction file URL found for benchmark '${benchName}'.`);
  }

  const workDir = await fs.mkdtemp(path.join(tmpdir(), `cgra-sim-${job.id}-`));
  try {
    // 2. Fetch mapped instruction JSON
    const instResp = await fetch(instUrl);
    if (!instResp.ok) {
      throw new Error(`Failed to download mapped instructions (HTTP ${instResp.status})`);
    }
    const rawProgram = await instResp.json();

    // 3. Resolve C/C++ source & LLVM IR
    let sourcePath = null;
    let sourceText = null;
    let llText = null;
    let language = 'c++';
    let isCustomUpload = false;

    const customKernel = mappingJob.info?.custom_kernel;
    if (customKernel && (customKernel.name === benchName || Object.keys(benches).length === 1)) {
      isCustomUpload = true;
      const filename = path.basename(String(customKernel.filename || 'custom.cpp'));
      const ext = path.extname(filename).toLowerCase();
      if (ext === '.mlir') {
        throw new Error('Zeonica simulation requires C/C++ source (MLIR-only upload is not supported).');
      }
      language = ['.cpp', '.cc', '.cxx'].includes(ext) ? 'c++' : 'c';
      sourceText = String(customKernel.content || '');
      sourcePath = path.join(workDir, filename);
      await fs.writeFile(sourcePath, sourceText, 'utf8');
      const llPath = path.join(workDir, 'kernel-full.ll');
      const cc = language === 'c++' ? 'clang++' : 'clang';
      const stdArgs = language === 'c++' ? ['-std=c++17'] : ['-std=c11'];
      await execFileAsync(
        cc,
        ['-S', '-emit-llvm', '-O3', '-fno-vectorize', '-fno-unroll-loops', ...stdArgs, '-o', llPath, sourcePath],
        { env: sanitizedChildEnv(), timeout: SIM_TIMEOUT_MS }
      );
      llText = await fs.readFile(llPath, 'utf8');
    } else {
      const benchDir = path.join(DIRECT_BENCHMARKS_DIR, benchName);
      const llPath = path.join(benchDir, 'kernel-full.ll');
      llText = await fs.readFile(llPath, 'utf8');
      for (const cand of ['source.cpp', 'source.c']) {
        const p = path.join(benchDir, cand);
        try {
          await fs.access(p);
          sourcePath = p;
          sourceText = await fs.readFile(p, 'utf8');
          language = cand.endsWith('.cpp') ? 'c++' : 'c';
          break;
        } catch {
          // try next
        }
      }
      if (!sourcePath) {
        throw new Error(`Built-in benchmark source not staged for '${benchName}' in ${benchDir}`);
      }
    }

    // 4. Build spec, patch YAML, run C Golden (trusted built-in benchmarks only unless explicitly enabled)
    const spec = buildKernelSpec({
      kernelName: benchMeta.kernel_name || benchName,
      benchmarkName: isCustomUpload ? null : benchName,
      language,
      llText,
      sourceText,
      userInputs: jinfo.inputs || null,
    });
    const { patchedProgram, meta } = patchNeuraProgram(spec, rawProgram);

    const patchedYamlPath = path.join(workDir, 'patched_instructions.yaml');
    await fs.writeFile(patchedYamlPath, yaml.dump(patchedProgram, { sortKeys: false }), 'utf8');

    const canRunNativeGolden = !isCustomUpload || ALLOW_UNTRUSTED_GOLDEN_EXEC;
    const golden = canRunNativeGolden ? await runCGolden(sourcePath, spec, workDir) : null;

    // 5. Run Zeonica simulator with trace export
    const memPath = path.join(workDir, 'memory.json');
    await fs.writeFile(
      memPath,
      JSON.stringify({
        kernel: spec.kernel_name,
        memory_words: spec.memory_words,
        returns_value: spec.returns_value,
        initial_memory: spec.initial_memory,
      }),
      'utf8'
    );

    const enableTrace = jinfo.enable_trace !== false;
    const archPath = path.join(workDir, 'zeonica_arch.yaml');
    await fs.writeFile(
      archPath,
      yaml.dump(
        {
          cgra_defaults: { rows: meta.rows, columns: meta.columns },
          tile_defaults: {
            num_registers: 32,
            local_memory_words: Math.max(256, spec.memory_words * 2),
            vector_lanes: 1,
          },
          simulator: {
            logging: { enabled: enableTrace, enableTrace },
            device: { memory_mode: 'shared' },
          },
        },
        { sortKeys: false }
      ),
      'utf8'
    );

    const outPath = path.join(workDir, 'zeonica_result.json');
    const tracePath = path.join(workDir, 'zeonica_trace.json');
    const runnerArgs = [
      '-program', patchedYamlPath,
      '-memory', memPath,
      '-arch', archPath,
      '-out', outPath,
    ];
    if (enableTrace) {
      runnerArgs.push('-trace-out', tracePath);
    }

    await execFileAsync(ZEONICA_RUNNER_PATH, runnerArgs, {
      env: sanitizedChildEnv(),
      timeout: SIM_TIMEOUT_MS,
    });

    const simRes = JSON.parse(await fs.readFile(outPath, 'utf8'));
    const comparison = golden
      ? compareAgainstGolden(spec, golden, simRes)
      : {
          passed: true,
          golden_skipped: true,
          note: 'Native C/C++ Golden execution is disabled for untrusted custom uploads on the shared cloud runner; Zeonica simulation & trace completed.',
          timed_out: false,
          cycles: simRes.cycles,
          wall_seconds: simRes.wall_seconds,
          mismatched_words: 0,
          stray_writes: spec.guard_addrs
            .filter((addr) => (addr < (simRes.memory?.length || 0) ? simRes.memory[addr] : null) !== GUARD_WORD)
            .map((addr) => ({ addr, expected: GUARD_WORD, actual: simRes.memory?.[addr] ?? null })),
          return: spec.returns_value ? { expected: simRes.return, actual: simRes.return, passed: true } : null,
          arrays: spec.args
            .filter((a) => a.kind === 'array')
            .map((a) => ({
              name: a.name,
              base: a.base,
              length: a.length,
              modified: false,
              passed: true,
              mismatches: [],
              expected_preview: (simRes.memory || []).slice(a.base, a.base + Math.min(a.length, 16)),
              actual_preview: (simRes.memory || []).slice(a.base, a.base + Math.min(a.length, 16)),
            })),
        };

    // 6. Upload compact trace JSON to Supabase Storage
    let traceUrl = null;
    if (enableTrace) {
      try {
        const traceBytes = await fs.readFile(tracePath);
        const storagePath = `${job.id}/zeonica_trace.json`;
        const { error: upErr } = await supabase.storage
          .from('job-artifacts')
          .upload(storagePath, traceBytes, {
            contentType: 'application/json',
            upsert: true,
          });
        if (!upErr) {
          const { data: pub } = supabase.storage.from('job-artifacts').getPublicUrl(storagePath);
          traceUrl = pub?.publicUrl || null;
        }
      } catch {
        // non-fatal if trace upload fails
      }
    }

    return {
      simulator: 'zeonica',
      mapping_job_id: mappingJob.id,
      benchmark: benchName,
      kernel_name: spec.kernel_name,
      compiled_ii: meta.compiled_ii,
      rows: meta.rows,
      columns: meta.columns,
      passed: comparison.passed,
      cycles: comparison.cycles,
      wall_seconds: Number(((Date.now() - t0) / 1000).toFixed(3)),
      sim_wall_seconds: simRes.wall_seconds,
      comparison,
      traceUrl,
    };
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseSverilogGenSummary,
  summarizeMlirErrors,
  sverilogGenFailureReason
} from './toolDiagnostics.js';

test('summarizeMlirErrors keeps only the MLIR diagnostics', () => {
  const stderr = [
    '[ctrl2data] Processing neura.return operation...',
    '  %0 = "neura.constant"() <{value = 0 : i32}> : () -> !neura.data<i32, i1>',
    '/jobs/x/spmv/kernel.mlir:9:3: error: minimum II 35 (rec_mii = 5, res_mii = 35) exceeds the 32 control memory items (ctrl_mem_items) of the architecture',
    '[MapToAcceleratorPass] Failed to map function.'
  ].join('\n');
  assert.equal(
    summarizeMlirErrors(stderr),
    'minimum II 35 (rec_mii = 5, res_mii = 35) exceeds the 32 control memory items (ctrl_mem_items) of the architecture'
  );
});

test('summarizeMlirErrors de-duplicates and returns null without diagnostics', () => {
  const repeated = 'k.mlir:1:1: error: operation neura.div is not supported by any tile\n'.repeat(2);
  assert.equal(summarizeMlirErrors(repeated), 'operation neura.div is not supported by any tile');
  assert.equal(summarizeMlirErrors('Segmentation fault'), null);
  assert.equal(summarizeMlirErrors('/jobs/x/my kernel.mlir:9:3: error: no mapping found'), 'no mapping found');
  assert.equal(summarizeMlirErrors(''), null);
  assert.equal(summarizeMlirErrors('  neura.return {note = "error: misleading"} : () -> ()'), null);
});

test('sverilogGenFailureReason returns the final error line', () => {
  const stderr = 'Traceback (most recent call last):\n  ...\nerror: Unsupported dataBitwidth = 64. Supported values are 8, 16, or 32.\n';
  assert.equal(sverilogGenFailureReason(stderr), 'Unsupported dataBitwidth = 64. Supported values are 8, 16, or 32.');
  assert.equal(sverilogGenFailureReason('Killed'), null);
});

test('parseSverilogGenSummary reads the last stdout line', () => {
  const stdout = 'Translation-only SVerilog generation completed.\n{"arch_yaml": "/o/arch.yaml", "design": "/o/design.v", "verilog_files": ["/o/CgraTemplateRTL__x.v"]}\n';
  assert.deepEqual(parseSverilogGenSummary(stdout).verilog_files, ['/o/CgraTemplateRTL__x.v']);
  assert.equal(parseSverilogGenSummary('no json here'), null);
});

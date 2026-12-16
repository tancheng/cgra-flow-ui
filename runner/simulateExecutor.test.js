import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GUARD_WORD,
  buildKernelSpec,
  compareAgainstGolden,
  demangleCppName,
  parseLlvmDefine,
  patchNeuraProgram,
} from './simulateExecutor.js';

test('parseLlvmDefine handles parenthesized attrs and demangles C++ symbol', () => {
  const ll =
    'define dso_local noundef i32 @_Z7my_axpyPKiS0_Pii(' +
    'ptr nocapture noundef readonly dereferenceable(16) %a, ' +
    'ptr nocapture noundef readonly %b, ' +
    'ptr nocapture noundef writeonly %out, ' +
    'i32 noundef %alpha) local_unnamed_addr #0 { ret i32 0 }';

  const parsed = parseLlvmDefine(ll, '_Z7my_axpyPKiS0_Pii');
  assert.equal(parsed.returnsValue, true);
  assert.equal(demangleCppName(parsed.sym), 'my_axpy');
  assert.deepEqual(
    parsed.params.map((p) => [p.name, p.kind]),
    [['a', 'array'], ['b', 'array'], ['out', 'array'], ['alpha', 'scalar']]
  );
});

test('buildKernelSpec, patchNeuraProgram, and compareAgainstGolden detect guard corruption', () => {
  const ll = 'define dso_local i32 @axpy(ptr %a, ptr %out, i32 %alpha) { ret i32 0 }';
  const spec = buildKernelSpec({
    kernelName: 'axpy',
    language: 'c++',
    llText: ll,
    userInputs: {
      args: [
        { values: [1, 2, 3, 4] },
        { values: [0, 0, 0, 0] },
        { value: 5 },
      ],
    },
  });
  assert.equal(spec.args[0].base, 0);
  assert.equal(spec.args[1].base, 6); // 4 + 2 guard words
  assert.equal(spec.initial_memory[4], GUARD_WORD);

  const rawProg = {
    array_config: {
      columns: 2,
      rows: 2,
      compiled_ii: 4,
      cores: [
        {
          entries: [
            {
              instructions: [
                {
                  operations: [
                    { opcode: 'GEP', src_operands: [{ operand: 'arg1' }, { operand: '$0' }] },
                    { opcode: 'MUL', src_operands: [{ operand: '$0' }, { operand: 'arg2' }] },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  };
  const { patchedProgram, meta } = patchNeuraProgram(spec, rawProg);
  assert.equal(meta.compiled_ii, 4);
  const ops = patchedProgram.array_config.cores[0].entries[0].instructions[0].operations;
  assert.equal(ops[0].src_operands[0].operand, '#6');
  assert.equal(ops[1].src_operands[1].operand, '#5');

  const golden = { return: 50, memory: [...spec.initial_memory] };
  golden.memory.splice(6, 4, 5, 10, 15, 20);

  const passCmp = compareAgainstGolden(spec, golden, { return: 50, memory: [...golden.memory], cycles: 40 });
  assert.equal(passCmp.passed, true);
  assert.equal(passCmp.stray_writes.length, 0);

  const badMem = [...golden.memory];
  badMem[4] = 12345;
  const failCmp = compareAgainstGolden(spec, golden, { return: 50, memory: badMem, cycles: 40 });
  assert.equal(failCmp.passed, false);
  assert.equal(failCmp.stray_writes.length, 1);
});

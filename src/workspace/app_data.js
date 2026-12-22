import { createDefaultPeConnections } from './peConnections.js';
import { DEFAULT_FUNCTION_UNITS } from '../shared/functionalUnitMapping.js';

const appData = (() => {
  const MULTI_CGRA_ROWS = 1;
  const MULTI_CGRA_COLUMNS = 1;
  // The default design must go all the way through synthesis and place & route on a
  // laptop (and on a 16 GB GitHub Actions runner) without any edits. A 4x4 CGRA with every
  // FU on every tile synthesizes to ~855k nangate45 cells (1.65 mm^2) and cannot be laid
  // out there, so the default is a 2x2 integer CGRA. Users can still grow it in the UI.
  const PE_ROWS = 2;
  const PE_COLUMNS = 2;

  // All integer FUs from the shared defaults; floating-point FUs (the largest units) are off.
  // The integer benchmarks (axpy, fft, fir, gemm, gemv, spmv, relu) need none of them.
  const FLOATING_POINT_FUS = ['fadd', 'fmul', 'fdiv', 'fmul_fadd', 'fadd_fadd', 'vfmul'];
  const functionalUnitDefaults = { ...DEFAULT_FUNCTION_UNITS };
  FLOATING_POINT_FUS.forEach((fu) => {
    functionalUnitDefaults[fu] = false;
  });

  const buildProcessingElements = (offsetY, offsetX) => {
    const pes = [];
    for (let row = 0; row < PE_ROWS; row += 1) {
      for (let col = 0; col < PE_COLUMNS; col += 1) {
        pes.push({
          id: `pe-${offsetY}-${offsetX}-${row}-${col}`,
          // Label format is (x, y) = (col, row) for Cartesian coordinates
          label: `PE (${col}, ${row})`,
          x: col,
          y: row,
          disabled: false,
          tileFunctionalUnits: { ...functionalUnitDefaults }
        });
      }
    }
    return pes;
  };

  const buildCgras = () => {
    const arrays = [];
    for (let row = 0; row < MULTI_CGRA_ROWS; row += 1) {
      for (let col = 0; col < MULTI_CGRA_COLUMNS; col += 1) {
        arrays.push({
          id: `cgra-${row}-${col}`,
          label: `CGRA (${col}, ${row})`,
          x: col,
          y: row,
          intraTopology: 'Mesh',
          sramBanks: 16,
          perCgraRows: PE_ROWS,
          perCgraColumns: PE_COLUMNS,
          configMemoryEntries: 16,
          router: {
            id: `router-${row}-${col}`
          },
          PEs: buildProcessingElements(row, col)
        });
      }
    }
    return arrays;
  };

  const architecture = {
    version: 1,
    architecture: {
      id: 'device-reference',
      name: 'Reference CGRA Device',
      totalSramKb: 1024,
      interTopology: 'Mesh',
      multiCgraRows: MULTI_CGRA_ROWS,
      multiCgraColumns: MULTI_CGRA_COLUMNS,
      vectorLanes: 1,
      dataBitwidth: 16,
      CGRAs: buildCgras()
    }
  };

  const peConnections = createDefaultPeConnections(architecture.architecture);
  architecture.architecture.PEConnections = peConnections;

  return architecture;
})();

export const defaultAppData = appData;

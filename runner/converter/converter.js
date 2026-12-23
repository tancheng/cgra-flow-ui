import yaml from 'js-yaml';
import { DEFAULT_FUNCTION_UNITS } from '../../src/shared/functionalUnitMapping.js';
import {
  assertTilePorts,
  cgraSpecsFromArch,
  finiteDim,
  generateLinkOverrides,
  maxPortsOf
} from '../../src/shared/tilePortRule.js';

export { generateLinkOverrides };

// Default values used when not specified in the input JSON
const DEFAULT_PER_CGRA_ROWS = 4;
const DEFAULT_PER_CGRA_COLUMNS = 4;
const DEFAULT_CTRL_MEM_ITEMS = 20;

// Maps frontend FU names (and legacy operation names) to canonical dataflow
// `fu_types` keys defined in `kFuTypesToOperations` (Architecture.h).
const FRONTEND_TO_DATAFLOW_FU = {
  alu: 'add',
  add: 'add',
  sub: 'add',
  mul: 'mul',
  div: 'div',
  rem: 'div',
  shift: 'shift',
  shl: 'shift',
  mac: 'mac',
  logic: 'logic',
  and: 'logic',
  or: 'logic',
  xor: 'logic',
  not: 'logic',
  cmp: 'cmp',
  icmp: 'cmp',
  fcmp: 'cmp',
  sel: 'sel',
  fadd: 'fadd',
  fsub: 'fadd',
  fmul: 'fmul',
  fdiv: 'fdiv',
  fmul_fadd: 'fmul_fadd',
  fadd_fadd: 'fadd_fadd',
  mem: 'mem',
  load: 'mem',
  store: 'mem',
  mem_indexed: 'mem_indexed',
  load_indexed: 'mem_indexed',
  store_indexed: 'mem_indexed',
  alloca: 'alloca',
  type_conv: 'type_conv',
  cast: 'type_conv',
  sext: 'type_conv',
  zext: 'type_conv',
  constant: 'constant',
  phi: 'phi',
  return: 'return',
  loop_control: 'loop_control',
  grant: 'grant',
  grant_once: 'grant',
  grant_predicate: 'grant',
  grant_always: 'grant',
  vfmul: 'vfmul',
  vector_reduce: 'vector_reduce',
  counter: 'counter',
  extract_predicate: 'extract_predicate'
};

// All canonical dataflow fu_types enabled by default when a tile has no FU config.
const DEFAULT_DATAFLOW_FU_TYPES = Array.from(
  new Set(
    Object.keys(DEFAULT_FUNCTION_UNITS)
      .map(key => FRONTEND_TO_DATAFLOW_FU[key])
      .filter(Boolean)
  )
);

function normalizeTopology(topology = 'mesh') {
  const lower = String(topology || 'mesh').trim().toLowerCase();
  if (lower === 'kingmesh' || lower === 'king mesh' || lower === 'king_mesh') {
    return 'king_mesh';
  }
  if (lower === 'ring') {
    return 'ring';
  }
  return 'mesh';
}

function normalizeFuTypes(fuTypes = []) {
  return Array.from(new Set(fuTypes)).sort();
}

/**
 * Maps frontend tileFunctionalUnits booleans to canonical dataflow `fu_types`.
 * @param {Object} tileFunctionalUnits - Object with FU names as keys, booleans as values
 * @returns {Array<string>} - Deduplicated canonical dataflow fu_types
 */
function functionalUnitsToDataflowFuTypes(tileFunctionalUnits) {
  if (!tileFunctionalUnits || typeof tileFunctionalUnits !== 'object') {
    return [];
  }

  const fuTypes = new Set();
  for (const [key, enabled] of Object.entries(tileFunctionalUnits)) {
    if (enabled === true && FRONTEND_TO_DATAFLOW_FU[key]) {
      fuTypes.add(FRONTEND_TO_DATAFLOW_FU[key]);
    }
  }
  return Array.from(fuTypes);
}

/**
 * Picks the most common FU set across enabled tiles to serve as `tile_defaults.fu_types`
 * so homogeneous arrays emit no redundant `tile_overrides` and heterogeneous tiles emit
 * minimal per-tile overrides.
 * @param {Array} cgras - Array of CGRA objects
 * @returns {Array<string>} - Default fu_types list
 */
function deriveDefaultFuTypes(cgras) {
  const fuSetCounts = new Map();

  cgras.forEach(cgra => {
    if (!Array.isArray(cgra?.PEs)) return;

    cgra.PEs.forEach(pe => {
      if (pe.disabled) return;

      const fus = normalizeFuTypes(functionalUnitsToDataflowFuTypes(pe.tileFunctionalUnits));
      if (fus.length === 0) return;

      const key = JSON.stringify(fus);
      const entry = fuSetCounts.get(key);
      if (entry) {
        entry.count += 1;
      } else {
        fuSetCounts.set(key, { fus, count: 1 });
      }
    });
  });

  let best = null;
  for (const entry of fuSetCounts.values()) {
    if (!best || entry.count > best.count) {
      best = entry;
    }
  }

  return best ? best.fus : [...DEFAULT_DATAFLOW_FU_TYPES];
}

function fuTypesEqual(fus1, fus2) {
  if (fus1.length !== fus2.length) return false;
  const sorted1 = normalizeFuTypes(fus1);
  const sorted2 = normalizeFuTypes(fus2);
  return sorted1.every((fu, idx) => fu === sorted2[idx]);
}

/**
 * Generates tile overrides for disabled tiles (`existence: false`) and
 * enabled tiles whose `fu_types` differ from `tile_defaults.fu_types`.
 * @param {Array} cgras - Array of CGRA objects
 * @param {Array<string>} defaultFuTypes - Default fu_types list
 * @returns {Array} - Array of tile override objects
 */
function generateTileOverrides(cgras, defaultFuTypes) {
  const overrides = [];
  const normalizedDefault = normalizeFuTypes(defaultFuTypes || []);

  cgras.forEach(cgra => {
    if (!Array.isArray(cgra?.PEs)) return;

    const cgraX = cgra.x ?? 0;
    const cgraY = cgra.y ?? 0;

    cgra.PEs.forEach(pe => {
      const tileX = pe.x ?? 0;
      const tileY = pe.y ?? 0;

      if (pe.disabled === true) {
        overrides.push({
          cgra_x: cgraX,
          cgra_y: cgraY,
          tile_x: tileX,
          tile_y: tileY,
          existence: false
        });
        return;
      }

      const tileFus = normalizeFuTypes(
        functionalUnitsToDataflowFuTypes(pe.tileFunctionalUnits)
      );
      if (tileFus.length > 0 && !fuTypesEqual(tileFus, normalizedDefault)) {
        overrides.push({
          cgra_x: cgraX,
          cgra_y: cgraY,
          tile_x: tileX,
          tile_y: tileY,
          fu_types: tileFus,
          existence: true
        });
      }
    });
  });

  return overrides;
}

/**
 * Converts CGRA Flow UI JSON architecture to dataflow YAML format
 * @param {Object} jsonArchitecture - The JSON architecture from the UI
 * @returns {Object} - YAML-compatible object structure
 */
export function convertJsonToYaml(jsonArchitecture) {
  const arch = jsonArchitecture?.architecture;

  if (!arch) {
    throw new Error('Invalid architecture: missing architecture object');
  }

  // Get first CGRA as template for defaults
  const firstCgra = Array.isArray(arch.CGRAs) && arch.CGRAs.length > 0
    ? arch.CGRAs[0]
    : {};

  const cgras = arch.CGRAs || [];
  const defaultFuTypes = deriveDefaultFuTypes(cgras);
  const tileOverrides = generateTileOverrides(cgras, defaultFuTypes);
  const linkOverrides = generateLinkOverrides(arch);
  // Normalized once, so the port check and the yaml use the same size.
  const portDefaults = {
    rows: finiteDim(firstCgra.perCgraRows, DEFAULT_PER_CGRA_ROWS),
    columns: finiteDim(firstCgra.perCgraColumns, DEFAULT_PER_CGRA_COLUMNS),
    topology: normalizeTopology(firstCgra.intraTopology || 'Mesh'),
    maxPorts: maxPortsOf(arch)
  };
  assertTilePorts(
    portDefaults,
    linkOverrides,
    // The yaml has one per_cgra_defaults (the first CGRA's size and
    // topology), so every CGRA is checked as the fabric Neura builds from it.
    cgraSpecsFromArch(arch, { ...portDefaults, topologyOf: () => portDefaults.topology, sameSize: true })
  );

  // Build the target YAML structure matching coredac/dataflow ArchParser
  const yamlStructure = {
    architecture: {
      name: arch.name || 'NeuraMultiCgra',
      version: '1.0'
    },

    multi_cgra_defaults: {
      base_topology: normalizeTopology(arch.interTopology || 'Mesh'),
      rows: arch.multiCgraRows ?? 1,
      columns: arch.multiCgraColumns ?? 1
    },

    per_cgra_defaults: {
      rows: portDefaults.rows,
      columns: portDefaults.columns,
      ctrl_mem_items: firstCgra.configMemoryEntries ?? DEFAULT_CTRL_MEM_ITEMS,
      // Hardware limit on ports per tile; Neura checks the links against it.
      max_ports_per_tile: portDefaults.maxPorts,
      base_topology: normalizeTopology(firstCgra.intraTopology || 'Mesh')
    },

    tile_defaults: {
      num_registers: 32,
      fu_types: defaultFuTypes
    },

    link_defaults: {
      latency: 1,
      bandwidth: arch.dataBitwidth ?? 16
    },

    link_overrides: linkOverrides,
    tile_overrides: tileOverrides,

    extensions: {
      crossbar: false
    },

    simulator: {
      execution_model: 'serial',
      logging: {
        enabled: true,
        file: 'output.log'
      },
      driver: {
        name: 'Driver',
        frequency: '1GHz'
      },
      device: {
        name: 'Device',
        frequency: '1GHz',
        bind_to_architecture: true
      }
    }
  };

  // Add memory configuration if present
  if (arch.totalSramKb != null) {
    yamlStructure.multi_cgra_defaults.memory = {
      capacity: arch.totalSramKb
    };
  }

  if (firstCgra.sramBanks != null) {
    yamlStructure.per_cgra_defaults.memory = {
      banks: firstCgra.sramBanks
    };
  }

  return yamlStructure;
}

/**
 * Converts CGRA Flow UI JSON to YAML string
 * @param {Object} jsonArchitecture - The JSON architecture from the UI
 * @returns {string} - YAML string
 */
export function convertJsonToYamlString(jsonArchitecture) {
  const yamlObj = convertJsonToYaml(jsonArchitecture);
  return yaml.dump(yamlObj, {
    indent: 2,
    lineWidth: -1, // Don't wrap lines
    noRefs: true,
    sortKeys: false
  });
}

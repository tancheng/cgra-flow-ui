import yaml from 'js-yaml';
import { DEFAULT_FUNCTION_UNITS } from '../../src/shared/functionalUnitMapping.js';
import { assertTilePorts } from '../../src/shared/tilePortRule.js';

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
 * Generates link overrides from the UI's PE connections: disabled links, and
 * every enabled same-CGRA link that is not between horizontally or vertically
 * adjacent PEs (diagonals, which a mesh lacks, and links between non-adjacent
 * PEs). Bidirectional connections give one override per direction.
 * @param {Object} arch - Architecture object from the UI
 * @returns {Array} - Array of link override objects
 */
export function generateLinkOverrides(arch) {
  const connections = Array.isArray(arch?.PEConnections) ? arch.PEConnections : [];
  const explicit = Array.isArray(arch?.link_overrides) ? arch.link_overrides : [];
  if (connections.length === 0) return [...explicit];

  const peLookup = new Map();
  (arch.CGRAs || []).forEach(cgra => {
    const cgraX = cgra.x ?? 0;
    const cgraY = cgra.y ?? 0;
    (cgra.PEs || []).forEach(pe => {
      if (pe?.id) {
        peLookup.set(pe.id, { cgraX, cgraY, tileX: pe.x ?? 0, tileY: pe.y ?? 0 });
      }
    });
  });

  const key = ov => [
    ov.src_cgra_x, ov.src_cgra_y, ov.src_tile_x, ov.src_tile_y,
    ov.dst_cgra_x, ov.dst_cgra_y, ov.dst_tile_x, ov.dst_tile_y
  ].join(',');
  const derived = new Map();
  connections.forEach(conn => {
    const isDisabled = conn?.disabled === true || conn?.enabled === false;
    // The UI writes `source`/`destination`; older payloads used `from`/`to`.
    const src = peLookup.get((conn?.source ?? conn?.from)?.peId);
    const dst = peLookup.get((conn?.destination ?? conn?.to)?.peId);
    if (!src || !dst) return;

    const sameCgra = src.cgraX === dst.cgraX && src.cgraY === dst.cgraY;
    const cardinalNeighbor =
      Math.abs(dst.tileX - src.tileX) + Math.abs(dst.tileY - src.tileY) === 1;
    if (!isDisabled && !(sameCgra && !cardinalNeighbor)) return;

    const pairs = conn?.bidirectional === true ? [[src, dst], [dst, src]] : [[src, dst]];
    pairs.forEach(([a, b]) => {
      const ov = {
        src_cgra_x: a.cgraX,
        src_cgra_y: a.cgraY,
        dst_cgra_x: b.cgraX,
        dst_cgra_y: b.cgraY,
        src_tile_x: a.tileX,
        src_tile_y: a.tileY,
        dst_tile_x: b.tileX,
        dst_tile_y: b.tileY,
        existence: !isDisabled
      };
      // A disabled record for the same directed link wins over an enabled one.
      if (!derived.has(key(ov)) || isDisabled) {
        derived.set(key(ov), ov);
      }
    });
  });

  // Explicit link_overrides take precedence over links derived from connections.
  const explicitKeys = new Set(explicit.map(key));
  return [...[...derived.entries()].filter(([k]) => !explicitKeys.has(k)).map(([, ov]) => ov), ...explicit];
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
  assertTilePorts(
    firstCgra.perCgraRows ?? DEFAULT_PER_CGRA_ROWS,
    firstCgra.perCgraColumns ?? DEFAULT_PER_CGRA_COLUMNS,
    normalizeTopology(firstCgra.intraTopology || 'Mesh'),
    linkOverrides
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
      rows: firstCgra.perCgraRows ?? DEFAULT_PER_CGRA_ROWS,
      columns: firstCgra.perCgraColumns ?? DEFAULT_PER_CGRA_COLUMNS,
      ctrl_mem_items: firstCgra.configMemoryEntries ?? DEFAULT_CTRL_MEM_ITEMS,
      base_topology: normalizeTopology(firstCgra.intraTopology || 'Mesh')
    },

    tile_defaults: {
      num_registers: 32,
      fu_types: defaultFuTypes
    },

    link_defaults: {
      latency: 1,
      bandwidth: arch.dataBitwidth ?? 32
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

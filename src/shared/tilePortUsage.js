import {
  MAX_TILE_PORTS,
  maxPortsOf,
  cgraSpecsFromArch,
  cgraTilePorts,
  generateLinkOverrides,
  normalizeTopology,
  portName,
  tilePortMessage
} from './tilePortRule.js';

// Port usage of every PE of a UI architecture. The UI counts ports exactly as
// the yaml export and the port check in the runner, Neura and VectorCGRA do:
// each CGRA's base topology (mesh, king mesh or ring) plus the link overrides
// derived from the PE connections. Links between CGRAs use the reserved edge
// ports and are not counted.

const DEFAULT_SIZE = 4;

const cgraKey = (x, y) => `${x ?? 0},${y ?? 0}`;

/** The architecture's port limit; the default while the UI holds a bad value. */
const usageLimit = (arch) => {
  try {
    return maxPortsOf(arch);
  } catch {
    return MAX_TILE_PORTS;
  }
};

/**
 * Returns Map<peId, { ports: [{dx, dy, name}], count, limit, overLimit }> for every
 * enabled PE, for the links of `architecture` with its PE connections replaced
 * by `connections` (defaults to the architecture's PEConnections).
 */
export const computeTilePortUsage = (architecture, connections = architecture?.PEConnections) => {
  const arch = { ...architecture, PEConnections: Array.isArray(connections) ? connections : [] };
  const cgras = Array.isArray(arch.CGRAs) ? arch.CGRAs : [];
  const first = cgras[0] ?? {};
  const limit = usageLimit(arch);
  const specs = cgraSpecsFromArch(arch, {
    maxPorts: limit,
    rows: Number(first.perCgraRows) || DEFAULT_SIZE,
    columns: Number(first.perCgraColumns) || DEFAULT_SIZE,
    // Neura exports carry one CGRA size and topology, the first CGRA's.
    topologyOf: () => normalizeTopology(first.intraTopology || 'Mesh'),
    sameSize: true
  });

  const overridesByCgra = new Map();
  generateLinkOverrides(arch).forEach((ov) => {
    const src = cgraKey(ov.src_cgra_x, ov.src_cgra_y);
    if (src !== cgraKey(ov.dst_cgra_x, ov.dst_cgra_y)) return;
    if (!overridesByCgra.has(src)) overridesByCgra.set(src, []);
    overridesByCgra.get(src).push(ov);
  });

  const usage = new Map();
  cgras.forEach((cgra) => {
    const key = cgraKey(cgra?.x, cgra?.y);
    const spec = specs.get(key);
    if (!spec) return;
    const { ports } = cgraTilePorts(spec, overridesByCgra.get(key) ?? []);
    (cgra.PEs || []).forEach((pe) => {
      const offsets = pe?.id ? ports.get(`${pe.x ?? 0},${pe.y ?? 0}`) : null;
      if (!offsets) return;
      usage.set(pe.id, {
        ports: offsets.map(([dx, dy]) => ({ dx, dy, name: portName(dx, dy) })),
        count: offsets.length,
        limit,
        overLimit: offsets.length > limit
      });
    });
  });
  return usage;
};

/** One message per PE that needs more ports than the architecture's limit. */
export const tilePortErrors = (architecture, connections) => {
  const coords = new Map();
  (architecture?.CGRAs || []).forEach((cgra) =>
    (cgra.PEs || []).forEach((pe) => pe?.id && coords.set(pe.id, [pe.x ?? 0, pe.y ?? 0]))
  );
  const errors = [];
  computeTilePortUsage(architecture, connections).forEach((entry, peId) => {
    if (!entry.overLimit) return;
    const [x, y] = coords.get(peId) ?? [];
    errors.push(tilePortMessage(x, y, entry.ports.map(({ dx, dy }) => [dx, dy]), entry.limit));
  });
  return errors;
};

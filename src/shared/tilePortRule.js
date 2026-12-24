// Per-tile port limit shared by the UI and the runner's converters.
//
// The limit is a property of the target hardware: the architecture's
// `maxPortsPerTile` (exported as `max_ports_per_tile` in the Neura and the
// VectorCGRA yaml), 8 when unset, which is also the most VectorCGRA supports.
//
// A tile has that many data ports. It uses one port per neighbor offset it links to
// (in either direction), and the cardinal ports facing the CGRA edge are
// reserved for the data memory and inter-CGRA connections. Links between
// non-adjacent tiles ("multi-hop links") can only take the remaining ports. Neura
// and VectorCGRA apply the same rule when they read an architecture.

/** Default per-tile port limit, and the most VectorCGRA tiles support. */
export const MAX_TILE_PORTS = 8;

/**
 * The per-tile port limit of a UI architecture (`maxPortsPerTile`) or of an
 * architecture yaml (`per_cgra_defaults` / `cgra_defaults.max_ports_per_tile`),
 * MAX_TILE_PORTS when unset. Throws for anything but an integer 1..MAX_TILE_PORTS.
 */
export const maxPortsOf = (arch) => {
  const value = arch?.maxPortsPerTile
    ?? arch?.per_cgra_defaults?.max_ports_per_tile
    ?? arch?.cgra_defaults?.max_ports_per_tile
    ?? MAX_TILE_PORTS;
  if (!Number.isInteger(value) || value < 1 || value > MAX_TILE_PORTS) {
    throw new Error(
      `maxPortsPerTile is ${JSON.stringify(value)}, but a tile supports 1 to ${MAX_TILE_PORTS} ports`
    );
  }
  return value;
};

const COMPASS_NAMES = {
  '1,0': 'EAST',
  '-1,0': 'WEST',
  '0,1': 'NORTH',
  '0,-1': 'SOUTH',
  '1,1': 'NORTHEAST',
  '-1,1': 'NORTHWEST',
  '1,-1': 'SOUTHEAST',
  '-1,-1': 'SOUTHWEST'
};

/** Neura's name for the port facing offset (dx, dy). */
export const portName = (dx, dy) => COMPASS_NAMES[`${dx},${dy}`] ?? `X${dx}Y${dy}`;

/** Normalizes a UI / yaml topology name to `mesh`, `king_mesh` or `ring`. */
export const normalizeTopology = (topology = 'mesh') => {
  const lower = String(topology || 'mesh').trim().toLowerCase();
  if (lower === 'kingmesh' || lower === 'king mesh' || lower === 'king_mesh') {
    return 'king_mesh';
  }
  if (lower === 'ring') {
    return 'ring';
  }
  return 'mesh';
};

/**
 * True when the CGRA's base topology already links the two PEs both ways
 * (cardinal neighbors, plus diagonals in a king mesh). A custom link between
 * them would change nothing, and a one-way one could not take away the base
 * link going back, so the editor does not offer it.
 */
export const isBaseNeighbor = (from, to) => {
  const dx = Math.abs(Number(to?.pe?.x ?? 0) - Number(from?.pe?.x ?? 0));
  const dy = Math.abs(Number(to?.pe?.y ?? 0) - Number(from?.pe?.y ?? 0));
  if (dx + dy === 1) return true;
  return dx === 1 && dy === 1 &&
    normalizeTopology(from?.cgra?.intraTopology || 'Mesh') === 'king_mesh';
};

/** Offsets of the cardinal ports facing the edge of a rows x columns CGRA. */
export const reservedOffsets = (x, y, rows, columns) => {
  const offsets = [];
  if (x === 0) offsets.push([-1, 0]);
  if (x === columns - 1) offsets.push([1, 0]);
  if (y === 0) offsets.push([0, -1]);
  if (y === rows - 1) offsets.push([0, 1]);
  return offsets;
};

const tileKey = (x, y) => `${x},${y}`;

/**
 * Directed links [[sx, sy], [dx, dy]] of one CGRA's base topology: a mesh
 * links cardinal neighbors and a king mesh adds diagonals. A ring counts as a
 * mesh: VectorCGRA builds a mesh for it (it has no ring inside a CGRA), and
 * the port limit follows the hardware. Neura's ring uses fewer links, so it
 * accepts everything this check accepts. Links to disabled tiles are kept:
 * VectorCGRA keeps a disabled tile in the fabric with its links, so their
 * ports stay taken on the neighbors.
 */
export const baseLinks = (rows, columns, topology) => {
  const steps = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  if (topology === 'king_mesh') {
    steps.push([1, 1], [-1, 1], [1, -1], [-1, -1]);
  }
  const links = [];
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < columns; x += 1) {
      steps.forEach(([dx, dy]) => {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && nx < columns && ny >= 0 && ny < rows) {
          links.push([[x, y], [nx, ny]]);
        }
      });
    }
  }
  return links;
};

const compareOffsets = (a, b) => a[0] - b[0] || a[1] - b[1];

/**
 * Applies one CGRA's link overrides to its base links and returns, for every
 * enabled tile, the sorted port offsets it needs: Map<"x,y", [[dx, dy], ...]>.
 * A link whose end lies outside the CGRA is reported in `outside`.
 */
export const cgraTilePorts = ({ rows, columns, topology, disabledTiles = new Set() }, overrides = []) => {
  const linkKey = ([[sx, sy], [tx, ty]]) => `${sx},${sy}->${tx},${ty}`;
  const links = new Map(
    baseLinks(rows, columns, topology).map((link) => [linkKey(link), link])
  );
  const outside = [];
  const inside = (x, y) => x >= 0 && x < columns && y >= 0 && y < rows;
  overrides.forEach((ov) => {
    const link = [[ov.src_tile_x, ov.src_tile_y], [ov.dst_tile_x, ov.dst_tile_y]];
    if (ov.existence === false) {
      links.delete(linkKey(link));
    } else if (!inside(...link[0]) || !inside(...link[1])) {
      outside.push(link);
    } else {
      links.set(linkKey(link), link);
    }
  });

  const offsets = new Map();
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < columns; x += 1) {
      if (disabledTiles.has(tileKey(x, y))) continue;
      const used = new Map();
      reservedOffsets(x, y, rows, columns).forEach((o) => used.set(o.join(','), o));
      offsets.set(tileKey(x, y), used);
    }
  }
  links.forEach(([[sx, sy], [tx, ty]]) => {
    offsets.get(tileKey(sx, sy))?.set(`${tx - sx},${ty - sy}`, [tx - sx, ty - sy]);
    offsets.get(tileKey(tx, ty))?.set(`${sx - tx},${sy - ty}`, [sx - tx, sy - ty]);
  });
  const ports = new Map();
  offsets.forEach((used, key) => ports.set(key, [...used.values()].sort(compareOffsets)));
  return { ports, outside };
};

/** The message for a tile that needs more than `maxPorts` ports. */
export const tilePortMessage = (x, y, offsets, maxPorts = MAX_TILE_PORTS) =>
  `Tile (${x}, ${y}) needs ${offsets.length} ports, but a tile has ${maxPorts} ` +
  `(edge-facing cardinal ports are reserved): ${offsets.map(([dx, dy]) => portName(dx, dy)).join(' ')}`;

/**
 * One message per tile of the CGRA that needs more than `spec.maxPorts`
 * (default MAX_TILE_PORTS) ports, plus one per link override that leaves the CGRA.
 */
export const cgraTilePortErrors = (spec, overrides = []) => {
  const { ports, outside } = cgraTilePorts(spec, overrides);
  const maxPorts = spec.maxPorts ?? MAX_TILE_PORTS;
  const errors = [];
  for (let y = 0; y < spec.rows; y += 1) {
    for (let x = 0; x < spec.columns; x += 1) {
      const offsets = ports.get(tileKey(x, y));
      if (offsets && offsets.length > maxPorts) {
        errors.push(tilePortMessage(x, y, offsets, maxPorts));
      }
    }
  }
  outside.forEach(([[sx, sy], [tx, ty]]) => {
    errors.push(
      `Link (${sx}, ${sy}) -> (${tx}, ${ty}) leaves the ${spec.columns}x${spec.rows} CGRA`
    );
  });
  return errors;
};

const DEFAULT_DIM = 4;
/** Largest CGRA (in tiles) the port check accepts. */
export const MAX_CGRA_TILES = 64 * 64;

/** A finite positive integer CGRA dimension, else `fallback`. */
export const finiteDim = (value, fallback = DEFAULT_DIM) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 1 ? Math.floor(numeric) : fallback;
};

/**
 * Per-CGRA specs for the port check, keyed "cgraX,cgraY": dimensions, base
 * topology and disabled tiles of every CGRA in a UI architecture. `topologyOf`
 * picks the topology the target (Neura or VectorCGRA) builds for a CGRA.
 * `tileOverrides` (yaml format) adds tiles disabled with `existence: false`.
 * `sameSize: true` gives every CGRA `rows` x `columns`, for targets (Neura)
 * whose yaml carries one CGRA size. `maxPorts` is the per-tile port limit.
 */
export const cgraSpecsFromArch = (
  arch,
  { rows, columns, topologyOf, tileOverrides = [], sameSize = false, maxPorts = MAX_TILE_PORTS }
) => {
  const specs = new Map();
  const defaultRows = finiteDim(rows);
  const defaultColumns = finiteDim(columns);
  const specOf = (key, cgra) => {
    if (!specs.has(key)) {
      specs.set(key, {
        rows: sameSize ? defaultRows : finiteDim(cgra?.perCgraRows ?? cgra?.rows, defaultRows),
        columns: sameSize ? defaultColumns : finiteDim(cgra?.perCgraColumns ?? cgra?.columns, defaultColumns),
        topology: topologyOf(cgra),
        maxPorts,
        disabledTiles: new Set()
      });
    }
    return specs.get(key);
  };
  (Array.isArray(arch?.CGRAs) ? arch.CGRAs : []).forEach((cgra) => {
    const spec = specOf(tileKey(cgra?.x ?? 0, cgra?.y ?? 0), cgra);
    (cgra?.PEs || [])
      .filter((pe) => pe?.disabled === true)
      .forEach((pe) => spec.disabledTiles.add(tileKey(pe.x ?? 0, pe.y ?? 0)));
  });
  (Array.isArray(tileOverrides) ? tileOverrides : [])
    .filter((ov) => ov?.existence === false)
    .forEach((ov) => {
      specOf(tileKey(ov.cgra_x ?? 0, ov.cgra_y ?? 0), undefined)
        .disabledTiles.add(tileKey(ov.tile_x ?? 0, ov.tile_y ?? 0));
    });
  return specs;
};

/**
 * Applies link_overrides (Neura/VectorCGRA format) to the base links of each
 * CGRA and throws when a tile needs more than its CGRA's `maxPorts` ports. Links
 * between CGRAs use the reserved edge-facing ports and are not counted.
 * `specs` (from cgraSpecsFromArch) gives each CGRA's dimensions; CGRAs not in
 * it use `defaults` ({ rows, columns, topology, maxPorts }).
 */
export const assertTilePorts = (defaults, linkOverrides = [], specs = new Map()) => {
  const perCgra = new Map([...specs.keys()].map((key) => [key, []]));
  if (perCgra.size === 0) perCgra.set('0,0', []);
  linkOverrides.forEach((ov) => {
    const src = tileKey(ov.src_cgra_x ?? 0, ov.src_cgra_y ?? 0);
    const dst = tileKey(ov.dst_cgra_x ?? 0, ov.dst_cgra_y ?? 0);
    if (src !== dst) return;
    if (!perCgra.has(src)) perCgra.set(src, []);
    perCgra.get(src).push(ov);
  });
  const errors = [];
  [...perCgra.keys()].sort().forEach((cgra) => {
    const raw = specs.get(cgra) ?? defaults;
    const spec = { ...raw, rows: finiteDim(raw.rows), columns: finiteDim(raw.columns) };
    // The check walks every tile, so a bogus size must not stall the worker.
    if (spec.rows * spec.columns > MAX_CGRA_TILES) {
      throw new Error(
        `CGRA (${cgra.replace(',', ', ')}) is ${spec.columns}x${spec.rows}; ` +
        `a CGRA has at most ${MAX_CGRA_TILES} tiles.`
      );
    }
    const prefix = perCgra.size > 1 ? `CGRA (${cgra.replace(',', ', ')}) ` : '';
    cgraTilePortErrors(spec, perCgra.get(cgra)).forEach((e) => errors.push(prefix + e));
  });
  if (errors.length > 0) {
    throw new Error(`Too many links on a tile:\n${errors.join('\n')}`);
  }
};

/**
 * Derives link_overrides from the UI's PE connections: disabled links, and
 * every enabled same-CGRA link that is not between horizontally or vertically
 * adjacent PEs (diagonals, which a mesh lacks, and links between non-adjacent
 * PEs). Bidirectional connections give one override per direction. Explicit
 * `arch.link_overrides` take precedence.
 *
 * A diagonal or multi-hop link that touches a disabled PE is left out.
 *
 * Base links whose connection record is missing are not turned into removals:
 * agent-written payloads may list only some links, so a missing record does not
 * mean "removed". Remove a base link with a `disabled: true` record instead.
 */
export const generateLinkOverrides = (arch) => {
  const connections = Array.isArray(arch?.PEConnections) ? arch.PEConnections : [];
  const explicit = Array.isArray(arch?.link_overrides) ? arch.link_overrides : [];
  if (connections.length === 0) return [...explicit];

  const peLookup = new Map();
  (arch.CGRAs || []).forEach((cgra) => {
    const cgraX = cgra.x ?? 0;
    const cgraY = cgra.y ?? 0;
    (cgra.PEs || []).forEach((pe) => {
      if (pe?.id) {
        peLookup.set(pe.id, {
          cgraX, cgraY, tileX: pe.x ?? 0, tileY: pe.y ?? 0, disabled: pe.disabled === true
        });
      }
    });
  });

  const key = (ov) =>
    [
      ov.src_cgra_x, ov.src_cgra_y, ov.src_tile_x, ov.src_tile_y,
      ov.dst_cgra_x, ov.dst_cgra_y, ov.dst_tile_x, ov.dst_tile_y
    ].join(',');
  const derived = new Map();
  connections.forEach((conn) => {
    const isDisabled = conn?.disabled === true || conn?.enabled === false;
    // The UI writes `source`/`destination`; older payloads used `from`/`to`.
    const src = peLookup.get((conn?.source ?? conn?.from)?.peId);
    const dst = peLookup.get((conn?.destination ?? conn?.to)?.peId);
    if (!src || !dst) return;

    const sameCgra = src.cgraX === dst.cgraX && src.cgraY === dst.cgraY;
    const cardinalNeighbor = Math.abs(dst.tileX - src.tileX) + Math.abs(dst.tileY - src.tileY) === 1;
    if (!isDisabled && !(sameCgra && !cardinalNeighbor)) return;
    // Neither Neura nor VectorCGRA builds a diagonal or multi-hop link to a
    // disabled tile, so it is left out and takes no port.
    if (!isDisabled && (src.disabled || dst.disabled)) return;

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

  const explicitKeys = new Set(explicit.map(key));
  return [
    ...[...derived.entries()].filter(([k]) => !explicitKeys.has(k)).map(([, ov]) => ov),
    ...explicit
  ];
};

// Per-tile port limit shared by the UI and the runner's converters.
//
// A tile has 8 data ports. It uses one port per neighbor offset it links to
// (in either direction), and the cardinal ports facing the CGRA edge are
// reserved for the data memory and inter-CGRA connections. Links between
// non-adjacent tiles ("skip links") can only take the remaining ports. Neura
// and VectorCGRA apply the same rule when they read an architecture.

export const MAX_TILE_PORTS = 8;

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

/** Offsets of the cardinal ports facing the edge of a rows x columns CGRA. */
export const reservedOffsets = (x, y, rows, columns) => {
  const offsets = [];
  if (x === 0) offsets.push([-1, 0]);
  if (x === columns - 1) offsets.push([1, 0]);
  if (y === 0) offsets.push([0, -1]);
  if (y === rows - 1) offsets.push([0, 1]);
  return offsets;
};

/** Directed links [[sx, sy], [dx, dy]] of a mesh or king mesh. */
export const baseLinks = (rows, columns, topology) => {
  const steps = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  if (topology === 'king_mesh') {
    steps.push([1, 1], [-1, 1], [1, -1], [-1, -1]);
  }
  const links = [];
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < columns; x += 1) {
      steps.forEach(([dx, dy]) => {
        if (x + dx >= 0 && x + dx < columns && y + dy >= 0 && y + dy < rows) {
          links.push([[x, y], [x + dx, y + dy]]);
        }
      });
    }
  }
  return links;
};

const compareOffsets = (a, b) => a[0] - b[0] || a[1] - b[1];

/**
 * Returns one message per tile of a rows x columns CGRA that needs more than
 * MAX_TILE_PORTS ports for the given directed links.
 */
export const tilePortErrors = (rows, columns, links) => {
  const offsets = new Map();
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < columns; x += 1) {
      const used = new Map();
      reservedOffsets(x, y, rows, columns).forEach((o) => used.set(o.join(','), o));
      offsets.set(`${x},${y}`, used);
    }
  }
  links.forEach(([[sx, sy], [tx, ty]]) => {
    offsets.get(`${sx},${sy}`)?.set(`${tx - sx},${ty - sy}`, [tx - sx, ty - sy]);
    offsets.get(`${tx},${ty}`)?.set(`${sx - tx},${sy - ty}`, [sx - tx, sy - ty]);
  });
  const errors = [];
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < columns; x += 1) {
      const used = [...offsets.get(`${x},${y}`).values()].sort(compareOffsets);
      if (used.length > MAX_TILE_PORTS) {
        errors.push(
          `Tile (${x}, ${y}) needs ${used.length} ports, but a tile has ${MAX_TILE_PORTS} ` +
            `(edge-facing cardinal ports are reserved): ${used.map(([dx, dy]) => portName(dx, dy)).join(' ')}`
        );
      }
    }
  }
  return errors;
};

/**
 * Applies link_overrides (Neura/VectorCGRA format) to the base links of each
 * CGRA and throws when a tile needs more than MAX_TILE_PORTS ports. Links
 * between CGRAs use the reserved edge-facing ports and are not counted.
 */
export const assertTilePorts = (rows, columns, topology, linkOverrides = []) => {
  const key = ([[sx, sy], [tx, ty]]) => `${sx},${sy}->${tx},${ty}`;
  const base = () => new Map(baseLinks(rows, columns, topology).map((l) => [key(l), l]));
  const perCgra = new Map([['0,0', base()]]);
  linkOverrides.forEach((ov) => {
    const src = `${ov.src_cgra_x ?? 0},${ov.src_cgra_y ?? 0}`;
    const dst = `${ov.dst_cgra_x ?? 0},${ov.dst_cgra_y ?? 0}`;
    if (src !== dst) {
      return;
    }
    if (!perCgra.has(src)) {
      perCgra.set(src, base());
    }
    const links = perCgra.get(src);
    const link = [[ov.src_tile_x, ov.src_tile_y], [ov.dst_tile_x, ov.dst_tile_y]];
    if (ov.existence === false) {
      links.delete(key(link));
    } else {
      links.set(key(link), link);
    }
  });
  const errors = [];
  [...perCgra.keys()].sort().forEach((cgra) => {
    const prefix = perCgra.size > 1 ? `CGRA (${cgra.replace(',', ', ')}) ` : '';
    tilePortErrors(rows, columns, [...perCgra.get(cgra).values()]).forEach((e) =>
      errors.push(prefix + e)
    );
  });
  if (errors.length > 0) {
    throw new Error(`Too many links on a tile:\n${errors.join('\n')}`);
  }
};

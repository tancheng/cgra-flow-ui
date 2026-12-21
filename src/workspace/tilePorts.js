import { buildPeSpatialIndex } from './peConnections.js';

import { MAX_TILE_PORTS, portName } from '../shared/tilePortRule.js';

// See src/shared/tilePortRule.js for the rule (8 ports per tile, edge-facing
// cardinal ports reserved).
export { MAX_TILE_PORTS, portName };

const offsetKey = (dx, dy) => `${dx},${dy}`;

const comparePorts = (a, b) => a.dx - b.dx || a.dy - b.dy;

/**
 * Returns Map<peId, { ports: [{dx, dy, name}], count, overLimit }> for every
 * enabled PE, counting the links in `connections` (defaults to the
 * architecture's PEConnections).
 */
export const computeTilePortUsage = (architecture, connections = architecture?.PEConnections) => {
  const index = buildPeSpatialIndex(architecture);
  const offsetsByPe = new Map();

  index.peById.forEach((meta) => {
    if (meta.pe?.disabled) return;
    const offsets = new Map();
    const rows = Number(meta.cgra?.perCgraRows) || meta.localRow + 1;
    const columns = Number(meta.cgra?.perCgraColumns) || meta.localColumn + 1;
    const reserve = (dx, dy) => offsets.set(offsetKey(dx, dy), { dx, dy });
    if (meta.localColumn === 0) reserve(-1, 0);
    if (meta.localColumn === columns - 1) reserve(1, 0);
    if (meta.localRow === 0) reserve(0, -1);
    if (meta.localRow === rows - 1) reserve(0, 1);
    offsetsByPe.set(meta.id, offsets);
  });

  const addOffset = (fromMeta, toMeta) => {
    const offsets = offsetsByPe.get(fromMeta.id);
    if (!offsets) return;
    const dx = toMeta.globalColumn - fromMeta.globalColumn;
    const dy = toMeta.globalRow - fromMeta.globalRow;
    if (dx === 0 && dy === 0) return;
    offsets.set(offsetKey(dx, dy), { dx, dy });
  };

  (Array.isArray(connections) ? connections : []).forEach((connection) => {
    if (!connection || connection.disabled === true || connection.enabled === false) return;
    const src = index.peById.get(connection.source?.peId);
    const dst = index.peById.get(connection.destination?.peId);
    if (!src || !dst) return;
    // Both ends of a link use the port that faces the other end.
    addOffset(src, dst);
    addOffset(dst, src);
  });

  const usage = new Map();
  offsetsByPe.forEach((offsets, peId) => {
    const ports = [...offsets.values()]
      .sort(comparePorts)
      .map(({ dx, dy }) => ({ dx, dy, name: portName(dx, dy) }));
    usage.set(peId, { ports, count: ports.length, overLimit: ports.length > MAX_TILE_PORTS });
  });
  return usage;
};

/** One message per PE that needs more than MAX_TILE_PORTS ports. */
export const tilePortErrors = (architecture, connections) => {
  const index = buildPeSpatialIndex(architecture);
  const errors = [];
  computeTilePortUsage(architecture, connections).forEach((entry, peId) => {
    if (!entry.overLimit) return;
    const meta = index.peById.get(peId);
    errors.push(
      `Tile (${meta?.localColumn}, ${meta?.localRow}) needs ${entry.count} ports, but a tile has ` +
        `${MAX_TILE_PORTS} (edge-facing cardinal ports are reserved): ` +
        entry.ports.map((port) => port.name).join(' ')
    );
  });
  return errors;
};

// See src/shared/tilePortRule.js for the rule (maxPortsPerTile ports per tile, default 8, edge-facing
// cardinal ports reserved) and src/shared/tilePortUsage.js for the count.
export { finiteDim, MAX_TILE_PORTS, portName } from '../shared/tilePortRule.js';
export { computeTilePortUsage, tilePortErrors } from '../shared/tilePortUsage.js';

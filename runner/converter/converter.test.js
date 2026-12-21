import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { convertJsonToYaml } from './converter.js';

describe('Architecture Converter - Basic Structure', () => {
  it('should convert minimal architecture with single CGRA', () => {
    const input = {
      version: 1,
      architecture: {
        id: 'test-device',
        name: 'Test Device',
        totalSramKb: 512,
        interTopology: 'Mesh',
        multiCgraRows: 1,
        multiCgraColumns: 1,
        vectorLanes: 1,
        dataBitwidth: 32,
        CGRAs: [
          {
            id: 'cgra-0-0',
            label: 'CGRA (0, 0)',
            x: 0,
            y: 0,
            intraTopology: 'Mesh',
            sramBanks: 4,
            perCgraRows: 2,
            perCgraColumns: 2,
            configMemoryEntries: 10,
            PEs: [
              {
                id: 'pe-0-0-0-0',
                label: 'PE (0, 0)',
                x: 0,
                y: 0,
                disabled: false,
                tileFunctionalUnits: {
                  phi: true,
                  alu: true,  // maps to: add, sub
                  mul: true,  // maps to: mul
                  mem: true   // maps to: load, store
                }
              },
              {
                id: 'pe-0-0-0-1',
                // Label format is (x, y) = (column, row)
                label: 'PE (1, 0)',
                x: 1,
                y: 0,
                disabled: false,
                tileFunctionalUnits: {
                  phi: true,
                  alu: true,
                  mul: true,
                  mem: true
                }
              },
              {
                id: 'pe-0-0-1-0',
                // Label format is (x, y) = (column, row)
                label: 'PE (0, 1)',
                x: 0,
                y: 1,
                disabled: false,
                tileFunctionalUnits: {
                  phi: true,
                  alu: true,
                  mul: true,
                  mem: true
                }
              },
              {
                id: 'pe-0-0-1-1',
                label: 'PE (1, 1)',
                x: 1,
                y: 1,
                disabled: false,
                tileFunctionalUnits: {
                  phi: true,
                  alu: true,
                  mul: true,
                  mem: true
                }
              }
            ]
          }
        ]
      }
    };

    const result = convertJsonToYaml(input);

    // Check basic structure
    assert.ok(result.architecture, 'Should have architecture key');
    assert.equal(result.architecture.name, 'Test Device');
    assert.equal(result.architecture.version, '1.0');

    // Check multi-CGRA defaults
    assert.ok(result.multi_cgra_defaults, 'Should have multi_cgra_defaults');
    assert.equal(result.multi_cgra_defaults.rows, 1);
    assert.equal(result.multi_cgra_defaults.columns, 1);
    assert.equal(result.multi_cgra_defaults.base_topology, 'mesh');
    assert.equal(result.multi_cgra_defaults.memory.capacity, 512);

    // Check per-CGRA defaults (user values passed through)
    assert.ok(result.per_cgra_defaults, 'Should have per_cgra_defaults');
    assert.equal(result.per_cgra_defaults.rows, 2);
    assert.equal(result.per_cgra_defaults.columns, 2);
    assert.equal(result.per_cgra_defaults.ctrl_mem_items, 10);
    assert.equal(result.per_cgra_defaults.base_topology, 'mesh');
    assert.equal(result.per_cgra_defaults.memory.banks, 4);

    // Check tile defaults - canonical dataflow fu_types
    assert.ok(result.tile_defaults, 'Should have tile_defaults');
    assert.ok(Array.isArray(result.tile_defaults.fu_types));
    assert.ok(result.tile_defaults.fu_types.includes('add'), 'Should map alu -> add');
    assert.ok(result.tile_defaults.fu_types.includes('mul'), 'Should include mul');
    assert.ok(result.tile_defaults.fu_types.includes('phi'), 'Should include phi');
    assert.ok(result.tile_defaults.fu_types.includes('mem'), 'Should include mem');

    // Check link defaults
    assert.ok(result.link_defaults, 'Should have link_defaults');
    assert.equal(result.link_defaults.latency, 1);
    assert.equal(result.link_defaults.bandwidth, 32);
  });
});

describe('Architecture Converter - Functional Units', () => {
  it('should convert frontend function units to dataflow fu_types correctly', () => {
    const input = {
      version: 1,
      architecture: {
        multiCgraRows: 1,
        multiCgraColumns: 1,
        dataBitwidth: 32,
        CGRAs: [
          {
            x: 0,
            y: 0,
            perCgraRows: 1,
            perCgraColumns: 1,
            configMemoryEntries: 10,
            PEs: [
              {
                x: 0,
                y: 0,
                disabled: false,
                tileFunctionalUnits: {
                  phi: true,
                  alu: true,
                  mul: true
                }
              }
            ]
          }
        ]
      }
    };

    const result = convertJsonToYaml(input);

    assert.ok(result.tile_defaults.fu_types.includes('phi'), 'Should include phi');
    assert.ok(result.tile_defaults.fu_types.includes('add'), 'Should map alu -> add');
    assert.ok(result.tile_defaults.fu_types.includes('mul'), 'Should include mul');
    assert.ok(!result.tile_defaults.fu_types.includes('mem'), 'Should not include mem (disabled)');
  });

  it('should use default dataflow fu_types as fallback when none are specified', () => {
    const input = {
      version: 1,
      architecture: {
        multiCgraRows: 1,
        multiCgraColumns: 1,
        dataBitwidth: 32,
        CGRAs: [
          {
            x: 0,
            y: 0,
            perCgraRows: 1,
            perCgraColumns: 1,
            configMemoryEntries: 10,
            PEs: [
              {
                x: 0,
                y: 0,
                disabled: false,
                tileFunctionalUnits: {}
              }
            ]
          }
        ]
      }
    };

    const result = convertJsonToYaml(input);

    assert.ok(Array.isArray(result.tile_defaults.fu_types));
    assert.ok(result.tile_defaults.fu_types.length > 0, 'Should have fallback fu_types');
    assert.ok(result.tile_defaults.fu_types.includes('add'));
    assert.ok(result.tile_defaults.fu_types.includes('mul'));
    assert.ok(result.tile_defaults.fu_types.includes('mem'));
  });

  it('should map cmp and sel function units correctly', () => {
    const input = {
      version: 1,
      architecture: {
        multiCgraRows: 1,
        multiCgraColumns: 1,
        dataBitwidth: 32,
        CGRAs: [
          {
            x: 0,
            y: 0,
            perCgraRows: 1,
            perCgraColumns: 1,
            configMemoryEntries: 10,
            PEs: [
              {
                x: 0,
                y: 0,
                disabled: false,
                tileFunctionalUnits: {
                  cmp: true,
                  sel: true
                }
              }
            ]
          }
        ]
      }
    };

    const result = convertJsonToYaml(input);
    assert.ok(result.tile_defaults.fu_types.includes('cmp'), 'Should include cmp');
    assert.ok(result.tile_defaults.fu_types.includes('sel'), 'Should include sel');
  });
});

describe('Architecture Converter - Tile and Link Overrides', () => {
  it('should emit existence: false tile_overrides for disabled tiles', () => {
    const input = {
      version: 1,
      architecture: {
        multiCgraRows: 1,
        multiCgraColumns: 1,
        dataBitwidth: 32,
        CGRAs: [
          {
            x: 0,
            y: 0,
            perCgraRows: 2,
            perCgraColumns: 2,
            configMemoryEntries: 10,
            PEs: [
              {
                x: 0,
                y: 0,
                disabled: false,
                tileFunctionalUnits: { alu: true, mul: true }
              },
              {
                x: 1,
                y: 0,
                disabled: true,
                tileFunctionalUnits: { alu: true, mul: true }
              },
              {
                x: 0,
                y: 1,
                disabled: false,
                tileFunctionalUnits: { alu: true, mul: true }
              },
              {
                x: 1,
                y: 1,
                disabled: false,
                tileFunctionalUnits: { alu: true, mul: true }
              }
            ]
          }
        ]
      }
    };

    const result = convertJsonToYaml(input);

    assert.ok(Array.isArray(result.tile_overrides));
    assert.equal(result.tile_overrides.length, 1);
    assert.deepEqual(result.tile_overrides[0], {
      cgra_x: 0,
      cgra_y: 0,
      tile_x: 1,
      tile_y: 0,
      existence: false
    });
  });

  it('should emit per-tile fu_types overrides when tiles differ', () => {
    const input = {
      version: 1,
      architecture: {
        multiCgraRows: 1,
        multiCgraColumns: 1,
        dataBitwidth: 32,
        CGRAs: [
          {
            x: 0,
            y: 0,
            perCgraRows: 2,
            perCgraColumns: 2,
            configMemoryEntries: 10,
            PEs: [
              { x: 0, y: 0, disabled: false, tileFunctionalUnits: { alu: true, mul: true, mem: false } },
              { x: 1, y: 0, disabled: false, tileFunctionalUnits: { alu: true, mul: true, mem: false } },
              { x: 0, y: 1, disabled: false, tileFunctionalUnits: { alu: true, mul: true, mem: false } },
              { x: 1, y: 1, disabled: false, tileFunctionalUnits: { alu: false, mul: false, mem: true } }
            ]
          }
        ]
      }
    };

    const result = convertJsonToYaml(input);

    assert.deepEqual(result.tile_defaults.fu_types, ['add', 'mul']);
    assert.equal(result.tile_overrides.length, 1);
    assert.deepEqual(result.tile_overrides[0], {
      cgra_x: 0,
      cgra_y: 0,
      tile_x: 1,
      tile_y: 1,
      fu_types: ['mem'],
      existence: true
    });
  });

  it('should emit existence: false link_overrides for disabled PEConnections', () => {
    const input = {
      version: 1,
      architecture: {
        multiCgraRows: 1,
        multiCgraColumns: 1,
        dataBitwidth: 32,
        CGRAs: [
          {
            x: 0,
            y: 0,
            perCgraRows: 1,
            perCgraColumns: 2,
            configMemoryEntries: 10,
            PEs: [
              { id: 'pe-0-0-0-0', x: 0, y: 0, disabled: false, tileFunctionalUnits: { alu: true } },
              { id: 'pe-0-0-0-1', x: 1, y: 0, disabled: false, tileFunctionalUnits: { alu: true } }
            ]
          }
        ],
        PEConnections: [
          {
            from: { peId: 'pe-0-0-0-0', direction: 'E' },
            to: { peId: 'pe-0-0-0-1', direction: 'W' },
            disabled: true
          }
        ]
      }
    };

    const result = convertJsonToYaml(input);
    assert.equal(result.link_overrides.length, 1);
    assert.deepEqual(result.link_overrides[0], {
      src_cgra_x: 0,
      src_cgra_y: 0,
      dst_cgra_x: 0,
      dst_cgra_y: 0,
      src_tile_x: 0,
      src_tile_y: 0,
      dst_tile_x: 1,
      dst_tile_y: 0,
      existence: false
    });
  });
});

describe('Architecture Converter - Topology Conversion', () => {
  it('should normalize topology names for dataflow ArchParser', () => {
    const input = {
      version: 1,
      architecture: {
        interTopology: 'KingMesh',
        multiCgraRows: 1,
        multiCgraColumns: 1,
        dataBitwidth: 32,
        CGRAs: [
          {
            x: 0,
            y: 0,
            intraTopology: 'Ring',
            perCgraRows: 1,
            perCgraColumns: 1,
            configMemoryEntries: 10,
            PEs: [
              {
                x: 0,
                y: 0,
                disabled: false,
                tileFunctionalUnits: { alu: true }
              }
            ]
          }
        ]
      }
    };

    const result = convertJsonToYaml(input);

    assert.equal(result.multi_cgra_defaults.base_topology, 'king_mesh');
    assert.equal(result.per_cgra_defaults.base_topology, 'ring');
  });
});

describe('Architecture Converter - Multi-CGRA', () => {
  it('should handle 2x2 multi-CGRA grid', () => {
    const input = {
      version: 1,
      architecture: {
        multiCgraRows: 2,
        multiCgraColumns: 2,
        dataBitwidth: 32,
        CGRAs: [
          { x: 0, y: 0, perCgraRows: 4, perCgraColumns: 4, configMemoryEntries: 10, PEs: [] },
          { x: 1, y: 0, perCgraRows: 4, perCgraColumns: 4, configMemoryEntries: 10, PEs: [] },
          { x: 0, y: 1, perCgraRows: 4, perCgraColumns: 4, configMemoryEntries: 10, PEs: [] },
          { x: 1, y: 1, perCgraRows: 4, perCgraColumns: 4, configMemoryEntries: 10, PEs: [] }
        ]
      }
    };

    const result = convertJsonToYaml(input);

    assert.equal(result.multi_cgra_defaults.rows, 2);
    assert.equal(result.multi_cgra_defaults.columns, 2);
  });
});

describe('Architecture Converter - Links between non-adjacent PEs', () => {
  const grid = (rows, columns, connections, intraTopology = 'Mesh') => ({
    architecture: {
      CGRAs: [{
        id: 'cgra-0', x: 0, y: 0, perCgraRows: rows, perCgraColumns: columns, intraTopology,
        PEs: Array.from({ length: rows * columns }, (_, i) => ({
          id: `pe-${i % columns}-${Math.floor(i / columns)}`, x: i % columns, y: Math.floor(i / columns)
        }))
      }],
      PEConnections: connections
    }
  });
  const link = ([sx, sy], [dx, dy], bidirectional = true) => ({
    source: { peId: `pe-${sx}-${sy}`, direction: 'link' },
    destination: { peId: `pe-${dx}-${dy}`, direction: 'link' },
    bidirectional
  });

  it('exports skip links in both directions', () => {
    const result = convertJsonToYaml(grid(3, 3, [link([0, 0], [2, 0])]));
    const pairs = result.link_overrides.map(
      (ov) => `${ov.src_tile_x},${ov.src_tile_y}->${ov.dst_tile_x},${ov.dst_tile_y}:${ov.existence}`
    );
    assert.deepEqual(pairs.sort(), ['0,0->2,0:true', '2,0->0,0:true']);
  });

  it('rejects a tile that needs more than 8 ports', () => {
    // The 4x4 mesh corner (0,0) uses E and N and W/S are reserved: four skip
    // links fit, a fifth one does not.
    const four = [link([0, 0], [2, 0]), link([0, 0], [0, 2]), link([0, 0], [2, 2]), link([0, 0], [3, 3])];
    convertJsonToYaml(grid(4, 4, four));
    assert.throws(
      () => convertJsonToYaml(grid(4, 4, [...four, link([0, 0], [2, 1])])),
      /Tile \(0, 0\) needs 9 ports.*WEST SOUTH NORTH X0Y2 EAST X2Y0 X2Y1 X2Y2 X3Y3/
    );
  });
});

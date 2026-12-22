import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { convertJsonToYaml } from './converter.js';
import {
  convertArchitectureToVectorCGRAYaml,
  convertArchitectureToVectorCGRAYamlObject
} from './vectorCgraConverter.js';
import { computeTilePortUsage } from '../../src/shared/tilePortUsage.js';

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

  it('takes the port limit from the architecture', () => {
    const two = [link([0, 0], [2, 0]), link([0, 0], [0, 2])];
    // Both yamls carry the limit, 8 by default.
    assert.equal(convertJsonToYaml(grid(4, 4, two)).per_cgra_defaults.max_ports_per_tile, 8);
    assert.equal(convertArchitectureToVectorCGRAYamlObject(grid(4, 4, two)).cgra_defaults.max_ports_per_tile, 8);

    // maxPortsPerTile: 6 lets the mesh corner take two skip links, not three.
    const limited = (links) => {
      const arch = grid(4, 4, links);
      arch.architecture.maxPortsPerTile = 6;
      return arch;
    };
    assert.equal(convertJsonToYaml(limited(two)).per_cgra_defaults.max_ports_per_tile, 6);
    assert.equal(convertArchitectureToVectorCGRAYamlObject(limited(two)).cgra_defaults.max_ports_per_tile, 6);
    const three = [...two, link([0, 0], [2, 2])];
    assert.throws(() => convertJsonToYaml(limited(three)), /Tile \(0, 0\) needs 7 ports, but a tile has 6/);
    assert.throws(() => convertArchitectureToVectorCGRAYaml(limited(three)), /Tile \(0, 0\) needs 7 ports, but a tile has 6/);
    const usage = computeTilePortUsage(limited(three).architecture).get('pe-0-0');
    assert.equal(usage.limit, 6);
    assert.equal(usage.overLimit, true);

    // VectorCGRA tiles have at most 8 ports.
    for (const bad of [0, 9, '8', 2.5]) {
      const arch = grid(3, 3, []);
      arch.architecture.maxPortsPerTile = bad;
      assert.throws(() => convertJsonToYaml(arch), /maxPortsPerTile is .* 1 to 8 ports/);
    }
  });

  it('counts a ring as a mesh, the hardware VectorCGRA builds for it', () => {
    // Interior tile (1,1) of a 4x4 has four mesh ports; five skip links make 9.
    const five = [[3, 3], [3, 1], [1, 3], [3, 2], [2, 3]].map((d) => link([1, 1], d, false));
    for (const topology of ['Ring', 'Mesh']) {
      assert.throws(() => convertJsonToYaml(grid(4, 4, five, topology)), /Tile \(1, 1\) needs 9 ports/);
      assert.throws(() => convertArchitectureToVectorCGRAYaml(grid(4, 4, five, topology)), /Tile \(1, 1\) needs 9 ports/);
    }
    convertJsonToYaml(grid(4, 4, five.slice(0, 4), 'Ring'));
  });

  it('checks each CGRA with its own size', () => {
    const pes = (cx, n) => Array.from({ length: n * n }, (_, i) => ({
      id: `c${cx}-${i % n}-${Math.floor(i / n)}`, x: i % n, y: Math.floor(i / n)
    }));
    const conn = (a, b) => ({
      source: { peId: a, direction: 'link' }, destination: { peId: b, direction: 'link' }, bidirectional: true
    });
    // CGRA (1,0) is 4x4; its interior tile (2,2) links to five far tiles.
    const arch = {
      architecture: {
        multiCgraRows: 1, multiCgraColumns: 2,
        CGRAs: [
          { x: 0, y: 0, perCgraRows: 2, perCgraColumns: 2, PEs: pes(0, 2) },
          { x: 1, y: 0, perCgraRows: 4, perCgraColumns: 4, PEs: pes(1, 4) }
        ],
        PEConnections: ['0-0', '0-1', '0-2', '0-3', '1-0'].map((t) => conn('c1-2-2', `c1-${t}`))
      }
    };
    assert.throws(() => convertArchitectureToVectorCGRAYaml(arch), /CGRA \(1, 0\) Tile \(2, 2\) needs 9 ports/);
  });

  it('counts king mesh diagonals and leaves inter-CGRA links out in the UI', () => {
    const king = grid(3, 3, [link([0, 0], [2, 0])], 'KingMesh').architecture;
    // Corner (0,0): reserved W and S, N, E, NE, plus the skip link.
    assert.equal(computeTilePortUsage(king).get('pe-0-0').count, 6);
    const mesh = grid(3, 3, [link([0, 0], [2, 0])]).architecture;
    assert.equal(computeTilePortUsage(mesh).get('pe-0-0').count, 5);
    assert.equal(computeTilePortUsage(mesh).get('pe-1-1').count, 4);
  });

  it('checks every CGRA with the one topology the Neura yaml carries', () => {
    const cgra = (x, intraTopology) => ({
      x, y: 0, perCgraRows: 4, perCgraColumns: 4, intraTopology,
      PEs: Array.from({ length: 16 }, (_, i) => ({ id: `c${x}-${i % 4}-${Math.floor(i / 4)}`, x: i % 4, y: Math.floor(i / 4) }))
    });
    const arch = {
      architecture: {
        multiCgraRows: 1, multiCgraColumns: 2,
        CGRAs: [cgra(0, 'KingMesh'), cgra(1, 'Mesh')],
        PEConnections: [{
          source: { peId: 'c1-1-1', direction: 'link' }, destination: { peId: 'c1-3-3', direction: 'link' }, bidirectional: false
        }]
      }
    };
    // Exported as king_mesh, interior (1,1) has 8 base ports plus the skip link.
    assert.throws(() => convertJsonToYaml(arch), /CGRA \(1, 0\) Tile \(1, 1\) needs 9 ports/);
    assert.equal(computeTilePortUsage(arch.architecture).get('c1-1-1').count, 9);
  });

  it('checks every CGRA with the one size the Neura yaml carries', () => {
    const cgra = (x, n) => ({
      x, y: 0, perCgraRows: n, perCgraColumns: n, intraTopology: 'KingMesh',
      PEs: Array.from({ length: n * n }, (_, i) => ({ id: `c${x}-${i % n}-${Math.floor(i / n)}`, x: i % n, y: Math.floor(i / n) }))
    });
    const conn = (b) => ({
      source: { peId: 'c1-2-2', direction: 'link' }, destination: { peId: `c1-${b}`, direction: 'link' }, bidirectional: false
    });
    // Neura builds CGRA (1,0) as 4x4 too (the first CGRA's size), where (2,2)
    // is interior: eight king mesh ports plus three skip links.
    const arch = {
      architecture: {
        multiCgraRows: 1, multiCgraColumns: 2,
        CGRAs: [cgra(0, 4), cgra(1, 3)],
        PEConnections: ['0-0', '0-1', '1-0'].map(conn)
      }
    };
    assert.throws(() => convertJsonToYaml(arch), /CGRA \(1, 0\) Tile \(2, 2\) needs 11 ports/);
    assert.equal(computeTilePortUsage(arch.architecture).get('c1-2-2').count, 11);
    // VectorCGRA builds each CGRA with its own size: (2,2) is a 3x3 corner there.
    convertArchitectureToVectorCGRAYaml(arch);
  });

  it('skips the own port check of tiles disabled through raw tile_overrides', () => {
    const arch = grid(4, 4, []).architecture;
    arch.tile_overrides = [{ cgra_x: 0, cgra_y: 0, tile_x: 1, tile_y: 1, existence: false }];
    arch.link_overrides = [[3, 3], [3, 1], [1, 3], [3, 2], [2, 3]].map(([x, y]) => ({
      src_cgra_x: 0, src_cgra_y: 0, dst_cgra_x: 0, dst_cgra_y: 0,
      src_tile_x: 1, src_tile_y: 1, dst_tile_x: x, dst_tile_y: y, existence: true
    }));
    convertArchitectureToVectorCGRAYaml({ architecture: arch });
    delete arch.tile_overrides;
    assert.throws(() => convertArchitectureToVectorCGRAYaml({ architecture: arch }), /Tile \(1, 1\) needs 9 ports/);
  });

  it('does not enumerate links for a non-finite CGRA size', () => {
    const arch = grid(2, 2, []).architecture;
    arch.CGRAs[0].perCgraRows = 'Infinity';
    convertArchitectureToVectorCGRAYaml({ architecture: arch });
    convertJsonToYaml({ architecture: { ...arch, CGRAs: [{ ...arch.CGRAs[0], perCgraRows: Infinity }] } });
  });

  it('passes the UI data bitwidth to VectorCGRA', async () => {
    const { default: yaml } = await import('js-yaml');
    const bits = (arch) => yaml.load(convertArchitectureToVectorCGRAYaml(arch))
      .multi_cgra_defaults.memory['data bitwidth'];
    const base = grid(2, 2, []).architecture;
    assert.equal(bits({ architecture: { ...base, dataBitwidth: 32 } }), 32);
    assert.equal(bits({ architecture: base }), 16);
  });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import {
  SCHEMATIC_PRESETS,
  SCHEMATIC_THEMES,
  applySchematicTheme,
  compileSchematic,
  extractSchematicModNamespaces,
  validateSchematicBlueprint,
  type SchematicBlueprint
} from '../src/schematic-compiler.js';
import {
  encodeLitematic,
  encodeSpongeSchem,
  encodeStructureNbt,
  encodeTiledStructureNbt
} from '../src/schematic-nbt.js';

// Minimal big-endian NBT parser used only to prove our binary encoders emit spec-valid Minecraft files.
function parseNbt(buffer: Buffer): { name: string; value: Record<string, unknown> } {
  let offset = 0;
  const readU8 = () => buffer.readUInt8(offset++);
  const readI8 = () => buffer.readInt8(offset++);
  const readI16 = () => { const v = buffer.readInt16BE(offset); offset += 2; return v; };
  const readI32 = () => { const v = buffer.readInt32BE(offset); offset += 4; return v; };
  const readI64 = () => { const v = buffer.readBigInt64BE(offset); offset += 8; return v; };
  const readStr = () => {
    const len = buffer.readUInt16BE(offset); offset += 2;
    const str = buffer.subarray(offset, offset + len).toString('utf8');
    offset += len;
    return str;
  };
  const readPayload = (tagType: number): unknown => {
    switch (tagType) {
      case 1: return readI8();
      case 2: return readI16();
      case 3: return readI32();
      case 4: return readI64();
      case 5: { const v = buffer.readFloatBE(offset); offset += 4; return v; }
      case 6: { const v = buffer.readDoubleBE(offset); offset += 8; return v; }
      case 7: { const len = readI32(); const out = Buffer.from(buffer.subarray(offset, offset + len)); offset += len; return out; }
      case 8: return readStr();
      case 9: {
        const elemType = readU8();
        const len = readI32();
        const list: unknown[] = [];
        for (let i = 0; i < len; i++) list.push(readPayload(elemType));
        return list;
      }
      case 10: {
        const obj: Record<string, unknown> = {};
        while (true) {
          const t = readU8();
          if (t === 0) break;
          const k = readStr();
          obj[k] = readPayload(t);
        }
        return obj;
      }
      case 11: {
        const len = readI32();
        const arr: number[] = [];
        for (let i = 0; i < len; i++) arr.push(readI32());
        return arr;
      }
      case 12: {
        const len = readI32();
        const arr: bigint[] = [];
        for (let i = 0; i < len; i++) arr.push(readI64());
        return arr;
      }
      default: throw new Error(`Unsupported NBT tag ${tagType} at ${offset}`);
    }
  };
  const rootType = readU8();
  assert.equal(rootType, 10, 'NBT root tag must be TAG_Compound');
  const name = readStr();
  const value = readPayload(10) as Record<string, unknown>;
  assert.equal(offset, buffer.length, 'NBT parser must consume exact byte length');
  return { name, value };
}

function decodeVarints(buf: Buffer, expectedCount: number): number[] {
  const out: number[] = [];
  let i = 0;
  while (i < buf.length && out.length < expectedCount) {
    let val = 0, shift = 0;
    while (true) {
      const b = buf[i++]!;
      val |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) break;
      shift += 7;
    }
    out.push(val);
  }
  return out;
}

function unpackLitematicStates(longs: bigint[], paletteSize: number, volume: number): number[] {
  const bits = Math.max(2, Math.ceil(Math.log2(Math.max(2, paletteSize))));
  const mask = (1n << BigInt(bits)) - 1n;
  const out: number[] = [];
  for (let idx = 0; idx < volume; idx++) {
    const bitIndex = idx * bits;
    const startLong = Math.floor(bitIndex / 64);
    const startOffset = bitIndex % 64;
    const low = BigInt.asUintN(64, longs[startLong]!);
    let value = (low >> BigInt(startOffset)) & mask;
    if (startOffset + bits > 64) {
      const high = BigInt.asUintN(64, longs[startLong + 1]!);
      value |= (high << BigInt(64 - startOffset)) & mask;
    }
    out.push(Number(value));
  }
  return out;
}

test('validateSchematicBlueprint enforces dimensions, volume, slug, block IDs and extracts mod namespaces', () => {
  const valid = validateSchematicBlueprint(SCHEMATIC_PRESETS.sakura_cottage);
  assert.equal(valid.slug, 'sakura_cottage');
  assert.deepEqual(extractSchematicModNamespaces(valid), []);

  const modded = validateSchematicBlueprint({
    ...SCHEMATIC_PRESETS.sakura_cottage,
    slug: 'create_windmill',
    palette: {
      ...SCHEMATIC_PRESETS.sakura_cottage.palette,
      accent: 'create:andesite_casing',
      trim: 'cataclysm:obsidian_bricks'
    }
  });
  assert.deepEqual(extractSchematicModNamespaces(modded).sort(), ['cataclysm', 'create']);

  assert.throws(() => validateSchematicBlueprint({ ...valid, slug: '../evil' }), /OPERATION_ARGUMENTS_INVALID/);
  assert.throws(() => validateSchematicBlueprint({ ...valid, size: [97, 10, 10] }), /OPERATION_ARGUMENTS_INVALID/);
  assert.throws(() => validateSchematicBlueprint({ ...valid, size: [90, 60, 90] }), /OPERATION_ARGUMENTS_INVALID/);
  assert.throws(() => validateSchematicBlueprint({
    ...valid,
    palette: { wall: 'minecraft:stone; stop' }
  }), /OPERATION_ARGUMENTS_INVALID/);
});

test('all four curated presets compile cleanly with realistic block counts, BOM stacks and theme swapping', () => {
  const sakura = compileSchematic(SCHEMATIC_PRESETS.sakura_cottage);
  assert.ok(sakura.totalBlocks >= 400 && sakura.totalBlocks <= 4000, `sakura blocks=${sakura.totalBlocks}`);
  assert.equal(sakura.layers.length, sakura.height);
  assert.ok(sakura.materials.length >= 4);
  const sumMaterials = sakura.materials.reduce((acc, m) => acc + m.count, 0);
  assert.equal(sumMaterials, sakura.totalBlocks);

  const shrine = compileSchematic(SCHEMATIC_PRESETS.moonshadow_shrine);
  assert.ok(shrine.totalBlocks >= 4000, `shrine blocks=${shrine.totalBlocks}`);

  const tower = compileSchematic(SCHEMATIC_PRESETS.nordic_watchtower);
  assert.ok(tower.totalBlocks >= 1500, `tower blocks=${tower.totalBlocks}`);

  const arena = compileSchematic(SCHEMATIC_PRESETS.blood_moon_arena);
  assert.ok(arena.totalBlocks >= 6000, `arena blocks=${arena.totalBlocks}`);

  const swapped = applySchematicTheme(SCHEMATIC_PRESETS.sakura_cottage, SCHEMATIC_THEMES.blood_moon!);
  assert.equal(swapped.palette.wall, SCHEMATIC_THEMES.blood_moon!.wall);
  const swappedCompiled = compileSchematic(swapped);
  assert.equal(swappedCompiled.totalBlocks, sakura.totalBlocks);
});

test('NBT encoders produce spec-valid gzipped .schem, .litematic (across 64-bit word boundaries) and .nbt files', () => {
  const richPalette: Record<string, string> = {};
  const ops: SchematicBlueprint['ops'] = [];
  // 18 distinct block states force 5-bit packing in Litematica, guaranteeing 64-bit word crossings.
  const blockList = [
    'minecraft:stone', 'minecraft:cobblestone', 'minecraft:oak_planks', 'minecraft:spruce_planks',
    'minecraft:cherry_planks', 'minecraft:deepslate_bricks', 'minecraft:polished_blackstone',
    'minecraft:stripped_oak_log[axis=y]', 'minecraft:glass', 'minecraft:lantern[hanging=false]',
    'minecraft:oak_stairs[facing=north,half=bottom]', 'minecraft:oak_stairs[facing=south,half=bottom]',
    'minecraft:oak_stairs[facing=east,half=bottom]', 'minecraft:oak_stairs[facing=west,half=bottom]',
    'minecraft:spruce_slab[type=bottom]', 'minecraft:stone_brick_wall', 'minecraft:red_wool', 'minecraft:gold_block'
  ];
  blockList.forEach((b, i) => {
    const role = `r${i}`;
    richPalette[role] = b;
    ops.push({ type: 'box', from: [i % 6, Math.floor(i / 6), 0], to: [i % 6, Math.floor(i / 6), 4], role });
  });
  const compiled = compileSchematic({
    slug: 'bitpack_check',
    title: 'Bitpack Verification',
    theme: 'custom',
    size: [6, 4, 5],
    palette: richPalette,
    ops
  });

  // 1. Sponge Schematic v2 (.schem)
  const schemNbt = parseNbt(gunzipSync(encodeSpongeSchem(compiled)));
  assert.equal(schemNbt.name, 'Schematic');
  assert.equal(schemNbt.value.Version, 2);
  assert.equal(schemNbt.value.Width, 6);
  assert.equal(schemNbt.value.Height, 4);
  assert.equal(schemNbt.value.Length, 5);
  const schemPalette = schemNbt.value.Palette as Record<string, number>;
  const schemIndices = decodeVarints(schemNbt.value.BlockData as Buffer, compiled.width * compiled.height * compiled.length);
  assert.equal(schemIndices.length, compiled.blocks.length);
  for (let i = 0; i < compiled.blocks.length; i++) {
    const expectedBlock = compiled.palette[compiled.blocks[i]!]!;
    assert.equal(schemIndices[i], schemPalette[expectedBlock]);
  }

  // 2. Litematica v6 (.litematic)
  const litematicNbt = parseNbt(gunzipSync(encodeLitematic(compiled)));
  assert.equal(litematicNbt.value.Version, 6);
  const regions = litematicNbt.value.Regions as Record<string, Record<string, unknown>>;
  const main = regions.Main!;
  const lPalette = main.BlockStatePalette as Array<{ Name: string; Properties?: Record<string, string> }>;
  assert.equal(lPalette.length, compiled.palette.length);
  const stairsEntry = lPalette.find(p => p.Name === 'minecraft:oak_stairs' && p.Properties?.facing === 'north');
  assert.ok(stairsEntry, 'Blockstate properties must be serialized into Litematica palette');
  const unpacked = unpackLitematicStates(main.BlockStates as bigint[], lPalette.length, compiled.blocks.length);
  assert.deepEqual(unpacked, Array.from(compiled.blocks));

  // 3. Structure NBT (.nbt)
  const structNbt = parseNbt(gunzipSync(encodeStructureNbt(compiled)));
  assert.deepEqual(structNbt.value.size, [6, 4, 5]);
  const structBlocks = structNbt.value.blocks as Array<{ pos: number[]; state: number }>;
  assert.equal(structBlocks.length, compiled.totalBlocks);
});

test('encodeTiledStructureNbt splits structures larger than 48x48x48 without dropping any block', () => {
  const arena = compileSchematic(SCHEMATIC_PRESETS.blood_moon_arena);
  assert.ok(arena.width > 48 && arena.length > 48);
  const tiles = encodeTiledStructureNbt(arena);
  assert.equal(tiles.length, 4);
  let totalTileBlocks = 0;
  for (const tile of tiles) {
    const parsed = parseNbt(gunzipSync(tile.buffer));
    const size = parsed.value.size as number[];
    assert.ok(size[0]! <= 48 && size[1]! <= 48 && size[2]! <= 48);
    totalTileBlocks += (parsed.value.blocks as unknown[]).length;
  }
  assert.equal(totalTileBlocks, arena.totalBlocks);
});

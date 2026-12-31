import { gzipSync } from 'node:zlib';
import type { CompiledSchematic } from './schematic-compiler.js';

const MINECRAFT_DATA_VERSION = 3955; // Minecraft Java 1.21.4

const TAG_END = 0;
const TAG_BYTE = 1;
const TAG_SHORT = 2;
const TAG_INT = 3;
const TAG_LONG = 4;
const TAG_BYTE_ARRAY = 7;
const TAG_STRING = 8;
const TAG_LIST = 9;
const TAG_COMPOUND = 10;
const TAG_LONG_ARRAY = 12;

class NbtWriter {
  private chunks: Buffer[] = [];

  private pushU8(v: number) {
    const b = Buffer.allocUnsafe(1);
    b.writeUInt8(v, 0);
    this.chunks.push(b);
  }
  private pushI16(v: number) {
    const b = Buffer.allocUnsafe(2);
    b.writeInt16BE(v, 0);
    this.chunks.push(b);
  }
  private pushI32(v: number) {
    const b = Buffer.allocUnsafe(4);
    b.writeInt32BE(v, 0);
    this.chunks.push(b);
  }
  private pushI64(v: bigint) {
    const b = Buffer.allocUnsafe(8);
    b.writeBigInt64BE(v, 0);
    this.chunks.push(b);
  }
  private pushStrPayload(str: string) {
    const bytes = Buffer.from(str, 'utf8');
    const len = Buffer.allocUnsafe(2);
    len.writeUInt16BE(bytes.length, 0);
    this.chunks.push(len, bytes);
  }
  private pushHeader(tag: number, name: string) {
    this.pushU8(tag);
    this.pushStrPayload(name);
  }

  startCompound(name: string) { this.pushHeader(TAG_COMPOUND, name); }
  endCompound() { this.pushU8(TAG_END); }

  byte(name: string, value: number) { this.pushHeader(TAG_BYTE, name); this.pushU8(value & 0xff); }
  short(name: string, value: number) { this.pushHeader(TAG_SHORT, name); this.pushI16(value); }
  int(name: string, value: number) { this.pushHeader(TAG_INT, name); this.pushI32(value); }
  long(name: string, value: bigint) { this.pushHeader(TAG_LONG, name); this.pushI64(value); }
  string(name: string, value: string) { this.pushHeader(TAG_STRING, name); this.pushStrPayload(value); }

  byteArray(name: string, data: Uint8Array) {
    this.pushHeader(TAG_BYTE_ARRAY, name);
    this.pushI32(data.length);
    this.chunks.push(Buffer.from(data));
  }

  longArray(name: string, data: bigint[]) {
    this.pushHeader(TAG_LONG_ARRAY, name);
    this.pushI32(data.length);
    const buf = Buffer.allocUnsafe(data.length * 8);
    for (let i = 0; i < data.length; i++) buf.writeBigInt64BE(data[i]!, i * 8);
    this.chunks.push(buf);
  }

  intList(name: string, values: number[]) {
    this.pushHeader(TAG_LIST, name);
    this.pushU8(TAG_INT);
    this.pushI32(values.length);
    for (const v of values) this.pushI32(v);
  }

  emptyCompoundList(name: string) {
    this.pushHeader(TAG_LIST, name);
    this.pushU8(TAG_COMPOUND);
    this.pushI32(0);
  }

  compoundList(name: string, count: number, writeItem: (w: NbtWriter, index: number) => void) {
    this.pushHeader(TAG_LIST, name);
    this.pushU8(TAG_COMPOUND);
    this.pushI32(count);
    for (let i = 0; i < count; i++) {
      writeItem(this, i);
      this.endCompound();
    }
  }

  toGzipBuffer(): Buffer {
    return gzipSync(Buffer.concat(this.chunks));
  }
}

function parseBlockState(raw: string): { name: string; properties: Record<string, string> | null } {
  const bracket = raw.indexOf('[');
  if (bracket < 0) return { name: raw, properties: null };
  const name = raw.slice(0, bracket);
  const inner = raw.slice(bracket + 1, raw.endsWith(']') ? -1 : undefined);
  const props: Record<string, string> = {};
  for (const part of inner.split(',')) {
    const eq = part.indexOf('=');
    if (eq > 0) props[part.slice(0, eq)] = part.slice(eq + 1);
  }
  return { name, properties: Object.keys(props).length ? props : null };
}

function writePaletteEntry(w: NbtWriter, blockState: string) {
  const parsed = parseBlockState(blockState);
  w.string('Name', parsed.name);
  if (parsed.properties) {
    w.startCompound('Properties');
    for (const [k, v] of Object.entries(parsed.properties)) w.string(k, v);
    w.endCompound();
  }
}

export function encodeSpongeSchem(compiled: CompiledSchematic): Buffer {
  const w = new NbtWriter();
  w.startCompound('Schematic');
  w.int('Version', 2);
  w.int('DataVersion', MINECRAFT_DATA_VERSION);
  w.short('Width', compiled.width);
  w.short('Height', compiled.height);
  w.short('Length', compiled.length);
  w.int('PaletteMax', compiled.palette.length);

  w.startCompound('Palette');
  for (let i = 0; i < compiled.palette.length; i++) {
    w.int(compiled.palette[i]!, i);
  }
  w.endCompound();

  // Sponge v2 encodes BlockData as unsigned LEB128 varints in (y * length + z) * width + x order.
  const varintBytes: number[] = [];
  for (let i = 0; i < compiled.blocks.length; i++) {
    let val = compiled.blocks[i]!;
    while (val >= 0x80) {
      varintBytes.push((val & 0x7f) | 0x80);
      val >>>= 7;
    }
    varintBytes.push(val);
  }
  w.byteArray('BlockData', Uint8Array.from(varintBytes));

  w.startCompound('Metadata');
  w.string('Name', compiled.title);
  w.string('Author', 'Sune Schematic Architect');
  w.long('Date', BigInt(Date.now()));
  w.endCompound();

  w.endCompound();
  return w.toGzipBuffer();
}

export function encodeLitematic(compiled: CompiledSchematic): Buffer {
  const volume = compiled.width * compiled.height * compiled.length;
  const bits = Math.max(2, Math.ceil(Math.log2(Math.max(2, compiled.palette.length))));
  const totalLongs = Math.ceil((volume * bits) / 64);
  const packed = new Array<bigint>(totalLongs).fill(0n);

  // Litematica packs indices tightly LSB-first across 64-bit signed longs (spanning word boundaries).
  for (let idx = 0; idx < volume; idx++) {
    const val = BigInt(compiled.blocks[idx]!);
    if (val === 0n) continue;
    const bitIndex = idx * bits;
    const startLong = Math.floor(bitIndex / 64);
    const startOffset = bitIndex % 64;
    packed[startLong] = BigInt.asIntN(64, BigInt.asUintN(64, packed[startLong]!) | (val << BigInt(startOffset)));
    if (startOffset + bits > 64) {
      const spill = val >> BigInt(64 - startOffset);
      packed[startLong + 1] = BigInt.asIntN(64, BigInt.asUintN(64, packed[startLong + 1]!) | spill);
    }
  }

  const now = BigInt(Date.now());
  const w = new NbtWriter();
  w.startCompound('');
  w.int('Version', 6);
  w.int('SubVersion', 1);
  w.int('MinecraftDataVersion', MINECRAFT_DATA_VERSION);

  w.startCompound('Metadata');
  w.string('Author', 'Sune Schematic Architect');
  w.string('Name', compiled.title);
  w.string('Description', compiled.description || 'Generated by Sune Parametric Architect');
  w.int('RegionCount', 1);
  w.int('TotalBlocks', compiled.totalBlocks);
  w.int('TotalVolume', volume);
  w.long('TimeCreated', now);
  w.long('TimeModified', now);
  w.startCompound('EnclosingSize');
  w.int('x', compiled.width);
  w.int('y', compiled.height);
  w.int('z', compiled.length);
  w.endCompound();
  w.endCompound();

  w.startCompound('Regions');
  w.startCompound('Main');
  w.startCompound('Position');
  w.int('x', 0); w.int('y', 0); w.int('z', 0);
  w.endCompound();
  w.startCompound('Size');
  w.int('x', compiled.width); w.int('y', compiled.height); w.int('z', compiled.length);
  w.endCompound();
  w.compoundList('BlockStatePalette', compiled.palette.length, (writer, i) => {
    writePaletteEntry(writer, compiled.palette[i]!);
  });
  w.longArray('BlockStates', packed);
  w.emptyCompoundList('Entities');
  w.emptyCompoundList('TileEntities');
  w.emptyCompoundList('PendingBlockTicks');
  w.emptyCompoundList('PendingFluidTicks');
  w.endCompound();
  w.endCompound();

  w.endCompound();
  return w.toGzipBuffer();
}

function encodeStructureSubVolume(
  compiled: CompiledSchematic,
  x0: number, y0: number, z0: number,
  wSize: number, hSize: number, lSize: number
): Buffer {
  const localPalette: string[] = [];
  const localIndex = new Map<number, number>();
  const entries: Array<{ x: number; y: number; z: number; state: number }> = [];

  for (let dy = 0; dy < hSize; dy++) {
    const y = y0 + dy;
    for (let dz = 0; dz < lSize; dz++) {
      const z = z0 + dz;
      for (let dx = 0; dx < wSize; dx++) {
        const x = x0 + dx;
        const pIdx = compiled.blocks[(y * compiled.length + z) * compiled.width + x]!;
        if (pIdx === 0) continue;
        let state = localIndex.get(pIdx);
        if (state === undefined) {
          state = localPalette.length;
          localPalette.push(compiled.palette[pIdx]!);
          localIndex.set(pIdx, state);
        }
        entries.push({ x: dx, y: dy, z: dz, state });
      }
    }
  }

  const w = new NbtWriter();
  w.startCompound('');
  w.int('DataVersion', MINECRAFT_DATA_VERSION);
  w.intList('size', [wSize, hSize, lSize]);
  w.compoundList('palette', localPalette.length, (writer, i) => {
    writePaletteEntry(writer, localPalette[i]!);
  });
  w.compoundList('blocks', entries.length, (writer, i) => {
    const item = entries[i]!;
    writer.intList('pos', [item.x, item.y, item.z]);
    writer.int('state', item.state);
  });
  w.emptyCompoundList('entities');
  w.endCompound();
  return w.toGzipBuffer();
}

export function encodeStructureNbt(compiled: CompiledSchematic): Buffer {
  return encodeStructureSubVolume(compiled, 0, 0, 0, compiled.width, compiled.height, compiled.length);
}

// Vanilla Structure Blocks cap each .nbt file at 48x48x48; split larger structures into tiled pieces.
export function encodeTiledStructureNbt(
  compiled: CompiledSchematic,
  maxTile = 48
): Array<{ suffix: string; offset: [number, number, number]; buffer: Buffer }> {
  if (compiled.width <= maxTile && compiled.height <= maxTile && compiled.length <= maxTile) {
    return [{ suffix: '', offset: [0, 0, 0], buffer: encodeStructureNbt(compiled) }];
  }
  const tiles: Array<{ suffix: string; offset: [number, number, number]; buffer: Buffer }> = [];
  let ty = 0;
  for (let y0 = 0; y0 < compiled.height; y0 += maxTile, ty++) {
    let tz = 0;
    for (let z0 = 0; z0 < compiled.length; z0 += maxTile, tz++) {
      let tx = 0;
      for (let x0 = 0; x0 < compiled.width; x0 += maxTile, tx++) {
        const wSize = Math.min(maxTile, compiled.width - x0);
        const hSize = Math.min(maxTile, compiled.height - y0);
        const lSize = Math.min(maxTile, compiled.length - z0);
        tiles.push({
          suffix: `_x${tx}_y${ty}_z${tz}`,
          offset: [x0, y0, z0],
          buffer: encodeStructureSubVolume(compiled, x0, y0, z0, wSize, hSize, lSize)
        });
      }
    }
  }
  return tiles;
}

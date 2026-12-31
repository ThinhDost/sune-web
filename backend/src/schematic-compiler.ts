export const MAX_SCHEMATIC_WIDTH = 96;
export const MAX_SCHEMATIC_HEIGHT = 64;
export const MAX_SCHEMATIC_LENGTH = 96;
export const MIN_SCHEMATIC_DIM = 3;
export const MAX_SCHEMATIC_VOLUME = 250000;
export const MAX_SCHEMATIC_OPS = 96;

export type Vec3 = [number, number, number];
export type SchematicThemeId = 'sakura' | 'nordic' | 'blood_moon' | 'classic' | 'custom';

export type SchematicOpType =
  | 'box'
  | 'hollow_box'
  | 'cylinder'
  | 'hollow_cylinder'
  | 'dome'
  | 'arch'
  | 'pitched_roof'
  | 'pagoda_roof'
  | 'torii_gate'
  | 'staircase'
  | 'spiral_stairs'
  | 'battlements'
  | 'pillar_ring'
  | 'lantern_line'
  | 'carve';

export type SchematicOp = {
  type: SchematicOpType;
  from: Vec3;
  to?: Vec3;
  role?: string;
  axis?: 'x' | 'z';
  radius?: number;
  height?: number;
  step?: number;
  thickness?: number;
  floor?: boolean;
  ceiling?: boolean;
  mirrorX?: boolean;
  mirrorZ?: boolean;
  repeatY?: { count: number; stepY: number };
};

export type SchematicBlueprint = {
  slug: string;
  title: string;
  description?: string;
  theme?: SchematicThemeId;
  size: Vec3;
  palette: Record<string, string>;
  ops: SchematicOp[];
};

export type MaterialEntry = {
  blockId: string;
  role: string;
  count: number;
  stacks: number;
  remainder: number;
  shulkers: number;
};

export type LayerSummary = {
  y: number;
  totalBlocks: number;
  materials: Array<{ blockId: string; role: string; count: number }>;
};

export type CompiledSchematic = {
  slug: string;
  title: string;
  description: string;
  width: number;
  height: number;
  length: number;
  // Index 0 is always minecraft:air; coordinates pack as y * length * width + z * width + x.
  palette: string[];
  roleByPaletteIndex: string[];
  blocks: Uint16Array;
  totalBlocks: number;
  materials: MaterialEntry[];
  layers: LayerSummary[];
};

const SLUG_PATTERN = /^[a-z0-9][a-z0-9_-]{1,47}$/;
const ROLE_PATTERN = /^[a-z][a-z0-9_]{0,31}$/;
const BLOCK_STATE_PATTERN = /^[a-z][a-z0-9_-]{0,31}:[a-z0-9_./-]+(?:\[[a-z0-9_]+=[a-z0-9_]+(?:,[a-z0-9_]+=[a-z0-9_]+)*\])?$/;
const VALID_OPS = new Set<SchematicOpType>([
  'box', 'hollow_box', 'cylinder', 'hollow_cylinder', 'dome', 'arch',
  'pitched_roof', 'pagoda_roof', 'torii_gate', 'staircase', 'spiral_stairs',
  'battlements', 'pillar_ring', 'lantern_line', 'carve'
]);
const VALID_THEMES = new Set<SchematicThemeId>(['sakura', 'nordic', 'blood_moon', 'classic', 'custom']);

function invalid(): never {
  throw new Error('OPERATION_ARGUMENTS_INVALID');
}

function asInt(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) invalid();
  return value;
}

function parseVec3(raw: unknown, maxX: number, maxY: number, maxZ: number, minVal = 0): Vec3 {
  if (!Array.isArray(raw) || raw.length !== 3) invalid();
  return [
    asInt(raw[0], minVal, maxX),
    asInt(raw[1], minVal, maxY),
    asInt(raw[2], minVal, maxZ)
  ];
}

export function validateSchematicBlueprint(raw: unknown): SchematicBlueprint {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) invalid();
  const obj = raw as Record<string, unknown>;
  if (typeof obj.slug !== 'string' || !SLUG_PATTERN.test(obj.slug)) invalid();
  if (typeof obj.title !== 'string') invalid();
  const title = obj.title.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim();
  if (!title || title.length > 64) invalid();

  let description: string | undefined;
  if (obj.description !== undefined) {
    if (typeof obj.description !== 'string') invalid();
    description = obj.description.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim().slice(0, 160);
  }

  let theme: SchematicThemeId = 'custom';
  if (obj.theme !== undefined) {
    if (typeof obj.theme !== 'string' || !VALID_THEMES.has(obj.theme as SchematicThemeId)) invalid();
    theme = obj.theme as SchematicThemeId;
  }

  if (!Array.isArray(obj.size) || obj.size.length !== 3) invalid();
  const width = asInt(obj.size[0], MIN_SCHEMATIC_DIM, MAX_SCHEMATIC_WIDTH);
  const height = asInt(obj.size[1], MIN_SCHEMATIC_DIM, MAX_SCHEMATIC_HEIGHT);
  const length = asInt(obj.size[2], MIN_SCHEMATIC_DIM, MAX_SCHEMATIC_LENGTH);
  if (width * height * length > MAX_SCHEMATIC_VOLUME) invalid();

  if (!obj.palette || typeof obj.palette !== 'object' || Array.isArray(obj.palette)) invalid();
  const rawPalette = obj.palette as Record<string, unknown>;
  const paletteEntries = Object.entries(rawPalette);
  if (paletteEntries.length === 0 || paletteEntries.length > 48) invalid();
  const palette: Record<string, string> = {};
  for (const [role, block] of paletteEntries) {
    if (!ROLE_PATTERN.test(role) || typeof block !== 'string' || !BLOCK_STATE_PATTERN.test(block)) invalid();
    palette[role] = block;
  }

  if (!Array.isArray(obj.ops) || obj.ops.length === 0 || obj.ops.length > MAX_SCHEMATIC_OPS) invalid();
  const ops: SchematicOp[] = obj.ops.map(entry => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) invalid();
    const o = entry as Record<string, unknown>;
    if (typeof o.type !== 'string' || !VALID_OPS.has(o.type as SchematicOpType)) invalid();
    const type = o.type as SchematicOpType;
    const from = parseVec3(o.from, width - 1, height - 1, length - 1);
    const parsed: SchematicOp = { type, from };

    if (o.to !== undefined) parsed.to = parseVec3(o.to, width - 1, height - 1, length - 1);
    if (type !== 'carve') {
      if (typeof o.role !== 'string' || !(o.role in palette)) invalid();
      parsed.role = o.role;
    }
    if (o.axis !== undefined) {
      if (o.axis !== 'x' && o.axis !== 'z') invalid();
      parsed.axis = o.axis;
    }
    if (o.radius !== undefined) parsed.radius = asInt(o.radius, 1, 48);
    if (o.height !== undefined) parsed.height = asInt(o.height, 1, height);
    if (o.step !== undefined) parsed.step = asInt(o.step, 1, 24);
    if (o.thickness !== undefined) parsed.thickness = asInt(o.thickness, 1, 8);
    if (typeof o.floor === 'boolean') parsed.floor = o.floor;
    if (typeof o.ceiling === 'boolean') parsed.ceiling = o.ceiling;
    if (typeof o.mirrorX === 'boolean') parsed.mirrorX = o.mirrorX;
    if (typeof o.mirrorZ === 'boolean') parsed.mirrorZ = o.mirrorZ;
    if (o.repeatY !== undefined) {
      if (!o.repeatY || typeof o.repeatY !== 'object' || Array.isArray(o.repeatY)) invalid();
      const ry = o.repeatY as Record<string, unknown>;
      parsed.repeatY = {
        count: asInt(ry.count, 1, 16),
        stepY: asInt(ry.stepY, 1, 32)
      };
    }
    return parsed;
  });

  return {
    slug: obj.slug,
    title,
    ...(description ? { description } : {}),
    theme,
    size: [width, height, length],
    palette,
    ops
  };
}

export function extractSchematicModNamespaces(blueprint: SchematicBlueprint): string[] {
  const mods = new Set<string>();
  for (const block of Object.values(blueprint.palette)) {
    const colon = block.indexOf(':');
    if (colon > 0) {
      const ns = block.slice(0, colon).toLowerCase();
      if (ns !== 'minecraft') mods.add(ns);
    }
  }
  return [...mods].sort();
}

export function applySchematicTheme(
  blueprint: SchematicBlueprint,
  themeOverrides: Record<string, string>
): SchematicBlueprint {
  const palette: Record<string, string> = { ...blueprint.palette };
  for (const [role, block] of Object.entries(themeOverrides)) {
    if (role in palette && BLOCK_STATE_PATTERN.test(block)) {
      palette[role] = block;
    }
  }
  return { ...blueprint, palette };
}

function stripBlockProps(blockState: string): string {
  const idx = blockState.indexOf('[');
  return idx >= 0 ? blockState.slice(0, idx) : blockState;
}

function stairBlock(blockState: string, facing: 'north' | 'south' | 'east' | 'west'): string {
  const base = stripBlockProps(blockState);
  if (base.endsWith('_stairs')) {
    return `${base}[facing=${facing},half=bottom]`;
  }
  return blockState;
}

export function compileSchematic(input: SchematicBlueprint): CompiledSchematic {
  const blueprint = validateSchematicBlueprint(input);
  const [width, height, length] = blueprint.size;
  const volume = width * height * length;
  const blocks = new Uint16Array(volume);

  const palette: string[] = ['minecraft:air'];
  const roleByPaletteIndex: string[] = ['air'];
  const paletteIndex = new Map<string, number>([['minecraft:air', 0]]);

  const intern = (blockState: string, role: string): number => {
    const existing = paletteIndex.get(blockState);
    if (existing !== undefined) return existing;
    const idx = palette.length;
    palette.push(blockState);
    roleByPaletteIndex.push(role);
    paletteIndex.set(blockState, idx);
    return idx;
  };

  const setVoxel = (x: number, y: number, z: number, blockState: string, role: string) => {
    const ix = Math.round(x), iy = Math.round(y), iz = Math.round(z);
    if (ix < 0 || ix >= width || iy < 0 || iy >= height || iz < 0 || iz >= length) return;
    const idx = blockState === 'minecraft:air' ? 0 : intern(blockState, role);
    blocks[(iy * length + iz) * width + ix] = idx;
  };

  const placeWithSymmetry = (op: SchematicOp, x: number, y: number, z: number, blockState: string, role: string) => {
    const xs = op.mirrorX ? [x, width - 1 - x] : [x];
    const zs = op.mirrorZ ? [z, length - 1 - z] : [z];
    for (const px of xs) {
      for (const pz of zs) {
        setVoxel(px, y, pz, blockState, role);
      }
    }
  };

  const runOpOnce = (op: SchematicOp, yOffset: number) => {
    const role = op.role ?? 'air';
    const block = op.type === 'carve' ? 'minecraft:air' : blueprint.palette[role]!;
    const [fx, fy0, fz] = op.from;
    const [tx, ty0, tz] = op.to ?? op.from;
    const fy = fy0 + yOffset;
    const ty = ty0 + yOffset;
    const minX = Math.min(fx, tx), maxX = Math.max(fx, tx);
    const minY = Math.min(fy, ty), maxY = Math.max(fy, ty);
    const minZ = Math.min(fz, tz), maxZ = Math.max(fz, tz);

    switch (op.type) {
      case 'box':
      case 'carve': {
        for (let y = minY; y <= maxY; y++)
          for (let z = minZ; z <= maxZ; z++)
            for (let x = minX; x <= maxX; x++)
              placeWithSymmetry(op, x, y, z, block, role);
        break;
      }
      case 'hollow_box': {
        const hasFloor = op.floor === true;
        const hasCeiling = op.ceiling === true;
        for (let y = minY; y <= maxY; y++) {
          for (let z = minZ; z <= maxZ; z++) {
            for (let x = minX; x <= maxX; x++) {
              const onWall = x === minX || x === maxX || z === minZ || z === maxZ;
              const onCap = (hasFloor && y === minY) || (hasCeiling && y === maxY);
              if (onWall || onCap) placeWithSymmetry(op, x, y, z, block, role);
            }
          }
        }
        break;
      }
      case 'cylinder':
      case 'hollow_cylinder': {
        const r = op.radius ?? Math.max(1, Math.floor((maxX - minX) / 2));
        const h = op.height ?? Math.max(1, maxY - minY + 1);
        const thick = op.thickness ?? 1;
        const innerR = Math.max(0, r - thick);
        for (let dy = 0; dy < h; dy++) {
          for (let dz = -r; dz <= r; dz++) {
            for (let dx = -r; dx <= r; dx++) {
              const distSq = dx * dx + dz * dz;
              if (distSq <= r * r + r * 0.4) {
                if (op.type === 'cylinder' || distSq >= innerR * innerR) {
                  placeWithSymmetry(op, fx + dx, fy + dy, fz + dz, block, role);
                }
              }
            }
          }
        }
        break;
      }
      case 'dome': {
        const r = op.radius ?? Math.max(2, Math.floor((maxX - minX) / 2));
        const thick = op.thickness ?? 1;
        const innerR = Math.max(0, r - thick);
        for (let dy = 0; dy <= r; dy++) {
          for (let dz = -r; dz <= r; dz++) {
            for (let dx = -r; dx <= r; dx++) {
              const distSq = dx * dx + dy * dy + dz * dz;
              if (distSq <= r * r + r * 0.35 && distSq >= innerR * innerR) {
                placeWithSymmetry(op, fx + dx, fy + dy, fz + dz, block, role);
              }
            }
          }
        }
        break;
      }
      case 'arch': {
        const axis = op.axis ?? 'x';
        const span = axis === 'x' ? maxX - minX : maxZ - minZ;
        const archH = Math.max(2, maxY - minY);
        const half = span / 2;
        const thick = op.thickness ?? 1;
        for (let i = 0; i <= span; i++) {
          const norm = half === 0 ? 0 : (i - half) / half;
          const curveY = Math.round(minY + archH * Math.sqrt(Math.max(0, 1 - norm * norm)));
          for (let t = 0; t < thick; t++) {
            for (let y = curveY; y <= maxY; y++) {
              if (axis === 'x') placeWithSymmetry(op, minX + i, y, minZ + t, block, role);
              else placeWithSymmetry(op, minX + t, y, minZ + i, block, role);
            }
          }
        }
        break;
      }
      case 'pitched_roof': {
        const axis = op.axis ?? 'z';
        const span = axis === 'z' ? maxX - minX : maxZ - minZ;
        const half = Math.floor(span / 2);
        const layers = Math.min(half + 1, Math.max(1, maxY - minY + 1));
        for (let layer = 0; layer < layers; layer++) {
          const y = minY + layer;
          if (axis === 'z') {
            const leftX = minX + layer;
            const rightX = maxX - layer;
            for (let z = minZ; z <= maxZ; z++) {
              placeWithSymmetry(op, leftX, y, z, stairBlock(block, 'east'), role);
              placeWithSymmetry(op, rightX, y, z, stairBlock(block, 'west'), role);
              if (layer === layers - 1 && leftX + 1 <= rightX - 1) {
                for (let x = leftX + 1; x < rightX; x++) placeWithSymmetry(op, x, y, z, block, role);
              }
            }
          } else {
            const frontZ = minZ + layer;
            const backZ = maxZ - layer;
            for (let x = minX; x <= maxX; x++) {
              placeWithSymmetry(op, x, y, frontZ, stairBlock(block, 'south'), role);
              placeWithSymmetry(op, x, y, backZ, stairBlock(block, 'north'), role);
              if (layer === layers - 1 && frontZ + 1 <= backZ - 1) {
                for (let z = frontZ + 1; z < backZ; z++) placeWithSymmetry(op, x, y, z, block, role);
              }
            }
          }
        }
        break;
      }
      case 'pagoda_roof': {
        // Curved Japanese eaves: corners flare upward by 1 block on the outer rim.
        const roofH = Math.max(2, maxY - minY + 1);
        for (let layer = 0; layer < roofH; layer++) {
          const inset = layer === 0 ? 0 : Math.min(layer, Math.floor(Math.min(maxX - minX, maxZ - minZ) / 2));
          const x0 = minX + inset, x1 = maxX - inset;
          const z0 = minZ + inset, z1 = maxZ - inset;
          if (x0 > x1 || z0 > z1) break;
          const y = minY + layer;
          const isTop = layer === roofH - 1 || x1 - x0 <= 2 || z1 - z0 <= 2;
          for (let z = z0; z <= z1; z++) {
            for (let x = x0; x <= x1; x++) {
              const onEdge = x === x0 || x === x1 || z === z0 || z === z1;
              if (!onEdge && !isTop) continue;
              const isCorner = (x === x0 || x === x1) && (z === z0 || z === z1);
              const flareY = layer === 0 && isCorner ? y + 1 : y;
              let b = block;
              if (!isCorner && !isTop) {
                if (x === x0) b = stairBlock(block, 'east');
                else if (x === x1) b = stairBlock(block, 'west');
                else if (z === z0) b = stairBlock(block, 'south');
                else if (z === z1) b = stairBlock(block, 'north');
              }
              placeWithSymmetry(op, x, flareY, z, b, role);
            }
          }
        }
        break;
      }
      case 'torii_gate': {
        const axis = op.axis ?? 'x';
        const span = Math.max(5, axis === 'x' ? maxX - minX : maxZ - minZ);
        const gateH = Math.max(6, maxY - minY);
        const inset = Math.max(1, Math.floor(span * 0.2));
        const p1 = inset;
        const p2 = span - inset;
        const put = (along: number, dy: number, cross = 0) => {
          if (axis === 'x') placeWithSymmetry(op, minX + along, minY + dy, minZ + cross, block, role);
          else placeWithSymmetry(op, minX + cross, minY + dy, minZ + along, block, role);
        };
        for (let dy = 0; dy <= gateH - 1; dy++) {
          put(p1, dy);
          put(p2, dy);
        }
        const nukiY = Math.max(3, gateH - 3);
        for (let a = Math.max(0, p1 - 1); a <= Math.min(span, p2 + 1); a++) put(a, nukiY);
        const mid = Math.floor(span / 2);
        put(mid, nukiY + 1);
        for (let a = 0; a <= span; a++) {
          const isTip = a === 0 || a === span;
          put(a, gateH - 1 + (isTip ? 1 : 0));
          if (a >= 1 && a <= span - 1) put(a, gateH);
        }
        break;
      }
      case 'staircase': {
        const axis = op.axis ?? 'z';
        const steps = Math.max(1, maxY - minY + 1);
        const dir = axis === 'z' ? (tz >= fz ? 1 : -1) : (tx >= fx ? 1 : -1);
        const facing = axis === 'z' ? (dir > 0 ? 'south' : 'north') : (dir > 0 ? 'east' : 'west');
        const sb = stairBlock(block, facing);
        const widthSpan = axis === 'z' ? maxX - minX + 1 : maxZ - minZ + 1;
        for (let s = 0; s < steps; s++) {
          const y = minY + s;
          for (let w = 0; w < widthSpan; w++) {
            if (axis === 'z') placeWithSymmetry(op, minX + w, y, fz + dir * s, sb, role);
            else placeWithSymmetry(op, fx + dir * s, y, minZ + w, sb, role);
          }
        }
        break;
      }
      case 'spiral_stairs': {
        const r = op.radius ?? 3;
        const h = op.height ?? Math.max(4, maxY - minY + 1);
        for (let dy = 0; dy < h; dy++) {
          const angle = (dy * Math.PI) / 4;
          const dx = Math.round(Math.cos(angle) * r);
          const dz = Math.round(Math.sin(angle) * r);
          placeWithSymmetry(op, fx + dx, fy + dy, fz + dz, block, role);
          const dxIn = Math.round(Math.cos(angle) * Math.max(1, r - 1));
          const dzIn = Math.round(Math.sin(angle) * Math.max(1, r - 1));
          placeWithSymmetry(op, fx + dxIn, fy + dy, fz + dzIn, block, role);
        }
        break;
      }
      case 'battlements': {
        const step = Math.max(2, op.step ?? 2);
        for (let x = minX; x <= maxX; x++) {
          placeWithSymmetry(op, x, minY, minZ, block, role);
          placeWithSymmetry(op, x, minY, maxZ, block, role);
          if ((x - minX) % step === 0) {
            placeWithSymmetry(op, x, minY + 1, minZ, block, role);
            placeWithSymmetry(op, x, minY + 1, maxZ, block, role);
          }
        }
        for (let z = minZ; z <= maxZ; z++) {
          placeWithSymmetry(op, minX, minY, z, block, role);
          placeWithSymmetry(op, maxX, minY, z, block, role);
          if ((z - minZ) % step === 0) {
            placeWithSymmetry(op, minX, minY + 1, z, block, role);
            placeWithSymmetry(op, maxX, minY + 1, z, block, role);
          }
        }
        break;
      }
      case 'pillar_ring': {
        const step = Math.max(2, op.step ?? 4);
        const placePillar = (px: number, pz: number) => {
          for (let y = minY; y <= maxY; y++) placeWithSymmetry(op, px, y, pz, block, role);
        };
        if (op.radius) {
          const count = Math.max(4, Math.round((2 * Math.PI * op.radius) / step));
          for (let i = 0; i < count; i++) {
            const a = (i / count) * Math.PI * 2;
            placePillar(fx + Math.round(Math.cos(a) * op.radius), fz + Math.round(Math.sin(a) * op.radius));
          }
        } else {
          for (let x = minX; x <= maxX; x += step) {
            placePillar(x, minZ);
            placePillar(x, maxZ);
          }
          placePillar(maxX, minZ);
          placePillar(maxX, maxZ);
          for (let z = minZ + step; z < maxZ; z += step) {
            placePillar(minX, z);
            placePillar(maxX, z);
          }
        }
        break;
      }
      case 'lantern_line': {
        const step = Math.max(2, op.step ?? 4);
        const dx = tx - fx, dy = ty - fy, dz = tz - fz;
        const dist = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
        if (dist === 0) {
          placeWithSymmetry(op, fx, fy, fz, block, role);
        } else {
          for (let i = 0; i <= dist; i += step) {
            const t = i / dist;
            placeWithSymmetry(op, fx + dx * t, fy + dy * t, fz + dz * t, block, role);
          }
        }
        break;
      }
    }
  };

  for (const op of blueprint.ops) {
    const count = op.repeatY?.count ?? 1;
    const stepY = op.repeatY?.stepY ?? 0;
    for (let i = 0; i < count; i++) {
      runOpOnce(op, i * stepY);
    }
  }

  const totalCounts = new Map<string, { role: string; count: number }>();
  const layers: LayerSummary[] = [];
  let totalBlocks = 0;

  for (let y = 0; y < height; y++) {
    const layerCounts = new Map<string, { role: string; count: number }>();
    let layerTotal = 0;
    const yBase = y * length * width;
    for (let i = 0; i < length * width; i++) {
      const pIdx = blocks[yBase + i]!;
      if (pIdx === 0) continue;
      layerTotal++;
      totalBlocks++;
      const blockId = stripBlockProps(palette[pIdx]!);
      const role = roleByPaletteIndex[pIdx] ?? 'block';
      const cur = totalCounts.get(blockId);
      if (cur) cur.count++;
      else totalCounts.set(blockId, { role, count: 1 });
      const lCur = layerCounts.get(blockId);
      if (lCur) lCur.count++;
      else layerCounts.set(blockId, { role, count: 1 });
    }
    layers.push({
      y,
      totalBlocks: layerTotal,
      materials: [...layerCounts.entries()]
        .map(([blockId, info]) => ({ blockId, role: info.role, count: info.count }))
        .sort((a, b) => b.count - a.count)
    });
  }

  const materials: MaterialEntry[] = [...totalCounts.entries()]
    .map(([blockId, info]) => ({
      blockId,
      role: info.role,
      count: info.count,
      stacks: Math.floor(info.count / 64),
      remainder: info.count % 64,
      shulkers: Number((info.count / (64 * 27)).toFixed(2))
    }))
    .sort((a, b) => b.count - a.count);

  return {
    slug: blueprint.slug,
    title: blueprint.title,
    description: blueprint.description ?? '',
    width,
    height,
    length,
    palette,
    roleByPaletteIndex,
    blocks,
    totalBlocks,
    materials,
    layers
  };
}

export const SCHEMATIC_THEMES: Record<'sakura' | 'nordic' | 'blood_moon' | 'classic', Record<string, string>> = {
  sakura: {
    foundation: 'minecraft:cobblestone',
    floor: 'minecraft:oak_planks',
    wall: 'minecraft:cherry_planks',
    pillar: 'minecraft:stripped_spruce_log',
    trim: 'minecraft:stone_bricks',
    roof: 'minecraft:deepslate_tile_stairs',
    roof_accent: 'minecraft:crimson_planks',
    glass: 'minecraft:white_stained_glass',
    light: 'minecraft:lantern',
    accent: 'minecraft:cherry_leaves'
  },
  nordic: {
    foundation: 'minecraft:cobblestone',
    floor: 'minecraft:spruce_planks',
    wall: 'minecraft:stripped_oak_log',
    pillar: 'minecraft:spruce_log',
    trim: 'minecraft:stone_bricks',
    roof: 'minecraft:dark_oak_stairs',
    roof_accent: 'minecraft:polished_andesite',
    glass: 'minecraft:light_gray_stained_glass',
    light: 'minecraft:lantern',
    accent: 'minecraft:spruce_leaves'
  },
  blood_moon: {
    foundation: 'minecraft:deepslate_bricks',
    floor: 'minecraft:polished_blackstone',
    wall: 'minecraft:blackstone',
    pillar: 'minecraft:obsidian',
    trim: 'minecraft:red_nether_bricks',
    roof: 'minecraft:polished_blackstone_brick_stairs',
    roof_accent: 'minecraft:crying_obsidian',
    glass: 'minecraft:red_stained_glass',
    light: 'minecraft:soul_lantern',
    accent: 'minecraft:crimson_hyphae'
  },
  classic: {
    foundation: 'minecraft:stone_bricks',
    floor: 'minecraft:oak_planks',
    wall: 'minecraft:white_concrete',
    pillar: 'minecraft:oak_log',
    trim: 'minecraft:chiseled_stone_bricks',
    roof: 'minecraft:spruce_stairs',
    roof_accent: 'minecraft:bricks',
    glass: 'minecraft:glass',
    light: 'minecraft:lantern',
    accent: 'minecraft:oak_leaves'
  }
};

export const SCHEMATIC_PRESETS: Record<'sakura_cottage' | 'moonshadow_shrine' | 'nordic_watchtower' | 'blood_moon_arena', SchematicBlueprint> = {
  sakura_cottage: {
    slug: 'sakura_cottage',
    title: 'Sakura Survival Cottage',
    description: 'Two-story Japanese survival starter home with stone base, curved eaves, porch, and lantern lighting.',
    theme: 'sakura',
    size: [17, 14, 15],
    palette: { ...SCHEMATIC_THEMES.sakura! },
    ops: [
      { type: 'box', from: [1, 0, 1], to: [15, 0, 13], role: 'foundation' },
      { type: 'box', from: [2, 0, 2], to: [14, 0, 12], role: 'floor' },
      { type: 'hollow_box', from: [2, 1, 2], to: [14, 4, 12], role: 'wall' },
      { type: 'pillar_ring', from: [2, 1, 2], to: [14, 5, 12], step: 4, role: 'pillar' },
      { type: 'box', from: [2, 5, 2], to: [14, 5, 12], role: 'trim' },
      { type: 'hollow_box', from: [3, 6, 3], to: [13, 8, 11], role: 'wall' },
      { type: 'pillar_ring', from: [3, 6, 3], to: [13, 8, 11], step: 5, role: 'pillar' },
      { type: 'carve', from: [7, 1, 2], to: [9, 3, 2] },
      { type: 'box', from: [4, 2, 2], to: [5, 3, 2], role: 'glass', mirrorX: true },
      { type: 'box', from: [5, 7, 3], to: [11, 7, 3], role: 'glass', mirrorZ: true },
      { type: 'box', from: [2, 2, 5], to: [2, 3, 9], role: 'glass', mirrorX: true },
      { type: 'staircase', from: [11, 1, 7], to: [11, 5, 11], axis: 'z', role: 'floor' },
      { type: 'pagoda_roof', from: [0, 5, 0], to: [16, 6, 14], role: 'roof' },
      { type: 'pagoda_roof', from: [1, 9, 1], to: [15, 13, 13], role: 'roof' },
      { type: 'box', from: [5, 13, 6], to: [11, 13, 8], role: 'roof_accent' },
      { type: 'lantern_line', from: [2, 4, 1], to: [14, 4, 1], step: 4, role: 'light' },
      { type: 'box', from: [1, 1, 1], to: [1, 2, 1], role: 'accent', mirrorX: true }
    ]
  },
  moonshadow_shrine: {
    slug: 'moonshadow_shrine',
    title: 'Moonshadow Torii Sanctuary',
    description: 'Grand Japanese shrine courtyard with double-tier pagoda hall, crimson Torii entrance, and lantern path.',
    theme: 'sakura',
    size: [45, 26, 45],
    palette: {
      ...SCHEMATIC_THEMES.sakura!,
      wall: 'minecraft:white_concrete',
      roof_accent: 'minecraft:red_nether_bricks',
      trim: 'minecraft:polished_deepslate'
    },
    ops: [
      { type: 'box', from: [2, 0, 2], to: [42, 1, 42], role: 'foundation' },
      { type: 'box', from: [4, 1, 4], to: [40, 1, 40], role: 'trim' },
      { type: 'box', from: [19, 1, 2], to: [25, 1, 34], role: 'floor' },
      { type: 'torii_gate', from: [14, 2, 4], to: [30, 13, 4], axis: 'x', role: 'roof_accent' },
      { type: 'box', from: [10, 2, 16], to: [34, 3, 38], role: 'foundation' },
      { type: 'hollow_box', from: [12, 4, 18], to: [32, 10, 36], role: 'wall', floor: true },
      { type: 'pillar_ring', from: [11, 4, 17], to: [33, 10, 37], step: 4, role: 'pillar' },
      { type: 'carve', from: [19, 4, 18], to: [25, 8, 18] },
      { type: 'box', from: [15, 6, 18], to: [17, 8, 18], role: 'glass', mirrorX: true },
      { type: 'pagoda_roof', from: [8, 10, 14], to: [36, 13, 40], role: 'roof' },
      { type: 'hollow_box', from: [15, 14, 21], to: [29, 18, 33], role: 'wall', floor: true },
      { type: 'pillar_ring', from: [15, 14, 21], to: [29, 18, 33], step: 4, role: 'pillar' },
      { type: 'pagoda_roof', from: [11, 18, 17], to: [33, 24, 37], role: 'roof' },
      { type: 'box', from: [19, 24, 25], to: [25, 25, 29], role: 'roof_accent' },
      { type: 'hollow_box', from: [4, 2, 10], to: [9, 6, 15], role: 'pillar', mirrorX: true },
      { type: 'pagoda_roof', from: [3, 6, 9], to: [10, 9, 16], role: 'roof', mirrorX: true },
      { type: 'lantern_line', from: [17, 3, 6], to: [17, 3, 16], step: 3, role: 'light', mirrorX: true },
      { type: 'box', from: [5, 2, 34], to: [8, 5, 37], role: 'accent', mirrorX: true }
    ]
  },
  nordic_watchtower: {
    slug: 'nordic_watchtower',
    title: 'Nordic Watchtower Keep',
    description: 'Four-story fortified survival tower with spiral staircase, stone battlements, and timber lookout roof.',
    theme: 'nordic',
    size: [21, 34, 21],
    palette: { ...SCHEMATIC_THEMES.nordic! },
    ops: [
      { type: 'cylinder', from: [10, 0, 10], radius: 9, height: 2, role: 'foundation' },
      { type: 'hollow_cylinder', from: [10, 2, 10], radius: 8, height: 18, thickness: 2, role: 'trim' },
      { type: 'cylinder', from: [10, 2, 10], radius: 6, height: 1, role: 'floor', repeatY: { count: 4, stepY: 5 } },
      { type: 'pillar_ring', from: [10, 2, 10], to: [10, 21, 10], radius: 8, step: 6, role: 'pillar' },
      { type: 'spiral_stairs', from: [10, 2, 10], radius: 4, height: 20, role: 'floor' },
      { type: 'carve', from: [9, 2, 2], to: [11, 5, 4] },
      { type: 'box', from: [9, 8, 2], to: [11, 10, 3], role: 'glass', repeatY: { count: 2, stepY: 6 }, mirrorZ: true },
      { type: 'box', from: [2, 20, 2], to: [18, 21, 18], role: 'trim' },
      { type: 'battlements', from: [2, 22, 2], to: [18, 22, 18], step: 2, role: 'foundation' },
      { type: 'hollow_box', from: [5, 22, 5], to: [15, 26, 15], role: 'wall' },
      { type: 'pillar_ring', from: [5, 22, 5], to: [15, 26, 15], step: 5, role: 'pillar' },
      { type: 'box', from: [7, 23, 5], to: [13, 25, 5], role: 'glass', mirrorZ: true },
      { type: 'pagoda_roof', from: [3, 27, 3], to: [17, 33, 17], role: 'roof' },
      { type: 'lantern_line', from: [3, 24, 3], to: [17, 24, 3], step: 7, role: 'light', mirrorZ: true }
    ]
  },
  blood_moon_arena: {
    slug: 'blood_moon_arena',
    title: 'Blood Moon Boss Arena',
    description: 'Obsidian colosseum with grand arches, spectator tiers, crimson pillars, and central ritual altar.',
    theme: 'blood_moon',
    size: [57, 22, 57],
    palette: { ...SCHEMATIC_THEMES.blood_moon! },
    ops: [
      { type: 'cylinder', from: [28, 0, 28], radius: 27, height: 2, role: 'foundation' },
      { type: 'cylinder', from: [28, 1, 28], radius: 20, height: 1, role: 'floor' },
      { type: 'hollow_cylinder', from: [28, 2, 28], radius: 27, height: 12, thickness: 3, role: 'wall' },
      { type: 'hollow_cylinder', from: [28, 2, 28], radius: 24, height: 3, thickness: 3, role: 'trim' },
      { type: 'hollow_cylinder', from: [28, 5, 28], radius: 26, height: 2, thickness: 2, role: 'foundation' },
      { type: 'pillar_ring', from: [28, 2, 28], to: [28, 17, 28], radius: 25, step: 7, role: 'pillar' },
      { type: 'pillar_ring', from: [28, 2, 28], to: [28, 12, 28], radius: 18, step: 9, role: 'trim' },
      { type: 'hollow_cylinder', from: [28, 14, 28], radius: 27, height: 3, thickness: 2, role: 'roof_accent' },
      { type: 'carve', from: [25, 2, 0], to: [31, 9, 8], mirrorZ: true },
      { type: 'carve', from: [0, 2, 25], to: [8, 9, 31], mirrorX: true },
      { type: 'arch', from: [24, 5, 1], to: [32, 13, 3], axis: 'x', thickness: 3, role: 'trim', mirrorZ: true },
      { type: 'arch', from: [1, 5, 24], to: [3, 13, 32], axis: 'z', thickness: 3, role: 'trim', mirrorX: true },
      { type: 'cylinder', from: [28, 2, 28], radius: 6, height: 1, role: 'trim' },
      { type: 'cylinder', from: [28, 3, 28], radius: 3, height: 1, role: 'roof_accent' },
      { type: 'pillar_ring', from: [28, 3, 28], to: [28, 8, 28], radius: 5, step: 5, role: 'accent' },
      { type: 'lantern_line', from: [23, 9, 23], to: [33, 9, 23], step: 5, role: 'light', mirrorZ: true },
      { type: 'dome', from: [28, 14, 28], radius: 8, thickness: 1, role: 'glass' }
    ]
  }
};

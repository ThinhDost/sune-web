(function () {
  'use strict';

  const MINECRAFT_DATA_VERSION = 3955;
  const TAG_END = 0, TAG_BYTE = 1, TAG_SHORT = 2, TAG_INT = 3, TAG_LONG = 4,
    TAG_BYTE_ARRAY = 7, TAG_STRING = 8, TAG_LIST = 9, TAG_COMPOUND = 10, TAG_LONG_ARRAY = 12;

  const THEMES = {
    sakura: {
      id: 'sakura',
      en: 'Sakura Blossom',
      vi: 'Anh Đào Sakura',
      swatch: '#e8a2b5',
      palette: {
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
      }
    },
    nordic: {
      id: 'nordic',
      en: 'Nordic Spruce',
      vi: 'Gỗ Vân Sam Bắc Âu',
      swatch: '#7c5a3c',
      palette: {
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
      }
    },
    blood_moon: {
      id: 'blood_moon',
      en: 'Blood Moon Obsidian',
      vi: 'Huyết Nguyệt Hắc Diện Thạch',
      swatch: '#b8322f',
      palette: {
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
      }
    },
    classic: {
      id: 'classic',
      en: 'Classic Stone & Oak',
      vi: 'Đá Gạch & Sồi Cổ Điển',
      swatch: '#8f969c',
      palette: {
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
    }
  };

  const PRESETS = {
    sakura_cottage: {
      slug: 'sakura_cottage',
      title: 'Sakura Survival Cottage',
      titleVi: 'Nhà Sinh Tồn Sakura',
      category: 'survival',
      description: 'Two-story Japanese survival starter home with stone base, curved eaves, porch, and lantern lighting.',
      descriptionVi: 'Nhà sinh tồn Nhật Bản 2 tầng có nền đá, mái cong, hiên nhà và hệ thống đèn lồng chống quái.',
      theme: 'sakura',
      size: [17, 14, 15],
      palette: { ...THEMES.sakura.palette },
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
      titleVi: 'Đền Thờ Nguyệt Ảnh Torii',
      category: 'showoff',
      description: 'Grand Japanese shrine courtyard with double-tier pagoda hall, crimson Torii entrance, and lantern path.',
      descriptionVi: 'Quần thể đền thờ Nhật Bản đồ sộ với cổng Torii đỏ son, chính điện 2 tầng mái cong và lối đi đèn lồng.',
      theme: 'sakura',
      size: [45, 26, 45],
      palette: {
        ...THEMES.sakura.palette,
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
      titleVi: 'Tháp Canh Bắc Âu 4 Tầng',
      category: 'survival',
      description: 'Four-story fortified survival tower with spiral staircase, stone battlements, and timber lookout roof.',
      descriptionVi: 'Tháp phòng thủ sinh tồn 4 tầng có cầu thang xoắn bên trong, tường thành răng cưa và chòi canh trên đỉnh.',
      theme: 'nordic',
      size: [21, 34, 21],
      palette: { ...THEMES.nordic.palette },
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
      titleVi: 'Đấu Trường Boss Huyết Nguyệt',
      category: 'showoff',
      description: 'Obsidian colosseum with grand arches, spectator tiers, crimson pillars, and central ritual altar.',
      descriptionVi: 'Đấu trường Hắc Diện Thạch 57x57 với 4 cổng vòm, khán đài vòng cung và tế đàn trung tâm cho AI Live Showrunner.',
      theme: 'blood_moon',
      size: [57, 22, 57],
      palette: { ...THEMES.blood_moon.palette },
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

  function stripProps(blockState) {
    const idx = blockState.indexOf('[');
    return idx >= 0 ? blockState.slice(0, idx) : blockState;
  }

  function stairBlock(blockState, facing) {
    const base = stripProps(blockState);
    return base.endsWith('_stairs') ? `${base}[facing=${facing},half=bottom]` : blockState;
  }

  function applyTheme(blueprint, themeId) {
    const theme = THEMES[themeId];
    if (!theme) return blueprint;
    const palette = { ...blueprint.palette };
    for (const [role, block] of Object.entries(theme.palette)) {
      if (role in palette) palette[role] = block;
    }
    return { ...blueprint, theme: themeId, palette };
  }

  function compile(blueprint) {
    const [width, height, length] = blueprint.size;
    const blocks = new Uint16Array(width * height * length);
    const palette = ['minecraft:air'];
    const roleByPaletteIndex = ['air'];
    const paletteIndex = new Map([['minecraft:air', 0]]);

    const intern = (blockState, role) => {
      const existing = paletteIndex.get(blockState);
      if (existing !== undefined) return existing;
      const idx = palette.length;
      palette.push(blockState);
      roleByPaletteIndex.push(role);
      paletteIndex.set(blockState, idx);
      return idx;
    };

    const setVoxel = (x, y, z, blockState, role) => {
      const ix = Math.round(x), iy = Math.round(y), iz = Math.round(z);
      if (ix < 0 || ix >= width || iy < 0 || iy >= height || iz < 0 || iz >= length) return;
      blocks[(iy * length + iz) * width + ix] = blockState === 'minecraft:air' ? 0 : intern(blockState, role);
    };

    const placeSym = (op, x, y, z, blockState, role) => {
      const xs = op.mirrorX ? [x, width - 1 - x] : [x];
      const zs = op.mirrorZ ? [z, length - 1 - z] : [z];
      for (const px of xs) for (const pz of zs) setVoxel(px, y, pz, blockState, role);
    };

    const runOp = (op, yOffset) => {
      const role = op.role || 'air';
      const block = op.type === 'carve' ? 'minecraft:air' : (blueprint.palette[role] || 'minecraft:stone');
      const [fx, fy0, fz] = op.from;
      const [tx, ty0, tz] = op.to || op.from;
      const fy = fy0 + yOffset, ty = ty0 + yOffset;
      const minX = Math.min(fx, tx), maxX = Math.max(fx, tx);
      const minY = Math.min(fy, ty), maxY = Math.max(fy, ty);
      const minZ = Math.min(fz, tz), maxZ = Math.max(fz, tz);

      switch (op.type) {
        case 'box':
        case 'carve':
          for (let y = minY; y <= maxY; y++)
            for (let z = minZ; z <= maxZ; z++)
              for (let x = minX; x <= maxX; x++) placeSym(op, x, y, z, block, role);
          break;
        case 'hollow_box':
          for (let y = minY; y <= maxY; y++)
            for (let z = minZ; z <= maxZ; z++)
              for (let x = minX; x <= maxX; x++) {
                const onWall = x === minX || x === maxX || z === minZ || z === maxZ;
                const onCap = (op.floor && y === minY) || (op.ceiling && y === maxY);
                if (onWall || onCap) placeSym(op, x, y, z, block, role);
              }
          break;
        case 'cylinder':
        case 'hollow_cylinder': {
          const r = op.radius || Math.max(1, Math.floor((maxX - minX) / 2));
          const h = op.height || Math.max(1, maxY - minY + 1);
          const innerR = Math.max(0, r - (op.thickness || 1));
          for (let dy = 0; dy < h; dy++)
            for (let dz = -r; dz <= r; dz++)
              for (let dx = -r; dx <= r; dx++) {
                const d2 = dx * dx + dz * dz;
                if (d2 <= r * r + r * 0.4 && (op.type === 'cylinder' || d2 >= innerR * innerR)) {
                  placeSym(op, fx + dx, fy + dy, fz + dz, block, role);
                }
              }
          break;
        }
        case 'dome': {
          const r = op.radius || Math.max(2, Math.floor((maxX - minX) / 2));
          const innerR = Math.max(0, r - (op.thickness || 1));
          for (let dy = 0; dy <= r; dy++)
            for (let dz = -r; dz <= r; dz++)
              for (let dx = -r; dx <= r; dx++) {
                const d2 = dx * dx + dy * dy + dz * dz;
                if (d2 <= r * r + r * 0.35 && d2 >= innerR * innerR) placeSym(op, fx + dx, fy + dy, fz + dz, block, role);
              }
          break;
        }
        case 'arch': {
          const axis = op.axis || 'x';
          const span = axis === 'x' ? maxX - minX : maxZ - minZ;
          const archH = Math.max(2, maxY - minY);
          const half = span / 2;
          const thick = op.thickness || 1;
          for (let i = 0; i <= span; i++) {
            const norm = half === 0 ? 0 : (i - half) / half;
            const curveY = Math.round(minY + archH * Math.sqrt(Math.max(0, 1 - norm * norm)));
            for (let t = 0; t < thick; t++)
              for (let y = curveY; y <= maxY; y++) {
                if (axis === 'x') placeSym(op, minX + i, y, minZ + t, block, role);
                else placeSym(op, minX + t, y, minZ + i, block, role);
              }
          }
          break;
        }
        case 'pitched_roof': {
          const axis = op.axis || 'z';
          const span = axis === 'z' ? maxX - minX : maxZ - minZ;
          const layers = Math.min(Math.floor(span / 2) + 1, Math.max(1, maxY - minY + 1));
          for (let layer = 0; layer < layers; layer++) {
            const y = minY + layer;
            if (axis === 'z') {
              const l = minX + layer, r = maxX - layer;
              for (let z = minZ; z <= maxZ; z++) {
                placeSym(op, l, y, z, stairBlock(block, 'east'), role);
                placeSym(op, r, y, z, stairBlock(block, 'west'), role);
                if (layer === layers - 1) for (let x = l + 1; x < r; x++) placeSym(op, x, y, z, block, role);
              }
            } else {
              const f = minZ + layer, bk = maxZ - layer;
              for (let x = minX; x <= maxX; x++) {
                placeSym(op, x, y, f, stairBlock(block, 'south'), role);
                placeSym(op, x, y, bk, stairBlock(block, 'north'), role);
                if (layer === layers - 1) for (let z = f + 1; z < bk; z++) placeSym(op, x, y, z, block, role);
              }
            }
          }
          break;
        }
        case 'pagoda_roof': {
          const roofH = Math.max(2, maxY - minY + 1);
          for (let layer = 0; layer < roofH; layer++) {
            const inset = layer === 0 ? 0 : Math.min(layer, Math.floor(Math.min(maxX - minX, maxZ - minZ) / 2));
            const x0 = minX + inset, x1 = maxX - inset, z0 = minZ + inset, z1 = maxZ - inset;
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
                placeSym(op, x, flareY, z, b, role);
              }
            }
          }
          break;
        }
        case 'torii_gate': {
          const axis = op.axis || 'x';
          const span = Math.max(5, axis === 'x' ? maxX - minX : maxZ - minZ);
          const gateH = Math.max(6, maxY - minY);
          const inset = Math.max(1, Math.floor(span * 0.2));
          const p1 = inset, p2 = span - inset;
          const put = (along, dy) => {
            if (axis === 'x') placeSym(op, minX + along, minY + dy, minZ, block, role);
            else placeSym(op, minX, minY + dy, minZ + along, block, role);
          };
          for (let dy = 0; dy <= gateH - 1; dy++) { put(p1, dy); put(p2, dy); }
          const nukiY = Math.max(3, gateH - 3);
          for (let a = Math.max(0, p1 - 1); a <= Math.min(span, p2 + 1); a++) put(a, nukiY);
          put(Math.floor(span / 2), nukiY + 1);
          for (let a = 0; a <= span; a++) {
            put(a, gateH - 1 + (a === 0 || a === span ? 1 : 0));
            if (a >= 1 && a <= span - 1) put(a, gateH);
          }
          break;
        }
        case 'staircase': {
          const axis = op.axis || 'z';
          const steps = Math.max(1, maxY - minY + 1);
          const dir = axis === 'z' ? (tz >= fz ? 1 : -1) : (tx >= fx ? 1 : -1);
          const facing = axis === 'z' ? (dir > 0 ? 'south' : 'north') : (dir > 0 ? 'east' : 'west');
          const sb = stairBlock(block, facing);
          const wSpan = axis === 'z' ? maxX - minX + 1 : maxZ - minZ + 1;
          for (let s = 0; s < steps; s++)
            for (let w = 0; w < wSpan; w++) {
              if (axis === 'z') placeSym(op, minX + w, minY + s, fz + dir * s, sb, role);
              else placeSym(op, fx + dir * s, minY + s, minZ + w, sb, role);
            }
          break;
        }
        case 'spiral_stairs': {
          const r = op.radius || 3;
          const h = op.height || Math.max(4, maxY - minY + 1);
          for (let dy = 0; dy < h; dy++) {
            const a = (dy * Math.PI) / 4;
            placeSym(op, fx + Math.round(Math.cos(a) * r), fy + dy, fz + Math.round(Math.sin(a) * r), block, role);
            placeSym(op, fx + Math.round(Math.cos(a) * Math.max(1, r - 1)), fy + dy, fz + Math.round(Math.sin(a) * Math.max(1, r - 1)), block, role);
          }
          break;
        }
        case 'battlements': {
          const step = Math.max(2, op.step || 2);
          for (let x = minX; x <= maxX; x++) {
            placeSym(op, x, minY, minZ, block, role);
            placeSym(op, x, minY, maxZ, block, role);
            if ((x - minX) % step === 0) {
              placeSym(op, x, minY + 1, minZ, block, role);
              placeSym(op, x, minY + 1, maxZ, block, role);
            }
          }
          for (let z = minZ; z <= maxZ; z++) {
            placeSym(op, minX, minY, z, block, role);
            placeSym(op, maxX, minY, z, block, role);
            if ((z - minZ) % step === 0) {
              placeSym(op, minX, minY + 1, z, block, role);
              placeSym(op, maxX, minY + 1, z, block, role);
            }
          }
          break;
        }
        case 'pillar_ring': {
          const step = Math.max(2, op.step || 4);
          const putCol = (px, pz) => { for (let y = minY; y <= maxY; y++) placeSym(op, px, y, pz, block, role); };
          if (op.radius) {
            const count = Math.max(4, Math.round((2 * Math.PI * op.radius) / step));
            for (let i = 0; i < count; i++) {
              const a = (i / count) * Math.PI * 2;
              putCol(fx + Math.round(Math.cos(a) * op.radius), fz + Math.round(Math.sin(a) * op.radius));
            }
          } else {
            for (let x = minX; x <= maxX; x += step) { putCol(x, minZ); putCol(x, maxZ); }
            putCol(maxX, minZ); putCol(maxX, maxZ);
            for (let z = minZ + step; z < maxZ; z += step) { putCol(minX, z); putCol(maxX, z); }
          }
          break;
        }
        case 'lantern_line': {
          const step = Math.max(2, op.step || 4);
          const dx = tx - fx, dy = ty - fy, dz = tz - fz;
          const dist = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
          if (dist === 0) placeSym(op, fx, fy, fz, block, role);
          else for (let i = 0; i <= dist; i += step) placeSym(op, fx + dx * (i / dist), fy + dy * (i / dist), fz + dz * (i / dist), block, role);
          break;
        }
      }
    };

    for (const op of blueprint.ops) {
      const count = op.repeatY ? op.repeatY.count : 1;
      const stepY = op.repeatY ? op.repeatY.stepY : 0;
      for (let i = 0; i < count; i++) runOp(op, i * stepY);
    }

    const totalCounts = new Map();
    const layers = [];
    let totalBlocks = 0;
    for (let y = 0; y < height; y++) {
      const layerCounts = new Map();
      let layerTotal = 0;
      const yBase = y * length * width;
      for (let i = 0; i < length * width; i++) {
        const pIdx = blocks[yBase + i];
        if (pIdx === 0) continue;
        layerTotal++;
        totalBlocks++;
        const blockId = stripProps(palette[pIdx]);
        const role = roleByPaletteIndex[pIdx] || 'block';
        const c = totalCounts.get(blockId);
        if (c) c.count++; else totalCounts.set(blockId, { role, count: 1 });
        const lc = layerCounts.get(blockId);
        if (lc) lc.count++; else layerCounts.set(blockId, { role, count: 1 });
      }
      layers.push({
        y,
        totalBlocks: layerTotal,
        materials: [...layerCounts.entries()]
          .map(([blockId, info]) => ({ blockId, role: info.role, count: info.count }))
          .sort((a, b) => b.count - a.count)
      });
    }

    const materials = [...totalCounts.entries()]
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
      titleVi: blueprint.titleVi || blueprint.title,
      description: blueprint.description || '',
      descriptionVi: blueprint.descriptionVi || blueprint.description || '',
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

  class BrowserNbtWriter {
    constructor() {
      this.chunks = [];
      this.enc = new TextEncoder();
    }
    pushBytes(u8) { this.chunks.push(u8); }
    pushU8(v) { this.pushBytes(new Uint8Array([v & 0xff])); }
    pushI16(v) {
      const b = new ArrayBuffer(2);
      new DataView(b).setInt16(0, v, false);
      this.pushBytes(new Uint8Array(b));
    }
    pushI32(v) {
      const b = new ArrayBuffer(4);
      new DataView(b).setInt32(0, v, false);
      this.pushBytes(new Uint8Array(b));
    }
    pushI64(v) {
      const b = new ArrayBuffer(8);
      new DataView(b).setBigInt64(0, BigInt(v), false);
      this.pushBytes(new Uint8Array(b));
    }
    pushStr(str) {
      const bytes = this.enc.encode(str);
      const len = new ArrayBuffer(2);
      new DataView(len).setUint16(0, bytes.length, false);
      this.pushBytes(new Uint8Array(len));
      this.pushBytes(bytes);
    }
    header(tag, name) { this.pushU8(tag); this.pushStr(name); }
    startCompound(name) { this.header(TAG_COMPOUND, name); }
    endCompound() { this.pushU8(TAG_END); }
    short(name, v) { this.header(TAG_SHORT, name); this.pushI16(v); }
    int(name, v) { this.header(TAG_INT, name); this.pushI32(v); }
    long(name, v) { this.header(TAG_LONG, name); this.pushI64(v); }
    string(name, v) { this.header(TAG_STRING, name); this.pushStr(v); }
    byteArray(name, u8) { this.header(TAG_BYTE_ARRAY, name); this.pushI32(u8.length); this.pushBytes(u8); }
    longArray(name, arr) {
      this.header(TAG_LONG_ARRAY, name);
      this.pushI32(arr.length);
      const b = new ArrayBuffer(arr.length * 8);
      const view = new DataView(b);
      for (let i = 0; i < arr.length; i++) view.setBigInt64(i * 8, arr[i], false);
      this.pushBytes(new Uint8Array(b));
    }
    intList(name, values) {
      this.header(TAG_LIST, name);
      this.pushU8(TAG_INT);
      this.pushI32(values.length);
      for (const v of values) this.pushI32(v);
    }
    emptyCompoundList(name) {
      this.header(TAG_LIST, name);
      this.pushU8(TAG_COMPOUND);
      this.pushI32(0);
    }
    compoundList(name, count, fn) {
      this.header(TAG_LIST, name);
      this.pushU8(TAG_COMPOUND);
      this.pushI32(count);
      for (let i = 0; i < count; i++) { fn(this, i); this.endCompound(); }
    }
    concat() {
      let total = 0;
      for (const c of this.chunks) total += c.length;
      const out = new Uint8Array(total);
      let off = 0;
      for (const c of this.chunks) { out.set(c, off); off += c.length; }
      return out;
    }
    async toGzipBlob() {
      const raw = this.concat();
      if (typeof CompressionStream === 'function') {
        const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'));
        return new Response(stream).blob();
      }
      return new Blob([raw], { type: 'application/octet-stream' });
    }
  }

  function writePaletteEntry(w, raw) {
    const bIdx = raw.indexOf('[');
    const name = bIdx < 0 ? raw : raw.slice(0, bIdx);
    w.string('Name', name);
    if (bIdx >= 0) {
      const inner = raw.slice(bIdx + 1, raw.endsWith(']') ? -1 : undefined);
      const parts = inner.split(',').map(p => p.split('=')).filter(p => p.length === 2);
      if (parts.length) {
        w.startCompound('Properties');
        for (const [k, v] of parts) w.string(k, v);
        w.endCompound();
      }
    }
  }

  async function exportSchemBlob(compiled) {
    const w = new BrowserNbtWriter();
    w.startCompound('Schematic');
    w.int('Version', 2);
    w.int('DataVersion', MINECRAFT_DATA_VERSION);
    w.short('Width', compiled.width);
    w.short('Height', compiled.height);
    w.short('Length', compiled.length);
    w.int('PaletteMax', compiled.palette.length);
    w.startCompound('Palette');
    for (let i = 0; i < compiled.palette.length; i++) w.int(compiled.palette[i], i);
    w.endCompound();
    const varints = [];
    for (let i = 0; i < compiled.blocks.length; i++) {
      let v = compiled.blocks[i];
      while (v >= 0x80) { varints.push((v & 0x7f) | 0x80); v >>>= 7; }
      varints.push(v);
    }
    w.byteArray('BlockData', Uint8Array.from(varints));
    w.startCompound('Metadata');
    w.string('Name', compiled.title);
    w.string('Author', 'Sune Schematic Architect');
    w.long('Date', BigInt(Date.now()));
    w.endCompound();
    w.endCompound();
    return w.toGzipBlob();
  }

  async function exportLitematicBlob(compiled) {
    const volume = compiled.width * compiled.height * compiled.length;
    const bits = Math.max(2, Math.ceil(Math.log2(Math.max(2, compiled.palette.length))));
    const packed = new Array(Math.ceil((volume * bits) / 64)).fill(0n);
    for (let idx = 0; idx < volume; idx++) {
      const val = BigInt(compiled.blocks[idx]);
      if (val === 0n) continue;
      const bitIndex = idx * bits;
      const startLong = Math.floor(bitIndex / 64);
      const startOffset = bitIndex % 64;
      packed[startLong] = BigInt.asIntN(64, BigInt.asUintN(64, packed[startLong]) | (val << BigInt(startOffset)));
      if (startOffset + bits > 64) {
        packed[startLong + 1] = BigInt.asIntN(64, BigInt.asUintN(64, packed[startLong + 1]) | (val >> BigInt(64 - startOffset)));
      }
    }
    const now = BigInt(Date.now());
    const w = new BrowserNbtWriter();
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
    w.int('x', compiled.width); w.int('y', compiled.height); w.int('z', compiled.length);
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
    w.compoundList('BlockStatePalette', compiled.palette.length, (writer, i) => writePaletteEntry(writer, compiled.palette[i]));
    w.longArray('BlockStates', packed);
    w.emptyCompoundList('Entities');
    w.emptyCompoundList('TileEntities');
    w.emptyCompoundList('PendingBlockTicks');
    w.emptyCompoundList('PendingFluidTicks');
    w.endCompound();
    w.endCompound();
    w.endCompound();
    return w.toGzipBlob();
  }

  async function exportStructureNbtBlob(compiled) {
    const localPalette = [];
    const localIdx = new Map();
    const entries = [];
    for (let y = 0; y < compiled.height; y++) {
      for (let z = 0; z < compiled.length; z++) {
        for (let x = 0; x < compiled.width; x++) {
          const pIdx = compiled.blocks[(y * compiled.length + z) * compiled.width + x];
          if (pIdx === 0) continue;
          let st = localIdx.get(pIdx);
          if (st === undefined) { st = localPalette.length; localPalette.push(compiled.palette[pIdx]); localIdx.set(pIdx, st); }
          entries.push({ x, y, z, st });
        }
      }
    }
    const w = new BrowserNbtWriter();
    w.startCompound('');
    w.int('DataVersion', MINECRAFT_DATA_VERSION);
    w.intList('size', [compiled.width, compiled.height, compiled.length]);
    w.compoundList('palette', localPalette.length, (writer, i) => writePaletteEntry(writer, localPalette[i]));
    w.compoundList('blocks', entries.length, (writer, i) => {
      const item = entries[i];
      writer.intList('pos', [item.x, item.y, item.z]);
      writer.int('state', item.st);
    });
    w.emptyCompoundList('entities');
    w.endCompound();
    return w.toGzipBlob();
  }

  window.SuneSchematicEngine = {
    PRESETS,
    THEMES,
    compile,
    applyTheme,
    exportSchemBlob,
    exportLitematicBlob,
    exportStructureNbtBlob
  };
}());

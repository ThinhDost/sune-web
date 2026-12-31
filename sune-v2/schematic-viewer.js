(function () {
  'use strict';

  const BLOCK_COLORS = {
    cobblestone: '#878b91',
    stone_bricks: '#7e838a',
    chiseled_stone_bricks: '#757a80',
    polished_andesite: '#8e9296',
    polished_deepslate: '#4d515c',
    deepslate_bricks: '#464a54',
    deepslate_tile_stairs: '#3c404a',
    blackstone: '#36333d',
    polished_blackstone: '#423e4b',
    polished_blackstone_brick_stairs: '#3a3542',
    obsidian: '#261e36',
    crying_obsidian: '#5b2b8a',
    red_nether_bricks: '#8d2b2b',
    bricks: '#a85a47',
    oak_planks: '#c29d66',
    oak_log: '#7d623e',
    stripped_oak_log: '#b5905c',
    spruce_planks: '#7c5b37',
    spruce_log: '#4a3520',
    stripped_spruce_log: '#765634',
    spruce_stairs: '#6e4e2e',
    dark_oak_stairs: '#4b331e',
    cherry_planks: '#e4b3c0',
    cherry_leaves: '#f2b8cc',
    crimson_planks: '#7b334f',
    crimson_hyphae: '#68243f',
    white_concrete: '#e4e5e0',
    oak_leaves: '#5c8a47',
    spruce_leaves: '#476b49',
    glass: '#9fd7e8',
    white_stained_glass: '#d6e7ee',
    light_gray_stained_glass: '#b7c4cc',
    red_stained_glass: '#c84b4b',
    lantern: '#f4c152',
    soul_lantern: '#4fd5e0'
  };

  const BUNDLED_ICONS = new Set(Object.keys(BLOCK_COLORS));

  function blockHex(blockState) {
    const clean = String(blockState || 'minecraft:stone').replace(/\[.*$/, '');
    const shortName = clean.includes(':') ? clean.split(':')[1] : clean;
    if (BLOCK_COLORS[shortName]) return BLOCK_COLORS[shortName];
    if (shortName.includes('cherry')) return '#e4b3c0';
    if (shortName.includes('crimson') || shortName.includes('red')) return '#9e3338';
    if (shortName.includes('spruce') || shortName.includes('dark_oak')) return '#6a4b2d';
    if (shortName.includes('oak') || shortName.includes('plank')) return '#be9860';
    if (shortName.includes('glass')) return '#a9d6e5';
    if (shortName.includes('lantern') || shortName.includes('glow')) return '#f4c152';
    if (shortName.includes('obsidian') || shortName.includes('blackstone')) return '#383242';
    if (shortName.includes('leaves')) return '#5e8c4c';
    return '#8c9199';
  }

  function shadeHex(hex, factor) {
    const num = parseInt(hex.slice(1), 16);
    const r = Math.min(255, Math.max(0, Math.round(((num >> 16) & 255) * factor)));
    const g = Math.min(255, Math.max(0, Math.round(((num >> 8) & 255) * factor)));
    const b = Math.min(255, Math.max(0, Math.round((num & 255) * factor)));
    return `rgb(${r},${g},${b})`;
  }

  function getBlockIconUrl(blockState) {
    const clean = String(blockState || 'minecraft:stone').replace(/\[.*$/, '');
    const [ns, name] = clean.includes(':') ? clean.split(':') : ['minecraft', clean];
    if (ns === 'minecraft' && BUNDLED_ICONS.has(name)) {
      return `assets/minecraft/blocks/${name}.png`;
    }
    const base = blockHex(blockState);
    const top = encodeURIComponent(shadeHex(base, 1.1));
    const left = encodeURIComponent(shadeHex(base, 0.85));
    const right = encodeURIComponent(shadeHex(base, 0.68));
    return `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><polygon points='16,3 29,10 16,17 3,10' fill='${top}'/><polygon points='3,10 16,17 16,29 3,22' fill='${left}'/><polygon points='29,10 16,17 16,29 29,22' fill='${right}'/></svg>`;
  }

  function pointInQuad(px, py, pts) {
    let pos = 0, neg = 0;
    for (let i = 0; i < 4; i++) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[(i + 1) % 4];
      const cross = (x2 - x1) * (py - y1) - (y2 - y1) * (px - x1);
      if (cross > 0) pos++;
      else if (cross < 0) neg++;
      if (pos > 0 && neg > 0) return false;
    }
    return true;
  }

  function hitTestVoxel(px, py, v) {
    const { sx: x, sy: y, halfW, halfH, colH } = v;
    if (px < x - halfW || px > x + halfW || py < y - halfH || py > y + halfH + colH) return false;
    const top = [[x, y - halfH], [x + halfW, y], [x, y + halfH], [x - halfW, y]];
    if (pointInQuad(px, py, top)) return true;
    const left = [[x - halfW, y], [x, y + halfH], [x, y + halfH + colH], [x - halfW, y + colH]];
    if (pointInQuad(px, py, left)) return true;
    const right = [[x + halfW, y], [x, y + halfH], [x, y + halfH + colH], [x + halfW, y + colH]];
    return pointInQuad(px, py, right);
  }

  function extractSurfaceVoxels(compiled, maxY) {
    const { width, height, length, blocks, palette, roleByPaletteIndex } = compiled;
    const capY = maxY === null || maxY === undefined ? height - 1 : Math.min(height - 1, Math.max(0, maxY));
    const at = (x, y, z) => {
      if (x < 0 || x >= width || y < 0 || y > capY || z < 0 || z >= length) return 0;
      return blocks[(y * length + z) * width + x];
    };
    const voxels = [];
    for (let y = 0; y <= capY; y++) {
      for (let z = 0; z < length; z++) {
        for (let x = 0; x < width; x++) {
          const pIdx = at(x, y, z);
          if (pIdx === 0) continue;
          // Cull fully enclosed voxels so 20k-block megastructures stay fast on Canvas 2D.
          const hidden = at(x + 1, y, z) && at(x - 1, y, z) &&
            at(x, y + 1, z) && at(x, y - 1, z) &&
            at(x, y, z + 1) && at(x, y, z - 1);
          if (hidden) continue;
          const blockState = palette[pIdx];
          const hex = blockHex(blockState);
          const isGlass = blockState.includes('glass');
          const role = (roleByPaletteIndex && roleByPaletteIndex[pIdx]) || 'block';
          voxels.push({ x, y, z, blockState, role, hex, isGlass });
        }
      }
    }
    return voxels;
  }

  function drawVoxelScene(canvas, compiled, camera, sliceY, selectedVoxel) {
    const ctx = canvas.getContext('2d');
    if (!ctx || !compiled) return [];
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = Math.max(200, canvas.clientWidth || 640);
    const cssH = Math.max(160, canvas.clientHeight || 400);
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const isDark = document.documentElement.dataset.theme === 'dark';
    ctx.fillStyle = isDark ? '#14171d' : '#f4efe6';
    ctx.fillRect(0, 0, cssW, cssH);

    const cx = compiled.width / 2;
    const cy = compiled.height / 2;
    const cz = compiled.length / 2;
    const maxSpan = Math.max(compiled.width, compiled.height, compiled.length);
    const baseScale = (Math.min(cssW, cssH) * 0.68) / Math.max(8, maxSpan);
    const scale = baseScale * camera.zoom;

    const cosY = Math.cos(camera.yaw), sinY = Math.sin(camera.yaw);
    const cosP = Math.cos(camera.pitch), sinP = Math.sin(camera.pitch);
    const originX = cssW / 2;
    const originY = cssH / 2 + compiled.height * scale * 0.06;

    const project = (vx, vy, vz) => {
      const dx = vx - cx, dy = vy - cy, dz = vz - cz;
      const rx = dx * cosY - dz * sinY;
      const rz = dx * sinY + dz * cosY;
      const ry = dy * cosP - rz * sinP;
      const depth = dy * sinP + rz * cosP;
      return { sx: originX + rx * scale, sy: originY - ry * scale, depth };
    };

    const corners = [
      project(0, 0, 0), project(compiled.width, 0, 0),
      project(compiled.width, 0, compiled.length), project(0, 0, compiled.length)
    ];
    ctx.beginPath();
    ctx.moveTo(corners[0].sx, corners[0].sy);
    for (let i = 1; i < 4; i++) ctx.lineTo(corners[i].sx, corners[i].sy);
    ctx.closePath();
    ctx.fillStyle = isDark ? 'rgba(255,255,255,0.035)' : 'rgba(28,25,23,0.045)';
    ctx.fill();
    ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(28,25,23,0.18)';
    ctx.lineWidth = 1;
    ctx.stroke();

    const voxels = extractSurfaceVoxels(compiled, sliceY);
    const halfW = Math.max(1.4, scale * 0.54);
    const halfH = Math.max(1.2, scale * 0.34);
    const colH = Math.max(1.8, scale * 0.68);
    const projected = voxels.map(v => {
      const p = project(v.x + 0.5, v.y + 0.5, v.z + 0.5);
      return { ...v, sx: p.sx, sy: p.sy, depth: p.depth, halfW, halfH, colH };
    });
    projected.sort((a, b) => a.depth - b.depth);

    const slicing = sliceY !== null && sliceY !== undefined;
    let selectedDraw = null;

    for (let i = 0; i < projected.length; i++) {
      const v = projected[i];
      const dimmed = slicing && v.y < sliceY;
      const isSelected = selectedVoxel && v.x === selectedVoxel.x && v.y === selectedVoxel.y && v.z === selectedVoxel.z;
      if (isSelected) selectedDraw = v;
      ctx.globalAlpha = v.isGlass ? (dimmed ? 0.24 : 0.62) : (dimmed ? 0.32 : 1);

      const x = v.sx, y = v.sy;
      ctx.beginPath();
      ctx.moveTo(x, y - halfH);
      ctx.lineTo(x + halfW, y);
      ctx.lineTo(x, y + halfH);
      ctx.lineTo(x - halfW, y);
      ctx.closePath();
      ctx.fillStyle = shadeHex(v.hex, 1.08);
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(x - halfW, y);
      ctx.lineTo(x, y + halfH);
      ctx.lineTo(x, y + halfH + colH);
      ctx.lineTo(x - halfW, y + colH);
      ctx.closePath();
      ctx.fillStyle = shadeHex(v.hex, 0.84);
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(x + halfW, y);
      ctx.lineTo(x, y + halfH);
      ctx.lineTo(x, y + halfH + colH);
      ctx.lineTo(x + halfW, y + colH);
      ctx.closePath();
      ctx.fillStyle = shadeHex(v.hex, 0.68);
      ctx.fill();

      if (slicing && v.y === sliceY && scale >= 5) {
        ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.22)' : 'rgba(28,25,23,0.22)';
        ctx.lineWidth = 0.6;
        ctx.stroke();
      }
    }

    if (selectedDraw) {
      ctx.globalAlpha = 1;
      const { sx: x, sy: y } = selectedDraw;
      ctx.beginPath();
      ctx.moveTo(x, y - halfH);
      ctx.lineTo(x + halfW, y);
      ctx.lineTo(x + halfW, y + colH);
      ctx.lineTo(x, y + halfH + colH);
      ctx.lineTo(x - halfW, y + colH);
      ctx.lineTo(x - halfW, y);
      ctx.closePath();
      ctx.strokeStyle = isDark ? '#ff9eb5' : '#b83623';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x - halfW, y);
      ctx.lineTo(x, y + halfH);
      ctx.lineTo(x + halfW, y);
      ctx.moveTo(x, y + halfH);
      ctx.lineTo(x, y + halfH + colH);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }

    ctx.globalAlpha = 1;
    return projected;
  }

  function mount(canvas, compiled, initialOptions) {
    let current = compiled;
    let sliceY = initialOptions && initialOptions.sliceY !== undefined ? initialOptions.sliceY : null;
    const onBlockClick = initialOptions && typeof initialOptions.onBlockClick === 'function' ? initialOptions.onBlockClick : null;
    const camera = { yaw: Math.PI / 4, pitch: 0.46, zoom: 1.05 };
    let selectedVoxel = null;
    let lastProjected = [];
    let dragging = false, downX = 0, downY = 0, lastX = 0, lastY = 0;

    const render = () => {
      lastProjected = drawVoxelScene(canvas, current, camera, sliceY, selectedVoxel);
    };

    const pickAt = (clientX, clientY) => {
      const rect = canvas.getBoundingClientRect();
      const px = clientX - rect.left;
      const py = clientY - rect.top;
      for (let i = lastProjected.length - 1; i >= 0; i--) {
        if (hitTestVoxel(px, py, lastProjected[i])) {
          return { voxel: lastProjected[i], localX: px, localY: py, width: rect.width, height: rect.height };
        }
      }
      return { voxel: null, localX: px, localY: py, width: rect.width, height: rect.height };
    };

    const onDown = e => {
      if (e.button !== undefined && e.button !== 0) return;
      dragging = true;
      downX = lastX = e.clientX;
      downY = lastY = e.clientY;
      canvas.setPointerCapture?.(e.pointerId);
    };
    const onMove = e => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) >= 4) {
        camera.yaw += dx * 0.01;
        camera.pitch = Math.max(0.12, Math.min(1.25, camera.pitch + dy * 0.008));
        render();
      }
    };
    const onUp = e => {
      if (!dragging) return;
      dragging = false;
      canvas.releasePointerCapture?.(e.pointerId);
      // Treat short pointer taps (< 5px movement) as 3D block inspection clicks instead of orbit drags.
      if (Math.hypot(e.clientX - downX, e.clientY - downY) < 5 && onBlockClick) {
        const hit = pickAt(e.clientX, e.clientY);
        selectedVoxel = hit.voxel ? { x: hit.voxel.x, y: hit.voxel.y, z: hit.voxel.z } : null;
        render();
        onBlockClick(hit.voxel, hit);
      }
    };
    const onWheel = e => {
      e.preventDefault();
      camera.zoom = Math.max(0.55, Math.min(2.4, camera.zoom * (e.deltaY > 0 ? 0.92 : 1.08)));
      render();
    };
    const onKey = e => {
      if (e.key === 'ArrowLeft') { e.preventDefault(); camera.yaw -= 0.18; render(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); camera.yaw += 0.18; render(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); camera.pitch = Math.min(1.25, camera.pitch + 0.1); render(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); camera.pitch = Math.max(0.12, camera.pitch - 0.1); render(); }
      else if (e.key === '+' || e.key === '=') { e.preventDefault(); camera.zoom = Math.min(2.4, camera.zoom * 1.12); render(); }
      else if (e.key === '-') { e.preventDefault(); camera.zoom = Math.max(0.55, camera.zoom * 0.89); render(); }
      else if (e.key === 'r' || e.key === 'R') { camera.yaw = Math.PI / 4; camera.pitch = 0.46; camera.zoom = 1.05; selectedVoxel = null; render(); }
    };
    const onResize = () => render();

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);

    const themeObs = new MutationObserver(render);
    themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    render();

    return {
      setCompiled(next) { current = next; selectedVoxel = null; render(); },
      setLayer(nextY) { sliceY = nextY; selectedVoxel = null; render(); },
      clearSelection() { selectedVoxel = null; render(); },
      rotateBy(deltaYaw) { camera.yaw += deltaYaw; render(); },
      zoomBy(factor) { camera.zoom = Math.max(0.55, Math.min(2.4, camera.zoom * factor)); render(); },
      resetCamera() { camera.yaw = Math.PI / 4; camera.pitch = 0.46; camera.zoom = 1.05; selectedVoxel = null; render(); },
      destroy() {
        canvas.removeEventListener('pointerdown', onDown);
        canvas.removeEventListener('pointermove', onMove);
        canvas.removeEventListener('pointerup', onUp);
        canvas.removeEventListener('pointercancel', onUp);
        canvas.removeEventListener('wheel', onWheel);
        canvas.removeEventListener('keydown', onKey);
        window.removeEventListener('resize', onResize);
        themeObs.disconnect();
      }
    };
  }

  const iconImageCache = new Map();

  function getCachedIconImage(blockState, onLoad) {
    const url = getBlockIconUrl(blockState);
    let entry = iconImageCache.get(url);
    if (!entry) {
      const img = new Image();
      entry = { img, loaded: false, listeners: [] };
      img.onload = () => {
        entry.loaded = true;
        const cbs = entry.listeners.splice(0);
        cbs.forEach(fn => fn());
      };
      img.src = url;
      iconImageCache.set(url, entry);
    }
    if (!entry.loaded && onLoad && !entry.listeners.includes(onLoad)) {
      entry.listeners.push(onLoad);
    }
    return entry.loaded ? entry.img : null;
  }

  function mount2DBlueprint(canvas, compiled, initialOptions) {
    let current = compiled;
    let layerY = Math.max(0, Math.min(compiled.height - 1, initialOptions && Number.isInteger(initialOptions.sliceY) ? initialOptions.sliceY : 0));
    const onBlockClick = initialOptions && typeof initialOptions.onBlockClick === 'function' ? initialOptions.onBlockClick : null;
    let selectedCell = null;
    let layout = { padL: 34, padT: 30, cell: 24 };

    const render = () => {
      const ctx = canvas.getContext('2d');
      if (!ctx || !current) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const minPadL = 34, padT = 28, padR = 16, padB = 16;
      const parentW = Math.max(280, (canvas.parentElement?.clientWidth || 640) - 2);
      const parentH = Math.max(300, (canvas.parentElement?.clientHeight || 458) - 2);
      const fitByW = Math.floor((parentW - minPadL - padR) / Math.max(1, current.width));
      const fitByH = Math.floor((parentH - padT - padB) / Math.max(1, current.length));
      // Fit small/medium builds completely with zero scrollbar; keep readable >=18px cells for megastructures.
      const cell = Math.max(18, Math.min(34, fitByW, fitByH));
      const gridW = current.width * cell;
      const gridH = current.length * cell;
      const cssW = Math.max(parentW, minPadL + gridW + padR);
      const cssH = Math.max(parentH, padT + gridH + padB);
      const padL = Math.max(minPadL, Math.floor((cssW - gridW) / 2));
      const offsetY = Math.max(padT, Math.floor((cssH - gridH) / 2));
      layout = { padL, padT: offsetY, cell };

      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
      if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
        canvas.width = Math.round(cssW * dpr);
        canvas.height = Math.round(cssH * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const isDark = document.documentElement.dataset.theme === 'dark';
      ctx.fillStyle = isDark ? '#14171d' : '#f4efe6';
      ctx.fillRect(0, 0, cssW, cssH);

      const topY = offsetY;
      ctx.fillStyle = isDark ? '#1a1f28' : '#fbf8f2';
      ctx.fillRect(padL, topY, gridW, gridH);

      const at = (x, y, z) => {
        if (y < 0 || y >= current.height) return 0;
        return current.blocks[(y * current.length + z) * current.width + x];
      };

      // Draw faint ghost silhouette of the layer directly beneath so wall alignment is obvious.
      if (layerY > 0) {
        for (let z = 0; z < current.length; z++) {
          for (let x = 0; x < current.width; x++) {
            const belowIdx = at(x, layerY - 1, z);
            if (belowIdx === 0) continue;
            ctx.fillStyle = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(28,25,23,0.07)';
            ctx.fillRect(padL + x * cell + 1, topY + z * cell + 1, cell - 2, cell - 2);
          }
        }
      }

      for (let z = 0; z < current.length; z++) {
        for (let x = 0; x < current.width; x++) {
          const pIdx = at(x, layerY, z);
          if (pIdx === 0) continue;
          const blockState = current.palette[pIdx];
          const px = padL + x * cell;
          const py = topY + z * cell;
          const tint = blockHex(blockState);
          ctx.fillStyle = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(28,25,23,0.05)';
          ctx.fillRect(px + 1, py + 1, cell - 2, cell - 2);
          const img = getCachedIconImage(blockState, render);
          if (img) {
            const inset = Math.max(1, Math.floor(cell * 0.08));
            ctx.drawImage(img, px + inset, py + inset, cell - inset * 2, cell - inset * 2);
          } else {
            ctx.fillStyle = tint;
            ctx.fillRect(px + 2, py + 2, cell - 4, cell - 4);
          }
        }
      }

      for (let x = 0; x <= current.width; x++) {
        const gx = padL + x * cell + 0.5;
        const major = x % 5 === 0 || x === current.width;
        ctx.beginPath();
        ctx.moveTo(gx, topY);
        ctx.lineTo(gx, topY + gridH);
        ctx.strokeStyle = major
          ? (isDark ? 'rgba(255,255,255,0.28)' : 'rgba(28,25,23,0.32)')
          : (isDark ? 'rgba(255,255,255,0.09)' : 'rgba(28,25,23,0.1)');
        ctx.lineWidth = major ? 1.2 : 1;
        ctx.stroke();
      }
      for (let z = 0; z <= current.length; z++) {
        const gz = topY + z * cell + 0.5;
        const major = z % 5 === 0 || z === current.length;
        ctx.beginPath();
        ctx.moveTo(padL, gz);
        ctx.lineTo(padL + gridW, gz);
        ctx.strokeStyle = major
          ? (isDark ? 'rgba(255,255,255,0.28)' : 'rgba(28,25,23,0.32)')
          : (isDark ? 'rgba(255,255,255,0.09)' : 'rgba(28,25,23,0.1)');
        ctx.lineWidth = major ? 1.2 : 1;
        ctx.stroke();
      }

      ctx.fillStyle = isDark ? '#a8b3c2' : '#57534e';
      ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const labelStep = cell >= 22 ? 1 : 2;
      for (let x = 0; x < current.width; x++) {
        if ((x + 1) === 1 || (x + 1) % 5 === 0 || x % labelStep === 0) {
          ctx.fillText(String(x + 1), padL + x * cell + cell / 2, topY - 12);
        }
      }
      ctx.textAlign = 'right';
      for (let z = 0; z < current.length; z++) {
        if ((z + 1) === 1 || (z + 1) % 5 === 0 || z % labelStep === 0) {
          ctx.fillText(String(z + 1), padL - 7, topY + z * cell + cell / 2);
        }
      }

      if (selectedCell) {
        const sx = padL + selectedCell.x * cell;
        const sz = topY + selectedCell.z * cell;
        ctx.strokeStyle = isDark ? '#ff9eb5' : '#b83623';
        ctx.lineWidth = 2.4;
        ctx.strokeRect(sx + 1, sz + 1, cell - 2, cell - 2);
      }
    };

    const onClick = e => {
      if (!onBlockClick) return;
      const rect = canvas.getBoundingClientRect();
      const shell = canvas.parentElement;
      const shellRect = shell ? shell.getBoundingClientRect() : rect;
      const gx = e.clientX - rect.left - layout.padL;
      const gz = e.clientY - rect.top - layout.padT;
      const bx = Math.floor(gx / layout.cell);
      const bz = Math.floor(gz / layout.cell);
      if (bx < 0 || bx >= current.width || bz < 0 || bz >= current.length) {
        selectedCell = null;
        render();
        onBlockClick(null, { localX: 0, localY: 0, width: shellRect.width, height: shellRect.height });
        return;
      }
      const pIdx = current.blocks[(layerY * current.length + bz) * current.width + bx];
      if (!pIdx) {
        selectedCell = null;
        render();
        onBlockClick(null, { localX: 0, localY: 0, width: shellRect.width, height: shellRect.height });
        return;
      }
      selectedCell = { x: bx, z: bz };
      render();
      const voxel = {
        x: bx,
        y: layerY,
        z: bz,
        blockState: current.palette[pIdx],
        role: (current.roleByPaletteIndex && current.roleByPaletteIndex[pIdx]) || 'block'
      };
      onBlockClick(voxel, {
        localX: e.clientX - shellRect.left,
        localY: e.clientY - shellRect.top,
        width: shellRect.width,
        height: shellRect.height
      });
    };

    const onResize = () => render();
    canvas.addEventListener('click', onClick);
    window.addEventListener('resize', onResize);
    const themeObs = new MutationObserver(render);
    themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    render();

    return {
      setCompiled(next) { current = next; selectedCell = null; render(); },
      setLayer(nextY) {
        layerY = Math.max(0, Math.min(current.height - 1, nextY == null ? 0 : nextY));
        selectedCell = null;
        render();
      },
      clearSelection() { selectedCell = null; render(); },
      rotateBy() {},
      zoomBy() {},
      resetCamera() { selectedCell = null; render(); },
      destroy() {
        canvas.removeEventListener('click', onClick);
        window.removeEventListener('resize', onResize);
        themeObs.disconnect();
      }
    };
  }

  function renderMiniPreview(canvas, compiled) {
    drawVoxelScene(canvas, compiled, { yaw: Math.PI / 4, pitch: 0.48, zoom: 1.02 }, null, null);
  }

  window.SuneSchematicViewer = { mount, mount2DBlueprint, renderMiniPreview, getBlockIconUrl };
}());

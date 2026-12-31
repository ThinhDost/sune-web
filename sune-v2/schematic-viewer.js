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

  function extractSurfaceVoxels(compiled, maxY) {
    const { width, height, length, blocks, palette } = compiled;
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
          const hex = blockHex(palette[pIdx]);
          const isGlass = palette[pIdx].includes('glass');
          voxels.push({ x, y, z, hex, isGlass });
        }
      }
    }
    return voxels;
  }

  function drawVoxelScene(canvas, compiled, camera, sliceY) {
    const ctx = canvas.getContext('2d');
    if (!ctx || !compiled) return;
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

    // Draw subtle ground footprint outline so dimensions are immediately legible.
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
    const projected = voxels.map(v => {
      const p = project(v.x + 0.5, v.y + 0.5, v.z + 0.5);
      return { ...v, sx: p.sx, sy: p.sy, depth: p.depth };
    });
    projected.sort((a, b) => a.depth - b.depth);

    const halfW = Math.max(1.4, scale * 0.54);
    const halfH = Math.max(1.2, scale * 0.34);
    const colH = Math.max(1.8, scale * 0.68);
    const slicing = sliceY !== null && sliceY !== undefined;

    for (let i = 0; i < projected.length; i++) {
      const v = projected[i];
      const dimmed = slicing && v.y < sliceY;
      ctx.globalAlpha = v.isGlass ? (dimmed ? 0.24 : 0.62) : (dimmed ? 0.32 : 1);

      const x = v.sx, y = v.sy;
      // Top diamond face
      ctx.beginPath();
      ctx.moveTo(x, y - halfH);
      ctx.lineTo(x + halfW, y);
      ctx.lineTo(x, y + halfH);
      ctx.lineTo(x - halfW, y);
      ctx.closePath();
      ctx.fillStyle = shadeHex(v.hex, 1.08);
      ctx.fill();

      // Left face
      ctx.beginPath();
      ctx.moveTo(x - halfW, y);
      ctx.lineTo(x, y + halfH);
      ctx.lineTo(x, y + halfH + colH);
      ctx.lineTo(x - halfW, y + colH);
      ctx.closePath();
      ctx.fillStyle = shadeHex(v.hex, 0.84);
      ctx.fill();

      // Right face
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
    ctx.globalAlpha = 1;
  }

  function mount(canvas, compiled, initialOptions) {
    let current = compiled;
    let sliceY = initialOptions && initialOptions.sliceY !== undefined ? initialOptions.sliceY : null;
    const camera = { yaw: Math.PI / 4, pitch: 0.46, zoom: 1.05 };
    let dragging = false, lastX = 0, lastY = 0;

    const render = () => drawVoxelScene(canvas, current, camera, sliceY);

    const onDown = e => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      canvas.setPointerCapture?.(e.pointerId);
    };
    const onMove = e => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      camera.yaw += dx * 0.01;
      camera.pitch = Math.max(0.12, Math.min(1.25, camera.pitch + dy * 0.008));
      render();
    };
    const onUp = e => {
      dragging = false;
      canvas.releasePointerCapture?.(e.pointerId);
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
      else if (e.key === 'r' || e.key === 'R') { camera.yaw = Math.PI / 4; camera.pitch = 0.46; camera.zoom = 1.05; render(); }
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
      setCompiled(next) { current = next; render(); },
      setLayer(nextY) { sliceY = nextY; render(); },
      rotateBy(deltaYaw) { camera.yaw += deltaYaw; render(); },
      zoomBy(factor) { camera.zoom = Math.max(0.55, Math.min(2.4, camera.zoom * factor)); render(); },
      resetCamera() { camera.yaw = Math.PI / 4; camera.pitch = 0.46; camera.zoom = 1.05; render(); },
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

  function renderMiniPreview(canvas, compiled) {
    drawVoxelScene(canvas, compiled, { yaw: Math.PI / 4, pitch: 0.48, zoom: 1.02 }, null);
  }

  window.SuneSchematicViewer = { mount, renderMiniPreview };
}());

(function () {
  'use strict';

  const studioState = {
    presetId: 'sakura_cottage',
    themeOverride: null,
    sliceY: null,
    bomScope: 'all',
    lastExport: null,
    stagedSlug: null
  };

  function getEngine() {
    return window.SuneSchematicEngine;
  }

  function getActiveBlueprint() {
    const engine = getEngine();
    if (!engine) return null;
    const base = engine.PRESETS[studioState.presetId] || engine.PRESETS.sakura_cottage;
    return studioState.themeOverride ? engine.applyTheme(base, studioState.themeOverride) : base;
  }

  function stripProps(blockState) {
    const idx = String(blockState || '').indexOf('[');
    return idx >= 0 ? blockState.slice(0, idx) : String(blockState || '');
  }

  function formatBlockName(blockId) {
    const clean = stripProps(blockId).replace(/^[a-z0-9_-]+:/, '');
    return clean.split('_').map(w => w ? w[0].toUpperCase() + w.slice(1) : '').join(' ');
  }

  function formatStacks(count, t) {
    const stacks = Math.floor(count / 64);
    const rem = count % 64;
    if (stacks === 0) return `${rem} ${t('blocks', 'khối')}`;
    if (rem === 0) return `${stacks} ${t('stacks', 'stack')}`;
    return `${stacks}×64 + ${rem}`;
  }

  function blockIconHtml(blockState, size) {
    const url = window.SuneSchematicViewer
      ? window.SuneSchematicViewer.getBlockIconUrl(blockState)
      : '';
    if (!url) return '';
    return `<img class="ss-block-thumb" src="${url}" width="${size}" height="${size}" alt="" aria-hidden="true" loading="lazy" decoding="async">`;
  }

  function renderMaterialRows(compiled, t, e) {
    const useLayer = studioState.bomScope === 'layer' && studioState.sliceY !== null;
    const rows = useLayer
      ? (compiled.layers[studioState.sliceY]?.materials || [])
      : compiled.materials;
    if (!rows.length) {
      return `<p class="ss-schem-empty">${t('No blocks on this layer. Drag the Layer Y slider to another height.', 'Không có block ở tầng này. Kéo thanh Layer Y sang độ cao khác.')}</p>`;
    }
    return rows.map(item => `
      <div class="ss-bom-row">
        <div class="ss-bom-main">
          ${blockIconHtml(item.blockId, 36)}
          <div class="ss-bom-block">
            <strong>${e(formatBlockName(item.blockId))}</strong>
            <code class="mono">${e(item.blockId)}</code>
          </div>
        </div>
        <div class="ss-bom-qty">
          <strong class="mono">${item.count.toLocaleString()}</strong>
          <small>${e(formatStacks(item.count, t))}</small>
        </div>
      </div>
    `).join('');
  }

  function renderStudio(api, options) {
    const engine = getEngine();
    const t = api.t, e = api.escape, i = api.icon;
    if (!engine) {
      return `<section class="dash-empty"><h2>${t('Schematic Engine unavailable', 'Bộ biên dịch bản vẽ chưa sẵn sàng')}</h2><p>${t('Reload the page to initialize the browser voxel compiler.', 'Tải lại trang để khởi tạo trình biên dịch voxel trên trình duyệt.')}</p></section>`;
    }

    const blueprint = getActiveBlueprint();
    const compiled = engine.compile(blueprint);
    if (studioState.sliceY !== null && studioState.sliceY >= compiled.height) {
      studioState.sliceY = compiled.height - 1;
    }

    const presetList = Object.values(engine.PRESETS);
    const themeList = Object.values(engine.THEMES);
    const activeTheme = studioState.themeOverride || blueprint.theme || 'sakura';
    const totalShulkers = Math.max(1, Math.ceil(compiled.totalBlocks / (64 * 27)));
    const isDemo = Boolean(options && options.isDemo);
    const activeLayerNum = studioState.sliceY === null ? compiled.height : studioState.sliceY + 1;
    const isSlicing = studioState.sliceY !== null;

    return `
      <div class="dash-page-head">
        <div>
          <p class="dash-description">${t('Parametric 3D architect for Minecraft. Preview megastructures in 3D, click any block to inspect it, slice layer by layer, and export real .litematic, .nbt, or .schem files.', 'Kiến trúc sư 3D tham số cho Minecraft. Xem trước công trình đồ sộ dạng 3D, ấn vào bất kỳ block nào để soi thông tin, cắt lát từng tầng và xuất file thật .litematic, .nbt hoặc .schem.')}</p>
        </div>
        <div class="dash-head-actions">
          <button type="button" class="button primary" data-schem-action="stage-server">
            ${i('check', 15)}<span>${isDemo ? t('Stage to Server (Hanko Demo)', 'Thả vào Server (Hanko Demo)') : t('Copy MCP Blueprint Prompt', 'Chép lệnh MCP cho AI')}</span>
          </button>
        </div>
      </div>

      <section class="ss-schem-presets" aria-label="${t('Built-in schematic templates', 'Thư viện mẫu công trình có sẵn')}">
        ${presetList.map(p => {
          const active = p.slug === studioState.presetId;
          const badge = p.category === 'showoff' ? t('Server Showoff', 'Showoff Server') : t('Survival', 'Sinh tồn');
          return `<button type="button" class="ss-schem-preset${active ? ' is-active' : ''}" data-schem-preset="${e(p.slug)}" aria-pressed="${active ? 'true' : 'false'}">
            <span class="ss-schem-preset-top">
              <strong>${e(t(p.title, p.titleVi))}</strong>
              <span class="badge${active ? ' online' : ''}">${e(badge)}</span>
            </span>
            <span class="mono ss-schem-preset-dim">${p.size[0]}×${p.size[1]}×${p.size[2]} · ${p.ops.length} ${t('ops', 'khối lệnh')}</span>
          </button>`;
        }).join('')}
      </section>

      <section class="ss-schem-workspace">
        <div class="ss-schem-stage-col">
          <div class="ss-schem-stage-head">
            <div>
              <h2>${e(t(compiled.title, compiled.titleVi))}</h2>
              <p class="ss-schem-sub">${e(t(compiled.description, compiled.descriptionVi))}</p>
            </div>
            <div class="ss-schem-meta-pills">
              <span class="badge">${compiled.width}×${compiled.height}×${compiled.length}</span>
              <span class="badge online">${compiled.totalBlocks.toLocaleString()} ${t('blocks', 'khối')}</span>
              <span class="badge">~${totalShulkers} ${t('Shulker', 'Shulker')}</span>
            </div>
          </div>

          <div class="ss-schem-canvas-shell">
            <canvas class="ss-schem-canvas" width="760" height="475" tabindex="0" data-schem-canvas aria-label="${e(t('Interactive 3D schematic preview. Drag to rotate, click any block to inspect, scroll to zoom, or use arrow keys.', 'Khung xem trước 3D tương tác. Kéo chuột để xoay, ấn vào block để xem thông tin, cuộn để phóng to hoặc dùng phím mũi tên.'))}"></canvas>
            <div class="ss-block-popover" data-schem-popover hidden role="dialog" aria-label="${t('Selected block details', 'Thông tin block đã chọn')}"></div>
            <div class="ss-schem-camera-bar" role="toolbar" aria-label="${t('3D camera controls', 'Điều khiển góc nhìn 3D')}">
              <button type="button" class="button ghost" data-schem-cam="left" aria-label="${t('Rotate left', 'Xoay trái')}">↺</button>
              <button type="button" class="button ghost" data-schem-cam="right" aria-label="${t('Rotate right', 'Xoay phải')}">↻</button>
              <button type="button" class="button ghost" data-schem-cam="zoom-in" aria-label="${t('Zoom in', 'Phóng to')}">+</button>
              <button type="button" class="button ghost" data-schem-cam="zoom-out" aria-label="${t('Zoom out', 'Thu nhỏ')}">−</button>
              <button type="button" class="button ghost" data-schem-cam="reset">${t('Reset', 'Đặt lại')}</button>
            </div>
          </div>

          <div class="ss-schem-controls-row">
            <div class="ss-schem-layer-box">
              <div class="ss-schem-layer-head">
                <label for="ss-schem-layer-range">${isSlicing ? `${t('Layer Y', 'Tầng Y')}: ${activeLayerNum} / ${compiled.height}` : `${t('View', 'Chế độ xem')}: ${t('Full 3D', 'Toàn bộ 3D')} (${compiled.height} ${t('layers', 'tầng')})`}</label>
                <div class="ss-schem-layer-btns">
                  <button type="button" class="button secondary${!isSlicing ? ' is-selected' : ''}" data-schem-layer-mode="all">${t('Full 3D', 'Toàn khối')}</button>
                  <button type="button" class="button secondary" data-schem-layer-step="-1" aria-label="${t('Previous layer', 'Tầng dưới')}">−1</button>
                  <button type="button" class="button secondary" data-schem-layer-step="1" aria-label="${t('Next layer', 'Tầng trên')}">+1</button>
                </div>
              </div>
              <input id="ss-schem-layer-range" class="ss-schem-range" type="range" min="1" max="${compiled.height}" value="${activeLayerNum}" data-schem-layer-slider>
            </div>

            <div class="ss-schem-theme-box">
              <span class="ss-schem-label">${t('1-Click Material Theme', 'Đổi bảng vật liệu 1 chạm')}</span>
              <div class="ss-schem-theme-pills">
                ${themeList.map(th => `<button type="button" class="ss-theme-chip${activeTheme === th.id ? ' is-active' : ''}" data-schem-theme="${e(th.id)}" aria-pressed="${activeTheme === th.id ? 'true' : 'false'}"><span class="ss-theme-swatch" style="background:${th.swatch}" aria-hidden="true"></span><span>${e(t(th.en, th.vi))}</span></button>`).join('')}
              </div>
            </div>
          </div>
        </div>

        <aside class="ss-schem-side-col">
          <div class="ss-schem-export-block">
            <h3>${t('Export Real Schematic Files', 'Xuất file Schematic Minecraft thật')}</h3>
            <p class="ss-schem-sub">${t('Compiled locally in your browser (0 GPU cost). Drop .litematic into Litematica to build in Survival without Alt-Tabbing to YouTube.', 'Biên dịch trực tiếp ngay trên trình duyệt (0 phí GPU). Bỏ file .litematic vào mod Litematica để xây sinh tồn trong game, không cần Alt-Tab xem YouTube.')}</p>
            <div class="ss-schem-export-grid">
              <button type="button" class="button primary" data-schem-export="litematic">${t('Download .litematic', 'Tải .litematic')}<small>Litematica</small></button>
              <button type="button" class="button secondary" data-schem-export="nbt">${t('Download .nbt', 'Tải .nbt')}<small>Create / Vanilla</small></button>
              <button type="button" class="button secondary" data-schem-export="schem">${t('Download .schem', 'Tải .schem')}<small>WorldEdit / FAWE</small></button>
            </div>
            ${studioState.lastExport ? `<p class="ss-schem-export-status mono" role="status">${e(studioState.lastExport)}</p>` : ''}
            ${studioState.stagedSlug === compiled.slug ? `<div class="ss-schem-staged-note" role="status"><strong>${t('Hanko Stamped · Ready on Server', 'Đã đóng dấu Hanko · Sẵn sàng trên Server')}</strong><code class="mono">//schem load sune_${e(compiled.slug)} &amp;&amp; //paste</code></div>` : ''}
          </div>

          <div class="ss-schem-bom-block">
            <div class="ss-schem-bom-head">
              <h3>${t('Survival Material List', 'Bảng Nguyên Liệu Sinh Tồn')}</h3>
              <div class="dash-tabs" role="tablist">
                <button type="button" class="${studioState.bomScope === 'all' ? 'is-active' : ''}" data-schem-bom="all">${t('All', 'Toàn bộ')}</button>
                <button type="button" class="${studioState.bomScope === 'layer' ? 'is-active' : ''}" data-schem-bom="layer">${t('Layer', 'Tầng')} ${activeLayerNum}</button>
              </div>
            </div>
            <div class="ss-bom-list" data-schem-bom-list>
              ${renderMaterialRows(compiled, t, e)}
            </div>
          </div>
        </aside>
      </section>
    `;
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function bindStudio(root, api, options) {
    const engine = getEngine();
    const viewerLib = window.SuneSchematicViewer;
    const canvas = root.querySelector('[data-schem-canvas]');
    const popover = root.querySelector('[data-schem-popover]');
    if (!engine || !viewerLib || !canvas) return () => {};

    const t = api.t;
    const e = api.escape;
    const redraw = options.redraw;
    const compiled = engine.compile(getActiveBlueprint());

    const hidePopover = () => {
      if (popover) {
        popover.hidden = true;
        popover.innerHTML = '';
      }
    };

    const showPopover = (voxel, hit) => {
      if (!popover) return;
      if (!voxel) {
        hidePopover();
        return;
      }
      const baseId = stripProps(voxel.blockState);
      const mat = compiled.materials.find(m => m.blockId === baseId);
      const countLine = mat
        ? `${mat.count.toLocaleString()} ${t('total', 'tổng')} (${formatStacks(mat.count, t)})`
        : '';
      const iconUrl = viewerLib.getBlockIconUrl(voxel.blockState);

      popover.innerHTML = `
        <div class="ss-block-pop-head">
          <img class="ss-block-thumb is-lg" src="${iconUrl}" width="40" height="40" alt="" aria-hidden="true">
          <div class="ss-block-pop-title">
            <strong>${e(formatBlockName(voxel.blockState))}</strong>
            <code class="mono">${e(voxel.blockState)}</code>
          </div>
          <button type="button" class="ss-block-pop-close" data-pop-close aria-label="${t('Close block info', 'Đóng thông tin block')}">×</button>
        </div>
        <div class="ss-block-pop-meta mono">
          <span>X: ${voxel.x} · Y: ${voxel.y} (${t('Layer', 'Tầng')} ${voxel.y + 1}) · Z: ${voxel.z}</span>
          ${countLine ? `<span>${e(voxel.role)} · ${e(countLine)}</span>` : `<span>${e(voxel.role)}</span>`}
        </div>
        <button type="button" class="button secondary ss-block-pop-slice" data-pop-slice="${voxel.y}">
          ${t(`Inspect Layer ${voxel.y + 1}`, `Cắt tới Tầng ${voxel.y + 1}`)}
        </button>
      `;
      popover.hidden = false;

      // Clamp popover inside the canvas shell so clicks near borders never clip.
      const pad = 12;
      const popW = popover.offsetWidth || 260;
      const popH = popover.offsetHeight || 136;
      const shellW = hit.width || canvas.clientWidth || 640;
      const shellH = hit.height || canvas.clientHeight || 400;
      let left = hit.localX + 14;
      let top = hit.localY - popH - 12;
      if (left + popW + pad > shellW) left = hit.localX - popW - 14;
      if (left < pad) left = pad;
      if (top < pad) top = hit.localY + 14;
      if (top + popH + pad > shellH) top = Math.max(pad, shellH - popH - pad);
      popover.style.left = `${Math.round(left)}px`;
      popover.style.top = `${Math.round(top)}px`;

      popover.querySelector('[data-pop-close]')?.addEventListener('click', () => {
        hidePopover();
        viewer.clearSelection();
      });
      popover.querySelector('[data-pop-slice]')?.addEventListener('click', btnEv => {
        const y = Number(btnEv.currentTarget.dataset.popSlice);
        if (Number.isInteger(y)) {
          studioState.sliceY = y;
          studioState.bomScope = 'layer';
          redraw();
        }
      });
    };

    const viewer = viewerLib.mount(canvas, compiled, {
      sliceY: studioState.sliceY,
      onBlockClick: showPopover
    });

    const onEsc = ev => {
      if (ev.key === 'Escape' && popover && !popover.hidden) {
        hidePopover();
        viewer.clearSelection();
      }
    };
    document.addEventListener('keydown', onEsc);

    root.querySelectorAll('[data-schem-preset]').forEach(btn => {
      btn.addEventListener('click', () => {
        studioState.presetId = btn.dataset.schemPreset;
        studioState.themeOverride = null;
        studioState.sliceY = null;
        studioState.bomScope = 'all';
        studioState.lastExport = null;
        redraw();
      });
    });

    root.querySelectorAll('[data-schem-theme]').forEach(btn => {
      btn.addEventListener('click', () => {
        studioState.themeOverride = btn.dataset.schemTheme;
        studioState.lastExport = null;
        redraw();
      });
    });

    root.querySelectorAll('[data-schem-cam]').forEach(btn => {
      btn.addEventListener('click', () => {
        hidePopover();
        const mode = btn.dataset.schemCam;
        if (mode === 'left') viewer.rotateBy(-0.32);
        else if (mode === 'right') viewer.rotateBy(0.32);
        else if (mode === 'zoom-in') viewer.zoomBy(1.16);
        else if (mode === 'zoom-out') viewer.zoomBy(0.86);
        else if (mode === 'reset') viewer.resetCamera();
      });
    });

    const slider = root.querySelector('[data-schem-layer-slider]');
    if (slider) {
      slider.addEventListener('input', () => {
        hidePopover();
        const y = Math.max(0, Math.min(compiled.height - 1, Number(slider.value) - 1));
        studioState.sliceY = y;
        viewer.setLayer(y);
        const lbl = root.querySelector('label[for="ss-schem-layer-range"]');
        if (lbl) lbl.textContent = `${t('Layer Y', 'Tầng Y')}: ${y + 1} / ${compiled.height}`;
        const layerTab = root.querySelector('[data-schem-bom="layer"]');
        if (layerTab) layerTab.textContent = `${t('Layer', 'Tầng')} ${y + 1}`;
        const allBtn = root.querySelector('[data-schem-layer-mode="all"]');
        if (allBtn) allBtn.classList.remove('is-selected');
        if (studioState.bomScope === 'layer') {
          const list = root.querySelector('[data-schem-bom-list]');
          if (list) list.innerHTML = renderMaterialRows(compiled, t, e);
        }
      });
    }

    root.querySelector('[data-schem-layer-mode="all"]')?.addEventListener('click', () => {
      studioState.sliceY = null;
      studioState.bomScope = 'all';
      redraw();
    });

    root.querySelectorAll('[data-schem-layer-step]').forEach(btn => {
      btn.addEventListener('click', () => {
        const delta = Number(btn.dataset.schemLayerStep) || 0;
        const cur = studioState.sliceY === null ? (delta > 0 ? 0 : compiled.height - 1) : studioState.sliceY + delta;
        studioState.sliceY = Math.max(0, Math.min(compiled.height - 1, cur));
        studioState.bomScope = 'layer';
        redraw();
      });
    });

    root.querySelectorAll('[data-schem-bom]').forEach(btn => {
      btn.addEventListener('click', () => {
        studioState.bomScope = btn.dataset.schemBom;
        if (studioState.bomScope === 'layer' && studioState.sliceY === null) {
          studioState.sliceY = 0;
        }
        redraw();
      });
    });

    root.querySelectorAll('[data-schem-export]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const fmt = btn.dataset.schemExport;
        btn.disabled = true;
        try {
          let blob;
          let ext;
          if (fmt === 'litematic') { blob = await engine.exportLitematicBlob(compiled); ext = 'litematic'; }
          else if (fmt === 'schem') { blob = await engine.exportSchemBlob(compiled); ext = 'schem'; }
          else { blob = await engine.exportStructureNbtBlob(compiled); ext = 'nbt'; }
          const filename = `sune_${compiled.slug}.${ext}`;
          triggerDownload(blob, filename);
          studioState.lastExport = `${filename} (${blob.size.toLocaleString()} bytes)`;
          api.toast(t(`Exported ${filename} (${blob.size.toLocaleString()} bytes).`, `Đã xuất file ${filename} (${blob.size.toLocaleString()} bytes).`));
          redraw();
        } catch {
          api.toast(t('Could not encode schematic file in this browser.', 'Không thể xuất file schematic trên trình duyệt này.'));
        } finally {
          btn.disabled = false;
        }
      });
    });

    root.querySelector('[data-schem-action="stage-server"]')?.addEventListener('click', () => {
      if (options.isDemo) {
        studioState.stagedSlug = compiled.slug;
        if (typeof options.onDemoStage === 'function') options.onDemoStage(compiled);
        api.toast(t(`Hanko stamped: sune_${compiled.slug}.schem dropped to server schematics/.`, `Đã đóng dấu Hanko: sune_${compiled.slug}.schem đã thả vào thư mục schematics/ của server.`));
        redraw();
      } else {
        const promptText = `Use Sune MCP tool stage_schematic to build "${compiled.title}" (${compiled.width}x${compiled.height}x${compiled.length}) on my server and drop .schem/.litematic/.nbt into the server directory.`;
        navigator.clipboard?.writeText(promptText).catch(() => {});
        api.toast(t('Copied MCP Architect prompt for your AI agent.', 'Đã sao chép lệnh MCP Architect cho AI của bạn.'));
      }
    });

    return () => {
      document.removeEventListener('keydown', onEsc);
      viewer.destroy();
    };
  }

  window.SuneSchematicStudio = { renderStudio, bindStudio };
}());

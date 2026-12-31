(function () {
  'use strict';

  const LITEMATICA_PATH = '%appdata%\\.minecraft\\schematics';

  const studioState = {
    presetId: 'sakura_cottage',
    themeOverride: null,
    viewMode: '3d',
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

  function checklistKey(slug, theme) {
    return `sune.schem.bom.${slug}.${theme || 'default'}`;
  }

  function readCheckedSet(slug, theme) {
    try {
      const raw = localStorage.getItem(checklistKey(slug, theme));
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed : []);
    } catch {
      return new Set();
    }
  }

  function writeCheckedSet(slug, theme, set) {
    try {
      localStorage.setItem(checklistKey(slug, theme), JSON.stringify([...set]));
    } catch {}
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

  function activeMaterialRows(compiled) {
    const useLayer = studioState.bomScope === 'layer' && studioState.sliceY !== null;
    return useLayer
      ? (compiled.layers[studioState.sliceY]?.materials || [])
      : compiled.materials;
  }

  function renderMaterialRows(compiled, activeTheme, t, e) {
    const rows = activeMaterialRows(compiled);
    if (!rows.length) {
      return `<p class="ss-schem-empty">${t('No blocks on this layer. Drag the Layer Y slider to another height.', 'Không có block ở tầng này. Kéo thanh Layer Y sang độ cao khác.')}</p>`;
    }
    const checked = readCheckedSet(compiled.slug, activeTheme);
    return rows.map(item => {
      const done = checked.has(item.blockId);
      return `
      <label class="ss-bom-row${done ? ' is-done' : ''}">
        <div class="ss-bom-main">
          <input class="ss-bom-check" type="checkbox" data-bom-check="${e(item.blockId)}" ${done ? 'checked' : ''} aria-label="${e(t(`Mark ${formatBlockName(item.blockId)} collected`, `Đánh dấu đã gom ${formatBlockName(item.blockId)}`))}">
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
      </label>
    `;
    }).join('');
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
    if (studioState.viewMode === '2d' && studioState.sliceY === null) {
      studioState.sliceY = 0;
    }

    const presetList = Object.values(engine.PRESETS);
    const themeList = Object.values(engine.THEMES);
    const activeTheme = studioState.themeOverride || blueprint.theme || 'sakura';
    const totalShulkers = Math.max(1, Math.ceil(compiled.totalBlocks / (64 * 27)));
    const isDemo = Boolean(options && options.isDemo);
    const is2D = studioState.viewMode === '2d';
    const activeLayerNum = studioState.sliceY === null ? compiled.height : studioState.sliceY + 1;
    const isSlicing = studioState.sliceY !== null;
    const atBottom = isSlicing && studioState.sliceY <= 0;
    const atTop = isSlicing && studioState.sliceY >= compiled.height - 1;

    const bomRows = activeMaterialRows(compiled);
    const checked = readCheckedSet(compiled.slug, activeTheme);
    const checkedCount = bomRows.filter(item => checked.has(item.blockId)).length;

    return `
      <div class="dash-page-head">
        <div>
          <p class="dash-description">${t('Parametric 3D architect for Minecraft. Preview megastructures in 3D, switch to 2D LEGO layer grids for zero-mod Survival building, check off farmed materials, and export real .litematic, .nbt, or .schem files.', 'Kiến trúc sư 3D tham số cho Minecraft. Xem trước công trình 3D, chuyển sang Sơ đồ 2D kiểu lắp LEGO để xây sinh tồn không cần mod, đánh dấu nguyên liệu đã farm và xuất file thật .litematic, .nbt hoặc .schem.')}</p>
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
            <div class="ss-schem-stage-tools">
              <div class="dash-tabs ss-view-mode-tabs" role="tablist" aria-label="${t('Preview mode', 'Chế độ xem bản vẽ')}">
                <button type="button" class="${!is2D ? 'is-active' : ''}" data-schem-view="3d" role="tab" aria-selected="${!is2D}">${t('3D View', 'Mô hình 3D')}</button>
                <button type="button" class="${is2D ? 'is-active' : ''}" data-schem-view="2d" role="tab" aria-selected="${is2D}">${t('2D Layer Grid', 'Sơ đồ 2D từng tầng')}</button>
              </div>
              <div class="ss-schem-meta-pills">
                <span class="badge">${compiled.width}×${compiled.height}×${compiled.length}</span>
                <span class="badge online">${compiled.totalBlocks.toLocaleString()} ${t('blocks', 'khối')}</span>
                <span class="badge">~${totalShulkers} ${t('Shulker', 'Shulker')}</span>
              </div>
            </div>
          </div>

          <div class="ss-schem-canvas-shell${is2D ? ' is-2d' : ''}">
            ${is2D
              ? `<div class="ss-schem-2d-scroll"><canvas class="ss-schem-canvas is-2d" width="760" height="460" tabindex="0" data-schem-canvas aria-label="${e(t(`Top-down 2D grid for Layer ${activeLayerNum}. Click any block cell to inspect details.`, `Sơ đồ lưới 2D nhìn từ trên xuống của Tầng ${activeLayerNum}. Ấn vào bất kỳ ô block nào để xem chi tiết.`))}"></canvas></div>`
              : `<canvas class="ss-schem-canvas" width="760" height="475" tabindex="0" data-schem-canvas aria-label="${e(t('Interactive 3D schematic preview. Drag to rotate, click any block to inspect, scroll to zoom, or use arrow keys.', 'Khung xem trước 3D tương tác. Kéo chuột để xoay, ấn vào block để xem thông tin, cuộn để phóng to hoặc dùng phím mũi tên.'))}"></canvas>`}
            <div class="ss-block-popover" data-schem-popover hidden role="dialog" aria-label="${t('Selected block details', 'Thông tin block đã chọn')}"></div>
            ${!is2D ? `<div class="ss-schem-camera-bar" role="toolbar" aria-label="${t('3D camera controls', 'Điều khiển góc nhìn 3D')}">
              <button type="button" class="button ghost" data-schem-cam="left" aria-label="${t('Rotate left', 'Xoay trái')}">↺</button>
              <button type="button" class="button ghost" data-schem-cam="right" aria-label="${t('Rotate right', 'Xoay phải')}">↻</button>
              <button type="button" class="button ghost" data-schem-cam="zoom-in" aria-label="${t('Zoom in', 'Phóng to')}">+</button>
              <button type="button" class="button ghost" data-schem-cam="zoom-out" aria-label="${t('Zoom out', 'Thu nhỏ')}">−</button>
              <button type="button" class="button ghost" data-schem-cam="reset">${t('Reset', 'Đặt lại')}</button>
            </div>` : `<div class="ss-schem-2d-legend"><span data-schem-2d-legend>${t(`Top-down LEGO guide · Layer ${activeLayerNum}/${compiled.height} · Faint squares mark the layer below`, `Sơ đồ đếm ô từ trên xuống · Tầng ${activeLayerNum}/${compiled.height} · Ô mờ là nền tầng dưới`)}</span></div>`}
          </div>

          <div class="ss-schem-controls-row">
            <div class="ss-schem-layer-box">
              <div class="ss-schem-layer-head">
                <label for="ss-schem-layer-range">${isSlicing ? `${t('Layer Y', 'Tầng Y')}: ${activeLayerNum} / ${compiled.height}` : `${t('View', 'Chế độ xem')}: ${t('Full 3D', 'Toàn bộ 3D')} (${compiled.height} ${t('layers', 'tầng')})`}</label>
                <div class="ss-schem-layer-btns">
                  ${!is2D ? `<button type="button" class="button secondary${!isSlicing ? ' is-selected' : ''}" data-schem-layer-mode="all">${t('Full 3D', 'Toàn khối')}</button>` : ''}
                  <button type="button" class="button secondary" data-schem-layer-step="-1" ${atBottom ? 'disabled' : ''} aria-label="${t('Previous layer', 'Tầng dưới')}">−1</button>
                  <button type="button" class="button secondary" data-schem-layer-step="1" ${atTop ? 'disabled' : ''} aria-label="${t('Next layer', 'Tầng trên')}">+1</button>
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
            <p class="ss-schem-sub">${t('Compiled locally in your browser (0 GPU cost). Drop .litematic into Litematica, or use 2D Layer Grid with zero mods.', 'Biên dịch trực tiếp ngay trên trình duyệt (0 phí GPU). Dùng .litematic với mod Litematica, hoặc bật Sơ đồ 2D nếu không cài mod.')}</p>
            <div class="ss-schem-export-grid">
              <button type="button" class="button primary" data-schem-export="litematic">${t('Download .litematic', 'Tải .litematic')}<small>Litematica</small></button>
              <button type="button" class="button secondary" data-schem-export="nbt">${t('Download .nbt', 'Tải .nbt')}<small>Create / Vanilla</small></button>
              <button type="button" class="button secondary" data-schem-export="schem">${t('Download .schem', 'Tải .schem')}<small>WorldEdit / FAWE</small></button>
            </div>
            <p class="ss-schem-export-status mono" data-schem-export-status role="status" ${studioState.lastExport ? '' : 'hidden'}>${e(studioState.lastExport || '')}</p>
            <div class="ss-schem-staged-note" data-schem-staged-note role="status" ${studioState.stagedSlug === compiled.slug ? '' : 'hidden'}>
              <strong>${t('Hanko Stamped · Ready on Server', 'Đã đóng dấu Hanko · Sẵn sàng trên Server')}</strong>
              <code class="mono">//schem load sune_${e(compiled.slug)} &amp;&amp; //paste</code>
            </div>

            <details class="ss-schem-howto" open>
              <summary>${t('Quick 3-step guide for Survival players', 'Hướng dẫn 3 bước cho người mới (Litematica)')}</summary>
              <ol class="ss-howto-steps">
                <li>${t('Download the .litematic file above (requires Fabric + MaLiLib + Litematica).', 'Bấm tải file .litematic ở trên (cần mod Fabric + MaLiLib + Litematica).')}</li>
                <li>
                  ${t('Copy this folder path, paste it into Windows File Explorer, and drop the file inside:', 'Sao chép đường dẫn này, dán vào thanh địa chỉ File Explorer rồi thả file vừa tải vào:')}
                  <div class="ss-howto-copy-row">
                    <code class="mono">${e(LITEMATICA_PATH)}</code>
                    <button type="button" class="button secondary ss-howto-copy-btn" data-schem-copy-path>${i('copy', 14)}<span>${t('Copy', 'Chép')}</span></button>
                  </div>
                </li>
                <li>${t('In Minecraft, press M -> Load Schematics, then use PageUp / PageDown to step layers without Alt-Tabbing.', 'Trong game nhấn phím M -> Load Schematics, dùng PageUp / PageDown để đổi từng tầng ngay trong game.')}</li>
              </ol>
              <p class="ss-howto-nomod">${t('No mods installed? Switch to 2D Layer Grid on the left to count blocks layer by layer like LEGO instructions.', 'Không muốn cài mod? Bấm sang tab Sơ đồ 2D từng tầng bên trái để đếm ô xây trực tiếp như sách lắp LEGO.')}</p>
            </details>

            <details class="ss-schem-howto ss-schem-agent-skill">
              <summary>${t('AI Agent Skill & MCP Prompts (Claude / Cursor / Codex)', 'Skill & MCP Prompts cho AI Agent (Claude / Cursor / Codex)')}</summary>
              <ul class="ss-skill-points">
                <li><strong>${t('Auto MCP Instructions:', 'Tự động gửi MCP Instructions:')}</strong> ${t('Sune sends core blueprint & mod allowlist rules automatically when your AI connects.', 'Sune tự động gửi luật kiến trúc và mod allowlist ngay khi AI kết nối MCP.')}</li>
                <li><strong>${t('MCP Prompts:', 'MCP Prompts:')}</strong> ${t('Invoke /sune_architect or /sune_showrunner in your MCP client to load full few-shot JSON templates.', 'Gọi /sune_architect hoặc /sune_showrunner trong MCP client để nạp mẫu JSON chuẩn.')}</li>
                <li><strong>${t('Portable SKILL.md:', 'File SKILL.md cài rời:')}</strong> ${t('Drop into .agents/skills/sune-minecraft-architect/ for local coding agents.', 'Đặt vào .agents/skills/sune-minecraft-architect/ cho agent hỗ trợ Skill.')}</li>
              </ul>
              <div class="ss-howto-copy-row">
                <a class="button secondary ss-howto-copy-btn" href="assets/skills/sune-minecraft-architect/SKILL.md" download="SKILL.md" data-schem-download-skill>${i('download', 14)}<span>${t('Download SKILL.md', 'Tải SKILL.md')}</span></a>
                <button type="button" class="button secondary ss-howto-copy-btn" data-schem-copy-skill>${i('copy', 14)}<span>${t('Copy Skill text', 'Chép nội dung Skill')}</span></button>
              </div>
            </details>
          </div>

          <div class="ss-schem-bom-block">
            <div class="ss-schem-bom-head">
              <div>
                <h3>${t('Survival Material List', 'Bảng Nguyên Liệu Sinh Tồn')}</h3>
                <div class="ss-bom-progress-row">
                  <p class="ss-bom-progress mono" data-bom-progress>${t(`Collected ${checkedCount} / ${bomRows.length} types`, `Đã gom ${checkedCount} / ${bomRows.length} loại`)}</p>
                  <button type="button" class="ss-bom-reset-link" data-bom-reset ${checkedCount > 0 ? '' : 'hidden'}>${t('Reset', 'Bỏ tick')}</button>
                </div>
              </div>
              <div class="dash-tabs" role="tablist">
                <button type="button" class="${studioState.bomScope === 'all' ? 'is-active' : ''}" data-schem-bom="all">${t('All', 'Toàn bộ')}</button>
                <button type="button" class="${studioState.bomScope === 'layer' ? 'is-active' : ''}" data-schem-bom="layer">${t('Layer', 'Tầng')} ${activeLayerNum}</button>
              </div>
            </div>
            <div class="ss-bom-list" data-schem-bom-list>
              ${renderMaterialRows(compiled, activeTheme, t, e)}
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
    let blueprint = getActiveBlueprint();
    let activeTheme = studioState.themeOverride || blueprint.theme || 'sakura';
    let compiled = engine.compile(blueprint);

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
      const showSliceAction = studioState.viewMode !== '2d';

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
          <span>X: ${voxel.x + 1} · Y: ${voxel.y + 1} (${t('Layer', 'Tầng')} ${voxel.y + 1}) · Z: ${voxel.z + 1}</span>
          ${countLine ? `<span>${e(voxel.role)} · ${e(countLine)}</span>` : `<span>${e(voxel.role)}</span>`}
        </div>
        ${showSliceAction ? `<button type="button" class="button secondary ss-block-pop-slice" data-pop-slice="${voxel.y}">
          ${t(`Inspect Layer ${voxel.y + 1} in 2D Grid`, `Mở Sơ đồ 2D Tầng ${voxel.y + 1}`)}
        </button>` : ''}
      `;
      popover.hidden = false;

      const pad = 12;
      const popW = popover.offsetWidth || 260;
      const popH = popover.offsetHeight || 136;
      const shell = canvas.closest('.ss-schem-canvas-shell');
      const shellW = (shell && shell.clientWidth) || hit.width || canvas.clientWidth || 640;
      const shellH = (shell && shell.clientHeight) || hit.height || canvas.clientHeight || 400;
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
          studioState.viewMode = '2d';
          studioState.sliceY = y;
          studioState.bomScope = 'layer';
          redraw();
        }
      });
    };

    const viewer = studioState.viewMode === '2d'
      ? viewerLib.mount2DBlueprint(canvas, compiled, {
        sliceY: studioState.sliceY ?? 0,
        onBlockClick: showPopover
      })
      : viewerLib.mount(canvas, compiled, {
        sliceY: studioState.sliceY,
        onBlockClick: showPopover
      });

    // Update layer, BOM, and theme controls strictly in-place to avoid page scroll jumps and camera resets.
    const syncBomUI = () => {
      const list = root.querySelector('[data-schem-bom-list]');
      const prevScroll = list ? list.scrollTop : 0;
      if (list) {
        list.innerHTML = renderMaterialRows(compiled, activeTheme, t, e);
        list.scrollTop = prevScroll;
        list.querySelectorAll('[data-bom-check]').forEach(box => {
          box.addEventListener('change', () => {
            const id = box.dataset.bomCheck;
            const set = readCheckedSet(compiled.slug, activeTheme);
            if (box.checked) set.add(id);
            else set.delete(id);
            writeCheckedSet(compiled.slug, activeTheme, set);
            syncBomUI();
          });
        });
      }
      const rows = activeMaterialRows(compiled);
      const checked = readCheckedSet(compiled.slug, activeTheme);
      const cnt = rows.filter(r => checked.has(r.blockId)).length;
      const prog = root.querySelector('[data-bom-progress]');
      if (prog) prog.textContent = t(`Collected ${cnt} / ${rows.length} types`, `Đã gom ${cnt} / ${rows.length} loại`);
      const resetBtn = root.querySelector('[data-bom-reset]');
      if (resetBtn) resetBtn.hidden = cnt === 0;
      root.querySelectorAll('[data-schem-bom]').forEach(btn => {
        btn.classList.toggle('is-active', btn.dataset.schemBom === studioState.bomScope);
      });
    };

    const syncLayerUI = () => {
      const isSlicing = studioState.sliceY !== null;
      const activeLayerNum = isSlicing ? studioState.sliceY + 1 : compiled.height;
      const slider = root.querySelector('[data-schem-layer-slider]');
      if (slider) {
        slider.max = String(compiled.height);
        slider.value = String(activeLayerNum);
      }
      const lbl = root.querySelector('label[for="ss-schem-layer-range"]');
      if (lbl) {
        lbl.textContent = isSlicing
          ? `${t('Layer Y', 'Tầng Y')}: ${activeLayerNum} / ${compiled.height}`
          : `${t('View', 'Chế độ xem')}: ${t('Full 3D', 'Toàn bộ 3D')} (${compiled.height} ${t('layers', 'tầng')})`;
      }
      const legend = root.querySelector('[data-schem-2d-legend]');
      if (legend) {
        legend.textContent = t(`Top-down LEGO guide · Layer ${activeLayerNum}/${compiled.height} · Faint squares mark the layer below`, `Sơ đồ đếm ô từ trên xuống · Tầng ${activeLayerNum}/${compiled.height} · Ô mờ là nền tầng dưới`);
      }
      const layerTab = root.querySelector('[data-schem-bom="layer"]');
      if (layerTab) layerTab.textContent = `${t('Layer', 'Tầng')} ${activeLayerNum}`;
      const allBtn = root.querySelector('[data-schem-layer-mode="all"]');
      if (allBtn) allBtn.classList.toggle('is-selected', !isSlicing);
      const prevBtn = root.querySelector('[data-schem-layer-step="-1"]');
      const nextBtn = root.querySelector('[data-schem-layer-step="1"]');
      if (prevBtn) prevBtn.disabled = isSlicing && studioState.sliceY <= 0;
      if (nextBtn) nextBtn.disabled = isSlicing && studioState.sliceY >= compiled.height - 1;
    };

    const applyLayerChange = nextY => {
      hidePopover();
      studioState.sliceY = nextY;
      viewer.setLayer(nextY);
      syncLayerUI();
      syncBomUI();
    };

    syncBomUI();

    const onKeyDown = ev => {
      if (ev.key === 'Escape' && popover && !popover.hidden) {
        hidePopover();
        viewer.clearSelection();
      }
    };
    document.addEventListener('keydown', onKeyDown);

    root.querySelector('[data-bom-reset]')?.addEventListener('click', () => {
      writeCheckedSet(compiled.slug, activeTheme, new Set());
      syncBomUI();
    });

    root.querySelector('[data-schem-copy-path]')?.addEventListener('click', () => {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(LITEMATICA_PATH).then(
          () => api.toast(t('Copied %appdata%\\.minecraft\\schematics path.', 'Đã sao chép đường dẫn %appdata%\\.minecraft\\schematics.')),
          () => api.toast(t('Path: %appdata%\\.minecraft\\schematics', 'Đường dẫn: %appdata%\\.minecraft\\schematics'))
        );
      } else {
        api.toast(t('Path: %appdata%\\.minecraft\\schematics', 'Đường dẫn: %appdata%\\.minecraft\\schematics'));
      }
    });

    root.querySelector('[data-schem-copy-skill]')?.addEventListener('click', async ev => {
      const btn = ev.currentTarget;
      btn.disabled = true;
      try {
        const res = await fetch('assets/skills/sune-minecraft-architect/SKILL.md');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const text = await res.text();
        let copied = false;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          try {
            await navigator.clipboard.writeText(text);
            copied = true;
          } catch { /* Fall back to textarea copy below. */ }
        }
        if (!copied) {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          try { copied = document.execCommand('copy'); } catch { copied = false; }
          ta.remove();
        }
        if (copied) {
          api.toast(t('Copied sune-minecraft-architect SKILL.md to clipboard.', 'Đã sao chép nội dung SKILL.md vào clipboard.'));
        } else {
          api.toast(t('Loaded SKILL.md; use Download SKILL.md button to save.', 'Đã tải SKILL.md; hãy dùng nút Tải SKILL.md để lưu.'));
        }
      } catch {
        api.toast(t('Could not load SKILL.md right now.', 'Không thể tải nội dung SKILL.md lúc này.'));
      } finally {
        btn.disabled = false;
      }
    });

    root.querySelectorAll('[data-schem-view]').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextMode = btn.dataset.schemView;
        if (nextMode === studioState.viewMode) return;
        studioState.viewMode = nextMode;
        if (nextMode === '2d') {
          if (studioState.sliceY === null) studioState.sliceY = 0;
          studioState.bomScope = 'layer';
        }
        redraw();
      });
    });

    root.querySelectorAll('[data-schem-preset]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.dataset.schemPreset === studioState.presetId) return;
        studioState.presetId = btn.dataset.schemPreset;
        studioState.themeOverride = null;
        studioState.sliceY = studioState.viewMode === '2d' ? 0 : null;
        studioState.bomScope = studioState.viewMode === '2d' ? 'layer' : 'all';
        studioState.lastExport = null;
        redraw();
      });
    });

    root.querySelectorAll('[data-schem-theme]').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextTheme = btn.dataset.schemTheme;
        studioState.themeOverride = nextTheme;
        studioState.lastExport = null;
        blueprint = getActiveBlueprint();
        activeTheme = nextTheme;
        compiled = engine.compile(blueprint);
        hidePopover();
        viewer.setCompiled(compiled);
        root.querySelectorAll('[data-schem-theme]').forEach(chip => {
          const isOn = chip.dataset.schemTheme === nextTheme;
          chip.classList.toggle('is-active', isOn);
          chip.setAttribute('aria-pressed', isOn ? 'true' : 'false');
        });
        const statusEl = root.querySelector('[data-schem-export-status]');
        if (statusEl) { statusEl.hidden = true; statusEl.textContent = ''; }
        syncBomUI();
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
        const y = Math.max(0, Math.min(compiled.height - 1, Number(slider.value) - 1));
        applyLayerChange(y);
      });
    }

    root.querySelector('[data-schem-layer-mode="all"]')?.addEventListener('click', () => {
      studioState.bomScope = 'all';
      applyLayerChange(null);
    });

    root.querySelectorAll('[data-schem-layer-step]').forEach(btn => {
      btn.addEventListener('click', () => {
        const delta = Number(btn.dataset.schemLayerStep) || 0;
        const cur = studioState.sliceY === null ? (delta > 0 ? 0 : compiled.height - 1) : studioState.sliceY + delta;
        const clamped = Math.max(0, Math.min(compiled.height - 1, cur));
        studioState.bomScope = 'layer';
        applyLayerChange(clamped);
      });
    });

    root.querySelectorAll('[data-schem-bom]').forEach(btn => {
      btn.addEventListener('click', () => {
        studioState.bomScope = btn.dataset.schemBom;
        if (studioState.bomScope === 'layer' && studioState.sliceY === null) {
          applyLayerChange(0);
          return;
        }
        syncBomUI();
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
          const statusEl = root.querySelector('[data-schem-export-status]');
          if (statusEl) {
            statusEl.textContent = studioState.lastExport;
            statusEl.hidden = false;
          }
          api.toast(t(`Exported ${filename} (${blob.size.toLocaleString()} bytes).`, `Đã xuất file ${filename} (${blob.size.toLocaleString()} bytes).`));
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
        const noteEl = root.querySelector('[data-schem-staged-note]');
        if (noteEl) noteEl.hidden = false;
        api.toast(t(`Hanko stamped: sune_${compiled.slug}.schem dropped to server schematics/.`, `Đã đóng dấu Hanko: sune_${compiled.slug}.schem đã thả vào thư mục schematics/ của server.`));
      } else {
        const promptText = `Use Sune MCP tool stage_schematic to build "${compiled.title}" (${compiled.width}x${compiled.height}x${compiled.length}) on my server and drop .schem/.litematic/.nbt into the server directory.`;
        navigator.clipboard?.writeText(promptText).catch(() => {});
        api.toast(t('Copied MCP Architect prompt for your AI agent.', 'Đã sao chép lệnh MCP Architect cho AI của bạn.'));
      }
    });

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      viewer.destroy();
    };
  }

  window.SuneSchematicStudio = { renderStudio, bindStudio };
}());

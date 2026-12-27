(function () {
  'use strict';

  const WAYPOINTS = [
    { selector: '#hero-top', short: 'Y:64', dim: 'DIM: OVERWORLD', coords: 'X:0 Y:64 Z:0', dark: true },
    { selector: '#end-journey', short: 'END', dim: 'DIM: THE END', coords: 'X:402 Y:38 Z:-816', dark: true },
    { selector: '#console-feature', short: 'Y:48', dim: 'DIM: COMMAND DECK', coords: 'X:402 Y:48 Z:-816', dark: false },
    { selector: '#architecture', short: 'Y:24', dim: 'DIM: REDSTONE NET', coords: 'X:402 Y:24 Z:-816', dark: false },
    { selector: '#setup', short: 'Y:64', dim: 'DIM: CONNECT GATE', coords: 'X:0 Y:64 Z:128', dark: false }
  ];

  window.SuneScrollConsole = {
    bind(root, state, api, options = {}) {
      const section = root.querySelector('#console-feature');
      const rail = root.querySelector('[data-f3-rail]');
      const reduced = matchMedia('(prefers-reduced-motion: reduce)');
      const compact = matchMedia('(max-width: 900px)');
      let disposed = false;

      // ---------- 1. Dimension F3 Waypoint HUD ----------
      const shortLabel = rail?.querySelector('[data-f3-short]');
      const dimLabel = rail?.querySelector('[data-f3-dim]');
      const coordsLabel = rail?.querySelector('[data-f3-coords]');
      const waypointButtons = rail ? [...rail.querySelectorAll('[data-f3-target]')] : [];
      let activeWaypointIndex = 0;

      function applyWaypoint(index) {
        if (!rail) return;
        const clamped = Math.max(0, Math.min(WAYPOINTS.length - 1, index));
        activeWaypointIndex = clamped;
        const wp = WAYPOINTS[clamped];
        if (shortLabel) shortLabel.textContent = wp.short;
        if (dimLabel) dimLabel.textContent = wp.dim;
        if (coordsLabel) coordsLabel.textContent = wp.coords;
        rail.classList.toggle('is-over-dark', wp.dark);
        waypointButtons.forEach((btn, idx) => {
          const active = idx === clamped;
          btn.classList.toggle('is-active', active);
          if (active) btn.setAttribute('aria-current', 'location');
          else btn.removeAttribute('aria-current');
        });
      }

      function detectWaypoint() {
        if (!rail || disposed) return;
        const probeY = innerHeight * 0.36;
        // If End Portal is actively pinned on screen, keep THE END active.
        const portalTrigger = window.ScrollTrigger?.getById('sune-end-journey');
        if (portalTrigger && portalTrigger.isActive && portalTrigger.progress < 0.96) {
          applyWaypoint(1);
          return;
        }
        let chosen = 0;
        WAYPOINTS.forEach((wp, idx) => {
          const el = root.querySelector(wp.selector);
          if (!el) return;
          const rect = el.getBoundingClientRect();
          if (rect.top <= probeY) chosen = idx;
        });
        applyWaypoint(chosen);
      }

      function jumpTo(selector) {
        if (disposed) return;
        const behavior = reduced.matches ? 'instant' : 'smooth';
        if (selector === '#hero-top') {
          window.scrollTo({ top: 0, behavior });
          return;
        }
        const portalTrigger = window.ScrollTrigger?.getById('sune-end-journey');
        if (portalTrigger && ['#console-feature', '#architecture', '#setup'].includes(selector) && window.scrollY < portalTrigger.end) {
          window.scrollTo({ top: portalTrigger.end + 4, behavior: 'instant' });
          window.ScrollTrigger?.update();
        }
        const consoleTrigger = window.ScrollTrigger?.getById('sune-console-type');
        if (consoleTrigger && ['#architecture', '#setup'].includes(selector) && window.scrollY < consoleTrigger.end) {
          window.scrollTo({ top: consoleTrigger.end + 4, behavior: 'instant' });
          window.ScrollTrigger?.update();
        }
        const target = root.querySelector(selector);
        if (target) {
          const top = Math.max(0, window.scrollY + target.getBoundingClientRect().top - 78);
          window.scrollTo({ top, behavior: 'instant' });
          window.ScrollTrigger?.update();
          detectWaypoint();
        }
      }

      const onRailClick = (event) => {
        const btn = event.target.closest('[data-f3-target]');
        if (!btn) return;
        jumpTo(btn.dataset.f3Target);
      };
      rail?.addEventListener('click', onRailClick);

      let waypointRaf = 0;
      const onScrollWaypoint = () => {
        if (waypointRaf || disposed) return;
        waypointRaf = requestAnimationFrame(() => {
          waypointRaf = 0;
          detectWaypoint();
        });
      };
      window.addEventListener('scroll', onScrollWaypoint, { passive: true });
      window.addEventListener('resize', onScrollWaypoint, { passive: true });
      detectWaypoint();

      // ---------- 2. Scroll-Scrubbed Living Command Stage ----------
      const pinBox = section?.querySelector('[data-chronicle-pin]');
      const panel = section?.querySelector('[data-console-panel]');
      const rows = panel ? [...panel.querySelectorAll('[data-console-line]')] : [];
      const texts = rows.map(row => row.querySelector('.console-original')?.textContent || '');
      const outputs = rows.map(row => row.querySelector('.console-typed'));
      const statusPill = section?.querySelector('[data-console-progress]');
      const meterBar = section?.querySelector('[data-console-bar]');
      const theater = section?.querySelector('[data-theater-stage]');
      const theaterSky = section?.querySelector('[data-theater-sky]');
      const theaterTime = section?.querySelector('[data-theater-time]');
      const theaterCaption = section?.querySelector('[data-theater-caption]');
      const theaterStamp = section?.querySelector('[data-theater-stamp]');
      const theaterBadge = section?.querySelector('[data-theater-badge]');
      const theaterStatus = section?.querySelector('[data-theater-status]');
      const beatSteps = section ? [...section.querySelectorAll('[data-beat-step]')] : [];
      const approveBtn = section?.querySelector('[data-deck-approve]');
      const rejectBtn = section?.querySelector('[data-deck-reject]');
      const resetBtn = section?.querySelector('[data-deck-reset]');

      const hasConsole = !!(section && pinBox && panel && rows.length);
      let context = null;
      let timeline = null;
      let manualTween = null;
      let configuration = '';
      let manualOverride = null; // null = scroll driven, 'approved' | 'reset' | 'sandbox'
      let lastBeat = null;
      let lastManual = null;
      const cursor = { progress: options.initialApproved ? 1 : 0.64 };

      const clamp01 = (v) => Math.max(0, Math.min(1, v));

      function paintSky(p) {
        if (!theaterSky || manualOverride === 'sandbox') return;
        const night = clamp01((p - 0.56) / 0.28);
        theaterSky.style.setProperty('--world-night-o', night.toFixed(3));
        theaterSky.dataset.scene = night >= 0.72 ? 'night' : 'day';
      }

      function applyTheaterBeat(beat, fromManual) {
        if (!theater || manualOverride === 'sandbox') return;
        if (lastBeat === beat && lastManual === fromManual) return;
        lastBeat = beat;
        lastManual = fromManual;
        const beatStr = String(beat);
        if (theater.dataset.beat !== beatStr) theater.dataset.beat = beatStr;
        const stamped = beat >= 3;
        theaterStamp?.classList.toggle('is-stamped', stamped);
        if (theaterTime) {
          theaterTime.textContent = beat === 1
            ? 'TIME: 1000 · DAY'
            : beat === 2
              ? 'TIME: 12100 · GATE HOLD'
              : 'TIME: 13000 · NIGHT';
        }
        if (theaterCaption) {
          theaterCaption.textContent = beat === 1
            ? api.t('* Reading live TPS and active explorers in Boreal Survival before any command runs.', '* Đang đọc TPS và danh sách người chơi trực tuyến tại Boreal Survival trước khi chạy lệnh.')
            : beat === 2
              ? api.t('* I proposed /time set night! Scroll further or stamp Approve to confirm.', '* Mình vừa đề xuất /time set night! Cuộn tiếp hoặc bấm Phê duyệt để đóng dấu xác nhận.')
              : api.t('* Approved! Boreal sky is starry night now, and every tool call is in the audit log.', '* Đã duyệt và thực thi! Bầu trời Boreal chuyển sang đêm sao, toàn bộ lệnh đã ghi nhật ký.');
        }
        if (theaterBadge) {
          theaterBadge.textContent = stamped ? api.t('STAMPED', 'ĐÃ DUYỆT') : api.t('WAITING', 'CHỜ DUYỆT');
        }
        if (theaterStatus) {
          theaterStatus.textContent = stamped
            ? api.t('Executed in Boreal Survival · Set time to 13000.', 'Đã thực thi trong Boreal Survival · Chuyển giờ sang 13000.')
            : '';
        }
        beatSteps.forEach((stepEl, idx) => {
          const stepNum = idx + 1;
          stepEl.classList.toggle('is-done', stepNum < beat);
          stepEl.classList.toggle('is-active', stepNum === beat);
        });
        if (approveBtn) approveBtn.hidden = stamped;
        if (rejectBtn) rejectBtn.hidden = stamped;
        if (resetBtn) resetBtn.hidden = !stamped && !fromManual;
        section?.dispatchEvent(new CustomEvent('sune:deck-beat', { detail: { beat, stamped } }));
      }

      function paintProgress(p) {
        if (!hasConsole || manualOverride === 'sandbox') return;
        const clamped = clamp01(p);
        const total = rows.length;
        const lineFloat = clamped * total;

        rows.forEach((row, index) => {
          const fraction = clamp01(lineFloat - index);
          const fullText = texts[index];
          const count = fraction >= 0.92
            ? fullText.length
            : Math.min(fullText.length, Math.floor((fraction / 0.92) * fullText.length));
          const nextText = fullText.slice(0, count);
          if (outputs[index] && outputs[index].textContent !== nextText) {
            outputs[index].textContent = nextText;
          }
          const visible = fraction > 0.01;
          row.style.opacity = visible ? '1' : '0.14';
          row.classList.toggle('is-visible', visible);
          row.classList.toggle('is-typing', fraction > 0.01 && fraction < 0.92);
        });

        const completedLines = Math.min(total, Math.ceil(lineFloat - 0.08));
        if (statusPill) statusPill.textContent = `${Math.max(0, completedLines)} / ${total} ${api.t('lines', 'dòng')}`;
        if (meterBar) meterBar.style.transform = `scaleX(${Math.max(0.03, clamped)})`;

        paintSky(clamped);
        const beat = clamped < 0.34 ? 1 : clamped < 0.69 ? 2 : 3;
        applyTheaterBeat(beat, manualOverride === 'approved');
      }

      function applyStaticFallback(approved) {
        if (!hasConsole) return;
        panel.classList.remove('console-scroll-ready');
        const visibleCount = approved ? rows.length : 6;
        rows.forEach((row, idx) => {
          const shown = idx < visibleCount;
          row.style.opacity = shown ? '1' : '0.28';
          row.classList.toggle('is-visible', shown);
          row.classList.remove('is-typing');
          if (outputs[idx]) outputs[idx].textContent = '';
        });
        if (statusPill) statusPill.textContent = `${visibleCount} / ${rows.length} ${api.t('lines', 'dòng')}`;
        if (meterBar) meterBar.style.transform = `scaleX(${visibleCount / rows.length})`;
        lastBeat = null;
        paintSky(approved ? 1 : 0.54);
        applyTheaterBeat(approved ? 3 : 2, approved);
      }

      function build() {
        if (!hasConsole || disposed) return;
        const isConsoleTab = pinBox.dataset.activeTab === 'console';
        const desktop = !compact.matches;
        const motionAllowed = !!(window.gsap && window.ScrollTrigger && !reduced.matches && !state.livingMotion?.paused && desktop && isConsoleTab);
        const fits = pinBox.offsetHeight > 0 && pinBox.offsetHeight <= innerHeight - 68;
        const nextConfig = [motionAllowed, fits, isConsoleTab].join(':');
        if (configuration === nextConfig) return;
        configuration = nextConfig;

        manualTween?.kill(); manualTween = null;
        context?.revert(); context = null; timeline = null;
        lastBeat = null;

        if (!motionAllowed) {
          applyStaticFallback(manualOverride === 'approved' || !!options.initialApproved);
          window.ScrollTrigger?.refresh();
          return;
        }

        panel.classList.add('console-scroll-ready');
        cursor.progress = manualOverride === 'approved' ? 1 : 0.06;
        paintProgress(cursor.progress);

        context = gsap.context(() => {
          timeline = gsap.fromTo(cursor,
            { progress: 0.06 },
            {
              progress: 1,
              duration: 1,
              ease: 'none',
              onUpdate: () => {
                if (manualOverride === 'approved') {
                  paintProgress(1);
                  return;
                }
                paintProgress(cursor.progress);
              },
              scrollTrigger: {
                id: 'sune-console-type',
                trigger: pinBox,
                start: fits ? 'top 64px' : 'top 76%',
                end: fits ? () => `+=${Math.round(innerHeight * 1.45)}` : 'bottom 42%',
                pin: fits ? pinBox : false,
                scrub: 0.2,
                refreshPriority: 1,
                anticipatePin: 1,
                onUpdate: (self) => {
                  if (manualOverride === 'approved' && self.progress >= 0.72) manualOverride = null;
                },
                onRefresh: (self) => {
                  const p = manualOverride === 'approved' ? 1 : 0.06 + self.progress * 0.94;
                  paintProgress(p);
                },
                onLeave: (self) => {
                  self.getTween()?.progress(1);
                  self.animation?.progress(1);
                  paintProgress(1);
                },
                onLeaveBack: (self) => {
                  if (manualOverride !== 'approved') {
                    self.getTween()?.progress(1);
                    self.animation?.progress(0);
                    paintProgress(0.06);
                  }
                }
              }
            }
          );
        }, section);

        window.ScrollTrigger.refresh();
        const initialP = manualOverride === 'approved' ? 1 : 0.06 + (timeline.scrollTrigger?.progress || 0) * 0.94;
        paintProgress(initialP);
      }

      // ---------- 3. Phase 2: Shoji Curtain Split, Redstone Conduit & Voxel Horizon ----------
      const shoji = root.querySelector('[data-shoji-divider]');
      const shojiLeft = shoji?.querySelector('[data-shoji-left]');
      const shojiRight = shoji?.querySelector('[data-shoji-right]');
      const shojiCore = shoji?.querySelector('[data-shoji-core]');
      const redstone = root.querySelector('[data-redstone-conduit]');
      const redstoneWire = redstone?.querySelector('[data-redstone-wire]');
      const redstonePips = redstone ? [...redstone.querySelectorAll('[data-redstone-pip]')] : [];
      const redstoneNodes = redstone ? [...redstone.querySelectorAll('[data-redstone-node]')] : [];
      const voxel = root.querySelector('[data-voxel-divider]');
      const voxelBack = voxel?.querySelector('[data-voxel-back]');
      const configWin = root.querySelector('[data-config-window]');
      const REDSTONE_STOPS = [0.06, 0.34, 0.62, 0.88];
      let phase2Context = null;
      let phase2Config = '';
      let setupReplayTween = null;
      let setupReplayActive = false;

      function paintRedstone(power) {
        if (!redstone) return;
        const p = clamp01(power);
        if (redstoneWire) redstoneWire.style.setProperty('--redstone-p', p.toFixed(4));
        REDSTONE_STOPS.forEach((threshold, idx) => {
          const lit = p >= threshold;
          redstonePips[idx]?.classList.toggle('is-powered', lit);
          redstoneNodes[idx]?.classList.toggle('is-powered', lit);
        });
      }

      function buildPhase2() {
        if (disposed) return;
        const desktop = !compact.matches;
        const motionAllowed = !!(window.gsap && window.ScrollTrigger && !reduced.matches && !state.livingMotion?.paused && desktop);
        const nextConfig = String(motionAllowed);
        if (phase2Config === nextConfig) return;
        phase2Config = nextConfig;

        phase2Context?.revert();
        phase2Context = null;

        if (!motionAllowed) {
          shoji?.classList.remove('shoji-scrub-ready');
          paintRedstone(1);
          return;
        }

        shoji?.classList.add('shoji-scrub-ready');
        const signal = { power: 0 };
        paintRedstone(0);

        phase2Context = gsap.context(() => {
          if (shoji && shojiLeft && shojiRight) {
            const shojiTl = gsap.timeline({
              defaults: { ease: 'none' },
              scrollTrigger: {
                id: 'sune-shoji-split',
                trigger: shoji,
                start: 'top 86%',
                end: 'center 34%',
                scrub: 0.25,
                onLeave: (self) => { self.getTween()?.progress(1); self.animation?.progress(1); },
                onLeaveBack: (self) => { self.getTween()?.progress(1); self.animation?.progress(0); }
              }
            });
            shojiTl.fromTo(shojiLeft, { xPercent: 0 }, { xPercent: -84, duration: 1 }, 0)
              .fromTo(shojiRight, { xPercent: 0 }, { xPercent: 84, duration: 1 }, 0);
            if (shojiCore) {
              shojiTl.fromTo(shojiCore, { y: 18, opacity: 0.25, scale: 0.96 }, { y: 0, opacity: 1, scale: 1, duration: 0.85 }, 0.15);
            }
          }

          if (redstone) {
            gsap.fromTo(signal,
              { power: 0 },
              {
                power: 1,
                duration: 1,
                ease: 'none',
                onUpdate: () => paintRedstone(signal.power),
                scrollTrigger: {
                  id: 'sune-redstone-trace',
                  trigger: redstone,
                  start: 'top 82%',
                  end: 'center 38%',
                  scrub: 0.2,
                  onRefresh: (self) => paintRedstone(self.progress),
                  onLeave: (self) => { self.getTween()?.progress(1); self.animation?.progress(1); paintRedstone(1); },
                  onLeaveBack: (self) => { self.getTween()?.progress(1); self.animation?.progress(0); paintRedstone(0); }
                }
              }
            );
          }

          if (voxel && voxelBack) {
            gsap.fromTo(voxelBack,
              { y: 16 },
              {
                y: -4,
                duration: 1,
                ease: 'none',
                scrollTrigger: {
                  id: 'sune-voxel-horizon',
                  trigger: voxel,
                  start: 'top bottom',
                  end: 'bottom top',
                  scrub: 0.25
                }
              }
            );
          }

          if (configWin) {
            const codeCursor = { progress: 0.08 };
            gsap.fromTo(codeCursor,
              { progress: 0.08 },
              {
                progress: 1,
                duration: 1,
                ease: 'none',
                onUpdate: () => {
                  if (!setupReplayActive) paintSetupCode(codeCursor.progress);
                },
                scrollTrigger: {
                  id: 'sune-setup-type',
                  trigger: configWin,
                  start: 'top 86%',
                  end: 'center 44%',
                  scrub: 0.2,
                  onRefresh: (self) => {
                    if (!setupReplayActive) paintSetupCode(0.08 + self.progress * 0.92);
                  },
                  onLeave: (self) => {
                    self.getTween()?.progress(1);
                    self.animation?.progress(1);
                    if (!setupReplayActive) paintSetupCode(1);
                  },
                  onLeaveBack: (self) => {
                    self.getTween()?.progress(1);
                    self.animation?.progress(0);
                    if (!setupReplayActive) paintSetupCode(0.08);
                  }
                }
              }
            );
          }
        }, root);

        window.ScrollTrigger.refresh();
        const rsTrigger = window.ScrollTrigger.getById('sune-redstone-trace');
        if (rsTrigger) paintRedstone(rsTrigger.progress);
        const cfgTrigger = window.ScrollTrigger.getById('sune-setup-type');
        if (cfgTrigger) paintSetupCode(0.08 + cfgTrigger.progress * 0.92);
      }

      // ---------- 4. Phase 3: Scroll-Typed Setup Config & In-Place Host Switch ----------
      function paintSetupCode(p) {
        if (!configWin) return;
        const codeRows = [...configWin.querySelectorAll('[data-config-line]')];
        if (!codeRows.length) return;
        const clamped = clamp01(p);
        const total = codeRows.length;
        const lineFloat = clamped * total;
        codeRows.forEach((row, index) => {
          const orig = row.querySelector('.code-original')?.textContent || '';
          const typed = row.querySelector('.code-typed');
          const fraction = clamp01(lineFloat - index);
          const count = fraction >= 0.92
            ? orig.length
            : Math.min(orig.length, Math.floor((fraction / 0.92) * orig.length));
          const nextText = orig.slice(0, count);
          if (typed && typed.textContent !== nextText) typed.textContent = nextText;
          row.classList.toggle('is-typing', fraction > 0.01 && fraction < 0.92);
          row.style.opacity = fraction > 0.01 ? '1' : '0.2';
        });
      }

      function syncSetupStatic() {
        if (!configWin) return;
        configWin.classList.remove('config-scroll-ready');
        configWin.querySelectorAll('[data-config-line]').forEach((row) => {
          row.style.opacity = '1';
          row.classList.remove('is-typing');
          const typed = row.querySelector('.code-typed');
          if (typed) typed.textContent = '';
        });
      }

      function replaySetupCode() {
        if (!configWin || disposed) return;
        const motionActive = configWin.classList.contains('config-scroll-ready') && window.gsap && !reduced.matches && !state.livingMotion?.paused;
        setupReplayTween?.kill();
        setupReplayTween = null;
        if (!motionActive) {
          syncSetupStatic();
          return;
        }
        setupReplayActive = true;
        const replayCursor = { progress: 0 };
        paintSetupCode(0);
        setupReplayTween = gsap.to(replayCursor, {
          progress: 1,
          duration: 0.22,
          ease: 'power2.out',
          onUpdate: () => paintSetupCode(replayCursor.progress),
          onComplete: () => {
            paintSetupCode(1);
            setupReplayActive = false;
            setupReplayTween = null;
          }
        });
      }

      function rebuildAll() {
        build();
        const desktop = !compact.matches;
        const phase2Motion = !!(window.gsap && window.ScrollTrigger && !reduced.matches && !state.livingMotion?.paused && desktop);
        if (configWin) {
          if (phase2Motion) configWin.classList.add('config-scroll-ready');
          else syncSetupStatic();
        }
        buildPhase2();
      }

      function enterSandbox() {
        manualOverride = 'sandbox';
        manualTween?.kill();
        manualTween = null;
        panel?.classList.remove('console-scroll-ready');
        theaterSky?.style.removeProperty('--world-night-o');
      }

      function setApproved(approved) {
        if (!hasConsole || disposed || manualOverride === 'sandbox') return;
        manualOverride = approved ? 'approved' : null;
        const motionActive = panel.classList.contains('console-scroll-ready') && window.gsap && !reduced.matches;
        if (!motionActive) {
          applyStaticFallback(approved);
          return;
        }
        manualTween?.kill();
        const target = approved ? 1 : 0.42;
        manualTween = gsap.to(cursor, {
          progress: target,
          duration: 0.55,
          ease: 'power2.out',
          onUpdate: () => paintProgress(cursor.progress)
        });
      }

      const onPortalVisibility = () => {
        if (disposed) return;
        detectWaypoint();
      };

      window.addEventListener('sune:motionchange', rebuildAll);
      window.addEventListener('sune:portalvisibility', onPortalVisibility);
      window.addEventListener('resize', rebuildAll);
      reduced.addEventListener('change', rebuildAll);
      compact.addEventListener('change', rebuildAll);
      rebuildAll();
      Promise.resolve(document.fonts?.ready).then(() => { if (!disposed) rebuildAll(); });

      return {
        enterSandbox,
        setApproved,
        replaySetupCode,
        jumpTo,
        cleanup() {
          disposed = true;
          cancelAnimationFrame(waypointRaf);
          manualTween?.kill();
          setupReplayTween?.kill();
          context?.revert();
          phase2Context?.revert();
          rail?.removeEventListener('click', onRailClick);
          window.removeEventListener('scroll', onScrollWaypoint);
          window.removeEventListener('resize', onScrollWaypoint);
          window.removeEventListener('sune:motionchange', rebuildAll);
          window.removeEventListener('sune:portalvisibility', onPortalVisibility);
          window.removeEventListener('resize', rebuildAll);
          reduced.removeEventListener('change', rebuildAll);
          compact.removeEventListener('change', rebuildAll);
        }
      };
    }
  };
})();

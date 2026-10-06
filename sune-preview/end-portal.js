(function () {
  'use strict';
  const blocks = () => Array.from({ length: 12 }, (_, n) => `<span class="end-frame-block end-block-${n}"><i></i></span>`).join('');
  const grid = () => `<svg class="end-data-grid" viewBox="0 0 1000 600" preserveAspectRatio="none">${Array.from({ length: 17 }, (_, n) => {
    const vertical = n < 11, coordinate = vertical ? n * 100 : (n - 11) * 120;
    return `<path data-axis="${vertical ? 'v' : 'h'}" data-coordinate="${coordinate}" d="${vertical ? `M${coordinate} 0 Q${coordinate} 300 ${coordinate} 600` : `M0 ${coordinate} Q500 ${coordinate} 1000 ${coordinate}`}"/>`;
  }).join('')}</svg>`;
  const fragments = () => Array.from({ length: 18 }, (_, n) => {
    const angle = n * 2.39996, radius = .3 + (n % 4) * .05;
    const x = Math.cos(angle) * radius, y = Math.sin(angle) * radius;
    return `<span class="end-fragment" data-x="${x}" data-y="${y}" style="left:${50 + x * 100}%;top:${50 + y * 100}%"></span>`;
  }).join('');
  const dividerVoxels = () => Array.from({ length: 72 }, (_, n) => {
    const column = n % 24, row = Math.floor(n / 24);
    if ((row === 1 && column % 4 === 1) || (row === 2 && column % 3 !== 0)) return '';
    return `<span class="end-voxel ${column >= 12 ? 'end-voxel-wide' : ''}" data-voxel-row="${row}" style="--voxel-col:${column};--voxel-row:${row}"></span>`;
  }).join('');

  window.SuneEndPortal = {
    // TODO: Replace with final Minecraft End Portal asset. Null uses procedural placeholders.
    // Change these URLs (or pass overrides to bind); the animation API stays unchanged.
    assets: { portalFrameTexture: null, portalSurfaceTexture: null, particleTexture: null, portalNoiseTexture: null },
    render(state, api, destination) {
      const t = api.t;
      return `<div class="end-divider" aria-hidden="true"><div class="end-divider-lip"></div><div class="end-voxel-field">${dividerVoxels()}</div></div>
        <section id="end-journey" class="end-journey" aria-labelledby="end-title">
          <div class="end-stage">
            <div class="end-scene">
              <div class="end-stage-grid" aria-hidden="true">${grid()}</div>
              <h2 id="end-title" aria-label="Sune">${[...'Sune'].map((letter, index) => `<span class="end-letter" data-letter="${index}" aria-hidden="true">${letter}</span>`).join('')}</h2>
              <div class="end-fragments" aria-hidden="true">${fragments()}</div>
              <div class="end-gate-position" aria-hidden="true"><div class="end-gate"><div class="end-portal-core"><canvas class="end-core-stars"></canvas><div class="end-surface-texture"></div></div>${blocks()}</div></div>
              <canvas class="end-tunnel" aria-hidden="true"></canvas>
              <div class="end-noise" aria-hidden="true"></div>
              <div class="end-journey-footer"><span class="end-scroll-cue">${api.icon('chevron',18)}${t('Scroll into The End','Cuộn để bước vào The End')}</span><a class="end-skip" href="#sune-after-portal">${t('Skip journey','Bỏ qua chuyển cảnh')}${api.icon('arrow',16)}</a></div>
            </div>
            <div class="end-destination">${destination}</div>
          </div>
        </section>`;
    },
    bind(root, state, assetOverrides = {}) {
      const section = root.querySelector('#end-journey');
      if (!section) return () => {};
      const stage = section.querySelector('.end-stage'), scene = section.querySelector('.end-scene');
      const destination = section.querySelector('.end-destination'), divider = root.querySelector('.end-divider');
      const gate = section.querySelector('.end-gate'), surface = section.querySelector('.end-portal-core');
      const letters = [...section.querySelectorAll('.end-letter')], fragments = [...section.querySelectorAll('.end-fragment')];
      const tunnel = section.querySelector('.end-tunnel'), core = section.querySelector('.end-core-stars');
      const reduced = matchMedia('(prefers-reduced-motion: reduce)'), mobile = matchMedia('(max-width: 600px)');
      const tablet = matchMedia('(max-width: 1024px)');
      const assets = { ...this.assets, ...assetOverrides };
      let context, timeline, configuration, disposed = false, width = 1, height = 1, refreshFrame;
      let resizeProgress = null, resizeTimer;
      const camera = { progress: 0 };
      // Three deterministic depth groups. Canvas avoids dozens of animated DOM stars.
      const stars = Array.from({ length: 144 }, (_, index) => {
        const n = index + 1, layer = index % 3;
        return { x: Math.sin(n * 127.1) * .95, y: Math.cos(n * 311.7) * .95,
          z: ((n * 37) % 149) / 149, layer, speed: [.4, .8, 1.5][layer], size: [1, 1.5, 2.2][layer] };
      });
      const sprite = assets.particleTexture ? new Image() : null;
      function texture(element, url) {
        if (url) { element.style.backgroundImage = `url(${JSON.stringify(url)})`; element.classList.add('end-has-texture'); }
      }
      section.querySelectorAll('.end-frame-block').forEach(block => texture(block, assets.portalFrameTexture));
      texture(section.querySelector('.end-surface-texture'), assets.portalSurfaceTexture);
      texture(section.querySelector('.end-noise'), assets.portalNoiseTexture);
      function paint(canvas, full) {
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const w = full ? width : 384, h = full ? height : 384, dpr = Math.min(devicePixelRatio || 1, 1.5);
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
          canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#04090c'; ctx.fillRect(0, 0, w, h);
        const p = camera.progress, count = mobile.matches ? 60 : tablet.matches ? 96 : stars.length;
        stars.slice(0, count).forEach((star, index) => {
          const travel = full ? Math.max(0, p - .72) * 2.6 : p * .28;
          const depth = ((star.z - travel * star.speed) % 1 + 1) % 1;
          const zoom = .2 + 1 / (.32 + depth * 2.5);
          const suction = full ? 1 : 1 - Math.max(0, p - .4) * .55;
          const x = w / 2 + star.x * w * .42 * zoom * suction;
          const y = h / 2 + star.y * h * .42 * zoom * suction;
          const size = star.size * (full ? Math.min(3, zoom) : 1);
          ctx.globalAlpha = .16 + (1 - depth) * .7;
          ctx.fillStyle = ['#b9ded1', '#7eabb8', '#719384', '#a2a0c0'][index % 4];
          if (sprite?.complete && sprite.naturalWidth) ctx.drawImage(sprite, x, y, size * 3, size * 3);
          else ctx.fillRect(Math.round(x), Math.round(y), size, size);
        });
        ctx.globalAlpha = 1;
      }
      function draw() {
        if (disposed || document.hidden) return;
        if (camera.progress < .82) paint(core, false);
        if (camera.progress >= .7 && camera.progress < 1) paint(tunnel, true);
      }
      function measure() { width = scene.clientWidth; height = scene.clientHeight; draw(); }
      function revealDestination(visible) {
        if (destination.inert === !visible) return;
        destination.inert = !visible;
        // The existing workflow must not autoplay behind the opaque cinematic overlay.
        window.dispatchEvent(new Event('sune:portalvisibility'));
      }
      function sync() {
        if (resizeProgress !== null && timeline && Math.abs(timeline.progress() - resizeProgress) > .000001) {
          timeline.progress(resizeProgress); return;
        }
        const p = timeline?.progress() || 0;
        camera.progress = p;
        section.dataset.endPhase = p < .12 ? 'divider' : p < .25 ? 'anticipation' : p < .42 ? 'materialization' : p < .66 ? 'consumption' : p < .78 ? 'suction' : p < .88 ? 'void' : p < .94 ? 'through' : 'exit';
        revealDestination(p >= .995);
        scene.inert = p >= .995;
        draw();
      }
      function bend(paths, tl, start, duration) {
        paths.forEach(path => {
          const n = Number(path.dataset.coordinate), vertical = path.dataset.axis === 'v';
          tl.to(path, { attr: { d: vertical ? `M${n} 0 Q500 300 ${n} 600` : `M0 ${n} Q500 300 1000 ${n}` }, duration }, start);
        });
      }
      // Cover the viewport diagonal with the INNER opening, not just the outside frame.
      const coverScale = () => Math.hypot(width, height) * 1.18 / (gate.offsetWidth * .6);
      function build() {
        const next = [reduced.matches, !!state.livingMotion?.paused, mobile.matches, tablet.matches].join(':');
        if (next === configuration || disposed) return;
        const previousTrigger = timeline?.scrollTrigger;
        const restoreProgress = resizeProgress ?? (previousTrigger?.isActive ? timeline.progress() : null);
        configuration = next;
        context?.revert(); timeline = null;
        section.classList.remove('end-motion-ready', 'end-is-near');
        scene.inert = false; revealDestination(true); camera.progress = 0;
        section.dataset.endPhase = 'static';
        measure();
        if (!window.gsap || !window.ScrollTrigger || reduced.matches || state.livingMotion?.paused) {
          if (restoreProgress !== null) root.querySelector('#sune-after-portal')?.scrollIntoView({ block: 'start', behavior: 'instant' });
          window.ScrollTrigger?.refresh();
          return;
        }
        gsap.registerPlugin(ScrollTrigger);
        section.classList.add('end-motion-ready');
        measure(); revealDestination(false);
        context = gsap.context(() => {
          const dividerTimeline = gsap.timeline({ defaults: { ease: 'none' }, scrollTrigger: {
            trigger: divider, start: 'top bottom', end: 'bottom top', scrub: 1
          }});
          // The hero edge breaks into voxel tiles, drops, then contracts toward the gate.
          dividerTimeline.to(divider.querySelector('.end-divider-lip'), { scaleY: 0, duration: .3 }, .08);
          divider.querySelectorAll('.end-voxel').forEach((voxel, index) => {
            const row = Number(voxel.dataset.voxelRow);
            dividerTimeline.to(voxel, {
              y: () => divider.offsetHeight * (.27 + row * .06),
              rotation: index % 2 ? 8 : -8, duration: .3, ease: 'power1.in'
            }, .08 + row * .07).to(voxel, {
              x: () => (divider.clientWidth / 2 - voxel.offsetLeft - voxel.offsetWidth / 2) * .8,
              y: () => divider.offsetHeight * .85 - voxel.offsetTop,
              scale: .06, opacity: 0, rotation: 0, duration: .38, ease: 'power2.in'
            }, .4 + row * .055);
          });
          gsap.set(gate, { scale: .025, rotationX: mobile.matches ? 8 : 24, opacity: 0 });
          gsap.set(tunnel, { autoAlpha: 0 });
          gsap.set(destination, { autoAlpha: 0, scale: .82, transformOrigin: '50% 0%' });
          timeline = gsap.timeline({ defaults: { ease: 'none' }, onUpdate: sync, scrollTrigger: {
            id: 'sune-end-journey', trigger: stage, pin: true, start: 'top top',
            end: () => `+=${height * (mobile.matches ? 2.8 : tablet.matches ? 3.5 : 4)}`,
            scrub: 1, anticipatePin: 1, invalidateOnRefresh: true,
            onRefresh: self => { measure(); self.animation?.progress(resizeProgress ?? self.progress); sync(); },
            onToggle: self => section.classList.toggle('end-is-near', self.isActive),
            onLeave: self => { self.animation.progress(1); sync(); },
            onLeaveBack: self => { self.animation.progress(0); sync(); }
          }});
          // A / B: distorted snow data grid → a quiet, giant wordmark → portal seed.
          bend(section.querySelectorAll('.end-stage-grid path'), timeline, 0, .12);
          timeline.fromTo(letters, { opacity: .3, y: 24 }, { opacity: 1, y: 0, duration: .12 }, 0)
            .to(gate, { opacity: 1, duration: .06 }, .19)
            // C: twelve voxel frame blocks materialize; the square remains recognizable.
            .to(gate, { scale: .6, rotationX: 0, duration: .17, ease: 'power2.inOut' }, .25)
            .to(gate, { scale: 1.35, duration: .2, ease: 'power2.in' }, .42)
            .to(surface, { scale: 1.025, duration: .2 }, .42)
            .to(section.querySelector('.end-scroll-cue'), { opacity: 0, duration: .1 }, .35);
          // D: letters stay in front of the gate. Tension, then accelerating inward
          // travel, makes the word enter the opening instead of being covered by it.
          letters.forEach((letter, index) => {
            const central = index === 1 || index === 2, start = central ? .39 : .44;
            const duration = central ? .13 : .15;
            const towardOpening = () => {
              const title = section.querySelector('#end-title');
              return title.offsetWidth / 2 - letter.offsetLeft - letter.offsetWidth / 2;
            };
            timeline.to(letter, {
              x: () => towardOpening() * .16, y: 0, scaleX: 1.06, scaleY: .92,
              skewX: mobile.matches ? 0 : index < 2 ? -6 : 6,
              duration: .07, ease: 'power1.in'
            }, start).to(letter, {
              x: towardOpening, y: 0, scaleX: .015, scaleY: .06, skewX: 0,
              duration, ease: 'power3.in'
            }, start + .07).to(letter, {
              opacity: 0, duration: .035, ease: 'power1.in'
            }, start + .07 + duration - .035);
          });
          timeline.to(section.querySelector('.end-stage-grid'), { scale: .18, opacity: 0, duration: .32, ease: 'power2.in' }, .36);
          fragments.forEach((fragment, index) => timeline.to(fragment, {
            x: () => -Number(fragment.dataset.x) * width, y: () => -Number(fragment.dataset.y) * height,
            scale: .02, rotation: index % 2 ? 35 : -35, opacity: 0, duration: .3, ease: 'power2.in'
          }, .36 + (index % 3) * .025));
          // E / F: the frame passes outside ALL viewport corners before the void takes over.
          timeline.to(gate, { scale: coverScale, duration: .12, ease: 'power3.in' }, .66)
            .to(tunnel, { autoAlpha: 1, duration: .025 }, .78)
            .to(gate, { opacity: 0, duration: .025 }, .805)
            // G: brief parallax star travel, no vortex or spinning ring.
            // H: the real ecosystem / benefits / workflow emerge in their existing theme.
            .to(destination, { autoAlpha: 1, scale: 1, duration: .06, ease: 'power2.out' }, .94)
            .to(scene, { backgroundColor: 'rgba(6,13,18,0)', duration: .025 }, .94)
            .to(tunnel, { autoAlpha: 0, duration: .045 }, .945)
            .to(scene, { autoAlpha: 0, duration: .03 }, .97);
          const ecosystem = destination.querySelector('.ecosystem-inner');
          const benefits = destination.querySelector('.value-summary-inner');
          if (ecosystem) timeline.fromTo(ecosystem, { y: 12, opacity: .35 }, { y: 0, opacity: 1, duration: .035 }, .95);
          if (benefits) timeline.fromTo(benefits, { y: 18, opacity: .4 }, { y: 0, opacity: 1, duration: .035 }, .96);
          const header = root.querySelector('.public-header');
          if (header) timeline.to(header, { autoAlpha: 0, y: -16, duration: .08 }, .62)
            .to(header, { autoAlpha: 1, y: 0, duration: .04 }, .96);
          timeline.to({}, { duration: .01 }, .99);
        }, section);
        ScrollTrigger.refresh();
        if (restoreProgress !== null) {
          const trigger = timeline.scrollTrigger;
          window.scrollTo({ top: trigger.start + (trigger.end - trigger.start) * restoreProgress, behavior: 'instant' });
        }
        // Render restored native scroll immediately, without waiting for numeric scrub.
        timeline.progress(restoreProgress ?? timeline.scrollTrigger.progress); sync();
      }
      function refresh() {
        if (disposed) return;
        cancelAnimationFrame(refreshFrame);
        refreshFrame = requestAnimationFrame(() => { if (!disposed) { measure(); window.ScrollTrigger?.refresh(); } });
      }
      const resize = new ResizeObserver(measure); resize.observe(scene);
      // Other existing motion modules also refresh on breakpoint changes. Save before
      // those refreshes, then restore after their pin/scroll caches have settled.
      function resized() {
        if (resizeProgress === null && timeline?.scrollTrigger.isActive) resizeProgress = timeline.scrollTrigger.progress;
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          if (disposed || resizeProgress === null || !timeline) { resizeProgress = null; return; }
          const p = resizeProgress, trigger = timeline.scrollTrigger;
          resizeProgress = null;
          ScrollTrigger.refresh();
          window.scrollTo({ top: trigger.start + (trigger.end - trigger.start) * p, behavior: 'instant' });
          ScrollTrigger.update(); timeline.progress(p); sync();
        }, 280);
      }
      const skip = section.querySelector('.end-skip');
      function go(event) {
        event.preventDefault();
        const target = root.querySelector('#sune-after-portal'), trigger = timeline?.scrollTrigger;
        if (trigger) {
          window.scrollTo({ top: trigger.end, behavior: 'instant' }); ScrollTrigger.update();
          trigger.getTween()?.progress(1); timeline.progress(1); sync();
        }
        else target?.scrollIntoView({ behavior: 'instant', block: 'start' });
        target?.focus({ preventScroll: true });
      }
      const restore = () => {
        if (!disposed && timeline) { ScrollTrigger.refresh(); timeline.progress(timeline.scrollTrigger.progress); sync(); }
      };
      if (sprite) { sprite.onload = refresh; sprite.src = assets.particleTexture; }
      skip.addEventListener('click', go);
      window.addEventListener('sune:motionchange', build);
      window.addEventListener('pageshow', restore);
      window.addEventListener('resize', resized, true);
      reduced.addEventListener('change', build); mobile.addEventListener('change', build); tablet.addEventListener('change', build);
      document.addEventListener('visibilitychange', draw);
      document.fonts?.ready.then(refresh);
      build();
      return () => {
        disposed = true; context?.revert(); resize.disconnect(); cancelAnimationFrame(refreshFrame); clearTimeout(resizeTimer);
        destination.inert = false; scene.inert = false;
        if (sprite) sprite.onload = null;
        skip.removeEventListener('click', go);
        window.removeEventListener('sune:motionchange', build); window.removeEventListener('pageshow', restore);
        window.removeEventListener('resize', resized, true);
        reduced.removeEventListener('change', build); mobile.removeEventListener('change', build); tablet.removeEventListener('change', build);
        document.removeEventListener('visibilitychange', draw);
      };
    }
  };
})();

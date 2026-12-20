(function () {
  'use strict';
  const blocks = () => Array.from({ length: 12 }, (_, n) => `<span class="end-frame-block end-block-${n}" data-eye-index="${n}"><i></i></span>`).join('');
  const grid = () => `<svg class="end-data-grid" viewBox="0 0 1000 600" preserveAspectRatio="none">${Array.from({ length: 17 }, (_, n) => {
    const vertical = n < 11, coordinate = vertical ? n * 100 : (n - 11) * 120;
    return `<path data-axis="${vertical ? 'v' : 'h'}" data-coordinate="${coordinate}" d="${vertical ? `M${coordinate} 0 Q${coordinate} 300 ${coordinate} 600` : `M0 ${coordinate} Q500 ${coordinate} 1000 ${coordinate}`}"/>`;
  }).join('')}</svg>`;
  const fragments = () => Array.from({ length: 18 }, (_, n) => {
    const angle = n * 2.39996, radius = .3 + (n % 4) * .05;
    const x = Math.cos(angle) * radius, y = Math.sin(angle) * radius;
    return `<span class="end-fragment" data-x="${x}" data-y="${y}" style="left:${50 + x * 100}%;top:${50 + y * 100}%"></span>`;
  }).join('');

  window.SuneEndPortal = {
    assets: { portalArtwork: 'assets/sune/portal/End_Portal_29.webp', portalFrameTexture: null, portalSurfaceTexture: null, particleTexture: null, portalNoiseTexture: null },
    render(state, api, destination) {
      const t = api.t;
      return `<div class="end-divider" aria-hidden="true">${grid()}<div class="end-divider-origin"></div></div>
        <section id="end-journey" class="end-journey" aria-labelledby="end-title">
          <div class="end-stage">
            <div class="end-scene">
              <div class="end-stage-grid" aria-hidden="true">${grid()}</div>
              <div class="end-f3-hud" aria-hidden="true">
                <span class="end-f3-coords">DIM: OVERWORLD -> THE END // X:402 Y:38 Z:-816</span>
                <span class="end-f3-eyes" data-end-eyes><span class="end-f3-dot"></span><span>EYES: 12 / 12</span></span>
              </div>
              <h2 id="end-title" aria-label="Sune">${[...'Sune'].map((letter, index) => `<span class="end-letter" data-letter="${index}" aria-hidden="true">${letter}</span>`).join('')}</h2>
              <div class="end-fragments" aria-hidden="true">${fragments()}</div>
              <div class="end-gate-position" aria-hidden="true"><div class="end-gate"><div class="end-portal-core"><canvas class="end-core-stars"></canvas><div class="end-surface-texture"></div></div><img class="end-portal-art" src="${this.assets.portalArtwork}" width="669" height="669" alt="" decoding="async">${blocks()}</div></div>
              <canvas class="end-tunnel" aria-hidden="true"></canvas>
              <div class="end-noise" aria-hidden="true"></div>
              <div class="end-journey-footer"><span class="end-scroll-cue">${api.icon('chevron',18)}${t('Scroll to ignite the End Portal','Cuộn để thắp sáng End Portal')}</span><a class="end-skip" href="#sune-after-portal">${t('Enter Command Deck','Bước vào Command Deck')}</a></div>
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
      const frameBlocks = [...section.querySelectorAll('.end-frame-block')];
      const eyesCounter = section.querySelector('[data-end-eyes] span:last-child');
      const tunnel = section.querySelector('.end-tunnel'), core = section.querySelector('.end-core-stars');
      const reduced = matchMedia('(prefers-reduced-motion: reduce)'), mobile = matchMedia('(max-width: 600px)');
      const tablet = matchMedia('(max-width: 1024px)');
      const assets = { ...this.assets, ...assetOverrides };
      let context, timeline, configuration, disposed = false, width = 1, height = 1, refreshFrame;
      let resizeProgress = null, resizeTimer;
      const camera = { progress: 0 };

      const stars = Array.from({ length: 144 }, (_, index) => {
        const n = index + 1, layer = index % 3;
        return { x: Math.sin(n * 127.1) * .95, y: Math.cos(n * 311.7) * .95,
          z: ((n * 37) % 149) / 149, layer, speed: [.45, .85, 1.55][layer], size: [1.2, 1.8, 2.4][layer] };
      });
      const sprite = assets.particleTexture ? new Image() : null;
      function texture(element, url) {
        if (url) { element.style.backgroundImage = `url(${JSON.stringify(url)})`; element.classList.add('end-has-texture'); }
      }
      frameBlocks.forEach(block => texture(block, assets.portalFrameTexture));
      texture(section.querySelector('.end-surface-texture'), assets.portalSurfaceTexture);
      texture(section.querySelector('.end-noise'), assets.portalNoiseTexture);
      const portalArt = gate.querySelector('.end-portal-art');
      const artworkLoaded = () => { gate.classList.toggle('end-has-artwork', portalArt.naturalWidth > 0); };
      const artworkFailed = () => gate.classList.remove('end-has-artwork');
      portalArt.addEventListener('load', artworkLoaded); portalArt.addEventListener('error', artworkFailed);
      if (portalArt.getAttribute('src') !== assets.portalArtwork) portalArt.src = assets.portalArtwork || '';
      if (portalArt.complete) artworkLoaded();

      function updateEyes(litCount) {
        const clamped = Math.max(0, Math.min(12, litCount));
        frameBlocks.forEach((block, idx) => block.classList.toggle('is-lit', idx < clamped));
        if (eyesCounter) eyesCounter.textContent = clamped >= 12 ? 'EYES: 12 / 12 IGNITED' : `EYES: ${clamped} / 12`;
      }

      function paint(canvas, full) {
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const w = full ? width : 384, h = full ? height : 384, dpr = Math.min(devicePixelRatio || 1, 1.5);
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
          canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#03080C'; ctx.fillRect(0, 0, w, h);
        const p = camera.progress, count = mobile.matches ? 64 : tablet.matches ? 96 : stars.length;
        stars.slice(0, count).forEach((star, index) => {
          const travel = full ? Math.max(0, p - .68) * 2.8 : p * .32;
          const depth = ((star.z - travel * star.speed) % 1 + 1) % 1;
          const zoom = .22 + 1 / (.32 + depth * 2.4);
          const suction = full ? 1 : 1 - Math.max(0, p - .38) * .55;
          const x = w / 2 + star.x * w * .42 * zoom * suction;
          const y = h / 2 + star.y * h * .42 * zoom * suction;
          const size = star.size * (full ? Math.min(3.2, zoom) : 1);
          ctx.globalAlpha = .2 + (1 - depth) * .72;
          ctx.fillStyle = ['#4ADE80', '#7AE7FF', '#A7F3D0', '#C4B5FD'][index % 4];
          if (sprite?.complete && sprite.naturalWidth) ctx.drawImage(sprite, x, y, size * 3, size * 3);
          else ctx.fillRect(Math.round(x), Math.round(y), Math.ceil(size), Math.ceil(size));
        });
        ctx.globalAlpha = 1;
      }

      function draw() {
        if (disposed || document.hidden) return;
        if (camera.progress < .82) paint(core, false);
        if (camera.progress >= .66 && camera.progress < 1) paint(tunnel, true);
      }

      function measure() { width = scene.clientWidth; height = scene.clientHeight; draw(); }
      function revealDestination(visible) {
        if (destination.inert === !visible) return;
        destination.inert = !visible;
        window.dispatchEvent(new Event('sune:portalvisibility'));
      }

      function sync() {
        if (resizeProgress !== null && timeline && Math.abs(timeline.progress() - resizeProgress) > .000001) {
          timeline.progress(resizeProgress); return;
        }
        const p = timeline?.progress() || 0;
        camera.progress = p;
        // Phase 1 (0..38%): sequentially ignite all 12 Eyes of Ender.
        const litEyes = p <= .06 ? 0 : p >= .40 ? 12 : Math.round(((p - .06) / .34) * 12);
        updateEyes(litEyes);
        section.dataset.endPhase = p < .12 ? 'divider' : p < .40 ? 'ignition' : p < .68 ? 'void-pull' : p < .88 ? 'warp' : 'exit';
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
        updateEyes(12);
        measure();
        // On mobile, reduced motion, or paused motion, render a crisp single-screen static 12-eye portal so users enter the Command Deck immediately.
        if (!window.gsap || !window.ScrollTrigger || reduced.matches || state.livingMotion?.paused || mobile.matches) {
          if (restoreProgress !== null) root.querySelector('#sune-after-portal')?.scrollIntoView({ block: 'start', behavior: 'instant' });
          window.ScrollTrigger?.refresh();
          return;
        }
        gsap.registerPlugin(ScrollTrigger);
        section.classList.add('end-motion-ready');
        measure(); revealDestination(false);
        context = gsap.context(() => {
          const dividerTimeline = gsap.timeline({ defaults: { ease: 'none' }, scrollTrigger: {
            trigger: divider, start: 'top bottom', end: 'bottom top', scrub: 0.2
          }});
          bend(divider.querySelectorAll('path'), dividerTimeline, 0, 1);
          dividerTimeline.to(divider.querySelector('.end-divider-origin'), { scale: .12, opacity: 0, duration: .5 }, .5);
          gsap.set(gate, { scale: .35, rotationX: 28, opacity: 0 });
          gsap.set(tunnel, { autoAlpha: 0 });
          gsap.set(destination, { autoAlpha: 0, scale: .92, transformOrigin: '50% 0%' });
          timeline = gsap.timeline({ defaults: { ease: 'none' }, onUpdate: sync, scrollTrigger: {
            id: 'sune-end-journey', trigger: stage, pin: true, start: 'top top', refreshPriority: 2,
            end: () => `+=${height * (tablet.matches ? 2.6 : 3.2)}`,
            scrub: 0.18, anticipatePin: 1, invalidateOnRefresh: true,
            onRefresh: self => { measure(); self.animation?.progress(resizeProgress ?? self.progress); sync(); },
            onToggle: self => section.classList.toggle('end-is-near', self.isActive),
            onLeave: self => { self.getTween()?.progress(1); self.animation.progress(1); sync(); },
            onLeaveBack: self => { self.getTween()?.progress(1); self.animation.progress(0); sync(); }
          }});

          bend(section.querySelectorAll('.end-stage-grid path'), timeline, 0, .15);
          timeline.fromTo(letters, { opacity: .35, y: 20 }, { opacity: 1, y: 0, duration: .12 }, 0)
            .to(gate, { opacity: 1, scale: .75, rotationX: 16, duration: .22, ease: 'power2.out' }, .06)
            .to(gate, { scale: 1.25, rotationX: 0, duration: .24, ease: 'power2.inOut' }, .32)
            .to(surface, { scale: 1.04, duration: .24 }, .32)
            .to(section.querySelector('.end-scroll-cue'), { opacity: 0, duration: .1 }, .30);

          letters.forEach((letter, index) => {
            const central = index === 1 || index === 2, start = central ? .36 : .41, duration = central ? .13 : .15;
            const towardOpening = () => {
              const title = section.querySelector('#end-title');
              return title.offsetWidth / 2 - letter.offsetLeft - letter.offsetWidth / 2;
            };
            timeline.to(letter, { x: () => towardOpening() * .16, scaleX: 1.05, scaleY: .92, duration: .07, ease: 'power1.in' }, start)
              .to(letter, { x: towardOpening, scaleX: .02, scaleY: .06, duration, ease: 'power3.in' }, start + .07)
              .to(letter, { opacity: 0, duration: .035, ease: 'power1.in' }, start + .07 + duration - .035);
          });

          timeline.to(section.querySelector('.end-stage-grid'), { scale: .2, opacity: 0, duration: .3, ease: 'power2.in' }, .34);
          fragments.forEach((fragment, index) => timeline.to(fragment, {
            x: () => -Number(fragment.dataset.x) * width, y: () => -Number(fragment.dataset.y) * height,
            scale: .02, rotation: index % 2 ? 35 : -35, opacity: 0, duration: .28, ease: 'power2.in'
          }, .34 + (index % 3) * .025));

          timeline.to(gate, { scale: coverScale, duration: .14, ease: 'power3.in' }, .62)
            .to(tunnel, { autoAlpha: 1, duration: .03 }, .74)
            .to(gate, { opacity: 0, duration: .03 }, .77)
            .to(destination, { autoAlpha: 1, scale: 1, duration: .08, ease: 'power2.out' }, .91)
            .to(scene, { backgroundColor: 'rgba(5,11,17,0)', duration: .03 }, .91)
            .to(tunnel, { autoAlpha: 0, duration: .05 }, .92)
            .to(scene, { autoAlpha: 0, duration: .03 }, .96);

          const header = root.querySelector('.public-header');
          if (header) timeline.to(header, { autoAlpha: 0, y: -14, duration: .08 }, .58)
            .to(header, { autoAlpha: 1, y: 0, duration: .04 }, .95);
          timeline.to({}, { duration: .01 }, .99);
        }, section);
        ScrollTrigger.refresh();
        if (restoreProgress !== null) {
          const trigger = timeline.scrollTrigger;
          window.scrollTo({ top: trigger.start + (trigger.end - trigger.start) * restoreProgress, behavior: 'instant' });
        }
        timeline.progress(restoreProgress ?? timeline.scrollTrigger.progress); sync();
      }

      function refresh() {
        if (disposed) return;
        cancelAnimationFrame(refreshFrame);
        refreshFrame = requestAnimationFrame(() => { if (!disposed) { measure(); window.ScrollTrigger?.refresh(); } });
      }
      const resize = new ResizeObserver(measure); resize.observe(scene);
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
        portalArt.removeEventListener('load', artworkLoaded); portalArt.removeEventListener('error', artworkFailed);
        skip.removeEventListener('click', go);
        window.removeEventListener('sune:motionchange', build); window.removeEventListener('pageshow', restore);
        window.removeEventListener('resize', resized, true);
        reduced.removeEventListener('change', build); mobile.removeEventListener('change', build); tablet.removeEventListener('change', build);
        document.removeEventListener('visibilitychange', draw);
      };
    }
  };
})();

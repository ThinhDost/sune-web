(function () {
  'use strict';
  // Original CSS/canvas scenery inspired by Minecraft's End Portal. No game textures are shipped.
  const blocks = () => Array.from({ length: 12 }, (_, n) => `<span class="end-frame-block end-block-${n}" aria-hidden="true"><i></i></span>`).join('');
  window.SuneEndPortal = {
    render(state, api) {
      const t = api.t;
      return `<div class="end-divider" aria-hidden="true"><div class="end-divider-rift"></div><div class="end-divider-stones"><span></span><span></span><span class="end-divider-eye"></span><span></span><span></span></div></div>
        <section id="end-journey" class="end-journey" aria-labelledby="end-title">
          <div class="end-stage">
            <div class="end-stage-grid" aria-hidden="true"></div>
            <div class="end-intro"><p class="end-eyebrow">${t('A NEW DIMENSION','MỘT CHIỀU KHÔNG GIAN MỚI')}</p><h2 id="end-title">Sune<span>.</span></h2><p class="end-intro-copy">${t('Your next world starts here.','Thế giới tiếp theo bắt đầu tại đây.')}</p></div>
            <div class="end-gate-position" aria-hidden="true"><div class="end-gate"><div class="end-portal-core"><canvas class="end-core-stars"></canvas></div>${blocks()}</div></div>
            <canvas class="end-tunnel" aria-hidden="true"></canvas>
            <div class="end-exit-position" aria-hidden="true"><div class="end-exit-frame">${blocks()}</div></div>
            <div class="end-arrival"><p class="end-eyebrow">${t('ON THE OTHER SIDE','Ở PHÍA BÊN KIA')}</p><p class="end-arrival-title">${t('Your world.<br>Closer than ever.','Thế giới của bạn.<br>Gần hơn bao giờ hết.')}</p><p>${t('One connection. All your Minecraft tools.','Một kết nối. Mọi công cụ Minecraft của bạn.')}</p></div>
            <div class="end-journey-footer"><span class="end-scroll-cue">${api.icon('chevron',18)}${t('Scroll into The End','Cuộn để bước vào The End')}</span><a class="end-skip" href="#sune-after-portal">${t('Skip journey','Bỏ qua chuyển cảnh')}${api.icon('arrow',16)}</a></div>
          </div>
        </section>`;
    },
    bind(root, state) {
      const section = root.querySelector('#end-journey');
      if (!section) return () => {};
      const stage = section.querySelector('.end-stage');
      const gate = section.querySelector('.end-gate');
      const exit = section.querySelector('.end-exit-frame');
      const intro = section.querySelector('.end-intro');
      const arrival = section.querySelector('.end-arrival');
      const tunnel = section.querySelector('.end-tunnel');
      const core = section.querySelector('.end-core-stars');
      const reduced = matchMedia('(prefers-reduced-motion: reduce)');
      let context, configuration, disposed = false, camera = { travel: 0 }, width = 1, height = 1;
      // Deterministic scenery avoids generating a different field on theme/route renders.
      const stars = Array.from({ length: 210 }, (_, index) => {
        const n = index + 1;
        return { x: Math.sin(n * 127.1) * .95, y: Math.cos(n * 311.7) * .95, z: ((n * 37) % 211) / 211, size: 1 + n % 3 };
      });
      function paint(canvas, travel, full) {
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const w = full ? width : 320, h = full ? height : 320;
        const dpr = Math.min(devicePixelRatio || 1, 1.5);
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
          canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#071519'; ctx.fillRect(0, 0, w, h);
        const warp = full ? Math.sin(Math.PI * Math.min(1, travel)) : 0;
        stars.forEach((star, index) => {
          const depth = ((star.z - travel * .72) % 1 + 1) % 1;
          const zoom = .15 + 1 / (.28 + depth * 2.2);
          const x = w / 2 + star.x * w * .4 * zoom, y = h / 2 + star.y * h * .4 * zoom;
          const length = 1 + warp * 46 * (1 - depth);
          ctx.globalAlpha = .3 + (1 - depth) * .65;
          ctx.strokeStyle = ctx.fillStyle = ['#b9ded1','#7bb5aa','#4b7e89','#dee4b0'][index % 4];
          if (full && length > 3) {
            ctx.lineWidth = star.size * .65;
            ctx.beginPath();ctx.moveTo(x, y);ctx.lineTo(x + (x - w / 2) / w * length, y + (y - h / 2) / h * length);ctx.stroke();
          } else ctx.fillRect(Math.round(x), Math.round(y), star.size, star.size);
        });
        ctx.globalAlpha = 1;
      }
      const draw = () => {
        if (disposed || document.hidden) return;
        paint(tunnel, camera.travel, true);
        // The gate's star texture stays crisp and pixelated while its frame scales.
        paint(core, camera.travel * .4, false);
      };
      function measure() {
        width = Math.min(stage.clientWidth, 2000); height = stage.clientHeight;
        draw();
      }
      function build() {
        const next = [reduced.matches, !!state.livingMotion?.paused].join(':');
        if (next === configuration || disposed) return;
        configuration = next;
        context?.revert();
        section.classList.remove('end-motion-ready');
        section.dataset.endPhase = 'static';
        camera.travel = 0;
        measure();
        if (!window.gsap || !window.ScrollTrigger || reduced.matches || state.livingMotion?.paused) {
          window.ScrollTrigger?.refresh();
          return;
        }
        section.classList.add('end-motion-ready');
        context = gsap.context(() => {
          gsap.set(gate, { scale: .045, rotationX: 32, rotation: -12, opacity: 0 });
          gsap.set([tunnel, exit, arrival], { autoAlpha: 0 });
          const timeline = gsap.timeline({ defaults: { ease: 'none' }, scrollTrigger: {
            id: 'sune-end-journey', trigger: section, start: 'top top', end: 'bottom bottom', scrub: .65,
            invalidateOnRefresh: true,
            onUpdate: trigger => {
              const p = trigger.progress;
              section.dataset.endPhase = p < .18 ? 'opening' : p < .48 ? 'entering' : p < .7 ? 'inside' : 'exiting';
            }
          }});
          timeline.to(gate, { opacity: 1, duration: .08 }, .06)
            .to(gate, { scale: 1, rotationX: 0, rotation: 0, duration: .28, ease: 'power2.in' }, .08)
            .to(intro, { scale: .3, opacity: 0, duration: .22, ease: 'power2.in' }, .18)
            .to(section.querySelector('.end-scroll-cue'), { opacity: 0, duration: .1 }, .2)
            .to(gate, { scale: () => Math.max(stage.clientWidth, stage.clientHeight) / gate.offsetWidth * 1.9, duration: .24, ease: 'power2.in' }, .36)
            .to(tunnel, { autoAlpha: 1, duration: .14 }, .4)
            .to(gate, { opacity: 0, duration: .08 }, .54)
            .to(camera, { travel: 1, duration: .6, onUpdate: draw }, .28)
            .fromTo(exit, { scale: .22, autoAlpha: 0 }, { scale: 1, autoAlpha: 1, duration: .12, ease: 'power2.in' }, .66)
            .to(exit, { scale: () => Math.max(stage.clientWidth, stage.clientHeight) / exit.offsetWidth * 2, duration: .2, ease: 'power2.in' }, .78)
            .to(tunnel, { autoAlpha: 0, duration: .17 }, .75)
            .to(exit, { autoAlpha: 0, duration: .07 }, .91)
            .fromTo(arrival, { scale: .85, y: 20 }, { scale: 1, y: 0, autoAlpha: 1, duration: .15, ease: 'power2.out' }, .84)
            .to({}, { duration: .01 }, .99);
          const header = root.querySelector('.public-header');
          if (header) timeline.to(header, { autoAlpha: 0, y: -16, duration: .08 }, .4)
            .to(header, { autoAlpha: 1, y: 0, duration: .08 }, .9);
        }, section);
        ScrollTrigger.refresh();
      }
      const resize = new ResizeObserver(measure);
      resize.observe(stage);
      const skip = section.querySelector('.end-skip');
      const go = event => {
        event.preventDefault();
        const target = root.querySelector('#sune-after-portal');
        if (target) { target.scrollIntoView({ behavior: 'instant', block: 'start' }); target.focus({ preventScroll: true }); }
      };
      skip.addEventListener('click', go);
      window.addEventListener('sune:motionchange', build);
      reduced.addEventListener('change', build);
      document.addEventListener('visibilitychange', draw);
      build();
      return () => {
        disposed = true;context?.revert();resize.disconnect();
        skip.removeEventListener('click', go);
        window.removeEventListener('sune:motionchange', build);
        reduced.removeEventListener('change', build);
        document.removeEventListener('visibilitychange', draw);
      };
    }
  };
})();

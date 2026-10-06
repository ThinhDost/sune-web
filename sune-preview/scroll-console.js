(function () {
  'use strict';
  window.SuneScrollConsole = {
    bind(root, state, api) {
      const section = root.querySelector('#console-feature');
      if (!section) return () => {};
      const terminal = section.querySelector('.terminal-window');
      const showcase = section.querySelector('.console-showcase') || terminal;
      const rows = [...section.querySelectorAll('[data-console-line]')];
      const texts = rows.map(row => row.querySelector('.console-original').textContent);
      const outputs = rows.map(row => row.querySelector('.console-typed'));
      const status = section.querySelector('[data-console-progress]');
      const reduced = matchMedia('(prefers-reduced-motion: reduce)');
      const mobile = matchMedia('(max-width: 600px)');
      let context, timeline, disposed = false, configuration;
      const cursor = { line: 0 };
      function paint() {
        rows.forEach((row, index) => {
          const fraction = Math.max(0, Math.min(1, cursor.line - index));
          const count = Math.min(texts[index].length, Math.floor(fraction / .88 * texts[index].length));
          outputs[index].textContent = texts[index].slice(0, count);
          row.style.opacity = fraction > 0 ? '1' : '0';
          row.classList.toggle('is-typing', fraction > 0 && fraction < .88);
        });
        status.textContent = `${Math.min(rows.length, Math.floor(cursor.line))} / ${rows.length} ${api.t('lines', 'dòng')}`;
      }
      function fallback() {
        terminal.classList.remove('console-scroll-ready');
        rows.forEach(row => { row.style.removeProperty('opacity'); row.classList.remove('is-typing'); });
        outputs.forEach(output => { output.textContent = ''; });
        status.textContent = api.t('Sample transcript', 'Nhật ký mẫu');
      }
      function build() {
        const fits = terminal.offsetHeight < innerHeight - 150;
        const next = [reduced.matches, !!state.livingMotion?.paused, mobile.matches, fits].join(':');
        if (disposed || configuration === next) return;
        configuration = next;
        context?.revert(); timeline = null; fallback();
        if (!window.gsap || !window.ScrollTrigger || reduced.matches || state.livingMotion?.paused || !fits) {
          window.ScrollTrigger?.refresh(); return;
        }
        terminal.classList.add('console-scroll-ready'); cursor.line = 0; paint();
        context = gsap.context(() => {
          timeline = gsap.to(cursor, {
            line: rows.length, duration: rows.length, ease: 'none', onUpdate: paint,
            scrollTrigger: {
              id: 'sune-console-type', trigger: showcase, start: 'top 104px', refreshPriority: 1,
              end: () => `+=${innerHeight * (mobile.matches ? 1.7 : 1.5)}`,
              pin: showcase,
              scrub: .35, anticipatePin: 1, invalidateOnRefresh: true,
              onRefresh: self => { self.animation?.progress(self.progress); paint(); },
              onLeave: self => { self.animation.progress(1); paint(); },
              onLeaveBack: self => { self.animation.progress(0); paint(); }
            }
          });
        }, section);
        ScrollTrigger.refresh(); timeline.progress(timeline.scrollTrigger.progress); paint();
      }
      window.addEventListener('sune:motionchange', build);
      window.addEventListener('resize', build);
      reduced.addEventListener('change', build); mobile.addEventListener('change', build);
      build();
      return () => {
        disposed = true; context?.revert(); fallback();
        window.removeEventListener('sune:motionchange', build);
        window.removeEventListener('resize', build);
        reduced.removeEventListener('change', build); mobile.removeEventListener('change', build);
      };
    }
  };
})();

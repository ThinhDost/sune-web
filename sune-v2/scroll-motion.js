(function () {
  'use strict';
  if (!window.gsap || !window.ScrollTrigger) return;
  gsap.registerPlugin(ScrollTrigger);

  window.SuneScrollMotion = {
    bind(root, state) {
      const seen = state.scrollMotionSeen || (state.scrollMotionSeen = new Set());
      const reduced = matchMedia('(prefers-reduced-motion: reduce)');
      let context, disposed = false, configuration;
      const reveals = [...root.querySelectorAll('.reveal, .living-workflow-intro, .living-workflow-surface, .anime-setup-heading, .anime-setup-guide')];
      const animations = new Map();
      const progress = document.createElement('div');
      progress.className = 'sune-scroll-progress';
      progress.setAttribute('aria-hidden', 'true');
      root.append(progress);

      function build() {
        const current = [reduced.matches, !!state.livingMotion?.paused, document.hidden, matchMedia('(min-width: 901px)').matches].join(':');
        if (configuration === current) return;
        configuration = current;
        context?.revert();
        animations.clear();
        root.classList.remove('gsap-scroll-ready');
        root.querySelectorAll('[data-count-value]').forEach(element => { element.textContent = element.dataset.countValue; });
        if (disposed || reduced.matches || state.livingMotion?.paused || document.hidden) {
          progress.hidden = true;
          return;
        }
        progress.hidden = false;
        root.classList.add('gsap-scroll-ready');
        context = gsap.context(() => {
          gsap.fromTo(progress, { scaleX: 0 }, { scaleX: 1, ease: 'none', scrollTrigger: {
            trigger: root.querySelector('main'), start: 0, end: 'max', scrub: .25
          }});
          const hero = root.querySelector('.anime-hero');
          if (hero && matchMedia('(min-width: 901px)').matches) {
            gsap.to(hero.querySelector('.anime-mascot-stage'), {
              y: 100, scale: 1.035, ease: 'none', scrollTrigger: {
                trigger: hero, start: 'top top', end: 'bottom top', scrub: .8, invalidateOnRefresh: true
              }
            });
            gsap.to(hero.querySelector('.anime-scene-copy'), {
              y: 28, ease: 'none', scrollTrigger: { trigger: hero, start: 'top top', end: 'bottom top', scrub: .6 }
            });
          }
          reveals.forEach((element, index) => {
            if (seen.has(index) || element.getBoundingClientRect().top < innerHeight * .9) {
              seen.add(index);
              return;
            }
            const tween = gsap.timeline({
              scrollTrigger: { trigger: element, start: 'top 90%', once: true, onEnter: () => seen.add(index) }
            });
            tween.fromTo(element, { opacity: 0, y: 32 }, {
              opacity: 1, y: 0, duration: .85, ease: 'power3.out', clearProps: 'opacity,transform'
            });
            const rows = element.querySelectorAll('.architecture-step, .log-row, .player-line:not(.table-head), .policy-row');
            if (rows.length) tween.fromTo(rows, { opacity: .2, y: 10 }, {
              opacity: 1, y: 0, duration: .5, stagger: { amount: .24 }, ease: 'power2.out', clearProps: 'opacity,transform'
            }, .14);
            animations.set(element, tween);
          });
          root.querySelectorAll('.metric-number [data-count-value]').forEach(element => {
            const value = Number(element.dataset.countValue);
            const counter = { value: 0 };
            gsap.to(counter, {
              value, duration: 1.5, ease: 'power2.out',
              onUpdate: () => { element.textContent = counter.value.toFixed(value % 1 ? 1 : 0); },
              scrollTrigger: { trigger: element.closest('.status-surface'), start: 'top 80%', once: true }
            });
          });
        }, root);
        ScrollTrigger.refresh();
      }
      // Keyboard navigation can reveal content immediately without waiting for a tween.
      const focus = event => {
        animations.forEach((tween, element) => {
          if (element.contains(event.target)) { seen.add(reveals.indexOf(element)); tween.progress(1); }
        });
      };
      const refresh = () => { if (!disposed && context && !document.hidden) ScrollTrigger.refresh(); };
      const media = matchMedia('(min-width: 901px)');
      root.addEventListener('focusin', focus);
      window.addEventListener('sune:motionchange', build);
      document.addEventListener('visibilitychange', build);
      reduced.addEventListener('change', build);
      media.addEventListener('change', build);
      const pendingImages = [...root.querySelectorAll('img')].filter(image => !image.complete && !(image.getAttribute('width') && image.getAttribute('height')));
      pendingImages.forEach(image => image.addEventListener('load', refresh, { once: true }));
      document.fonts?.ready.then(refresh);
      build();
      return () => {
        disposed = true;
        context?.revert();
        progress.remove();
        root.classList.remove('gsap-scroll-ready');
        root.removeEventListener('focusin', focus);
        window.removeEventListener('sune:motionchange', build);
        document.removeEventListener('visibilitychange', build);
        reduced.removeEventListener('change', build);
        media.removeEventListener('change', build);
        pendingImages.forEach(image => image.removeEventListener('load', refresh));
      };
    }
  };
})();

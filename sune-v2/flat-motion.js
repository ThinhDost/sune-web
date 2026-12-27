(function () {
  'use strict';
  window.SuneFlatMotion = {
    bind(root, state) {
      if (!window.gsap) return () => {};
      const reduced = matchMedia('(prefers-reduced-motion: reduce)');
      const enabled = () => !reduced.matches && !state.livingMotion?.paused && !document.hidden;
      let context, configuration;
      const feedback = new Map();
      function setup() {
        configuration = [reduced.matches, !!state.livingMotion?.paused, document.hidden].join(':');
        context?.revert();
        if (!enabled()) return;
        context = gsap.context(() => {
          const hero = root.querySelector('.anime-hero');
          const routeChanged = state.flatLastRoute !== state.route;
          state.flatLastRoute = state.route;
          if (hero && !state.flatIntroPlayed) {
            state.flatIntroPlayed = true;
            const intro = gsap.timeline({ defaults: { duration: .7, ease: 'power3.out' } });
            intro.fromTo(root.querySelector('.public-header'), { y: -12, opacity: .5 }, { y: 0, opacity: 1, clearProps: 'transform,opacity' }, 0)
              .fromTo(hero.querySelectorAll('.anime-kicker, h1, .anime-hero-description, .anime-hero-actions, .anime-scene-status'),
                { y: 18, opacity: 0 }, { y: 0, opacity: 1, stagger: .075, clearProps: 'transform,opacity' }, .12)
              .fromTo(hero.querySelector('.anime-mascot'), { opacity: .2 }, { opacity: 1, duration: 1.1, clearProps: 'opacity' }, .15);
          } else if (!hero && routeChanged) {
            const dashMain = root.querySelector('.dashboard-page main');
            if (dashMain) {
              const targets = [...dashMain.children].filter(el => !el.classList.contains('dash-demo-foot'));
              if (targets.length) {
                gsap.fromTo(targets, { y: 5, opacity: 0 }, { y: 0, opacity: 1, duration: .2, stagger: .018, ease: 'power2.out', clearProps: 'transform,opacity' });
              }
            } else {
              const main = root.querySelector('main');
              if (main) gsap.fromTo(main, { y: 8, opacity: 0 }, { y: 0, opacity: 1, duration: .28, ease: 'power2.out', clearProps: 'transform,opacity' });
            }
          }
          const links = [...root.querySelectorAll('.public-nav-links a[href="#architecture"], .public-nav-links a[href="#console-feature"]')];
          const select = link => {
            links.forEach(item => {
              if (item === link) item.setAttribute('aria-current', 'location');
              else item.removeAttribute('aria-current');
            });
          };
          if (hero && window.ScrollTrigger) links.forEach(link => {
            const section = root.querySelector(link.getAttribute('href'));
            if (section) ScrollTrigger.create({
              trigger: section, start: 'top 30%', end: 'bottom 30%',
              onEnter: () => select(link), onEnterBack: () => select(link),
              onLeave: () => select(null), onLeaveBack: () => select(null)
            });
          });
        }, root);
      }
      function controls(button) {
        if (!feedback.has(button)) {
          const icon = button.querySelector('.icon');
          feedback.set(button, {
            icon,
            shift: icon ? gsap.quickTo(icon, 'x', { duration: .28, ease: 'power2.out' }) : null,
            press: gsap.quickTo(button, 'scale', { duration: .22, ease: 'power2.out' })
          });
        }
        return feedback.get(button);
      }
      function buttonFor(event) {
        const button = event.target.closest('.button');
        return enabled() && button && root.contains(button) && !button.disabled ? button : null;
      }
      const over = event => {
        const button = buttonFor(event);
        if (button && !button.contains(event.relatedTarget) && matchMedia('(hover:hover)').matches) controls(button).shift?.(3);
      };
      const out = event => {
        const button = event.target.closest('.button');
        if (button && !button.contains(event.relatedTarget)) {
          const entry = feedback.get(button); entry?.shift?.(0); entry?.press(1);
        }
      };
      const down = event => { const button = buttonFor(event); if (button) controls(button).press(.97); };
      const up = () => feedback.forEach(entry => entry.press(1));
      const change = () => {
        if (configuration === [reduced.matches, !!state.livingMotion?.paused, document.hidden].join(':')) return;
        feedback.forEach((entry, button) => {
          entry.shift?.tween.kill(); entry.press.tween.kill();
          gsap.set([button, entry.icon].filter(Boolean), { clearProps: 'transform' });
        });
        feedback.clear(); setup();
      };
      root.addEventListener('pointerover', over);
      root.addEventListener('pointerout', out);
      root.addEventListener('pointerdown', down);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
      window.addEventListener('sune:motionchange', change);
      reduced.addEventListener('change', change);
      setup();
      return () => {
        context?.revert();
        feedback.forEach(entry => { entry.shift?.tween.kill(); entry.press.tween.kill(); });
        root.removeEventListener('pointerover', over); root.removeEventListener('pointerout', out); root.removeEventListener('pointerdown', down);
        window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        window.removeEventListener('sune:motionchange', change); reduced.removeEventListener('change', change);
      };
    }
  };
})();

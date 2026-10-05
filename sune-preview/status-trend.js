(function () {
  'use strict';

  const svgNS = 'http://www.w3.org/2000/svg';
  const duration = 80000;

  // A periodic spline keeps the position and tangent identical at both tile edges.
  function periodicCurve(line, width) {
    const coordinates = [...line.getAttribute('d').matchAll(/[ML]\s*(-?\d+(?:\.\d+)?)[\s,]+(-?\d+(?:\.\d+)?)/gi)]
      .map(match => ({ x: Number(match[1]), y: Number(match[2]) }));
    if (coordinates.length < 6) return null;
    const first = coordinates[0];
    const last = coordinates[coordinates.length - 1];
    const extent = last.x - first.x;
    if (extent <= 0) return null;
    // Remove the sample's overall rise before tiling; the displayed snapshot stays unchanged.
    const values = coordinates.slice(0, -1).map(point => point.y - (last.y - first.y) * (point.x - first.x) / extent);
    const count = values.length;
    const step = width / count;
    const y = index => values[(index + count) % count];
    const round = value => Number(value.toFixed(4));
    let curve = `M0 ${round(y(0))}`;
    for (let index = 0; index < count; index += 1) {
      const start = index * step;
      const end = (index + 1) * step;
      const control1 = y(index) + (y(index + 1) - y(index - 1)) / 6;
      const control2 = y(index + 1) - (y(index + 2) - y(index)) / 6;
      curve += `C${round(start + step / 3)} ${round(control1)} ${round(end - step / 3)} ${round(control2)} ${round(end)} ${round(y(index + 1))}`;
    }
    return curve;
  }

  window.SuneTrend = {
    bind(root, state, api) {
      const trend = root.querySelector('#status-feature .trend');
      const svg = trend?.querySelector('[data-status-trend], svg');
      const original = svg?.querySelector('[data-trend-line]') || svg?.querySelector('path:last-child');
      if (!trend || !svg || !original) return () => {};
      const width = svg.viewBox.baseVal.width || 600;
      const curve = periodicCurve(original, width);
      if (!curve || typeof original.animate !== 'function') return () => {};

      const saved = state.livingTrend || (state.livingTrend = { elapsed: 0 });
      const query = window.matchMedia('(prefers-reduced-motion: reduce)');
      let reduced = query.matches;
      let disposed = false;
      let animation;
      let observer;
      const visible = () => {
        const rect = svg.getBoundingClientRect();
        return rect.bottom > 0 && rect.top < window.innerHeight && rect.right > 0 && rect.left < window.innerWidth;
      };
      let inView = visible();

      const group = document.createElementNS(svgNS, 'g');
      group.setAttribute('class', 'living-trend-drift');
      group.setAttribute('data-tps-drift', '');
      group.setAttribute('data-tps-duration', String(duration));
      group.setAttribute('aria-hidden', 'true');
      for (let index = 0; index < 2; index += 1) {
        const path = document.createElementNS(svgNS, 'path');
        path.setAttribute('d', curve);
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', 'var(--action)');
        path.setAttribute('stroke-width', original.getAttribute('stroke-width') || '2');
        path.setAttribute('data-trend-tile', String(index));
        if (index) path.setAttribute('transform', `translate(${width} 0)`);
        group.append(path);
      }
      original.classList.add('living-trend-static');
      svg.append(group);
      svg.classList.add('living-trend-svg');

      function saveTime() {
        if (animation && typeof animation.currentTime === 'number') saved.elapsed = animation.currentTime % duration;
      }

      function ensureAnimation() {
        if (animation || reduced) return;
        animation = group.animate([
          { transform: 'translateX(0px)' },
          { transform: `translateX(-${width}px)` }
        ], { duration, iterations: Infinity, easing: 'linear' });
        animation.pause();
        animation.currentTime = Number.isFinite(saved.elapsed) ? saved.elapsed % duration : 0;
      }

      function sync() {
        if (disposed) return;
        saveTime();
        trend.classList.toggle('living-trend-reduced', reduced);
        trend.classList.toggle('living-trend-ready', !reduced);
        const paused = root.classList.contains('living-motion-paused') || Boolean(state.livingMotion?.paused);
        const suspended = document.hidden || root.classList.contains('living-motion-suspended');
        if (reduced) {
          animation?.pause();
          trend.dataset.trendState = 'reduced';
          return;
        }
        ensureAnimation();
        const running = inView && !suspended && !paused;
        trend.dataset.trendState = running ? 'running' : paused ? 'paused' : suspended ? 'hidden' : 'offscreen';
        if (running) animation?.play();
        else animation?.pause();
      }

      const motionChanged = () => sync();
      const reducedChanged = () => { reduced = query.matches; sync(); };
      const visibilityChanged = () => sync();
      root.addEventListener('sune:motionchange', motionChanged);
      query.addEventListener('change', reducedChanged);
      document.addEventListener('visibilitychange', visibilityChanged);
      let fallbackVisibility;
      if ('IntersectionObserver' in window) {
        observer = new IntersectionObserver(entries => {
          inView = entries[0].isIntersecting;
          sync();
        }, { threshold: 0.08 });
        observer.observe(svg);
      } else {
        fallbackVisibility = () => { inView = visible(); sync(); };
        window.addEventListener('scroll', fallbackVisibility, { passive: true });
        window.addEventListener('resize', fallbackVisibility, { passive: true });
      }
      sync();

      return () => {
        disposed = true;
        saveTime();
        animation?.cancel();
        observer?.disconnect();
        root.removeEventListener('sune:motionchange', motionChanged);
        query.removeEventListener('change', reducedChanged);
        document.removeEventListener('visibilitychange', visibilityChanged);
        if (fallbackVisibility) {
          window.removeEventListener('scroll', fallbackVisibility);
          window.removeEventListener('resize', fallbackVisibility);
        }
        group.remove();
        original.classList.remove('living-trend-static');
        svg.classList.remove('living-trend-svg');
        trend.classList.remove('living-trend-ready', 'living-trend-reduced');
        delete trend.dataset.trendState;
      };
    }
  };
})();

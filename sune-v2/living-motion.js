(function () {
  'use strict';

  const svgNS = 'http://www.w3.org/2000/svg';
  const storageKey = 'sune-motion-paused';

  window.SuneMotion = {
    bind(root, state, api) {
      const t = api.t;
      const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      let savedPause = false;
      try { savedPause = localStorage.getItem(storageKey) === 'true'; } catch (_) { /* Preferences are optional. */ }
      const motion = state.livingMotion || (state.livingMotion = {
        paused: savedPause,
        diagram: { started: false, completed: false, elapsed: 0 }
      });
      const diagram = motion.diagram || (motion.diagram = { started: false, completed: false, elapsed: 0 });
      const hero = root.querySelector('.anime-hero');
      const graph = root.querySelector('#architecture .network');
      let reduced = reducedQuery.matches;
      let disposed = false;
      let frame = 0;
      let lastTime = null;
      let lastStage = -1;
      let observer;
      const cleanup = [];
      const visible = element => {
        if (!element) return false;
        const box = element.getBoundingClientRect();
        return box.bottom > 0 && box.top < window.innerHeight && box.right > 0 && box.left < window.innerWidth;
      };
      let heroVisible = visible(hero);
      let graphVisible = visible(graph);

      root.classList.add('living-motion-ready');

      let control;
      if (hero) {
        const image = hero.querySelector('.anime-mascot');
        if (image) {
          const float = document.createElement('div');
          float.className = 'living-mascot-float';
          image.before(float);
          float.append(image);
        }
        const particles = document.createElement('div');
        particles.className = 'living-sky';
        particles.setAttribute('aria-hidden', 'true');
        for (let index = 0; index < 6; index += 1) {
          const particle = document.createElement('span');
          particle.className = 'living-sky-particle';
          particle.style.setProperty('--particle-index', index);
          particles.append(particle);
        }
        hero.append(particles);
        control = document.createElement('button');
        control.type = 'button';
        control.className = 'living-motion-control';
        control.setAttribute('data-motion-control', '');
        const symbol = document.createElement('span');
        symbol.className = 'living-motion-symbol';
        symbol.setAttribute('aria-hidden', 'true');
        const label = document.createElement('span');
        label.className = 'living-motion-label';
        control.append(symbol, label);
        hero.append(control);
        const toggle = () => {
          if (reduced) return;
          motion.paused = !motion.paused;
          try { localStorage.setItem(storageKey, String(motion.paused)); } catch (_) { /* Private storage must not block the control. */ }
          sync();
        };
        control.addEventListener('click', toggle);
        cleanup.push(() => control.removeEventListener('click', toggle));
      }

      let status;
      let replay;
      let dot;
      let paths = [];
      let nodes = [];
      const legDuration = 1050;
      const totalDuration = legDuration * 6;
      const stages = [
        t('AI sends get_server_status().', 'AI gửi get_server_status().'),
        t('Sune allows this read-only request.', 'Sune cho phép yêu cầu chỉ đọc.'),
        t('The host adapter checks the sample server.', 'Host adapter kiểm tra máy chủ mẫu.'),
        t('The server returns a sample health snapshot.', 'Máy chủ trả về tình trạng mẫu.'),
        t('The host adapter returns the result to Sune.', 'Host adapter gửi kết quả về Sune.'),
        t('Sune returns a structured response to AI.', 'Sune trả phản hồi có cấu trúc về AI.')
      ];
      const result = t('Response received · 19.9 TPS · 3 players.', 'Đã nhận phản hồi · 19.9 TPS · 3 người chơi.');

      if (graph) {
        const svg = graph.querySelector('.network-svg');
        paths = [...(svg?.querySelectorAll('path.route:not(.route-response)') || [])].slice(0, 3).map(path => ({ path, length: path.getTotalLength() }));
        nodes = ['.node-client', '.node-sune', '.node-host', '.node-server'].map(selector => graph.querySelector(selector));
        if (svg && paths.length === 3) {
          dot = document.createElementNS(svgNS, 'circle');
          dot.setAttribute('r', '4.5');
          dot.setAttribute('class', 'living-route-dot');
          dot.setAttribute('opacity', '0');
          svg.append(dot);
        }
        const controls = document.createElement('div');
        controls.className = 'living-network-controls';
        const context = document.createElement('span');
        context.className = 'living-network-context';
        context.textContent = t('SIMULATED FLOW', 'LUỒNG MÔ PHỎNG');
        status = document.createElement('p');
        status.className = 'living-network-status';
        status.setAttribute('data-mcp-motion-status', '');
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');
        status.setAttribute('aria-atomic', 'true');
        replay = document.createElement('button');
        replay.type = 'button';
        replay.className = 'living-network-replay';
        replay.setAttribute('data-mcp-replay', '');
        replay.textContent = t('Replay flow', 'Phát lại luồng');
        const copy = document.createElement('div');
        copy.append(context, status);
        controls.append(copy, replay);
        graph.after(controls);
        const startReplay = () => {
          diagram.started = true;
          diagram.completed = false;
          diagram.elapsed = 0;
          lastStage = -1;
          lastTime = null;
          sync();
        };
        replay.addEventListener('click', startReplay);
        cleanup.push(() => replay.removeEventListener('click', startReplay));
      }

      function updateFrame() {
        if (!graph) return;
        const complete = diagram.completed;
        const index = Math.min(5, Math.floor(diagram.elapsed / legDuration));
        graph.dataset.mcpStage = complete ? 'complete' : diagram.started ? String(index) : 'ready';
        graph.classList.toggle('living-network-complete', complete);
        const currentNode = complete ? 0 : [0, 1, 2, 3, 2, 1][index];
        nodes.forEach((node, nodeIndex) => {
          node?.classList.toggle('living-node-active', diagram.started && !complete && nodeIndex === currentNode);
        });
        paths.forEach(({ path }, pathIndex) => {
          const activePath = index < 3 ? index : 5 - index;
          path.classList.toggle('living-route-active', diagram.started && !complete && pathIndex === activePath);
        });
        if (dot) {
          dot.setAttribute('opacity', diagram.started && !complete && !reduced ? '1' : '0');
          if (diagram.started && !complete && paths.length === 3) {
            const pathIndex = index < 3 ? index : 5 - index;
            const route = paths[pathIndex];
            const fraction = Math.min(1, (diagram.elapsed % legDuration) / legDuration);
            const position = route.path.getPointAtLength(route.length * (index < 3 ? fraction : 1 - fraction));
            dot.setAttribute('cx', String(position.x));
            dot.setAttribute('cy', String(position.y));
          }
        }
        const announcementStage = complete ? 6 : motion.paused ? 7 : diagram.started ? index : 8;
        if (status && lastStage !== announcementStage) {
          lastStage = announcementStage;
          status.textContent = complete ? result : motion.paused
            ? t('Visual motion paused. Resume to watch this flow.', 'Hiệu ứng tạm dừng. Bật lại để xem luồng này.')
            : diagram.started ? stages[index]
              : t('Watch a request travel to your server and back.', 'Xem yêu cầu đi đến máy chủ rồi quay về.');
        }
      }

      function tick(time) {
        frame = 0;
        if (disposed || document.hidden || motion.paused || reduced || !graphVisible || diagram.completed) {
          lastTime = null;
          return;
        }
        if (lastTime !== null) diagram.elapsed = Math.min(totalDuration, diagram.elapsed + Math.max(0, time - lastTime));
        lastTime = time;
        if (diagram.elapsed >= totalDuration) {
          diagram.completed = true;
          lastTime = null;
        }
        updateFrame();
        if (!diagram.completed) frame = requestAnimationFrame(tick);
      }

      function sync() {
        if (disposed) return;
        root.classList.toggle('living-motion-paused', motion.paused);
        root.classList.toggle('living-motion-reduced', reduced);
        root.classList.toggle('living-motion-suspended', document.hidden);
        hero?.classList.toggle('living-motion-hero-active', heroVisible && !document.hidden && !motion.paused && !reduced);
        if (control) {
          control.disabled = reduced;
          control.setAttribute('aria-pressed', String(motion.paused));
          control.querySelector('.living-motion-label').textContent = reduced
            ? t('Reduced motion enabled', 'Đã bật giảm chuyển động')
            : motion.paused ? t('Resume visual motion', 'Bật lại hiệu ứng') : t('Pause visual motion', 'Tạm dừng hiệu ứng');
          control.querySelector('.living-motion-symbol').innerHTML = api.icon(motion.paused || reduced ? 'play' : 'pause', 16);
          control.title = t('Visual effects only. Your music keeps playing.', 'Chỉ điều khiển hiệu ứng. Nhạc tiếp tục phát.');
        }
        if (graph && reduced) {
          diagram.started = true;
          diagram.completed = true;
          diagram.elapsed = totalDuration;
        } else if (graphVisible && !motion.paused && !document.hidden && !diagram.started) {
          diagram.started = true;
        }
        updateFrame();
        if (frame) cancelAnimationFrame(frame);
        frame = 0;
        lastTime = null;
        if (graph && diagram.started && !diagram.completed && graphVisible && !document.hidden && !motion.paused && !reduced) frame = requestAnimationFrame(tick);
        root.dispatchEvent(new CustomEvent('sune:motionchange', {
          bubbles: true,
          detail: { paused: motion.paused, reducedMotion: reduced, suspended: document.hidden }
        }));
      }

      const visibilityChanged = () => sync();
      const reducedChanged = () => { reduced = reducedQuery.matches; sync(); };
      document.addEventListener('visibilitychange', visibilityChanged);
      reducedQuery.addEventListener('change', reducedChanged);
      cleanup.push(() => document.removeEventListener('visibilitychange', visibilityChanged));
      cleanup.push(() => reducedQuery.removeEventListener('change', reducedChanged));
      if ('IntersectionObserver' in window) {
        observer = new IntersectionObserver(entries => {
          for (const entry of entries) {
            if (entry.target === hero) heroVisible = entry.isIntersecting;
            if (entry.target === graph) graphVisible = entry.isIntersecting;
          }
          sync();
        }, { threshold: 0.08 });
        if (hero) observer.observe(hero);
        if (graph) observer.observe(graph);
      } else {
        const updateVisibility = () => { heroVisible = visible(hero); graphVisible = visible(graph); sync(); };
        window.addEventListener('scroll', updateVisibility, { passive: true });
        window.addEventListener('resize', updateVisibility, { passive: true });
        cleanup.push(() => window.removeEventListener('scroll', updateVisibility));
        cleanup.push(() => window.removeEventListener('resize', updateVisibility));
      }
      sync();

      return () => {
        disposed = true;
        if (frame) cancelAnimationFrame(frame);
        observer?.disconnect();
        cleanup.forEach(remove => remove());
        root.classList.remove('living-motion-ready', 'living-motion-paused', 'living-motion-reduced', 'living-motion-suspended');
      };
    }
  };
})();

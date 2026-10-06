(function () {
  'use strict';
  const anchors = {
    '#sune-after-portal': '.ecosystem-inner', '.value-summary': '.value-summary-inner',
    '#workflow-demo': '.living-workflow-surface', '#architecture': '.anime-routing',
    '#console-feature': '.terminal-window', '#status-feature': '.status-surface',
    '#players-feature': '.player-table', '#dashboard-preview': '.product-preview',
    '#permissions-feature': '.permissions-layout > div:last-child', '#setup': '.config-window',
    '.closing': '.closing-layout', '.footer': '.footer-grid'
  };
  window.SuneBMO = {
    prepare(root) {
      Object.keys(anchors).forEach(selector => root.querySelector(selector)?.querySelector('.wrap')?.classList.add('bmo-section-wrap'));
    },
    bind(root, state, api) {
      const portal = root.querySelector('#end-journey');
      const arrival = root.querySelector('#sune-after-portal');
      if (!portal || !arrival) return () => {};
      const t = api.t;
      const terminal = root.querySelector('#console-feature .terminal-window');
      const desktop = matchMedia('(min-width: 900px)');
      const stories = [
        ['#sune-after-portal', t('Welcome', 'Chào bạn'), t('Hi, I’m BMO! We made it through. Let’s see how Sune takes care of your world.', 'Chào bạn, mình là BMO! Qua cổng rồi nè. Cùng xem Sune chăm sóc thế giới của bạn nhé.')],
        ['.value-summary', t('Your boundaries', 'Bạn làm chủ'), t('Keep your host, choose the tools, and follow every action. You stay in charge.', 'Bạn giữ host, chọn công cụ và theo dõi mọi thao tác. Quyền quyết định vẫn ở bạn nhé!')],
        ['#workflow-demo', t('The walkthrough', 'Cùng thử nhé'), t('First we check the world, then propose a save. Changes wait for your approval.', 'Mình kiểm tra thế giới trước, rồi mới đề xuất lưu. Thay đổi sẽ chờ bạn phê duyệt nhé.')],
        ['#architecture', '01 / MCP', t('You ask, Sune checks permissions, and the host handles the request. The result comes back to you.', 'Bạn yêu cầu, Sune kiểm tra quyền rồi chuyển tới host. Kết quả sẽ quay lại với bạn.')],
        ['#console-feature', '02 / Console', t('Scroll a little slower with me. We’ll follow each sample command and its result, one line at a time.', 'Cuộn chậm cùng mình nhé. Ta đọc từng lệnh mẫu rồi xem kết quả của nó, từng dòng một.')],
        ['#status-feature', t('03 / Server health', '03 / Tình trạng'), t('TPS, memory, and player activity tell us how the world is doing. These are sample readings.', 'TPS, bộ nhớ và hoạt động người chơi cho mình biết thế giới đang thế nào. Đây là số liệu mẫu nhé.')],
        ['#players-feature', t('04 / Players', '04 / Người chơi'), t('Here’s your community: who’s online, their role, and their connection. Player actions stay clear.', 'Cộng đồng của bạn ở đây: ai online, vai trò và kết nối ra sao. Thao tác quản lý cũng rất rõ ràng.')],
        ['#dashboard-preview', t('05 / Workspace', '05 / Không gian'), t('Everything has a home here: console, server health, and players, together in one workspace.', 'Console, tình trạng máy chủ và người chơi cùng nằm trong một không gian. Dễ theo dõi hơn nhiều!')],
        ['#permissions-feature', t('06 / Permissions', '06 / Quyền truy cập'), t('Reading is one thing; changing the server is another. You choose what needs approval and what stays blocked.', 'Đọc dữ liệu và thay đổi máy chủ cần quyền khác nhau. Bạn chọn thao tác cần duyệt và thao tác bị chặn nhé.')],
        ['#setup', t('07 / Connect', '07 / Kết nối'), t('Choose the connection path for your host. Let’s begin with read-only tools and keep credentials on your host.', 'Chọn cách kết nối phù hợp với host của bạn. Mình bắt đầu chỉ đọc và giữ thông tin truy cập trên host nhé.')],
        ['.closing', t('Your next step', 'Bước tiếp theo'), t('Ready to explore? Try the sample connection guide, or open the docs. I’ll stay right here.', 'Sẵn sàng khám phá chưa? Bạn có thể thử luồng kết nối mẫu hoặc mở tài liệu. Mình vẫn ở đây nè.')],
        ['.footer', t('See you around', 'Hẹn gặp lại'), t('We reached the end! The docs and demo are here whenever you want another look. See you soon!', 'Tới cuối trang rồi! Tài liệu và demo luôn ở đây khi bạn muốn xem thêm. Hẹn gặp lại bạn nhé!')]
      ].map(([selector, label, message]) => {
        const element = root.querySelector(selector);
        return { element, selector, label, message, anchor: element?.querySelector(anchors[selector]), wrap: element?.querySelector('.wrap') };
      }).filter(story => story.element && story.anchor);
      const widget = document.createElement('aside');
      widget.className = 'bmo-guide'; widget.hidden = true;
      widget.setAttribute('aria-label', t('BMO section guide', 'BMO hướng dẫn từng phần'));
      widget.innerHTML = `<div class="bmo-presence"><div class="bmo-speech" id="bmo-speech"><div class="bmo-speech-top"><strong>BMO</strong><span class="bmo-section-name"></span></div><p class="bmo-message" role="status" aria-live="polite" aria-atomic="true"></p><button class="bmo-collapse" type="button">${t('Keep just BMO', 'Thu gọn lời nói')}</button></div><div class="bmo-float"><button class="bmo-avatar-button" type="button" aria-controls="bmo-speech" aria-expanded="true" aria-label="${t('Show or hide BMO’s summary', 'Hiện hoặc thu gọn lời tóm tắt của BMO')}"><canvas class="bmo-sphere-canvas" aria-hidden="true"></canvas><img loading="lazy" src="assets/companions/bmo-smile.jpg" alt="${t('BMO smiling', 'BMO đang cười')}" width="1200" height="675" decoding="async"></button><span class="bmo-name">BMO</span></div><div class="bmo-shadow" aria-hidden="true"></div></div>`;
      root.append(widget);
      const speech = widget.querySelector('.bmo-speech'), message = widget.querySelector('.bmo-message');
      const label = widget.querySelector('.bmo-section-name'), button = widget.querySelector('.bmo-avatar-button');
      const floating = widget.querySelector('.bmo-float');
      const presence = widget.querySelector('.bmo-presence');
      const sphere = window.SuneBMOSphere?.create(button);
      const placement = { x: 0, y: 0, size: 210 };
      const reduced = matchMedia('(prefers-reduced-motion: reduce)');
      let tracker, floatTween, entryTween, messageTween, visible = false, activeCanvas = false, current, disposed = false, frame;
      let xTo, yTo, placed = false, lastDesktop = desktop.matches;
      const railGap = 32;
      const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
      const motion = () => !!window.gsap && !reduced.matches && !state.livingMotion?.paused && !document.hidden;
      function collapse(value) {
        state.bmoCollapsed = value; speech.hidden = value;
        button.setAttribute('aria-expanded', String(!value));
      }
      collapse(!!state.bmoCollapsed);
      function setVisible(next) {
        if (next === visible) return;
        visible = next; entryTween?.kill();
        if (next) {
          widget.hidden = false;
          if (motion()) entryTween = gsap.fromTo(presence, { opacity: 0, x: 16, scale: .9 }, { opacity: 1, x: 0, scale: 1, duration: .45, ease: 'back.out(1.4)' });
          else presence.style.opacity = '1';
        } else {
          widget.hidden = true; messageTween?.kill();
        }
        floatingMotion();
      }
      function floatingMotion() {
        if (disposed) return;
        const covered = document.querySelector('.music-panel:not([hidden])') || root.querySelector('.mobile-nav-panel:not([hidden])');
        activeCanvas = visible && !covered && !document.hidden;
        sphere?.setActive(activeCanvas);
        sphere?.setMotion(activeCanvas && motion());
        if (!floatTween && window.gsap) floatTween = gsap.to(floating, { y: -9, rotation: 0, duration: 2.4, repeat: -1, yoyo: true, ease: 'sine.inOut', paused: true });
        if (activeCanvas && motion()) {
          if (floating.matches(':hover, :focus-within')) floatTween?.pause();
          else floatTween?.play();
        }
        else { floatTween?.pause(0); if (window.gsap) gsap.set(floating, { y: 0, rotation: 0 }); }
      }
      function geometry(story) {
        const rect = story.anchor.getBoundingClientRect();
        // A wrap includes the reserved empty rail; a real panel ends before it.
        const inset = story.anchor === story.wrap ? parseFloat(getComputedStyle(story.wrap).paddingRight) : 0;
        return { top: rect.top, bottom: rect.bottom, height: rect.height, right: rect.right - inset };
      }
      function position(story, rect, size, restingY) {
        const docked = desktop.matches;
        const x = docked ? rect.right + railGap : document.documentElement.clientWidth - size - 16;
        const alignedY = rect.height >= size ? clamp(restingY, rect.top, rect.bottom - size) : rect.top + (rect.height - size) / 2;
        const y = docked ? clamp(alignedY, 120, innerHeight - size - 140) : innerHeight - size - 130;
        widget.classList.toggle('bmo-docked-panel', docked);
        widget.classList.toggle('bmo-speech-above', docked && y + size + 54 + speech.offsetHeight > innerHeight - 140);
        widget.style.setProperty('--bmo-size', `${size}px`);
        const changed = current !== story || lastDesktop !== desktop.matches;
        if (window.gsap && placed && motion()) {
          if (!xTo) {
            xTo = gsap.quickTo(widget, 'x', { duration: .4, ease: 'power3.out' });
            yTo = gsap.quickTo(widget, 'y', { duration: .4, ease: 'power3.out' });
          }
          if (changed || xTo.tween.isActive() || yTo.tween.isActive()) { xTo(x); yTo(y); }
          else gsap.set(widget, { x, y });
        } else if (window.gsap) { xTo?.tween.pause(); yTo?.tween.pause(); gsap.set(widget, { x, y }); }
        else widget.style.transform = `translate(${x}px,${y}px)`;
        placed = true; lastDesktop = desktop.matches;
        placement.x = x; placement.y = y; placement.size = size;
        sphere?.resize(size);
      }
      function look(event) {
        if (!activeCanvas || !motion() || event.pointerType === 'touch') return;
        const x = window.gsap ? Number(gsap.getProperty(widget, 'x')) : placement.x;
        const y = window.gsap ? Number(gsap.getProperty(widget, 'y')) + Number(gsap.getProperty(floating, 'y')) : placement.y;
        sphere?.lookAt((event.clientX - x - placement.size / 2) / Math.max(250, innerWidth * .4),
          (event.clientY - y - placement.size / 2) / Math.max(180, innerHeight * .35));
      }
      const resetLook = () => sphere?.reset();
      function update() {
        if (disposed) return;
        const cinematic = portal.classList.contains('end-motion-ready');
        const trigger = window.ScrollTrigger?.getById('sune-end-journey');
        const nextVisible = cinematic ? !arrival.closest('.end-destination').inert && !!trigger && scrollY >= trigger.start : arrival.getBoundingClientRect().top < innerHeight * .58;
        setVisible(nextVisible);
        if (!visible) return;
        const size = desktop.matches ? Math.min(240, terminal.getBoundingClientRect().height / 2) : 88;
        // Keep the handoff threshold stable when a summary changes or collapses.
        const captionHeight = 180;
        const restingY = clamp(innerHeight * .42 - size / 2, 120, innerHeight - size - captionHeight - 194);
        const boxes = stories.map(story => ({ story, rect: geometry(story) }));
        let chosen = boxes[0];
        // Handoff when the next BOX reaches the companion's lower edge, not its
        // section heading. The same rule works while scrolling back upward.
        boxes.forEach(candidate => { if (candidate.rect.top <= restingY + size) chosen = candidate; });
        let story = chosen.story;
        // A short footer cannot reach mid-screen before the document ends.
        if (scrollY + innerHeight >= document.documentElement.scrollHeight - 4) { chosen = boxes[boxes.length - 1]; story = chosen.story; }
        position(story, chosen.rect, size, restingY);
        if (current === story) return;
        current = story; widget.dataset.bmoSection = story.selector;
        messageTween?.kill(); label.textContent = story.label; message.textContent = story.message;
        if (motion() && !speech.hidden) messageTween = gsap.fromTo(message, { opacity: .3, y: 5 }, { opacity: 1, y: 0, duration: .3, ease: 'power2.out' });
        else { message.style.opacity = '1'; message.style.transform = 'none'; }
      }
      const queue = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(update); };
      const change = () => { entryTween?.kill(); messageTween?.kill(); presence.style.opacity = '1'; presence.style.transform = 'none'; floatingMotion(); queue(); };
      const toggle = () => { collapse(!state.bmoCollapsed); queue(); };
      const minimize = () => { collapse(true); queue(); button.focus({ preventScroll: true }); };
      const hold = () => floatTween?.pause();
      const covers = new MutationObserver(floatingMotion);
      // The music player is mounted by the next deferred script on first load.
      const coverFrame = requestAnimationFrame(() => {
        if (disposed) return;
        [document.querySelector('.music-panel'), root.querySelector('.mobile-nav-panel')].filter(Boolean)
          .forEach(panel => covers.observe(panel, { attributes: true, attributeFilter: ['hidden'] }));
        floatingMotion();
      });
      button.addEventListener('click', toggle); widget.querySelector('.bmo-collapse').addEventListener('click', minimize);
      floating.addEventListener('pointerenter', hold); floating.addEventListener('pointerleave', floatingMotion);
      floating.addEventListener('focusin', hold); floating.addEventListener('focusout', floatingMotion);
      if (window.ScrollTrigger) tracker = ScrollTrigger.create({ id: 'sune-bmo-guide', start: 0, end: 'max', onUpdate: queue, onRefresh: queue });
      else window.addEventListener('scroll', queue, { passive: true });
      window.addEventListener('pointermove', look, { passive: true });
      document.addEventListener('pointerleave', resetLook);
      window.addEventListener('blur', resetLook);
      window.addEventListener('sune:portalvisibility', queue); window.addEventListener('resize', queue);
      window.addEventListener('sune:motionchange', change); document.addEventListener('visibilitychange', change); reduced.addEventListener('change', change);
      update();
      return () => {
        disposed = true; cancelAnimationFrame(frame); cancelAnimationFrame(coverFrame); covers.disconnect(); tracker?.kill(); floatTween?.kill(); entryTween?.kill(); messageTween?.kill(); xTo?.tween.kill(); yTo?.tween.kill(); sphere?.dispose(); widget.remove();
        window.removeEventListener('pointermove', look); document.removeEventListener('pointerleave', resetLook); window.removeEventListener('blur', resetLook);
        window.removeEventListener('scroll', queue); window.removeEventListener('resize', queue); window.removeEventListener('sune:portalvisibility', queue);
        window.removeEventListener('sune:motionchange', change); document.removeEventListener('visibilitychange', change); reduced.removeEventListener('change', change);
      };
    }
  };
})();

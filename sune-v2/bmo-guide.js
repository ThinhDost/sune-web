(function () {
  'use strict';

  function buildStories(t) {
    return [
      {
        selector: '#end-journey',
        character: 'sora',
        speaker: 'Sora · Builder',
        section: '01 / END PORTAL',
        pxIdle: 'assets/characters/pixel/sora/sora_px_happy.png',
        pxTalk: 'assets/characters/pixel/sora/sora_px_happy_talk.png',
        line: t('* Stepping through the End Portal… keep your Hanko seal ready.', '* Đang đi qua Cổng End nè… nhớ giữ chắc con dấu Hanko nhé.')
      },
      {
        selector: '#console-feature',
        character: 'sora',
        speaker: 'Sora · Builder',
        section: '02 / COMMAND DECK',
        pxIdle: 'assets/characters/pixel/sora/sora_px_manic.png',
        pxTalk: 'assets/characters/pixel/sora/sora_px_manic_talk.png',
        line: t('* Try /fill 531k or Revoke 401! Test how hard the gate holds.', '* Thử bấm /fill 531k hoặc Thu hồi 401 đi! Xem cổng chặn gắt cỡ nào.')
      },
      {
        selector: '#architecture',
        character: 'shiro',
        speaker: 'Shiro · Steward',
        section: '03 / ROLE ISOLATION',
        pxIdle: 'assets/characters/pixel/shiro/shiro_px_smug.png',
        pxTalk: 'assets/characters/pixel/shiro/shiro_px_smug_talk.png',
        line: t('* Separate grants. Even if Sora hits 401, I still read 19.9 TPS.', '* Quyền tách riêng. Dù Sora ăn 401, mình vẫn đọc 19.9 TPS bình thường.')
      },
      {
        selector: '#setup',
        character: 'shiro',
        speaker: 'Shiro · Steward',
        section: '04 / OUTBOUND RCON',
        pxIdle: 'assets/characters/pixel/shiro/shiro_px_neutral.png',
        pxTalk: 'assets/characters/pixel/shiro/shiro_px_neutral_talk.png',
        line: t('* Outbound connector keeps RCON port 25575 closed on your host.', '* Connector chủ động giữ cổng RCON 25575 đóng kín trên máy host.')
      },
      {
        selector: '.closing',
        character: 'sora',
        speaker: 'Sora · Builder',
        section: '05 / PLAY TOGETHER',
        pxIdle: 'assets/characters/pixel/sora/sora_px_happy.png',
        pxTalk: 'assets/characters/pixel/sora/sora_px_happy_talk.png',
        line: t('* Ready to try it for real? Sign in with Discord or open the demo.', '* Sẵn sàng thử thật chưa? Đăng nhập Discord hoặc mở bảng demo ngay nhé.')
      }
    ];
  }

  const CharacterGuide = {
    bind(root, state, api) {
      const hero = root.querySelector('#hero-top');
      if (!hero) return () => {};
      const t = api.t;
      const stories = buildStories(t)
        .map(item => ({ ...item, element: root.querySelector(item.selector) }))
        .filter(item => item.element);
      if (!stories.length) return () => {};

      const reduced = matchMedia('(prefers-reduced-motion: reduce)');
      const widget = document.createElement('aside');
      widget.className = 'ss-scroll-companion';
      widget.dataset.character = stories[0].character;
      widget.hidden = true;
      widget.setAttribute('aria-label', t('Sora and Shiro section companion', 'Trợ lý Sora và Shiro theo từng mục'));
      widget.innerHTML = `
        <button type="button" class="ss-companion-avatar" data-companion-toggle aria-expanded="true" aria-controls="ss-companion-card" aria-label="${t('Toggle character note', 'Thu gọn hoặc mở ghi chú nhân vật')}">
          <img data-companion-px src="${stories[0].pxIdle}" alt="${stories[0].speaker}" width="48" height="48" decoding="async">
        </button>
        <div class="ss-companion-card" id="ss-companion-card">
          <div class="ss-companion-head">
            <strong data-companion-speaker>${stories[0].speaker}</strong>
            <span data-companion-section>${stories[0].section}</span>
            <button type="button" class="ss-companion-close" data-companion-close aria-label="${t('Collapse companion', 'Thu gọn trợ lý')}">×</button>
          </div>
          <p class="ss-companion-line" data-companion-line aria-live="polite">${stories[0].line}</p>
        </div>`;
      root.append(widget);

      const toggleBtn = widget.querySelector('[data-companion-toggle]');
      const closeBtn = widget.querySelector('[data-companion-close]');
      const card = widget.querySelector('#ss-companion-card');
      const pxImg = widget.querySelector('[data-companion-px]');
      const speakerEl = widget.querySelector('[data-companion-speaker]');
      const sectionEl = widget.querySelector('[data-companion-section]');
      const lineEl = widget.querySelector('[data-companion-line]');

      let collapsed = Boolean(state.companionCollapsed);
      let activeStory = null;
      let talkTimer = 0;
      let raf = 0;
      let disposed = false;

      function applyCollapsed(next) {
        collapsed = next;
        state.companionCollapsed = next;
        widget.classList.toggle('is-collapsed', next);
        card.hidden = next;
        toggleBtn.setAttribute('aria-expanded', String(!next));
      }
      applyCollapsed(collapsed);

      function applyStory(story) {
        if (!story || activeStory === story) return;
        activeStory = story;
        widget.dataset.character = story.character;
        if (speakerEl) speakerEl.textContent = story.speaker;
        if (sectionEl) sectionEl.textContent = story.section;
        if (lineEl) lineEl.textContent = story.line;
        if (pxImg) {
          pxImg.alt = story.speaker;
          clearTimeout(talkTimer);
          const allowMotion = !reduced.matches && !state.livingMotion?.paused;
          if (allowMotion && !collapsed) {
            pxImg.setAttribute('src', story.pxTalk);
            talkTimer = setTimeout(() => {
              if (!disposed) pxImg.setAttribute('src', story.pxIdle);
            }, 420);
          } else {
            pxImg.setAttribute('src', story.pxIdle);
          }
        }
      }

      function update() {
        if (disposed) return;
        // Hide while the hero Deltarune box is still visible to avoid duplicating dialogue.
        const heroBottom = hero.getBoundingClientRect().bottom;
        const show = heroBottom < 140;
        widget.hidden = !show;
        if (!show) return;

        const probeY = window.innerHeight * 0.48;
        let chosen = stories[0];
        for (const candidate of stories) {
          if (candidate.element.getBoundingClientRect().top <= probeY) {
            chosen = candidate;
          }
        }
        if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 12) {
          chosen = stories[stories.length - 1];
        }
        applyStory(chosen);
      }

      const schedule = () => {
        if (raf || disposed) return;
        raf = requestAnimationFrame(() => {
          raf = 0;
          update();
        });
      };

      const onToggle = () => applyCollapsed(!collapsed);
      const onClose = () => {
        applyCollapsed(true);
        toggleBtn.focus({ preventScroll: true });
      };
      const onKeydown = (event) => {
        if (event.key === 'Escape' && !collapsed) {
          event.preventDefault();
          onClose();
        }
      };

      toggleBtn.addEventListener('click', onToggle);
      closeBtn.addEventListener('click', onClose);
      widget.addEventListener('keydown', onKeydown);
      window.addEventListener('scroll', schedule, { passive: true });
      window.addEventListener('resize', schedule, { passive: true });
      update();

      return () => {
        disposed = true;
        cancelAnimationFrame(raf);
        clearTimeout(talkTimer);
        toggleBtn.removeEventListener('click', onToggle);
        closeBtn.removeEventListener('click', onClose);
        widget.removeEventListener('keydown', onKeydown);
        window.removeEventListener('scroll', schedule);
        window.removeEventListener('resize', schedule);
        widget.remove();
      };
    }
  };

  window.SuneCharacterGuide = CharacterGuide;
  window.SuneBMO = CharacterGuide;
})();

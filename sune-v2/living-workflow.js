(function () {
  'use strict';

  const phases = ['idle', 'reading', 'proposing', 'waiting', 'running', 'auditing', 'complete', 'cancelled'];
  const durations = { reading: 2400, proposing: 2600, waiting: 2600, running: 2200, auditing: 1800 };
  const next = { reading: 'proposing', proposing: 'waiting', waiting: 'running', running: 'auditing', auditing: 'complete' };

  function model(state) {
    if (!state.livingWorkflow || !phases.includes(state.livingWorkflow.phase)) {
      state.livingWorkflow = { phase: 'idle', remaining: 0, approved: false, mode: 'auto', progress: 0 };
    }
    state.livingWorkflow.mode ||= 'auto';
    return state.livingWorkflow;
  }

  window.SuneWorkflow = {
    render(state, api) {
      const t = api.t, i = api.icon;
      const saved = model(state);
      const steps = [
        t('Read snapshot', 'Đọc tình trạng'),
        t('Plan safely', 'Lên kế hoạch'),
        t('Your approval', 'Bạn phê duyệt'),
        t('Save world', 'Lưu thế giới'),
        t('Review audit', 'Xem nhật ký')
      ];
      return `<section id="workflow-demo" class="section living-workflow" aria-labelledby="living-workflow-heading" data-workflow-phase="${saved.phase}">
        <div class="wrap">
          <div class="living-workflow-intro">
            <div><div class="eyebrow section-label">${t('A WORKFLOW YOU CAN TRY', 'QUY TRÌNH BẠN CÓ THỂ THỬ')}</div><h2 id="living-workflow-heading">${t('Sune proposes.<br>You decide.', 'Sune đề xuất.<br>Bạn quyết định.')}</h2></div>
            <p>${t('Watch a world save unfold automatically, including an example approval. Switch to “Try it yourself” to review and approve each action.', 'Xem luồng lưu thế giới tự chạy, bao gồm phê duyệt minh họa. Chọn “Tự thử” để tự kiểm tra và phê duyệt thao tác.')}</p>
          </div>
          <div class="living-workflow-surface">
            <div class="living-workflow-top"><span class="living-workflow-demo-label">${i('play', 15)}<span data-workflow-mode></span></span><span class="living-workflow-server">${i('server', 15)}Boreal Survival</span></div>
            <div class="living-workflow-request"><span>${t('YOUR REQUEST', 'YÊU CẦU CỦA BẠN')}</span><p>“${t('Prepare my server for maintenance.', 'Chuẩn bị máy chủ của tôi để bảo trì.')}”</p></div>
            <ol class="living-workflow-steps" aria-label="${t('Demo workflow steps', 'Các bước của quy trình mẫu')}">${steps.map((label, index) => `<li data-workflow-step="${index}"><span class="living-workflow-step-number" aria-hidden="true">0${index + 1}</span><span>${label}</span><span class="living-workflow-step-state"></span></li>`).join('')}</ol>
            <div class="living-workflow-progress" aria-hidden="true"><span data-workflow-progress></span></div>
            <div class="living-workflow-detail">
              <div class="living-workflow-message">
                <div class="living-workflow-phase-label">${i('shield', 17)}<span data-workflow-phase-label></span></div>
                <div class="living-workflow-status" role="status" aria-live="polite" aria-atomic="true" tabindex="-1"><h3 data-workflow-title></h3><p data-workflow-description></p></div>
                <div class="living-workflow-command"><span>${t('PROPOSED COMMAND', 'LỆNH ĐỀ XUẤT')}</span><code>save-all</code><span data-workflow-command-state></span></div>
                <div class="living-workflow-actions">
                  <button type="button" class="button secondary" data-workflow-start>${t('Replay demo', 'Phát lại demo')}${i('refresh', 17)}</button>
                  <button type="button" class="button secondary" data-workflow-manual>${t('Try it yourself', 'Tự thử')}${i('arrow', 17)}</button>
                  <button type="button" class="button primary" data-workflow-approve hidden>${i('check', 17)}${t('Approve simulated save', 'Phê duyệt lưu mẫu')}</button>
                  <button type="button" class="button secondary" data-workflow-cancel hidden>${t('Cancel', 'Hủy')}</button>
                </div>
              </div>
              <div class="living-workflow-evidence">
                <span class="living-workflow-evidence-label">${t('SAMPLE SERVER SNAPSHOT', 'TÌNH TRẠNG MÁY CHỦ MẪU')}</span>
                <dl><div><dt>${t('Tick rate', 'Tốc độ tick')}</dt><dd><span data-workflow-tps aria-hidden="true">19.9</span><span class="motion-sr-only">19.9</span> <small>TPS</small></dd></div><div><dt>${t('Players online', 'Người chơi trực tuyến')}</dt><dd><span data-workflow-players aria-hidden="true">3</span><span class="motion-sr-only">3</span> <small>/ 50</small></dd></div></dl>
                <p class="living-workflow-guard">${i('lock', 17)}<span>${t('Restart stays blocked while 3 players are online. Only a world save is proposed.', 'Khởi động lại bị chặn khi 3 người chơi còn trực tuyến. Chỉ đề xuất lưu thế giới.')}</span></p>
                <div class="living-workflow-audit" hidden><span>${t('SIMULATED AUDIT', 'NHẬT KÝ MÔ PHỎNG')}</span><ol data-workflow-audit></ol></div>
              </div>
            </div>
            <div class="living-workflow-foot">${i('shield', 15)}<p>${t('This is a local simulation. It sends no commands and makes no changes to your server.', 'Đây là mô phỏng cục bộ. Không gửi lệnh hoặc thay đổi máy chủ của bạn.')}</p><span data-workflow-suspended hidden>${t('Paused while out of view', 'Tạm dừng khi ngoài vùng nhìn')}</span></div>
          </div>
        </div>
      </section>`;
    },

    bind(root, state, api) {
      const section = root.querySelector('#workflow-demo');
      if (!section) return () => {};
      const t = api.t, esc = api.escape, saved = model(state);
      const reduced = matchMedia('(prefers-reduced-motion: reduce)');
      const status = section.querySelector('.living-workflow-status');
      const viewportTarget = section.querySelector('.living-workflow-detail');
      const start = section.querySelector('[data-workflow-start]');
      const manual = section.querySelector('[data-workflow-manual]');
      const approve = section.querySelector('[data-workflow-approve]');
      const cancel = section.querySelector('[data-workflow-cancel]');
      const progress = section.querySelector('[data-workflow-progress]');
      let timeline, transition, fallbackTimer, fallbackStarted, disposed = false;
      let inView = visibleNow();
      saved.progress ||= 0;

      function visibleNow() {
        const box = viewportTarget.getBoundingClientRect();
        return box.bottom > 100 && box.top < innerHeight * .86;
      }
      function active() { return !disposed && section.isConnected && root.contains(section); }
      function paused() { return !!state.livingMotion?.paused; }
      function canAdvance() { return active() && inView && !section.closest('.end-destination')?.inert && !document.hidden && !paused(); }
      function timed() { return !!next[saved.phase] && (saved.phase !== 'waiting' || saved.mode === 'auto'); }
      function stopClock() {
        timeline?.kill(); timeline = null;
        if (fallbackTimer) {
          clearTimeout(fallbackTimer);
          saved.remaining = Math.max(0, saved.remaining - (performance.now() - fallbackStarted));
          fallbackTimer = null;
        }
      }
      function visualProgress() {
        const index = { idle: 0, reading: 0, proposing: 1, waiting: 2, running: 3, auditing: 4, complete: 5, cancelled: 2 }[saved.phase];
        const fraction = (index + (timed() ? saved.progress : 0)) / 5;
        progress.style.transform = `scaleX(${Math.min(1, fraction)})`;
        if (saved.phase === 'reading' && !reduced.matches) {
          const value = window.gsap ? gsap.parseEase('power2.out')(Math.min(1, saved.progress * 2)) : saved.progress;
          section.querySelector('[data-workflow-tps]').textContent = (19.9 * value).toFixed(1);
          section.querySelector('[data-workflow-players]').textContent = String(Math.round(3 * value));
        }
      }
      function setPhase(phase) {
        stopClock();
        saved.phase = phase; saved.progress = 0;
        saved.remaining = durations[phase] || 0;
        if (['idle', 'reading', 'cancelled'].includes(phase)) saved.approved = false;
        paint(true); schedule();
      }
      function schedule() {
        if (!canAdvance() || !timed()) { timeline?.pause(); return; }
        if (timeline) { timeline.play(); return; }
        const expected = saved.phase;
        const finish = () => {
          timeline = null; fallbackTimer = null;
          if (!canAdvance() || saved.phase !== expected) return;
          saved.remaining = 0;
          setPhase(next[expected]);
        };
        if (window.gsap) {
          const clock = { progress: saved.progress };
          timeline = gsap.timeline({ onComplete: finish });
          timeline.to(clock, {
            progress: 1, duration: saved.remaining / 1000, ease: 'none',
            onUpdate: () => {
              saved.progress = clock.progress;
              saved.remaining = durations[expected] * (1 - clock.progress);
              visualProgress();
            }
          });
        } else if (!fallbackTimer) {
          fallbackStarted = performance.now();
          fallbackTimer = setTimeout(finish, saved.remaining);
        }
      }
      function settleReduced() {
        if (!reduced.matches || !canAdvance()) return;
        if (saved.mode === 'auto' && !['complete', 'cancelled'].includes(saved.phase)) setPhase('complete');
        else if (['reading', 'proposing'].includes(saved.phase)) setPhase('waiting');
        else if (['running', 'auditing'].includes(saved.phase) && saved.approved) setPhase('complete');
      }
      function content() {
        const auto = saved.mode === 'auto';
        return {
          idle: [t('AUTOMATIC WALKTHROUGH', 'DEMO TỰ ĐỘNG'), t('One request. A careful plan.', 'Một yêu cầu. Kế hoạch cẩn trọng.'), t('The demo starts when it comes into view. All actions and approvals shown here are examples.', 'Demo bắt đầu khi xuất hiện trên màn hình. Mọi thao tác và phê duyệt ở đây đều là minh họa.')],
          reading: [t('READ-ONLY CHECK', 'KIỂM TRA CHỈ ĐỌC'), t('Reading the sample snapshot…', 'Đang đọc tình trạng mẫu…'), t('Sune checks server health and the player count before planning maintenance.', 'Sune kiểm tra tình trạng máy chủ và số người chơi trước khi lên kế hoạch bảo trì.')],
          proposing: [t('SAFE MAINTENANCE PLAN', 'KẾ HOẠCH BẢO TRÌ AN TOÀN'), t('Three players are still online.', 'Vẫn còn ba người chơi trực tuyến.'), t('A restart would interrupt them. Sune proposes save-all instead, then requests approval.', 'Khởi động lại sẽ gián đoạn người chơi. Sune đề xuất save-all và yêu cầu phê duyệt.')],
          waiting: [auto ? t('EXAMPLE APPROVAL', 'PHÊ DUYỆT MINH HỌA') : t('WAITING FOR YOUR APPROVAL', 'CHỜ BẠN PHÊ DUYỆT'), auto ? t('A sample owner reviews the save.', 'Chủ máy chủ mẫu kiểm tra thao tác lưu.') : t('Review the world save.', 'Kiểm tra thao tác lưu thế giới.'), auto ? t('This walkthrough illustrates an owner approving save-all. Try it yourself to make the decision manually.', 'Demo minh họa chủ máy chủ phê duyệt save-all. Chọn Tự thử để tự quyết định.') : t('Approve the simulation or cancel. It stays here until you decide.', 'Phê duyệt mô phỏng hoặc hủy. Demo chờ ở bước này cho đến khi bạn quyết định.')],
          running: [auto ? t('SIMULATED APPROVAL', 'PHÊ DUYỆT MÔ PHỎNG') : t('APPROVAL RECEIVED', 'ĐÃ NHẬN PHÊ DUYỆT'), t('Simulating the world save…', 'Đang mô phỏng lưu thế giới…'), auto ? t('The example approval is complete. Preparing a sample result for save-all.', 'Đã hoàn tất phê duyệt minh họa. Đang chuẩn bị kết quả mẫu cho save-all.') : t('Your approval has been recorded. Preparing a sample result for save-all.', 'Đã ghi nhận phê duyệt của bạn. Đang chuẩn bị kết quả mẫu cho save-all.')],
          auditing: [t('REVIEWING THE AUDIT', 'KIỂM TRA NHẬT KÝ'), t('Every step has a record.', 'Mỗi bước đều có bản ghi.'), t('The sample snapshot, approval and result are brought together in one clear audit trail.', 'Tình trạng mẫu, phê duyệt và kết quả được tổng hợp vào một nhật ký rõ ràng.')],
          complete: [t('SIMULATION COMPLETE', 'MÔ PHỎNG HOÀN TẤT'), t('World saved. Players stay online.', 'Đã lưu thế giới. Người chơi vẫn trực tuyến.'), t('Sample result: “Saved the game.” Restart remains blocked. Review the simulated audit.', 'Kết quả mẫu: “Saved the game.” Khởi động lại vẫn bị chặn. Xem nhật ký mô phỏng.')],
          cancelled: [t('REQUEST CANCELLED', 'ĐÃ HỦY YÊU CẦU'), t('Your decision. No save performed.', 'Bạn quyết định. Chưa thực hiện lưu.'), t('The proposed command was cancelled. You can try again whenever you want.', 'Lệnh đề xuất đã bị hủy. Bạn có thể thử lại bất cứ lúc nào.')]
        }[saved.phase];
      }
      function paint(animate = false) {
        if (!active()) return;
        const [label, title, description] = content();
        const running = timed();
        section.dataset.workflowPhase = saved.phase;
        section.dataset.workflowMode = saved.mode;
        section.classList.toggle('workflow-is-running', running);
        section.classList.toggle('workflow-is-suspended', running && !canAdvance());
        section.classList.toggle('workflow-motion-paused', paused());
        section.querySelector('[data-workflow-mode]').textContent = saved.mode === 'auto' ? t('Autoplay demo · Sample data', 'Demo tự chạy · Dữ liệu mô phỏng') : t('Interactive demo · Sample data', 'Demo tương tác · Dữ liệu mô phỏng');
        section.querySelector('[data-workflow-phase-label]').textContent = label;
        section.querySelector('[data-workflow-title]').textContent = title;
        section.querySelector('[data-workflow-description]').textContent = description;
        const step = { idle: -1, reading: 0, proposing: 1, waiting: 2, running: 3, auditing: 4, complete: 5, cancelled: 2 }[saved.phase];
        section.querySelectorAll('[data-workflow-step]').forEach((item, index) => {
          const current = index === step && saved.phase !== 'cancelled', done = index < step;
          item.classList.toggle('is-current', current); item.classList.toggle('is-done', done);
          if (current) item.setAttribute('aria-current', 'step'); else item.removeAttribute('aria-current');
          item.querySelector('.living-workflow-step-state').textContent = done ? t('Done', 'Xong') : current ? t('Current', 'Hiện tại') : '';
        });
        section.querySelector('.living-workflow-command').classList.toggle('is-proposed', !['idle', 'reading'].includes(saved.phase));
        section.querySelector('[data-workflow-command-state]').textContent = ['auditing', 'complete'].includes(saved.phase) ? t('Simulated · Saved', 'Mô phỏng · Đã lưu') : saved.phase === 'cancelled' ? t('Cancelled', 'Đã hủy') : saved.phase === 'running' ? t('Approved · Simulating', 'Đã duyệt · Đang mô phỏng') : t('Approval required', 'Cần phê duyệt');
        start.hidden = !['complete', 'cancelled'].includes(saved.phase);
        manual.hidden = saved.mode !== 'auto' && !['complete', 'cancelled'].includes(saved.phase);
        manual.textContent = t('Try it yourself', 'Tự thử');
        approve.hidden = cancel.hidden = saved.phase !== 'waiting' || saved.mode === 'auto';
        section.querySelector('[data-workflow-suspended]').hidden = !running || canAdvance();
        const audit = section.querySelector('.living-workflow-audit');
        audit.hidden = !['auditing', 'complete', 'cancelled'].includes(saved.phase);
        const entries = saved.phase === 'cancelled' ? [t('Read-only snapshot checked', 'Đã kiểm tra tình trạng chỉ đọc'), t('User cancelled the proposed save', 'Người dùng đã hủy đề xuất lưu'), t('No command executed', 'Chưa thực hiện lệnh')] : [
          t('Read-only snapshot checked', 'Đã kiểm tra tình trạng chỉ đọc'),
          saved.mode === 'auto' ? t('Example approval of save-all (simulated)', 'Phê duyệt save-all minh họa (mô phỏng)') : t('User approved save-all', 'Người dùng đã phê duyệt save-all'),
          t('Simulated result: Saved the game.', 'Kết quả mô phỏng: Saved the game.')
        ];
        section.querySelector('[data-workflow-audit]').innerHTML = entries.map((entry, index) => `<li><span>0${index + 1}</span>${esc(entry)}</li>`).join('');
        if (saved.phase !== 'reading' || reduced.matches) {
          section.querySelector('[data-workflow-tps]').textContent = '19.9';
          section.querySelector('[data-workflow-players]').textContent = '3';
        }
        visualProgress();
        if (animate && window.gsap && !reduced.matches && canAdvance()) {
          transition?.kill();
          transition = gsap.timeline();
          transition.fromTo(status, { opacity: .4, y: 8 }, { opacity: 1, y: 0, duration: .45, ease: 'power2.out', clearProps: 'opacity,transform' });
          if (!audit.hidden) transition.fromTo(audit.querySelectorAll('li'), { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: .4, stagger: .09, clearProps: 'opacity,transform' }, 0);
        }
      }
      function click(event) {
        const button = event.target.closest('button');
        if (!active() || document.hidden || !button || button.hidden || button.disabled) return;
        inView = visibleNow();
        if (button === start || button === manual) {
          saved.mode = button === start ? 'auto' : 'manual';
          saved.approved = false;
          setPhase(reduced.matches ? saved.mode === 'auto' ? 'complete' : 'waiting' : 'reading');
        } else if (button === approve && saved.phase === 'waiting' && saved.mode === 'manual') {
          saved.approved = true;
          setPhase(reduced.matches ? 'complete' : 'running');
        } else if (button === cancel && saved.phase === 'waiting' && saved.mode === 'manual') setPhase('cancelled');
        else return;
        status.focus({ preventScroll: true });
      }
      function visibility() {
        inView = visibleNow();
        if (!canAdvance()) {
          timeline?.pause();
          transition?.progress(1);
          if (fallbackTimer) stopClock();
        }
        if (saved.phase === 'idle' && canAdvance()) setPhase(reduced.matches ? 'complete' : 'reading');
        settleReduced(); paint(); schedule();
      }
      const observer = new IntersectionObserver(visibility, { threshold: [0, .1, .5, 1], rootMargin: '-100px 0px -14% 0px' });
      observer.observe(viewportTarget);
      section.addEventListener('click', click);
      document.addEventListener('visibilitychange', visibility);
      window.addEventListener('sune:motionchange', visibility);
      window.addEventListener('sune:portalvisibility', visibility);
      window.addEventListener('resize', visibility);
      reduced.addEventListener('change', visibility);
      // Autoplay approvals are illustrations; only the manual mode records user approval.
      if (saved.mode === 'manual' && ['running', 'auditing', 'complete'].includes(saved.phase) && !saved.approved) {
        saved.phase = 'waiting'; saved.remaining = 0;
      }
      paint(); visibility();
      return () => {
        stopClock(); transition?.kill(); disposed = true;
        observer.disconnect();
        section.removeEventListener('click', click);
        document.removeEventListener('visibilitychange', visibility);
        window.removeEventListener('sune:motionchange', visibility);
        window.removeEventListener('sune:portalvisibility', visibility);
        window.removeEventListener('resize', visibility);
        reduced.removeEventListener('change', visibility);
      };
    }
  };
})();

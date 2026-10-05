(function () {
  'use strict';

  const phases = ['idle', 'reading', 'proposing', 'waiting', 'running', 'complete', 'cancelled'];
  const durations = { reading: 900, proposing: 1000, running: 1100 };
  const next = { reading: 'proposing', proposing: 'waiting', running: 'complete' };

  function model(state) {
    if (!state.livingWorkflow || !phases.includes(state.livingWorkflow.phase)) {
      state.livingWorkflow = { phase: 'idle', remaining: 0, approved: false };
    }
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
            <p>${t('Prepare a world save together. Follow the checks, inspect the plan, and approve the next step yourself.', 'Cùng chuẩn bị lưu thế giới. Theo dõi kiểm tra, xem kế hoạch và tự phê duyệt bước tiếp theo.')}</p>
          </div>
          <div class="living-workflow-surface">
            <div class="living-workflow-top"><span class="living-workflow-demo-label">${i('play', 15)}${t('Interactive demo · Sample data', 'Demo tương tác · Dữ liệu mô phỏng')}</span><span class="living-workflow-server">${i('server', 15)}Boreal Survival</span></div>
            <div class="living-workflow-request"><span>${t('YOUR REQUEST', 'YÊU CẦU CỦA BẠN')}</span><p>“${t('Prepare my server for maintenance.', 'Chuẩn bị máy chủ của tôi để bảo trì.')}”</p></div>
            <ol class="living-workflow-steps" aria-label="${t('Demo workflow steps', 'Các bước của quy trình mẫu')}">${steps.map((label, index) => `<li data-workflow-step="${index}"><span class="living-workflow-step-number" aria-hidden="true">0${index + 1}</span><span>${label}</span><span class="living-workflow-step-state"></span></li>`).join('')}</ol>
            <div class="living-workflow-detail">
              <div class="living-workflow-message">
                <div class="living-workflow-phase-label">${i('shield', 17)}<span data-workflow-phase-label></span></div>
                <div class="living-workflow-status" role="status" aria-live="polite" aria-atomic="true" tabindex="-1"><h3 data-workflow-title></h3><p data-workflow-description></p></div>
                <div class="living-workflow-command"><span>${t('PROPOSED COMMAND', 'LỆNH ĐỀ XUẤT')}</span><code>save-all</code><span data-workflow-command-state></span></div>
                <div class="living-workflow-actions">
                  <button type="button" class="button primary" data-workflow-start>${t('Try this scenario', 'Thử tình huống')}${i('arrow', 17)}</button>
                  <button type="button" class="button primary" data-workflow-approve hidden>${i('check', 17)}${t('Approve simulated save', 'Phê duyệt lưu mẫu')}</button>
                  <button type="button" class="button secondary" data-workflow-cancel hidden>${t('Cancel', 'Hủy')}</button>
                </div>
              </div>
              <div class="living-workflow-evidence">
                <span class="living-workflow-evidence-label">${t('SAMPLE SERVER SNAPSHOT', 'TÌNH TRẠNG MÁY CHỦ MẪU')}</span>
                <dl><div><dt>${t('Tick rate', 'Tốc độ tick')}</dt><dd>19.9 <small>TPS</small></dd></div><div><dt>${t('Players online', 'Người chơi trực tuyến')}</dt><dd>3 <small>/ 50</small></dd></div></dl>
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
      const t = api.t, esc = api.escape;
      const saved = model(state);
      const reduced = matchMedia('(prefers-reduced-motion: reduce)');
      const status = section.querySelector('.living-workflow-status');
      const start = section.querySelector('[data-workflow-start]');
      const approve = section.querySelector('[data-workflow-approve]');
      const cancel = section.querySelector('[data-workflow-cancel]');
      let timer = null, startedAt = 0, disposed = false;
      let inView = visibleNow();

      function visibleNow() {
        const box = section.getBoundingClientRect();
        return box.bottom > 0 && box.top < window.innerHeight && box.right > 0 && box.left < window.innerWidth;
      }
      function active() {
        return !disposed && section.isConnected && root.contains(section);
      }
      function canAdvance() {
        return active() && inView && !document.hidden;
      }
      function pauseTimer() {
        if (timer !== null) {
          clearTimeout(timer);
          saved.remaining = Math.max(0, saved.remaining - (performance.now() - startedAt));
          timer = null;
        }
      }
      function setPhase(phase) {
        pauseTimer();
        saved.phase = phase;
        saved.remaining = durations[phase] || 0;
        if (phase === 'idle' || phase === 'reading' || phase === 'cancelled') saved.approved = false;
        paint();
        schedule();
      }
      function schedule() {
        if (!canAdvance() || timer !== null || !next[saved.phase]) return;
        const expected = saved.phase;
        startedAt = performance.now();
        timer = setTimeout(() => {
          timer = null;
          saved.remaining = 0;
          if (!active() || saved.phase !== expected) return;
          if (!canAdvance()) { paint(); return; }
          setPhase(next[expected]);
        }, Math.max(0, saved.remaining));
      }
      function applyReducedMotion() {
        if (!reduced.matches || !active()) return;
        if (saved.phase === 'reading' || saved.phase === 'proposing') setPhase('waiting');
        else if (saved.phase === 'running') setPhase('complete');
      }
      function content() {
        return {
          idle: [t('YOU ARE IN CONTROL', 'BẠN GIỮ QUYỀN KIỂM SOÁT'), t('One request. A careful plan.', 'Một yêu cầu. Kế hoạch cẩn trọng.'), t('Start the scenario to see how Sune reads the sample server and asks before taking action.', 'Bắt đầu tình huống để xem Sune đọc dữ liệu máy chủ mẫu và hỏi trước khi thao tác.')],
          reading: [t('READ-ONLY CHECK', 'KIỂM TRA CHỈ ĐỌC'), t('Reading the sample snapshot…', 'Đang đọc tình trạng mẫu…'), t('Sune checks server health and the player count before planning maintenance.', 'Sune kiểm tra tình trạng máy chủ và số người chơi trước khi lên kế hoạch bảo trì.')],
          proposing: [t('SAFE MAINTENANCE PLAN', 'KẾ HOẠCH BẢO TRÌ AN TOÀN'), t('Three players are still online.', 'Vẫn còn ba người chơi trực tuyến.'), t('A restart would interrupt them. Sune proposes save-all instead, then waits for your approval.', 'Khởi động lại sẽ gián đoạn người chơi. Sune đề xuất save-all và chờ bạn phê duyệt.')],
          waiting: [t('WAITING FOR YOUR APPROVAL', 'CHỜ BẠN PHÊ DUYỆT'), t('Review the world save.', 'Kiểm tra thao tác lưu thế giới.'), t('The sample command saves world data without restarting. Approve the simulation or cancel; nothing runs on its own.', 'Lệnh mẫu lưu dữ liệu thế giới mà không khởi động lại. Phê duyệt mô phỏng hoặc hủy; không thao tác nào tự chạy.')],
          running: [t('APPROVAL RECEIVED', 'ĐÃ NHẬN PHÊ DUYỆT'), t('Simulating the world save…', 'Đang mô phỏng lưu thế giới…'), t('Your approval has been recorded. The demo is preparing a sample result for save-all.', 'Đã ghi nhận phê duyệt của bạn. Demo đang chuẩn bị kết quả mẫu cho save-all.')],
          complete: [t('SIMULATION COMPLETE', 'MÔ PHỎNG HOÀN TẤT'), t('World saved. Players stay online.', 'Đã lưu thế giới. Người chơi vẫn trực tuyến.'), t('Sample result: “Saved the game.” Restart remains blocked. Review the simulated audit below.', 'Kết quả mẫu: “Saved the game.” Khởi động lại vẫn bị chặn. Xem nhật ký mô phỏng bên cạnh.')],
          cancelled: [t('REQUEST CANCELLED', 'ĐÃ HỦY YÊU CẦU'), t('Your decision. No save performed.', 'Bạn quyết định. Chưa thực hiện lưu.'), t('The proposed command was cancelled before execution. You can replay the scenario whenever you want.', 'Lệnh đề xuất đã bị hủy trước khi thực hiện. Bạn có thể thử lại tình huống bất cứ lúc nào.')]
        }[saved.phase];
      }
      function paint() {
        if (!active()) return;
        const [label, title, description] = content();
        const running = !!next[saved.phase];
        section.dataset.workflowPhase = saved.phase;
        section.classList.toggle('workflow-is-running', running);
        section.classList.toggle('workflow-is-suspended', running && (!inView || document.hidden));
        section.classList.toggle('workflow-motion-paused', document.documentElement.classList.contains('living-motion-paused') || root.classList.contains('living-motion-paused'));
        section.querySelector('[data-workflow-phase-label]').textContent = label;
        section.querySelector('[data-workflow-title]').textContent = title;
        section.querySelector('[data-workflow-description]').textContent = description;
        const step = { idle: -1, reading: 0, proposing: 1, waiting: 2, running: 3, complete: 5, cancelled: 2 }[saved.phase];
        section.querySelectorAll('[data-workflow-step]').forEach((item, index) => {
          const current = index === step && saved.phase !== 'cancelled';
          const done = index < step;
          item.classList.toggle('is-current', current);
          item.classList.toggle('is-done', done);
          if (current) item.setAttribute('aria-current', 'step'); else item.removeAttribute('aria-current');
          item.querySelector('.living-workflow-step-state').textContent = done ? t('Done', 'Xong') : current ? t('Current', 'Hiện tại') : '';
        });
        const showCommand = !['idle', 'reading'].includes(saved.phase);
        section.querySelector('.living-workflow-command').classList.toggle('is-proposed', showCommand);
        section.querySelector('[data-workflow-command-state]').textContent = saved.phase === 'complete' ? t('Simulated · Saved', 'Mô phỏng · Đã lưu') : saved.phase === 'cancelled' ? t('Cancelled', 'Đã hủy') : saved.phase === 'running' ? t('Approved · Simulating', 'Đã duyệt · Đang mô phỏng') : t('Approval required', 'Cần phê duyệt');
        start.hidden = !['idle', 'complete', 'cancelled'].includes(saved.phase);
        start.innerHTML = (saved.phase === 'idle' ? t('Try this scenario', 'Thử tình huống') : t('Replay scenario', 'Thử lại tình huống')) + api.icon(saved.phase === 'idle' ? 'arrow' : 'refresh', 17);
        approve.hidden = saved.phase !== 'waiting';
        cancel.hidden = saved.phase !== 'waiting';
        section.querySelector('[data-workflow-suspended]').hidden = !running || inView && !document.hidden;
        const audit = section.querySelector('.living-workflow-audit');
        audit.hidden = saved.phase !== 'complete' && saved.phase !== 'cancelled';
        const entries = saved.phase === 'cancelled' ? [
          t('Read-only snapshot checked', 'Đã kiểm tra tình trạng chỉ đọc'),
          t('User cancelled the proposed save', 'Người dùng đã hủy đề xuất lưu'),
          t('No command executed', 'Chưa thực hiện lệnh')
        ] : [
          t('Read-only snapshot checked', 'Đã kiểm tra tình trạng chỉ đọc'),
          t('User approved save-all', 'Người dùng đã phê duyệt save-all'),
          t('Simulated result: Saved the game.', 'Kết quả mô phỏng: Saved the game.')
        ];
        section.querySelector('[data-workflow-audit]').innerHTML = entries.map((entry, index) => `<li><span>0${index + 1}</span>${esc(entry)}</li>`).join('');
      }
      function click(event) {
        if (!active() || document.hidden || !inView) return;
        const button = event.target.closest('button');
        if (!button || !section.contains(button) || button.hidden || button.disabled) return;
        if (button === start && ['idle', 'complete', 'cancelled'].includes(saved.phase)) {
          saved.approved = false;
          setPhase(reduced.matches ? 'waiting' : 'reading');
          status.focus({ preventScroll: true });
        } else if (button === approve && saved.phase === 'waiting') {
          saved.approved = true;
          setPhase(reduced.matches ? 'complete' : 'running');
          status.focus({ preventScroll: true });
        } else if (button === cancel && saved.phase === 'waiting') {
          setPhase('cancelled');
          status.focus({ preventScroll: true });
        }
      }
      function visibility() {
        inView = visibleNow();
        if (!canAdvance()) pauseTimer();
        paint();
        schedule();
      }
      const observer = 'IntersectionObserver' in window ? new IntersectionObserver(() => visibility(), { threshold: [0, .05] }) : null;
      observer?.observe(section);
      section.addEventListener('click', click);
      document.addEventListener('visibilitychange', visibility);
      window.addEventListener('sune:motionchange', paint);
      window.addEventListener('resize', visibility);
      if (!observer) window.addEventListener('scroll', visibility, { passive: true });
      reduced.addEventListener('change', applyReducedMotion);
      // Older snapshots never imply approval: only the current Approve button can start a save.
      if (['running', 'complete'].includes(saved.phase) && !saved.approved) {
        saved.phase = 'waiting';
        saved.remaining = 0;
      }
      paint();
      applyReducedMotion();
      schedule();
      return () => {
        pauseTimer();
        disposed = true;
        observer?.disconnect();
        section.removeEventListener('click', click);
        document.removeEventListener('visibilitychange', visibility);
        window.removeEventListener('sune:motionchange', paint);
        window.removeEventListener('resize', visibility);
        window.removeEventListener('scroll', visibility);
        reduced.removeEventListener('change', applyReducedMotion);
      };
    }
  };
})();

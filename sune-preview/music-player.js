(function () {
  'use strict';
  const tracks = (window.SunePlaylist || []).filter(track => typeof track.title === 'string' && typeof track.src === 'string');
  if (!tracks.length) return;
  const read = (key, fallback) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
  const save = (key, value) => { try { localStorage.setItem(key, String(value)); } catch { /* Playback works without storage. */ } };
  const number = (value, fallback, max) => Number.isFinite(Number(value)) ? Math.min(max, Math.max(0, Number(value))) : fallback;
  let selected = Math.floor(number(read('sune-music-track', 0), 0, tracks.length - 1));
  let loaded = -1, loading = false, error = '', requested = false, requestVersion = 0, opened = false;
  const audio = document.createElement('audio');
  audio.id = 'sune-audio';
  audio.preload = 'none';
  audio.volume = number(read('sune-music-volume', .2), .2, 1);
  audio.muted = read('sune-music-muted', 'false') === 'true';
  const icon = name => window.SuneIcons.render(name, 22);
  const root = document.createElement('div');
  root.id = 'sune-music';
  root.className = 'sune-music';
  root.innerHTML = `<section class="music-panel" id="music-panel" aria-labelledby="music-heading" hidden>
    <header class="music-header"><div><span class="music-eyebrow">SUNE RADIO</span><h2 id="music-heading"></h2></div><button type="button" class="music-icon-button" data-music-close>${icon('close')}</button></header>
    <div class="music-now"><span class="music-art" aria-hidden="true">${icon('music')}</span><div><span class="music-now-label"></span><h3 class="music-title"></h3></div><span class="music-track-count"></span></div>
    <p class="music-status" role="status" aria-live="polite"></p>
    <label class="music-sr-only" for="music-seek"></label><input type="range" id="music-seek" min="0" max="1000" value="0" disabled>
    <div class="music-times" aria-hidden="true"><span data-music-time>0:00</span><span data-music-duration>—:—</span></div>
    <div class="music-transport"><button type="button" class="music-icon-button" data-music-prev>${icon('prev')}</button><button type="button" class="music-play" data-music-play>${icon('play')}</button><button type="button" class="music-icon-button" data-music-next>${icon('next')}</button></div>
    <div class="music-volume"><button type="button" class="music-icon-button" data-music-mute>${icon('volume')}</button><label class="music-sr-only" for="music-volume"></label><input type="range" id="music-volume" min="0" max="100" step="1"><output for="music-volume"></output></div>
    <div class="music-list-heading"><h3></h3><span class="music-loop-note"></span></div><ol class="music-track-list"></ol>
  </section><button type="button" class="music-launcher music-launcher-bmo" data-music-open aria-controls="music-panel" aria-expanded="false"><img class="music-launcher-bmo-art" src="assets/companions/bmo-dancing.gif" alt="" width="500" height="500" decoding="async" aria-hidden="true"><span class="music-launcher-copy"></span><span class="music-equalizer" aria-hidden="true"><i></i><i></i><i></i></span></button>`;
  document.body.append(audio, root);
  document.body.classList.add('has-music');
  const $ = selector => root.querySelector(selector);
  const launcher = $('[data-music-open]'), panel = $('.music-panel'), seek = $('#music-seek'), volume = $('#music-volume');
  const shell = document.createElement('div');
  shell.className = 'music-morph-shell'; shell.hidden = true; shell.setAttribute('aria-hidden', 'true');
  root.prepend(shell);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const launcherArt = launcher.querySelector('.music-launcher-bmo-art');
  const launcherStill = document.createElement('canvas');
  launcherStill.className = 'music-launcher-bmo-still'; launcherStill.hidden = true;
  launcherStill.width = launcherStill.height = 500; launcherStill.setAttribute('aria-hidden', 'true');
  launcher.append(launcherStill);
  function syncLauncherMotion() {
    const freeze = reduced.matches || !!window.SunePreview?.state.livingMotion?.paused;
    if (freeze && launcherArt.naturalWidth) {
      launcherStill.getContext('2d').drawImage(launcherArt, 0, 0, 500, 500);
      launcherStill.hidden = false; launcherArt.hidden = true;
    } else { launcherStill.hidden = true; launcherArt.hidden = false; }
  }
  launcherArt.addEventListener('load', syncLauncherMotion);
  let morph;
  const motionAllowed = () => window.gsap && !reduced.matches && !window.SunePreview?.state.livingMotion?.paused;
  const t = (en, vi) => document.documentElement.lang === 'vi' ? vi : en;
  const time = value => Number.isFinite(value) ? `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}` : '—:—';
  tracks.forEach((track, index) => {
    const row = document.createElement('li'), button = document.createElement('button');
    button.type = 'button'; button.dataset.musicTrack = index;
    const position = document.createElement('span'); position.className = 'music-track-number'; position.textContent = String(index + 1).padStart(2, '0');
    const title = document.createElement('span'); title.className = 'music-track-name'; title.textContent = track.title;
    const mark = document.createElement('span'); mark.className = 'music-track-mark'; mark.innerHTML = icon('play');
    button.append(position, title, mark); row.append(button); $('.music-track-list').append(row);
  });
  function progress() {
    const duration = loaded === selected && Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
    seek.disabled = !duration;
    if (document.activeElement !== seek) seek.value = duration ? String(Math.round(audio.currentTime / duration * 1000)) : '0';
    seek.setAttribute('aria-valuetext', `${time(audio.currentTime || 0)} / ${duration ? time(duration) : '—:—'}`);
    $('[data-music-time]').textContent = time(audio.currentTime || 0);
    $('[data-music-duration]').textContent = duration ? time(duration) : '—:—';
  }
  function update() {
    const playing = !audio.paused && !audio.ended;
    root.classList.toggle('is-playing', playing);
    root.classList.toggle('is-loading', loading);
    $('#music-heading').textContent = t('A little music for your world.', 'Một chút nhạc cho thế giới của bạn.');
    $('.music-title').textContent = tracks[selected].title;
    $('.music-track-count').textContent = `${String(selected + 1).padStart(2, '0')} / ${String(tracks.length).padStart(2, '0')}`;
    $('.music-now-label').textContent = playing ? t('NOW PLAYING', 'ĐANG PHÁT') : t('SELECTED TRACK', 'BÀI ĐÃ CHỌN');
    $('.music-list-heading h3').textContent = t('Your playlist', 'Playlist của bạn');
    $('.music-loop-note').textContent = t('Loops through all tracks', 'Lặp lại toàn bộ danh sách');
    const status = error === 'blocked' ? t('Press play to allow audio in this browser.', 'Bấm phát để cho phép âm thanh trong trình duyệt.') : error ? t('This track could not load. Retry play or choose another track.', 'Không tải được bài này. Bấm phát để thử lại hoặc chọn bài khác.') : loading ? t('Loading your track…', 'Đang tải bài hát…') : playing ? (audio.muted || !audio.volume ? t('Playing · sound muted', 'Đang phát · đã tắt tiếng') : t('Playing across the site', 'Tiếp tục phát khi chuyển trang')) : loaded < 0 ? t('Press play when you’re ready.', 'Bấm phát khi bạn sẵn sàng.') : t('Paused · pick up where you left off', 'Đã tạm dừng · tiếp tục lúc bạn muốn');
    if ($('.music-status').textContent !== status) $('.music-status').textContent = status;
    $('.music-status').classList.toggle('has-error', Boolean(error));
    $('[data-music-play]').innerHTML = icon(playing || requested ? 'pause' : 'play');
    $('[data-music-play]').setAttribute('aria-label', playing || requested ? t('Pause music', 'Tạm dừng nhạc') : error ? t('Retry playback', 'Thử phát lại') : t('Play music', 'Phát nhạc'));
    $('[data-music-play]').setAttribute('aria-busy', String(loading));
    $('[data-music-prev]').setAttribute('aria-label', t('Previous track', 'Bài trước'));
    $('[data-music-next]').setAttribute('aria-label', t('Next track', 'Bài tiếp theo'));
    $('[data-music-close]').setAttribute('aria-label', t('Close music player', 'Đóng trình phát nhạc'));
    const silent = audio.muted || audio.volume === 0;
    $('[data-music-mute]').innerHTML = icon(silent ? 'mute' : 'volume');
    $('[data-music-mute]').setAttribute('aria-label', silent ? t('Unmute music', 'Bật tiếng nhạc') : t('Mute music', 'Tắt tiếng nhạc'));
    $('[data-music-mute]').setAttribute('aria-pressed', String(silent));
    volume.value = Math.round(audio.volume * 100);
    $('.music-volume output').textContent = `${Math.round(audio.volume * 100)}%`;
    $('label[for="music-volume"]').textContent = t('Music volume', 'Âm lượng nhạc');
    $('label[for="music-seek"]').textContent = t('Playback position', 'Vị trí phát');
    $('.music-launcher-copy').textContent = playing ? tracks[selected].title : t('Music', 'Nhạc');
    launcher.setAttribute('aria-label', `${opened ? t('Close', 'Đóng') : t('Open', 'Mở')} ${t('music player', 'trình phát nhạc')}${playing ? ' · ' + tracks[selected].title : ''}`);
    root.querySelectorAll('[data-music-track]').forEach(button => {
      const index = Number(button.dataset.musicTrack), current = index === selected;
      button.classList.toggle('is-selected', current);
      if (current) button.setAttribute('aria-current', 'true'); else button.removeAttribute('aria-current');
      button.setAttribute('aria-label', `${t('Play', 'Phát')} ${tracks[index].title}${current ? t(' · selected', ' · đã chọn') : ''}`);
      button.querySelector('.music-track-mark').innerHTML = icon(current && playing ? 'volume' : 'play');
    });
    progress();
  }
  function show(open, restoreFocus = false) {
    if (open === opened && !morph) return;
    const wasHidden = panel.hidden;
    morph?.kill(); morph = null;
    opened = open; launcher.setAttribute('aria-expanded', String(open));
    panel.inert = !open;
    panel.setAttribute('aria-hidden', String(!open));
    document.body.classList.toggle('music-panel-open', open); update();
    if (!open && (restoreFocus || panel.contains(document.activeElement))) launcher.focus({ preventScroll: true });
    const finish = () => {
      morph = null;
      panel.hidden = !opened; shell.hidden = true;
      root.classList.remove('music-is-morphing');
      if (window.gsap) gsap.set([panel, shell, launcher], { clearProps: 'transform,opacity,visibility,borderRadius' });
    };
    if (!motionAllowed() || !open && wasHidden) {
      finish();
      if (open) $('[data-music-play]').focus({ preventScroll: true });
      return;
    }
    panel.hidden = false;
    const panelBox = panel.getBoundingClientRect(), buttonBox = launcher.getBoundingClientRect();
    // Only the empty surface scales. Controls and text enter at their natural size.
    shell.style.width = `${panelBox.width}px`; shell.style.height = `${panelBox.height}px`;
    shell.style.bottom = getComputedStyle(panel).bottom;
    const collapsed = { x: buttonBox.left - panelBox.left, y: buttonBox.top - panelBox.top + Number(gsap.getProperty(panel, 'y')),
      scaleX: buttonBox.width / panelBox.width, scaleY: buttonBox.height / panelBox.height, borderRadius: '28px' };
    if (wasHidden) {
      gsap.set(shell, { ...collapsed, transformOrigin: '0 0' });
      gsap.set(panel, { autoAlpha: 0, y: 10 });
    } else if (shell.hidden) gsap.set(shell, { x: 0, y: 0, scaleX: 1, scaleY: 1, borderRadius: '24px', transformOrigin: '0 0' });
    shell.hidden = false;
    root.classList.add('music-is-morphing');
    morph = gsap.timeline({ onComplete: finish, defaults: { ease: 'power3.inOut' } });
    if (open) {
      morph.to(shell, { x: 0, y: 0, scaleX: 1, scaleY: 1, borderRadius: '24px', duration: .6 }, 0)
        .to(panel, { autoAlpha: 1, y: 0, duration: .32, ease: 'power2.out' }, .22)
        .call(() => { if (opened && document.activeElement === launcher) $('[data-music-play]').focus({ preventScroll: true }); }, [], .26);
      // Focus without scrolling the page; no playback is initiated by opening.
      $('[data-music-play]').focus({ preventScroll: true });
    } else {
      morph.to(panel, { autoAlpha: 0, y: 8, duration: .16, ease: 'power1.in' }, 0)
        .to(shell, { ...collapsed, duration: .45 }, .05);
    }
  }
  const settleMorph = () => { if (morph) { morph.progress(1); } };
  reduced.addEventListener('change', () => { if (reduced.matches) settleMorph(); syncLauncherMotion(); });
  window.addEventListener('sune:motionchange', () => { if (!motionAllowed()) settleMorph(); syncLauncherMotion(); });
  window.addEventListener('resize', settleMorph);
  async function play() {
    const version = ++requestVersion;
    requested = true; loading = true;
    if (loaded !== selected || error === 'media') {
      audio.src = tracks[selected].src; loaded = selected;
    }
    error = ''; update();
    try { await audio.play(); if (version === requestVersion) { loading = false; update(); } }
    catch (failure) {
      if (version !== requestVersion) return;
      requested = false; loading = false;
      if (failure.name !== 'AbortError') error = failure.name === 'NotAllowedError' ? 'blocked' : 'media';
      update();
    }
  }
  function pause() { ++requestVersion; requested = false; loading = false; audio.pause(); update(); }
  function select(index, start) {
    pause(); selected = (index + tracks.length) % tracks.length;
    save('sune-music-track', selected); error = ''; loaded = -1;
    audio.removeAttribute('src'); audio.load();
    update(); if (start) play();
  }
  launcher.addEventListener('click', () => show(!opened));
  $('[data-music-close]').addEventListener('click', () => show(false, true));
  $('[data-music-play]').addEventListener('click', () => requested || !audio.paused ? pause() : play());
  $('[data-music-prev]').addEventListener('click', () => select(selected - 1, requested || !audio.paused));
  $('[data-music-next]').addEventListener('click', () => select(selected + 1, requested || !audio.paused));
  root.querySelectorAll('[data-music-track]').forEach(button => button.addEventListener('click', () => {
    const index = Number(button.dataset.musicTrack);
    if (index === selected) play(); else select(index, true);
  }));
  $('[data-music-mute]').addEventListener('click', () => {
    if (audio.muted || audio.volume === 0) { audio.muted = false; if (!audio.volume) audio.volume = .2; }
    else audio.muted = true;
    save('sune-music-muted', audio.muted); save('sune-music-volume', audio.volume); update();
  });
  volume.addEventListener('input', () => { audio.volume = Number(volume.value) / 100; audio.muted = false; save('sune-music-volume', audio.volume); save('sune-music-muted', false); update(); });
  seek.addEventListener('input', () => { if (Number.isFinite(audio.duration)) audio.currentTime = Number(seek.value) / 1000 * audio.duration; progress(); });
  audio.addEventListener('timeupdate', progress);
  audio.addEventListener('durationchange', progress);
  audio.addEventListener('loadedmetadata', progress);
  audio.addEventListener('playing', () => { loading = false; error = ''; requested = true; update(); });
  audio.addEventListener('pause', () => { if (!audio.ended) requested = false; loading = false; update(); });
  audio.addEventListener('waiting', () => { if (requested) { loading = true; update(); } });
  audio.addEventListener('ended', () => select(selected + 1, true));
  audio.addEventListener('error', () => { if (!audio.getAttribute('src') || !audio.error) return; requested = false; loading = false; error = 'media'; update(); });
  audio.addEventListener('volumechange', update);
  document.addEventListener('pointerdown', event => { if (opened && !root.contains(event.target)) show(false); });
  root.addEventListener('keydown', event => { if (event.key === 'Escape' && opened) { event.preventDefault(); event.stopPropagation(); show(false, true); } });
  window.addEventListener('sune:render', () => { show(false); update(); });
  update();
  syncLauncherMotion();
})();

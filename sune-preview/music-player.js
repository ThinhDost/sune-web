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
  const icon = name => window.SuneIcons.render(name, 20);

  // Crisp 16x16 pixel-art Minecraft Jukebox block SVG with top disc slot and cyan music note badge.
  const jukeboxSvg = `<svg class="music-jukebox-svg" viewBox="0 0 16 16" width="34" height="34" shape-rendering="crispEdges" aria-hidden="true">
    <rect x="0" y="0" width="16" height="16" fill="#4A2A18"/>
    <rect x="1" y="1" width="14" height="14" fill="#6F4126"/>
    <rect x="1" y="1" width="14" height="4" fill="#8A5434"/>
    <rect x="2" y="2" width="12" height="2" fill="#5E351E"/>
    <rect x="4" y="2" width="8" height="2" fill="#0B1622"/>
    <rect x="5" y="2" width="6" height="1" fill="#7AE7FF"/>
    <rect x="2" y="6" width="12" height="1" fill="#5A331C"/>
    <rect x="2" y="8" width="12" height="5" fill="#7E4C2E"/>
    <rect x="4" y="9" width="8" height="3" fill="#4A2A18"/>
    <rect x="5" y="10" width="2" height="1" fill="#4ADE80"/>
    <rect x="9" y="10" width="2" height="1" fill="#7AE7FF"/>
    <rect x="1" y="14" width="14" height="1" fill="#3D2112"/>
  </svg>`;

  const root = document.createElement('div');
  root.id = 'sune-music';
  root.className = 'sune-music';
  root.innerHTML = `<section class="music-panel" id="music-panel" aria-labelledby="music-heading" hidden>
    <header class="music-header"><div><span class="music-eyebrow">SUNE JUKEBOX</span><h2 id="music-heading"></h2></div><button type="button" class="music-icon-button" data-music-close>${icon('close')}</button></header>
    <div class="music-now"><span class="music-art" aria-hidden="true">${jukeboxSvg}</span><div><span class="music-now-label"></span><h3 class="music-title"></h3></div><span class="music-track-count"></span></div>
    <p class="music-status" role="status" aria-live="polite"></p>
    <label class="music-sr-only" for="music-seek"></label><input type="range" id="music-seek" min="0" max="1000" value="0" disabled>
    <div class="music-times" aria-hidden="true"><span data-music-time>0:00</span><span data-music-duration>--:--</span></div>
    <div class="music-transport"><button type="button" class="music-icon-button" data-music-prev>${icon('prev')}</button><button type="button" class="music-play" data-music-play>${icon('play')}</button><button type="button" class="music-icon-button" data-music-next>${icon('next')}</button></div>
    <div class="music-volume"><button type="button" class="music-icon-button" data-music-mute>${icon('volume')}</button><label class="music-sr-only" for="music-volume"></label><input type="range" id="music-volume" min="0" max="100" step="1"><output for="music-volume"></output></div>
    <div class="music-list-heading"><h3></h3><span class="music-loop-note"></span></div><ol class="music-track-list"></ol>
  </section><button type="button" class="music-launcher music-launcher-jukebox" data-music-open aria-controls="music-panel" aria-expanded="false"><span class="music-jukebox-wrap" aria-hidden="true">${jukeboxSvg}<span class="music-note-spark">♪</span></span><span class="music-launcher-meta"><span class="music-launcher-eyebrow">JUKEBOX</span><span class="music-launcher-copy"></span></span><span class="music-equalizer" aria-hidden="true"><i></i><i></i><i></i></span></button>`;
  document.body.append(audio, root);
  document.body.classList.add('has-music');
  const $ = selector => root.querySelector(selector);
  const launcher = $('[data-music-open]'), panel = $('.music-panel'), seek = $('#music-seek'), volume = $('#music-volume');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let morph;
  const motionAllowed = () => window.gsap && !reduced.matches && !window.SunePreview?.state.livingMotion?.paused;
  const t = (en, vi) => document.documentElement.lang === 'vi' ? vi : en;
  const time = value => Number.isFinite(value) ? `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}` : '--:--';

  function syncPlacement() {
    const inDashboard = Boolean(document.querySelector('#app .dashboard-page'));
    root.classList.toggle('is-dashboard-dock', inDashboard);
    document.body.classList.toggle('has-dashboard-jukebox', inDashboard);
  }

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
    seek.setAttribute('aria-valuetext', `${time(audio.currentTime || 0)} / ${duration ? time(duration) : '--:--'}`);
    $('[data-music-time]').textContent = time(audio.currentTime || 0);
    $('[data-music-duration]').textContent = duration ? time(duration) : '--:--';
  }

  function update() {
    syncPlacement();
    const playing = !audio.paused && !audio.ended;
    root.classList.toggle('is-playing', playing);
    root.classList.toggle('is-loading', loading);
    $('#music-heading').textContent = t('Minecraft Jukebox', 'Hộp nhạc Minecraft');
    $('.music-title').textContent = tracks[selected].title;
    $('.music-track-count').textContent = `${String(selected + 1).padStart(2, '0')} / ${String(tracks.length).padStart(2, '0')}`;
    $('.music-now-label').textContent = playing ? t('NOW PLAYING', 'ĐANG PHÁT') : t('DISC READY', 'ĐĨA NHẠC SẴN SÀNG');
    $('.music-list-heading h3').textContent = t('Music discs', 'Danh sách đĩa nhạc');
    $('.music-loop-note').textContent = t('Loops through all discs', 'Lặp lại toàn bộ đĩa');
    const status = error === 'blocked' ? t('Press play to allow audio in this browser.', 'Bấm phát để cho phép âm thanh trong trình duyệt.') : error ? t('This disc could not load. Retry play or choose another disc.', 'Không tải được bài này. Bấm phát để thử lại hoặc chọn đĩa khác.') : loading ? t('Loading music disc…', 'Đang tải đĩa nhạc…') : playing ? (audio.muted || !audio.volume ? t('Playing · sound muted', 'Đang phát · đã tắt tiếng') : t('Playing across all pages', 'Tiếp tục phát khi chuyển trang')) : loaded < 0 ? t('Insert a disc and press play.', 'Chọn đĩa nhạc và bấm phát.') : t('Paused · ready to resume', 'Đã tạm dừng · sẵn sàng phát tiếp');
    if ($('.music-status').textContent !== status) $('.music-status').textContent = status;
    $('.music-status').classList.toggle('has-error', Boolean(error));
    $('[data-music-play]').innerHTML = icon(playing || requested ? 'pause' : 'play');
    $('[data-music-play]').setAttribute('aria-label', playing || requested ? t('Pause music', 'Tạm dừng nhạc') : error ? t('Retry playback', 'Thử phát lại') : t('Play music', 'Phát nhạc'));
    $('[data-music-play]').setAttribute('aria-busy', String(loading));
    $('[data-music-prev]').setAttribute('aria-label', t('Previous track', 'Bài trước'));
    $('[data-music-next]').setAttribute('aria-label', t('Next track', 'Bài tiếp theo'));
    $('[data-music-close]').setAttribute('aria-label', t('Close jukebox', 'Đóng hộp nhạc'));
    const silent = audio.muted || audio.volume === 0;
    $('[data-music-mute]').innerHTML = icon(silent ? 'mute' : 'volume');
    $('[data-music-mute]').setAttribute('aria-label', silent ? t('Unmute music', 'Bật tiếng nhạc') : t('Mute music', 'Tắt tiếng nhạc'));
    $('[data-music-mute]').setAttribute('aria-pressed', String(silent));
    volume.value = Math.round(audio.volume * 100);
    $('.music-volume output').textContent = `${Math.round(audio.volume * 100)}%`;
    $('label[for="music-volume"]').textContent = t('Music volume', 'Âm lượng nhạc');
    $('label[for="music-seek"]').textContent = t('Playback position', 'Vị trí phát');
    $('.music-launcher-copy').textContent = playing ? tracks[selected].title : t('Jukebox', 'Hộp nhạc');
    launcher.setAttribute('aria-label', `${opened ? t('Close', 'Đóng') : t('Open', 'Mở')} ${t('Minecraft Jukebox', 'Hộp nhạc Minecraft')}${playing ? ' · ' + tracks[selected].title : ''}`);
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
      panel.hidden = !opened;
      if (window.gsap) gsap.set(panel, { clearProps: 'transform,opacity,visibility' });
    };
    if (!motionAllowed() || (!open && wasHidden)) {
      finish();
      if (open) $('[data-music-play]').focus({ preventScroll: true });
      return;
    }
    panel.hidden = false;
    const origin = root.classList.contains('is-dashboard-dock') && innerWidth >= 768 ? 'left bottom' : 'right bottom';
    if (wasHidden) gsap.set(panel, { autoAlpha: 0, y: 8, scale: .98, transformOrigin: origin });
    morph = gsap.to(panel, { autoAlpha: open ? 1 : 0, y: open ? 0 : 8, scale: open ? 1 : .98,
      duration: open ? .26 : .18, ease: open ? 'power3.out' : 'power2.in', onComplete: finish });
    if (open) $('[data-music-play]').focus({ preventScroll: true });
  }

  const settleMorph = () => { if (morph) morph.progress(1); };
  reduced.addEventListener('change', () => { if (reduced.matches) settleMorph(); });
  window.addEventListener('sune:motionchange', () => { if (!motionAllowed()) settleMorph(); });
  window.addEventListener('resize', () => { settleMorph(); syncPlacement(); });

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
})();

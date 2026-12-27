(function () {
  'use strict';
  // Official @phosphor-icons/core 2.1.1, unmodified Bold SVG assets.
  const names = {
    arrow:'arrow-right', chevron:'caret-down', sun:'sun', moon:'moon', system:'monitor', menu:'list',
    x:'x', close:'x', terminal:'terminal-window', server:'hard-drives', users:'users', activity:'pulse',
    zap:'lightning', shield:'shield-check', history:'clock-counter-clockwise', settings:'gear-six',
    plus:'plus', check:'check', copy:'copy', search:'magnifying-glass', more:'dots-three', play:'play',
    pause:'pause', refresh:'arrows-clockwise', 'log-out':'sign-out', external:'arrow-square-out',
    globe:'globe', mail:'envelope-simple', lock:'lock-key', eye:'eye', music:'music-notes',
    next:'skip-forward', prev:'skip-back', volume:'speaker-high', mute:'speaker-slash', discord:'discord-logo'
  };
  window.SuneIcons = {
    names,
    render(name, size = 20) {
      const asset = names[name] || names.server;
      const dimension = Math.min(64, Math.max(12, Number(size) || 20));
      return `<span class="icon phosphor-icon" data-icon="${asset}" aria-hidden="true" style="width:${dimension}px;height:${dimension}px;--icon-source:url('assets/icons/phosphor/${asset}-bold.svg')"></span>`;
    }
  };
})();

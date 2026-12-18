(function () {
  'use strict';
  const routes = [['docs', '/docs', 'Docs', 'Tài liệu'], ['integrations', '/integrations', 'Connections', 'Kết nối'], ['pricing', '/pricing', 'Pricing', 'Chi phí']];
  window.SunePublic = {
    page(state, api, options) {
      const t = api.t, e = api.escape;
      const links = routes.map(([key, path, en, vi]) => `<a href="#${path}" ${options.active === key ? 'aria-current="page"' : ''}>${t(en, vi)}</a>`).join('');
      return `<div class="product-page ${e(options.className || '')}"><header class="product-header"><nav class="wrap product-nav" aria-label="${t('Main navigation', 'Điều hướng chính')}"><a class="brand" href="#/">${api.mark}Sune</a><div class="product-nav-links">${links}</div><div class="product-nav-controls"><div class="lang-control" aria-label="${t('Language', 'Ngôn ngữ')}"><button type="button" data-lang="en" aria-pressed="${state.lang === 'en'}">EN</button><span>/</span><button type="button" data-lang="vi" aria-pressed="${state.lang === 'vi'}">VI</button></div><button type="button" class="theme-control" data-theme-cycle aria-label="${t('Change theme', 'Đổi giao diện')}">${api.icon(state.theme === 'dark' ? 'moon' : state.theme === 'system' ? 'system' : 'sun')}</button><a class="button ghost product-signin-link" href="#/signin">${t('Sign In', 'Đăng nhập')}</a><a class="button primary product-connect-link" href="#/connect">${t('Connect server', 'Kết nối máy chủ')}</a><button type="button" class="icon-button product-menu-toggle" data-public-menu aria-expanded="false" aria-controls="product-mobile-nav" aria-label="${t('Open navigation', 'Mở điều hướng')}">${api.icon('menu')}</button></div></nav><nav id="product-mobile-nav" class="product-mobile-nav wrap" aria-label="${t('Mobile navigation', 'Điều hướng di động')}" hidden>${links}<a href="#/signin">${t('Sign In', 'Đăng nhập')}</a><a href="#/connect">${t('Connect server', 'Kết nối máy chủ')}</a><a href="#/dashboard/overview">${t('Open workspace', 'Mở không gian làm việc')}</a></nav></header><main id="main-content" tabindex="-1">${options.content}</main><footer class="product-footer"><div class="wrap"><div><a class="brand" href="#/">${api.mark}Sune</a><p>${t('Scoped MCP servers for Minecraft hosts. Your tools, your approval.', 'MCP Server giới hạn quyền cho host Minecraft. Công cụ của bạn, quyền phê duyệt của bạn.')}</p></div><nav aria-label="${t('Footer navigation', 'Điều hướng cuối trang')}"><a href="#/docs">${t('Documentation', 'Tài liệu')}</a><a href="#/connect">${t('Connect', 'Kết nối')}</a><a href="#/pricing">${t('Pricing', 'Chi phí')}</a><a href="#/about">${t('About Sune', 'Về Sune')}</a><a href="#/dashboard/overview">${t('Workspace', 'Không gian làm việc')}</a></nav><p class="product-footer-note">${t('Sune · Scoped MCP Control Layer for Minecraft · Live workspace & interactive demo', 'Sune · Lớp điều khiển MCP cho Minecraft · Hỗ trợ kết nối thật & không gian mẫu')}</p></div></footer></div>`;
    },
    notFound(state, api) {
      const t = api.t;
      return this.page(state, api, { content: `<section class="wrap product-not-found"><div class="eyebrow">404 / SUNE</div><h1>${t('This path leads off the map.', 'Đường này nằm ngoài bản đồ.')}</h1><p>${t('The page could not be found. Return home or find your next step in the docs.', 'Không tìm thấy trang. Về trang chủ hoặc tìm bước tiếp theo trong tài liệu.')}</p><div class="product-action-row"><a class="button primary" href="#/">${t('Back to home', 'Về trang chủ')}</a><a class="button secondary" href="#/docs">${t('Read the docs', 'Đọc tài liệu')}</a></div></section>` });
    },
    bind(root) {
      const menu = root.querySelector('#product-mobile-nav');
      const toggle = root.querySelector('[data-public-menu]');
      const close = restore => { if (!menu) return; menu.hidden = true; toggle?.setAttribute('aria-expanded', 'false'); if (restore) toggle?.focus(); };
      const click = event => {
        if (event.target.closest('[data-public-menu]') && menu) {
          const opening = menu.hidden; menu.hidden = !opening; toggle.setAttribute('aria-expanded', String(opening));
          if (opening) menu.querySelector('a')?.focus();
        } else if (event.target.closest('a') || !event.target.closest('.product-header')) close(false);
      };
      const key = event => { if (event.key === 'Escape' && menu && !menu.hidden) { event.preventDefault(); close(true); } };
      const resize = () => { if (innerWidth > 760) close(false); };
      root.addEventListener('click', click); root.addEventListener('keydown', key); window.addEventListener('resize', resize);
      return () => { root.removeEventListener('click', click); root.removeEventListener('keydown', key); window.removeEventListener('resize', resize); };
    }
  };
})();

(function () {
  'use strict';
  const errors = {
    AUTH_CANCELLED: ['Discord sign-in was cancelled. You can try again.', 'Bạn đã hủy đăng nhập Discord. Bạn có thể thử lại.'],
    AUTH_PROVIDER_UNAVAILABLE: ['Discord is temporarily unavailable. Please try again later.', 'Discord tạm thời chưa khả dụng. Hãy thử lại sau.'],
    RATE_LIMITED: ['Too many attempts. Wait one minute and try again.', 'Bạn đã thử nhiều lần. Chờ một phút rồi thử lại.']
  };
  function render(state, api, header) {
    const t = api.t, e = api.escape, session = window.SuneSession.view();
    const creating = state.route === '/create', forgot = state.route === '/forgot';
    const code = new URLSearchParams(location.hash.split('?')[1] || '').get('auth_error');
    const issue = code ? errors[code] || ['Sign-in could not be verified. Please start again.', 'Chưa xác minh được đăng nhập. Hãy bắt đầu lại.'] : null;
    const signedIn = session.status === 'authenticated';
    const loading = session.status === 'unknown';
    const unavailable = session.status === 'unavailable' || !loading && !session.discord;
    let content;
    if (signedIn) {
      content = `<div class="auth-account"><div class="auth-account-label">${api.icon('check',20)}${t('Signed in with Discord', 'Đã đăng nhập bằng Discord')}</div><h2>${e(session.user.displayName)}</h2><p>${t('Your Sune session is active. Minecraft views currently show sample data.', 'Phiên Sune của bạn đang hoạt động. Các trang Minecraft hiện dùng dữ liệu mẫu.')}</p><a class="button primary auth-submit" href="#/dashboard/overview">${t('Explore the dashboard', 'Khám phá trang quản trị')}${api.icon('arrow',18)}</a><button type="button" class="button secondary auth-submit" data-account-logout>${t('Sign out', 'Đăng xuất')}</button><p class="auth-error" role="alert" data-account-error></p></div>`;
    } else {
      content = `${issue ? `<p class="auth-error auth-oauth-error" role="alert">${t(...issue)}</p>` : ''}${forgot ? `<p class="auth-demo-note">${t('Sune uses your Discord account. Recover your Discord account through Discord, then sign in here.', 'Sune sử dụng tài khoản Discord của bạn. Khôi phục tài khoản qua Discord, rồi quay lại đăng nhập tại đây.')}</p>` : ''}<button type="button" class="button primary auth-submit auth-discord" data-account-discord ${loading || unavailable ? 'disabled' : ''} aria-busy="${loading}">${api.icon('users',22)}${loading ? t('Checking sign-in…', 'Đang kiểm tra đăng nhập…') : t('Continue with Discord', 'Tiếp tục với Discord')}${api.icon('arrow',18)}</button><p class="auth-error" role="alert" data-account-error>${unavailable ? t('Sign-in is unavailable. Check your connection and retry.', 'Đăng nhập chưa khả dụng. Kiểm tra kết nối và thử lại.') : ''}</p>${unavailable ? `<button type="button" class="button secondary auth-submit" data-account-retry>${t('Retry sign-in check', 'Thử kiểm tra lại')}</button>` : ''}<p class="auth-provider-note">${creating ? t('Your first Discord sign-in creates your Sune account.', 'Lần đăng nhập Discord đầu tiên sẽ tạo tài khoản Sune.') : t('Use your Discord account to sign in securely.', 'Sử dụng tài khoản Discord để đăng nhập an toàn.')} ${t('Sune only requests your public profile.', 'Sune chỉ yêu cầu hồ sơ công khai của bạn.')}</p><div class="auth-demo-divider"><span>${t('Or explore first', 'Hoặc xem thử trước')}</span></div><a class="button secondary auth-submit" href="#/dashboard/overview">${t('Open the demo dashboard', 'Mở trang quản trị minh họa')}${api.icon('external',17)}</a>`;
    }
    return `<div class="auth-page">${header}<main id="main-content" class="auth-main" tabindex="-1"><section class="auth-content"><div class="eyebrow">${t('SUNE / ACCOUNT', 'SUNE / TÀI KHOẢN')}</div><h1>${signedIn ? t('Welcome to Sune.', 'Chào mừng đến Sune.') : forgot ? t('Account recovery.', 'Khôi phục tài khoản.') : creating ? t('Your worlds await.', 'Thế giới của bạn đang chờ.') : t('Welcome back.', 'Chào mừng trở lại.')}</h1><p class="auth-intro">${t('Your servers, your tools, your control.', 'Máy chủ, công cụ và quyền kiểm soát của bạn.')}</p>${content}<div class="auth-switch">${creating || forgot ? `<a href="#/signin" data-auth-route="/signin">${t('Back to sign in', 'Quay lại đăng nhập')}</a>` : `<a href="#/create" data-auth-route="/create">${t('New to Sune? Create an account', 'Bạn mới dùng Sune? Tạo tài khoản')}</a>`}</div><p class="auth-demo-note">${t('Discord sign-in is live. Server data and MCP setup are still demonstrations.', 'Đăng nhập Discord hoạt động thật. Dữ liệu máy chủ và thiết lập MCP vẫn là minh họa.')}</p></section></main><footer class="auth-footer"><span>${t('A calm control layer for Minecraft operations.', 'Lớp điều khiển rõ ràng cho máy chủ Minecraft.')}</span><a href="#/">${t('Back to website', 'Về trang chủ')}</a></footer></div>`;
  }
  function bind(root, state, api) {
    let disposed = false, busy = false;
    const route = state.route;
    const active = () => !disposed && state.route === route;
    const before = JSON.stringify(window.SuneSession.view());
    window.SuneSession.refresh().then(value => { if (active() && JSON.stringify(value) !== before) api.rerender(); });
    const click = async event => {
      const target = event.target.closest('button, [data-auth-route]');
      if (!target || !active()) return;
      if (target.hasAttribute('data-auth-lang')) { api.setLang(target.dataset.authLang); return; }
      if (target.hasAttribute('data-auth-route')) { event.preventDefault(); api.navigate(target.dataset.authRoute); return; }
      if (busy) return;
      if (target.hasAttribute('data-account-discord')) {
        busy = true; target.disabled = true; target.setAttribute('aria-busy', 'true');
        // Fixed same-origin URL; the server validates the return destination.
        location.assign('/auth/login?returnTo=%2F%23%2Fdashboard%2Foverview');
      } else if (target.hasAttribute('data-account-retry') || target.hasAttribute('data-account-logout')) {
        busy = true; target.disabled = true;
        try {
          if (target.hasAttribute('data-account-logout')) await window.SuneSession.logout();
          else await window.SuneSession.refresh(true);
          if (active()) api.rerender();
        } catch {
          if (active()) { root.querySelector('[data-account-error]').textContent = api.t('Could not sign out. Retry before leaving a shared device.', 'Chưa đăng xuất được. Hãy thử lại trước khi rời thiết bị dùng chung.'); target.disabled = false; }
        } finally { busy = false; }
      }
    };
    const change = event => { if (event.target.matches('[data-auth-theme]')) api.setTheme(event.target.value); };
    root.addEventListener('click', click); root.addEventListener('change', change);
    return () => { disposed = true; root.removeEventListener('click', click); root.removeEventListener('change', change); };
  }
  window.SuneAccount = { render, bind };
}());

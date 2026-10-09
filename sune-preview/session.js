(function () {
  'use strict';
  let snapshot = { status: 'unknown', user: null, expiresAt: null, discord: false };
  let csrfToken, pending, checkedAt = 0;
  const view = () => Object.assign({}, snapshot);
  async function request(path, options = {}) {
    return fetch(path, Object.assign({ credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000) }, options));
  }
  async function refresh(force = false) {
    if (pending) return pending;
    if (!force && Date.now() - checkedAt < 30000) return view();
    pending = (async () => {
      try {
        const [providers, session] = await Promise.all([request('/auth/providers'), request('/api/v1/session')]);
        if (!providers.ok || ![200,401].includes(session.status)) throw new Error('Unavailable');
        const options = await providers.json();
        const discord = options.data?.providers?.some(provider => provider.id === 'discord') === true;
        if (session.status === 401) { csrfToken = undefined; snapshot = { status: 'anonymous', user: null, expiresAt: null, discord }; }
        else {
          const value = (await session.json()).data;
          if (typeof value?.user?.id !== 'string' || typeof value.user.displayName !== 'string' || typeof value.csrfToken !== 'string' || !Number.isFinite(Date.parse(value.expiresAt))) throw new Error('Invalid session');
          csrfToken = value.csrfToken;
          snapshot = { status: 'authenticated', user: { id: value.user.id, displayName: value.user.displayName }, expiresAt: value.expiresAt, discord };
        }
      } catch { csrfToken = undefined; snapshot = { status: 'unavailable', user: null, expiresAt: null, discord: false }; }
      checkedAt = Date.now(); return view();
    })();
    try { return await pending; } finally { pending = null; }
  }
  async function logout() {
    await refresh(true);
    if (snapshot.status === 'anonymous') return;
    if (snapshot.status !== 'authenticated' || !csrfToken) throw new Error('Unavailable');
    const response = await request('/api/v1/session/logout', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: '{}' });
    if (![204,401].includes(response.status)) throw new Error('Logout failed');
    csrfToken = undefined; snapshot = { status: 'anonymous', user: null, expiresAt: null, discord: snapshot.discord }; checkedAt = Date.now();
  }
  // Cookie stays HttpOnly. Session/CSRF are never written to browser storage.
  window.SuneSession = { view, refresh, logout };
}());

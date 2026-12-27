(function () {
  'use strict';
  let snapshot = { status: 'unknown', user: null, expiresAt: null, discord: false };
  let csrfToken, pending, checkedAt = 0;
  const view = () => ({...snapshot,user:snapshot.user?{...snapshot.user}:null,workspaces:(snapshot.workspaces||[]).map(item=>({...item}))});
  async function request(path, options = {}) {
    return fetch(path, Object.assign({ credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000) }, options));
  }
  async function refresh(force = false) {
    if (pending) return pending;
    if (!force && Date.now() - checkedAt < 120000) return view();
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
          if(!Array.isArray(value.workspaces) || value.workspaces.some(item=>typeof item.id!=='string' || typeof item.name!=='string' || !['owner','admin','operator','viewer'].includes(item.role)))throw new Error('Invalid memberships');
          snapshot = { status: 'authenticated', user: { id: value.user.id, displayName: value.user.displayName }, workspaces:value.workspaces, expiresAt: value.expiresAt, discord };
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
    window.dispatchEvent(new Event('sune:session-ended'));
  }
  async function apiRequest(path,options={}){
    if(!path.startsWith('/api/v1/') || new URL(path,location.origin).origin!==location.origin)throw new Error('API_PATH_INVALID');
    const method=options.method||'GET',headers=new Headers(options.headers);
    if(!['GET','HEAD'].includes(method)){
      await refresh();if(snapshot.status!=='authenticated' || !csrfToken)throw Object.assign(new Error('SESSION_REQUIRED'),{status:401});
      headers.set('X-CSRF-Token',csrfToken);headers.set('Content-Type','application/json');
    }
    const response=await request(path,{...options,method,headers,credentials:'same-origin',cache:'no-store',redirect:'error',signal:options.signal?AbortSignal.any([options.signal,AbortSignal.timeout(8000)]):AbortSignal.timeout(8000)});
    if(response.status===401){csrfToken=undefined;snapshot={status:'anonymous',user:null,expiresAt:null,discord:snapshot.discord};checkedAt=Date.now();window.dispatchEvent(new Event('sune:session-ended'));}
    if(!response.ok){let code='API_UNAVAILABLE';try{code=(await response.json()).error?.code||code;}catch{}throw Object.assign(new Error(code),{status:response.status});}
    if(response.status===204)return null;
    const payload=await response.json();if(!payload || !('data' in payload))throw new Error('API_RESPONSE_INVALID');return payload.data;
  }
  // Cookie stays HttpOnly. Session/CSRF are never written to browser storage.
  window.SuneSession = { view, refresh, logout, request:apiRequest };
}());

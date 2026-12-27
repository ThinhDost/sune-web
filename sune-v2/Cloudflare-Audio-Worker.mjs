// Release metadata is injected at build time; missing/unknown targets never fall back to production.
const releaseTarget = __SUNE_RELEASE_TARGET__;
const allowedTargets = {
  production: {canonicalOrigin:'https://sune-web.pages.dev',apiService:'sune-api'},
  staging: {canonicalOrigin:'https://sune-web-staging.pages.dev',apiService:'sune-api-staging'}
};
const expectedTarget = Object.hasOwn(allowedTargets,releaseTarget?.environment) ? allowedTargets[releaseTarget.environment] : undefined;
if (!expectedTarget || releaseTarget.canonicalOrigin !== expectedTarget.canonicalOrigin || releaseTarget.apiService !== expectedTarget.apiService) {
  throw new Error('SUNE_GATEWAY_TARGET_INVALID');
}
const canonicalOrigin = releaseTarget.canonicalOrigin;
// The release builder supplies lengths for only the bundled music files.
const trackSizes = __TRACK_SIZES__;

function sliceStream(body, start, end) {
  const reader = body.getReader();
  let position = 0;
  return new ReadableStream({
    async pull(controller) {
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) { controller.close(); return; }
          const chunkStart = position;
          position += value.byteLength;
          if (position <= start) continue;
          const from = Math.max(0, start - chunkStart);
          const to = Math.min(value.byteLength, end + 1 - chunkStart);
          if (to > from) controller.enqueue(value.subarray(from, to));
          if (position > end) { await reader.cancel(); controller.close(); }
          return;
        }
      } catch (error) { controller.error(error); }
    },
    cancel(reason) { return reader.cancel(reason); }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (/^\/(?:auth|api|mcp|oauth)(?:\/|$)/.test(url.pathname) || /^\/\.well-known\/oauth-(?:protected-resource|authorization-server)(?:\/|$)/.test(url.pathname) || ['/healthz','/readyz'].includes(url.pathname)) {
      const headers = { 'Cache-Control':'no-store', 'Referrer-Policy':'no-referrer', 'X-Content-Type-Options':'nosniff', 'X-Frame-Options':'DENY' };
      const failure = (status, code) => Response.json({error:{code,message:'Please use the official Sune website and try again',retryable:status===503}}, {status,headers});
      if (url.origin !== canonicalOrigin) return failure(403,'ORIGIN_REJECTED');
      if (!env.SUNE_API) return failure(503,'SERVICE_UNAVAILABLE');
      const upstreamHeaders = new Headers(request.headers);
      upstreamHeaders.delete('x-sune-client-ip');
      upstreamHeaders.set('x-sune-client-ip',request.headers.get('cf-connecting-ip') || 'unknown');
      let response;
      try { response = await env.SUNE_API.fetch(new Request(request,{headers:upstreamHeaders,redirect:'manual'})); }
      catch { response = failure(503,'SERVICE_UNAVAILABLE'); }
      if (url.pathname === '/auth/callback' && response.status >= 400) {
        let code = 'AUTH_CALLBACK_INVALID';
        try { const value = await response.json(); if (['AUTH_CANCELLED','AUTH_CALLBACK_INVALID','AUTH_PROVIDER_UNAVAILABLE','RATE_LIMITED'].includes(value.error?.code)) code=value.error.code; } catch { code='AUTH_PROVIDER_UNAVAILABLE'; }
        const callbackHeaders = new Headers(response.headers);
        callbackHeaders.delete('content-type'); callbackHeaders.delete('content-length');
        for (const [name,value] of Object.entries(headers)) callbackHeaders.set(name,value);
        callbackHeaders.set('Location',canonicalOrigin+'/#/signin?auth_error='+code);
        return new Response(null,{status:303,headers:callbackHeaders});
      }
      return response;
    }
    let pathname;
    try { pathname = decodeURIComponent(new URL(request.url).pathname); }
    catch { return env.ASSETS.fetch(request); }
    const size = trackSizes[pathname];
    if (!size || !['GET', 'HEAD'].includes(request.method)) return env.ASSETS.fetch(request);

    const upstreamHeaders = new Headers(request.headers);
    upstreamHeaders.delete('Range');
    upstreamHeaders.delete('If-Range');
    upstreamHeaders.set('Accept-Encoding', 'identity');
    const response = await env.ASSETS.fetch(new Request(request, { headers: upstreamHeaders }));
    if (response.status !== 200) return response;
    const headers = new Headers(response.headers);
    headers.set('Accept-Ranges', 'bytes');
    headers.set('Content-Length', String(size));
    if (request.method === 'HEAD') return new Response(null, { status: 200, headers });

    const range = request.headers.get('Range');
    const match = range?.match(/^bytes=(\d*)-(\d*)$/i);
    const validator = request.headers.get('If-Range');
    // Unsupported multipart ranges or stale validators fall back to the full file.
    if (!match || (validator && validator !== headers.get('ETag') && validator !== headers.get('Last-Modified'))) {
      return new Response(response.body, { status: 200, headers });
    }
    const suffix = !match[1];
    const start = suffix ? Math.max(0, size - Number(match[2])) : Number(match[1]);
    const end = suffix || !match[2] ? size - 1 : Math.min(size - 1, Number(match[2]));
    if ((!match[1] && !match[2]) || (suffix && Number(match[2]) === 0) ||
        !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || end < start) {
      await response.body?.cancel();
      headers.set('Content-Range', `bytes */${size}`);
      headers.set('Content-Length', '0');
      return new Response(null, { status: 416, headers });
    }
    headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
    headers.set('Content-Length', String(end - start + 1));
    return new Response(sliceStream(response.body, start, end), { status: 206, headers });
  }
};

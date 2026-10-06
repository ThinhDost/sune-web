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

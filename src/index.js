import { renderSVG } from 'uqr';
export { PaskoRoom } from './room.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/config' && request.method === 'GET') {
      const base = (env.PUBLIC_URL || `${url.protocol}//${url.host}`).replace(/\/+$/, '');
      return new Response(
        JSON.stringify({
          playerUrl: base + '/',
          isLocal: /localhost|127\.0\.0\.1|\[::1\]/.test(base)
        }),
        { headers: { 'content-type': 'application/json; charset=utf-8' } }
      );
    }

    if (url.pathname === '/qr.svg' && request.method === 'GET') {
      const text = String(url.searchParams.get('u') || '').slice(0, 300);
      if (!/^https?:\/\//i.test(text)) return new Response(null, { status: 400 });
      try {
        const svg = renderSVG(text, { ecc: 'M', border: 1 });
        return new Response(svg, {
          headers: {
            'content-type': 'image/svg+xml; charset=utf-8',
            'cache-control': 'public, max-age=3600'
          }
        });
      } catch {
        return new Response(null, { status: 500 });
      }
    }

    if (
      url.pathname === '/ws' ||
      url.pathname === '/api/leaders' ||
      url.pathname === '/api/vip' ||
      url.pathname.startsWith('/api/pface/') ||
      url.pathname.startsWith('/api/admin/')
    ) {
      if (url.pathname.startsWith('/api/pface/') && request.method === 'GET') {
        // Face photos are immutable per revision, so let the edge cache serve the 60-phones-x-60-faces fan-out.
        let cache = null;
        try { cache = caches.default; } catch { /* not available locally */ }
        if (cache) {
          const hit = await cache.match(request);
          if (hit) return hit;
        }
        const res = await env.PASKO_ROOM.get(env.PASKO_ROOM.idFromName('main')).fetch(request);
        if (cache && res.ok) {
          try { await cache.put(request, res.clone()); } catch { /* ignore */ }
        }
        return res;
      }
      const id = env.PASKO_ROOM.idFromName('main');
      const stub = env.PASKO_ROOM.get(id);
      return stub.fetch(request);
    }

    // Legacy /vip page -> redirect cleanly to /leaders preserving query params
    if (url.pathname === '/vip' || url.pathname === '/vip.html') {
      return Response.redirect(`${url.origin}/leaders${url.search}`, 302);
    }

    return env.ASSETS.fetch(request);
  }
};

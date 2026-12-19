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

    if (url.pathname === '/ws' || url.pathname === '/api/vip' || url.pathname.startsWith('/api/admin/')) {
      const id = env.PASKO_ROOM.idFromName('main');
      const stub = env.PASKO_ROOM.get(id);
      return stub.fetch(request);
    }

    return env.ASSETS.fetch(request);
  }
};

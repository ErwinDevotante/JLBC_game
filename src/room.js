import { DurableObject } from 'cloudflare:workers';
import { PaskoRoomCore } from './room-core.js';

export class PaskoRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.core = new PaskoRoomCore(ctx, env);
    if (typeof ctx.setWebSocketAutoResponse === 'function' && typeof WebSocketRequestResponsePair !== 'undefined') {
      ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    }
  }

  fetch(request) { return this.core.fetch(request); }
  webSocketMessage(ws, message) { return this.core.webSocketMessage(ws, message); }
  async webSocketClose(ws, code) {
    // Complete the close handshake so the client's `close` event fires right away
    // (otherwise the socket sits in CLOSING and phones can't reconnect promptly).
    const c = Number.isInteger(code) && code >= 1000 && code <= 4999 && ![1004, 1005, 1006, 1015].includes(code) ? code : 1000;
    try { ws.close(c, 'closing'); } catch {}
    return this.core.webSocketClose(ws);
  }
  async webSocketError(ws) {
    try { ws.close(1011, 'error'); } catch {}
    return this.core.webSocketClose(ws);
  }
  alarm() { return this.core.alarm(); }
}

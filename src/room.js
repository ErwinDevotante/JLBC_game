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

  fetch(request) {
    return this.core.fetch(request);
  }

  webSocketMessage(ws, message) {
    return this.core.webSocketMessage(ws, message);
  }

  webSocketClose(ws) {
    return this.core.webSocketClose(ws);
  }

  webSocketError(ws) {
    return this.core.webSocketClose(ws);
  }

  alarm() {
    return this.core.alarm();
  }
}

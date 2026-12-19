import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { PaskoRoomCore } from '../src/room-core.js';

if (!globalThis.crypto) globalThis.crypto = webcrypto;

// Node 18 undici Response rejects status 101; shim it cleanly for DO WebSocket upgrade tests
const OrigResponse = globalThis.Response;
globalThis.Response = class ShimResponse extends OrigResponse {
  constructor(body, init = {}) {
    if (init && init.status === 101) {
      super(body, { ...init, status: 200 });
      this._status101 = true;
      this.webSocket = init.webSocket;
    } else {
      super(body, init);
    }
  }
  get status() {
    return this._status101 ? 101 : super.status;
  }
};

export class MockWebSocket {
  constructor() {
    this.accepted = false;
    this.closed = false;
    this.attachment = null;
    this.sent = [];
  }
  accept() { this.accepted = true; }
  send(str) {
    if (!this.closed) this.sent.push(JSON.parse(str));
  }
  close() { this.closed = true; }
  serializeAttachment(obj) { this.attachment = structuredClone(obj); }
  deserializeAttachment() { return this.attachment ? structuredClone(this.attachment) : null; }
}

if (!globalThis.WebSocketPair) {
  globalThis.WebSocketPair = class {
    constructor() {
      this[0] = new MockWebSocket();
      this[1] = new MockWebSocket();
    }
  };
}

export class MockCtx {
  constructor() {
    this.kv = new Map();
    this.alarmTs = null;
    this.sockets = [];
    this.storage = {
      get: async (k) => {
        const v = this.kv.get(k);
        return v === undefined ? undefined : structuredClone(v);
      },
      put: async (k, v) => {
        this.kv.set(k, structuredClone(v));
      },
      delete: async (k) => {
        this.kv.delete(k);
      },
      setAlarm: async (ts) => {
        this.alarmTs = ts;
      },
      deleteAlarm: async () => {
        this.alarmTs = null;
      }
    };
  }
  async blockConcurrencyWhile(fn) {
    return fn();
  }
  acceptWebSocket(ws) {
    ws.accept();
    this.sockets.push(ws);
  }
  getWebSockets() {
    return this.sockets.filter((s) => !s.closed);
  }
  // Simulate DO hibernation: keep storage & open sockets, recreate room instance
  hibernate(envObj) {
    return new PaskoRoomCore(this, envObj);
  }
}

// NEXT_COOLDOWN_MS=0 lets automated tests send consecutive host:next events quickly
export const env = {
  HOST_KEY: 'secret123',
  QUESTION_SECONDS: '20',
  REVEAL_SECONDS: '8',
  NEXT_COOLDOWN_MS: '0'
};

export async function openWs(room) {
  const req = new Request('https://game.test/ws', { headers: { Upgrade: 'websocket' } });
  const res = await room.fetch(req);
  assert.equal(res.status, 101);
  // Server socket is the last accepted socket in MockCtx
  return room.ctx.sockets[room.ctx.sockets.length - 1];
}

let ackSeq = 1;
export async function sendEv(room, ws, ev, data = {}, expectAck = true) {
  const ackId = expectAck ? ackSeq++ : undefined;
  const before = ws.sent.length;
  await room.webSocketMessage(ws, JSON.stringify({ ev, data, ackId }));
  if (!expectAck) return null;
  for (let i = ws.sent.length - 1; i >= before; i--) {
    if (ws.sent[i].ackId === ackId) return ws.sent[i].data;
  }
  return null;
}

export function lastState(ws) {
  for (let i = ws.sent.length - 1; i >= 0; i--) {
    if (ws.sent[i].ev === 'state') return ws.sent[i].data;
  }
  return null;
}

export async function getJson(room, path, headers = {}) {
  const res = await room.fetch(new Request('https://game.test' + path, { method: 'GET', headers }));
  return { status: res.status, body: await res.json().catch(() => null) };
}

export async function postJson(room, path, payload, headers = {}) {
  const res = await room.fetch(
    new Request('https://game.test' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(payload)
    })
  );
  return { status: res.status, body: await res.json().catch(() => null) };
}

export { assert, PaskoRoomCore };

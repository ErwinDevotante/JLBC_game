/* Lightweight native WebSocket client with stale-socket isolation, pong watchdog, ack timeout, and instant wake reconnect. */
(function () {
  'use strict';

  function io(opts) {
    opts = opts || {};
    var maxDelay = opts.reconnectionDelayMax || 3000;
    var delay = 400;
    var listeners = {};
    var pendingAcks = {};
    var ackSeq = 0;
    var ws = null;
    var pingTimer = null;
    var pongTimer = null;
    var reconnectTimer = null;
    var closed = false;

    function fire(ev, arg) {
      var list = listeners[ev];
      if (!list) return;
      for (var i = 0; i < list.length; i++) {
        try { list[i](arg); } catch (e) { console.error(e); }
      }
    }

    function stopTimers() {
      if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
      if (pongTimer) { clearTimeout(pongTimer); pongTimer = null; }
    }

    function flushPending(errMsg) {
      var pending = pendingAcks;
      pendingAcks = {};
      Object.keys(pending).forEach(function (id) {
        var entry = pending[id];
        if (entry && entry.timer) clearTimeout(entry.timer);
        if (entry && typeof entry.cb === 'function') {
          try { entry.cb({ ok: false, error: errMsg || 'Connection lost. Retrying…', offline: true }); } catch (e) {}
        }
      });
    }

    function scheduleReconnect(immediate) {
      if (closed) return;
      if (immediate && reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (reconnectTimer) return;
      var wait = immediate ? 50 : delay;
      reconnectTimer = setTimeout(function () {
        reconnectTimer = null;
        connect();
      }, wait);
      if (!immediate) delay = Math.min(maxDelay, Math.round(delay * 1.55));
    }

    // Give up on a socket that is dead or half-open. We do NOT wait for its `close` event
    // (on a dead network it may take minutes, or never arrive): detach it now and reconnect.
    function abandon(sock) {
      if (sock !== ws) return;
      ws = null;
      stopTimers();
      try { sock.close(); } catch (e) {}
      flushPending('Connection lost. Retrying…');
      fire('disconnect');
      scheduleReconnect(true);
    }

    // Send a ping and drop the socket if nothing at all comes back within `ms`.
    function probe(sock, ms) {
      if (sock !== ws || sock.readyState !== WebSocket.OPEN) return;
      try {
        sock.send('ping');
        if (pongTimer) clearTimeout(pongTimer);
        pongTimer = setTimeout(function () { pongTimer = null; abandon(sock); }, ms);
      } catch (e) { abandon(sock); }
    }

    function connect() {
      if (closed) return;
      // Cleanly detach any previous socket so its late close event can never poison the new connection
      if (ws) {
        var prev = ws;
        ws = null;
        try { prev.close(); } catch (e) {}
      }
      stopTimers();

      var proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      var url = proto + '//' + location.host + '/ws';
      var sock;
      try {
        sock = new WebSocket(url);
      } catch (e) {
        fire('connect_error', e);
        scheduleReconnect(false);
        return;
      }

      ws = sock;
      var opened = false;

      // A connection attempt that hangs (weak signal / captive portal) must not stall us forever.
      var connectTimer = setTimeout(function () {
        if (sock !== ws || opened) return;
        ws = null;
        try { sock.close(); } catch (e) {}
        fire('connect_error');
        scheduleReconnect(false);
      }, 6000);

      sock.addEventListener('open', function () {
        if (sock !== ws) return;
        clearTimeout(connectTimer);
        opened = true;
        delay = 400;
        stopTimers();
        pingTimer = setInterval(function () {
          // Half-open mobile/Wi-Fi socket watchdog: reconnect if no response in 8s
          probe(sock, 8000);
        }, 20000);
        fire('connect');
      });

      sock.addEventListener('message', function (ev) {
        if (sock !== ws) return;
        if (pongTimer) { clearTimeout(pongTimer); pongTimer = null; }
        if (ev.data === 'pong') return;
        var msg;
        try { msg = JSON.parse(ev.data); } catch (e) { return; }
        if (msg.ackId != null) {
          var entry = pendingAcks[msg.ackId];
          if (entry) {
            delete pendingAcks[msg.ackId];
            if (entry.timer) clearTimeout(entry.timer);
            try { entry.cb(msg.data); } catch (e) { console.error(e); }
          }
          return;
        }
        if (msg.ev) fire(msg.ev, msg.data);
      });

      sock.addEventListener('error', function () {
        if (sock !== ws) return;
        if (!opened) fire('connect_error');
      });

      sock.addEventListener('close', function () {
        clearTimeout(connectTimer);
        if (sock !== ws) return;
        ws = null;
        stopTimers();
        flushPending('Connection lost. Retrying…');
        if (opened) fire('disconnect');
        else fire('connect_error');
        scheduleReconnect(false);
      });
    }

    // Instantly recover when phone wakes from sleep or Wi-Fi comes back online
    window.addEventListener('online', function () {
      if (closed) return;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        delay = 400;
        scheduleReconnect(true);
      } else {
        probe(ws, 4000); // Wi-Fi/cell handover often leaves the old socket half-open
      }
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && !closed) {
        if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
          delay = 400;
          scheduleReconnect(true);
        } else if (ws.readyState === WebSocket.OPEN) {
          // Probe socket health right away when returning to tab (phone woke from sleep)
          probe(ws, 4000);
        }
      }
    });

    connect();

    return {
      isConnected: function () { return !!(ws && ws.readyState === WebSocket.OPEN); },
      forceReconnect: function () {
        if (closed) return;
        delay = 400;
        connect();
      },
      on: function (ev, fn) {
        if (!listeners[ev]) listeners[ev] = [];
        listeners[ev].push(fn);
        // If already connected when listener attaches, fire immediately so UI never misses initial connect
        if (ev === 'connect' && ws && ws.readyState === WebSocket.OPEN) {
          try { fn(); } catch (e) { console.error(e); }
        }
        return this;
      },
      emit: function (ev, data, ack) {
        if (typeof data === 'function') { ack = data; data = undefined; }
        if (!ws || ws.readyState !== WebSocket.OPEN) {
          if (typeof ack === 'function') ack({ ok: false, error: 'Offline right now.', offline: true });
          return this;
        }
        var payload = { ev: ev };
        if (data !== undefined) payload.data = data;
        if (typeof ack === 'function') {
          var id = ++ackSeq;
          payload.ackId = id;
          var timer = setTimeout(function () {
            var entry = pendingAcks[id];
            if (entry) {
              delete pendingAcks[id];
              try { entry.cb({ ok: false, error: 'Server timeout. Try again.', offline: true }); } catch (e) {}
            }
          }, 12000);
          pendingAcks[id] = { cb: ack, timer: timer };
        }
        try {
          ws.send(JSON.stringify(payload));
        } catch (e) {
          if (payload.ackId && pendingAcks[payload.ackId]) {
            clearTimeout(pendingAcks[payload.ackId].timer);
            delete pendingAcks[payload.ackId];
          }
          if (typeof ack === 'function') ack({ ok: false, error: 'Could not send.', offline: true });
        }
        return this;
      },
      close: function () {
        closed = true;
        stopTimers();
        flushPending('Closed');
        if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
        if (ws) { try { ws.close(); } catch (e) {} ws = null; }
      }
    };
  }

  window.io = io;
})();

/* Lightweight native WebSocket client with pong watchdog for JTLB Christmas Fellowship on Cloudflare Workers. */
(function () {
  'use strict';

  function io(opts) {
    opts = opts || {};
    var maxDelay = opts.reconnectionDelayMax || 3000;
    var delay = 500;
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

    function scheduleReconnect() {
      if (closed || reconnectTimer) return;
      reconnectTimer = setTimeout(function () {
        reconnectTimer = null;
        connect();
      }, delay);
      delay = Math.min(maxDelay, Math.round(delay * 1.6));
    }

    function connect() {
      if (closed) return;
      var proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      var url = proto + '//' + location.host + '/ws';
      try {
        ws = new WebSocket(url);
      } catch (e) {
        fire('connect_error', e);
        scheduleReconnect();
        return;
      }

      var opened = false;

      ws.addEventListener('open', function () {
        opened = true;
        delay = 500;
        stopTimers();
        pingTimer = setInterval(function () {
          if (ws && ws.readyState === WebSocket.OPEN) {
            try {
              ws.send('ping');
              if (pongTimer) clearTimeout(pongTimer);
              pongTimer = setTimeout(function () {
                // Half-open mobile socket watchdog: force reconnect if no pong in 10s
                try { if (ws) ws.close(); } catch (e) {}
              }, 10000);
            } catch (e) {}
          }
        }, 25000);
        fire('connect');
      });

      ws.addEventListener('message', function (ev) {
        if (pongTimer) { clearTimeout(pongTimer); pongTimer = null; }
        if (ev.data === 'pong') return;
        var msg;
        try { msg = JSON.parse(ev.data); } catch (e) { return; }
        if (msg.ackId != null) {
          var cb = pendingAcks[msg.ackId];
          if (cb) {
            delete pendingAcks[msg.ackId];
            try { cb(msg.data); } catch (e) { console.error(e); }
          }
          return;
        }
        if (msg.ev) fire(msg.ev, msg.data);
      });

      ws.addEventListener('error', function () {
        if (!opened) fire('connect_error');
      });

      ws.addEventListener('close', function () {
        stopTimers();
        var pending = pendingAcks;
        pendingAcks = {};
        Object.keys(pending).forEach(function (id) {
          try { pending[id]({ ok: false, error: 'Connection lost. Retrying…', offline: true }); } catch (e) {}
        });
        if (opened) fire('disconnect');
        else fire('connect_error');
        scheduleReconnect();
      });
    }

    connect();

    return {
      isConnected: function () { return !!(ws && ws.readyState === WebSocket.OPEN); },
      on: function (ev, fn) {
        if (!listeners[ev]) listeners[ev] = [];
        listeners[ev].push(fn);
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
          pendingAcks[id] = ack;
        }
        try {
          ws.send(JSON.stringify(payload));
        } catch (e) {
          if (payload.ackId) delete pendingAcks[payload.ackId];
          if (typeof ack === 'function') ack({ ok: false, error: 'Could not send.', offline: true });
        }
        return this;
      },
      close: function () {
        closed = true;
        stopTimers();
        if (reconnectTimer) clearTimeout(reconnectTimer);
        if (ws) ws.close();
      }
    };
  }

  window.io = io;
})();

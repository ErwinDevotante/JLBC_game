/* Zero-dependency Web Audio API sound effects for the Host projector screen. */
(function () {
  'use strict';

  var AudioCtx = window.AudioContext || window.webkitAudioContext;
  var ctx = null;
  var muted = false;

  function ensure() {
    if (muted || !AudioCtx) return null;
    if (!ctx) {
      try { ctx = new AudioCtx(); } catch (e) { return null; }
    }
    if (ctx.state === 'suspended') {
      try { ctx.resume(); } catch (e) {}
    }
    return ctx;
  }

  function tone(freq, dur, type, vol, delay) {
    var c = ensure();
    if (!c) return;
    var now = c.currentTime + (delay || 0);
    var osc = c.createOscillator();
    var gain = c.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(vol || 0.12, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  window.PaskoSFX = {
    isMuted: function () { return muted; },
    toggle: function () {
      muted = !muted;
      if (!muted) tone(660, 0.12, 'triangle', 0.1, 0);
      return !muted;
    },
    join: function () {
      tone(587.33, 0.11, 'triangle', 0.08, 0);
      tone(880, 0.16, 'triangle', 0.08, 0.07);
    },
    photo: function () {
      tone(784, 0.09, 'sine', 0.09, 0);
      tone(1174.66, 0.14, 'triangle', 0.09, 0.06);
    },
    tick: function (urgent) {
      tone(urgent ? 980 : 720, 0.07, 'sine', urgent ? 0.12 : 0.07, 0);
    },
    round: function () {
      [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
        tone(f, 0.22, 'triangle', 0.1, i * 0.07);
      });
    },
    reveal: function () {
      [440, 554.37, 659.25, 880].forEach(function (f, i) {
        tone(f, 0.28, 'triangle', 0.11, i * 0.055);
      });
    },
    final: function () {
      var notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5];
      var times = [0, 0.1, 0.2, 0.32, 0.46, 0.58];
      notes.forEach(function (f, i) {
        tone(f, i === notes.length - 1 ? 0.65 : 0.2, 'triangle', 0.13, times[i]);
      });
    }
  };
})();

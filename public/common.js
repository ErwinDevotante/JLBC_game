/* Shared helpers for player, host, VIP, and admin pages. Lahat ng text ay dumadaan sa textContent. */
(function () {
  'use strict';

  var EMOJIS = ['🎄', '⭐', '🔔', '🎁', '🦌', '⛄', '🕊️', '🌟', '🕯️', '🎅', '🤶', '🧦', '🍪', '🛷', '❄️', '👼', '🐑', '🎶', '🍬', '🥁'];
  var REACTIONS = ['🎄', '😂', '👏', '🔥', '❤️', '🙌'];

  function h(tag, props) {
    var el = document.createElement(tag);
    var p = props || {};
    Object.keys(p).forEach(function (k) {
      var v = p[k];
      if (k === 'class') el.className = v;
      else if (k.indexOf('on') === 0 && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }
  function append(el, kid) {
    if (kid == null || kid === false) return;
    if (Array.isArray(kid)) return kid.forEach(function (k) { append(el, k); });
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }

  // Parol: five-point star na may dalawang buntot.
  function parol(cls) {
    var wrap = document.createElement('div');
    wrap.innerHTML =
      '<svg class="parol ' + (cls || '') + '" viewBox="0 0 120 150" role="img" aria-label="Parol" xmlns="http://www.w3.org/2000/svg">' +
      '<path d="M47 98 L36 146 L56 118 Z" fill="#d62839"/><path d="M73 98 L84 146 L64 118 Z" fill="#ffc83d"/>' +
      '<polygon points="60,4 74.11,40.58 113.26,42.7 82.83,67.42 92.92,105.3 60,84 27.08,105.3 37.17,67.42 6.74,42.7 45.89,40.58" fill="#ffc83d" stroke="#b98a14" stroke-width="2" stroke-linejoin="round"/>' +
      '<polygon points="60,22 68,46 94,47 74,63 81,88 60,74 39,88 46,63 26,47 52,46" fill="#d62839" opacity="0.92"/>' +
      '<polygon points="60,40 65,54 80,55 68,64 72,78 60,70 48,78 52,64 40,55 55,54" fill="#fff3d1"/>' +
      '</svg>';
    return wrap.firstChild;
  }

  window.PaskoUI = { h: h, parol: parol, EMOJIS: EMOJIS, REACTIONS: REACTIONS };
})();

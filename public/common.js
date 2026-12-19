/* Shared UI helpers, simplified JTLB Church emblem, Christian avatars, and photo-reaction compressor. */
(function () {
  'use strict';

  var EMOJIS = [
    '⭐', '🕊️', '✝️', '📖', '🕯️', '🌟', '🎄', '🔔', '🎁', '🎶',
    '👼', '🐑', '👑', '🍞', '❤️', '🙌', '✨', '🎵', '🌿', '💛'
  ];
  var REACTIONS = ['🙌', '❤️', '😂', '👏', '🔥', '✝️'];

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

  // Simplified emblem inspired by Jesus the Living Bread Church logo:
  // Gold ring + Deep Ocean Blue globe + Wooden Cross + White Dove w/ Olive Branch + Open Bible w/ Crimson Ribbon + Bethlehem Star
  function emblem(cls) {
    var wrap = document.createElement('div');
    wrap.innerHTML =
      '<svg class="emblem ' + (cls || '') + '" viewBox="0 0 140 140" role="img" aria-label="Jesus the Living Bread Church Emblem" xmlns="http://www.w3.org/2000/svg">' +
      '<defs>' +
        '<linearGradient id="jtlbGold" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#ffd95e"/><stop offset="100%" stop-color="#e8a800"/></linearGradient>' +
        '<radialGradient id="jtlbSea" cx="45%" cy="38%" r="65%"><stop offset="0%" stop-color="#1e6b99"/><stop offset="100%" stop-color="#0d3450"/></radialGradient>' +
      '</defs>' +
      '<circle cx="70" cy="70" r="64" fill="url(#jtlbGold)" stroke="#4a2b00" stroke-width="2.5"/>' +
      '<circle cx="70" cy="70" r="53" fill="url(#jtlbSea)" stroke="#4a2b00" stroke-width="2"/>' +
      // Subtle stylized globe arcs
      '<ellipse cx="70" cy="70" rx="28" ry="52" fill="none" stroke="rgba(255,243,209,0.18)" stroke-width="1.5"/>' +
      '<path d="M18 70 H122 M26 48 Q70 58 114 48 M26 92 Q70 82 114 92" fill="none" stroke="rgba(255,243,209,0.18)" stroke-width="1.5"/>' +
      // Radiant Bethlehem Star top-right
      '<polygon points="99,36 102,44 110,47 102,50 99,58 96,50 88,47 96,44" fill="#ffe173"/>' +
      // Warm wooden Cross
      '<rect x="52" y="28" width="12" height="72" rx="2" fill="#6b3410" stroke="#2c1304" stroke-width="2"/>' +
      '<rect x="33" y="46" width="50" height="12" rx="2" fill="#6b3410" stroke="#2c1304" stroke-width="2"/>' +
      // Olive leaf & White Dove
      '<path d="M46 54 Q40 48 39 42 Q45 45 49 51 Z" fill="#2ecc71"/>' +
      '<path d="M51 55 C55 48, 63 49, 68 41 C69 49, 66 56, 61 59 C65 62, 62 66, 56 64 C51 63, 49 59, 51 55 Z" fill="#ffffff" stroke="#1b2a38" stroke-width="1.4" stroke-linejoin="round"/>' +
      '<circle cx="53.5" cy="54.5" r="1.2" fill="#1b2a38"/>' +
      // Open Bible with gold cover & crimson bookmark
      '<path d="M36 96 L58 92 L58 111 L34 113 Z" fill="#fffdf6" stroke="#d99400" stroke-width="2" stroke-linejoin="round"/>' +
      '<path d="M80 96 L58 92 L58 111 L82 113 Z" fill="#fffdf6" stroke="#d99400" stroke-width="2" stroke-linejoin="round"/>' +
      '<path d="M56.5 92 L60.5 92 L60.5 117 L58.5 113.5 L56.5 117 Z" fill="#d62839"/>' +
      '</svg>';
    return wrap.firstChild;
  }

  // Center-crop & compress a camera/gallery photo to a tiny 240x240 JPEG (~12-18KB) for fast mobile photo reactions
  function compressPhoto(file, cb) {
    if (!file) return cb('No photo selected.');
    var reader = new FileReader();
    reader.onerror = function () { cb('Could not read photo.'); };
    reader.onload = function () {
      var img = new Image();
      img.onerror = function () { cb('Invalid image.'); };
      img.onload = function () {
        var size = 240;
        var cv = document.createElement('canvas');
        cv.width = size;
        cv.height = size;
        var ctx = cv.getContext('2d');
        var minSide = Math.min(img.width, img.height);
        var sx = (img.width - minSide) / 2;
        var sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        var dataUrl = cv.toDataURL('image/jpeg', 0.72);
        if (dataUrl.length > 46000) dataUrl = cv.toDataURL('image/jpeg', 0.55);
        cb(null, dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  }

  window.PaskoUI = { h: h, emblem: emblem, EMOJIS: EMOJIS, REACTIONS: REACTIONS, compressPhoto: compressPhoto };
})();

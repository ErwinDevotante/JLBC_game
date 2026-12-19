/* Shared UI helpers, custom JTLB Church emblem, Christian avatars, safe storage, haptics, and fast photo compressor. */
(function () {
  'use strict';

  var EMOJIS = [
    '⭐', '🕊️', '✝️', '📖', '🌟', '🎄', '🔔', '🎁', '🎶',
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

  // Custom transparent JTLB Church Christmas Fellowship emblem (high-visibility PNG)
  function emblem(cls) {
    var img = document.createElement('img');
    img.className = 'emblem' + (cls ? ' ' + cls : '');
    img.src = '/emblem.png?v=3.1';
    img.alt = 'JLBC Christian Fellowship (Jesus The Living Bread Church) Emblem';
    img.decoding = 'async';
    img.draggable = false;
    return img;
  }

  function vibrate(ms) {
    try { if (navigator.vibrate) navigator.vibrate(ms || 15); } catch (e) {}
  }

  function safeGet(store, key) {
    try { return store.getItem(key); } catch (e) { return null; }
  }
  function safeSet(store, key, val) {
    try { store.setItem(key, val); } catch (e) {}
  }
  function safeRemove(store, key) {
    try { store.removeItem(key); } catch (e) {}
  }

  // Memory-efficient center-crop & compress to 240x240 JPEG (~12-22KB) for fast mobile photo reactions
  function compressPhoto(file, cb) {
    if (!file) return cb('No photo selected.');
    var objUrl = null;
    var done = false;
    function finish(err, url) {
      if (done) return;
      done = true;
      if (objUrl) { try { URL.revokeObjectURL(objUrl); } catch (e) {} }
      cb(err, url);
    }

    function processImg(srcUrl) {
      var img = new Image();
      img.onerror = function () { finish('Invalid photo. Try another one.'); };
      img.onload = function () {
        try {
          var size = 240;
          var cv = document.createElement('canvas');
          cv.width = size;
          cv.height = size;
          var ctx = cv.getContext('2d');
          if (!ctx) return finish('Browser cannot process photo.');
          var minSide = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
          if (!minSide) return finish('Empty photo.');
          var sx = ((img.naturalWidth || img.width) - minSide) / 2;
          var sy = ((img.naturalHeight || img.height) - minSide) / 2;
          ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
          var q = 0.72;
          var dataUrl = cv.toDataURL('image/jpeg', q);
          while (dataUrl.length > 46000 && q > 0.32) {
            q -= 0.14;
            dataUrl = cv.toDataURL('image/jpeg', q);
          }
          if (dataUrl.length > 46000) return finish('Photo too large. Try a simpler shot.');
          finish(null, dataUrl);
        } catch (e) {
          finish('Could not process photo.');
        }
      };
      img.src = srcUrl;
    }

    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      try {
        objUrl = URL.createObjectURL(file);
        processImg(objUrl);
        return;
      } catch (e) {}
    }

    var reader = new FileReader();
    reader.onerror = function () { finish('Could not read photo.'); };
    reader.onload = function () { processImg(String(reader.result || '')); };
    reader.readAsDataURL(file);
  }

  // ---- Mga mukha (avatar PNG) ----
  var FACES = window.PASKO_FACES || [];
  var FACE_BY_ID = {};
  FACES.forEach(function (f) { FACE_BY_ID[f.id] = f; });

  function norm(t) { return String(t || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }

  // Hanapin ang mukha ayon sa tinype na pangalan.
  // exact: eksaktong unang salita (hal. "Neri" o "Neri R."). suggest: iisang mukha lang ang nagsisimula sa 3+ letra.
  function faceByName(typed) {
    var first = norm(String(typed || '').trim().split(/\s+/)[0]);
    if (!first) return { exact: null, suggest: null };
    var exact = null, starts = [];
    FACES.forEach(function (f) {
      var k = norm(f.name);
      if (k === first) exact = f;
      else if (first.length >= 3 && k.indexOf(first) === 0) starts.push(f);
    });
    return { exact: exact, suggest: exact ? null : (starts.length === 1 ? starts[0] : null) };
  }

  // Mga mukhang tugma sa tinype (para sa pag-filter ng grid)
  function filterFaces(typed) {
    var first = norm(String(typed || '').trim().split(/\s+/)[0]);
    if (!first) return FACES;
    var out = FACES.filter(function (f) { return norm(f.name).indexOf(first) === 0; });
    return out.length ? out : FACES;
  }

  // Detect matching faces as user types (checks all words, e.g. "Pastor Roland" -> Roland)
  function matchFaces(typed) {
    var raw = String(typed || '').trim();
    if (raw.length < 2) return { exact: null, candidates: [] };
    var words = raw.split(/\s+/).map(norm).filter(function (w) { return w.length >= 2; });
    if (!words.length) return { exact: null, candidates: [] };
    var exact = null;
    var seen = {};
    var candidates = [];
    FACES.forEach(function (f) {
      var k = norm(f.name);
      for (var i = 0; i < words.length; i++) {
        var w = words[i];
        if (k === w) {
          if (!exact) exact = f;
          if (!seen[f.id]) { seen[f.id] = true; candidates.push(f); }
          break;
        }
        if (k.indexOf(w) === 0 || (w.length >= 3 && k.indexOf(w) !== -1)) {
          if (!seen[f.id]) { seen[f.id] = true; candidates.push(f); }
          break;
        }
      }
    });
    return { exact: exact, candidates: candidates };
  }

  // Avatar element: mukha kung meron, kung wala ay emoji.
  function avatar(p, size) {
    size = size || 28;
    if (p && p.face && FACE_BY_ID[p.face]) {
      var src = '/avatars/' + (size <= 80 ? 'thumb/' : '') + p.face + '.png?v=3.5.3';
      var img = h('img', { class: 'face', src: src, alt: '', width: size, height: size, draggable: 'false' });
      img.addEventListener('error', function () {
        var sp = h('span', { class: 'emo', style: 'font-size:' + Math.round(size * 0.8) + 'px' }, (p && p.emoji) || '⭐');
        if (img.parentNode) img.replaceWith(sp);
      });
      return img;
    }
    return h('span', { class: 'emo', style: 'font-size:' + Math.round(size * 0.8) + 'px;width:' + size + 'px;height:' + size + 'px' }, (p && (p.emoji || p.avatar)) || '⭐');
  }

  // Avatar + pangalan bilang listahan ng mga node
  function nameTag(p, size, name) { return [avatar(p, size), ' ', name != null ? name : (p && (p.name || p.label)) || '']; }

  window.PaskoUI = {
    h: h,
    FACES: FACES,
    faceByName: faceByName,
    filterFaces: filterFaces,
    matchFaces: matchFaces,
    avatar: avatar,
    nameTag: nameTag,
    emblem: emblem,
    EMOJIS: EMOJIS,
    REACTIONS: REACTIONS,
    compressPhoto: compressPhoto,
    vibrate: vibrate,
    safeGet: safeGet,
    safeSet: safeSet,
    safeRemove: safeRemove
  };
})();

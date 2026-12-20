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

  // Avatar element: member face -> camera face (oval cut-out) -> emoji.
  function photoUrl(p) { return '/api/pface/' + encodeURIComponent(p.pid) + '?r=' + (Number(p.photo) || 1); }
  function avatar(p, size) {
    size = size || 28;
    function emo() {
      return h('span', { class: 'emo', style: 'font-size:' + Math.round(size * 0.8) + 'px;width:' + size + 'px;height:' + size + 'px' }, (p && (p.emoji || p.avatar)) || '⭐');
    }
    if (p && p.photo && p.pid) {
      // Visitor's camera face: oval "sticker" (white rim + soft shadow), same footprint as a member face.
      var w = Math.round(size * 0.84);
      var pimg = h('img', { class: 'face pface', src: photoUrl(p), alt: '', width: w, height: size, draggable: 'false', style: 'width:' + w + 'px;height:' + size + 'px;border-width:' + Math.max(1.5, size * 0.035).toFixed(1) + 'px' });
      pimg.addEventListener('error', function () { if (pimg.parentNode) pimg.replaceWith(emo()); });
      return pimg;
    }
    if (p && p.face && FACE_BY_ID[p.face]) {
      var src = '/avatars/' + (size <= 80 ? 'thumb/' : '') + p.face + '.png?v=3.7.1';
      var img = h('img', { class: 'face', src: src, alt: '', width: size, height: size, draggable: 'false' });
      img.addEventListener('error', function () { if (img.parentNode) img.replaceWith(emo()); });
      return img;
    }
    return emo();
  }

  // ---------------------------------------------------------------------------
  // Camera capture (live selfie). opts: { oval: true|false, w, h, maxLen, title, hint, onDone(err|null, dataUrl) }
  // Falls back to the phone's own camera app (<input capture>) when getUserMedia is blocked (in-app browsers, denied).
  // ---------------------------------------------------------------------------
  function coverRect(sw, sh, aspect) {
    var rw = sw, rh = sw / aspect;
    if (rh > sh) { rh = sh; rw = sh * aspect; }
    return { x: (sw - rw) / 2, y: (sh - rh) / 2, w: rw, h: rh };
  }
  function encodeJpeg(cv, maxLen) {
    var q = 0.82, url = cv.toDataURL('image/jpeg', q);
    while (url.length > maxLen && q > 0.3) { q -= 0.1; url = cv.toDataURL('image/jpeg', q); }
    return url.length > maxLen ? null : url;
  }
  function drawCrop(src, sw, sh, o, mirror) {
    var cv = document.createElement('canvas');
    cv.width = o.w; cv.height = o.h;
    var ctx = cv.getContext('2d');
    var r = coverRect(sw, sh, o.w / o.h);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, o.w, o.h);
    if (mirror) { ctx.translate(o.w, 0); ctx.scale(-1, 1); }
    ctx.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, o.w, o.h);
    return cv;
  }
  // Picks a face-centred crop if the browser has the Shape Detection API; otherwise centre crop.
  function smartCropFromImage(img, o, cb) {
    var sw = img.naturalWidth || img.width, sh = img.naturalHeight || img.height;
    function fallback() { cb(drawCrop(img, sw, sh, o, false)); }
    try {
      var FD = window['FaceDetector'];
      if (!FD) return fallback();
      new FD({ fastMode: true, maxDetectedFaces: 1 }).detect(img).then(function (faces) {
        if (!faces || !faces.length) return fallback();
        var b = faces[0].boundingBox, aspect = o.w / o.h;
        var ch = Math.min(sh, Math.max(b.height * 2.1, 40)), cw = ch * aspect;
        if (cw > sw) { cw = sw; ch = cw / aspect; }
        var cx = b.x + b.width / 2, cy = b.y + b.height / 2;
        var x = Math.min(Math.max(0, cx - cw / 2), sw - cw), y = Math.min(Math.max(0, cy - ch / 2 - ch * 0.04), sh - ch);
        var cv = document.createElement('canvas'); cv.width = o.w; cv.height = o.h;
        var ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, o.w, o.h);
        ctx.drawImage(img, x, y, cw, ch, 0, 0, o.w, o.h);
        cb(cv);
      }, fallback);
    } catch (e) { fallback(); }
  }
  function fileToCanvas(file, o, cb) {
    var url = null;
    try { url = URL.createObjectURL(file); } catch (e) { return cb('Hindi mabasa ang picture.'); }
    var img = new Image();
    img.onerror = function () { URL.revokeObjectURL(url); cb('Hindi mabasa ang picture. Subukan ulit.'); };
    img.onload = function () { smartCropFromImage(img, o, function (cv) { URL.revokeObjectURL(url); cb(null, cv); }); };
    img.src = url;
  }

  function openCamera(opts) {
    opts = opts || {};
    var o = { w: opts.w || 200, h: opts.h || 250 };
    var maxLen = opts.maxLen || 52000;
    var oval = opts.oval !== false;
    var stream = null, facing = 'user', finished = false, shot = null;
    var video = h('video', { class: 'cam-video', autoplay: '', playsinline: '', muted: '' });
    video.muted = true;
    var frame = h('div', { class: 'cam-frame' + (oval ? ' oval' : ''), style: 'aspect-ratio:' + o.w + '/' + o.h }, video);
    var msg = h('div', { class: 'cam-msg' }, 'Binubuksan ang camera…');
    var title = h('div', { class: 'cam-title' }, opts.title || '📸 Kunan tayo!');
    var hint = h('div', { class: 'cam-hint' }, opts.hint || 'Ilagay ang mukha mo sa loob ng oval');
    var fileIn = h('input', { type: 'file', accept: 'image/*', capture: 'user', hidden: '' });
    var bShoot = h('button', { class: 'cam-shoot', type: 'button', 'aria-label': 'Kunan', onclick: shoot });
    var bFlip = h('button', { class: 'cam-side', type: 'button', onclick: function () { facing = facing === 'user' ? 'environment' : 'user'; start(); } }, '🔄');
    var bFile = h('button', { class: 'cam-side', type: 'button', onclick: function () { fileIn.click(); } }, '🖼️');
    var bClose = h('button', { class: 'cam-close', type: 'button', 'aria-label': 'Isara', onclick: function () { done('cancel'); } }, '✕');
    var bRetake = h('button', { class: 'btn ghost', type: 'button', onclick: retake }, '🔄 Ulit');
    var bOk = h('button', { class: 'btn', type: 'button', onclick: accept }, '✅ Okay na!');
    var controls = h('div', { class: 'cam-controls' }, bFile, bShoot, bFlip);
    var review = h('div', { class: 'cam-review', hidden: '' }, bRetake, bOk);
    var ov = h('div', { class: 'cam-ov', role: 'dialog', 'aria-modal': 'true' }, bClose, title, frame, msg, hint, controls, review, fileIn);

    function stop() { if (stream) { stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} }); stream = null; } }
    function done(err, url) {
      if (finished) return; finished = true;
      stop(); ov.remove(); document.documentElement.classList.remove('cam-open');
      if (opts.onDone) opts.onDone(err, url);
    }
    function showShot(cv) {
      shot = cv;
      cv.className = 'cam-shot';
      frame.querySelectorAll('.cam-shot').forEach(function (n) { n.remove(); });
      frame.append(cv);
      video.style.visibility = 'hidden';
      controls.hidden = true; review.hidden = false; hint.textContent = 'Ayos ba? Pwedeng ulitin.';
      msg.textContent = '';
    }
    function retake() {
      shot = null;
      frame.querySelectorAll('.cam-shot').forEach(function (n) { n.remove(); });
      video.style.visibility = ''; controls.hidden = false; review.hidden = true;
      hint.textContent = opts.hint || 'Ilagay ang mukha mo sa loob ng oval';
      if (!stream) start();
    }
    function accept() {
      if (!shot) return;
      var url = encodeJpeg(shot, maxLen);
      if (!url) { msg.textContent = 'Masyadong malaki ang picture. Ulitin.'; return; }
      done(null, url);
    }
    function shoot() {
      if (!video.videoWidth) { msg.textContent = 'Sandali, hindi pa handa ang camera…'; return; }
      PaskoUI.vibrate(20);
      frame.classList.add('flash'); setTimeout(function () { frame.classList.remove('flash'); }, 250);
      var cv = drawCrop(video, video.videoWidth, video.videoHeight, o, facing === 'user');
      showShot(cv);
      stop();
    }
    function fail(text) {
      msg.textContent = text;
      video.style.display = 'none';
      bShoot.disabled = true; bFlip.hidden = true;
      frame.classList.add('empty');
      frame.append(h('div', { class: 'cam-empty' }, '📷'));
      bFile.classList.add('big'); bFile.textContent = '📷 Buksan ang Camera app';
      hint.textContent = 'Pindutin ang button sa baba para kumuha ng selfie.';
    }
    function start() {
      stop();
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return fail('Hindi suportado ng browser na ito ang live camera.');
      msg.textContent = 'Binubuksan ang camera…';
      var timer = setTimeout(function () { if (!stream && !finished) fail('Hindi nag-open ang camera. Subukan ang Camera app.'); }, 9000);
      navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 960 }, height: { ideal: 1200 } }, audio: false }).then(function (s) {
        clearTimeout(timer);
        if (finished) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
        stream = s; video.srcObject = s;
        video.classList.toggle('mirror', facing === 'user');
        var pr = video.play(); if (pr && pr.catch) pr.catch(function () {});
        msg.textContent = '';
      }, function (e) {
        clearTimeout(timer);
        fail(e && e.name === 'NotAllowedError' ? 'Naka-block ang camera permission. Pwede mong gamitin ang Camera app.' : 'Hindi ma-open ang camera. Pwede mong gamitin ang Camera app.');
      });
    }
    fileIn.addEventListener('change', function () {
      var f = fileIn.files && fileIn.files[0]; fileIn.value = '';
      if (!f) return;
      msg.textContent = 'Pinoproseso…';
      fileToCanvas(f, o, function (err, cv) { if (err) { msg.textContent = err; return; } showShot(cv); stop(); });
    });
    document.documentElement.classList.add('cam-open');
    document.body.append(ov);
    start();
    return { close: function () { done('cancel'); } };
  }

  // Live-reaction selfie: square, small (the host screen shows it as a tiny floating bubble)
  function openReactionCamera(onDone) {
    return openCamera({ oval: false, w: 240, h: 240, maxLen: 46000, title: '📷 Live Reaction!', hint: 'Ngiti! Lalabas ka sa malaking screen 🎉', onDone: onDone });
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
    openCamera: openCamera,
    openReactionCamera: openReactionCamera,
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

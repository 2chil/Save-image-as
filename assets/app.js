/* ============================================================
   SaveImageAs — 100% client-side image converter
   ------------------------------------------------------------
   • Nothing is uploaded. Files are decoded with the browser's
     own image decoder, drawn on a <canvas> and re-encoded with
     canvas.toBlob() (PNG / JPG / WebP) or a bundled WebAssembly
     libavif encoder (AVIF).
   • No libraries, no build step, no network requests except the
     AVIF encoder file that ships with this site.
   • Batch download uses a ZIP writer written here in plain JS:
     CRC-32 + CompressionStream('deflate-raw') when available,
     stored (uncompressed) entries otherwise.
   ============================================================ */
(function () {
  'use strict';

  /* ---------------------------------------------------------
     1. ONE LINE TO EDIT AFTER THE CHROME WEB STORE LISTING IS LIVE
        Paste the store URL between the quotes, e.g.
        'https://chromewebstore.google.com/detail/xxxxxxxxxxxxxxxxxxxxxxxx/abcdefghijklmnop'
        Leave it empty and every CTA stays in "coming soon" mode.
     --------------------------------------------------------- */
  var EXTENSION_STORE_URL = 'https://chromewebstore.google.com/detail/save-image-as-%E2%80%94-image-con/lhndcjpmpnnkinfakagdniilcefkmkec';

  /* ---------------------------------------------------------
     2. Format table
     --------------------------------------------------------- */
  var FORMATS = {
    png:  { id: 'png',  mime: 'image/png',  ext: 'png',  label: 'PNG',  lossy: false, opaque: false },
    jpg:  { id: 'jpg',  mime: 'image/jpeg', ext: 'jpg',  label: 'JPG',  lossy: true,  opaque: true  },
    webp: { id: 'webp', mime: 'image/webp', ext: 'webp', label: 'WebP', lossy: true,  opaque: false },
    avif: { id: 'avif', mime: 'image/avif', ext: 'avif', label: 'AVIF', lossy: true,  opaque: false }
  };

  var DEFAULT_SETTINGS = { format: 'png', quality: 0.92, maxWidth: 0 };

  var MAX_FILES = 100;
  var AVIF_TIMEOUT_MS = 120000;

  /* ---------------------------------------------------------
     2b. Analytics (GA4)
        Sends a lightweight event when gtag is present on the
        page. If the tag is blocked or missing, this is a no-op,
        so the converter never depends on analytics.
     --------------------------------------------------------- */
  function track(eventName, params) {
    if (typeof window.gtag !== 'function') return;
    try {
      window.gtag('event', eventName, params || {});
    } catch (err) { /* analytics must never break the converter */ }
  }

  /* ---------------------------------------------------------
     3. Small helpers
     --------------------------------------------------------- */
  function formatBytes(bytes) {
    if (!bytes && bytes !== 0) return '—';
    if (bytes < 1024) return bytes + ' B';
    var units = ['KB', 'MB', 'GB'];
    var value = bytes / 1024;
    var i = 0;
    while (value >= 1024 && i < units.length - 1) { value /= 1024; i++; }
    return (value >= 10 ? value.toFixed(0) : value.toFixed(1).replace(/\.0$/, '')) + ' ' + units[i];
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function safeBaseName(name) {
    var base = String(name || 'image');
    base = base.replace(/^.*[\\/]/, '');
    base = base.replace(/\.[^.]*$/, '');
    base = base.replace(/[\u0000-\u001f<>:"|?*\\/]+/g, '_').replace(/\s+/g, ' ').trim();
    if (!base) base = 'image';
    if (base.length > 80) base = base.slice(0, 80);
    return base;
  }

  function saveBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }

  /* ---------------------------------------------------------
     4. ZIP writer (no dependencies)
     --------------------------------------------------------- */
  var CRC_TABLE = null;

  function crcTable() {
    if (CRC_TABLE) return CRC_TABLE;
    var table = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      table[n] = c >>> 0;
    }
    CRC_TABLE = table;
    return table;
  }

  function crc32(bytes) {
    var table = crcTable();
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) {
      crc = (crc >>> 8) ^ table[(crc ^ bytes[i]) & 0xFF];
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  function dosDateTime(d) {
    var time = ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((Math.floor(d.getSeconds() / 2)) & 31);
    var date = (((d.getFullYear() - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31);
    return { time: time, date: date };
  }

  async function deflateRaw(bytes) {
    if (typeof CompressionStream === 'undefined' || typeof Response === 'undefined') return null;
    try {
      var stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      var buffer = await new Response(stream).arrayBuffer();
      return new Uint8Array(buffer);
    } catch (err) {
      return null;
    }
  }

  async function buildZip(entries, onProgress) {
    var encoder = new TextEncoder();
    var stamp = dosDateTime(new Date());
    var parts = [];
    var central = [];
    var offset = 0;

    for (var i = 0; i < entries.length; i++) {
      var nameBytes = encoder.encode(entries[i].name);
      var raw = entries[i].data;
      var crc = crc32(raw);
      var method = 0;
      var payload = raw;

      if (raw.length > 512) {
        var deflated = await deflateRaw(raw);
        if (deflated && deflated.length < raw.length) {
          method = 8;
          payload = deflated;
        }
      }

      var local = new Uint8Array(30 + nameBytes.length);
      var lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, method, true);
      lv.setUint16(10, stamp.time, true);
      lv.setUint16(12, stamp.date, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, payload.length, true);
      lv.setUint32(22, raw.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      local.set(nameBytes, 30);
      parts.push(local, payload);

      var cd = new Uint8Array(46 + nameBytes.length);
      var cv = new DataView(cd.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, method, true);
      cv.setUint16(12, stamp.time, true);
      cv.setUint16(14, stamp.date, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, payload.length, true);
      cv.setUint32(24, raw.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      cd.set(nameBytes, 46);
      central.push(cd);

      offset += local.length + payload.length;
      if (typeof onProgress === 'function') onProgress(i + 1, entries.length);
    }

    var centralSize = 0;
    for (var j = 0; j < central.length; j++) centralSize += central[j].length;

    var eocd = new Uint8Array(22);
    var ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    var total = offset + centralSize + eocd.length;
    var out = new Uint8Array(total);
    var pos = 0;
    for (var p = 0; p < parts.length; p++) { out.set(parts[p], pos); pos += parts[p].length; }
    for (var q = 0; q < central.length; q++) { out.set(central[q], pos); pos += central[q].length; }
    out.set(eocd, pos);
    return out;
  }

  /* ---------------------------------------------------------
     5. Decoding / encoding
     --------------------------------------------------------- */
  function decodeImage(file) {
    var type = file.type || '';
    var name = file.name || '';
    // SVG is decoded through an <img> so the vector is re-rasterised at the
    // target size instead of being upscaled from its intrinsic bitmap.
    if (/svg/i.test(type) || /\.svg$/i.test(name)) {
      return decodeWithImg(file);
    }
    if (typeof createImageBitmap === 'function') {
      return createImageBitmap(file).catch(function () { return decodeWithImg(file); });
    }
    return decodeWithImg(file);
  }

  /* Vectors have no "native" resolution and icons are meant to be resampled,
     so those two may be enlarged to the width the user asked for. Photos are
     never upscaled. */
  function mayUpscale(file) {
    var type = file.type || '';
    var name = file.name || '';
    return /svg/i.test(type) || /\.svg$/i.test(name) || /ico/i.test(type) || /\.ico$/i.test(name);
  }

  function decodeWithImg(blob) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(blob);
      var img = new Image();
      img.onload = function () {
        if (!img.naturalWidth || !img.naturalHeight) {
          URL.revokeObjectURL(url);
          reject(new Error('This file has no readable image data.'));
          return;
        }
        img._objectUrl = url;
        resolve(img);
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('This file could not be opened as an image.'));
      };
      img.src = url;
    });
  }

  function canvasToBlob(canvas, mime, quality) {
    return new Promise(function (resolve, reject) {
      try {
        canvas.toBlob(function (blob) {
          if (blob) resolve(blob);
          else reject(new Error('Encoding failed. The image may be too large for this browser.'));
        }, mime, quality);
      } catch (err) {
        reject(new Error('Encoding failed. The image may be too large for this browser.'));
      }
    });
  }

  function probeEncode(mime) {
    return new Promise(function (resolve) {
      try {
        var canvas = document.createElement('canvas');
        canvas.width = 8;
        canvas.height = 8;
        var ctx = canvas.getContext('2d');
        if (!ctx) { resolve(false); return; }
        ctx.fillStyle = '#3dd6c4';
        ctx.fillRect(0, 0, 8, 8);
        canvas.toBlob(function (blob) { resolve(!!blob && blob.type === mime); }, mime, 0.8);
      } catch (err) {
        resolve(false);
      }
    });
  }

  /* AVIF: canvas cannot encode it, so a bundled libavif (WASM) worker does. */
  var avifWorker = null;
  var avifSeq = 0;
  var avifPending = {};

  function avifFailAll(message) {
    var ids = Object.keys(avifPending);
    for (var i = 0; i < ids.length; i++) {
      var job = avifPending[ids[i]];
      if (!job) continue;
      delete avifPending[ids[i]];
      clearTimeout(job.timer);
      job.reject(new Error(message));
    }
  }

  function getAvifWorker() {
    if (avifWorker) return avifWorker;
    if (typeof Worker === 'undefined') throw new Error('Web Workers are not available in this browser.');
    avifWorker = new Worker('assets/avif-worker.js', { type: 'module' });
    avifWorker.onmessage = function (event) {
      var msg = event.data || {};
      if (msg.type === 'done' && avifPending[msg.id]) {
        var job = avifPending[msg.id];
        delete avifPending[msg.id];
        clearTimeout(job.timer);
        job.resolve(msg.buffer);
      } else if (msg.type === 'error' && avifPending[msg.id]) {
        var failed = avifPending[msg.id];
        delete avifPending[msg.id];
        clearTimeout(failed.timer);
        failed.reject(new Error(msg.error || 'AVIF encoding failed.'));
      }
    };
    avifWorker.onerror = function (event) {
      var raw = (event && event.message) ? event.message : 'The AVIF encoder crashed.';
      avifFailAll(raw);
      avifWorker = null;
    };
    avifWorker.onmessageerror = function () {
      avifFailAll('The AVIF encoder sent an unreadable message.');
    };
    return avifWorker;
  }

  function avifEncode(imageData, quality) {
    return new Promise(function (resolve, reject) {
      var worker;
      try {
        worker = getAvifWorker();
      } catch (err) {
        reject(err);
        return;
      }
      var id = ++avifSeq;
      var timer = setTimeout(function () {
        if (avifPending[id]) {
          delete avifPending[id];
          reject(new Error('AVIF encoding timed out. Try a smaller image, or choose WebP.'));
        }
      }, AVIF_TIMEOUT_MS);
      avifPending[id] = { resolve: resolve, reject: reject, timer: timer };
      try {
        worker.postMessage({
          type: 'encode',
          id: id,
          data: imageData.data.buffer,
          width: imageData.width,
          height: imageData.height,
          quality: Math.round(quality * 100)
        }, [imageData.data.buffer]);
      } catch (err) {
        delete avifPending[id];
        clearTimeout(timer);
        reject(new Error('AVIF encoding could not start.'));
      }
    });
  }

  async function encodeAvif(canvas, ctx, quality) {
    var imageData;
    try {
      imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    } catch (err) {
      throw new Error('This image cannot be read pixel by pixel (it may be too large).');
    }
    try {
      var buffer = await avifEncode(imageData, quality);
      return new Blob([buffer], { type: 'image/avif' });
    } catch (err) {
      var nativeBlob = await canvasToBlob(canvas, 'image/avif', quality).catch(function () { return null; });
      if (nativeBlob && nativeBlob.type === 'image/avif') return nativeBlob;
      var msg = (err && err.message) ? err.message : 'AVIF encoding failed.';
      if (/could not load|missing|fetch|NetworkError|instantiate/i.test(msg)) {
        msg = 'The AVIF encoder file (avif_enc.wasm) could not be loaded. Check your connection and reload, or export as WebP.';
      }
      throw new Error(msg);
    }
  }

  /* ---------------------------------------------------------
     6. App
     --------------------------------------------------------- */
  function initConverter(root) {
    var state = {
      items: [],
      settings: {
        format: root.getAttribute('data-default-format') || DEFAULT_SETTINGS.format,
        quality: numOr(root.getAttribute('data-default-quality'), DEFAULT_SETTINGS.quality * 100) / 100,
        maxWidth: numOr(root.getAttribute('data-default-width'), DEFAULT_SETTINGS.maxWidth)
      },
      runToken: 0,
      busy: false
    };

    if (!FORMATS[state.settings.format]) state.settings.format = 'png';

    var dropzone = root.querySelector('[data-dropzone]');
    var fileInput = root.querySelector('[data-file-input]');
    var queue = root.querySelector('[data-queue]');
    var summary = root.querySelector('[data-summary]');
    var statusEl = root.querySelector('[data-status]');
    var formatButtons = root.querySelectorAll('[data-format]');
    var qualityInput = root.querySelector('[data-quality]');
    var qualityValue = root.querySelector('[data-quality-value]');
    var qualityCtrl = root.querySelector('[data-quality-ctrl]');
    var widthInput = root.querySelector('[data-width]');
    var widthValue = root.querySelector('[data-width-value]');
    var notice = root.querySelector('[data-notice]');
    var downloadAllBtn = root.querySelector('[data-download-all]');
    var clearBtn = root.querySelector('[data-clear]');
    var countBadge = root.querySelector('[data-count]');

    function numOr(value, fallback) {
      var n = parseInt(value, 10);
      return isNaN(n) ? fallback : n;
    }

    function settingsKey() {
      return state.settings.format + '|' + Math.round(state.settings.quality * 100) + '|' + state.settings.maxWidth;
    }

    function setStatus(text, isError) {
      statusEl.textContent = text || '';
      statusEl.classList.toggle('is-error', !!isError);
    }

    /* ---------- controls ---------- */
    function paintRange(input) {
      if (!input) return;
      var min = parseFloat(input.min) || 0;
      var max = parseFloat(input.max) || 100;
      var val = parseFloat(input.value) || 0;
      var pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
      input.style.setProperty('--fill', pct + '%');
    }

    function syncControls() {
      var fmt = FORMATS[state.settings.format];
      for (var i = 0; i < formatButtons.length; i++) {
        var btn = formatButtons[i];
        var active = btn.getAttribute('data-format') === fmt.id;
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      }
      if (qualityInput) {
        qualityInput.value = String(Math.round(state.settings.quality * 100));
        paintRange(qualityInput);
        var disabled = !fmt.lossy;
        qualityInput.disabled = disabled;
        if (qualityValue) qualityValue.textContent = disabled ? 'lossless' : Math.round(state.settings.quality * 100) + '%';
        if (qualityCtrl) qualityCtrl.classList.toggle('is-disabled', disabled);
      }
      if (widthInput) {
        widthInput.value = String(state.settings.maxWidth);
        paintRange(widthInput);
        if (widthValue) {
          widthValue.textContent = state.settings.maxWidth > 0 ? state.settings.maxWidth + ' px' : 'Original';
        }
      }
      updateSummary();
    }

    /* ---------- queue rendering ---------- */
    function stats() {
      var done = 0;
      var inputBytes = 0;
      var outputBytes = 0;
      for (var i = 0; i < state.items.length; i++) {
        var item = state.items[i];
        inputBytes += item.file.size;
        if (item.status === 'done') {
          done++;
          outputBytes += item.result.blob.size;
        }
      }
      return { done: done, total: state.items.length, input: inputBytes, output: outputBytes };
    }

    function updateSummary() {
      var s = stats();
      if (countBadge) {
        countBadge.textContent = s.total === 0 ? '0 files' : s.total + (s.total === 1 ? ' file' : ' files');
      }
      if (!summary) return;
      if (s.total === 0) {
        summary.innerHTML = '<span class="muted">No files yet — drop an image above to start.</span>';
        if (downloadAllBtn) downloadAllBtn.disabled = true;
        if (clearBtn) clearBtn.disabled = true;
        return;
      }
      var html = '<b>' + s.total + (s.total === 1 ? ' image' : ' images') + '</b> · ' + formatBytes(s.input);
      if (s.done > 0) {
        html += ' → <b>' + formatBytes(s.output) + '</b>';
        var diff = s.input - s.output;
        if (diff > 0 && s.input > 0) {
          html += ' <span class="gain">' + Math.round((diff / s.input) * 100) + '% smaller</span>';
        }
      }
      if (s.done < s.total) html += ' · converting…';
      summary.innerHTML = html;
      if (downloadAllBtn) downloadAllBtn.disabled = s.done === 0;
      if (clearBtn) clearBtn.disabled = false;
    }

    function renderItem(item) {
      if (!item.el) {
        var li = el('li');
        var thumb = el('img', 'q-thumb');
        thumb.alt = '';
        thumb.decoding = 'async';
        thumb.src = item.thumbUrl;
        var main = el('div', 'q-main');
        var name = el('div', 'q-name', item.file.name);
        name.title = item.file.name;
        var meta = el('div', 'q-meta');
        var actions = el('div', 'q-actions');
        var dl = el('button', 'btn btn--sm', 'Download');
        dl.type = 'button';
        dl.setAttribute('data-act', 'download');
        var rm = el('button', 'icon-btn', '×');
        rm.type = 'button';
        rm.setAttribute('data-act', 'remove');
        rm.setAttribute('aria-label', 'Remove ' + item.file.name);
        actions.appendChild(dl);
        actions.appendChild(rm);
        main.appendChild(name);
        main.appendChild(meta);
        li.appendChild(thumb);
        li.appendChild(main);
        li.appendChild(actions);
        item.el = li;
        item.metaEl = meta;
        item.dlEl = dl;
        queue.appendChild(li);
      }

      var fmt = FORMATS[state.settings.format];
      var metaEl = item.metaEl;
      metaEl.textContent = '';
      if (item.status === 'working') {
        var sp = el('span');
        sp.appendChild(el('span', 'spinner'));
        sp.appendChild(document.createTextNode(' converting…'));
        metaEl.appendChild(sp);
      } else if (item.status === 'error') {
        var inSize = el('span', null, formatBytes(item.file.size));
        var err = el('span', 'q-error', item.error || 'Failed.');
        metaEl.appendChild(inSize);
        metaEl.appendChild(err);
      } else if (item.status === 'done') {
        var sizeLine = el('span', null, formatBytes(item.file.size) + ' → ' + formatBytes(item.result.blob.size));
        metaEl.appendChild(sizeLine);
        if (item.result.originalSize !== item.file.size) {
          var pctDiff = Math.round((1 - item.result.blob.size / item.result.originalSize) * 100);
          if (pctDiff > 0) metaEl.appendChild(el('span', 'saved', pctDiff + '% smaller'));
          else metaEl.appendChild(el('span', null, Math.abs(pctDiff) + '% larger'));
        }
        if (item.result.resized) {
          metaEl.appendChild(el('span', null, item.result.width + '×' + item.result.height + ' px'));
        }
        metaEl.appendChild(el('span', null, fmt.label));
      } else {
        metaEl.appendChild(el('span', null, formatBytes(item.file.size)));
      }

      item.dlEl.disabled = item.status !== 'done';
      item.dlEl.textContent = item.status === 'working' ? 'Working…' : 'Download';
    }

    /* ---------- conversion ---------- */
    async function convertItem(item, token) {
      var fmt = FORMATS[state.settings.format];
      var source = await decodeImage(item.file);
      var srcW = source.width || source.naturalWidth || 0;
      var srcH = source.height || source.naturalHeight || 0;
      if (!srcW || !srcH) throw new Error('Could not read the image size.');

      var maxW = state.settings.maxWidth;
      var targetW = srcW;
      var targetH = srcH;
      if (maxW > 0 && (srcW > maxW || mayUpscale(item.file))) {
        targetW = maxW;
        targetH = Math.max(1, Math.round((srcH * maxW) / srcW));
      }

      var canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      var ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('This browser cannot draw images on a canvas.');

      if (fmt.opaque) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      try {
        ctx.drawImage(source, 0, 0, targetW, targetH);
      } finally {
        if (source.close) source.close();
        if (source._objectUrl) URL.revokeObjectURL(source._objectUrl);
      }

      if (token !== state.runToken) return null;

      var blob;
      if (fmt.id === 'avif') {
        blob = await encodeAvif(canvas, ctx, state.settings.quality);
      } else {
        blob = await canvasToBlob(canvas, fmt.mime, fmt.lossy ? state.settings.quality : undefined);
        if (blob.type !== fmt.mime) {
          throw new Error('This browser cannot write ' + fmt.label + ' files. Try Chrome, Edge or Firefox, or pick PNG/JPG.');
        }
      }

      var base = safeBaseName(item.file.name);
      var name = base + (targetW !== srcW ? '-' + targetW + 'w' : '') + '.' + fmt.ext;
      return {
        blob: blob,
        width: targetW,
        height: targetH,
        resized: targetW !== srcW,
        name: name,
        originalSize: item.file.size
      };
    }

    async function convertAll() {
      var token = ++state.runToken;
      var key = settingsKey();
      var todo = state.items.filter(function (item) {
        return item.status !== 'done' || item.key !== key;
      });
      if (!todo.length) {
        updateSummary();
        return;
      }

      track('convert_start', { format: state.settings.format, file_count: todo.length });
      state.busy = true;
      for (var i = 0; i < todo.length; i++) {
        if (token !== state.runToken) return;
        var item = todo[i];
        item.status = 'working';
        renderItem(item);
        setStatus('Converting ' + (i + 1) + ' of ' + todo.length + '…');
        try {
          var result = await convertItem(item, token);
          if (token !== state.runToken) return;
          if (!result) continue;
          item.result = result;
          item.status = 'done';
          item.key = key;
        } catch (err) {
          item.status = 'error';
          item.key = key;
          item.error = (err && err.message) ? err.message : 'Conversion failed.';
        }
        renderItem(item);
        updateSummary();
        await new Promise(function (r) { setTimeout(r, 0); });
      }
      if (token !== state.runToken) return;
      state.busy = false;
      var failed = state.items.filter(function (item) { return item.status === 'error'; }).length;
      track('convert_complete', { format: state.settings.format, file_count: todo.length, failed_count: failed });
      if (failed) {
        setStatus(failed + ' of ' + state.items.length + ' files could not be converted. See the note next to each file.', true);
      } else {
        setStatus('Done. Everything was converted in your browser — nothing was uploaded.', false);
      }
      updateSummary();
    }

    /* ---------- file intake ---------- */
    function isProbablyImage(file) {
      if (file.type && file.type.indexOf('image/') === 0) return true;
      return /\.(png|jpe?g|webp|avif|gif|bmp|ico|svg|tiff?|heic|heif)$/i.test(file.name || '');
    }

    async function addFiles(fileList) {
      var files = [];
      for (var i = 0; i < fileList.length; i++) files.push(fileList[i]);
      if (!files.length) return;

      var room = MAX_FILES - state.items.length;
      if (room <= 0) {
        setStatus('You already have ' + MAX_FILES + ' files in the queue. Download or clear some first.', true);
        return;
      }
      var skipped = 0;
      if (files.length > room) {
        skipped = files.length - room;
        files = files.slice(0, room);
      }

      var added = 0;
      for (var j = 0; j < files.length; j++) {
        var file = files[j];
        if (!isProbablyImage(file)) { skipped++; continue; }
        state.items.push({
          id: 'f' + Date.now() + '_' + j,
          file: file,
          thumbUrl: URL.createObjectURL(file),
          status: 'idle',
          key: '',
          result: null,
          error: '',
          el: null
        });
        renderItem(state.items[state.items.length - 1]);
        added++;
      }
      updateSummary();
      if (!added) {
        setStatus('That file is not an image this browser can open.', true);
        return;
      }
      setStatus(added + (added === 1 ? ' image added.' : ' images added.') + (skipped ? ' ' + skipped + ' skipped (limit or not an image).' : ''), false);
      await convertAll();
    }

    function removeItem(item) {
      var index = state.items.indexOf(item);
      if (index === -1) return;
      state.items.splice(index, 1);
      if (item.thumbUrl) URL.revokeObjectURL(item.thumbUrl);
      if (item.el && item.el.parentNode) item.el.parentNode.removeChild(item.el);
      state.runToken++;
      updateSummary();
      if (!state.items.length) setStatus('');
    }

    function clearAll() {
      state.runToken++;
      for (var i = 0; i < state.items.length; i++) {
        if (state.items[i].thumbUrl) URL.revokeObjectURL(state.items[i].thumbUrl);
        if (state.items[i].el && state.items[i].el.parentNode) state.items[i].el.parentNode.removeChild(state.items[i].el);
      }
      state.items = [];
      state.busy = false;
      setStatus('');
      updateSummary();
    }

    async function downloadAll() {
      var ready = state.items.filter(function (item) { return item.status === 'done' && item.result; });
      if (!ready.length) return;
      downloadAllBtn.disabled = true;
      var used = {};
      var entries = [];
      try {
        for (var i = 0; i < ready.length; i++) {
          setStatus('Packing ZIP: ' + (i + 1) + ' of ' + ready.length + '…');
          var name = ready[i].result.name;
          if (used[name]) {
            var dot = name.lastIndexOf('.');
            name = name.slice(0, dot) + '-' + used[ready[i].result.name] + name.slice(dot);
          }
          used[ready[i].result.name] = (used[ready[i].result.name] || 1) + 1;
          var buffer = await ready[i].result.blob.arrayBuffer();
          entries.push({ name: name, data: new Uint8Array(buffer) });
        }
        var zip = await buildZip(entries);
        var stamp = new Date().toISOString().slice(0, 10);
        saveBlob(new Blob([zip], { type: 'application/zip' }), 'saveimageas-' + stamp + '.zip');
        setStatus('ZIP ready: ' + entries.length + (entries.length === 1 ? ' file, ' : ' files, ') + formatBytes(zip.length) + '.', false);
        track('zip_download', { file_count: entries.length, bytes: zip.length });
      } catch (err) {
        setStatus('Could not build the ZIP file: ' + ((err && err.message) || 'unknown error'), true);
      } finally {
        updateSummary();
      }
    }

    /* ---------- wiring ---------- */
    if (dropzone) {
      dropzone.addEventListener('click', function () {
        if (fileInput) fileInput.click();
      });
      dropzone.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          if (fileInput) fileInput.click();
        }
      });
      ['dragenter', 'dragover'].forEach(function (type) {
        dropzone.addEventListener(type, function (event) {
          event.preventDefault();
          event.stopPropagation();
          dropzone.classList.add('is-drag');
        });
      });
      ['dragleave', 'dragend'].forEach(function (type) {
        dropzone.addEventListener(type, function (event) {
          event.preventDefault();
          dropzone.classList.remove('is-drag');
        });
      });
      dropzone.addEventListener('drop', function (event) {
        event.preventDefault();
        event.stopPropagation();
        dropzone.classList.remove('is-drag');
        if (event.dataTransfer && event.dataTransfer.files) addFiles(event.dataTransfer.files);
      });
    }

    if (fileInput) {
      fileInput.addEventListener('change', function () {
        if (fileInput.files) addFiles(fileInput.files);
        fileInput.value = '';
      });
    }

    if (queue) {
      queue.addEventListener('click', function (event) {
        var btn = event.target.closest ? event.target.closest('button[data-act]') : null;
        if (!btn) return;
        var li = btn.closest('li');
        var item = null;
        for (var i = 0; i < state.items.length; i++) {
          if (state.items[i].el === li) { item = state.items[i]; break; }
        }
        if (!item) return;
        if (btn.getAttribute('data-act') === 'download') {
          if (item.status === 'done' && item.result) saveBlob(item.result.blob, item.result.name);
        } else if (btn.getAttribute('data-act') === 'remove') {
          removeItem(item);
        }
      });
    }

    for (var b = 0; b < formatButtons.length; b++) {
      formatButtons[b].addEventListener('click', function (event) {
        var next = event.currentTarget.getAttribute('data-format');
        if (!FORMATS[next] || next === state.settings.format) return;
        state.settings.format = next;
        if (FORMATS[next].lossy && state.settings.quality >= 1) state.settings.quality = 0.92;
        syncControls();
        convertAll();
      });
    }

    var qualityTimer = null;
    if (qualityInput) {
      qualityInput.addEventListener('input', function () {
        state.settings.quality = Math.max(0.05, Math.min(1, parseInt(qualityInput.value, 10) / 100));
        if (qualityValue) qualityValue.textContent = Math.round(state.settings.quality * 100) + '%';
        paintRange(qualityInput);
        clearTimeout(qualityTimer);
        qualityTimer = setTimeout(function () { convertAll(); }, 400);
      });
    }

    var widthTimer = null;
    if (widthInput) {
      widthInput.addEventListener('input', function () {
        state.settings.maxWidth = parseInt(widthInput.value, 10) || 0;
        if (widthValue) widthValue.textContent = state.settings.maxWidth > 0 ? state.settings.maxWidth + ' px' : 'Original';
        paintRange(widthInput);
        clearTimeout(widthTimer);
        widthTimer = setTimeout(function () { convertAll(); }, 400);
      });
    }

    if (downloadAllBtn) downloadAllBtn.addEventListener('click', downloadAll);
    if (clearBtn) clearBtn.addEventListener('click', clearAll);

    document.addEventListener('paste', function (event) {
      if (!event.clipboardData || !event.clipboardData.files) return;
      if (event.clipboardData.files.length) addFiles(event.clipboardData.files);
    });

    window.addEventListener('dragover', function (event) { event.preventDefault(); });
    window.addEventListener('drop', function (event) { event.preventDefault(); });

    /* Browser capability notice (WebP encoding is missing in Safari). */
    if (notice) {
      probeEncode('image/webp').then(function (ok) {
        if (!ok) {
          notice.textContent = 'Heads up: this browser cannot encode WebP from a canvas (Safari does not). PNG and JPG still work — for WebP, open this page in Chrome, Edge or Firefox.';
          notice.classList.add('is-on');
        }
      });
    }

    syncControls();
    updateSummary();
  }

  /* ---------------------------------------------------------
     7. Extension CTAs
     --------------------------------------------------------- */
  function initExtensionCtas() {
    var url = (EXTENSION_STORE_URL || '').trim();
    var ctas = document.querySelectorAll('[data-ext-cta]');
    for (var i = 0; i < ctas.length; i++) {
      var a = ctas[i];
      var label = a.querySelector('[data-ext-label]');
      if (url) {
        a.href = url;
        a.target = '_blank';
        a.rel = 'noopener';
        a.setAttribute('data-state', 'live');
        a.removeAttribute('aria-disabled');
        if (label) label.textContent = 'Add to Chrome — free';
      } else {
        a.removeAttribute('href');
        a.removeAttribute('target');
        a.setAttribute('data-state', 'soon');
        a.setAttribute('aria-disabled', 'true');
        if (label) label.textContent = 'Coming to the Chrome Web Store';
      }
      a.addEventListener('click', function () {
        track('extension_cta_click', {
          cta_state: a.getAttribute('data-state') || 'unknown',
          placement: a.getAttribute('data-placement') || 'unknown',
          page: document.title
        });
      });
    }
  }

  /* ---------------------------------------------------------
     7b. Pro ($9 one-time) funnel
        • data-pro-gate links jump to the Free vs Pro comparison
          and send pro_gate_click.
        • data-pro-upgrade links open the Gumroad checkout and
          send pro_upgrade_click (value 9 USD).
        • pro_block_view fires once when the comparison section
          scrolls into view (top of the funnel).
        All of it is a no-op when gtag is missing, and GA4
        Consent Mode still applies.
     --------------------------------------------------------- */
  function initProFunnel() {
    function placementOf(node) {
      return node.getAttribute('data-placement') || 'unknown';
    }

    var gates = document.querySelectorAll('[data-pro-gate]');
    for (var i = 0; i < gates.length; i++) {
      gates[i].addEventListener('click', function () {
        track('pro_gate_click', {
          placement: placementOf(this),
          page: document.title
        });
      });
    }

    var upgrades = document.querySelectorAll('[data-pro-upgrade]');
    for (var j = 0; j < upgrades.length; j++) {
      upgrades[j].addEventListener('click', function () {
        track('pro_upgrade_click', {
          placement: placementOf(this),
          value: 9,
          currency: 'USD',
          page: document.title
        });
      });
    }

    var block = document.getElementById('pro');
    if (block && typeof IntersectionObserver === 'function') {
      var seen = false;
      var observer = new IntersectionObserver(function (entries) {
        for (var k = 0; k < entries.length; k++) {
          if (entries[k].isIntersecting && !seen) {
            seen = true;
            track('pro_block_view', { page: document.title });
            observer.disconnect();
          }
        }
      }, { threshold: 0.25 });
      observer.observe(block);
    }
  }

  /* ---------------------------------------------------------
     8. Boot
     --------------------------------------------------------- */
  function boot() {
    initExtensionCtas();
    initProFunnel();
    var root = document.getElementById('converter');
    if (root) {
      try {
        initConverter(root);
      } catch (err) {
        var status = root.querySelector('[data-status]');
        if (status) {
          status.textContent = 'The converter could not start in this browser: ' + ((err && err.message) || err);
          status.classList.add('is-error');
        }
      }
    }
    var year = document.querySelectorAll('[data-year]');
    for (var i = 0; i < year.length; i++) year[i].textContent = String(new Date().getFullYear());
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();

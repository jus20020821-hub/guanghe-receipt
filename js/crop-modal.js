/**
 * 廣合木業｜觸控／滑鼠快速框選裁切模組（Pointer Events）
 * 支援手機單指與電腦滑鼠拖拉四角把手、移動選框、或在空白處直接重拉新框。
 */
(function (global) {
  'use strict';

  var HANDLE_RADIUS_PX = 24;
  var MIN_BOX_NORM = 0.08;

  var state = {
    sourceImg: null,
    sourceUrl: null,
    canvas: null,
    ctx: null,
    modal: null,
    box: { x: 0.05, y: 0.08, w: 0.9, h: 0.84 },
    dragMode: null, // 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'new'
    dragStartPt: null,
    dragStartBox: null,
    callbacks: null,
    bound: false
  };

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function getCanvasPoint(e) {
    var rect = state.canvas.getBoundingClientRect();
    var scaleX = state.canvas.width / Math.max(1, rect.width);
    var scaleY = state.canvas.height / Math.max(1, rect.height);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY
    };
  }

  function drawOverlay() {
    if (!state.canvas || !state.ctx || !state.sourceImg) return;
    var cw = state.canvas.width;
    var ch = state.canvas.height;
    var ctx = state.ctx;

    ctx.clearRect(0, 0, cw, ch);
    ctx.drawImage(state.sourceImg, 0, 0, cw, ch);

    var rx = Math.round(state.box.x * cw);
    var ry = Math.round(state.box.y * ch);
    var rw = Math.round(state.box.w * cw);
    var rh = Math.round(state.box.h * ch);

    // 暗化裁切框外部區域
    ctx.fillStyle = 'rgba(15, 23, 42, 0.56)';
    ctx.fillRect(0, 0, cw, ry);
    ctx.fillRect(0, ry + rh, cw, ch - (ry + rh));
    ctx.fillRect(0, ry, rx, rh);
    ctx.fillRect(rx + rw, ry, cw - (rx + rw), rh);

    // 亮橘框線
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = Math.max(2, Math.round(cw / 260));
    ctx.setLineDash([8, 5]);
    ctx.strokeRect(rx + 1, ry + 1, Math.max(1, rw - 2), Math.max(1, rh - 2));
    ctx.setLineDash([]);

    // 四角拖曳把手
    var handleSize = Math.max(12, Math.round(cw / 42));
    var corners = [
      [rx, ry],
      [rx + rw, ry],
      [rx, ry + rh],
      [rx + rw, ry + rh]
    ];
    ctx.fillStyle = '#f59e0b';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    for (var i = 0; i < corners.length; i++) {
      var cx = corners[i][0];
      var cy = corners[i][1];
      ctx.beginPath();
      ctx.arc(cx, cy, handleSize * 0.55, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  function detectHit(pt) {
    var cw = state.canvas.width;
    var ch = state.canvas.height;
    var rx = state.box.x * cw;
    var ry = state.box.y * ch;
    var rw = state.box.w * cw;
    var rh = state.box.h * ch;

    var rect = state.canvas.getBoundingClientRect();
    var hitR = HANDLE_RADIUS_PX * (cw / Math.max(1, rect.width));

    var corners = [
      { mode: 'nw', x: rx, y: ry },
      { mode: 'ne', x: rx + rw, y: ry },
      { mode: 'sw', x: rx, y: ry + rh },
      { mode: 'se', x: rx + rw, y: ry + rh }
    ];
    for (var i = 0; i < corners.length; i++) {
      var dx = pt.x - corners[i].x;
      var dy = pt.y - corners[i].y;
      if (Math.sqrt(dx * dx + dy * dy) <= hitR) {
        return corners[i].mode;
      }
    }

    if (pt.x >= rx && pt.x <= rx + rw && pt.y >= ry && pt.y <= ry + rh) {
      return 'move';
    }
    return 'new';
  }

  function onPointerDown(e) {
    if (!state.sourceImg) return;
    e.preventDefault();
    var pt = getCanvasPoint(e);
    state.dragMode = detectHit(pt);
    state.dragStartPt = pt;
    state.dragStartBox = { x: state.box.x, y: state.box.y, w: state.box.w, h: state.box.h };

    if (state.canvas.setPointerCapture) {
      try {
        state.canvas.setPointerCapture(e.pointerId);
      } catch (err) {
        // ignore
      }
    }
  }

  function onPointerMove(e) {
    if (!state.dragMode || !state.sourceImg) return;
    e.preventDefault();
    var pt = getCanvasPoint(e);
    var cw = state.canvas.width;
    var ch = state.canvas.height;
    var nx = clamp(pt.x / cw, 0, 1);
    var ny = clamp(pt.y / ch, 0, 1);
    var sx = clamp(state.dragStartPt.x / cw, 0, 1);
    var sy = clamp(state.dragStartPt.y / ch, 0, 1);
    var sb = state.dragStartBox;

    if (state.dragMode === 'move') {
      var dx = nx - sx;
      var dy = ny - sy;
      state.box.x = clamp(sb.x + dx, 0, 1 - sb.w);
      state.box.y = clamp(sb.y + dy, 0, 1 - sb.h);
    } else if (state.dragMode === 'new') {
      var x1 = Math.min(sx, nx);
      var y1 = Math.min(sy, ny);
      var w1 = Math.max(MIN_BOX_NORM, Math.abs(nx - sx));
      var h1 = Math.max(MIN_BOX_NORM, Math.abs(ny - sy));
      state.box = {
        x: clamp(x1, 0, 1 - MIN_BOX_NORM),
        y: clamp(y1, 0, 1 - MIN_BOX_NORM),
        w: Math.min(w1, 1 - x1),
        h: Math.min(h1, 1 - y1)
      };
    } else {
      var left = sb.x;
      var top = sb.y;
      var right = sb.x + sb.w;
      var bottom = sb.y + sb.h;

      if (state.dragMode === 'nw' || state.dragMode === 'sw') {
        left = clamp(nx, 0, right - MIN_BOX_NORM);
      }
      if (state.dragMode === 'ne' || state.dragMode === 'se') {
        right = clamp(nx, left + MIN_BOX_NORM, 1);
      }
      if (state.dragMode === 'nw' || state.dragMode === 'ne') {
        top = clamp(ny, 0, bottom - MIN_BOX_NORM);
      }
      if (state.dragMode === 'sw' || state.dragMode === 'se') {
        bottom = clamp(ny, top + MIN_BOX_NORM, 1);
      }

      state.box = { x: left, y: top, w: right - left, h: bottom - top };
    }

    drawOverlay();
  }

  function onPointerUp() {
    state.dragMode = null;
  }

  function dataUrlToBlob(dataUrl) {
    var parts = dataUrl.split(',');
    var mime = (parts[0].match(/:(.*?);/) || [])[1] || 'image/jpeg';
    var bin = atob(parts[1]);
    var arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime });
  }

  function exportCroppedBlob() {
    return new Promise(function (resolve, reject) {
      if (!state.sourceImg) {
        reject(new Error('找不到來源圖片'));
        return;
      }
      var natW = state.sourceImg.naturalWidth || state.sourceImg.width;
      var natH = state.sourceImg.naturalHeight || state.sourceImg.height;
      var sx = Math.round(state.box.x * natW);
      var sy = Math.round(state.box.y * natH);
      var sw = Math.max(16, Math.round(state.box.w * natW));
      var sh = Math.max(16, Math.round(state.box.h * natH));

      var outCanvas = document.createElement('canvas');
      outCanvas.width = sw;
      outCanvas.height = sh;
      var octx = outCanvas.getContext('2d', { alpha: false });
      octx.fillStyle = '#ffffff';
      octx.fillRect(0, 0, sw, sh);
      octx.drawImage(state.sourceImg, sx, sy, sw, sh, 0, 0, sw, sh);

      if (typeof outCanvas.toBlob === 'function') {
        outCanvas.toBlob(
          function (blob) {
            if (blob) {
              resolve(blob);
            } else {
              resolve(dataUrlToBlob(outCanvas.toDataURL('image/jpeg', 0.92)));
            }
          },
          'image/jpeg',
          0.92
        );
      } else {
        resolve(dataUrlToBlob(outCanvas.toDataURL('image/jpeg', 0.92)));
      }
    });
  }

  function cleanupSource() {
    if (state.sourceUrl) {
      URL.revokeObjectURL(state.sourceUrl);
      state.sourceUrl = null;
    }
    state.sourceImg = null;
    state.dragMode = null;
  }

  function close() {
    if (state.modal) state.modal.classList.add('hidden');
    cleanupSource();
    state.callbacks = null;
  }

  function bindOnce() {
    if (state.bound) return;
    state.modal = document.getElementById('crop-modal');
    state.canvas = document.getElementById('crop-canvas');
    if (!state.modal || !state.canvas) return;
    state.ctx = state.canvas.getContext('2d');

    state.canvas.addEventListener('pointerdown', onPointerDown);
    state.canvas.addEventListener('pointermove', onPointerMove);
    state.canvas.addEventListener('pointerup', onPointerUp);
    state.canvas.addEventListener('pointercancel', onPointerUp);

    var btnClose = document.getElementById('btn-close-crop');
    var btnReset = document.getElementById('btn-crop-reset');
    var btnSkip = document.getElementById('btn-crop-skip');
    var btnConfirm = document.getElementById('btn-crop-confirm');

    if (btnClose) {
      btnClose.addEventListener('click', close);
    }
    if (btnReset) {
      btnReset.addEventListener('click', function () {
        state.box = { x: 0.02, y: 0.02, w: 0.96, h: 0.96 };
        drawOverlay();
      });
    }
    if (btnSkip) {
      btnSkip.addEventListener('click', function () {
        var cb = state.callbacks;
        close();
        if (cb && typeof cb.onSkip === 'function') cb.onSkip();
      });
    }
    if (btnConfirm) {
      btnConfirm.addEventListener('click', function () {
        var cb = state.callbacks;
        exportCroppedBlob()
          .then(function (blob) {
            close();
            if (cb && typeof cb.onConfirm === 'function') cb.onConfirm(blob);
          })
          .catch(function () {
            close();
            if (cb && typeof cb.onSkip === 'function') cb.onSkip();
          });
      });
    }

    state.modal.addEventListener('click', function (e) {
      if (e.target === state.modal) close();
    });

    state.bound = true;
  }

  function open(fileOrBlob, callbacks) {
    bindOnce();
    if (!state.modal || !state.canvas || !fileOrBlob) {
      if (callbacks && typeof callbacks.onSkip === 'function') callbacks.onSkip();
      return;
    }

    cleanupSource();
    state.callbacks = callbacks || {};
    state.box = { x: 0.05, y: 0.08, w: 0.9, h: 0.84 };

    var url = URL.createObjectURL(fileOrBlob);
    state.sourceUrl = url;
    var img = new Image();
    img.onload = function () {
      state.sourceImg = img;
      var maxPreview = 960;
      var scale = Math.min(1, maxPreview / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
      state.canvas.width = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
      state.canvas.height = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
      state.modal.classList.remove('hidden');
      drawOverlay();
    };
    img.onerror = function () {
      var cb = state.callbacks;
      close();
      if (cb && typeof cb.onSkip === 'function') cb.onSkip();
    };
    img.src = url;
  }

  global.GuangHeCropper = {
    open: open,
    close: close
  };
})(window);

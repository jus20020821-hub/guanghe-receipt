/**
 * 廣合木業｜前端極速圖片壓縮與旋轉工具
 * 目標：將 4~10MB 手機照片在 <150ms 內壓縮至 ~150KB JPEG，大幅縮短 AI 辨識耗時。
 */
(function (global) {
  'use strict';

  function loadDrawableImage(fileOrBlob) {
    if (typeof createImageBitmap === 'function') {
      return createImageBitmap(fileOrBlob).then(function (bitmap) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: function () {
            if (typeof bitmap.close === 'function') bitmap.close();
          }
        };
      });
    }

    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(fileOrBlob);
      var img = new Image();
      img.onload = function () {
        resolve({
          source: img,
          width: img.naturalWidth || img.width,
          height: img.naturalHeight || img.height,
          cleanup: function () {
            URL.revokeObjectURL(url);
          }
        });
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('無法讀取此圖片檔案，請確認格式為 JPG / PNG / WebP'));
      };
      img.src = url;
    });
  }

  /**
   * 壓縮並依指定角度旋轉圖片
   * @param {File|Blob} file
   * @param {{ maxDimension?: number, quality?: number, rotationDeg?: number }} options
   */
  function compressAndPrepareImage(file, options) {
    var opts = options || {};
    var maxDim = Number(opts.maxDimension) || 1280;
    var quality = typeof opts.quality === 'number' ? opts.quality : 0.82;
    var rotation = (((Number(opts.rotationDeg) || 0) % 360) + 360) % 360;
    var startedAt = performance.now();

    return loadDrawableImage(file).then(function (drawable) {
      try {
        var srcW = drawable.width;
        var srcH = drawable.height;
        var scale = Math.min(1, maxDim / Math.max(srcW, srcH));
        var targetW = Math.max(1, Math.round(srcW * scale));
        var targetH = Math.max(1, Math.round(srcH * scale));

        var swapAxis = rotation === 90 || rotation === 270;
        var canvas = document.createElement('canvas');
        canvas.width = swapAxis ? targetH : targetW;
        canvas.height = swapAxis ? targetW : targetH;

        var ctx = canvas.getContext('2d', { alpha: false });
        // 填充白底，避免透明背景轉 JPEG 變黑
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        ctx.save();
        ctx.translate(canvas.width / 2, canvas.height / 2);
        if (rotation !== 0) {
          ctx.rotate((rotation * Math.PI) / 180);
        }
        ctx.drawImage(drawable.source, -targetW / 2, -targetH / 2, targetW, targetH);
        ctx.restore();

        var dataUrl = canvas.toDataURL('image/jpeg', quality);
        var commaIndex = dataUrl.indexOf(',');
        var base64 = commaIndex >= 0 ? dataUrl.slice(commaIndex + 1) : dataUrl;
        var compressedBytes = Math.round((base64.length * 3) / 4);
        var durationMs = Math.round(performance.now() - startedAt);

        return {
          base64: base64,
          dataUrl: dataUrl,
          mimeType: 'image/jpeg',
          width: canvas.width,
          height: canvas.height,
          originalBytes: file.size || 0,
          compressedBytes: compressedBytes,
          durationMs: durationMs
        };
      } finally {
        drawable.cleanup();
      }
    });
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '0 KB';
    if (bytes < 1024 * 1024) {
      return Math.round(bytes / 1024) + ' KB';
    }
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  global.GuangHeImageUtils = {
    compressAndPrepareImage: compressAndPrepareImage,
    formatBytes: formatBytes
  };
})(window);

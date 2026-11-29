/* ===========================================================
   io/decode.js — File → ImageBitmap / Canvas
   关键点：
     · 必须走 Blob URL（file:// 下相对路径 <img> 会污染 canvas）
     · 显式 imageOrientation:'from-image' 处理 EXIF
     · colorSpaceConversion 保持默认 sRGB 转换
   =========================================================== */
(function (PX) {
  'use strict';

  var SUPPORTED = /^image\/(png|jpeg|jpg|webp|gif|bmp|avif|tiff)$/i;

  function isImageFile(file) {
    if (!file) return false;
    if (file.type && SUPPORTED.test(file.type)) return true;
    return /\.(png|jpe?g|webp|gif|bmp|avif|tiff?)$/i.test(file.name || '');
  }

  /**
   * 解码文件为 ImageBitmap（失败时回退到 <img> + canvas）
   * @param {File} file
   * @returns {Promise<{bitmap:ImageBitmap|HTMLCanvasElement, width:number, height:number, close:Function}>}
   */
  function decode(file) {
    return new Promise(function (resolve, reject) {
      if (!file) return reject(new Error('没有文件'));

      var url = URL.createObjectURL(file);
      var done = false;

      function cleanup() {
        URL.revokeObjectURL(url);
      }

      // ---- 首选 createImageBitmap ----
      if (typeof createImageBitmap === 'function') {
        createImageBitmap(file, {
          imageOrientation: 'from-image',
          premultiplyAlpha: 'default',
          colorSpaceConversion: 'default'
        }).then(function (bmp) {
          if (done) return;
          done = true;
          cleanup();
          resolve({
            bitmap: bmp,
            width: bmp.width,
            height: bmp.height,
            close: function () { try { bmp.close(); } catch (e) {} }
          });
        }).catch(function () {
          // 某些格式（老 Safari 的 BMP 等）不支持，回退
          if (done) return;
          fallback();
        });
      } else {
        fallback();
      }

      // ---- 回退：<img> + canvas ----
      function fallback() {
        var img = new Image();
        img.decoding = 'async';
        img.onload = function () {
          if (done) return;
          done = true;
          try {
            var w = img.naturalWidth || img.width;
            var h = img.naturalHeight || img.height;
            if (!w || !h) throw new Error('图片尺寸为 0');
            var cv = document.createElement('canvas');
            cv.width = w;
            cv.height = h;
            var ctx = cv.getContext('2d');
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(img, 0, 0);
            cleanup();
            resolve({
              bitmap: cv,
              width: w,
              height: h,
              close: function () { /* canvas 由 GC 处理 */ }
            });
          } catch (e) {
            cleanup();
            reject(e);
          }
        };
        img.onerror = function () {
          if (done) return;
          done = true;
          cleanup();
          reject(new Error('无法解码图片（格式不受支持）'));
        };
        img.src = url;
      }
    });
  }

  /**
   * 生成小缩略图 dataURL（用于列表）
   */
  function thumbnail(source, maxSide) {
    maxSide = maxSide || 96;
    var sw = source.width, sh = source.height;
    var scale = Math.min(1, maxSide / Math.max(sw, sh));
    var w = Math.max(1, Math.round(sw * scale));
    var h = Math.max(1, Math.round(sh * scale));
    var cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    var ctx = cv.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source.bitmap || source, 0, 0, w, h);
    try {
      return cv.toDataURL('image/png');
    } catch (e) {
      return '';
    }
  }

  PX.decode = decode;
  PX.isImageFile = isImageFile;
  PX.thumbnail = thumbnail;
})(window.PX = window.PX || {});

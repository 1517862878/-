/* ===========================================================
   core/exporter.js — 编码与命名
   =========================================================== */
(function (PX) {
  'use strict';

  var MIME = {
    png: 'image/png',
    webp: 'image/webp',
    jpeg: 'image/jpeg'
  };

  /**
   * canvas → Blob，超大画布 toBlob 可能返回 null，回退 toDataURL
   */
  function canvasToBlob(canvas, format, quality) {
    var mime = MIME[format] || 'image/png';
    var q = format === 'jpeg' ? (quality || 90) / 100
      : format === 'webp' ? 0.95 : undefined;

    return new Promise(function (resolve, reject) {
      try {
        if (format === 'png' && q === undefined) {
          // PNG 走无参调用，避免某些浏览器 q 参数造成意外
        }
        canvas.toBlob(function (blob) {
          if (blob) return resolve(blob);
          // 回退
          try {
            var dataUrl = canvas.toDataURL(mime, q);
            var parts = dataUrl.split(',');
            var bin = atob(parts[1]);
            var arr = new Uint8Array(bin.length);
            for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
            resolve(new Blob([arr], { type: mime }));
          } catch (e) {
            reject(new Error('导出失败：画布过大或内存不足'));
          }
        }, mime, q);
      } catch (e) {
        reject(e);
      }
    });
  }

  /**
   * 按模板生成文件名
   * 变量：{name} {W} {H} {n} {i}
   */
  function buildName(tpl, ctx) {
    var base = PX.fmt.safeName(ctx.name);
    var s = (tpl || '{name}_{W}x{H}').replace(/\{(name|W|H|n|i)\}/g, function (_, k) {
      if (k === 'name') return base;
      // 序号既可能来自 ctx.i，也可能来自 ctx.index
      if (k === 'i') {
        var n = ctx.i !== undefined ? ctx.i : ctx.index;
        return n === undefined ? '' : String(n);
      }
      return String(ctx[k] === undefined ? '' : ctx[k]);
    });
    // 再次清洗（模板里可能带非法字符）
    s = s.replace(/[\\\/:*?"<>|]/g, '_').replace(/[. ]+$/, '');
    if (!s) s = base;

    var ext = ctx.format === 'jpeg' ? 'jpg' : (ctx.format || 'png');

    // 用户可能已经手写了扩展名（如模板填 "{name}.png"）：
    // 剥掉它，避免出现 a.png.png
    var KNOWN_EXT = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;
    var m = s.match(KNOWN_EXT);
    if (m) {
      s = s.slice(0, m.index);
      if (!s) s = base;
    }

    return s + '.' + ext;
  }

  /** 单张导出 */
  function exportItem(grid, params, name, index) {
    var upOpt = { gridLines: false };

    /* 输出尺寸模式：倍数 / 指定像素尺寸 */
    if (params.outSizeMode === 'custom') {
      /* outWidth / outHeight 填 0 表示按另一边等比推算 */
      var ow = params.outWidth > 0 ? params.outWidth : 0;
      var oh = params.outHeight > 0 ? params.outHeight : 0;

      if (ow > 0 && oh > 0) {
        upOpt.outW = Math.round(ow);
        upOpt.outH = Math.round(oh);
      } else if (ow > 0) {
        upOpt.outW = Math.round(ow);
        upOpt.outH = Math.max(1, Math.round(grid.height * (ow / grid.width)));
      } else if (oh > 0) {
        upOpt.outH = Math.round(oh);
        upOpt.outW = Math.max(1, Math.round(grid.width * (oh / grid.height)));
      }
    }

    var up = PX.upscale(grid, params.scale, upOpt);
    var canvas = up.canvas;

    // JPEG 不支持透明：先合成到白底，避免透明区变黑
    if (params.format === 'jpeg') {
      var flat = document.createElement('canvas');
      flat.width = canvas.width;
      flat.height = canvas.height;
      var fx = flat.getContext('2d');
      fx.fillStyle = '#ffffff';
      fx.fillRect(0, 0, flat.width, flat.height);
      fx.drawImage(canvas, 0, 0);
      canvas.width = 1; canvas.height = 1;
      canvas = flat;
    }

    return canvasToBlob(canvas, params.format, params.jpegQuality).then(function (blob) {
      canvas.width = 1; canvas.height = 1;
      var small = up.small;
      if (small) { small.width = 1; small.height = 1; }
      return {
        blob: blob,
        filename: buildName(params.nameTpl, {
          name: name, W: grid.width, H: grid.height,
          n: up.scale, i: index, format: params.format
        }),
        width: up.width,
        height: up.height,
        scale: up.scale,
        clamped: up.clamped
      };
    });
  }

  PX.exporter = {
    canvasToBlob: canvasToBlob,
    buildName: buildName,
    exportItem: exportItem,
    MIME: MIME
  };
})(window.PX = window.PX || {});

/* ===========================================================
   core/transform.js — 裁剪、旋转、翻转、背景移除

   全部在「源图」阶段执行（进网格之前），
   所以后续调色板/抖动都能吃到正确的输入。
   =========================================================== */
(function (PX) {
  'use strict';

  /**
   * 裁剪矩形按相对坐标（0..1）保存，切换图片时仍能复用
   * @returns {{x0,y0,x1,y1}} 归一化 crop
   */
  function normalizeCrop(crop) {
    if (!crop) return { x0: 0, y0: 0, x1: 1, y1: 1 };
    var c = {
      x0: Math.max(0, Math.min(1, crop.x0)),
      y0: Math.max(0, Math.min(1, crop.y0)),
      x1: Math.max(0, Math.min(1, crop.x1)),
      y1: Math.max(0, Math.min(1, crop.y1))
    };
    if (c.x1 <= c.x0) c.x1 = Math.min(1, c.x0 + 0.01);
    if (c.y1 <= c.y0) c.y1 = Math.min(1, c.y0 + 0.01);
    return c;
  }

  function isFullCrop(crop) {
    if (!crop) return true;
    var c = normalizeCrop(crop);
    return c.x0 <= 0.001 && c.y0 <= 0.001 && c.x1 >= 0.999 && c.y1 >= 0.999;
  }

  /** 归一化 crop → 像素矩形 */
  function cropRect(crop, srcW, srcH) {
    var c = normalizeCrop(crop);
    var x = Math.round(c.x0 * srcW);
    var y = Math.round(c.y0 * srcH);
    var w = Math.round((c.x1 - c.x0) * srcW);
    var h = Math.round((c.y1 - c.y0) * srcH);
    w = Math.max(1, Math.min(srcW - x, w));
    h = Math.max(1, Math.min(srcH - y, h));
    return { x: x, y: y, w: w, h: h };
  }

  /**
   * 把源图按 crop + 旋转 + 翻转绘制到新 canvas
   * @param {ImageBitmap|HTMLCanvasElement} src
   * @param {object} p { crop, rotate:0|90|180|270, flipH, flipV }
   */
  function renderSource(src, p) {
    var sw = src.width || src.naturalWidth;
    var sh = src.height || src.naturalHeight;
    var c = cropRect(p.crop, sw, sh);
    var rot = ((p.rotate | 0) % 360 + 360) % 360;

    var outW = (rot === 90 || rot === 270) ? c.h : c.w;
    var outH = (rot === 90 || rot === 270) ? c.w : c.h;

    var cv = document.createElement('canvas');
    cv.width = Math.max(1, outW);
    cv.height = Math.max(1, outH);
    var ctx = cv.getContext('2d', { willReadFrequently: true });

    ctx.save();
    ctx.translate(outW / 2, outH / 2);
    if (rot) ctx.rotate(rot * Math.PI / 180);
    ctx.scale(p.flipH ? -1 : 1, p.flipV ? -1 : 1);
    /* 画在原中心，扣掉裁剪偏移 */
    var drawX = -c.w / 2 - (p.flipH ? 0 : 0);
    var drawY = -c.h / 2;
    ctx.drawImage(src, c.x, c.y, c.w, c.h, drawX, drawY, c.w, c.h);
    ctx.restore();

    return cv;
  }

  /**
   * 背景移除：把接近某颜色的像素转为透明
   * @param {Uint8ClampedArray} data RGBA
   * @param {number[]} keyColor [r,g,b]
   * @param {number} tolerance 0..255
   */
  function removeBackground(data, keyColor, tolerance) {
    var kr = keyColor[0], kg = keyColor[1], kb = keyColor[2];
    var t2 = tolerance * tolerance * 3;
    var removed = 0;
    for (var i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue;
      var dr = data[i] - kr, dg = data[i + 1] - kg, db = data[i + 2] - kb;
      if (dr * dr + dg * dg + db * db <= t2) {
        data[i + 3] = 0;
        removed++;
      }
    }
    return removed;
  }

  /**
   * 自动背景色：取四角出现最多的颜色
   * @returns {[number,number,number]}
   */
  function detectBackground(data, w, h) {
    var pts = [
      [0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]
    ];
    var count = Object.create(null);
    for (var i = 0; i < pts.length; i++) {
      var o = ((pts[i][1] * w) + pts[i][0]) << 2;
      if (data[o + 3] === 0) continue;
      /* 量化到 16 级减少噪声影响 */
      var key = (data[o] >> 4) + ',' + (data[o + 1] >> 4) + ',' + (data[o + 2] >> 4);
      if (!count[key]) count[key] = { n: 0, rgb: [data[o], data[o + 1], data[o + 2]] };
      count[key].n++;
    }
    var best = null;
    for (var k in count) {
      if (!best || count[k].n > best.n) best = count[k];
    }
    return best ? best.rgb : [255, 255, 255];
  }

  PX.transform = {
    normalizeCrop: normalizeCrop,
    isFullCrop: isFullCrop,
    cropRect: cropRect,
    renderSource: renderSource,
    removeBackground: removeBackground,
    detectBackground: detectBackground
  };
})(window.PX = window.PX || {});

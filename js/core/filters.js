/* ===========================================================
   core/filters.js — 风格化滤镜

   全部在网格上执行（不是放大后），保证与像素风格一致。
     · CRT 扫描线：按行压暗，可调间距与强度
     · 噪点颗粒：可复现的伪随机抖动
     · 卡通描边：Sobel 边缘检测后描黑
     · 色调分离：减少色阶（posterize）
   =========================================================== */
(function (PX) {
  'use strict';

  /* ---------- CRT 扫描线 ---------- */
  /**
   * @param {Uint8ClampedArray} data RGBA
   * @param {number} w
   * @param {number} h
   * @param {object} opt { spacing:2|3|4, strength:0..1, rgbShift:boolean }
   */
  function crtScanlines(data, w, h, opt) {
    opt = opt || {};
    var spacing = Math.max(2, Math.min(8, opt.spacing || 2));
    var strength = opt.strength === undefined ? 0.35 : opt.strength;
    if (strength <= 0) return data;

    for (var y = 0; y < h; y++) {
      if (y % spacing !== 0) continue;
      var mul = 1 - strength;
      var row = y * w * 4;
      for (var x = 0; x < w; x++) {
        var o = row + x * 4;
        data[o] *= mul;
        data[o + 1] *= mul;
        data[o + 2] *= mul;
      }
    }

    /* RGB 轻微错位，模拟显像管色散 */
    if (opt.rgbShift) {
      var shifted = new Uint8ClampedArray(data);
      var off = 1;
      for (var yy = 0; yy < h; yy++) {
        for (var xx = 0; xx < w; xx++) {
          var i0 = (yy * w + xx) * 4;
          var sx = Math.max(0, Math.min(w - 1, xx - off));
          var i1 = (yy * w + sx) * 4;
          /* 红通道取左移一点，蓝通道右移一点 */
          var sx2 = Math.max(0, Math.min(w - 1, xx + off));
          var i2 = (yy * w + sx2) * 4;
          data[i0] = shifted[i1];
          data[i0 + 2] = shifted[i2 + 2];
        }
      }
    }
    return data;
  }

  /* ---------- 噪点颗粒 ---------- */
  /**
   * @param {object} opt { amount:0..1, mono:boolean, seed:number }
   */
  function addNoise(data, w, h, opt) {
    opt = opt || {};
    var amount = opt.amount === undefined ? 0.12 : opt.amount;
    if (amount <= 0) return data;
    var mono = opt.mono !== false;
    var seed = (opt.seed | 0) || 12345;
    var amp = amount * 128;

    /* xorshift32：确定性，同一参数每次结果一致 */
    var s = seed || 1;
    function rnd() {
      s ^= s << 13; s >>>= 0;
      s ^= s >>> 17;
      s ^= s << 5; s >>>= 0;
      return (s & 0xFFFFFF) / 0xFFFFFF;   // 0..1
    }

    for (var i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue;
      var n = (rnd() - 0.5) * 2 * amp;
      if (mono) {
        data[i] = clamp(data[i] + n);
        data[i + 1] = clamp(data[i + 1] + n);
        data[i + 2] = clamp(data[i + 2] + n);
      } else {
        data[i] = clamp(data[i] + (rnd() - 0.5) * 2 * amp);
        data[i + 1] = clamp(data[i + 1] + (rnd() - 0.5) * 2 * amp);
        data[i + 2] = clamp(data[i + 2] + (rnd() - 0.5) * 2 * amp);
      }
    }
    return data;
  }

  function clamp(v) { return v < 0 ? 0 : v > 255 ? 255 : v; }

  /* ---------- 卡通描边 ---------- */
  /**
   * Sobel 边缘检测，把边缘像素描成指定颜色
   * @param {object} opt { strength:0..1, color:[r,g,b], thickness:1|2 }
   */
  function outline(data, w, h, opt) {
    opt = opt || {};
    var thr = (opt.strength === undefined ? 0.35 : opt.strength) * 255 * 4;
    var col = opt.color || [0, 0, 0];
    var thick = Math.max(1, Math.min(3, opt.thickness || 1));

    /* 先算亮度图 */
    var lum = new Float32Array(w * h);
    for (var i = 0; i < w * h; i++) {
      var o = i << 2;
      if (data[o + 3] === 0) { lum[i] = -1; continue; }
      lum[i] = data[o] * 0.299 + data[o + 1] * 0.587 + data[o + 2] * 0.114;
    }

    /* Sobel */
    var edge = new Uint8Array(w * h);
    for (var y = 1; y < h - 1; y++) {
      for (var x = 1; x < w - 1; x++) {
        var i0 = y * w + x;
        var a = lum[i0 - w - 1], b = lum[i0 - w], c = lum[i0 - w + 1];
        var d = lum[i0 - 1], e = lum[i0 + 1];
        var f = lum[i0 + w - 1], g = lum[i0 + w], hh = lum[i0 + w + 1];
        /* 任一邻域为透明则跳过，避免在透明边界疯狂描边 */
        if (a < 0 || b < 0 || c < 0 || d < 0 || e < 0 || f < 0 || g < 0 || hh < 0) {
          continue;
        }
        var gx = (c + 2 * e + hh) - (a + 2 * d + f);
        var gy = (f + 2 * g + hh) - (a + 2 * b + c);
        if (Math.abs(gx) + Math.abs(gy) > thr) edge[i0] = 1;
      }
    }

    /* 加粗 */
    var final = edge;
    if (thick > 1) {
      final = new Uint8Array(edge);
      for (var y2 = 0; y2 < h; y2++) {
        for (var x2 = 0; x2 < w; x2++) {
          if (!edge[y2 * w + x2]) continue;
          for (var dy = -thick + 1; dy <= thick - 1; dy++) {
            for (var dx = -thick + 1; dx <= thick - 1; dx++) {
              var nx = x2 + dx, ny = y2 + dy;
              if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
              final[ny * w + nx] = 1;
            }
          }
        }
      }
    }

    /* 上色 */
    for (var k = 0; k < w * h; k++) {
      if (!final[k]) continue;
      var oo = k << 2;
      if (data[oo + 3] === 0) continue;
      data[oo] = col[0]; data[oo + 1] = col[1]; data[oo + 2] = col[2];
    }
    return data;
  }

  /* ---------- 色调分离 ---------- */
  /**
   * @param {number} levels 2..32
   */
  function posterize(data, w, h, levels) {
    var n = Math.max(2, Math.min(32, levels | 0));
    var step = 255 / (n - 1);
    for (var i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue;
      data[i] = Math.round(Math.round(data[i] / step) * step);
      data[i + 1] = Math.round(Math.round(data[i + 1] / step) * step);
      data[i + 2] = Math.round(Math.round(data[i + 2] / step) * step);
    }
    return data;
  }

  /**
   * 按参数统一应用所有启用的滤镜
   * @param {Uint8ClampedArray} data
   * @param {number} w
   * @param {number} h
   * @param {object} p 全局参数
   */
  function applyAll(data, w, h, p) {
    if (p.posterizeLevels && p.posterizeLevels < 32) {
      posterize(data, w, h, p.posterizeLevels);
    }
    if (p.noiseAmount > 0) {
      addNoise(data, w, h, {
        amount: p.noiseAmount, mono: p.noiseMono !== false, seed: p.noiseSeed || 12345
      });
    }
    if (p.outlineOn) {
      outline(data, w, h, {
        strength: p.outlineStrength === undefined ? 0.35 : p.outlineStrength,
        color: p.outlineColor ? PX.color.hexToRgb(p.outlineColor) : [0, 0, 0],
        thickness: p.outlineThickness || 1
      });
    }
    if (p.crtOn) {
      crtScanlines(data, w, h, {
        spacing: p.crtSpacing || 2,
        strength: p.crtStrength === undefined ? 0.35 : p.crtStrength,
        rgbShift: p.crtRgbShift
      });
    }
    return data;
  }

  PX.filters = {
    crtScanlines: crtScanlines,
    addNoise: addNoise,
    outline: outline,
    posterize: posterize,
    applyAll: applyAll
  };
})(window.PX = window.PX || {});

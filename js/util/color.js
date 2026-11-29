/* ===========================================================
   util/color.js — sRGB ↔ 线性、OKLab、加权颜色距离
   =========================================================== */
(function (PX) {
  'use strict';

  /* ---------- sRGB 8bit → 线性 [0,1] ---------- */
  var LIN_LUT = new Float32Array(256);
  for (var i = 0; i < 256; i++) {
    var c = i / 255;
    LIN_LUT[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }

  /* ---------- OKLab（sRGB 输入 0..255） ---------- */
  function srgbToOklab(r, g, b, out) {
    var lr = LIN_LUT[r], lg = LIN_LUT[g], lb = LIN_LUT[b];

    var l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
    var m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
    var s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);

    out[0] = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
    out[1] = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
    out[2] = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
    return out;
  }

  /* ---------- 颜色距离 ---------- */
  // 加权 RGB（2,4,3）：人眼对绿最敏感
  function distWeighted(r1, g1, b1, r2, g2, b2) {
    var dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
    return 2 * dr * dr + 4 * dg * dg + 3 * db * db;
  }

  // 加权 RGB 的整数近似（用于 LUT 缓存键，避免浮点）
  function distEuclidSq(r1, g1, b1, r2, g2, b2) {
    var dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
    return dr * dr + dg * dg + db * db;
  }

  /* ---------- RGB → HSL / HSV 供调整使用 ---------- */
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b);
    var h = 0, s = 0, l = (max + min) / 2;
    var d = max - min;
    if (d !== 0) {
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0));
      else if (max === g) h = ((b - r) / d + 2);
      else h = ((r - g) / d + 4);
      h /= 6;
    }
    return [h, s, l];
  }

  function hue2rgb(p, q, t) {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  }

  function hslToRgb(h, s, l, out) {
    var r, g, b;
    if (s === 0) {
      r = g = b = l;
    } else {
      var q = l < 0.5 ? l * (1 + s) : l + s - l * s;
      var p = 2 * l - q;
      r = hue2rgb(p, q, h + 1 / 3);
      g = hue2rgb(p, q, h);
      b = hue2rgb(p, q, h - 1 / 3);
    }
    out[0] = Math.round(r * 255);
    out[1] = Math.round(g * 255);
    out[2] = Math.round(b * 255);
    return out;
  }

  function clamp255(v) { return v < 0 ? 0 : v > 255 ? 255 : v; }

  function hexToRgb(hex) {
    var h = hex.replace('#', '');
    if (h.length === 3) {
      h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    }
    var n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function rgbToHex(r, g, b) {
    return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
  }

  PX.color = {
    LIN_LUT: LIN_LUT,
    srgbToOklab: srgbToOklab,
    distWeighted: distWeighted,
    distEuclidSq: distEuclidSq,
    rgbToHsl: rgbToHsl,
    hslToRgb: hslToRgb,
    clamp255: clamp255,
    hexToRgb: hexToRgb,
    rgbToHex: rgbToHex
  };
})(window.PX = window.PX || {});

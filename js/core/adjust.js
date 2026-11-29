/* ===========================================================
   core/adjust.js — 在网格上做色彩调整
   顺序固定：亮度 → 对比度 → 伽马 → 反相 → 饱和度 → 色相
   纯透明像素跳过（不消耗算力、也不会影响结果）
   =========================================================== */
(function (PX) {
  'use strict';

  var clamp = function (v) { return v < 0 ? 0 : v > 255 ? 255 : v; };

  /**
   * 构建 256 项亮度/对比度/伽马/反相 合成曲线
   */
  function buildCurve(p) {
    var bright = (p.brightness || 0) * 2.55;
    var c = (p.contrast || 0) * 2.55;
    var factor = (259 * (c + 255)) / (255 * (259 - c));
    var gamma = p.gamma || 1;
    var inv = p.invert ? 255 : 0;
    var gammaNeeded = Math.abs(gamma - 1) > 1e-4;

    var lut = new Uint8ClampedArray(256);
    for (var i = 0; i < 256; i++) {
      var v = i + bright;
      v = factor * (v - 128) + 128;
      if (gammaNeeded) v = 255 * Math.pow(clamp(v) / 255, gamma);
      if (inv) v = 255 - v;
      lut[i] = clamp(v);
    }
    return lut;
  }

  function isIdentity(p) {
    return !p.brightness && !p.contrast && !p.invert &&
      Math.abs((p.gamma || 1) - 1) < 1e-4 &&
      (p.saturation === 100 || p.saturation === undefined || p.saturation === null) &&
      !p.hue;
  }

  /**
   * @param {Uint8ClampedArray} data  RGBA 网格数据（原地修改）
   * @param {object} p 参数
   */
  function applyAdjust(data, p) {
    var hasSat = p.saturation !== 100 && p.saturation !== undefined && p.saturation !== null;
    var hasHue = !!p.hue;
    if (isIdentity(p)) return data;

    var lut = buildCurve(p);
    var sat = (p.saturation === undefined ? 100 : p.saturation) / 100;
    var hueShift = (p.hue || 0) / 360;

    var needsHSL = hasSat || hasHue;
    var rgb = [0, 0, 0];
    var c = PX.color;

    for (var i = 0, n = data.length; i < n; i += 4) {
      var a = data[i + 3];
      if (a === 0) continue;

      var r = lut[data[i]];
      var g = lut[data[i + 1]];
      var b = lut[data[i + 2]];

      if (needsHSL) {
        if (hasHue) {
          var hsl = c.rgbToHsl(r, g, b);
          hsl[0] = (hsl[0] + hueShift + 1) % 1;
          hsl[1] = Math.min(1, hsl[1] * sat);
          c.hslToRgb(hsl[0], hsl[1], hsl[2], rgb);
          r = rgb[0]; g = rgb[1]; b = rgb[2];
        } else {
          // 仅饱和度：和灰度做线性插值（比 HSL 快，效果一致）
          var luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          r = clamp(luma + (r - luma) * sat);
          g = clamp(luma + (g - luma) * sat);
          b = clamp(luma + (b - luma) * sat);
        }
      }

      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
    }
    return data;
  }

  PX.applyAdjust = applyAdjust;
  PX.buildCurve = buildCurve;
})(window.PX = window.PX || {});

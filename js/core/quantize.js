/* ===========================================================
   core/quantize.js — 最近色映射（含 5-5-5 LUT 加速）
   =========================================================== */
(function (PX) {
  'use strict';

  /**
   * 为某个调色板构建最近色查找表（32×32×32 = 32768 项）
   * 只在 palette 变化时重建，量化时按 5bit/通道查表
   */
  function buildLUT(palette, metric) {
    var lut = new Int16Array(32768);
    var useLab = metric === 'lab';
    var c = PX.color;

    var palLab = null;
    if (useLab) {
      palLab = [];
      for (var q = 0; q < palette.length; q++) {
        var lb = [0, 0, 0];
        c.srgbToOklab(palette[q][0], palette[q][1], palette[q][2], lb);
        palLab.push(lb);
      }
    }
    var tmp = [0, 0, 0];

    for (var key = 0; key < 32768; key++) {
      var r = ((key >> 10) & 31) * 8 + 4;
      var g = ((key >> 5) & 31) * 8 + 4;
      var b = (key & 31) * 8 + 4;

      var bi = 0, bd = Infinity;
      if (useLab) {
        c.srgbToOklab(r, g, b, tmp);
        for (var i = 0; i < palLab.length; i++) {
          var dr = tmp[0] - palLab[i][0];
          var dg = tmp[1] - palLab[i][1];
          var db = tmp[2] - palLab[i][2];
          // OKLab 各轴按感知尺度加权
          var d = dr * dr * 1.0 + dg * dg * 1.0 + db * db * 1.0;
          if (d < bd) { bd = d; bi = i; }
        }
      } else {
        for (var j = 0; j < palette.length; j++) {
          var d2 = c.distWeighted(r, g, b, palette[j][0], palette[j][1], palette[j][2]);
          if (d2 < bd) { bd = d2; bi = j; }
        }
      }
      lut[key] = bi;
    }
    return lut;
  }

  function lutIndex(r, g, b) {
    return ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
  }

  /**
   * 精确最近色（不查表，用于抖动路径的准确性）
   */
  function nearestExact(r, g, b, palette, palLab, useLab, tmp) {
    var bi = 0, bd = Infinity, i, d;
    if (useLab) {
      PX.color.srgbToOklab(
        r < 0 ? 0 : r > 255 ? 255 : r | 0,
        g < 0 ? 0 : g > 255 ? 255 : g | 0,
        b < 0 ? 0 : b > 255 ? 255 : b | 0, tmp);
      for (i = 0; i < palLab.length; i++) {
        var dr = tmp[0] - palLab[i][0];
        var dg = tmp[1] - palLab[i][1];
        var db = tmp[2] - palLab[i][2];
        d = dr * dr + dg * dg + db * db;
        if (d < bd) { bd = d; bi = i; }
      }
    } else {
      var dist = PX.color.distWeighted;
      for (i = 0; i < palette.length; i++) {
        d = dist(r, g, b, palette[i][0], palette[i][1], palette[i][2]);
        if (d < bd) { bd = d; bi = i; }
      }
    }
    return bi;
  }

  function paletteLab(palette) {
    var out = [];
    var c = PX.color;
    for (var i = 0; i < palette.length; i++) {
      var lb = [0, 0, 0];
      c.srgbToOklab(palette[i][0], palette[i][1], palette[i][2], lb);
      out.push(lb);
    }
    return out;
  }

  PX.quantize = {
    buildLUT: buildLUT,
    lutIndex: lutIndex,
    nearestExact: nearestExact,
    paletteLab: paletteLab
  };
})(window.PX = window.PX || {});

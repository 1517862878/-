/* ===========================================================
   core/textout.js — 字符画与数据导出

     · 字符画（ASCII / 自定义字符集）
     · CSV 像素数据（每像素一行，用于 Excel、Base、脚本处理）
     · 调色板统计（每种颜色用了多少个像素）
   =========================================================== */
(function (PX) {
  'use strict';

  var DEFAULT_CHARS = '@%#*+=-:. ';   // 从暗到亮

  /**
   * 生成字符画
   * @param {{width,height,data}} grid
   * @param {object} opt {
   *   chars: 字符集（从暗到亮，最后一个为最亮/背景）,
   *   invert: 是否反色,
   *   transparentChar: 透明像素用什么字符
   * }
   * @returns {string}
   */
  function toAscii(grid, opt) {
    opt = opt || {};
    var chars = opt.chars || DEFAULT_CHARS;
    if (opt.invert) chars = chars.split('').reverse().join('');
    var n = chars.length;
    var trans = opt.transparentChar === undefined ? ' ' : opt.transparentChar;

    var W = grid.width, H = grid.height;
    var d = grid.data;
    var lines = [];

    for (var y = 0; y < H; y++) {
      var row = '';
      for (var x = 0; x < W; x++) {
        var o = ((y * W) + x) << 2;
        if (d[o + 3] < 8) { row += trans; continue; }
        var lum = (d[o] * 0.299 + d[o + 1] * 0.587 + d[o + 2] * 0.114) / 255;
        var idx = Math.min(n - 1, Math.floor(lum * n));
        row += chars[idx];
      }
      lines.push(row);
    }
    return lines.join('\n');
  }

  /**
   * 导出 CSV：x,y,r,g,b,a,hex
   * 大图会很大，调用方应限制尺寸
   */
  function toCSV(grid, opt) {
    opt = opt || {};
    var skipTransparent = opt.skipTransparent !== false;
    var W = grid.width, H = grid.height;
    var d = grid.data;
    var lines = ['x,y,r,g,b,a,hex'];

    for (var y = 0; y < H; y++) {
      for (var x = 0; x < W; x++) {
        var o = ((y * W) + x) << 2;
        var a = d[o + 3];
        if (skipTransparent && a === 0) continue;
        var hex = '#' + ((1 << 24) | (d[o] << 16) | (d[o + 1] << 8) | d[o + 2])
          .toString(16).slice(1).toUpperCase();
        lines.push([x, y, d[o], d[o + 1], d[o + 2], a, hex].join(','));
      }
    }
    return lines.join('\n');
  }

  /**
   * 调色板统计：按使用像素数排序
   * @returns {Array<{hex, count, percent}>}
   */
  function colorStats(grid) {
    var W = grid.width, H = grid.height;
    var d = grid.data;
    var map = Object.create(null);
    var total = 0;

    for (var i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0) continue;
      var key = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
      map[key] = (map[key] || 0) + 1;
      total++;
    }

    var out = [];
    for (var k in map) {
      var n = map[k];
      var v = parseInt(k, 10);
      out.push({
        rgb: [(v >> 16) & 255, (v >> 8) & 255, v & 255],
        hex: '#' + ('000000' + v.toString(16)).slice(-6).toUpperCase(),
        count: n,
        percent: total ? (n / total * 100) : 0
      });
    }
    out.sort(function (a, b) { return b.count - a.count; });
    return out;
  }

  /** 生成 CSV 文本的统计报告 */
  function statsCSV(grid) {
    var stats = colorStats(grid);
    var lines = ['hex,r,g,b,count,percent'];
    for (var i = 0; i < stats.length; i++) {
      var s = stats[i];
      lines.push([s.hex, s.rgb[0], s.rgb[1], s.rgb[2], s.count,
        s.percent.toFixed(2)].join(','));
    }
    return lines.join('\n');
  }

  PX.textout = {
    DEFAULT_CHARS: DEFAULT_CHARS,
    toAscii: toAscii,
    toCSV: toCSV,
    colorStats: colorStats,
    statsCSV: statsCSV
  };
})(window.PX = window.PX || {});

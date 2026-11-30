/* ===========================================================
   core/palette.js — 调色板构建
   预设 / 灰阶 / 二值 / 自动提取（Median Cut + K-Means 精修）
   =========================================================== */
(function (PX) {
  'use strict';

  function presetColors(name, limit) {
    var def = PX.palettes[name] || PX.palettes['pico8'];
    var arr = def.colors.map(function (h) { return PX.color.hexToRgb(h); });
    if (limit && limit > 0 && limit < arr.length) arr = arr.slice(0, limit);
    return arr;
  }

  function grayColors(n) {
    n = Math.max(2, Math.min(64, n | 0));
    var out = [];
    for (var i = 0; i < n; i++) {
      var v = Math.round((i / (n - 1)) * 255);
      out.push([v, v, v]);
    }
    return out;
  }

  function binaryColors() {
    return [[0, 0, 0], [255, 255, 255]];
  }

  /* ---------------- 采样：把网格像素抽成小样本 ---------------- */
  function samplePixels(data, maxSamples, alphaThreshold) {
    var total = data.length >> 2;
    var step = Math.max(1, Math.floor(total / maxSamples));
    var out = [];
    for (var i = 0; i < total; i += step) {
      var o = i << 2;
      if (data[o + 3] < (alphaThreshold || 1)) continue;
      out.push([data[o], data[o + 1], data[o + 2]]);
    }
    // 样本太少时补齐（比如整图半透明）
    if (out.length < 16) {
      for (var j = 0; j < total && out.length < 16; j++) {
        var p = j << 2;
        if (data[p + 3] > 0) out.push([data[p], data[p + 1], data[p + 2]]);
      }
    }
    return out;
  }

  /* ---------------- Median Cut ---------------- */
  function medianCut(pixels, count) {
    if (!pixels.length) return [[0, 0, 0]];
    count = Math.max(1, count | 0);

    var boxes = [pixels.slice()];

    while (boxes.length < count) {
      // 找体积（最长边 × 像素数）最大的盒子来分裂
      var bestIdx = -1, bestScore = -1;
      for (var i = 0; i < boxes.length; i++) {
        var b = boxes[i];
        if (b.length < 2) continue;
        var range = channelRange(b);
        var score = range.max * b.length;
        if (score > bestScore) { bestScore = score; bestIdx = i; }
      }
      if (bestIdx < 0) break;

      var box = boxes[bestIdx];
      var rng = channelRange(box);
      var ch = rng.channel;
      box.sort(function (p, q) { return p[ch] - q[ch]; });
      var mid = box.length >> 1;
      boxes.splice(bestIdx, 1, box.slice(0, mid), box.slice(mid));
    }

    return boxes.map(function (b) {
      var r = 0, g = 0, bl = 0;
      for (var i = 0; i < b.length; i++) { r += b[i][0]; g += b[i][1]; bl += b[i][2]; }
      var n = b.length || 1;
      return [Math.round(r / n), Math.round(g / n), Math.round(bl / n)];
    });
  }

  function channelRange(box) {
    var min = [255, 255, 255], max = [0, 0, 0];
    for (var i = 0; i < box.length; i++) {
      for (var c = 0; c < 3; c++) {
        var v = box[i][c];
        if (v < min[c]) min[c] = v;
        if (v > max[c]) max[c] = v;
      }
    }
    var dr = max[0] - min[0], dg = max[1] - min[1], db = max[2] - min[2];
    // 感知权重：绿 > 红 > 蓝
    var wr = dr * 1.0, wg = dg * 1.25, wb = db * 0.8;
    var ch = 0, mx = wr;
    if (wg > mx) { ch = 1; mx = wg; }
    if (wb > mx) { ch = 2; mx = wb; }
    return { channel: ch, max: mx };
  }

  /* ---------------- K-Means 精修 ---------------- */
  function kmeans(pixels, palette, iterations) {
    if (!pixels.length || !palette.length) return palette;
    iterations = iterations || 5;
    var k = palette.length;
    var pal = palette.map(function (c) { return [c[0], c[1], c[2]]; });
    var dist = PX.color.distWeighted;

    var sums = new Float64Array(k * 3);
    var counts = new Int32Array(k);

    for (var it = 0; it < iterations; it++) {
      sums.fill(0);
      counts.fill(0);
      for (var i = 0; i < pixels.length; i++) {
        var p = pixels[i], bi = 0, bd = Infinity;
        for (var j = 0; j < k; j++) {
          var d = dist(p[0], p[1], p[2], pal[j][0], pal[j][1], pal[j][2]);
          if (d < bd) { bd = d; bi = j; }
        }
        sums[bi * 3] += p[0];
        sums[bi * 3 + 1] += p[1];
        sums[bi * 3 + 2] += p[2];
        counts[bi]++;
      }
      var moved = false;
      for (var m = 0; m < k; m++) {
        if (counts[m] === 0) continue;
        var nr = Math.round(sums[m * 3] / counts[m]);
        var ng = Math.round(sums[m * 3 + 1] / counts[m]);
        var nb = Math.round(sums[m * 3 + 2] / counts[m]);
        if (nr !== pal[m][0] || ng !== pal[m][1] || nb !== pal[m][2]) moved = true;
        pal[m][0] = nr; pal[m][1] = ng; pal[m][2] = nb;
      }
      if (!moved) break;
    }
    return pal;
  }

  /* ---------------- 去重 ---------------- */
  function dedupe(colors) {
    var seen = Object.create(null), out = [];
    for (var i = 0; i < colors.length; i++) {
      var c = colors[i];
      var key = c[0] + ',' + c[1] + ',' + c[2];
      if (seen[key]) continue;
      seen[key] = 1;
      out.push([c[0], c[1], c[2]]);
    }
    return out;
  }

  /**
   * 解析当前参数下的调色板
   * @param {Uint8ClampedArray} data
   * @param {object} params
   * @param {number} alphaThreshold
   * @param {Array} [customColors] 自定义调色板（[[r,g,b],...]）
   * @returns {Array<[r,g,b]>|null} null = 不量化
   */
  function resolvePalette(data, params, alphaThreshold, customColors) {
    var mode = params.paletteMode;
    if (mode === 'none') return null;

    if (mode === 'custom') {
      var c = (customColors && customColors.length) ? customColors : presetColors('pico8', 0);
      var limit = params.presetLimit || 0;
      if (limit > 0 && limit < c.length) c = c.slice(0, limit);
      return c.map(function (x) { return [x[0], x[1], x[2]]; });
    }

    if (mode === 'preset') {
      return presetColors(params.paletteName, params.presetLimit || 0);
    }
    if (mode === 'gray') {
      return grayColors(params.colors || 16);
    }
    if (mode === 'binary') {
      return binaryColors();
    }

    // auto
    var n = Math.max(2, Math.min(64, params.colors || 16));
    var px = samplePixels(data, 16384, alphaThreshold);
    if (!px.length) return [[0, 0, 0]];
    var cut = medianCut(px, n);
    return dedupe(kmeans(px, cut, 5));
  }

  /* ---------------- 调色板导入 / 导出 ---------------- */

  var HEX_RE = /#?([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g;

  /**
   * 从文本解析颜色。支持：
   *   - 每行一个 #RRGGBB / RRGGBB / #RGB
   *   - JASC-PAL（Paint Shop Pro）格式
   *   - GIMP .gpl 格式
   *   - HEX 列表（逗号/空格/换行分隔）
   */
  function parsePaletteText(text) {
    if (!text) return [];
    var t = String(text);

    /* GIMP .gpl */
    if (/^GIMP Palette/i.test(t.trim())) {
      var out = [];
      t.split(/\r?\n/).forEach(function (line) {
        if (!line.trim() || /^#/.test(line) || /^(GIMP|Name|Columns)/i.test(line)) return;
        var m = line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)/);
        if (m) out.push([+m[1], +m[2], +m[3]]);
      });
      return dedupe(out);
    }

    /* JASC-PAL */
    if (/^JASC-PAL/i.test(t.trim())) {
      var lines = t.split(/\r?\n/).filter(function (l) { return l.trim(); });
      var res = [];
      for (var i = 3; i < lines.length; i++) {
        var m2 = lines[i].trim().match(/^(\d+)\s+(\d+)\s+(\d+)/);
        if (m2) res.push([+m2[1], +m2[2], +m2[3]]);
      }
      return dedupe(res);
    }

    /* 通用：抓所有 hex */
    var r = [];
    var mm;
    HEX_RE.lastIndex = 0;
    while ((mm = HEX_RE.exec(t))) {
      r.push(PX.color.hexToRgb(mm[1]));
    }
    /* 退回：抓 r,g,b 三元组 */
    if (!r.length) {
      var re3 = /(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})/g;
      var m3;
      while ((m3 = re3.exec(t))) {
        var rr = +m3[1], gg = +m3[2], bb = +m3[3];
        if (rr <= 255 && gg <= 255 && bb <= 255) r.push([rr, gg, bb]);
      }
    }
    return dedupe(r);
  }

  /** 导出为 .hex 列表 */
  function paletteToHex(colors) {
    return colors.map(function (c) {
      return '#' + ((1 << 24) | (c[0] << 16) | (c[1] << 8) | c[2]).toString(16).slice(1)
        .toUpperCase();
    }).join('\n');
  }

  /** 导出为 GIMP .gpl */
  function paletteToGPL(colors, name) {
    var lines = ['GIMP Palette', 'Name: ' + (name || 'Pixelizer'), 'Columns: 8', '#'];
    colors.forEach(function (c) {
      lines.push([
        String(c[0]).padStart(3, ' '),
        String(c[1]).padStart(3, ' '),
        String(c[2]).padStart(3, ' '),
        'Untitled'
      ].join(' '));
    });
    return lines.join('\n');
  }

  PX.palette = {
    resolvePalette: resolvePalette,
    presetColors: presetColors,
    grayColors: grayColors,
    binaryColors: binaryColors,
    medianCut: medianCut,
    kmeans: kmeans,
    dedupe: dedupe,
    parsePaletteText: parsePaletteText,
    paletteToHex: paletteToHex,
    paletteToGPL: paletteToGPL
  };
})(window.PX = window.PX || {});

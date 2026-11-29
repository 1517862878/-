/* ===========================================================
   core/dither.js — 抖动 + 量化输出
   支持：Floyd–Steinberg / Atkinson / Burkes / Sierra3 / Stucki
         Bayer 2×2 / 4×4 / 8×8（有序抖动）
   规则：
     · 强度 0% 与「无抖动」逐像素一致
     · 抖动误差不跨透明边界
   =========================================================== */
(function (PX) {
  'use strict';

  /* 误差扩散核：[dx, dy, weight] */
  var KERNELS = {
    fs: [[1, 0, 7 / 16], [-1, 1, 3 / 16], [0, 1, 5 / 16], [1, 1, 1 / 16]],
    atkinson: [
      [1, 0, 1 / 8], [2, 0, 1 / 8],
      [-1, 1, 1 / 8], [0, 1, 1 / 8], [1, 1, 1 / 8],
      [0, 2, 1 / 8]
    ],
    burkes: [
      [1, 0, 8 / 32], [2, 0, 4 / 32],
      [-2, 1, 2 / 32], [-1, 1, 4 / 32], [0, 1, 8 / 32], [1, 1, 4 / 32], [2, 1, 2 / 32]
    ],
    sierra: [
      [1, 0, 5 / 32], [2, 0, 3 / 32],
      [-2, 1, 2 / 32], [-1, 1, 4 / 32], [0, 1, 5 / 32], [1, 1, 4 / 32], [2, 1, 2 / 32],
      [-1, 2, 2 / 32], [0, 2, 3 / 32], [1, 2, 2 / 32]
    ],
    stucki: [
      [1, 0, 8 / 42], [2, 0, 4 / 42],
      [-2, 1, 2 / 42], [-1, 1, 4 / 42], [0, 1, 8 / 42], [1, 1, 4 / 42], [2, 1, 2 / 42],
      [-2, 2, 1 / 42], [-1, 2, 2 / 42], [0, 2, 4 / 42], [1, 2, 2 / 42], [2, 2, 1 / 42]
    ]
  };

  var BAYER2 = [
    [0, 2],
    [3, 1]
  ];

  var BAYER4 = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5]
  ];

  var BAYER8 = [
    [0, 32, 8, 40, 2, 34, 10, 42],
    [48, 16, 56, 24, 50, 18, 58, 26],
    [12, 44, 4, 36, 14, 46, 6, 38],
    [60, 28, 52, 20, 62, 30, 54, 22],
    [3, 35, 11, 43, 1, 33, 9, 41],
    [51, 19, 59, 27, 49, 17, 57, 25],
    [15, 47, 7, 39, 13, 45, 5, 37],
    [63, 31, 55, 23, 61, 29, 53, 21]
  ];

  function bayerMatrix(name) {
    if (name === 'bayer2') return { m: BAYER2, n: 2 };
    if (name === 'bayer8') return { m: BAYER8, n: 8 };
    return { m: BAYER4, n: 4 };
  }

  function clamp255(v) { return v < 0 ? 0 : v > 255 ? 255 : v; }

  /**
   * @param {Uint8ClampedArray} src  RGBA 网格（不被修改）
   * @param {number} W
   * @param {number} H
   * @param {Array} palette  调色板；null/空 = 不量化
   * @param {object} opts { algorithm, strength, serpentine, distance, alphaMode, alphaThreshold, bgColor }
   * @returns {{data:Uint8ClampedArray, palette:Array|null}}
   */
  function run(src, W, H, palette, opts) {
    opts = opts || {};
    var algorithm = opts.algorithm || 'none';
    var strength = opts.strength === undefined ? 1 : opts.strength;
    var serpentine = opts.serpentine !== false;
    var useLab = opts.distance === 'lab';
    var alphaMode = opts.alphaMode || 'binary';
    var alphaTh = opts.alphaThreshold === undefined ? 128 : opts.alphaThreshold;
    var bg = opts.bgColor ? PX.color.hexToRgb(opts.bgColor) : [255, 255, 255];

    var N = W * H;
    var out = new Uint8ClampedArray(src.length);

    /* ---------------- 无调色板：仅做透明处理 ---------------- */
    if (!palette || !palette.length) {
      for (var p = 0; p < N; p++) {
        var q = p << 2;
        var r0 = src[q], g0 = src[q + 1], b0 = src[q + 2], a0 = src[q + 3];
        if (a0 === 0) continue; // out 已是全 0
        if (alphaMode === 'flatten') {
          r0 = (r0 * a0 + bg[0] * (255 - a0)) / 255;
          g0 = (g0 * a0 + bg[1] * (255 - a0)) / 255;
          b0 = (b0 * a0 + bg[2] * (255 - a0)) / 255;
          a0 = 255;
        } else if (alphaMode === 'binary') {
          a0 = a0 >= alphaTh ? 255 : 0;
          if (a0 === 0) continue;
        }
        out[q] = r0; out[q + 1] = g0; out[q + 2] = b0; out[q + 3] = a0;
      }
      return { data: out, palette: null };
    }

    var pcount = palette.length;
    var palLab = useLab ? PX.quantize.paletteLab(palette) : null;
    var tmpLab = [0, 0, 0];

    /* ---------------- 有序抖动（Bayer） ---------------- */
    if (algorithm.indexOf('bayer') === 0) {
      var bm = bayerMatrix(algorithm);
      var n = bm.n, mat = bm.m, cells = n * n;
      var levels = Math.max(2, Math.round(Math.pow(pcount, 1 / 3)));
      var spread = (255 / levels) * strength;

      for (var y = 0; y < H; y++) {
        for (var x = 0; x < W; x++) {
          var idx = y * W + x;
          var off = idx << 2;
          var sa = src[off + 3];

          var aOut;
          if (alphaMode === 'flatten') aOut = 255;
          else if (alphaMode === 'binary') aOut = sa >= alphaTh ? 255 : 0;
          else aOut = sa;

          if (sa === 0 || (aOut === 0 && alphaMode === 'binary')) continue;

          var rr = src[off], gg = src[off + 1], bb = src[off + 2];
          if (alphaMode === 'flatten') {
            rr = (rr * sa + bg[0] * (255 - sa)) / 255;
            gg = (gg * sa + bg[1] * (255 - sa)) / 255;
            bb = (bb * sa + bg[2] * (255 - sa)) / 255;
          }

          var t = (mat[y % n][x % n] + 0.5) / cells - 0.5; // -0.5 .. +0.5
          var dr = t * spread, dg = dr, db = dr;

          var bi = PX.quantize.nearestExact(
            clamp255(rr + dr), clamp255(gg + dg), clamp255(bb + db),
            palette, palLab, useLab, tmpLab);
          var pc = palette[bi];
          out[off] = pc[0];
          out[off + 1] = pc[1];
          out[off + 2] = pc[2];
          out[off + 3] = aOut;
        }
      }
      return { data: out, palette: palette };
    }

    /* ---------------- 误差扩散 ---------------- */
    var kernel = KERNELS[algorithm] || null;
    var diffuse = !!kernel && strength > 0;

    var errCur = new Float32Array((W + 4) * 3);
    var errNext = new Float32Array((W + 4) * 3);
    var errNext2 = new Float32Array((W + 4) * 3);

    for (var y2 = 0; y2 < H; y2++) {
      errCur.set(errNext);
      errNext.set(errNext2);
      errNext2.fill(0);

      var ltr = !serpentine || (y2 & 1) === 0;
      var step = ltr ? 1 : -1;
      var xs = ltr ? 0 : W - 1;
      var xe = ltr ? W : -1;

      for (var x2 = xs; x2 !== xe; x2 += step) {
        var pi = y2 * W + x2;
        var po = pi << 2;
        var sa2 = src[po + 3];

        var aOut2;
        if (alphaMode === 'flatten') aOut2 = 255;
        else if (alphaMode === 'binary') aOut2 = sa2 >= alphaTh ? 255 : 0;
        else aOut2 = sa2;

        if (sa2 === 0 || (alphaMode === 'binary' && aOut2 === 0)) {
          continue; // 透明像素：out 保持 0，误差不进入
        }

        var r = src[po], g = src[po + 1], b = src[po + 2];
        if (alphaMode === 'flatten') {
          r = (r * sa2 + bg[0] * (255 - sa2)) / 255;
          g = (g * sa2 + bg[1] * (255 - sa2)) / 255;
          b = (b * sa2 + bg[2] * (255 - sa2)) / 255;
        }

        var ei = (x2 + 2) * 3;
        if (diffuse) {
          r += errCur[ei];
          g += errCur[ei + 1];
          b += errCur[ei + 2];
        }

        var rc = clamp255(r), gc = clamp255(g), bc = clamp255(b);
        var chosen = PX.quantize.nearestExact(rc, gc, bc, palette, palLab, useLab, tmpLab);
        var col = palette[chosen];

        out[po] = col[0];
        out[po + 1] = col[1];
        out[po + 2] = col[2];
        out[po + 3] = aOut2;

        if (!diffuse) continue;

        var er = (rc - col[0]) * strength;
        var eg = (gc - col[1]) * strength;
        var eb = (bc - col[2]) * strength;
        if (er > 64) er = 64; else if (er < -64) er = -64;
        if (eg > 64) eg = 64; else if (eg < -64) eg = -64;
        if (eb > 64) eb = 64; else if (eb < -64) eb = -64;

        for (var k = 0; k < kernel.length; k++) {
          var kk = kernel[k];
          var dx = kk[0] * step;
          var dy = kk[1];
          var nx = x2 + dx;
          var ny = y2 + dy;
          if (nx < 0 || nx >= W || ny >= H) continue;

          // 目标像素透明 → 不扩散
          if (src[((ny * W + nx) << 2) + 3] === 0) continue;

          var target = dy === 0 ? errCur : (dy === 1 ? errNext : errNext2);
          var ti = (nx + 2) * 3;
          var wgt = kk[2];
          target[ti] += er * wgt;
          target[ti + 1] += eg * wgt;
          target[ti + 2] += eb * wgt;
        }
      }
    }

    return { data: out, palette: palette };
  }

  PX.dither = { run: run, KERNELS: KERNELS };
})(window.PX = window.PX || {});

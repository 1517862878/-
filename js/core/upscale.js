/* ===========================================================
   core/upscale.js — 最近邻放大 + 可选网格线 → 导出 Canvas
   =========================================================== */
(function (PX) {
  'use strict';

  var MAX_SIDE = 16384;
  var MAX_PIXELS = 268435456; // 2^28

  /**
   * 计算实际可用的放大倍数（受 canvas 上限约束）
   */
  function clampScale(W, H, n) {
    var maxBySide = Math.min(
      Math.floor(MAX_SIDE / Math.max(1, W)),
      Math.floor(MAX_SIDE / Math.max(1, H))
    );
    var maxByPixels = Math.floor(Math.sqrt(MAX_PIXELS / Math.max(1, W * H)));
    var lim = Math.max(1, Math.min(maxBySide, maxByPixels));
    return { scale: Math.max(1, Math.min(n, lim)), clamped: n > lim };
  }

  /**
   * 把网格数据放大到 canvas
   * @param {{width,height,data}} grid
   * @param {number} n 放大倍数
   * @param {object} opt {
   *   gridLines, gridColor, gridAlpha,
   *   outW, outH,      // 可选：直接指定输出像素尺寸（优先于倍数）
   *   smoothing        // 可选：输出尺寸不是整数倍时是否平滑
   * }
   */
  function upscale(grid, n, opt) {
    opt = opt || {};
    var W = grid.width, H = grid.height;

    // 1. 先写 1:1 的小 canvas
    var small = document.createElement('canvas');
    small.width = W;
    small.height = H;
    var sctx = small.getContext('2d');
    var imgData = sctx.createImageData(W, H);
    imgData.data.set(grid.data);
    sctx.putImageData(imgData, 0, 0);

    // 2. 计算输出尺寸
    var outW, outH, scale, clamped = false;

    if (opt.outW && opt.outH) {
      /* 直接指定尺寸：优先，但受画布上限约束 */
      var lim = clampScale(W, H, 1);
      outW = Math.max(1, Math.round(opt.outW));
      outH = Math.max(1, Math.round(opt.outH));
      var over = (outW > MAX_SIDE || outH > MAX_SIDE ||
        outW * outH > MAX_PIXELS);
      if (over) {
        var k = Math.min(MAX_SIDE / outW, MAX_SIDE / outH,
          Math.sqrt(MAX_PIXELS / (outW * outH)));
        outW = Math.max(W, Math.round(outW * k));
        outH = Math.max(H, Math.round(outH * k));
        clamped = true;
      }
      scale = outW / W;
    } else {
      var c = clampScale(W, H, n);
      scale = c.scale;
      clamped = c.clamped;
      outW = W * scale;
      outH = H * scale;
    }

    var big = document.createElement('canvas');
    big.width = outW;
    big.height = outH;
    var bctx = big.getContext('2d');

    /* 整数倍必须用最近邻（像素画不糊）；非整数倍允许平滑避免锯齿 */
    var isIntegerScale = Math.abs(outW / W - Math.round(outW / W)) < 1e-6 &&
      Math.abs(outH / H - Math.round(outH / H)) < 1e-6;
    var smooth = opt.smoothing !== undefined
      ? (opt.smoothing && !isIntegerScale)
      : !isIntegerScale;

    bctx.imageSmoothingEnabled = smooth;
    if (smooth) bctx.imageSmoothingQuality = 'high';
    bctx.drawImage(small, 0, 0, W, H, 0, 0, outW, outH);

    // 3. 网格线（画在每格右/下边界，仅在单格足够大时）
    var cellW = outW / W;
    if (opt.gridLines && cellW >= 3) {
      bctx.globalAlpha = opt.gridAlpha === undefined ? 0.3 : opt.gridAlpha;
      bctx.strokeStyle = opt.gridColor || '#808080';
      bctx.lineWidth = 1;
      bctx.beginPath();
      for (var x = 1; x < W; x++) {
        var px = Math.round(x * cellW) + 0.5;
        bctx.moveTo(px, 0);
        bctx.lineTo(px, outH);
      }
      var cellH = outH / H;
      for (var y = 1; y < H; y++) {
        var py = Math.round(y * cellH) + 0.5;
        bctx.moveTo(0, py);
        bctx.lineTo(outW, py);
      }
      bctx.stroke();
      bctx.globalAlpha = 1;
    }

    return {
      canvas: big, scale: scale, clamped: clamped,
      width: outW, height: outH, small: small,
      smoothing: smooth, integerScale: isIntegerScale
    };
  }

  /**
   * 预览用：只生成 1:1 小 canvas（靠 CSS pixelated 放大）
   */
  function toSmallCanvas(grid) {
    var W = grid.width, H = grid.height;
    var cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    var ctx = cv.getContext('2d');
    var imgData = ctx.createImageData(W, H);
    imgData.data.set(grid.data);
    ctx.putImageData(imgData, 0, 0);
    return cv;
  }

  PX.upscale = upscale;
  PX.toSmallCanvas = toSmallCanvas;
  PX.clampScale = clampScale;
  PX.CANVAS_LIMITS = { MAX_SIDE: MAX_SIDE, MAX_PIXELS: MAX_PIXELS };
})(window.PX = window.PX || {});

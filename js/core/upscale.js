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
   * @param {object} opt { gridLines:boolean, gridColor:string, gridAlpha:number }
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

    // 2. 最近邻放大
    var c = clampScale(W, H, n);
    var scale = c.scale;
    var outW = W * scale, outH = H * scale;

    var big = document.createElement('canvas');
    big.width = outW;
    big.height = outH;
    var bctx = big.getContext('2d');
    bctx.imageSmoothingEnabled = false;
    bctx.drawImage(small, 0, 0, W, H, 0, 0, outW, outH);

    // 3. 网格线（画在每格右/下边界）
    if (opt.gridLines && scale >= 3) {
      bctx.globalAlpha = opt.gridAlpha === undefined ? 0.3 : opt.gridAlpha;
      bctx.strokeStyle = opt.gridColor || '#808080';
      bctx.lineWidth = 1;
      bctx.beginPath();
      for (var x = scale; x < outW; x += scale) {
        bctx.moveTo(x + 0.5, 0);
        bctx.lineTo(x + 0.5, outH);
      }
      for (var y = scale; y < outH; y += scale) {
        bctx.moveTo(0, y + 0.5);
        bctx.lineTo(outW, y + 0.5);
      }
      bctx.stroke();
      bctx.globalAlpha = 1;
    }

    return { canvas: big, scale: scale, clamped: c.clamped, width: outW, height: outH, small: small };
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

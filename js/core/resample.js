/* ===========================================================
   core/resample.js — 原图 → 像素网格 RGBA
   三种取样核：
     area     精确面积平均（alpha 预乘加权，抗摩尔纹、无黑边）
     halve    两遍减半（浏览器原生 drawImage，最快且质量好）
     bilinear 单次双线性
   =========================================================== */
(function (PX) {
  'use strict';

  var MAX_SRC_SIDE = 4096; // 取像素前的源尺寸上限，控制内存

  function makeCanvas(w, h) {
    var cv = document.createElement('canvas');
    cv.width = Math.max(1, w | 0);
    cv.height = Math.max(1, h | 0);
    return cv;
  }

  function srcSize(src) {
    return {
      w: src.width || src.naturalWidth || 1,
      h: src.height || src.naturalHeight || 1
    };
  }

  /* 逐次减半到接近目标尺寸，再一步精确缩放 */
  function progressiveScale(src, tw, th) {
    var s = srcSize(src), cw = s.w, ch = s.h, cur = src;

    while (cw > tw * 2 && ch > th * 2 && cw > 2 && ch > 2) {
      var nw = Math.max(1, Math.round(cw / 2));
      var nh = Math.max(1, Math.round(ch / 2));
      var c = makeCanvas(nw, nh);
      var x = c.getContext('2d', { willReadFrequently: true });
      x.imageSmoothingEnabled = true;
      x.imageSmoothingQuality = 'high';
      x.drawImage(cur, 0, 0, cw, ch, 0, 0, nw, nh);
      cur = c; cw = nw; ch = nh;
    }

    var out = makeCanvas(tw, th);
    var ctx = out.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(cur, 0, 0, cw, ch, 0, 0, tw, th);
    return out;
  }

  /* 把源图压到安全尺寸内的 canvas */
  function toSafeCanvas(src) {
    var s = srcSize(src);
    if (s.w <= MAX_SRC_SIDE && s.h <= MAX_SRC_SIDE) {
      var c = makeCanvas(s.w, s.h);
      var x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(src, 0, 0, s.w, s.h);
      return c;
    }
    var scale = Math.min(MAX_SRC_SIDE / s.w, MAX_SRC_SIDE / s.h);
    return progressiveScale(src, Math.max(1, Math.round(s.w * scale)),
      Math.max(1, Math.round(s.h * scale)));
  }

  function readPixels(canvas) {
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    try {
      return ctx.getImageData(0, 0, canvas.width, canvas.height, { colorSpace: 'srgb' });
    } catch (e) {
      return ctx.getImageData(0, 0, canvas.width, canvas.height);
    }
  }

  /* ---------- 重叠权重表 ---------- */
  function buildWeights(srcN, dstN) {
    var scale = srcN / dstN;
    var starts = new Int32Array(dstN);
    var counts = new Int32Array(dstN);
    var weights = new Array(dstN);
    var maxCount = 1;

    for (var d = 0; d < dstN; d++) {
      var s0 = d * scale, s1 = (d + 1) * scale;
      var i0 = Math.max(0, Math.floor(s0));
      var i1 = Math.min(srcN, Math.ceil(s1));
      if (i1 <= i0) { i1 = Math.min(srcN, i0 + 1); }
      var n = i1 - i0;
      var arr = new Float32Array(n);
      var total = 0, k, i;
      for (i = i0; i < i1; i++) {
        var a = s0 > i ? s0 : i;
        var b = s1 < (i + 1) ? s1 : (i + 1);
        var w = b - a;
        if (w < 0) w = 0;
        arr[i - i0] = w;
        total += w;
      }
      if (total > 1e-9) {
        for (k = 0; k < n; k++) arr[k] /= total;
      } else if (n > 0) {
        arr[0] = 1;
      }
      starts[d] = i0;
      counts[d] = n;
      weights[d] = arr;
      if (n > maxCount) maxCount = n;
    }
    return { starts: starts, counts: counts, weights: weights, max: maxCount };
  }

  /**
   * 精确面积平均（alpha 感知）
   * 先把 alpha 乘进 RGB 做平均，最后再除回来，避免透明边缘变黑
   */
  function areaAverage(imgData, srcW, srcH, dstW, dstH) {
    var src = imgData.data;
    var out = new Uint8ClampedArray(dstW * dstH * 4);

    var wx = buildWeights(srcW, dstW);
    var wy = buildWeights(srcH, dstH);

    for (var ty = 0; ty < dstH; ty++) {
      var y0 = wy.starts[ty], ny = wy.counts[ty], yw = wy.weights[ty];
      for (var tx = 0; tx < dstW; tx++) {
        var x0 = wx.starts[tx], nx = wx.counts[tx], xw = wx.weights[tx];

        var accR = 0, accG = 0, accB = 0, accA = 0;

        for (var yy = 0; yy < ny; yy++) {
          var wRow = yw[yy];
          var rowBase = ((y0 + yy) * srcW) << 2;
          for (var xx = 0; xx < nx; xx++) {
            var w = wRow * xw[xx];
            if (w === 0) continue;
            var idx = rowBase + ((x0 + xx) << 2);
            var a = src[idx + 3];
            if (a === 0) continue;
            var wa = w * a;
            accR += src[idx] * wa;
            accG += src[idx + 1] * wa;
            accB += src[idx + 2] * wa;
            accA += wa;
          }
        }

        var o = ((ty * dstW) + tx) << 2;
        if (accA > 0) {
          out[o] = accR / accA;
          out[o + 1] = accG / accA;
          out[o + 2] = accB / accA;
          out[o + 3] = accA;              // 权重和为 1，accA 即平均 alpha
        } else {
          out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0;
        }
      }
    }
    return out;
  }

  /**
   * 主入口
   * @param source ImageBitmap | HTMLCanvasElement | HTMLImageElement
   * @param {number} dstW
   * @param {number} dstH
   * @param {'area'|'halve'|'bilinear'} mode
   * @returns {{width:number,height:number,data:Uint8ClampedArray}}
   */
  function resample(source, dstW, dstH, mode) {
    var s = srcSize(source);
    dstW = Math.max(1, dstW | 0);
    dstH = Math.max(1, dstH | 0);

    // 目标比源还大 → 面积平均退化，直接用双线性放大
    var upscale = dstW > s.w || dstH > s.h;

    if (mode === 'area' && !upscale) {
      var safe = toSafeCanvas(source);
      var img = readPixels(safe);
      var data = areaAverage(img, safe.width, safe.height, dstW, dstH);
      return { width: dstW, height: dstH, data: data };
    }

    var cv;
    if (mode === 'bilinear' || upscale) {
      cv = makeCanvas(dstW, dstH);
      var ctx = cv.getContext('2d', { willReadFrequently: true });
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(source, 0, 0, s.w, s.h, 0, 0, dstW, dstH);
    } else {
      cv = progressiveScale(source, dstW, dstH);
    }

    var id = readPixels(cv);
    return { width: dstW, height: dstH, data: new Uint8ClampedArray(id.data) };
  }

  PX.resample = resample;
  PX.resampleHelpers = { makeCanvas: makeCanvas, progressiveScale: progressiveScale };
})(window.PX = window.PX || {});

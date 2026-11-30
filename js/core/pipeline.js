/* ===========================================================
   core/pipeline.js — 三级缓存管线编排
   A: resample（昂贵，按 文件+网格+取样核 缓存）
   B: adjust + palette + dither（便宜，每次都算）
   C: 交给 upscale 处理
   =========================================================== */
(function (PX) {
  'use strict';

  var gridCache = new Map();   // itemId → {key, data, w, h}
  var MAX_CACHE = 40;

  function gridKey(item, W, H, sample) {
    return W + 'x' + H + '|' + sample + '|' + (item.rev || 0);
  }

  function cacheGrid(itemId, key, data, w, h) {
    if (gridCache.size >= MAX_CACHE) {
      // 简单 LRU：删掉最早的一个
      var first = gridCache.keys().next();
      if (!first.done) gridCache.delete(first.value);
    }
    gridCache.delete(itemId);
    gridCache.set(itemId, { key: key, data: data, w: w, h: h });
  }

  function getGrid(itemId, key) {
    var e = gridCache.get(itemId);
    if (e && e.key === key) {
      // 命中后移到末尾（LRU）
      gridCache.delete(itemId);
      gridCache.set(itemId, e);
      return e;
    }
    return null;
  }

  function dropCache(itemId) {
    gridCache.delete(itemId);
  }

  function clearCache() {
    gridCache.clear();
  }

  /**
   * 根据参数与源图尺寸计算输出网格宽高
   * maxGrid 是可调的分辨率上限，超出时等比收敛（不改变宽高比）
   */
  function computeGrid(srcW, srcH, p) {
    var W, H;
    var cap = Math.max(16, Math.min(4096, p.maxGrid || 1024));

    if (p.sizeMode === 'block') {
      var bs = Math.max(1, p.blockSize || 16);
      W = Math.max(1, Math.round(srcW / bs));
      H = Math.max(1, Math.round(srcH / bs));
    } else if (p.sizeMode === 'fixed') {
      // 固定宽高：两个值都显式指定（允许非等比像素块）
      W = Math.max(1, p.width | 0);
      H = Math.max(1, p.height | 0);
    } else { // width：只给宽度，高度按比例推导或自由
      W = Math.max(1, p.width | 0);
      H = p.lockRatio
        ? Math.max(1, Math.round(W * srcH / srcW))
        : Math.max(1, p.height | 0);
    }

    /* 上限保护：等比收敛，避免把图压扁 */
    if (W > cap || H > cap) {
      var k = Math.min(cap / W, cap / H);
      W = Math.max(1, Math.round(W * k));
      H = Math.max(1, Math.round(H * k));
    }
    return { width: W, height: H };
  }

  /**
   * 主流程：源图 + 参数 → {grid 数据, palette, W, H}
   * @param {object} item  列表项（含 id / rev / src）
   * @param {object} params
   * @param {boolean} useCache
   */
  function run(item, params, useCache) {
    var t0 = (performance && performance.now) ? performance.now() : Date.now();
    var g = computeGrid(item.srcW, item.srcH, params);
    var W = g.width, H = g.height;
    var key = gridKey(item, W, H, params.sample);

    var entry = useCache !== false ? getGrid(item.id, key) : null;
    var gridData, tResample = 0;

    if (entry) {
      gridData = entry.data;
      W = entry.w; H = entry.h;
    } else {
      var t1 = now();
      var res = PX.resample(item.bitmap, W, H, params.sample);
      gridData = res.data;
      W = res.width; H = res.height;
      tResample = now() - t1;
      if (useCache !== false) cacheGrid(item.id, key, gridData, W, H);
    }

    // B 级：复制一份再调整（保护缓存）
    var work = new Uint8ClampedArray(gridData);

    var alphaTh = params.alphaMode === 'binary' || params.alphaMode === 'flatten'
      ? params.alphaThreshold : 1;

    PX.applyAdjust(work, params);

    var palette = PX.palette.resolvePalette(work, params, alphaTh);

    var res2 = PX.dither.run(work, W, H, palette, {
      algorithm: params.dither,
      strength: (params.ditherAmount || 0) / 100,
      serpentine: params.serpentine,
      distance: params.distance,
      alphaMode: params.alphaMode,
      alphaThreshold: params.alphaThreshold,
      bgColor: params.bgColor
    });

    var tAll = now() - t0;
    return {
      data: res2.data,
      palette: res2.palette,
      width: W,
      height: H,
      colorCount: res2.palette ? res2.palette.length : countColors(res2.data),
      timing: { resample: tResample, total: tAll }
    };
  }

  function countColors(data) {
    var set = new Set();
    for (var i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue;
      set.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
      if (set.size > 4096) return 4096;
    }
    return set.size;
  }

  function now() {
    return (typeof performance !== 'undefined' && performance.now)
      ? performance.now() : Date.now();
  }

  PX.pipeline = {
    run: run,
    computeGrid: computeGrid,
    dropCache: dropCache,
    clearCache: clearCache,
    now: now
  };
})(window.PX = window.PX || {});

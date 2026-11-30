/* ===========================================================
   core/editor.js — 像素级编辑器（数据层）

   设计原则：
     · 只在「网格分辨率」上编辑，不碰放大后的画布 —— 快且无损
     · 用覆盖层（overlay）而不是直接改管线结果：
       覆盖层每像素带 alpha，0 表示透出下层，255 表示被编辑过
       这样调色板/抖动参数变化时，编辑过的像素依然保留
     · 撤销用「逐笔差异」而不是整张快照 ——
       2048×2048 快照一次 16MB，存 30 步就 480MB，不可接受
   =========================================================== */
(function (PX) {
  'use strict';

  var MAX_HISTORY = 50;

  /**
   * 创建/获取某条目的编辑层
   * @param {object} item
   * @param {number} w
   * @param {number} h
   */
  function ensureLayer(item, w, h) {
    if (item.editLayer && item.editLayer.width === w && item.editLayer.height === h) {
      return item.editLayer;
    }
    item.editLayer = {
      width: w,
      height: h,
      data: new Uint8ClampedArray(w * h * 4),   // 全 0，alpha=0 表示未编辑
      history: [],
      redo: [],
      stroke: null
    };
    return item.editLayer;
  }

  function hasEdits(item) {
    return !!(item && item.editLayer && countEdited(item.editLayer) > 0);
  }

  function countEdited(layer) {
    var n = 0;
    var d = layer.data;
    for (var i = 3; i < d.length; i += 4) {
      if (d[i] !== 0) n++;
    }
    return n;
  }

  /* ---------------- 合成 ---------------- */

  /**
   * 把编辑层合成到管线结果上，返回新的 RGBA
   * @param {Uint8ClampedArray} base  管线输出
   * @param {object} layer
   */
  function composite(base, layer) {
    if (!layer) return base;
    if (layer.width * layer.height * 4 !== base.length) return base;

    var out = new Uint8ClampedArray(base);
    var ed = layer.data;
    for (var i = 0; i < out.length; i += 4) {
      var ea = ed[i + 3];
      if (ea === 0) continue;                 // 未编辑，透出下层
      if (ea === 255) {                       // 完全覆盖（含透明橡皮）
        out[i] = ed[i]; out[i + 1] = ed[i + 1];
        out[i + 2] = ed[i + 2]; out[i + 3] = ed[i + 3];
      } else {                                // 半透明混合
        var a = ea / 255, na = 1 - a;
        // 预乘混合，避免透明边缘发黑
        var oa = out[i + 3] / 255;
        var ra = a + oa * na;
        if (ra <= 0) {
          out[i] = out[i + 1] = out[i + 2] = out[i + 3] = 0;
        } else {
          out[i] = (ed[i] * a + out[i] * oa * na) / ra;
          out[i + 1] = (ed[i + 1] * a + out[i + 1] * oa * na) / ra;
          out[i + 2] = (ed[i + 2] * a + out[i + 2] * oa * na) / ra;
          out[i + 3] = ra * 255;
        }
      }
    }
    return out;
  }

  /* ---------------- 绘制 ---------------- */

  /**
   * 开始一笔
   * @param {object} item
   * @param {number} w
   * @param {number} h
   * @param {object} tool { mode:'pencil'|'eraser'|'picker', color:[r,g,b], size:1..8 }
   */
  function beginStroke(item, w, h, tool) {
    var layer = ensureLayer(item, w, h);
    layer.stroke = {
      mode: tool.mode,
      color: tool.color ? tool.color.slice() : [0, 0, 0],
      size: Math.max(1, tool.size | 0),
      changes: [],          // [{i, before:[r,g,b,a], after:[r,g,b,a]}]
      touched: Object.create(null)
    };
    return layer;
  }

  /** 在网格坐标 (x,y) 落笔 */
  function paintAt(item, x, y) {
    var layer = item && item.editLayer;
    if (!layer || !layer.stroke) return null;

    var st = layer.stroke;
    if (st.mode === 'picker') {
      return { pick: true, x: x, y: y };
    }

    var w = layer.width, h = layer.height;
    var d = layer.data;
    var size = st.size;
    var half = Math.floor(size / 2);
    var erase = st.mode === 'eraser';
    var col = st.color;

    var x0 = Math.max(0, x - half), x1 = Math.min(w - 1, x - half + size - 1);
    var y0 = Math.max(0, y - half), y1 = Math.min(h - 1, y - half + size - 1);

    for (var yy = y0; yy <= y1; yy++) {
      for (var xx = x0; xx <= x1; xx++) {
        var pi = yy * w + xx;
        if (st.touched[pi]) continue;
        st.touched[pi] = 1;

        var o = pi << 2;
        var before = [d[o], d[o + 1], d[o + 2], d[o + 3]];
        if (erase) {
          d[o] = 0; d[o + 1] = 0; d[o + 2] = 0; d[o + 3] = 255;
        } else {
          d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = 255;
        }
        st.changes.push({
          i: pi,
          before: before,
          after: [d[o], d[o + 1], d[o + 2], d[o + 3]]
        });
      }
    }
    return { changed: true };
  }

  /** 两点之间补点，避免鼠标移动快时断线 */
  function paintLine(item, x0, y0, x1, y1) {
    var dx = x1 - x0, dy = y1 - y0;
    var steps = Math.max(Math.abs(dx), Math.abs(dy));
    if (steps === 0) return paintAt(item, x1, y1);
    for (var i = 0; i <= steps; i++) {
      var t = steps === 0 ? 0 : i / steps;
      paintAt(item, Math.round(x0 + dx * t), Math.round(y0 + dy * t));
    }
    return { changed: true };
  }

  /** 结束一笔，压入历史 */
  function endStroke(item) {
    var layer = item && item.editLayer;
    if (!layer || !layer.stroke) return;
    var st = layer.stroke;
    layer.stroke = null;

    if (!st.changes.length) return;

    layer.history.push({
      mode: st.mode,
      changes: st.changes
    });
    if (layer.history.length > MAX_HISTORY) layer.history.shift();
    layer.redo.length = 0;
  }

  /* ---------------- 撤销 / 重做 ---------------- */

  function undo(item) {
    var layer = item && item.editLayer;
    if (!layer || !layer.history.length) return false;
    var rec = layer.history.pop();
    var d = layer.data;
    for (var i = rec.changes.length - 1; i >= 0; i--) {
      var c = rec.changes[i];
      var o = c.i << 2;
      d[o] = c.before[0]; d[o + 1] = c.before[1];
      d[o + 2] = c.before[2]; d[o + 3] = c.before[3];
    }
    layer.redo.push(rec);
    return true;
  }

  function redo(item) {
    var layer = item && item.editLayer;
    if (!layer || !layer.redo.length) return false;
    var rec = layer.redo.pop();
    var d = layer.data;
    for (var i = 0; i < rec.changes.length; i++) {
      var c = rec.changes[i];
      var o = c.i << 2;
      d[o] = c.after[0]; d[o + 1] = c.after[1];
      d[o + 2] = c.after[2]; d[o + 3] = c.after[3];
    }
    layer.history.push(rec);
    return true;
  }

  function canUndo(item) {
    return !!(item && item.editLayer && item.editLayer.history.length);
  }
  function canRedo(item) {
    return !!(item && item.editLayer && item.editLayer.redo.length);
  }

  /** 清空全部编辑 */
  function clearEdits(item) {
    if (!item || !item.editLayer) return;
    var l = item.editLayer;
    l.data.fill(0);
    l.history.length = 0;
    l.redo.length = 0;
    l.stroke = null;
  }

  /** 用给定颜色填满整层（油漆桶/整体替换） */
  function fillAll(item, w, h, color) {
    var layer = ensureLayer(item, w, h);
    var d = layer.data;
    var changes = [];
    for (var pi = 0; pi < w * h; pi++) {
      var o = pi << 2;
      changes.push({ i: pi, before: [d[o], d[o + 1], d[o + 2], d[o + 3]],
        after: [color[0], color[1], color[2], 255] });
      d[o] = color[0]; d[o + 1] = color[1];
      d[o + 2] = color[2]; d[o + 3] = 255;
    }
    layer.history.push({ mode: 'fill', changes: changes });
    if (layer.history.length > MAX_HISTORY) layer.history.shift();
    layer.redo.length = 0;
  }

  /** 取某网格坐标的颜色 */
  function pickColor(composed, w, h, x, y) {
    if (x < 0 || y < 0 || x >= w || y >= h) return null;
    var o = ((y * w) + x) << 2;
    return [composed[o], composed[o + 1], composed[o + 2], composed[o + 3]];
  }

  PX.editor = {
    ensureLayer: ensureLayer,
    hasEdits: hasEdits,
    countEdited: countEdited,
    composite: composite,
    beginStroke: beginStroke,
    paintAt: paintAt,
    paintLine: paintLine,
    endStroke: endStroke,
    undo: undo,
    redo: redo,
    canUndo: canUndo,
    canRedo: canRedo,
    clearEdits: clearEdits,
    fillAll: fillAll,
    pickColor: pickColor,
    MAX_HISTORY: MAX_HISTORY
  };
})(window.PX = window.PX || {});

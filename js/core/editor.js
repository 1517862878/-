/* ===========================================================
   core/editor.js — 像素级编辑器（数据层）

   v3.00 结构升级：支持多图层

   层级关系：
       item.edit = {
         width, height,
         layers: [ {id, name, visible, opacity, data, locked} ],
         active: 索引,
         history: [...],   // 操作栈（可回跳）
         redo: [...]
       }

   数据存储：
       每个图层独立一份 Uint8ClampedArray RGBA 覆盖层，
       alpha=0 表示该像素「未编辑」，合成时透出下层。
       这样调色板/抖动参数变化后，手工改过的像素依然保留。

   历史用一个可回跳的栈（不是简单撤销/重做）：
       每一项记录 {label, changes:[{layerId, i, before, after}]}
       支持跳到任意位置，面板可列出全部操作。
   =========================================================== */
(function (PX) {
  'use strict';

  var MAX_HISTORY = 60;

  /* ---------------- 初始化 ---------------- */

  function ensureEdit(item, w, h) {
    if (item.edit && item.edit.width === w && item.edit.height === h) {
      return item.edit;
    }
    item.edit = {
      width: w,
      height: h,
      layers: [makeLayer('layer1', '图层 1', w, h)],
      active: 0,
      history: [],
      redo: [],
      stroke: null,
      seq: 1
    };
    return item.edit;
  }

  function makeLayer(id, name, w, h) {
    return {
      id: id,
      name: name,
      visible: true,
      opacity: 1,
      locked: false,
      data: new Uint8ClampedArray(w * h * 4)
    };
  }

  function activeLayer(item) {
    var e = item && item.edit;
    if (!e) return null;
    return e.layers[e.active] || null;
  }

  function layerById(item, id) {
    var e = item && item.edit;
    if (!e) return null;
    for (var i = 0; i < e.layers.length; i++) {
      if (e.layers[i].id === id) return e.layers[i];
    }
    return null;
  }

  /* ---------------- 图层操作 ---------------- */

  function addLayer(item, name) {
    var e = item && item.edit;
    if (!e) return null;
    e.seq++;
    var l = makeLayer('layer' + e.seq, name || ('图层 ' + e.seq), e.width, e.height);
    e.layers.push(l);
    e.active = e.layers.length - 1;
    /* 图层增删不进入绘制历史，但记一条便于显示 */
    return l;
  }

  function removeLayer(item, index) {
    var e = item && item.edit;
    if (!e || e.layers.length <= 1) return false;
    if (index === undefined) index = e.active;
    e.layers.splice(index, 1);
    if (e.active >= e.layers.length) e.active = e.layers.length - 1;
    return true;
  }

  function duplicateLayer(item, index) {
    var e = item && item.edit;
    if (!e) return null;
    if (index === undefined) index = e.active;
    var src = e.layers[index];
    if (!src) return null;
    e.seq++;
    var copy = makeLayer('layer' + e.seq, src.name + ' 副本', e.width, e.height);
    copy.data.set(src.data);
    copy.opacity = src.opacity;
    copy.visible = src.visible;
    e.layers.splice(index + 1, 0, copy);
    e.active = index + 1;
    return copy;
  }

  function moveLayer(item, from, to) {
    var e = item && item.edit;
    if (!e) return false;
    if (from < 0 || from >= e.layers.length) return false;
    to = Math.max(0, Math.min(e.layers.length - 1, to));
    if (from === to) return false;
    var l = e.layers.splice(from, 1)[0];
    e.layers.splice(to, 0, l);
    e.active = to;
    return true;
  }

  function setLayerVisible(item, index, v) {
    var l = item && item.edit && item.edit.layers[index];
    if (l) l.visible = !!v;
  }

  function setLayerOpacity(item, index, v) {
    var l = item && item.edit && item.edit.layers[index];
    if (l) l.opacity = Math.max(0, Math.min(1, v));
  }

  function setLayerLocked(item, index, v) {
    var l = item && item.edit && item.edit.layers[index];
    if (l) l.locked = !!v;
  }

  /** 把所有可见图层压平成一份 RGBA */
  function flatten(item) {
    var e = item && item.edit;
    if (!e) return null;
    var out = new Uint8ClampedArray(e.width * e.height * 4);
    for (var li = 0; li < e.layers.length; li++) {
      var l = e.layers[li];
      if (!l.visible || l.opacity <= 0) continue;
      blendInto(out, l.data, l.opacity);
    }
    return out;
  }

  /** 预乘 alpha 混合，避免半透明边缘发黑 */
  function blendInto(dst, src, layerOpacity) {
    var full = layerOpacity >= 1;
    for (var i = 0; i < dst.length; i += 4) {
      var rawA = src[i + 3];
      if (rawA === 0) continue;

      /* 完全不透明的图层且不透明度 100%：直接覆盖，避免无谓的混合误差 */
      if (full && rawA === 255) {
        dst[i] = src[i];
        dst[i + 1] = src[i + 1];
        dst[i + 2] = src[i + 2];
        dst[i + 3] = 255;
        continue;
      }

      var sa = rawA / 255 * layerOpacity;
      if (sa <= 0) continue;
      var da = dst[i + 3] / 255;
      var ra = sa + da * (1 - sa);
      if (ra <= 0) {
        dst[i] = dst[i + 1] = dst[i + 2] = dst[i + 3] = 0;
        continue;
      }
      var inv = da * (1 - sa);
      dst[i] = Math.round((src[i] * sa + dst[i] * inv) / ra);
      dst[i + 1] = Math.round((src[i + 1] * sa + dst[i + 1] * inv) / ra);
      dst[i + 2] = Math.round((src[i + 2] * sa + dst[i + 2] * inv) / ra);
      dst[i + 3] = Math.round(ra * 255);
    }
  }

  function countEdited(item) {
    var e = item && item.edit;
    if (!e) return 0;
    var n = 0;
    for (var li = 0; li < e.layers.length; li++) {
      var d = e.layers[li].data;
      for (var i = 3; i < d.length; i += 4) if (d[i] !== 0) n++;
    }
    return n;
  }

  function hasEdits(item) {
    return countEdited(item) > 0;
  }

  /* ---------------- 绘制 ---------------- */

  /**
   * @param {object} tool {
   *   mode: 'pencil'|'eraser'|'picker'|'fill',
   *   color:[r,g,b], size:1..16,
   *   symmetry: 'none'|'h'|'v'|'both',
   *   tolerance: 0..255   （仅 fill 使用）
   * }
   */
  function beginStroke(item, w, h, tool) {
    var e = ensureEdit(item, w, h);
    var l = activeLayer(item);
    if (!l || l.locked) return null;

    e.stroke = {
      mode: tool.mode,
      color: tool.color ? tool.color.slice() : [0, 0, 0],
      size: Math.max(1, tool.size | 0),
      symmetry: tool.symmetry || 'none',
      tolerance: tool.tolerance === undefined ? 0 : tool.tolerance,
      layerId: l.id,
      changes: [],
      touched: Object.create(null)
    };
    return e;
  }

  /** 对称点展开 */
  function symmetryPoints(x, y, w, h, mode) {
    var pts = [[x, y]];
    if (mode === 'h' || mode === 'both') pts.push([w - 1 - x, y]);
    if (mode === 'v' || mode === 'both') pts.push([x, h - 1 - y]);
    if (mode === 'both') pts.push([w - 1 - x, h - 1 - y]);
    /* 去重（中轴上的点） */
    var seen = Object.create(null);
    return pts.filter(function (p) {
      var k = p[0] + ',' + p[1];
      if (seen[k]) return false;
      seen[k] = 1;
      return true;
    });
  }

  function paintAt(item, x, y) {
    var e = item && item.edit;
    if (!e || !e.stroke) return null;
    var st = e.stroke;
    if (st.mode === 'picker') return { pick: true, x: x, y: y };

    var layer = layerById(item, st.layerId);
    if (!layer) return null;

    var w = e.width, h = e.height;
    var d = layer.data;
    var size = st.size;
    var half = Math.floor(size / 2);
    var erase = st.mode === 'eraser';
    var col = st.color;

    var pts = symmetryPoints(x, y, w, h, st.symmetry);

    for (var pi = 0; pi < pts.length; pi++) {
      var px = pts[pi][0], py = pts[pi][1];
      var x0 = Math.max(0, px - half), x1 = Math.min(w - 1, px - half + size - 1);
      var y0 = Math.max(0, py - half), y1 = Math.min(h - 1, py - half + size - 1);

      for (var yy = y0; yy <= y1; yy++) {
        for (var xx = x0; xx <= x1; xx++) {
          var idx = yy * w + xx;
          if (st.touched[idx]) continue;
          st.touched[idx] = 1;

          var o = idx << 2;
          var before = [d[o], d[o + 1], d[o + 2], d[o + 3]];
          if (erase) {
            d[o] = 0; d[o + 1] = 0; d[o + 2] = 0; d[o + 3] = 255;
          } else {
            d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = 255;
          }
          st.changes.push({
            layerId: st.layerId, i: idx,
            before: before, after: [d[o], d[o + 1], d[o + 2], d[o + 3]]
          });
        }
      }
    }
    return { changed: true };
  }

  function paintLine(item, x0, y0, x1, y1) {
    var dx = x1 - x0, dy = y1 - y0;
    var steps = Math.max(Math.abs(dx), Math.abs(dy));
    if (steps === 0) return paintAt(item, x1, y1);
    for (var i = 0; i <= steps; i++) {
      var t = i / steps;
      paintAt(item, Math.round(x0 + dx * t), Math.round(y0 + dy * t));
    }
    return { changed: true };
  }

  /**
   * 油漆桶：从种子点做 4 邻域泛洪
   * 判断依据是「合成后的可见颜色」与种子色的差异 <= 容差
   */
  function floodFill(item, w, h, x, y, color, tolerance, composed) {
    var e = ensureEdit(item, w, h);
    var layer = activeLayer(item);
    if (!layer || layer.locked) return 0;

    var src = composed || flatten(item) || new Uint8ClampedArray(w * h * 4);
    var d = layer.data;
    var seedO = ((y * w) + x) << 2;
    var seed = [src[seedO], src[seedO + 1], src[seedO + 2], src[seedO + 3]];
    var tol = Math.max(0, tolerance | 0);
    var tol2 = tol * tol * 3;
    var changes = [];
    var visited = new Uint8Array(w * h);

    function same(o) {
      if (src[o + 3] === 0 && seed[3] === 0) return true;
      var dr = src[o] - seed[0], dg = src[o + 1] - seed[1], db = src[o + 2] - seed[2];
      var da = src[o + 3] - seed[3];
      return dr * dr + dg * dg + db * db + da * da <= tol2;
    }

    var stack = [y * w + x];
    var guard = 0;
    var limit = w * h * 4;

    while (stack.length && guard++ < limit) {
      var pi = stack.pop();
      if (visited[pi]) continue;
      visited[pi] = 1;

      var o = pi << 2;
      if (!same(o)) continue;

      var before = [d[o], d[o + 1], d[o + 2], d[o + 3]];
      d[o] = color[0]; d[o + 1] = color[1]; d[o + 2] = color[2]; d[o + 3] = 255;
      changes.push({
        layerId: layer.id, i: pi,
        before: before, after: [d[o], d[o + 1], d[o + 2], d[o + 3]]
      });

      var px = pi % w, py = (pi / w) | 0;
      if (px > 0) stack.push(pi - 1);
      if (px < w - 1) stack.push(pi + 1);
      if (py > 0) stack.push(pi - w);
      if (py < h - 1) stack.push(pi + w);
    }

    if (changes.length) pushHistory(item, { label: '油漆桶', changes: changes });
    return changes.length;
  }

  function endStroke(item) {
    var e = item && item.edit;
    if (!e || !e.stroke) return;
    var st = e.stroke;
    e.stroke = null;
    if (!st.changes.length) return;

    var label = st.mode === 'eraser' ? '橡皮'
      : st.mode === 'fill' ? '油漆桶' : '画笔';
    pushHistory(item, { label: label, changes: st.changes });
  }

  function pushHistory(item, rec) {
    var e = item && item.edit;
    if (!e) return;
    rec.time = Date.now();
    e.history.push(rec);
    if (e.history.length > MAX_HISTORY) e.history.shift();
    e.redo.length = 0;
  }

  /* ---------------- 历史（可回跳） ---------------- */

  function applyChange(item, c, dir) {
    var layer = layerById(item, c.layerId);
    if (!layer) return;
    var d = layer.data;
    var o = c.i << 2;
    var v = dir > 0 ? c.after : c.before;
    d[o] = v[0]; d[o + 1] = v[1]; d[o + 2] = v[2]; d[o + 3] = v[3];
  }

  function undo(item) {
    var e = item && item.edit;
    if (!e || !e.history.length) return false;
    var rec = e.history.pop();
    for (var i = rec.changes.length - 1; i >= 0; i--) applyChange(item, rec.changes[i], -1);
    e.redo.push(rec);
    return true;
  }

  function redo(item) {
    var e = item && item.edit;
    if (!e || !e.redo.length) return false;
    var rec = e.redo.pop();
    for (var i = 0; i < rec.changes.length; i++) applyChange(item, rec.changes[i], 1);
    e.history.push(rec);
    return true;
  }

  function canUndo(item) { return !!(item && item.edit && item.edit.history.length); }
  function canRedo(item) { return !!(item && item.edit && item.edit.redo.length); }

  /** 跳到历史中的第 index 项之后的状态（0 = 全撤销） */
  function gotoHistory(item, index) {
    var e = item && item.edit;
    if (!e) return false;

    var total = e.history.length + e.redo.length;
    index = Math.max(0, Math.min(total, index));

    /* 把所有记录按时间正序收集 */
    var all = e.history.slice();
    /* redo 是栈：栈顶是最靠后的一条，因此倒序拼回 */
    for (var i = e.redo.length - 1; i >= 0; i--) all.push(e.redo[i]);

    /* 先全部撤销 */
    for (var k = e.history.length - 1; k >= 0; k--) {
      var rec = e.history[k];
      for (var m = rec.changes.length - 1; m >= 0; m--) applyChange(item, rec.changes[m], -1);
    }

    /* 再重做前 index 条 */
    e.history.length = 0;
    e.redo.length = 0;
    for (var n = 0; n < index; n++) {
      var r = all[n];
      if (!r) break;
      for (var p = 0; p < r.changes.length; p++) applyChange(item, r.changes[p], 1);
      e.history.push(r);
    }
    /* 剩余放回 redo，保持栈顶为最靠后 */
    for (var q = all.length - 1; q >= index; q--) {
      e.redo.push(all[q]);
    }
    return true;
  }

  /** 历史列表（供面板显示） */
  function historyList(item) {
    var e = item && item.edit;
    if (!e) return [];
    return e.history.map(function (r, i) {
      return {
        index: i + 1,
        label: r.label,
        count: r.changes.length,
        time: r.time
      };
    });
  }

  /* ---------------- 其他 ---------------- */

  function clearEdits(item) {
    var e = item && item.edit;
    if (!e) return;
    for (var i = 0; i < e.layers.length; i++) e.layers[i].data.fill(0);
    e.history.length = 0;
    e.redo.length = 0;
    e.stroke = null;
  }

  function fillAll(item, w, h, color) {
    var e = ensureEdit(item, w, h);
    var layer = activeLayer(item);
    if (!layer || layer.locked) return;
    var d = layer.data;
    var changes = [];
    for (var pi = 0; pi < w * h; pi++) {
      var o = pi << 2;
      changes.push({
        layerId: layer.id, i: pi,
        before: [d[o], d[o + 1], d[o + 2], d[o + 3]],
        after: [color[0], color[1], color[2], 255]
      });
      d[o] = color[0]; d[o + 1] = color[1];
      d[o + 2] = color[2]; d[o + 3] = 255;
    }
    pushHistory(item, { label: '填充整层', changes: changes });
  }

  function pickColor(composed, w, h, x, y) {
    if (x < 0 || y < 0 || x >= w || y >= h) return null;
    var o = ((y * w) + x) << 2;
    return [composed[o], composed[o + 1], composed[o + 2], composed[o + 3]];
  }

  /** 合成到管线结果上 */
  function composite(base, item) {
    var flat = flatten(item);
    if (!flat) return base;
    var out = new Uint8ClampedArray(base);
    blendInto(out, flat, 1);
    return out;
  }

  PX.editor = {
    ensureEdit: ensureEdit,
    activeLayer: activeLayer,
    layerById: layerById,
    addLayer: addLayer,
    removeLayer: removeLayer,
    duplicateLayer: duplicateLayer,
    moveLayer: moveLayer,
    setLayerVisible: setLayerVisible,
    setLayerOpacity: setLayerOpacity,
    setLayerLocked: setLayerLocked,
    flatten: flatten,
    blendInto: blendInto,
    countEdited: countEdited,
    hasEdits: hasEdits,
    beginStroke: beginStroke,
    paintAt: paintAt,
    paintLine: paintLine,
    endStroke: endStroke,
    floodFill: floodFill,
    undo: undo,
    redo: redo,
    canUndo: canUndo,
    canRedo: canRedo,
    gotoHistory: gotoHistory,
    historyList: historyList,
    clearEdits: clearEdits,
    fillAll: fillAll,
    pickColor: pickColor,
    composite: composite,
    symmetryPoints: symmetryPoints,
    MAX_HISTORY: MAX_HISTORY
  };
})(window.PX = window.PX || {});

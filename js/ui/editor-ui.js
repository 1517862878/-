/* ===========================================================
   js/ui/editor-ui.js — 编辑器交互

   工具：画笔 / 橡皮 / 油漆桶 / 取色
   对称：无 / 水平 / 垂直 / 四向
   历史：撤销 / 重做 / 回跳
   =========================================================== */
(function (PX) {
  'use strict';

  var tool = 'none';
  var symmetry = 'none';
  var drawing = false;
  var lastPos = null;
  var gridW = 0, gridH = 0;
  var composedRef = null;
  var canvas = null;
  var onChange = null;

  function init(opts) {
    canvas = document.getElementById('cv-result');
    onChange = (opts && opts.onChange) || function () {};

    /* 工具 */
    var chips = document.getElementById('tool-chips');
    if (chips) {
      chips.addEventListener('click', function (e) {
        var b = e.target.closest('[data-tool]');
        if (!b) return;
        setTool(b.getAttribute('data-tool'));
      });
    }

    /* 对称 */
    var symBox = document.getElementById('sym-chips');
    if (symBox) {
      symBox.addEventListener('click', function (e) {
        var b = e.target.closest('[data-sym]');
        if (!b) return;
        symmetry = b.getAttribute('data-sym');
        PX.params.set({ symmetry: symmetry }, true);
        Array.prototype.forEach.call(symBox.querySelectorAll('[data-sym]'), function (x) {
          x.classList.toggle('on', x === b);
        });
        if (symmetry !== 'none') PX.toast('对称绘制：' + b.textContent);
      });
      /* 初始状态 */
      Array.prototype.forEach.call(symBox.querySelectorAll('[data-sym]'), function (x) {
        x.classList.toggle('on', x.getAttribute('data-sym') === symmetry);
      });
    }

    /* 笔刷大小 */
    var bs = document.querySelector('[data-p="brushSize"]');
    if (bs) {
      bs.addEventListener('input', function () {
        var v = Math.max(1, parseInt(bs.value, 10) || 1);
        PX.params.set({ brushSize: v });
        syncOut('brushSize', v);
      });
    }
    var bsn = document.querySelector('[data-pnum="brushSize"]');
    if (bsn) {
      bsn.addEventListener('change', function () {
        var v = Math.max(1, Math.min(16, parseInt(bsn.value, 10) || 1));
        bsn.value = v;
        PX.params.set({ brushSize: v });
        if (bs) bs.value = v;
        syncOut('brushSize', v);
      });
    }

    /* 画笔颜色 */
    var bc = document.querySelector('[data-p="brushColor"]');
    if (bc) {
      var syncColor = function () {
        PX.params.set({ brushColor: bc.value });
        var hex = document.getElementById('brush-color-hex');
        if (hex) hex.textContent = bc.value.toUpperCase();
      };
      bc.addEventListener('change', syncColor);
      bc.addEventListener('input', syncColor);
      var init = PX.params.get().brushColor || '#000000';
      bc.value = init;
      var hexEl = document.getElementById('brush-color-hex');
      if (hexEl) hexEl.textContent = init.toUpperCase();
    }

    /* 撤销/重做/清除 */
    var u = document.getElementById('btn-undo');
    var r = document.getElementById('btn-redo');
    var c = document.getElementById('btn-clear-edit');
    if (u) u.addEventListener('click', doUndo);
    if (r) r.addEventListener('click', doRedo);
    if (c) c.addEventListener('click', function () {
      var it = PX.app && PX.app.currentItem();
      if (!it || !PX.editor.hasEdits(it)) { PX.toast('没有可清除的编辑'); return; }
      PX.editor.clearEdits(it);
      refreshCount();
      renderHistory();
      onChange(true);
      PX.toast('已清除全部编辑');
    });

    /* 画布事件 */
    if (canvas) {
      canvas.addEventListener('mousedown', onDown);
      canvas.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      canvas.addEventListener('mouseleave', function () { lastPos = null; });

      canvas.addEventListener('touchstart', function (e) {
        if (tool === 'none') return;
        e.preventDefault();
        var t = e.touches[0];
        onDown({ clientX: t.clientX, clientY: t.clientY, target: canvas, preventDefault: function () {} });
      }, { passive: false });
      canvas.addEventListener('touchmove', function (e) {
        if (tool === 'none' || !drawing) return;
        e.preventDefault();
        var t = e.touches[0];
        onMove({ clientX: t.clientX, clientY: t.clientY });
      }, { passive: false });
      canvas.addEventListener('touchend', function () { onUp(); });
    }

    /* 快捷键 */
    document.addEventListener('keydown', function (e) {
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      var k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) doRedo(); else doUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); doRedo(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (k === 'b') setTool('pencil');
      else if (k === 'e') setTool('eraser');
      else if (k === 'g') setTool('fill');
      else if (k === 'i') setTool('picker');
      else if (k === 'v' || k === 'Escape') setTool('none');
      else if (k === 'x') toggleSymmetry();
    });
  }

  function toggleSymmetry() {
    var order = ['none', 'h', 'v', 'both'];
    var i = order.indexOf(symmetry);
    symmetry = order[(i + 1) % order.length];
    PX.params.set({ symmetry: symmetry }, true);
    var box = document.getElementById('sym-chips');
    if (box) {
      Array.prototype.forEach.call(box.querySelectorAll('[data-sym]'), function (x) {
        x.classList.toggle('on', x.getAttribute('data-sym') === symmetry);
      });
    }
    PX.toast('对称：' + ({ none: '关闭', h: '水平', v: '垂直', both: '四向' })[symmetry]);
  }

  function syncOut(key, v) {
    var out = document.querySelector('[data-out="' + key + '"]');
    if (out) out.textContent = v;
    var num = document.querySelector('[data-pnum="' + key + '"]');
    if (num && document.activeElement !== num) num.value = v;
  }

  function setTool(t) {
    tool = t;
    var chips = document.getElementById('tool-chips');
    if (chips) {
      Array.prototype.forEach.call(chips.querySelectorAll('[data-tool]'), function (b) {
        b.classList.toggle('on', b.getAttribute('data-tool') === t);
      });
    }
    if (canvas) canvas.style.cursor = t === 'none' ? 'default' : 'crosshair';
    PX.params.set({ editTool: t }, true);
    if (t !== 'none') {
      PX.toast(({ pencil: '画笔', eraser: '橡皮', fill: '油漆桶', picker: '取色' }[t] || t)
        + '：在画布上操作');
    }
  }

  /* ---------------- 坐标 ---------------- */

  function toGrid(e) {
    var rect = canvas.getBoundingClientRect();
    var x = e.clientX - rect.left;
    var y = e.clientY - rect.top;
    var gx = Math.floor(x / rect.width * gridW);
    var gy = Math.floor(y / rect.height * gridH);
    return {
      x: Math.max(0, Math.min(gridW - 1, gx)),
      y: Math.max(0, Math.min(gridH - 1, gy)),
      inside: x >= 0 && y >= 0 && x < rect.width && y < rect.height
    };
  }

  /* ---------------- 事件 ---------------- */

  function onDown(e) {
    if (tool === 'none') return;
    var it = PX.app && PX.app.currentItem();
    if (!it || !it.bitmap) return;

    var p = toGrid(e);
    if (!p.inside) return;

    if (tool === 'picker') {
      var col = PX.editor.pickColor(composedRef, gridW, gridH, p.x, p.y);
      if (col) {
        var hex = PX.color.rgbToHex(col[0], col[1], col[2]);
        var bc = document.querySelector('[data-p="brushColor"]');
        if (bc) bc.value = hex;
        PX.params.set({ brushColor: hex });
        var hexEl = document.getElementById('brush-color-hex');
        if (hexEl) hexEl.textContent = hex.toUpperCase();
        PX.toast('已取色 ' + hex.toUpperCase());
        setTool('pencil');
      }
      return;
    }

    if (e.preventDefault) e.preventDefault();

    /* 油漆桶是单击操作，不需要 stroke */
    if (tool === 'fill') {
      PX.editor.ensureEdit(it, gridW, gridH);
      var n = PX.editor.floodFill(it, gridW, gridH, p.x, p.y,
        PX.color.hexToRgb(PX.params.get().brushColor || '#000000'),
        PX.params.get().fillTolerance || 0,
        composedRef);
      if (n > 0) {
        refreshCount();
        renderHistory();
        onChange(true);
        PX.toast('填充了 ' + n + ' 个像素');
      } else {
        PX.toast('该区域已经是这个颜色', 'err');
      }
      return;
    }

    drawing = true;
    lastPos = p;

    PX.editor.beginStroke(it, gridW, gridH, {
      mode: tool,
      color: PX.color.hexToRgb(PX.params.get().brushColor || '#000000'),
      size: PX.params.get().brushSize || 1,
      symmetry: symmetry
    });
    PX.editor.paintAt(it, p.x, p.y);
    onChange(true);
  }

  function onMove(e) {
    if (!drawing) return;
    var it = PX.app && PX.app.currentItem();
    if (!it) return;
    var p = toGrid(e);
    if (!p.inside) return;
    if (lastPos && (lastPos.x !== p.x || lastPos.y !== p.y)) {
      PX.editor.paintLine(it, lastPos.x, lastPos.y, p.x, p.y);
      lastPos = p;
      onChange(true);
    }
  }

  function onUp() {
    if (!drawing) return;
    drawing = false;
    lastPos = null;
    var it = PX.app && PX.app.currentItem();
    if (it) {
      PX.editor.endStroke(it);
      refreshCount();
      renderHistory();
    }
  }

  /* ---------------- 历史 ---------------- */

  function doUndo() {
    var it = PX.app && PX.app.currentItem();
    if (!it || !PX.editor.canUndo(it)) { PX.toast('没有可撤销的操作'); return; }
    PX.editor.undo(it);
    refreshCount();
    renderHistory();
    onChange(true);
  }

  function doRedo() {
    var it = PX.app && PX.app.currentItem();
    if (!it || !PX.editor.canRedo(it)) { PX.toast('没有可重做的操作'); return; }
    PX.editor.redo(it);
    refreshCount();
    renderHistory();
    onChange(true);
  }

  function refreshCount() {
    var it = PX.app && PX.app.currentItem();
    var el = document.getElementById('edit-count');
    if (!el) return;
    if (!it || !PX.editor.hasEdits(it)) {
      el.textContent = '未编辑';
      el.style.color = '';
      return;
    }
    var n = PX.editor.countEdited(it);
    var layers = it.edit ? it.edit.layers.length : 1;
    el.textContent = '已编辑 ' + n + ' 个像素 · ' + layers + ' 个图层';
    el.style.color = 'var(--accent)';
  }

  function renderHistory() {
    var box = document.getElementById('history-list');
    if (!box) return;
    var it = PX.app && PX.app.currentItem();
    if (!it || !it.edit) {
      box.innerHTML = '<div class="hint tiny">还没有操作</div>';
      return;
    }
    var list = PX.editor.historyList(it);
    if (!list.length) {
      box.innerHTML = '<div class="hint tiny">还没有操作</div>';
      return;
    }
    var cur = it.edit.history.length;
    var html = '<div class="history-item" data-hist="0">'
      + '<span class="hist-dot"></span><span>初始状态</span></div>';
    for (var i = 0; i < list.length; i++) {
      var h = list[i];
      var active = h.index === cur ? ' active' : '';
      var dim = h.index > cur ? ' dim' : '';
      html += '<div class="history-item' + active + dim + '" data-hist="' + h.index + '">'
        + '<span class="hist-dot"></span>'
        + '<span class="hist-label">' + esc(h.label) + '</span>'
        + '<span class="hist-count">' + h.count + ' px</span>'
        + '</div>';
    }
    box.innerHTML = html;

    if (!box._bound) {
      box._bound = true;
      box.addEventListener('click', function (e) {
        var row = e.target.closest('[data-hist]');
        if (!row) return;
        var it2 = PX.app && PX.app.currentItem();
        if (!it2 || !it2.edit) return;
        PX.editor.gotoHistory(it2, parseInt(row.getAttribute('data-hist'), 10));
        refreshCount();
        renderHistory();
        onChange(true);
      });
    }
  }

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function syncGrid(grid) {
    gridW = grid.width;
    gridH = grid.height;
    composedRef = grid.data;
    refreshCount();
    renderHistory();
  }

  PX.editorUI = {
    init: init,
    setTool: setTool,
    getTool: function () { return tool; },
    getSymmetry: function () { return symmetry; },
    syncGrid: syncGrid,
    refreshCount: refreshCount,
    renderHistory: renderHistory
  };
})(window.PX = window.PX || {});

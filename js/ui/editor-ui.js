/* ===========================================================
   js/ui/editor-ui.js — 编辑器交互

   把预览画布的鼠标事件换算成网格坐标，
   再交给 PX.editor 落笔。撤销/重做/取色都在这里处理。
   =========================================================== */
(function (PX) {
  'use strict';

  var tool = 'none';          // none | pencil | eraser | picker
  var brushSize = 1;
  var brushColor = [0, 0, 0];
  var drawing = false;
  var lastPos = null;
  var gridW = 0, gridH = 0;
  var composedRef = null;     // 最近一次合成结果，用于取色
  var canvas = null;
  var onChange = null;

  function init(opts) {
    canvas = document.getElementById('cv-result');
    gridLayer = document.getElementById('cv-grid');
    onChange = (opts && opts.onChange) || function () {};

    /* 工具按钮 */
    var chips = document.getElementById('tool-chips');
    if (chips) {
      chips.addEventListener('click', function (e) {
        var b = e.target.closest('[data-tool]');
        if (!b) return;
        setTool(b.getAttribute('data-tool'));
      });
    }

    /* 笔刷大小 */
    var bs = document.querySelector('[data-p="brushSize"]');
    if (bs) {
      var syncBs = function () {
        brushSize = Math.max(1, parseInt(bs.value, 10) || 1);
        var out = document.querySelector('[data-out="brushSize"]');
        if (out) out.textContent = brushSize;
        var num = document.querySelector('[data-pnum="brushSize"]');
        if (num && document.activeElement !== num) num.value = brushSize;
      };
      bs.addEventListener('input', function () { PX.params.set({ brushSize: +bs.value }); syncBs(); });
      syncBs();
    }
    var bsn = document.querySelector('[data-pnum="brushSize"]');
    if (bsn) {
      bsn.addEventListener('change', function () {
        var v = Math.max(1, Math.min(16, parseInt(bsn.value, 10) || 1));
        bsn.value = v;
        PX.params.set({ brushSize: v });
        if (bs) bs.value = v;
        brushSize = v;
        var out = document.querySelector('[data-out="brushSize"]');
        if (out) out.textContent = v;
      });
    }

    /* 画笔颜色 */
    var bc = document.querySelector('[data-p="brushColor"]');
    if (bc) {
      var syncColor = function () {
        brushColor = PX.color.hexToRgb(bc.value);
        PX.params.set({ brushColor: bc.value });
        var hex = document.getElementById('brush-color-hex');
        if (hex) hex.textContent = bc.value.toUpperCase();
      };
      bc.addEventListener('change', syncColor);
      bc.addEventListener('input', syncColor);
      bc.value = (PX.params.get().brushColor || '#000000');
      brushColor = PX.color.hexToRgb(bc.value);
      var hexEl = document.getElementById('brush-color-hex');
      if (hexEl) hexEl.textContent = bc.value.toUpperCase();
    }

    /* 撤销 / 重做 / 清除 */
    var undoBtn = document.getElementById('btn-undo');
    var redoBtn = document.getElementById('btn-redo');
    var clearBtn = document.getElementById('btn-clear-edit');
    if (undoBtn) undoBtn.addEventListener('click', function () { doUndo(); });
    if (redoBtn) redoBtn.addEventListener('click', function () { doRedo(); });
    if (clearBtn) clearBtn.addEventListener('click', function () {
      var it = PX.app && PX.app.currentItem();
      if (!it || !PX.editor.hasEdits(it)) { PX.toast('没有可清除的编辑'); return; }
      PX.editor.clearEdits(it);
      refreshCount();
      onChange();
      PX.toast('已清除全部编辑');
    });

    /* 画布事件 */
    if (canvas) {
      canvas.addEventListener('mousedown', onDown);
      canvas.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      canvas.addEventListener('mouseleave', function () { lastPos = null; });
      /* 触控 */
      canvas.addEventListener('touchstart', function (e) {
        if (tool === 'none') return;
        e.preventDefault();
        var t = e.touches[0];
        onDown({ offsetX: t.clientX, offsetY: t.clientY, _touch: true, target: canvas });
      }, { passive: false });
      canvas.addEventListener('touchmove', function (e) {
        if (tool === 'none' || !drawing) return;
        e.preventDefault();
        var t = e.touches[0];
        onMove({ offsetX: t.clientX, offsetY: t.clientY, _touch: true, target: canvas });
      }, { passive: false });
      canvas.addEventListener('touchend', function () { onUp(); });
    }

    /* 快捷键：B 画笔 / E 橡皮 / I 取色 / Ctrl+Z / Ctrl+Shift+Z */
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
      else if (k === 'i') setTool('picker');
      else if (k === 'v' || k === 'Escape') setTool('none');
    });
  }

  var gridLayer = null;

  function setTool(t) {
    tool = t;
    var chips = document.getElementById('tool-chips');
    if (chips) {
      Array.prototype.forEach.call(chips.querySelectorAll('[data-tool]'), function (b) {
        b.classList.toggle('on', b.getAttribute('data-tool') === t);
      });
    }
    if (canvas) {
      canvas.style.cursor = t === 'none' ? 'default'
        : t === 'picker' ? 'crosshair'
          : 'crosshair';
    }
    PX.params.set({ editTool: t }, true);
    if (t !== 'none') PX.toast(toolName(t) + '：在画布上按住拖动');
  }

  function toolName(t) {
    return { pencil: '画笔', eraser: '橡皮', picker: '取色' }[t] || t;
  }

  function getTool() { return tool; }

  /* ---------------- 坐标换算 ---------------- */

  function toGrid(e) {
    var rect = canvas.getBoundingClientRect();
    var x = (e.clientX !== undefined ? e.clientX : e.offsetX) - rect.left;
    var y = (e.clientY !== undefined ? e.clientY : e.offsetY) - rect.top;
    var gx = Math.floor(x / rect.width * gridW);
    var gy = Math.floor(y / rect.height * gridH);
    return {
      x: Math.max(0, Math.min(gridW - 1, gx)),
      y: Math.max(0, Math.min(gridH - 1, gy)),
      inside: x >= 0 && y >= 0 && x < rect.width && y < rect.height
    };
  }

  /* ---------------- 鼠标事件 ---------------- */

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
        if (bc) { bc.value = hex; }
        brushColor = [col[0], col[1], col[2]];
        PX.params.set({ brushColor: hex });
        var hexEl = document.getElementById('brush-color-hex');
        if (hexEl) hexEl.textContent = hex.toUpperCase();
        PX.toast('已取色 ' + hex.toUpperCase() + '，已切回画笔');
        setTool('pencil');
      }
      return;
    }

    e.preventDefault();
    drawing = true;
    lastPos = p;

    PX.editor.beginStroke(it, gridW, gridH, {
      mode: tool, color: brushColor, size: brushSize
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
    }
  }

  /* ---------------- 撤销/重做 ---------------- */

  function doUndo() {
    var it = PX.app && PX.app.currentItem();
    if (!it || !PX.editor.canUndo(it)) { PX.toast('没有可撤销的操作'); return; }
    PX.editor.undo(it);
    refreshCount();
    onChange(true);
  }

  function doRedo() {
    var it = PX.app && PX.app.currentItem();
    if (!it || !PX.editor.canRedo(it)) { PX.toast('没有可重做的操作'); return; }
    PX.editor.redo(it);
    refreshCount();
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
    var n = PX.editor.countEdited(it.editLayer);
    el.textContent = '已编辑 ' + n + ' 个像素';
    el.style.color = 'var(--accent)';
  }

  /** 每次渲染后调用，同步网格尺寸与取色基准 */
  function syncGrid(grid) {
    gridW = grid.width;
    gridH = grid.height;
    composedRef = grid.data;
    refreshCount();
  }

  PX.editorUI = {
    init: init,
    setTool: setTool,
    getTool: getTool,
    syncGrid: syncGrid,
    refreshCount: refreshCount
  };
})(window.PX = window.PX || {});

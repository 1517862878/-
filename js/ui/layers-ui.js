/* ===========================================================
   js/ui/layers-ui.js — 图层面板

   显示图层列表，支持新建/复制/删除/上移下移/
   显隐/锁定/不透明度，点击切换当前编辑层。
   =========================================================== */
(function (PX) {
  'use strict';

  var onChange = null;

  function init(opts) {
    onChange = (opts && opts.onChange) || function () {};

    var box = document.getElementById('layer-list');
    if (!box) return;

    box.addEventListener('click', function (e) {
      var it = PX.app && PX.app.currentItem();
      if (!it || !it.edit) return;
      var row = e.target.closest('[data-layer-idx]');
      if (!row) return;
      var idx = parseInt(row.getAttribute('data-layer-idx'), 10);

      /* 点眼睛 / 锁 / 名称分别处理 */
      if (e.target.closest('[data-act="vis"]')) {
        var l = it.edit.layers[idx];
        PX.editor.setLayerVisible(it, idx, !l.visible);
        render();
        onChange();
        return;
      }
      if (e.target.closest('[data-act="lock"]')) {
        var l2 = it.edit.layers[idx];
        PX.editor.setLayerLocked(it, idx, !l2.locked);
        render();
        return;
      }
      it.edit.active = idx;
      render();
      onChange();
    });

    /* 不透明度滑杆（事件委托） */
    box.addEventListener('input', function (e) {
      var s = e.target.closest('[data-layer-opacity]');
      if (!s) return;
      var it = PX.app && PX.app.currentItem();
      if (!it || !it.edit) return;
      var idx = parseInt(s.getAttribute('data-layer-opacity'), 10);
      PX.editor.setLayerOpacity(it, idx, parseFloat(s.value) / 100);
      var lbl = s.parentNode.querySelector('.layer-op-val');
      if (lbl) lbl.textContent = s.value + '%';
      onChange();
    });

    document.getElementById('btn-layer-add').addEventListener('click', function () {
      var it = ensureEditForCurrent();
      if (!it) return;
      PX.editor.addLayer(it);
      render();
      onChange();
    });

    document.getElementById('btn-layer-dup').addEventListener('click', function () {
      var it = PX.app && PX.app.currentItem();
      if (!it || !it.edit) { PX.toast('还没有图层', 'err'); return; }
      PX.editor.duplicateLayer(it);
      render();
      onChange();
    });

    document.getElementById('btn-layer-del').addEventListener('click', function () {
      var it = PX.app && PX.app.currentItem();
      if (!it || !it.edit) return;
      if (it.edit.layers.length <= 1) {
        PX.toast('至少要保留一个图层', 'err');
        return;
      }
      PX.editor.removeLayer(it);
      render();
      onChange();
    });

    var upBtn = document.getElementById('btn-layer-up');
    var downBtn = document.getElementById('btn-layer-down');
    if (upBtn) upBtn.addEventListener('click', function () {
      var it = PX.app && PX.app.currentItem();
      if (!it || !it.edit) return;
      PX.editor.moveLayer(it, it.edit.active, it.edit.active + 1);
      render();
      onChange();
    });
    if (downBtn) downBtn.addEventListener('click', function () {
      var it = PX.app && PX.app.currentItem();
      if (!it || !it.edit) return;
      PX.editor.moveLayer(it, it.edit.active, it.edit.active - 1);
      render();
      onChange();
    });
  }

  function ensureEditForCurrent() {
    var it = PX.app && PX.app.currentItem();
    if (!it) { PX.toast('请先选择一张图片', 'err'); return null; }
    var last = PX.app.lastGrid && PX.app.lastGrid();
    if (!last) { PX.toast('等待预览完成', 'err'); return null; }
    PX.editor.ensureEdit(it, last.width, last.height);
    return it;
  }

  function render() {
    var box = document.getElementById('layer-list');
    if (!box) return;
    var it = PX.app && PX.app.currentItem();
    if (!it || !it.edit) {
      box.innerHTML = '<div class="hint tiny" style="padding:8px">还没有图层<br>用一次画笔或点「＋」创建</div>';
      return;
    }
    var e = it.edit;
    var html = '';
    /* 从上层到下层显示（数组尾部是上层） */
    for (var i = e.layers.length - 1; i >= 0; i--) {
      var l = e.layers[i];
      var active = i === e.active ? ' active' : '';
      html += '<div class="layer-row' + active + '" data-layer-idx="' + i + '">'
        + '<button class="layer-btn' + (l.visible ? ' on' : '') + '" data-act="vis" '
        + 'title="' + (l.visible ? '隐藏' : '显示') + '">'
        + (l.visible ? '◉' : '○') + '</button>'
        + '<button class="layer-btn' + (l.locked ? ' on warn' : '') + '" data-act="lock" '
        + 'title="' + (l.locked ? '解锁' : '锁定') + '">'
        + (l.locked ? '🔒' : '🔓') + '</button>'
        + '<span class="layer-name">' + esc(l.name) + '</span>'
        + '<span class="layer-op">'
        + '<input type="range" min="0" max="100" value="'
        + Math.round(l.opacity * 100) + '" data-layer-opacity="' + i + '" />'
        + '<b class="layer-op-val">' + Math.round(l.opacity * 100) + '%</b>'
        + '</span>'
        + '</div>';
    }
    box.innerHTML = html;
  }

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  PX.layersUI = { init: init, render: render };
})(window.PX = window.PX || {});

/* ===========================================================
   js/ui/transform-ui.js — 裁剪、变换、调色板导入导出的交互
   =========================================================== */
(function (PX) {
  'use strict';

  var cropOverlay = null;
  var dragging = null;

  function init() {
    initRotate();
    initCrop();
    initPalette();
    initBgRemove();
  }

  /* ---------------- 旋转 ---------------- */
  function initRotate() {
    var box = document.getElementById('rot-chips');
    if (!box) return;

    box.addEventListener('click', function (e) {
      var b = e.target.closest('[data-rot]');
      if (!b) return;
      var r = parseInt(b.getAttribute('data-rot'), 10) | 0;
      PX.params.set({ rotate: r });
      syncRotate();
      trigger();
    });

    syncRotate();
  }

  function syncRotate() {
    var box = document.getElementById('rot-chips');
    if (!box) return;
    var cur = PX.params.get().rotate | 0;
    Array.prototype.forEach.call(box.querySelectorAll('[data-rot]'), function (b) {
      b.classList.toggle('on', parseInt(b.getAttribute('data-rot'), 10) === cur);
    });
  }

  /* ---------------- 裁剪 ---------------- */

  function initCrop() {
    var btn = document.getElementById('btn-crop');
    var reset = document.getElementById('btn-crop-reset');
    if (btn) btn.addEventListener('click', openCrop);
    if (reset) reset.addEventListener('click', function () {
      PX.params.set({ crop: { x0: 0, y0: 0, x1: 1, y1: 1 } });
      trigger();
      PX.toast('裁剪已重置');
    });
  }

  function openCrop() {
    var item = PX.app && PX.app.currentItem();
    if (!item || !item.bitmap) { PX.toast('请先选择一张图片', 'err'); return; }

    var bmp = item.bitmap;
    var sw = bmp.width || bmp.naturalWidth;
    var sh = bmp.height || bmp.naturalHeight;

    /* 预览用的缩略画布 */
    var maxSide = 520;
    var k = Math.min(1, maxSide / Math.max(sw, sh));
    var dw = Math.max(1, Math.round(sw * k));
    var dh = Math.max(1, Math.round(sh * k));

    var cv = document.createElement('canvas');
    cv.width = dw;
    cv.height = dh;
    var ctx = cv.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, sw, sh, 0, 0, dw, dh);

    var crop = PX.transform.normalizeCrop(PX.params.get().crop);

    var ov = document.createElement('div');
    ov.className = 'announce-overlay show';
    ov.innerHTML =
      '<div class="announce-card" style="max-width:620px">' +
      '  <div class="announce-head">' +
      '    <h3>裁剪图片</h3>' +
      '    <button class="announce-x" data-close="1">×</button>' +
      '  </div>' +
      '  <div class="announce-body">' +
      '    <p class="hint tiny">拖动四条边调整裁剪范围。裁剪按比例保存，切换图片时仍然适用。</p>' +
      '    <div class="crop-wrap" id="crop-wrap">' +
      '      <div class="crop-stage" id="crop-stage" style="width:' + dw + 'px;height:' + dh + 'px">' +
      '      </div>' +
      '    </div>' +
      '    <div class="crop-info" id="crop-info"></div>' +
      '  </div>' +
      '  <div class="announce-foot">' +
      '    <span class="hint tiny">' + sw + ' × ' + sh + '</span>' +
      '    <div class="announce-actions">' +
      '      <button class="btn tiny" id="crop-full">全选</button>' +
      '      <button class="btn tiny" id="crop-cancel">取消</button>' +
      '      <button class="btn tiny primary" id="crop-ok">应用</button>' +
      '    </div>' +
      '  </div>' +
      '</div>';

    document.body.appendChild(ov);
    setTimeout(function () { ov.classList.add('in'); }, 10);

    var stage = ov.querySelector('#crop-stage');
    stage.appendChild(cv);

    /* 遮罩 + 选框 */
    var shadeTop = mkDiv('crop-shade');
    var shadeBot = mkDiv('crop-shade');
    var shadeLeft = mkDiv('crop-shade');
    var shadeRight = mkDiv('crop-shade');
    var rect = mkDiv('crop-rect');
    [shadeTop, shadeBot, shadeLeft, shadeRight, rect].forEach(function (el) {
      stage.appendChild(el);
    });

    var handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map(function (pos) {
      var h = mkDiv('crop-handle h-' + pos);
      h.setAttribute('data-h', pos);
      stage.appendChild(h);
      return h;
    });

    function draw() {
      var c = crop;
      var x = c.x0 * dw, y = c.y0 * dh;
      var w = (c.x1 - c.x0) * dw, h = (c.y1 - c.y0) * dh;

      rect.style.left = x + 'px';
      rect.style.top = y + 'px';
      rect.style.width = Math.max(1, w) + 'px';
      rect.style.height = Math.max(1, h) + 'px';

      shadeTop.style.cssText = 'left:0;top:0;width:' + dw + 'px;height:' + y + 'px';
      shadeBot.style.cssText = 'left:0;top:' + (y + h) + 'px;width:' + dw +
        'px;height:' + Math.max(0, dh - y - h) + 'px';
      shadeLeft.style.cssText = 'left:0;top:' + y + 'px;width:' + x +
        'px;height:' + h + 'px';
      shadeRight.style.cssText = 'left:' + (x + w) + 'px;top:' + y +
        'px;width:' + Math.max(0, dw - x - w) + 'px;height:' + h + 'px';

      handles.forEach(function (hd) {
        var pos = hd.getAttribute('data-h');
        var cx = x + (pos.includes('w') ? 0 : pos.includes('e') ? w : w / 2);
        var cy = y + (pos.includes('n') ? 0 : pos.includes('s') ? h : h / 2);
        hd.style.left = cx + 'px';
        hd.style.top = cy + 'px';
      });

      var info = ov.querySelector('#crop-info');
      if (info) {
        var pw = Math.round((c.x1 - c.x0) * sw);
        var ph = Math.round((c.y1 - c.y0) * sh);
        info.textContent = '裁剪后：' + pw + ' × ' + ph + ' px' +
          '（' + Math.round((c.x1 - c.x0) * 100) + '% × ' +
          Math.round((c.y1 - c.y0) * 100) + '%）';
      }
    }

    draw();

    /* 拖动 */
    function onPointerDown(e) {
      var h = e.target.closest('[data-h]');
      if (h) {
        dragging = { type: 'handle', pos: h.getAttribute('data-h') };
      } else if (e.target.closest('#crop-rect')) {
        dragging = { type: 'move', startX: e.clientX, startY: e.clientY,
          orig: { x0: crop.x0, y0: crop.y0, x1: crop.x1, y1: crop.y1 } };
      } else {
        return;
      }
      e.preventDefault();
      document.addEventListener('mousemove', onPointerMove);
      document.addEventListener('mouseup', onPointerUp);
    }

    function onPointerMove(e) {
      if (!dragging) return;
      var r = stage.getBoundingClientRect();
      var nx = (e.clientX - r.left) / dw;
      var ny = (e.clientY - r.top) / dh;
      nx = Math.max(0, Math.min(1, nx));
      ny = Math.max(0, Math.min(1, ny));

      if (dragging.type === 'move') {
        var dx = (e.clientX - dragging.startX) / dw;
        var dy = (e.clientY - dragging.startY) / dh;
        var o = dragging.orig;
        var w = o.x1 - o.x0, h = o.y1 - o.y0;
        var x0 = Math.max(0, Math.min(1 - w, o.x0 + dx));
        var y0 = Math.max(0, Math.min(1 - h, o.y0 + dy));
        crop = { x0: x0, y0: y0, x1: x0 + w, y1: y0 + h };
      } else {
        var p = dragging.pos;
        if (p.includes('n')) crop.y0 = Math.min(ny, crop.y1 - 0.02);
        if (p.includes('s')) crop.y1 = Math.max(ny, crop.y0 + 0.02);
        if (p.includes('w')) crop.x0 = Math.min(nx, crop.x1 - 0.02);
        if (p.includes('e')) crop.x1 = Math.max(nx, crop.x0 + 0.02);
      }
      draw();
    }

    function onPointerUp() {
      dragging = null;
      document.removeEventListener('mousemove', onPointerMove);
      document.removeEventListener('mouseup', onPointerUp);
    }

    stage.addEventListener('mousedown', onPointerDown);

    /* 按钮 */
    ov.querySelector('#crop-ok').addEventListener('click', function () {
      PX.params.set({ crop: crop });
      close(ov);
      trigger();
      PX.toast('裁剪已应用');
    });
    ov.querySelector('#crop-cancel').addEventListener('click', function () { close(ov); });
    ov.querySelector('[data-close]').addEventListener('click', function () { close(ov); });
    ov.querySelector('#crop-full').addEventListener('click', function () {
      crop = { x0: 0, y0: 0, x1: 1, y1: 1 };
      draw();
    });
    ov.addEventListener('click', function (e) {
      if (e.target === ov) close(ov);
    });
  }

  function mkDiv(cls) {
    var d = document.createElement('div');
    d.className = cls;
    return d;
  }

  function close(ov) {
    ov.classList.remove('in');
    setTimeout(function () {
      if (ov.parentNode) ov.parentNode.removeChild(ov);
    }, 160);
  }

  /* ---------------- 调色板 ---------------- */

  function initPalette() {
    var imp = document.getElementById('btn-pal-import');
    var exp = document.getElementById('btn-pal-export');
    var fromImg = document.getElementById('btn-pal-from-image');

    if (imp) imp.addEventListener('click', importPalette);
    if (exp) exp.addEventListener('click', exportPalette);
    if (fromImg) fromImg.addEventListener('click', extractFromImage);

    renderCustom();
  }

  function importPalette() {
    var input = document.createElement('input');
    input.type = 'file';
    input.accept = '.hex,.gpl,.pal,.txt,text/plain';
    input.addEventListener('change', function () {
      var f = input.files && input.files[0];
      if (!f) return;
      PX.readTextFile(f).then(function (text) {
        var colors = PX.palette.parsePaletteText(text);
        if (!colors.length) { PX.toast('没有解析到颜色', 'err'); return; }
        PX.params.set({ paletteMode: 'custom', customPalette: colors });
        PX.params.syncAll();
        renderCustom();
        trigger();
        PX.toast('已导入 ' + colors.length + ' 种颜色', 'ok');
      }).catch(function (e) {
        PX.toast('读取失败：' + e.message, 'err');
      });
    });
    input.click();
  }

  function exportPalette() {
    var colors = PX.params.get().customPalette;
    if (!colors || !colors.length) {
      PX.toast('当前没有自定义调色板', 'err');
      return;
    }
    var hex = PX.palette.paletteToHex(colors);
    var blob = new Blob([hex], { type: 'text/plain' });
    PX.saveBlob(blob, '调色板_' + colors.length + '色.hex');

    var gpl = PX.palette.paletteToGPL(colors, 'pixelizer');
    var blob2 = new Blob([gpl], { type: 'text/plain' });
    PX.saveBlob(blob2, '调色板_' + colors.length + '色.gpl');
    PX.toast('已导出 HEX 与 GPL 两份', 'ok');
  }

  function extractFromImage() {
    var item = PX.app && PX.app.currentItem();
    if (!item || !item.bitmap) { PX.toast('请先选择一张图片', 'err'); return; }

    var p = PX.params.get();
    var grid = PX.pipeline.run(item, Object.assign({}, p, { paletteMode: 'auto' }), true);
    /* 用网格数据的自动提取结果作为自定义板 */
    var colors = PX.palette.medianCut(
      sampleToPixels(grid.data), Math.max(2, Math.min(64, p.colors || 16)));
    colors = PX.palette.dedupe(colors);
    PX.params.set({ paletteMode: 'custom', customPalette: colors });
    PX.params.syncAll();
    renderCustom();
    trigger();
    PX.toast('已从图片提取 ' + colors.length + ' 色', 'ok');
  }

  function sampleToPixels(data) {
    var out = [];
    var step = Math.max(1, Math.floor((data.length >> 2) / 16384));
    for (var i = 0; i < (data.length >> 2); i += step) {
      var o = i << 2;
      if (data[o + 3] < 8) continue;
      out.push([data[o], data[o + 1], data[o + 2]]);
    }
    return out;
  }

  function renderCustom() {
    var box = document.getElementById('custom-swatch-box');
    var cnt = document.getElementById('custom-count');
    var colors = PX.params.get().customPalette || [];
    if (cnt) cnt.textContent = colors.length + ' 色';
    if (!box) return;
    if (!colors.length) {
      box.innerHTML = '<span class="hint tiny">还没有颜色，点「导入」或「从当前图片提取」</span>';
      return;
    }
    box.innerHTML = colors.map(function (c) {
      var hex = PX.color.rgbToHex(c[0], c[1], c[2]);
      return '<i style="background:' + hex + '" title="' + hex + '"></i>';
    }).join('');
  }

  /* ---------------- 背景移除 ---------------- */

  function initBgRemove() {
    var cb = document.querySelector('[data-p="bgRemove"]');
    if (!cb) return;
    cb.addEventListener('change', function () {
      PX.params.set({ bgRemove: cb.checked });
      trigger();
    });
  }

  function trigger() {
    if (PX.app && PX.app.scheduleRender) PX.app.scheduleRender(true);
  }

  PX.transformUI = {
    init: init,
    renderCustomPalette: renderCustom,
    syncRotate: syncRotate
  };
})(window.PX = window.PX || {});

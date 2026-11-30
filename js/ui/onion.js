/* ===========================================================
   ui/onion.js — 洋葱皮对比

   把原图以半透明叠加在像素结果上，
   用一个滑块控制混合比例，直观看出像素化丢失了哪些细节。
   =========================================================== */
(function (PX) {
  'use strict';

  var overlay = null;
  var overlayCtx = null;
  var ratio = 0.5;
  var enabled = false;
  var srcCanvas = null;

  function init() {
    overlay = document.getElementById('cv-onion');
    if (!overlay) return;
    overlayCtx = overlay.getContext('2d');

    var slider = document.getElementById('onion-ratio');
    if (slider) {
      slider.addEventListener('input', function () {
        ratio = parseFloat(slider.value) / 100;
        var out = document.getElementById('onion-ratio-val');
        if (out) out.textContent = Math.round(ratio * 100) + '%';
        draw();
      });
    }

    var cb = document.getElementById('chk-onion');
    if (cb) {
      cb.addEventListener('change', function () {
        setEnabled(cb.checked);
      });
    }
  }

  function setEnabled(v) {
    enabled = !!v;
    if (overlay) overlay.style.display = enabled ? 'block' : 'none';
    var panel = document.getElementById('onion-controls');
    if (panel) panel.style.display = enabled ? '' : 'none';
    if (enabled) draw();
  }

  /** 每次渲染后调用，把原图缩到网格尺寸作为叠加素材 */
  function syncSource(item, gridW, gridH) {
    if (!item || !item.bitmap) { srcCanvas = null; return; }
    if (!srcCanvas) srcCanvas = document.createElement('canvas');
    srcCanvas.width = gridW;
    srcCanvas.height = gridH;
    var c = srcCanvas.getContext('2d');
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = 'high';
    /* 注意：原图可能被裁剪/旋转过，这里用管线缓存的网格更容易对齐，
       但为了体现「原图细节」，直接缩原图更直观 */
    c.clearRect(0, 0, gridW, gridH);
    c.drawImage(item.bitmap, 0, 0, gridW, gridH);
    if (enabled) draw();
  }

  function draw() {
    if (!overlay || !overlayCtx || !enabled) return;
    var w = overlay.width, h = overlay.height;
    if (w <= 1 || h <= 1) return;

    overlayCtx.clearRect(0, 0, w, h);
    if (srcCanvas) {
      overlayCtx.globalAlpha = ratio;
      overlayCtx.imageSmoothingEnabled = true;
      overlayCtx.imageSmoothingQuality = 'high';
      overlayCtx.drawImage(srcCanvas, 0, 0, w, h);
      overlayCtx.globalAlpha = 1;
    }
  }

  /** 预览画布尺寸变化时同步叠加层 */
  function resize(w, h) {
    if (!overlay) return;
    if (overlay.width !== w || overlay.height !== h) {
      overlay.width = w;
      overlay.height = h;
    }
    draw();
  }

  PX.onion = {
    init: init,
    setEnabled: setEnabled,
    syncSource: syncSource,
    resize: resize,
    draw: draw,
    isEnabled: function () { return enabled; }
  };
})(window.PX = window.PX || {});

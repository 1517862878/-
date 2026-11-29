/* ===========================================================
   ui/preview.js — 预览
   核心策略：结果画布永远是 1:1 网格尺寸，放大只改 CSS 尺寸
   （image-rendering:pixelated），所以拖滑杆不会重绘大画布。
   网格线用独立叠加 canvas，不污染结果像素。
   =========================================================== */
(function (PX) {
  'use strict';

  var cvRes = null, ctxRes = null;
  var cvSrc = null, ctxSrc = null;
  var cvGrid = null, ctxGrid = null;
  var boxSource = null, boxResult = null;
  var stage = null, emptyEl = null;

  var mode = 'result';   // result | split | source
  var zoom = 'fit';
  var showGrid = false;
  var showChecker = true;
  var lastW = 0, lastH = 0;

  function init() {
    cvRes = document.getElementById('cv-result');
    ctxRes = cvRes.getContext('2d');
    cvSrc = document.getElementById('cv-source');
    ctxSrc = cvSrc.getContext('2d');
    cvGrid = document.getElementById('cv-grid');
    ctxGrid = cvGrid.getContext('2d');
    boxSource = document.getElementById('box-source');
    boxResult = document.getElementById('box-result');
    stage = document.getElementById('stage');
    emptyEl = document.getElementById('stage-empty');

    document.getElementById('view-mode').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      Array.prototype.forEach.call(this.children, function (x) { x.classList.remove('on'); });
      b.classList.add('on');
      mode = b.getAttribute('data-mode');
      applyMode();
    });

    document.getElementById('zoom').addEventListener('change', function () {
      zoom = this.value;
      layout();
    });

    document.getElementById('chk-grid').addEventListener('change', function () {
      showGrid = this.checked;
      drawGrid();
    });

    document.getElementById('chk-checker').addEventListener('change', function () {
      showChecker = this.checked;
      [boxSource, boxResult].forEach(function (b) {
        if (b) b.classList.toggle('no-checker', !showChecker);
      });
    });

    var rz = null;
    window.addEventListener('resize', function () {
      if (rz) clearTimeout(rz);
      rz = setTimeout(layout, 120);
    });
  }

  function applyMode() {
    if (!boxResult) return;
    if (mode === 'source') {
      boxResult.hidden = true;
      boxSource.hidden = false;
    } else if (mode === 'split') {
      boxResult.hidden = false;
      boxSource.hidden = false;
    } else {
      boxResult.hidden = false;
      boxSource.hidden = true;
    }
    layout();
  }

  /** 渲染像素结果（1:1 网格） */
  function render(grid, item) {
    if (emptyEl) emptyEl.hidden = true;

    var W = grid.width, H = grid.height;
    if (cvRes.width !== W || cvRes.height !== H) {
      cvRes.width = W;
      cvRes.height = H;
    }
    var imgData = ctxRes.createImageData(W, H);
    imgData.data.set(grid.data);
    ctxRes.putImageData(imgData, 0, 0);

    lastW = W; lastH = H;

    document.getElementById('preview-name').textContent = item ? item.name : '—';
    layout();
  }

  /** 渲染原图（降到安全尺寸即可） */
  function renderSource(item) {
    if (!item || !item.bitmap) return;
    var bmp = item.bitmap;
    var sw = bmp.width || bmp.naturalWidth || 1;
    var sh = bmp.height || bmp.naturalHeight || 1;
    var maxSide = 1400;
    var k = Math.min(1, maxSide / Math.max(sw, sh));
    var w = Math.max(1, Math.round(sw * k));
    var h = Math.max(1, Math.round(sh * k));

    if (cvSrc.width !== w || cvSrc.height !== h) {
      cvSrc.width = w;
      cvSrc.height = h;
    }
    ctxSrc.clearRect(0, 0, w, h);
    ctxSrc.imageSmoothingEnabled = true;
    ctxSrc.imageSmoothingQuality = 'high';
    ctxSrc.drawImage(bmp, 0, 0, sw, sh, 0, 0, w, h);
    if (!boxSource.hidden) layout();
  }

  function setSourceItem(item) {
    if (item && item.bitmap) renderSource(item);
    else { cvSrc.width = 1; cvSrc.height = 1; }
  }

  function clearPreview() {
    if (emptyEl) emptyEl.hidden = false;
    cvRes.width = 1; cvRes.height = 1;
    cvSrc.width = 1; cvSrc.height = 1;
    cvGrid.width = 1; cvGrid.height = 1;
    document.getElementById('preview-name').textContent = '—';
    ['info-out', 'info-colors', 'info-time'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.textContent = '—';
    });
  }

  /* ---------------- 尺寸布局 ---------------- */
  function layout() {
    if (!cvRes || cvRes.width <= 1) {
      if (boxResult) boxResult.style.display = 'none';
      return;
    }
    boxResult.style.display = '';

    var W = cvRes.width, H = cvRes.height;
    var displayW, displayH;

    var twoUp = (mode === 'split') ? 2 : 1;
    var availW = Math.max(120, stage.clientWidth - 64);
    var availH = Math.max(120, stage.clientHeight - 64);

    if (zoom === 'fit') {
      var fit = Math.min(availW / twoUp / W, availH / H);
      var n = fit >= 1 ? Math.floor(fit) : Math.max(0.02, fit);
      displayW = Math.round(W * n);
      displayH = Math.round(H * n);
    } else {
      var k = parseFloat(zoom) || 1;
      displayW = Math.round(W * k);
      displayH = Math.round(H * k);
    }

    if (displayW < 24) {
      var s = 24 / W;
      displayW = 24;
      displayH = Math.max(8, Math.round(H * s));
    }

    cvRes.style.width = displayW + 'px';
    cvRes.style.height = displayH + 'px';

    // 原图（分屏时）匹配到相同视觉高度
    if (!boxSource.hidden && cvSrc.width > 1) {
      var limH = Math.max(160, availH);
      var limW = Math.max(200, availW / 2);
      var sc = Math.min(limW / cvSrc.width, limH / cvSrc.height, 8);
      cvSrc.style.width = Math.round(cvSrc.width * sc) + 'px';
      cvSrc.style.height = Math.round(cvSrc.height * sc) + 'px';
    }

    updateTag();
    drawGrid();
  }

  function updateTag() {
    var tag = document.getElementById('tag-result');
    if (!tag) return;
    tag.textContent = (zoom === 'fit') ? '结果' : '结果 ' + zoom + '00%';
  }

  /* ---------------- 网格线（独立叠加层） ---------------- */
  function drawGrid() {
    if (!cvGrid) return;
    var W = lastW, H = lastH;

    if (!showGrid || W < 4 || H < 4) {
      cvGrid.width = 1; cvGrid.height = 1;
      cvGrid.style.display = 'none';
      return;
    }

    var dw = parseFloat(cvRes.style.width) || W;
    var dh = parseFloat(cvRes.style.height) || H;
    var cell = dw / W;
    if (cell < 3) {  // 太密看不出，直接不画
      cvGrid.width = 1; cvGrid.height = 1;
      cvGrid.style.display = 'none';
      return;
    }

    cvGrid.style.display = 'block';
    // 用与显示尺寸同级的像素做线，保证 1 设备像素的锐利线
    var gW = Math.round(dw), gH = Math.round(dh);
    if (cvGrid.width !== gW || cvGrid.height !== gH) {
      cvGrid.width = gW;
      cvGrid.height = gH;
    }
    ctxGrid.clearRect(0, 0, gW, gH);

    var step = dw / W;
    ctxGrid.strokeStyle = 'rgba(128,140,160,0.34)';
    ctxGrid.lineWidth = 1;
    ctxGrid.beginPath();
    for (var x = 1; x < W; x++) {
      var px = Math.round(x * step) + 0.5;
      ctxGrid.moveTo(px, 0);
      ctxGrid.lineTo(px, dh);
    }
    for (var y = 1; y < H; y++) {
      var py = Math.round(y * step) + 0.5;
      ctxGrid.moveTo(0, py);
      ctxGrid.lineTo(dw, py);
    }
    ctxGrid.stroke();
  }

  PX.preview = {
    init: init,
    render: render,
    renderSource: renderSource,
    setSourceItem: setSourceItem,
    clear: clearPreview,
    layout: layout,
    redrawGrid: drawGrid
  };
})(window.PX = window.PX || {});

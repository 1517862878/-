/* ===========================================================
   ui/params.js — 参数状态、DOM 绑定、预设
   =========================================================== */
(function (PX) {
  'use strict';

  var DEFAULTS = {
    // 网格
    sizeMode: 'width',
    width: 64,
    height: 64,
    blockSize: 16,
    lockRatio: true,
    maxGrid: 1024,
    sample: 'area',
    // 源图变换
    crop: { x0: 0, y0: 0, x1: 1, y1: 1 },
    rotate: 0,
    flipH: false,
    flipV: false,
    bgRemove: false,
    bgTolerance: 24,
    bgKey: null,
    // 色彩
    brightness: 0,
    contrast: 0,
    saturation: 100,
    hue: 0,
    gamma: 1,
    invert: false,
    // 调色板
    paletteMode: 'auto',
    colors: 16,
    paletteName: 'pico8',
    presetLimit: 0,
    customPalette: null,
    distance: 'weighted',
    // 抖动
    dither: 'fs',
    ditherAmount: 60,
    serpentine: true,
    // 透明
    alphaMode: 'binary',
    alphaThreshold: 128,
    bgColor: '#ffffff',
    // 导出
    scale: 8,
    outSizeMode: 'scale',
    outWidth: 0,
    outHeight: 0,
    format: 'png',
    jpegQuality: 90,
    nameTpl: '{name}_{W}x{H}',
    // 性能
    concurrency: 2,
    // 编辑器
    brushSize: 1,
    brushColor: '#000000',
    editTool: 'none',
    symmetry: 'none',
    fillTolerance: 32,
    // 风格化滤镜
    posterizeLevels: 32,
    noiseAmount: 0,
    noiseMono: true,
    noiseSeed: 12345,
    outlineOn: false,
    outlineStrength: 35,
    outlineColor: '#000000',
    outlineThickness: 1,
    crtOn: false,
    crtSpacing: 2,
    crtStrength: 35,
    crtRgbShift: false
  };

  /* 这些键是复合值或由专用控件管理，不需要 data-p 滑杆 */
  var NO_CONTROL_KEYS = [
    'crop',          // 由裁剪对话框管理
    'customPalette', // 由调色板导入/提取管理
    'bgKey',         // 自动检测，无控件
    'rotate',        // 由旋转按钮管理
    'editTool',      // 由工具按钮管理
    'symmetry',      // 由对称按钮管理
    'noiseSeed'      // 内部固定值
  ];

  var PRESETS = [
    {
      id: 'gb', label: 'Game Boy', desc: '4 色经典掌机绿',
      p: {
        sizeMode: 'width', width: 160, blockSize: 16, lockRatio: true, sample: 'area',
        paletteMode: 'preset', paletteName: 'gameboy4', presetLimit: 0,
        dither: 'fs', ditherAmount: 55, distance: 'weighted',
        brightness: 6, contrast: 8, saturation: 100, gamma: 1,
        scale: 4, format: 'png'
      }
    },
    {
      id: 'nes', label: 'NES 像素', desc: '任天堂红白机风格',
      p: {
        sizeMode: 'width', width: 128, blockSize: 16, lockRatio: true, sample: 'area',
        paletteMode: 'preset', paletteName: 'nes55', presetLimit: 24,
        dither: 'fs', ditherAmount: 40, distance: 'lab',
        brightness: 0, contrast: 6, saturation: 108, gamma: 1,
        scale: 6, format: 'png'
      }
    },
    {
      id: 'pico', label: 'PICO-8', desc: '16 色复古游戏机',
      p: {
        sizeMode: 'width', width: 128, blockSize: 16, lockRatio: true, sample: 'area',
        paletteMode: 'preset', paletteName: 'pico8', presetLimit: 0,
        dither: 'bayer4', ditherAmount: 45, distance: 'lab',
        brightness: 2, contrast: 10, saturation: 112, gamma: 1,
        scale: 4, format: 'png'
      }
    },
    {
      id: 'real', label: '16 色写实', desc: '自动提取 16 色',
      p: {
        sizeMode: 'width', width: 96, blockSize: 16, lockRatio: true, sample: 'area',
        paletteMode: 'auto', colors: 16, distance: 'lab',
        dither: 'atkinson', ditherAmount: 65,
        brightness: 0, contrast: 4, saturation: 100, gamma: 1,
        scale: 8, format: 'png'
      }
    },
    {
      id: 'line', label: '1-bit 线稿', desc: '黑白二值线稿',
      p: {
        sizeMode: 'width', width: 128, blockSize: 16, lockRatio: true, sample: 'area',
        paletteMode: 'binary', distance: 'weighted',
        dither: 'bayer4', ditherAmount: 50,
        brightness: 0, contrast: 25, saturation: 0, gamma: 1,
        scale: 6, format: 'png'
      }
    },
    {
      id: 'hires', label: '高清像素', desc: '32 色高细节',
      p: {
        sizeMode: 'width', width: 256, blockSize: 8, lockRatio: true, sample: 'area',
        paletteMode: 'auto', colors: 32, distance: 'lab',
        dither: 'fs', ditherAmount: 30,
        brightness: 0, contrast: 2, saturation: 104, gamma: 1,
        scale: 3, format: 'png'
      }
    }
  ];

  var state = Object.assign({}, DEFAULTS);
  var onChangeCb = null;

  function get() { return state; }

  function set(patch, silent) {
    var changed = false;
    for (var k in patch) {
      if (Object.prototype.hasOwnProperty.call(patch, k) && state[k] !== patch[k]) {
        state[k] = patch[k];
        changed = true;
      }
    }
    if (changed && !silent) emit();
    return changed;
  }

  function reset() {
    state = Object.assign({}, DEFAULTS);
    syncAll();
    emit();
  }

  function emit() {
    if (onChangeCb) onChangeCb(state);
  }

  function onChange(cb) { onChangeCb = cb; }

  /* ---- DOM 同步 ---------------- */
  var root = null;

  var FLOAT_KEYS = {
    gamma: 1, ditherAmount: 1, alphaThreshold: 1, jpegQuality: 1,
    width: 1, height: 1, blockSize: 1, colors: 1, presetLimit: 1,
    scale: 1, concurrency: 1, brightness: 1, contrast: 1,
    saturation: 1, hue: 1, maxGrid: 1
  };

  /* 数值输入的合法范围（与 HTML 的 min/max 保持一致） */
  var NUM_RANGE = {
    width: [4, 2048],
    height: [4, 2048],
    blockSize: [1, 128]
  };

  /* 快速分辨率预设 */
  var RES_PRESETS = [
    { label: '16', w: 16 }, { label: '32', w: 32 },
    { label: '48', w: 48 }, { label: '64', w: 64 },
    { label: '96', w: 96 }, { label: '128', w: 128 },
    { label: '192', w: 192 }, { label: '256', w: 256 },
    { label: '384', w: 384 }, { label: '512', w: 512 },
    { label: '768', w: 768 }, { label: '1024', w: 1024 }
  ];

  function init(el) {
    root = el;

    Array.prototype.forEach.call(root.querySelectorAll('[data-p]'), function (el2) {
      var key = el2.getAttribute('data-p');
      var type = el2.type;

      applyToControl(el2, key);

      var handler = function () {
        var v;
        if (type === 'checkbox') v = el2.checked;
        else if (type === 'color') v = el2.value;
        else if (FLOAT_KEYS[key]) v = parseFloat(el2.value);
        else v = el2.value;

        if (FLOAT_KEYS[key] && !isFinite(v)) return;

        var patch = {};
        patch[key] = v;
        set(patch);
        refreshDerived();
        refreshVisibility();
        syncNumbers();
      };

      // range / text 用 input 实时响应；select / checkbox / color 用 change
      var evt = (type === 'range' || type === 'text' || el2.tagName === 'INPUT' && !type)
        ? 'input' : 'change';
      el2.addEventListener(evt, handler);
      if (type === 'range') el2.addEventListener('change', handler);
    });

    /* 数字输入框：与滑杆双向同步 */
    Array.prototype.forEach.call(root.querySelectorAll('[data-pnum]'), function (el3) {
      var key = el3.getAttribute('data-pnum');
      el3.value = state[key];

      var commit = function () {
        var r = NUM_RANGE[key] || [0, 9999];
        var v = parseFloat(el3.value);
        if (!isFinite(v)) { el3.value = state[key]; return; }
        v = Math.round(Math.max(r[0], Math.min(r[1], v)));
        el3.value = v;
        var patch = {};
        patch[key] = v;
        set(patch);
        refreshDerived();
        syncNumbers();
      };

      el3.addEventListener('change', commit);
      el3.addEventListener('blur', commit);
      el3.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); commit(); el3.blur(); }
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          var r = NUM_RANGE[key] || [0, 9999];
          var step = e.shiftKey ? 10 : 1;
          var v = (parseFloat(el3.value) || 0) + (e.key === 'ArrowUp' ? step : -step);
          el3.value = Math.max(r[0], Math.min(r[1], v));
          commit();
        }
      });
    });

    initResChips();
    refreshDerived();
    refreshVisibility();
    syncNumbers();
  }

  /** 数字框 ↔ 滑杆双向同步 */
  function syncNumbers() {
    if (!root) return;
    Array.prototype.forEach.call(root.querySelectorAll('[data-pnum]'), function (el) {
      var key = el.getAttribute('data-pnum');
      if (document.activeElement === el) return;   // 正在输入时不打断
      var v = state[key];
      if (String(el.value) !== String(v)) el.value = v;
    });
    /* 同时反向同步滑杆 —— 数字框输入后滑杆必须跟着动 */
    Array.prototype.forEach.call(root.querySelectorAll('[data-p]'), function (el) {
      var key = el.getAttribute('data-p');
      if (el.type !== 'range') return;
      var v = state[key];
      if (v !== undefined && String(el.value) !== String(v)) el.value = v;
    });
    /* 画笔颜色 hex 回显 */
    var hexEl = document.getElementById('brush-color-hex');
    if (hexEl && state.brushColor) hexEl.textContent = String(state.brushColor).toUpperCase();
  }

  /** 快速分辨率按钮 */
  function initResChips() {
    var box = document.getElementById('res-chips');
    if (!box) return;
    box.innerHTML = RES_PRESETS.map(function (r) {
      return '<button type="button" class="chip" data-res="' + r.w + '">' + r.label + '</button>';
    }).join('');

    box.addEventListener('click', function (e) {
      var b = e.target.closest('[data-res]');
      if (!b) return;
      var w = parseInt(b.getAttribute('data-res'), 10);
      var need = Math.max(w, state.height || 0);
      /* 分辨率超过当前上限时自动提升上限，避免点了没反应 */
      var patch = { width: w, sizeMode: 'width' };
      var cap = parseInt(state.maxGrid, 10) || 1024;
      if (need > cap) {
        var opts = [512, 1024, 2048, 4096];
        for (var i = 0; i < opts.length; i++) {
          if (opts[i] >= need) { patch.maxGrid = opts[i]; break; }
        }
      }
      set(patch);
      syncAll();
      emit();
    });
  }

  function applyToControl(el2, key) {
    var type = el2.type;
    if (type === 'checkbox') {
      el2.checked = !!state[key];
    } else if (key === 'height' && state.lockRatio && state.sizeMode !== 'fixed') {
      el2.value = state.height;
    } else {
      el2.value = state[key];
    }
  }

  function syncAll() {
    if (!root) return;
    Array.prototype.forEach.call(root.querySelectorAll('[data-p]'), function (el2) {
      applyToControl(el2, el2.getAttribute('data-p'));
    });
    refreshDerived();
    refreshVisibility();
    syncNumbers();
  }

  /* ---- 数值回显 + 高度自动 ---- */
  function refreshDerived() {
    if (!root) return;
    var out = root.querySelectorAll('[data-out]');
    Array.prototype.forEach.call(out, function (b) {
      var key = b.getAttribute('data-out');
      var v = state[key];
      if (key === 'gamma') b.textContent = Number(v).toFixed(2);
      else if (key === 'height') {
        b.textContent = (state.sizeMode === 'width' && state.lockRatio) ? '自动' : v;
      } else if (key === 'presetLimit') {
        b.textContent = (!v || v === 0) ? '全部' : v;
      } else b.textContent = v;
    });

    // 高度滑杆禁用状态：仅当高度需要自动推导时禁用
    var hEl = root.querySelector('[data-p="height"]');
    if (hEl) {
      var auto = (state.sizeMode === 'width' && state.lockRatio);
      hEl.disabled = auto;
    }
    // 锁定比例时，高度数字框也禁用（高度由宽度推导）
    Array.prototype.forEach.call(root.querySelectorAll('[data-pnum="height"]'), function (el) {
      var isAuto = (state.sizeMode === 'width' && state.lockRatio);
      el.disabled = isAuto;
      el.title = isAuto ? '高度由宽度按比例自动计算' : '';
    });

    // 调色板色块
    renderSwatches();
  }

  /* ---- 依赖可见性 ---- */
  // data-when="token1,token2"：任一 token 成立即显示
  var WHEN_TOKENS = {
    width:  function (s) { return s.sizeMode === 'width' || s.sizeMode === 'fixed'; },
    height: function (s) { return s.sizeMode === 'width' || s.sizeMode === 'fixed'; },
    fixed:  function (s) { return s.sizeMode === 'width' || s.sizeMode === 'fixed'; },
    block:  function (s) { return s.sizeMode === 'block'; },
    auto:   function (s) { return s.paletteMode === 'auto'; },
    preset: function (s) { return s.paletteMode === 'preset'; },
    custom: function (s) { return s.paletteMode === 'custom'; },
    gray:   function (s) { return s.paletteMode === 'gray'; },
    binary: function (s) { return s.alphaMode === 'binary'; },
    flatten:function (s) { return s.alphaMode === 'flatten'; },
    jpeg:   function (s) { return s.format === 'jpeg'; },
    scale:  function (s) { return s.outSizeMode !== 'custom'; },
    bgremove: function (s) { return !!s.bgRemove; },
    filltool: function (s) { return s.editTool === 'fill'; },
    outline: function (s) { return !!s.outlineOn; },
    crt:    function (s) { return !!s.crtOn; }
  };
  function refreshVisibility() {
    if (!root) return;
    Array.prototype.forEach.call(root.querySelectorAll('[data-when]'), function (el2) {
      var tokens = el2.getAttribute('data-when').split(',');
      var show = tokens.some(function (t) {
        var fn = WHEN_TOKENS[t.trim()];
        return fn ? fn(state) : false;
      });
      el2.style.display = show ? '' : 'none';
    });
  }

  function renderSwatches() {
    var box = document.getElementById('swatch-box');
    if (!box) return;
    var def = PX.palettes[state.paletteName];
    if (!def) { box.innerHTML = ''; return; }
    var limit = state.presetLimit || 0;
    var list = limit > 0 ? def.colors.slice(0, limit) : def.colors;
    var html = '';
    for (var i = 0; i < list.length; i++) {
      html += '<i style="background:' + list[i] + '" title="' + list[i] + '"></i>';
    }
    box.innerHTML = html;
  }

  /* ---------------- 预设 ---------------- */
  function applyPreset(id) {
    var found = null;
    for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === id) found = PRESETS[i];
    if (!found) return;
    var merged = Object.assign({}, DEFAULTS, found.p);
    state = merged;
    syncAll();
    emit();
  }

  function toJSON() {
    return JSON.stringify({ app: 'pixelizer', version: 1, params: state }, null, 2);
  }

  function fromJSON(text) {
    var obj = JSON.parse(text);
    var p = obj && obj.params ? obj.params : obj;
    if (!p || typeof p !== 'object') throw new Error('不是有效的参数文件');
    var merged = Object.assign({}, DEFAULTS);
    for (var k in merged) {
      if (Object.prototype.hasOwnProperty.call(p, k)) merged[k] = p[k];
    }
    state = merged;
    syncAll();
    emit();
  }

  PX.params = {
    DEFAULTS: DEFAULTS,
    PRESETS: PRESETS,
    get: get,
    set: set,
    reset: reset,
    init: init,
    syncAll: syncAll,
    onChange: onChange,
    applyPreset: applyPreset,
    toJSON: toJSON,
    fromJSON: fromJSON,
    refreshDerived: refreshDerived,
    renderSwatches: renderSwatches
  };
})(window.PX = window.PX || {});

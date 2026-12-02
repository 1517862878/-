/* ===========================================================
   boot.js — 启动、事件编排、预览调度
   =========================================================== */
(function (PX) {
  'use strict';

  var currentId = null;
  var renderToken = 0;
  var lastRenderInfo = null;
  var lastGridRef = null;

  /* ------------------ 导入 ------------------ */
  var gate = null;

  function addFiles(files) {
    if (!gate) gate = new PX.Queue.Gate(PX.params.get().concurrency || 2);
    var added = 0;
    files.forEach(function (f) {
      // 简单去重：同名同大小已存在则跳过
      var dup = PX.Queue.all().some(function (it) {
        return it.name === f.name && it.size === f.size;
      });
      if (dup) return;
      var item = PX.Queue.add(f);
      added++;
      item.status = 'loading';
      gate.run(function () {
        return PX.decode(f).then(function (dec) {
          // decode 返回 { bitmap, width, height, close } 包装对象，
          // item.bitmap 必须是真正可作为 drawImage 源的图像对象
          item.bitmap = dec.bitmap;
          item.close = dec.close;
          item.srcW = dec.width;
          item.srcH = dec.height;
          item.rev++;
          try {
            item.thumb = PX.thumbnail({ bitmap: dec.bitmap, width: dec.width, height: dec.height }, 96);
          } catch (e) { item.thumb = ''; }
          item.status = 'ready';
          PX.listUI.updateOne(item.id);
          if (currentId === item.id) scheduleRender(true);
          // 第一张图自动选中
          if (currentId === null) select(item.id);
        }).catch(function (err) {
          item.status = 'error';
          item.error = err && err.message ? err.message : String(err);
          PX.listUI.updateOne(item.id);
          console.warn('解码失败', item.name, err);
        });
      });
    });

    if (added) {
      PX.listUI.render();
      PX.toast('已加入 ' + added + ' 张图片');
      if (currentId === null) {
        var first = PX.Queue.all()[0];
        if (first) select(first.id);
      }
    } else {
      PX.toast('这些图片已经在队列里了', 'err');
    }
  }

  /* ------------------ 选中 ------------------ */
  function select(id) {
    var item = PX.Queue.get(id);
    if (!item) return;
    currentId = id;
    PX.listUI.setActive(id);
    PX.preview.setSourceItem(item);
    var el = document.getElementById('info-size');
    if (el) el.textContent = item.srcW ? item.srcW + ' × ' + item.srcH : '—';
    scheduleRender(true);
  }

  function currentItem() {
    return currentId ? PX.Queue.get(currentId) : null;
  }

  /* ------------------ 渲染调度 ------------------ */
  var pending = null;
  var busy = false;

  var debounced = PX.util.debounce(function () {
    doRender();
  }, 90);

  function scheduleRender(immediate) {
    if (immediate) debounced.cancel();
    if (immediate) doRender();
    else debounced();
  }

  function doRender() {
    var item = currentItem();
    if (!item || !item.bitmap) return;
    if (busy) { pending = true; return; }

    busy = true;
    var token = ++renderToken;
    var t0 = PX.pipeline.now();

    try {
      var p = PX.params.get();
      var grid = PX.pipeline.run(item, p, true);
      if (token !== renderToken) { busy = false; return; }

      PX.preview.render(grid, item);

      /* 同步编辑器网格与取色基准 */
      if (PX.editorUI) PX.editorUI.syncGrid(grid);
      if (PX.layersUI) PX.layersUI.render();
      /* 洋葱皮：把原图缩到网格尺寸作为叠加素材 */
      if (PX.onion && PX.onion.isEnabled()) {
        PX.onion.resize(grid.width, grid.height);
        PX.onion.syncSource(item, grid.width, grid.height);
      }

      lastGridRef = grid;

      var out = document.getElementById('info-out');
      if (out) out.textContent = '网格 ' + grid.width + ' × ' + grid.height +
        ' → 输出 ' + (grid.width * p.scale) + ' × ' + (grid.height * p.scale);

      var cc = document.getElementById('info-colors');
      if (cc) cc.textContent = grid.colorCount + ' 色';

      var tm = document.getElementById('info-time');
      var dt = PX.pipeline.now() - t0;
      if (tm) tm.textContent = dt.toFixed(0) + ' ms';

      lastRenderInfo = grid;
    } catch (e) {
      console.error('渲染失败', e);
      PX.toast('处理失败：' + (e && e.message ? e.message : e), 'err');
    } finally {
      busy = false;
      if (pending) {
        pending = false;
        scheduleRender(true);
      }
    }
  }

  /* ------------------ 预设 UI ------------------ */
  function sampleColors(list, max) {
    max = max || 12;
    if (list.length <= max) return list;
    var out = [];
    for (var i = 0; i < max; i++) {
      out.push(list[Math.round((list.length - 1) * i / (max - 1))]);
    }
    return out;
  }

  function presetSwatch(p) {
    var cfg = p.p || {};
    var colors = [];
    if (cfg.paletteMode === 'preset' && cfg.paletteName && PX.palettes) {
      var def = PX.palettes[cfg.paletteName];
      if (def && def.colors) colors = def.colors;
    } else if (cfg.paletteMode === 'binary') {
      colors = ['#0a0a0a', '#ffffff'];
    }
    if (colors.length) {
      return 'linear-gradient(90deg,' + sampleColors(colors, 12).join(',') + ')';
    }
    /* 自动提取：品牌色渐变，暗示「按图片配色」 */
    return 'linear-gradient(90deg,#3ecf8e,#35a17c,#a78bfa,#f0b429,#ff6b6b)';
  }

  function initPresets() {
    var row = document.getElementById('preset-row');
    if (!row) return;
    var html = '';
    PX.params.PRESETS.forEach(function (p) {
      var desc = p.desc || '';
      var title = p.label + (desc ? ' — ' + desc : '');
      html += '<button type="button" class="preset-card" data-preset="' + p.id +
        '" title="' + title + '">' +
        '<span class="pc-swatch" aria-hidden="true" style="background:' + presetSwatch(p) + '"></span>' +
        '<span class="pc-name">' + p.label + '</span>' +
        '<span class="pc-desc">' + desc + '</span>' +
        '</button>';
    });
    row.innerHTML = html;
    row.addEventListener('click', function (e) {
      var b = e.target.closest('[data-preset]');
      if (!b) return;
      PX.params.applyPreset(b.getAttribute('data-preset'));
      var nameEl = b.querySelector('.pc-name');
      var name = nameEl ? nameEl.textContent : b.getAttribute('data-preset');
      PX.toast('已应用预设：' + name);
    });

    var sel = document.getElementById('sel-palette');
    if (sel) {
      var opts = PX.paletteOrder.map(function (id) {
        var d = PX.palettes[id];
        return '<option value="' + id + '">' + d.label + '（' + d.colors.length + ' 色）</option>';
      }).join('');
      sel.innerHTML = opts;
      sel.addEventListener('change', function () {
        PX.params.set({ paletteName: sel.value });
        PX.params.renderSwatches();
      });
    }
  }

  /* ------------------ 顶栏动作 ------------------ */
  function initActions() {
    document.getElementById('btn-export-one').addEventListener('click', function () {
      PX.actions.exportCurrent();
    });
    document.getElementById('btn-export-all').addEventListener('click', function () {
      PX.actions.exportAll();
    });
    document.getElementById('btn-clear').addEventListener('click', function () {
      if (!PX.Queue.count()) return;
      if (!confirm('确定清空全部图片？')) return;
      PX.Queue.clear();
      currentId = null;
      PX.listUI.render();
      PX.preview.clear();
      PX.toast('已清空');
    });
    document.getElementById('btn-sort').addEventListener('click', function () {
      PX.Queue.sortByName();
      PX.listUI.render();
      if (currentId) PX.listUI.setActive(currentId);
    });
    document.getElementById('btn-reset').addEventListener('click', function () {
      PX.params.reset();
      PX.toast('参数已恢复默认');
    });

    var filePreset = document.getElementById('file-preset');
    document.getElementById('btn-save-preset').addEventListener('click', function () {
      var blob = new Blob([PX.params.toJSON()], { type: 'application/json' });
      PX.saveBlob(blob, '像素参数_' + PX.fmt.timestamp() + '.json');
      PX.toast('参数已导出', 'ok');
    });

    /* 字符画导出 */
    var asciiBtn = document.getElementById('btn-export-ascii');
    if (asciiBtn) asciiBtn.addEventListener('click', function () {
      var it = currentItem();
      if (!it) { PX.toast('请先选择一张图片', 'err'); return; }
      var grid = PX.pipeline.run(it, PX.params.get(), true);
      var chars = document.getElementById('ascii-chars');
      var text = PX.textout.toAscii(grid, {
        chars: (chars && chars.value) || PX.textout.DEFAULT_CHARS
      });
      var base = PX.fmt.safeName(it.display || it.name);
      PX.saveBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }),
        base + '_' + grid.width + 'x' + grid.height + '.txt');
      PX.toast('字符画已导出（' + grid.width + '×' + grid.height + '）', 'ok');
    });

    /* 像素 CSV 导出 */
    var csvBtn = document.getElementById('btn-export-csv');
    if (csvBtn) csvBtn.addEventListener('click', function () {
      var it = currentItem();
      if (!it) { PX.toast('请先选择一张图片', 'err'); return; }
      var grid = PX.pipeline.run(it, PX.params.get(), true);
      var px = grid.width * grid.height;
      if (px > 262144) {
        if (!confirm('这张图有 ' + px + ' 个像素，CSV 会很大（约 ' +
          Math.round(px * 22 / 1048576) + ' MB）。继续？')) return;
      }
      var text = PX.textout.toCSV(grid);
      var base = PX.fmt.safeName(it.display || it.name);
      PX.saveBlob(new Blob([text], { type: 'text/csv;charset=utf-8' }),
        base + '_' + grid.width + 'x' + grid.height + '.csv');
      PX.toast('像素数据已导出', 'ok');
    });
    document.getElementById('btn-load-preset').addEventListener('click', function () {
      filePreset.value = '';
      filePreset.click();
    });
    filePreset.addEventListener('change', function () {
      var f = filePreset.files && filePreset.files[0];
      if (!f) return;
      PX.readTextFile(f).then(function (text) {
        PX.params.fromJSON(text);
        PX.toast('参数已载入', 'ok');
      }).catch(function (e) {
        PX.toast('载入失败：' + (e && e.message ? e.message : e), 'err');
      });
    });

    // 键盘快捷键
    document.addEventListener('keydown', function (e) {
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        PX.actions.exportCurrent();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        var items = PX.Queue.all();
        if (!items.length) return;
        e.preventDefault();
        var i = PX.Queue.indexOf(currentId);
        if (i < 0) i = 0;
        i += (e.key === 'ArrowDown' ? 1 : -1);
        i = Math.max(0, Math.min(items.length - 1, i));
        select(items[i].id);
        var li = document.querySelector('.img-item.active');
        if (li) li.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  /* ------------------ 启动 ------------------ */
  function boot() {
    PX.params.init(document.getElementById('params'));

    initPresets();

    PX.listUI.init({
      onSelect: select,
      onRemove: function (id) {
        var wasCurrent = id === currentId;
        PX.Queue.remove(id);
        PX.listUI.render();
        if (wasCurrent) {
          var next = PX.Queue.all()[0];
          if (next) select(next.id);
          else { currentId = null; PX.preview.clear(); }
        }
      }
    });

    PX.preview.init();

    /* 编辑器：像素级画笔/橡皮/撤销 */
    if (PX.editorUI) {
      PX.editorUI.init({
        onChange: function (immediate) { scheduleRender(!!immediate); }
      });
    }

    /* 裁剪、旋转、调色板导入导出 */
    if (PX.transformUI) PX.transformUI.init();

    /* 图层面板 */
    if (PX.layersUI) {
      PX.layersUI.init({
        onChange: function () { scheduleRender(true); }
      });
    }

    /* 洋葱皮对比 */
    if (PX.onion) PX.onion.init();

    PX.dropzone.init(addFiles);

    PX.params.onChange(function () {
      gate && gate.setLimit(PX.params.get().concurrency || 2);
      scheduleRender(false);
    });

    initActions();

    /* 新手引导与界面模式（onboarding.js 在 boot.js 之前加载） */
    if (PX.onboarding) PX.onboarding.init();

    /* 卡牌编辑工作台（card-studio.js 在 boot.js 之前加载） */
    if (PX.cardStudio) PX.cardStudio.init();

    /* 像素仓库（vault.js 在 boot.js 之前加载） */
    if (PX.vault) PX.vault.init();

    /* 更新公告：顶栏版本号按钮 + 首次运行/升级后自动提示 */
    if (PX.announce) PX.announce.init();

    // 拖放默认行为
    window.addEventListener('dragover', function (e) { e.preventDefault(); });
    window.addEventListener('drop', function (e) { e.preventDefault(); });

    PX.listUI.render();
    PX.toast('就绪 — 导入图片开始'); 

    console.log('%c 像素工坊 Pixelizer ', 'background:#1f7a5c;color:#fff;padding:2px 6px;border-radius:3px', 'ready');
  }

  PX.app = {
    boot: boot,
    select: select,
    currentItem: currentItem,
    addFiles: addFiles,
    scheduleRender: scheduleRender,
    doRender: doRender,
    lastGrid: function () { return lastGridRef; }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window.PX = window.PX || {});

/* ===========================================================
   ui/actions.js — 导出动作（单张 / 批量 ZIP / 参数预设）
   =========================================================== */
(function (PX) {
  'use strict';

  function extOf(format) {
    return format === 'jpeg' ? 'jpg' : format;
  }

  /**
   * 导出当前选中图片
   */
  function exportCurrent() {
    var item = PX.app && PX.app.currentItem();
    if (!item) { PX.toast('请先在左侧选择一张图片', 'err'); return Promise.resolve(); }
    if (item.status === 'error' || !item.bitmap) {
      PX.toast('该图片尚未解码成功', 'err');
      return Promise.resolve();
    }

    var p = PX.params.get();
    PX.toast('正在导出…');

    return Promise.resolve().then(function () {
      var grid = PX.pipeline.run(item, p, true);
      return PX.exporter.exportItem(grid, p, item.display || item.name, 1);
    }).then(function (res) {
      PX.saveBlob(res.blob, res.filename);
      PX.toast('已导出 ' + res.filename +
        (res.clamped ? '（放大倍数受画布上限限制为 ' + res.scale + '×）' : ''), 'ok');
      item.status = 'exported';
      PX.listUI.updateOne(item.id);
    }).catch(function (e) {
      PX.toast('导出失败：' + (e && e.message ? e.message : e), 'err');
    });
  }

  /**
   * 批量导出为 ZIP
   */
  function exportAll() {
    var items = PX.Queue.all().filter(function (it) {
      return it.bitmap && it.status !== 'error';
    });
    if (!items.length) { PX.toast('队列中没有可导出的图片', 'err'); return Promise.resolve(); }

    var p = PX.params.get();
    var total = items.length;
    var done = 0;
    var used = Object.create(null);
    var entries = [];
    var t0 = Date.now();

    showProgress(0, total);

    // 串行执行，避免内存峰值；每张之间让出主线程
    var chain = Promise.resolve();

    items.forEach(function (item) {
      chain = chain.then(function () {
        var grid = PX.pipeline.run(item, p, true);
        return PX.exporter.exportItem(grid, p, item.display || item.name, done + 1)
          .then(function (res) {
            var name = PX.fmt.uniqueName(res.filename, used);
            return res.blob.arrayBuffer().then(function (ab) {
              entries.push({ name: name, data: new Uint8Array(ab) });
              done++;
              showProgress(done, total);
              item.status = 'exported';
              PX.listUI.updateOne(item.id);
              return PX.util.yieldToUI();
            });
          });
      }).catch(function (e) {
        done++;
        showProgress(done, total);
        console.warn('导出失败', item.name, e);
      });
    });

    return chain.then(function () {
      if (!entries.length) throw new Error('没有任何图片导出成功');
      var zip = PX.zip.build(entries, function (i, n) {
        showProgress(i, total, '打包中');
      });
      var stamp = PX.fmt.timestamp();
      PX.saveBlob(zip, '像素图_' + stamp + '.zip');
      var sec = ((Date.now() - t0) / 1000).toFixed(1);
      PX.toast('已打包 ' + entries.length + ' 张（' + PX.fmt.formatBytes(zip.size) +
        '，耗时 ' + sec + 's）', 'ok');
    }).catch(function (e) {
      PX.toast('批量导出失败：' + (e && e.message ? e.message : e), 'err');
    }).then(function () {
      hideProgress();
    });
  }

  /* ---------- 进度条 ---------- */
  function showProgress(i, n, label) {
    var wrap = document.getElementById('progress-wrap');
    var bar = document.getElementById('progress-bar');
    var txt = document.getElementById('progress-txt');
    if (!wrap) return;
    wrap.hidden = false;
    bar.style.width = Math.round((i / Math.max(1, n)) * 100) + '%';
    txt.textContent = (label || '处理中') + ' ' + i + ' / ' + n;
  }

  function hideProgress() {
    var wrap = document.getElementById('progress-wrap');
    if (wrap) wrap.hidden = true;
  }

  /* ---------- Toast ---------- */
  var toastTimer = null;
  function toast(msg, kind) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'toast show' + (kind ? ' ' + kind : '');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.className = 'toast';
    }, kind === 'err' ? 4200 : 2400);
  }

  PX.toast = toast;
  PX.actions = {
    exportCurrent: exportCurrent,
    exportAll: exportAll,
    showProgress: showProgress,
    hideProgress: hideProgress
  };
})(window.PX = window.PX || {});

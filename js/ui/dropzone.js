/* ===========================================================
   ui/dropzone.js — 拖放与文件选择
   =========================================================== */
(function (PX) {
  'use strict';

  var onFiles = null;
  var dz = null;

  function init(cb) {
    onFiles = cb;
    dz = document.getElementById('dropzone');

    var input = document.getElementById('file-input');
    var folderInput = document.getElementById('folder-input');

    document.getElementById('btn-add').addEventListener('click', function () {
      input.value = '';
      input.click();
    });
    document.getElementById('btn-add-folder').addEventListener('click', function () {
      folderInput.value = '';
      folderInput.click();
    });
    dz.addEventListener('click', function () {
      input.value = '';
      input.click();
    });

    input.addEventListener('change', function () {
      if (input.files && input.files.length) handleList(input.files);
    });
    folderInput.addEventListener('change', function () {
      if (folderInput.files && folderInput.files.length) handleList(folderInput.files);
    });

    /* ---- 拖放 ---- */
    var over = 0;

    window.addEventListener('dragover', function (e) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    });

    dz.addEventListener('dragenter', function (e) {
      e.preventDefault();
      over++;
      dz.classList.add('drag');
    });
    dz.addEventListener('dragleave', function (e) {
      e.preventDefault();
      over--;
      if (over <= 0) { over = 0; dz.classList.remove('drag'); }
    });
    dz.addEventListener('dragover', function (e) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    });
    dz.addEventListener('drop', function (e) {
      e.preventDefault();
      over = 0;
      dz.classList.remove('drag');
      collectFromDrop(e.dataTransfer).then(function (files) {
        if (files.length) handleList(files);
        else PX.toast('没有找到可用的图片', 'err');
      });
    });

    // 整窗拖放（不落在 dropzone 也算）
    window.addEventListener('drop', function (e) {
      if (e.defaultPrevented) return;
      e.preventDefault();
      over = 0;
      dz.classList.remove('drag');
      collectFromDrop(e.dataTransfer).then(function (files) {
        if (files.length) handleList(files);
      });
    });
  }

  /** 递归读取拖入的文件夹 */
  function collectFromDrop(dt) {
    var files = [];
    if (!dt) return Promise.resolve(files);

    var items = dt.items;
    var entries = [];
    if (items) {
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        if (it.kind !== 'file') continue;
        var entry = it.webkitGetAsEntry && it.webkitGetAsEntry();
        if (entry) entries.push(entry);
      }
    }

    if (!entries.length) {
      // 回退：直接用 files
      var fl = dt.files;
      for (var j = 0; j < fl.length; j++) {
        if (PX.isImageFile(fl[j])) files.push(fl[j]);
      }
      return Promise.resolve(files);
    }

    var walking = entries.map(walkEntry);
    return Promise.all(walking).then(function (arrays) {
      var out = [];
      arrays.forEach(function (a) { out = out.concat(a); });
      return out;
    });
  }

  function walkEntry(entry) {
    return new Promise(function (resolve) {
      if (!entry) return resolve([]);
      if (entry.isFile) {
        entry.file(function (f) {
          resolve(PX.isImageFile(f) ? [f] : []);
        }, function () { resolve([]); });
      } else if (entry.isDirectory) {
        var reader = entry.createReader();
        var acc = [];
        var readBatch = function () {
          reader.readEntries(function (ents) {
            if (!ents.length) {
              Promise.all(acc.map(walkEntry)).then(function (arrays) {
                var out = [];
                arrays.forEach(function (a) { out = out.concat(a); });
                resolve(out);
              });
              return;
            }
            for (var i = 0; i < ents.length; i++) acc.push(ents[i]);
            readBatch();
          }, function () { resolve([]); });
        };
        readBatch();
      } else {
        resolve([]);
      }
    });
  }

  function handleList(fileList) {
    var files = [];
    for (var i = 0; i < fileList.length; i++) {
      var f = fileList[i];
      if (PX.isImageFile(f)) files.push(f);
    }
    if (!files.length) {
      PX.toast('没有找到支持的图片文件', 'err');
      return;
    }
    onFiles(files);
  }

  PX.dropzone = { init: init };
})(window.PX = window.PX || {});

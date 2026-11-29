/* ===========================================================
   io/download.js — Blob 落盘（单个 / ZIP）
   =========================================================== */
(function (PX) {
  'use strict';

  /**
   * 触发浏览器下载
   */
  function saveBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    // 60s 后再回收，给浏览器充足时间接管
    setTimeout(function () {
      try { document.body.removeChild(a); } catch (e) {}
      URL.revokeObjectURL(url);
    }, 60000);
  }

  /**
   * 读取用户挑选的 JSON 预设文件
   */
  function readTextFile(file) {
    if (file.text) return file.text();
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(String(fr.result || '')); };
      fr.onerror = function () { reject(fr.error || new Error('读取失败')); };
      fr.readAsText(file);
    });
  }

  PX.saveBlob = saveBlob;
  PX.readTextFile = readTextFile;
})(window.PX = window.PX || {});

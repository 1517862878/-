/* ===========================================================
   util/format.js — 文件名清洗、人类可读尺寸、时间
   =========================================================== */
(function (PX) {
  'use strict';

  // Windows 保留设备名
  var RESERVED = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

  /**
   * 把任意字符串清洗为安全的 Windows 文件名（不含扩展名）
   */
  function safeName(name) {
    var s = String(name || 'image');
    // 去掉路径部分
    s = s.replace(/^.*[\\\/]/, '');
    // 去掉已知图片扩展名
    s = s.replace(/\.(png|jpe?g|webp|gif|bmp|avif|tiff?|ico|svg)$/i, '');
    // 非法字符 → _
    s = s.replace(/[\\\/:*?"<>|]/g, '_');
    // 控制字符
    s = s.replace(/[\x00-\x1f\x7f]/g, '');
    // 结尾的点和空格
    s = s.replace(/[. ]+$/, '');
    if (!s) s = 'image';
    if (RESERVED.test(s)) s = '_' + s;
    if (s.length > 96) s = s.slice(0, 96);
    return s;
  }

  /**
   * 批量去重：返回 unique 后的名字
   */
  function uniqueName(name, used) {
    if (!used[name]) { used[name] = 1; return name; }
    var n = used[name] + 1, cand;
    var dot = name.lastIndexOf('.');
    var base = dot > 0 ? name.slice(0, dot) : name;
    var ext = dot > 0 ? name.slice(dot) : '';
    do {
      used[name] = n;
      cand = base + '-' + n + ext;
      n++;
    } while (used[cand]);
    used[cand] = 1;
    return cand;
  }

  function formatBytes(bytes) {
    if (!bytes && bytes !== 0) return '—';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
    if (bytes < 1073741824) return (bytes / 1048576).toFixed(1) + ' MB';
    return (bytes / 1073741824).toFixed(2) + ' GB';
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  function timestamp(d) {
    d = d || new Date();
    return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) +
      '_' + pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds());
  }

  var EXT_OF_MIME = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/bmp': 'bmp',
    'image/avif': 'avif'
  };

  function extFromMime(mime) {
    return EXT_OF_MIME[mime] || 'png';
  }

  PX.fmt = {
    safeName: safeName,
    uniqueName: uniqueName,
    formatBytes: formatBytes,
    timestamp: timestamp,
    pad2: pad2,
    extFromMime: extFromMime
  };
})(window.PX = window.PX || {});

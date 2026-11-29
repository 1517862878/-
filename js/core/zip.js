/* ===========================================================
   core/zip.js — 零依赖 ZIP 写入（store-only，不压缩）
   PNG 已压缩，deflate 收益 <2%，直接存储模式最简单可靠。
   结构：LocalHeader(30B) + Name + Data ... + CentralDir(46B) + EOCD(22B)
   关键：flag = 0x0800（UTF-8 文件名），否则中文名资源管理器乱码
   =========================================================== */
(function (PX) {
  'use strict';

  var SIG_LOCAL = 0x04034b50;
  var SIG_CENTRAL = 0x02014b50;
  var SIG_EOCD = 0x06054b50;

  function dosDateTime(d) {
    d = d || new Date();
    var year = d.getFullYear();
    if (year < 1980) year = 1980;
    var time = ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) |
      ((d.getSeconds() >> 1) & 31);
    var date = (((year - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) |
      (d.getDate() & 31);
    return { time: time, date: date };
  }

  function utf8(str) {
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(str);
    }
    // 兜底
    var s = unescape(encodeURIComponent(str));
    var arr = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) arr[i] = s.charCodeAt(i);
    return arr;
  }

  /**
   * 构建 ZIP Blob
   * @param {Array<{name:string, data:Uint8Array, date?:Date}>} entries
   * @returns {Blob}
   */
  function build(entries, onProgress) {
    if (entries.length > 65534) throw new Error('文件数超过 65534，无法打包');
    var dt = dosDateTime(new Date());

    var parts = [];
    var central = [];
    var offset = 0;
    var totalBytes = 0;

    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      var nameBytes = utf8(e.name);
      var data = e.data;
      var crc = PX.crc32(data);
      var size = data.length;
      totalBytes += size;
      if (totalBytes > 4294967295) throw new Error('总大小超过 4GB，无法打包');

      // ---- Local File Header ----
      var lh = new Uint8Array(30 + nameBytes.length);
      var dv = new DataView(lh.buffer);
      dv.setUint32(0, SIG_LOCAL, true);
      dv.setUint16(4, 20, true);          // version needed
      dv.setUint16(6, 0x0800, true);      // flag: UTF-8
      dv.setUint16(8, 0, true);           // method: store
      dv.setUint16(10, dt.time, true);
      dv.setUint16(12, dt.date, true);
      dv.setUint32(14, crc, true);
      dv.setUint32(18, size, true);       // compressed size
      dv.setUint32(22, size, true);       // uncompressed size
      dv.setUint16(26, nameBytes.length, true);
      dv.setUint16(28, 0, true);          // extra len
      lh.set(nameBytes, 30);

      // ---- Central Directory Header ----
      var ch = new Uint8Array(46 + nameBytes.length);
      var cv = new DataView(ch.buffer);
      cv.setUint32(0, SIG_CENTRAL, true);
      cv.setUint16(4, 20, true);          // version made by
      cv.setUint16(6, 20, true);          // version needed
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, dt.time, true);
      cv.setUint16(14, dt.date, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);          // extra
      cv.setUint16(32, 0, true);          // comment
      cv.setUint16(34, 0, true);          // disk start
      cv.setUint16(36, 0, true);          // internal attr
      cv.setUint32(38, 0, true);          // external attr
      cv.setUint32(42, offset, true);     // local header offset
      ch.set(nameBytes, 46);

      parts.push(lh, data);
      central.push(ch);
      offset += lh.length + size;

      if (onProgress) onProgress(i + 1, entries.length);
    }

    var centralSize = 0;
    for (var c = 0; c < central.length; c++) {
      parts.push(central[c]);
      centralSize += central[c].length;
    }

    var eocd = new Uint8Array(22);
    var ev = new DataView(eocd.buffer);
    ev.setUint32(0, SIG_EOCD, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);
    parts.push(eocd);

    return new Blob(parts, { type: 'application/zip' });
  }

  PX.zip = { build: build };
})(window.PX = window.PX || {});

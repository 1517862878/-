/* ===========================================================
   util/crc32.js — CRC32 查表实现（ZIP 需要）
   多项式 0xEDB88320，初值 0xFFFFFFFF，末尾取反
   =========================================================== */
(function (PX) {
  'use strict';

  var TABLE = (function () {
    var t = new Int32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) {
        c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      }
      t[n] = c;
    }
    return t;
  })();

  /**
   * 计算 Uint8Array 的 CRC32
   * @param {Uint8Array} buf
   * @returns {number} 无符号 32 位整数
   */
  function crc32(buf) {
    var crc = -1;
    for (var i = 0, len = buf.length; i < len; i++) {
      crc = (crc >>> 8) ^ TABLE[(crc ^ buf[i]) & 0xFF];
    }
    return (crc ^ -1) >>> 0;
  }

  PX.crc32 = crc32;
})(window.PX = window.PX || {});

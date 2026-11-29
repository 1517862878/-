/* ===========================================================
   util/debounce.js — 防抖 / 节流 / 空闲让出
   =========================================================== */
(function (PX) {
  'use strict';

  function debounce(fn, wait) {
    var t = null;
    function wrapped() {
      var args = arguments, self = this;
      if (t) clearTimeout(t);
      t = setTimeout(function () { t = null; fn.apply(self, args); }, wait);
    }
    wrapped.cancel = function () { if (t) { clearTimeout(t); t = null; } };
    wrapped.flush = function () { if (t) { clearTimeout(t); wrapped.cancel(); fn(); } };
    return wrapped;
  }

  function throttle(fn, wait) {
    var last = 0, timer = null, lastArgs = null;
    return function () {
      var now = Date.now(), self = this;
      lastArgs = arguments;
      if (now - last >= wait) {
        last = now;
        fn.apply(self, lastArgs);
      } else if (!timer) {
        timer = setTimeout(function () {
          timer = null;
          last = Date.now();
          fn.apply(self, lastArgs);
        }, wait - (now - last));
      }
    };
  }

  /**
   * 让出主线程一帧，避免长循环卡死 UI / 进度条
   */
  function yieldToUI() {
    return new Promise(function (resolve) {
      setTimeout(resolve, 0);
    });
  }

  PX.util = PX.util || {};
  PX.util.debounce = debounce;
  PX.util.throttle = throttle;
  PX.util.yieldToUI = yieldToUI;
})(window.PX = window.PX || {});

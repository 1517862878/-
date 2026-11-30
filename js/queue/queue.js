/* ===========================================================
   queue/queue.js — 并发闸门 + 状态机 + 批量任务管理
   =========================================================== */
(function (PX) {
  'use strict';

  /**
   * 简单的并发闸门
   */
  function Gate(limit) {
    this.limit = Math.max(1, limit | 0);
    this.running = 0;
    this.queue = [];
  }
  Gate.prototype.setLimit = function (n) {
    this.limit = Math.max(1, n | 0);
    this._pump();
  };
  Gate.prototype.run = function (fn) {
    var self = this;
    return new Promise(function (resolve, reject) {
      self.queue.push({ fn: fn, resolve: resolve, reject: reject });
      self._pump();
    });
  };
  Gate.prototype._pump = function () {
    while (this.running < this.limit && this.queue.length) {
      var job = this.queue.shift();
      this.running++;
      (function (self, job) {
        Promise.resolve().then(function () { return job.fn(); })
          .then(function (v) { self.running--; job.resolve(v); self._pump(); },
            function (e) { self.running--; job.reject(e); self._pump(); });
      })(this, job);
    }
  };

  var items = [];        // 全量列表
  var nextId = 1;
  var usedNames = Object.create(null);

  function add(file, extra) {
    var name = file.name || 'image';
    var item = {
      id: 'i' + (nextId++),
      file: file,
      name: name,
      display: PX.fmt.uniqueName(name, usedNames),
      srcW: 0,
      srcH: 0,
      bitmap: null,
      thumb: '',
      rev: 0,
      status: 'queued',   // queued | loading | ready | error | exported
      error: '',
      size: file.size || 0
    };
    Object.assign(item, extra || {});
    items.push(item);
    return item;
  }

  function remove(id) {
    var i = indexOf(id);
    if (i < 0) return null;
    var it = items[i];
    releaseBitmap(it);
    PX.pipeline.dropCache(id);
    items.splice(i, 1);
    return it;
  }

  /** 释放图像资源：ImageBitmap 需要显式 close，否则批量处理会吃光内存 */
  function releaseBitmap(it) {
    if (!it) return;
    try {
      if (typeof it.close === 'function') it.close();
      else if (it.bitmap && typeof it.bitmap.close === 'function') it.bitmap.close();
    } catch (e) { /* 已释放或不可关闭 */ }
    it.bitmap = null;
    it.close = null;
  }

  function indexOf(id) {
    for (var i = 0; i < items.length; i++) if (items[i].id === id) return i;
    return -1;
  }

  function get(id) {
    var i = indexOf(id);
    return i < 0 ? null : items[i];
  }

  function clear() {
    for (var i = 0; i < items.length; i++) {
      releaseBitmap(items[i]);
    }
    items.length = 0;
    usedNames = Object.create(null);
    PX.pipeline.clearCache();
  }

  function all() { return items; }
  function count() { return items.length; }

  function sortByName() {
    items.sort(function (a, b) {
      return String(a.name).localeCompare(String(b.name), 'zh-CN', { numeric: true });
    });
  }

  PX.Queue = {
    Gate: Gate,
    add: add,
    remove: remove,
    get: get,
    all: all,
    count: count,
    clear: clear,
    indexOf: indexOf,
    sortByName: sortByName
  };
})(window.PX = window.PX || {});

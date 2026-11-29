/* ===========================================================
   ui/list.js — 图片队列渲染
   =========================================================== */
(function (PX) {
  'use strict';

  var ul = null;
  var activeId = null;
  var onSelect = null;
  var onRemove = null;

  function init(opts) {
    ul = document.getElementById('list');
    onSelect = opts.onSelect;
    onRemove = opts.onRemove;

    ul.addEventListener('click', function (e) {
      var x = e.target.closest('.item-x');
      if (x) {
        var id0 = x.getAttribute('data-id');
        e.stopPropagation();
        if (onRemove) onRemove(id0);
        return;
      }
      var li = e.target.closest('.img-item');
      if (li) {
        var id = li.getAttribute('data-id');
        if (onSelect) onSelect(id);
      }
    });
  }

  function setActive(id) {
    activeId = id;
    if (!ul) return;
    Array.prototype.forEach.call(ul.children, function (li) {
      li.classList.toggle('active', li.getAttribute('data-id') === id);
    });
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function statusText(it) {
    if (it.status === 'error') return '<span class="st err">解码失败</span>';
    if (it.status === 'loading') return '<span class="st">解码中…</span>';
    if (it.status === 'queued') return '等待中…';
    return it.srcW + '×' + it.srcH;
  }

  function render() {
    if (!ul) return;
    var items = PX.Queue.all();
    var html = '';
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var cls = 'img-item' + (it.id === activeId ? ' active' : '') +
        (it.status === 'error' ? ' err' : '');
      html += '<li class="' + cls + '" data-id="' + it.id + '">' +
        (it.thumb
          ? '<img class="thumb" src="' + it.thumb + '" alt="" />'
          : '<div class="thumb"></div>') +
        '<div class="item-meta">' +
        '<div class="item-name" title="' + esc(it.name) + '">' + esc(it.name) + '</div>' +
        '<div class="item-sub">' + statusText(it) + ' · ' + PX.fmt.formatBytes(it.size) + '</div>' +
        '</div>' +
        '<button class="item-x" data-id="' + it.id + '" title="移除">×</button>' +
        '</li>';
    }
    ul.innerHTML = html;

    document.getElementById('queue-count').textContent = items.length;
    var hint = document.getElementById('list-hint');
    if (hint) hint.textContent = items.length ? '' : '列表为空';
  }

  /** 只更新某一条（避免整表重绘导致滚动跳动） */
  function updateOne(id) {
    if (!ul) return;
    var li = ul.querySelector('[data-id="' + id + '"]');
    if (!li) return render();
    var it = PX.Queue.get(id);
    if (!it) return;
    li.classList.toggle('err', it.status === 'error');
    var sub = li.querySelector('.item-sub');
    if (sub) sub.innerHTML = statusText(it) + ' · ' + PX.fmt.formatBytes(it.size);
    var img = li.querySelector('.thumb');
    if (it.thumb && img && img.tagName === 'IMG' && img.src !== it.thumb) {
      img.src = it.thumb;
    } else if (it.thumb && img && img.tagName !== 'IMG') {
      var newImg = document.createElement('img');
      newImg.className = 'thumb';
      newImg.alt = '';
      newImg.src = it.thumb;
      img.parentNode.replaceChild(newImg, img);
    }
  }

  PX.listUI = { init: init, render: render, setActive: setActive, updateOne: updateOne };
})(window.PX = window.PX || {});

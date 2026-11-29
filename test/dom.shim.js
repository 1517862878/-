/* ===========================================================
   test/dom.shim.js — 最小 DOM 垫片
   用于在 Node 中真实执行 index.html 的完整启动链路
   （解析 HTML → 建树 → 实现 querySelector/closest/classList/innerHTML）
   =========================================================== */
'use strict';

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr']);

/* 内容按原始文本处理、不解析内部标签的元素 */
const RAW_TEXT_TAGS = new Set(['script', 'style', 'textarea', 'title']);

/* ---------------- 解析 HTML ---------------- */
function parseHTML(html, doc, rootNode) {
  const root = rootNode || doc.createDocumentFragment();
  const stack = [{ node: root, tag: '#root' }];
  let i = 0;
  const top = () => stack[stack.length - 1];

  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt < 0) {
      const text = html.slice(i);
      if (text.trim()) addText(top().node, text, doc);
      break;
    }
    if (lt > i) {
      const text = html.slice(i, lt);
      if (text.trim()) addText(top().node, text, doc);
    }
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      i = end < 0 ? html.length : end + 3;
      continue;
    }
    if (html.startsWith('<!', lt) || html.startsWith('<?', lt)) {
      const end = html.indexOf('>', lt);
      i = end < 0 ? html.length : end + 1;
      continue;
    }

    /* 结束标签 */
    if (html[lt + 1] === '/') {
      const end = html.indexOf('>', lt);
      if (end < 0) break;
      const tag = html.slice(lt + 2, end).trim().toLowerCase();
      for (let s = stack.length - 1; s > 0; s--) {
        if (stack[s].tag === tag) { stack.length = s; break; }
      }
      i = end + 1;
      continue;
    }

    /* 开始标签 */
    const gt = findTagEnd(html, lt);
    if (gt < 0) break;
    const raw = html.slice(lt + 1, gt);
    const selfClose = raw.trimEnd().endsWith('/');
    const m = raw.match(/^([a-zA-Z0-9-]+)/);
    if (!m) { i = gt + 1; continue; }
    const tag = m[1].toLowerCase();
    const attrs = parseAttrs(raw.slice(m[1].length));
    const el = doc.createElement(tag);
    for (const k in attrs) {
      if (k === 'id') el.id = attrs[k];
      else if (k === 'class') el.className = attrs[k];
      else el.setAttribute(k, attrs[k]);
    }
    appendChild(top().node, el, doc);

    /* 原始文本元素：script / textarea / title / style 内部内容不被当作 HTML 解析 */
    if (RAW_TEXT_TAGS.has(tag)) {
      const closeTag = '</' + tag;
      const closeIdx = html.toLowerCase().indexOf(closeTag, gt + 1);
      if (closeIdx < 0) { i = html.length; continue; }
      const rawContent = html.slice(gt + 1, closeIdx);
      const textNode = doc.createTextNode(rawContent);
      appendChild(el, textNode, doc);
      el._rawText = rawContent;
      const afterClose = html.indexOf('>', closeIdx);
      i = afterClose < 0 ? html.length : afterClose + 1;
      continue;
    }

    if (!selfClose && !VOID_TAGS.has(tag)) {
      stack.push({ node: el, tag });
    }
    i = gt + 1;
  }
  return root && root.children ? root.children : [];
}
function findTagEnd(html, start) {
  let quote = null;
  for (let i = start + 1; i < html.length; i++) {
    const c = html[i];
    if (quote) { if (c === quote) quote = null; }
    else if (c === '"' || c === "'") quote = c;
    else if (c === '>') return i;
  }
  return -1;
}

function parseAttrs(s) {
  const out = {};
  const re = /([a-zA-Z0-9_:.-]+)(?:\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let m;
  while ((m = re.exec(s))) {
    let v = m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : m[5] !== undefined ? m[5] : '';
    out[m[1]] = v;
  }
  return out;
}

function addText(parent, text, doc) {
  const t = doc.createTextNode(text.trim());
  appendChild(parent, t, doc);
}

function appendChild(parent, child, doc) {
  if (child.parentNode) child.parentNode.removeChild(child);
  child.parentNode = parent;
  parent.children = parent.children || [];
  parent.children.push(child);
  if (doc && doc._all && doc._all.indexOf(child) < 0) doc._all.push(child);
}

/* ---------------- 选择器 ---------------- */
function parseCompound(s) {
  const out = { tag: null, id: null, classes: [], attrs: [] };
  const re = /([a-zA-Z0-9-]+)|#([\w-]+)|\.([\w-]+)|\[\s*([\w-]+)\s*(?:=\s*["']?([^\]"']*)["']?\s*)?\]/g;
  let m;
  while ((m = re.exec(s))) {
    if (m[1]) out.tag = m[1].toLowerCase();
    else if (m[2]) out.id = m[2];
    else if (m[3]) out.classes.push(m[3]);
    else if (m[4]) out.attrs.push({ name: m[4], value: m[5] });
  }
  return out;
}

function matchCompound(el, c) {
  if (!el || el.nodeType === 3) return false;
  if (c.tag && el.tagName !== c.tag.toUpperCase()) return false;
  if (c.id && el.id !== c.id) return false;
  if (c.classes.length) {
    const cls = (el.className || '').split(/\s+/);
    if (!c.classes.every(k => cls.includes(k))) return false;
  }
  for (const a of c.attrs) {
    const v = el.getAttribute(a.name);
    if (v === null || v === undefined) return false;
    if (a.value !== undefined && a.value !== null && a.value !== '' && v !== a.value) return false;
  }
  return true;
}

function matches(el, selector) {
  const steps = selector.trim().split(/\s+/).map(parseCompound);
  if (!matchCompound(el, steps[steps.length - 1])) return false;
  let node = el;
  for (let i = steps.length - 2; i >= 0; i--) {
    let p = node.parentNode;
    let found = false;
    while (p && p.nodeType !== 3) {
      if (matchCompound(p, steps[i])) { found = true; node = p; break; }
      p = p.parentNode;
    }
    if (!found) return false;
  }
  return true;
}

/* ---------------- 节点类 ---------------- */
function Node(nodeType) {
  this.nodeType = nodeType;
  this.parentNode = null;
  this.children = [];
  this._listeners = {};
}

Node.prototype.addEventListener = function (type, fn) {
  (this._listeners[type] = this._listeners[type] || []).push(fn);
};
Node.prototype.removeEventListener = function (type, fn) {
  const a = this._listeners[type];
  if (a) { const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); }
};
Node.prototype.dispatchEvent = function (ev) {
  ev.target = ev.target || this;
  const list = (this._listeners[ev.type] || []).slice();
  for (const fn of list) {
    try { fn.call(this, ev); } catch (e) { console.error('[listener error]', e); }
  }
  // 冒泡
  if (ev.bubbles !== false && this.parentNode && this.parentNode.dispatchEvent) {
    this.parentNode.dispatchEvent(ev);
  }
};
Node.prototype.emit = function (type, extra) {
  this.dispatchEvent(Object.assign({ type, preventDefault() {}, stopPropagation() {}, bubbles: true }, extra || {}));
};
Node.prototype.appendChild = function (c) { appendChild(this, c); return c; };
Node.prototype.removeChild = function (c) {
  const i = this.children.indexOf(c);
  if (i >= 0) { this.children.splice(i, 1); c.parentNode = null; }
  return c;
};
Node.prototype.replaceChild = function (n, o) {
  const i = this.children.indexOf(o);
  if (i >= 0) { this.children[i] = n; n.parentNode = this; o.parentNode = null; }
  return o;
};
Node.prototype.contains = function (n) {
  let p = n;
  while (p) { if (p === this) return true; p = p.parentNode; }
  return false;
};
Node.prototype.scrollIntoView = function () {};

function TextNode(text) {
  Node.call(this, 3);
  this.nodeValue = text;
  this.textContent = text;
}
TextNode.prototype = Object.create(Node.prototype);
TextNode.prototype.constructor = TextNode;
Object.defineProperty(TextNode.prototype, 'tagName', { get() { return undefined; } });

function Element(tag) {
  Node.call(this, 1);
  this.tagName = tag.toUpperCase();
  this._tagLower = tag.toLowerCase();
  this.id = '';
  this._class = '';
  this.attributes = {};
  this.style = {};
  this.dataset = {};
  this._value = '';
  this._checked = false;
  this._html = '';
  this.title = '';
  this.hidden = false;
  this.disabled = false;
  this.textContentOwn = '';
  this._ctx = null;
}
Element.prototype = Object.create(Node.prototype);
Element.prototype.constructor = Element;

Object.defineProperty(Element.prototype, 'className', {
  get() { return this._class; },
  set(v) { this._class = String(v || ''); }
});
Object.defineProperty(Element.prototype, 'classList', {
  get() {
    const self = this;
    return {
      add(...cs) { const s = new Set(self._class.split(/\s+/).filter(Boolean)); cs.forEach(c => s.add(c)); self._class = [...s].join(' '); },
      remove(...cs) { const s = new Set(self._class.split(/\s+/).filter(Boolean)); cs.forEach(c => s.delete(c)); self._class = [...s].join(' '); },
      toggle(c, force) {
        const has = self._class.split(/\s+/).includes(c);
        const want = force === undefined ? !has : !!force;
        if (want && !has) this.add(c);
        if (!want && has) this.remove(c);
        return want;
      },
      contains(c) { return self._class.split(/\s+/).includes(c); }
    };
  }
});
Object.defineProperty(Element.prototype, 'value', {
  get() {
    if (this._value !== '' && this._value !== undefined) return this._value;
    if (this.type === 'checkbox') return this._checked ? 'on' : '';
    return this.getAttribute('value') || '';
  },
  set(v) { this._value = String(v); }
});
Object.defineProperty(Element.prototype, 'checked', {
  get() { return this._checked || this.hasAttribute('checked'); },
  set(v) { this._checked = !!v; }
});
Object.defineProperty(Element.prototype, 'type', {
  get() {
    const t = this.getAttribute('type');
    if (t) return t;
    if (this._tagLower === 'select') return 'select-one';
    if (this._tagLower === 'textarea') return 'textarea';
    if (this._tagLower === 'button') return 'submit';
    return this._tagLower === 'input' ? 'text' : '';
  }
});
Object.defineProperty(Element.prototype, 'textContent', {
  get() {
    if (this.children.length) {
      return this.children.map(c => c.nodeType === 3 ? c.nodeValue : c.textContent).join('');
    }
    return this.textContentOwn || '';
  },
  set(v) {
    this.children.forEach(c => { c.parentNode = null; });
    this.children = [];
    this.textContentOwn = String(v);
  }
});
Object.defineProperty(Element.prototype, 'innerHTML', {
  get() { return this._html; },
  set(v) {
    this._html = String(v);
    this.children.forEach(c => { c.parentNode = null; });
    this.children = [];
    this.textContentOwn = '';
    // 用解析器重建子树（先拷贝，避免边遍历边移除导致跳项）
    const frag = parseHTML(String(v), this.ownerDocument);
    for (const c of frag.slice()) appendChild(this, c, this.ownerDocument);
  }
});
Element.prototype.getAttribute = function (n) {
  if (n === 'id') return this.id || null;
  if (n === 'class') return this._class || null;
  if (n === 'value' && this._value !== '') return this._value;
  const v = this.attributes[n];
  return v === undefined ? null : v;
};
Element.prototype.setAttribute = function (n, v) {
  if (n === 'id') { this.id = v; return; }
  if (n === 'class') { this._class = v; return; }
  if (n === 'hidden') { this.hidden = true; }
  this.attributes[n] = String(v);
};
Element.prototype.hasAttribute = function (n) {
  return this.attributes[n] !== undefined || (n === 'id' && !!this.id) || (n === 'class' && !!this._class);
};
Element.prototype.removeAttribute = function (n) { delete this.attributes[n]; };
Element.prototype.click = function () {
  this.emit('click', { target: this });
};
Element.prototype.focus = function () {};
Element.prototype.blur = function () {};
Element.prototype.closest = function (sel) {
  let n = this;
  while (n && n.nodeType === 1) {
    if (matches(n, sel)) return n;
    n = n.parentNode;
  }
  return null;
};
Element.prototype.querySelectorAll = function (sel) {
  const out = [];
  const walk = (n) => {
    for (const c of n.children) {
      if (c.nodeType !== 1) continue;
      if (matches(c, sel)) out.push(c);
      walk(c);
    }
  };
  walk(this);
  return out;
};
Element.prototype.querySelector = function (sel) {
  const all = this.querySelectorAll(sel);
  return all.length ? all[0] : null;
};
Element.prototype.getContext = function () {
  if (!this._ctx) this._ctx = new Ctx2DShim(this);
  return this._ctx;
};
Element.prototype.toBlob = function (cb) { cb(new Blob([new Uint8Array(32)], { type: 'image/png' })); };
Element.prototype.toDataURL = function () { return 'data:image/png;base64,AAAA'; };

/* ---------- Canvas 2D 垫片 ---------- */
function Ctx2DShim(canvas) {
  this.canvas = canvas;
  this.imageSmoothingEnabled = true;
  this.imageSmoothingQuality = 'low';
  this.globalAlpha = 1;
  this.fillStyle = '#000';
  this.strokeStyle = '#000';
  this.lineWidth = 1;
}
Ctx2DShim.prototype.createImageData = function (w, h) {
  return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
};
Ctx2DShim.prototype.getImageData = function (x, y, w, h) {
  return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
};
Ctx2DShim.prototype.putImageData = function () {};
Ctx2DShim.prototype.drawImage = function () {};
Ctx2DShim.prototype.clearRect = function () {};
Ctx2DShim.prototype.fillRect = function () {};
Ctx2DShim.prototype.strokeRect = function () {};
Ctx2DShim.prototype.beginPath = function () {};
Ctx2DShim.prototype.moveTo = function () {};
Ctx2DShim.prototype.lineTo = function () {};
Ctx2DShim.prototype.stroke = function () {};
Ctx2DShim.prototype.fill = function () {};
Ctx2DShim.prototype.arc = function () {};

/* ---------- Document ---------- */
function Document() {
  Node.call(this, 9);
  this._all = [];

  const html = new Element('html');
  this.documentElement = html;
  this.body = new Element('body');
  this.head = new Element('head');
  appendChild(html, this.head, this);
  appendChild(html, this.body, this);

  this.readyState = 'complete';
}
Document.prototype = Object.create(Node.prototype);
Document.prototype.constructor = Document;
Document.prototype.createElement = function (tag) {
  const el = new Element(tag);
  el.ownerDocument = this;
  this._all.push(el);
  return el;
};
Document.prototype.createTextNode = function (t) {
  const n = new TextNode(t);
  n.ownerDocument = this;
  return n;
};
Document.prototype.createDocumentFragment = function () {
  const f = new Element('#fragment');
  f.ownerDocument = this;
  return f;
};
Document.prototype.getElementById = function (id) {
  for (const el of this._all) {
    if (el.nodeType === 1 && el.id === id) return el;
  }
  return null;
};
Document.prototype.querySelectorAll = function (sel) {
  return this._all.filter(el => el.nodeType === 1 && isConnected(el, this) && matches(el, sel));
};
Document.prototype.querySelector = function (sel) {
  const all = this.querySelectorAll(sel);
  return all.length ? all[0] : null;
};
Document.prototype.getElementsByTagName = function (tag) {
  return this.querySelectorAll(tag);
};

/* 判断元素是否仍挂在文档树上（排除 innerHTML 替换后遗留的游离节点） */
function isConnected(el, doc) {
  let n = el;
  while (n) {
    if (n === doc) return true;
    n = n.parentNode;
  }
  return false;
}

/* ---------- 装载 HTML ---------- */
function loadHTML(htmlText) {
  const doc = new Document();
  const nodes = parseHTML(htmlText, doc);
  for (const n of nodes) {
    if (n.nodeType === 1 && n.tagName === 'HTML') {
      doc.children = [];
      doc.documentElement = n;
      n.parentNode = doc;
      doc.children.push(n);
      if (!doc._all.includes(n)) doc._all.push(n);
      const heads = n.querySelectorAll('head');
      const bodies = n.querySelectorAll('body');
      if (heads.length) doc.head = heads[0];
      if (bodies.length) doc.body = bodies[0];
      break;
    }
  }
  return doc;
}

module.exports = { loadHTML, Document, Element, Node, TextNode, matches, parseHTML };

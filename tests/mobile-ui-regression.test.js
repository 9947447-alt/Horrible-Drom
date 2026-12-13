// Phase 8 移动端 bug 修复与 Phase 7 非重大遗留项清理回归测试（零第三方依赖）。
// 运行：node --test tests/mobile-ui-regression.test.js

import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createRun, build, checkBuild } from '../src/game/index.js';
import {
  getDockCatalog,
  getPlacementPreviewInfo,
  createDock,
  createMobileBuildSheet,
} from '../src/ui/dock.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const VOID_TAGS = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'path', 'circle', 'rect', 'line', 'polygon', 'polyline', 'ellipse']);

class MockElement {
  constructor(tag = 'div') {
    this.tagName = String(tag).toUpperCase();
    this.attrs = new Map();
    this.children = [];
    this.parentElement = null;
    this._text = '';
    this._hidden = false;
    this._listeners = new Map();
    this._style = new Map();
    this.style = {
      setProperty: (k, v) => this._style.set(k, String(v)),
      getPropertyValue: (k) => this._style.get(k) || '',
    };
    this.dataset = new Proxy({}, {
      get: (_, prop) => this.getAttribute(`data-${String(prop).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`) ?? undefined,
      set: (_, prop, val) => {
        this.setAttribute(`data-${String(prop).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`, String(val));
        return true;
      },
    });
    this.classList = {
      add: (...names) => {
        const set = new Set((this.getAttribute('class') || '').split(/\s+/).filter(Boolean));
        names.forEach((n) => set.add(n));
        this.setAttribute('class', [...set].join(' '));
      },
      remove: (...names) => {
        const set = new Set((this.getAttribute('class') || '').split(/\s+/).filter(Boolean));
        names.forEach((n) => set.delete(n));
        this.setAttribute('class', [...set].join(' '));
      },
      toggle: (name, force) => {
        const has = this.classList.contains(name);
        const next = force === undefined ? !has : Boolean(force);
        if (next) this.classList.add(name);
        else this.classList.remove(name);
        return next;
      },
      contains: (name) => (this.getAttribute('class') || '').split(/\s+/).includes(name),
    };
  }

  get className() { return this.getAttribute('class') || ''; }
  set className(val) { this.setAttribute('class', String(val || '')); }
  get hidden() { return this._hidden || this.attrs.has('hidden'); }
  set hidden(val) {
    this._hidden = Boolean(val);
    if (this._hidden) this.attrs.set('hidden', '');
    else this.attrs.delete('hidden');
  }
  get firstElementChild() { return this.children[0] || null; }
  get textContent() {
    if (!this.children.length) return this._text;
    return this._text + this.children.map((c) => c.textContent).join('');
  }
  set textContent(val) {
    this.children = [];
    this._text = String(val ?? '');
  }
  get innerHTML() { return this._rawHtml || ''; }
  set innerHTML(html) {
    this._rawHtml = String(html || '');
    this.children = [];
    this._text = '';
    parseHtmlInto(this, this._rawHtml);
  }
  appendChild(child) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  setAttribute(name, value) {
    const key = String(name).toLowerCase();
    this.attrs.set(key, String(value));
    if (key === 'hidden') this._hidden = true;
  }
  getAttribute(name) {
    const key = String(name).toLowerCase();
    return this.attrs.has(key) ? this.attrs.get(key) : null;
  }
  hasAttribute(name) { return this.attrs.has(String(name).toLowerCase()); }
  removeAttribute(name) {
    const key = String(name).toLowerCase();
    this.attrs.delete(key);
    if (key === 'hidden') this._hidden = false;
  }
  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    const list = this._listeners.get(type);
    if (!list) return;
    const idx = list.indexOf(fn);
    if (idx >= 0) list.splice(idx, 1);
  }
  matches(selector) {
    return selector.split(',').some((part) => matchSimple(this, part.trim()));
  }
  querySelectorAll(selector) {
    const out = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (matchDescendant(child, selector, this)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  scrollIntoView() {}
}

function matchSimple(el, sel) {
  if (!sel) return false;
  let rest = sel;
  const tagMatch = /^([a-zA-Z0-9_-]+)/.exec(rest);
  if (tagMatch) {
    if (el.tagName !== tagMatch[1].toUpperCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }
  const tokens = rest.match(/(\.[a-zA-Z0-9_-]+|\[[^\]]+\])/g) || [];
  for (const tok of tokens) {
    if (tok.startsWith('.')) {
      if (!el.classList.contains(tok.slice(1))) return false;
    } else if (tok.startsWith('[')) {
      const m = /^\[([^=\]]+)(?:=["']?([^"'\]]*)["']?)?\]$/.exec(tok);
      if (!m) return false;
      const [, attr, val] = m;
      if (val === undefined) {
        if (!el.hasAttribute(attr)) return false;
      } else if (el.getAttribute(attr) !== val) {
        return false;
      }
    }
  }
  return true;
}

function matchDescendant(el, selector, root) {
  return selector.split(',').some((branch) => {
    const parts = branch.trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return false;
    if (!matchSimple(el, parts[parts.length - 1])) return false;
    let cur = el.parentElement;
    for (let i = parts.length - 2; i >= 0; i -= 1) {
      let found = false;
      while (cur && cur !== root.parentElement) {
        if (matchSimple(cur, parts[i])) {
          found = true;
          cur = cur.parentElement;
          break;
        }
        cur = cur.parentElement;
      }
      if (!found) return false;
    }
    return true;
  });
}

function parseHtmlInto(root, html) {
  const stack = [root];
  const tokenRe = /<(\/)?([a-zA-Z0-9_-]+)([^>]*)>|([^<]+)/g;
  let match;
  while ((match = tokenRe.exec(html)) !== null) {
    const [, isClose, tagName, rawAttrs, text] = match;
    const parent = stack[stack.length - 1];
    if (text !== undefined) {
      if (text.trim()) parent._text += text;
      continue;
    }
    const lower = tagName.toLowerCase();
    if (isClose) {
      for (let i = stack.length - 1; i >= 1; i -= 1) {
        if (stack[i].tagName === lower.toUpperCase()) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const node = new MockElement(lower);
    const selfClosing = rawAttrs.trim().endsWith('/') || VOID_TAGS.has(lower);
    const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let am;
    while ((am = attrRe.exec(rawAttrs)) !== null) {
      if (am[1] === '/') continue;
      const val = am[2] ?? am[3] ?? am[4] ?? '';
      node.setAttribute(am[1], val);
    }
    parent.appendChild(node);
    if (!selfClosing) stack.push(node);
  }
}

function withMockDocument(fn) {
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement: (tag) => new MockElement(tag),
    addEventListener() {},
    removeEventListener() {},
  };
  try {
    return fn();
  } finally {
    globalThis.document = prevDoc;
  }
}

test('P7-01 回归：桌面 buildCardHtml 与移动端卡片模板初始即含 data-state-code 且状态一致', () => {
  withMockDocument(() => {
    const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 81, autoBed: true });
    state.player.dream = 120;
    state.player.reagent = 2;

    const dock = createDock({ getState: () => state });
    dock.update(state, { contractActive: true });
    const desktopStates = dock.el.querySelectorAll('[data-build-state]');
    assert.ok(desktopStates.length > 0, '桌面卡片须渲染状态节点');
    for (const node of desktopStates) {
      assert.equal(node.getAttribute('data-state-code'), node.getAttribute('data-build-state'), '桌面初始 data-state-code 须与 data-build-state 对齐');
    }

    const mobile = createMobileBuildSheet({ getState: () => state, onBuild() {}, onBuildAt() {} });
    mobile.openArm('tower');
    mobile.update(state, { contractActive: true });
    const mobileStates = mobile.el.querySelectorAll('[data-mc-state]');
    assert.ok(mobileStates.length > 0, '移动卡片须渲染状态节点');
    for (const node of mobileStates) {
      assert.equal(node.getAttribute('data-state-code'), node.getAttribute('data-build-state'), '移动 data-state-code 须与 data-build-state 对齐');
    }
  });

  const dockSrc = readFileSync(path.join(ROOT, 'src/ui/dock.js'), 'utf8');
  assert.match(dockSrc, /function buildCardHtml[\s\S]*?data-state-code="/, 'buildCardHtml 初始模板须写入 data-state-code');
  assert.match(dockSrc, /data-mc-state\s+data-state-code="ready"/, '移动卡片初始模板须写入 data-state-code');
});

test('P7-02 回归：getPlacementPreviewInfo 显式传 tile=null 不回退 hoverTile/pendingTile，省略参数仍兼容回退', () => {
  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 82, autoBed: true });
  state.player.dream = 1000;
  state.player.reagent = 100;

  const freeTiles = [];
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      if (checkBuild(state, 'acid', {}, { x, y }).ok) freeTiles.push({ x, y });
    }
  }
  const anchor = freeTiles.find((t) => freeTiles.some((o) => Math.abs(o.x - t.x) === 1 && Math.abs(o.y - t.y) === 1));
  const diag = freeTiles.find((o) => Math.abs(o.x - anchor.x) === 1 && Math.abs(o.y - anchor.y) === 1);
  assert.ok(anchor && diag, 'room-301 应存在对角空格');
  assert.equal(build(state, 'acid', { stage: 1 }, anchor).ok, true);

  state.ui.hoverTile = diag;
  state.ui.pendingTile = diag;
  const catalyst = getDockCatalog().find((i) => i.type === 'catalyst');

  const explicitNull = getPlacementPreviewInfo(catalyst, state, null, null);
  assert.equal(explicitNull.tile, null, '显式传入 tile=null 时不得回退到 hoverTile/pendingTile');
  assert.deepEqual(explicitNull.tileSuggestions, [], 'arm 模式下显式传入 null 不应误报陈旧邻格建议');

  const omittedTile = getPlacementPreviewInfo(catalyst, state);
  assert.deepEqual(omittedTile.tile, diag, '省略第 4 参数时仍保持兼容回退到 hoverTile/pendingTile');
  assert.ok(omittedTile.tileSuggestions.length > 0, '回退态应正常产出邻格建议');
});

test('BUG-01 & BUG-02 回归：移动端/窄屏弹窗切换 hd-pop-in 动画且不隐藏档案卡费用', () => {
  const responsiveCss = readFileSync(path.join(ROOT, 'styles/responsive.css'), 'utf8');
  assert.match(
    responsiveCss,
    /@media\s*\(max-width:\s*1024px\),\s*\(max-height:\s*640px\)[\s\S]*?\.hd-ui:not\(\.hd-reduce-motion\)\s*\.hud-banner,\s*\.hd-ui:not\(\.hd-reduce-motion\)\s*\.inspector\s*\{[\s\S]*?animation-name:\s*hd-pop-in;/,
    '窄屏断点须将 .hud-banner 与 .inspector 动效切为不含 translateX(-50%) 的 hd-pop-in',
  );
  assert.equal(
    /\.inspector__actions\s+\.btn__cost[\s\S]{0,80}display:\s*none/.test(responsiveCss),
    false,
    '移动端不得将档案卡按钮费用/拆除返还隐藏',
  );
});

test('BUG-03 & BUG-05 回归：移动端半开抽屉分类栏防压缩与反应芯片字号 >= 12px', () => {
  const hudCss = readFileSync(path.join(ROOT, 'styles/hud.css'), 'utf8');
  assert.match(hudCss, /\.mbuild-tabs\s*\{[\s\S]*?flex:\s*none;[\s\S]*?min-height:\s*(?:4[4-9]|[5-9][0-9])px/, '.mbuild-tabs 须设置 flex: none 与 >= 44px 高度防止半开档压缩');
  assert.match(hudCss, /\.mbuild-rxn__chip\s+small\s*\{[\s\S]*?font-size:\s*12px/, '邻格反应芯片 small 须显式 >= 12px');

  const stylesDir = path.join(ROOT, 'styles');
  for (const file of readdirSync(stylesDir).filter((f) => f.endsWith('.css'))) {
    const css = readFileSync(path.join(stylesDir, file), 'utf8');
    const sub12 = css.match(/font-size:\s*(?:[0-9]|1[01])px\b/g);
    assert.equal(sub12, null, `${file} 不得出现小于 12px 的字号: ${sub12}`);
  }
});

test('BUG-04 & P7-03 回归：触控热区 >= 44px、弹窗按钮 >= 44px、桌面右栏避让建造坞', () => {
  const hudCss = readFileSync(path.join(ROOT, 'styles/hud.css'), 'utf8');
  assert.match(hudCss, /\.hud-left,\s*\.hd-ui\s*\.hud-right\s*\{[\s\S]*?bottom:\s*168px;/, '桌面侧栏默认底距须 >= 168px 以避开 154px 建造坞');
  assert.match(hudCss, /\.build-card\s*\{[\s\S]*?min-width:\s*150px;/, '桌面建造卡最小宽度须保障名称与缺资源文案不被裁切');

  const responsiveCss = readFileSync(path.join(ROOT, 'styles/responsive.css'), 'utf8');
  assert.match(
    responsiveCss,
    /@media\s*\(hover:\s*none\),\s*\(pointer:\s*coarse\)[\s\S]*?\.btn--sm\s*\{\s*min-height:\s*44px;\s*\}[\s\S]*?\.btn--xs\s*\{\s*min-height:\s*44px;\s*\}/,
    '触控设备下 .btn--sm / .btn--xs 热区须 >= 44px',
  );

  const overlaysCss = readFileSync(path.join(ROOT, 'styles/overlays.css'), 'utf8');
  assert.match(overlaysCss, /\.help-tab\s*\{[^}]*min-height:\s*44px/, '移动端 help-tab 热区须 >= 44px');
  assert.match(overlaysCss, /\.help-chapters-btn\s*\{[^}]*min-height:\s*44px/, '移动端章节入口按钮热区须 >= 44px');
  assert.match(overlaysCss, /\.tut-chapter-btn\s*\{[^}]*min-height:\s*44px/, '移动端教程章节按钮热区须 >= 44px');
});

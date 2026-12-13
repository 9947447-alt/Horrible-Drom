// Phase 7 建造菜单翻新与元素标识契约测试（零第三方依赖）。
// 运行：node --test tests/build-menu-contract.test.js

import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CONFIG,
  getBuildingSellRefund,
  getRoomFloorMeta,
} from '../src/content/index.js';
import {
  createRun,
  build,
  checkBuild,
} from '../src/game/index.js';
import { computeReactionPairs } from '../src/game/reactions.js';
import {
  MOBILE_DOCK_TABS,
  getDockCatalog,
  getCatalogBySubCategory,
  getNeighborReactionSuggestions,
  cardBuildInfo,
  getBuildCardState,
  getItemPreviewRange,
  getPlacementPreviewInfo,
  createDock,
  createMobileBuildSheet,
} from '../src/ui/dock.js';
import { createInspector } from '../src/ui/inspector.js';
import { disabledReasonForResource } from '../src/ui/kit.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const VOID_TAGS = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'path', 'circle', 'rect', 'line', 'polygon', 'polyline', 'ellipse']);

function decodeHtml(str) {
  return String(str || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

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

  hasAttribute(name) {
    return this.attrs.has(String(name).toLowerCase());
  }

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

  dispatchClick(target = this) {
    const event = { target, stopPropagation() {}, preventDefault() {} };
    let cur = this;
    while (cur) {
      const fns = cur._listeners.get('click') || [];
      fns.forEach((fn) => fn(event));
      cur = cur.parentElement;
    }
  }

  contains(other) {
    if (other === this) return true;
    return this.children.some((c) => c.contains(other));
  }

  matches(selector) {
    return selector.split(',').some((part) => matchSimple(this, part.trim()));
  }

  closest(selector) {
    let cur = this;
    while (cur) {
      if (cur.matches(selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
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

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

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
      const decoded = decodeHtml(text);
      if (decoded.trim()) parent._text += decoded;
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
      node.setAttribute(am[1], decodeHtml(val));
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

test('元素标识契约：桌面与移动均提供唯一 data-build-* 标识，六个分类与 MOBILE_DOCK_TABS 严格一致', () => {
  withMockDocument(() => {
    const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 71, autoBed: true });
    state.player.dream = 500;
    state.player.reagent = 80;

    const host = new MockElement('div');
    const dock = createDock({ getState: () => state, onBuild() {}, onCancel() {} });
    const mobile = createMobileBuildSheet({ getState: () => state, onBuild() {}, onBuildAt() {} });
    const inspector = createInspector({ onUpgrade() {}, onEvolve() {}, onSell() {}, onDeselect() {} });
    host.appendChild(dock.el);
    host.appendChild(mobile.el);
    host.appendChild(inspector.el);

    // 桌面激活、移动停用契约：全页面唯一
    dock.update(state, { contractActive: true });
    mobile.openArm('tower');
    mobile.update(state, { contractActive: false });

    assert.equal(host.querySelectorAll('[data-build-dock]').length, 1, '桌面模式下 data-build-dock 须唯一');
    assert.equal(host.querySelectorAll('[data-build-preview]').length, 1, '桌面模式下 data-build-preview 须唯一');

    const desktopTabs = host.querySelectorAll('[data-build-tab]').map((el) => el.getAttribute('data-build-tab'));
    assert.deepEqual(desktopTabs, MOBILE_DOCK_TABS.map((t) => t.id), '桌面 6 分类须与 MOBILE_DOCK_TABS 一致');

    // 遍历 6 分类，校验每个目录条目的 data-build-item / data-build-cost / data-build-state 均存在且唯一
    const seenDesktopItems = new Set();
    for (const tab of MOBILE_DOCK_TABS) {
      dock.setCategory(tab.id);
      const expected = getCatalogBySubCategory(tab.id).map((item) => item.type);
      const cards = host.querySelectorAll('[data-build-item]');
      const types = cards.map((el) => el.getAttribute('data-build-item'));
      assert.deepEqual(types, expected, `桌面分类 ${tab.id} 卡片标识应与目录一致`);
      for (const card of cards) {
        const type = card.getAttribute('data-build-item');
        assert.equal(seenDesktopItems.has(type), false, `桌面条目标识 ${type} 不得重复`);
        seenDesktopItems.add(type);
        assert.equal(card.querySelectorAll('[data-build-cost]').length, 1, `${type} 须有唯一 data-build-cost`);
        assert.equal(card.querySelectorAll('[data-build-state]').length, 1, `${type} 须有唯一 data-build-state`);
      }
    }
    assert.equal(seenDesktopItems.size, getDockCatalog().length, '桌面 6 分类须完整覆盖 getDockCatalog');

    // 切换到移动激活、桌面停用契约：全页面依然唯一
    dock.update(state, { contractActive: false });
    mobile.update(state, { contractActive: true });
    assert.equal(host.querySelectorAll('[data-build-dock]').length, 1, '移动模式下 data-build-dock 须唯一');
    assert.equal(host.querySelectorAll('[data-build-preview]').length, 1, '移动模式下 data-build-preview 须唯一');

    const mobileTabs = host.querySelectorAll('[data-build-tab]').map((el) => el.getAttribute('data-build-tab'));
    assert.deepEqual(mobileTabs, MOBILE_DOCK_TABS.map((t) => t.id), '移动 6 分类须与 MOBILE_DOCK_TABS 一致');

    const seenMobileItems = new Set();
    for (const tab of MOBILE_DOCK_TABS) {
      const tabBtn = mobile.el.querySelector(`[data-ms-tab="${tab.id}"]`);
      assert.ok(tabBtn, `移动分类按钮 ${tab.id} 存在`);
      tabBtn.dispatchClick(tabBtn);
      const expected = getCatalogBySubCategory(tab.id).map((item) => item.type);
      const cards = host.querySelectorAll('[data-build-item]');
      const types = cards.map((el) => el.getAttribute('data-build-item'));
      assert.deepEqual(types, expected, `移动分类 ${tab.id} 卡片标识应与目录一致`);
      for (const card of cards) {
        const type = card.getAttribute('data-build-item');
        assert.equal(seenMobileItems.has(type), false, `移动条目标识 ${type} 不得重复`);
        seenMobileItems.add(type);
        assert.equal(card.querySelectorAll('[data-build-cost]').length, 1, `移动 ${type} 须有唯一 data-build-cost`);
        assert.equal(card.querySelectorAll('[data-build-state]').length, 1, `移动 ${type} 须有唯一 data-build-state`);
      }
    }
    assert.equal(seenMobileItems.size, getDockCatalog().length, '移动 6 分类须完整覆盖 getDockCatalog');

    // 档案卡拆除入口标识唯一
    const placed = build(state, 'acid', { stage: 1 }, { x: 2, y: 2 });
    assert.equal(placed.ok, true);
    state.ui.selectedBuildingId = placed.id;
    inspector.update(state);
    assert.equal(host.querySelectorAll('[data-build-demolish]').length, 1, '档案卡拆除入口 data-build-demolish 须唯一');
  });
});

test('缺资源、冷却与数量上限状态严格复用 disabledReasonForResource 且标明资源与差额', () => {
  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 72, autoBed: true });
  const catalog = getDockCatalog();
  const acid = catalog.find((i) => i.type === 'acid');
  const cryo = catalog.find((i) => i.type === 'cryo_turret');
  const acc = catalog.find((i) => i.type === 'accelerator');
  const box = catalog.find((i) => i.type === 'blind_box');

  // 1) 仅缺梦能
  state.player.dream = 5;
  state.player.reagent = 50;
  const acidInfo = cardBuildInfo(acid, state, 1);
  const acidState = getBuildCardState(acid, state, 1);
  assert.equal(acidState.status, 'poor');
  assert.equal(acidState.label, disabledReasonForResource(state, acidInfo.cost));
  assert.match(acidState.label, /缺梦能\s+\d+/);

  // 2) 仅缺试剂
  state.player.dream = 1000;
  state.player.reagent = 1;
  const cryoInfo = cardBuildInfo(cryo, state);
  const cryoState = getBuildCardState(cryo, state);
  assert.equal(cryoState.status, 'poor');
  assert.equal(cryoState.label, disabledReasonForResource(state, cryoInfo.cost));
  assert.match(cryoState.label, /缺试剂\s+\d+/);

  // 3) 梦能与试剂同时不足
  state.player.dream = 10;
  state.player.reagent = 1;
  const bothState = getBuildCardState(cryo, state);
  assert.equal(bothState.status, 'poor');
  assert.equal(bothState.label, disabledReasonForResource(state, cryoInfo.cost));
  assert.match(bothState.label, /缺梦能\s+\d+.*缺试剂\s+\d+/);

  // 4) 冷却态（盲盒）
  state.player.dream = 1000;
  state.player.freeBlindBoxes = 0;
  state.now = 10;
  state.player.blindBoxReadyAt = 18.4;
  const boxState = getBuildCardState(box, state);
  assert.equal(boxState.status, 'cooldown');
  assert.match(boxState.label, /冷却\s+9s/);

  // 5) 数量上限态（accelerator 限 2）
  state.buildings.push(
    { id: 'acc-a', type: 'accelerator', level: 1, tile: { x: 1, y: 1 } },
    { id: 'acc-b', type: 'accelerator', level: 1, tile: { x: 2, y: 1 } },
  );
  const accState = getBuildCardState(acc, state);
  assert.equal(accState.status, 'limit');
  assert.match(accState.label, /已达上限\s+2\/2/);

  // 6) DOM 卡片内 [data-build-state] 文案与 disabledReasonForResource 严格一致
  withMockDocument(() => {
    state.player.dream = 10;
    state.player.reagent = 1;
    const dock = createDock({ getState: () => state });
    dock.update(state, { contractActive: true });
    const cryoCard = dock.el.querySelector('[data-build-item="cryo_turret"]');
    const stateNode = cryoCard?.querySelector('[data-build-state]');
    assert.ok(stateNode, '桌面卡片应渲染 data-build-state');
    assert.equal(stateNode.getAttribute('data-build-state'), 'poor');
    assert.equal(stateNode.textContent, disabledReasonForResource(state, cryoInfo.cost));
  });
});

test('放置预览复用 getNeighborReactionSuggestions、与真实反应链规则一致且严格只读', () => {
  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 73, autoBed: true });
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
  assert.ok(anchor && diag, 'room-301 应存在对角相邻空格');

  assert.equal(build(state, 'acid', { stage: 1 }, anchor).ok, true);

  const catalystItem = getDockCatalog().find((i) => i.type === 'catalyst');
  const snapshotBefore = JSON.stringify(state);
  const preview = getPlacementPreviewInfo(catalystItem, state, null, diag);
  const directSuggestions = getNeighborReactionSuggestions(state, diag);
  assert.equal(JSON.stringify(state), snapshotBefore, '放置预览不得突变模拟 state');

  assert.ok(preview.range.value > 0, '有范围设备预览应读取真实作用范围');
  assert.equal(preview.range.value, getItemPreviewRange(catalystItem, state).value);
  assert.deepEqual(preview.tileSuggestions, directSuggestions, '预览邻格建议须直接复用 getNeighborReactionSuggestions');
  assert.ok(
    preview.matchingReactions.some((r) => r.reactionId === 'catalytic_oxidation'),
    '对角相邻放置催化台应预测到催化氧化反应链',
  );

  // 与真实模拟 computeReactionPairs 对齐验证
  const meta = getRoomFloorMeta('room-301');
  const simulatedPairs = computeReactionPairs(
    [...state.buildings, { id: 'sim-cat', type: 'catalyst', level: 1, tile: diag }],
    meta.doorPointLocal,
  );
  assert.ok(
    simulatedPairs.some((p) => p.id === 'catalytic_oxidation'),
    '真实模拟反应链亦应对角触发催化氧化，与预览完全一致',
  );

  // 静态守卫：dock.js 预览函数复用 getNeighborReactionSuggestions
  const dockSrc = readFileSync(path.join(ROOT, 'src/ui/dock.js'), 'utf8');
  assert.match(dockSrc, /function getPlacementPreviewInfo[\s\S]*?getNeighborReactionSuggestions\(/, 'getPlacementPreviewInfo 须复用 getNeighborReactionSuggestions');
});

test('档案卡拆除入口常显返还金额并严格从 src/content 读取返还规则', () => {
  withMockDocument(() => {
    const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 74, autoBed: true });
    state.player.dream = 1000;
    state.player.reagent = 50;
    const placed = build(state, 'cryo_turret', {}, { x: 2, y: 2 });
    assert.equal(placed.ok, true);
    state.ui.selectedBuildingId = placed.id;

    const inspector = createInspector({ onUpgrade() {}, onEvolve() {}, onSell() {}, onDeselect() {} });
    inspector.update(state);

    const demolishBtn = inspector.el.querySelector('[data-build-demolish]');
    assert.ok(demolishBtn, '档案卡应常显 data-build-demolish 拆除入口');

    const building = state.buildings.find((b) => b.id === placed.id);
    const refund = getBuildingSellRefund(building);
    assert.ok(demolishBtn.textContent.includes(String(refund.dream)), `拆除入口应显示梦能返还 ${refund.dream}`);
    if (refund.reagent > 0) {
      assert.ok(demolishBtn.textContent.includes(String(refund.reagent)), `拆除入口应显示试剂返还 ${refund.reagent}`);
    }
    assert.ok(
      demolishBtn.getAttribute('data-tip').includes(`${Math.round(CONFIG.sellRefund * 100)}%`),
      '拆除提示比例须来自 CONFIG.sellRefund',
    );
  });

  const inspectorSrc = readFileSync(path.join(ROOT, 'src/ui/inspector.js'), 'utf8');
  assert.equal(/（50%）/.test(inspectorSrc), false, 'inspector.js 不得手写 50% 返还比例');
  assert.match(inspectorSrc, /CONFIG\.sellRefund/, 'inspector.js 须读取 CONFIG.sellRefund');
});

test('移动端抽屉支持半开/全开两档切换，且样式遵守半开不遮门、热区 >= 44px 与字号 >= 12px', () => {
  withMockDocument(() => {
    const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 75, autoBed: true });
    const mobile = createMobileBuildSheet({ getState: () => state, onBuild() {}, onBuildAt() {} });
    mobile.openArm('tower');
    assert.equal(mobile.getSnap(), 'half', '移动端抽屉打开时默认处于半开档');
    assert.equal(mobile.el.getAttribute('data-sheet-snap'), 'half');

    const snapBtn = mobile.el.querySelector('[data-ms-snap]');
    assert.ok(snapBtn, '应提供半开/全开切换按钮');
    snapBtn.dispatchClick(snapBtn);
    assert.equal(mobile.getSnap(), 'full', '点击后应切换到全开档');
    assert.equal(mobile.el.getAttribute('data-sheet-snap'), 'full');

    snapBtn.dispatchClick(snapBtn);
    assert.equal(mobile.getSnap(), 'half', '再次点击应切回半开档');
  });

  const hudCss = readFileSync(path.join(ROOT, 'styles/hud.css'), 'utf8');
  assert.match(hudCss, /\.mbuild-sheet\.is-half[\s\S]*?252px/, '半开档高度上限须控制在 252px 内以避开 390×844 宿舍门区域');
  assert.match(hudCss, /\.mbuild-sheet\.is-full[\s\S]*?620px/, '全开档应提供充分展开高度');
  assert.match(hudCss, /\.mbuild-tab\s*\{[\s\S]*?min-height:\s*44px/, '移动端分类热区须 >= 44px');
  assert.match(hudCss, /\.mbuild-snap-btn[\s\S]*?min-height:\s*44px/, '移动端两档切换按钮热区须 >= 44px');
  assert.match(hudCss, /@media\s*\(\s*prefers-reduced-motion:\s*no-preference\s*\)/, '动效须尊重 prefers-reduced-motion');

  const stylesDir = path.join(ROOT, 'styles');
  for (const file of readdirSync(stylesDir).filter((f) => f.endsWith('.css'))) {
    const css = readFileSync(path.join(stylesDir, file), 'utf8');
    const sub12 = css.match(/font-size:\s*(?:[0-9]|1[01])px\b/g);
    assert.equal(sub12, null, `${file} 不得出现小于 12px 的字号: ${sub12}`);
  }
});

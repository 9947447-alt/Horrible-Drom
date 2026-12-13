// Phase 5 遗留清理与渲染守卫单元测试（零第三方依赖）。
// 运行：node --test tests/tutorial-phase5.test.js

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CONFIG,
  ROOMS,
  getBuildDef,
  getDoorRepairCost,
  getRoom,
  isBuildableTile,
} from '../src/content/index.js';
import { createRun, build } from '../src/game/index.js';
import { createTutorialMachine, TUTORIAL_STATUS } from '../src/tutorial/state.js';
import { GUIDED_TUTORIAL_STEPS, getContextualHint } from '../src/tutorial/steps.js';
import { createTutorialTriggerBridge } from '../src/tutorial/triggers.js';
import { renderOverlay } from '../src/ui/overlays.js';
import { createUI } from '../src/ui/index.js';
import { createInspector } from '../src/ui/inspector.js';
import { disabledReasonForResource } from '../src/ui/kit.js';
import { createCameraState, createView } from '../src/render/layout.js';
import { drawMinimap } from '../src/render/minimap.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const VOID_TAGS = new Set([
  'br', 'hr', 'img', 'input', 'meta', 'link', 'path', 'circle', 'rect', 'line',
  'polygon', 'polyline', 'ellipse',
]);

class MockElement {
  constructor(tag = 'div', ownerDocument = null) {
    this.tagName = String(tag).toUpperCase();
    this.ownerDocument = ownerDocument;
    this.attrs = new Map();
    this.children = [];
    this.parentElement = null;
    this._text = '';
    this._rawHtml = '';
    this._hidden = false;
    this._listeners = new Map();
    this._rect = { left: 20, top: 20, width: 120, height: 48 };
    this.style = {
      setProperty: (k, v) => { this.style[k] = String(v); },
      getPropertyValue: (k) => this.style[k] || '',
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
  get firstElementChild() { return this.children[0] || null; }
  get hidden() { return this._hidden || this.attrs.has('hidden'); }
  set hidden(val) {
    this._hidden = Boolean(val);
    if (this._hidden) this.attrs.set('hidden', '');
    else this.attrs.delete('hidden');
  }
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
    child.ownerDocument = this.ownerDocument;
    this.children.push(child);
    return child;
  }
  prepend(...nodes) {
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
      const child = nodes[i];
      child.parentElement = this;
      child.ownerDocument = this.ownerDocument;
      this.children.unshift(child);
    }
  }
  replaceChildren(...nodes) {
    this.children = [];
    for (const child of nodes) this.appendChild(child);
  }
  remove() {
    if (this.parentElement) {
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
    }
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
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  getBoundingClientRect() { return { ...this._rect }; }
  focus() {}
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

function decodeHtml(str) {
  return String(str || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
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
    const node = new MockElement(lower, root.ownerDocument);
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
  const prevWin = globalThis.window;
  const storageMap = new Map();
  const storage = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => { storageMap.set(k, String(v)); },
    removeItem: (k) => { storageMap.delete(k); },
    clear: () => { storageMap.clear(); },
  };
  const doc = {
    head: null,
    body: null,
    activeElement: null,
    defaultView: {
      innerWidth: 1280,
      innerHeight: 720,
      localStorage: storage,
      matchMedia: () => ({ matches: false }),
      addEventListener() {},
      removeEventListener() {},
    },
    createElement: (tag) => new MockElement(tag, doc),
    addEventListener() {},
    removeEventListener() {},
  };
  doc.head = new MockElement('head', doc);
  doc.body = new MockElement('body', doc);
  globalThis.document = doc;
  globalThis.window = doc.defaultView;
  try {
    return fn(doc, storage);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
}

function findFreeTile(state) {
  const room = getRoom(state.roomId);
  const occupied = new Set((state.buildings || []).filter((b) => b.tile).map((b) => `${b.tile.x},${b.tile.y}`));
  for (let y = 0; y < room.h; y += 1) {
    for (let x = 0; x < room.w; x += 1) {
      if (isBuildableTile(room, { x, y }) && !occupied.has(`${x},${y}`)) return { x, y };
    }
  }
  return null;
}

test('Phase 3-1：教程结算打开难度弹窗优先保留玩家进教程前选择的难度', () => {
  withMockDocument(() => {
    const tutState = { mode: 'tutorial', difficulty: 'easy', screen: 'game', phase: 'victory' };
    const overlayNightmare = renderOverlay({ name: 'difficulty' }, {
      state: tutState,
      preferredDifficulty: 'nightmare',
      closeOverlay() {},
      call() {},
      pickDifficulty() {},
    });
    const selectedNightmare = overlayNightmare.querySelector('[data-diff="nightmare"]');
    const selectedEasy = overlayNightmare.querySelector('[data-diff="easy"]');
    assert.ok(selectedNightmare.classList.contains('is-selected'), '应高亮进教程前选中的 nightmare');
    assert.equal(selectedNightmare.getAttribute('aria-pressed'), 'true');
    assert.equal(selectedEasy.classList.contains('is-selected'), false);

    // 未提供记录时默认 normal 而非教程局 easy
    const overlayDefault = renderOverlay({ name: 'difficulty' }, {
      state: tutState,
      preferredDifficulty: null,
      closeOverlay() {},
      call() {},
      pickDifficulty() {},
    });
    assert.ok(overlayDefault.querySelector('[data-diff="normal"]').classList.contains('is-selected'));
    assert.equal(overlayDefault.querySelector('[data-diff="easy"]').classList.contains('is-selected'), false);

    // 非教程局继续使用 state.difficulty
    const overlayClassic = renderOverlay({ name: 'difficulty' }, {
      state: { mode: 'classic', difficulty: 'abyss', screen: 'menu' },
      preferredDifficulty: 'easy',
      closeOverlay() {},
      call() {},
      pickDifficulty() {},
    });
    assert.ok(overlayClassic.querySelector('[data-diff="abyss"]').classList.contains('is-selected'));
  });
});

test('Phase 3-2：guide 进行中即使清除了 hd-tutorial-seen-v1 开经典局也不弹旧教程面板；not-started 冒烟路径保持不变', () => {
  withMockDocument((doc, storage) => {
    const rootInProgress = doc.createElement('div');
    const uiInProgress = createUI({
      root: rootInProgress,
      autoStyles: false,
      actions: {},
      getGuideSnapshot: () => ({ status: TUTORIAL_STATUS.IN_PROGRESS, stepId: 'guide.p3.firstTurret' }),
      getTutorial: () => ({ guide: { status: TUTORIAL_STATUS.IN_PROGRESS, stepId: 'guide.p3.firstTurret' }, hints: {}, chaptersRead: [] }),
    });
    const classicRun = createRun({ mode: 'classic', difficulty: 'normal', seed: 1001, roomId: 'room-301', autoBed: true });
    classicRun.screen = 'game';
    // 人工清除 hd-tutorial-seen-v1 后进入经典对局
    storage.removeItem('hd-tutorial-seen-v1');
    uiInProgress.update(classicRun, 0);
    assert.equal(uiInProgress._debug().overlay, null, 'guide 进行中不应弹出旧版五页教程弹窗');
    assert.equal(rootInProgress.querySelector('.panel--tutorial'), null);
    uiInProgress.destroy();

    // 回归：not-started 且未看过旧教程时仍照常触发旧教程弹窗
    storage.clear();
    const rootFresh = doc.createElement('div');
    const uiFresh = createUI({
      root: rootFresh,
      autoStyles: false,
      actions: {},
      getGuideSnapshot: () => ({ status: TUTORIAL_STATUS.NOT_STARTED, stepId: null }),
      getTutorial: () => ({ guide: { status: TUTORIAL_STATUS.NOT_STARTED, stepId: null }, hints: {}, chaptersRead: [] }),
    });
    uiFresh.update(classicRun, 0);
    assert.equal(uiFresh._debug().overlay?.name, 'tutorial', '全新未看过教程进入经典局应正常弹旧教程');
    assert.ok(rootFresh.querySelector('.panel--tutorial'));
    uiFresh.destroy();
  });
});

test('Phase 3-3：triggers.observeState 产能兜底覆盖 dream_mine / analyzer / atm 全部产能来源并忽略起始设施', () => {
  const setupStep2 = () => {
    const machine = createTutorialMachine({ steps: GUIDED_TUTORIAL_STEPS });
    machine.start();
    const state = createRun({ mode: 'tutorial', roomId: 'room-301', autoBed: true });
    state.screen = 'game';
    state.player.dream = 5000;
    state.player.reagent = 50;
    // 起始带一个 dream_mine，确认不误推进第 2 步
    state.buildings.push({ id: 'starter-mine', type: 'dream_mine', level: 1, tile: { x: 0, y: 0 }, isStarter: true });
    const bridge = createTutorialTriggerBridge({ machine });
    bridge.observeState(state);
    assert.equal(machine.getCurrentStep().id, 'guide.p3.boarding');
    assert.equal(bridge.onAction({ type: 'boardBed', ok: true }, state).advanced, true);
    assert.equal(machine.getCurrentStep().id, 'guide.p3.dreamEconomy');
    return { machine, bridge, state };
  };

  for (const econType of ['dream_mine', 'analyzer', 'atm']) {
    const { machine, bridge, state } = setupStep2();
    const tile = findFreeTile(state);
    const built = build(state, econType, {}, tile);
    assert.equal(built.ok, true, `${econType} 建造应成功: ${built.error || ''}`);
    // 不调用 onAction，纯靠 observeState 兜底检测
    const res = bridge.observeState(state);
    assert.equal(res.advanced, true, `observeState 应覆盖 ${econType} 产能推进`);
    assert.equal(machine.getCurrentStep().id, 'guide.p3.firstTurret');
  }

  // 反例：建非产能设施（如催化台）不应误推进第 2 步
  const { machine: mNeg, bridge: bNeg, state: sNeg } = setupStep2();
  const free = findFreeTile(sNeg);
  assert.equal(build(sNeg, 'catalyst', {}, free).ok, true);
  assert.equal(bNeg.observeState(sNeg).advanced, false);
  assert.equal(mNeg.getCurrentStep().id, 'guide.p3.dreamEconomy');
});

test('Phase 3-4：结算弹窗展示时 .hd-ui 挂载 has-result-overlay 且 Toast 规则顶置避让', () => {
  withMockDocument((doc) => {
    const root = doc.createElement('div');
    const ui = createUI({
      root,
      autoStyles: false,
      actions: { pause() {}, resume() {} },
      getGuideSnapshot: () => ({ status: TUTORIAL_STATUS.COMPLETED, stepId: null }),
    });
    const run = createRun({ mode: 'tutorial', roomId: 'room-301', autoBed: true });
    run.screen = 'game';
    run.phase = 'night';
    ui.update(run, 0);
    const wrap = root.querySelector('[data-hd-ui]');
    assert.equal(wrap.classList.contains('has-result-overlay'), false);

    run.phase = 'victory';
    run.result = { outcome: 'victory', title: '引导完成', grade: 'A' };
    ui.update(run, 0);
    assert.equal(wrap.classList.contains('has-result-overlay'), true, '结算弹窗显示时须带 has-result-overlay');

    run.screen = 'menu';
    run.phase = 'menu';
    run.result = null;
    ui.update(run, 0);
    assert.equal(wrap.classList.contains('has-result-overlay'), false, '离开结算后应移除 has-result-overlay');
    ui.destroy();
  });

  const baseCss = readFileSync(path.join(ROOT, 'styles/base.css'), 'utf8');
  assert.match(baseCss, /\.hd-ui\.has-result-overlay\s+\.hd-toasts\s*\{[^}]*top:\s*calc\(12px \+ var\(--safe-top\)\)[^}]*bottom:\s*auto;/);
});

test('Phase 4-1：inspector 点击 aria-disabled 升级或进阶按钮接通 onBuildBlocked 并触发缺试剂提示', () => {
  withMockDocument(() => {
    const machine = createTutorialMachine({
      initial: { guide: { status: TUTORIAL_STATUS.COMPLETED, stepId: null, updatedAt: 1 }, hints: {}, chaptersRead: [] },
    });
    const bridge = createTutorialTriggerBridge({
      machine,
      resolveResourceReason: disabledReasonForResource,
    });
    const notified = [];
    const inspector = createInspector({
      notify: (msg, kind) => notified.push({ msg, kind }),
      onBuildBlocked: (detail) => bridge.onAction({
        type: 'buildBlocked',
        buildType: detail.type,
        stage: detail.stage,
        cost: detail.cost,
        reason: detail.reason,
      }, state),
    });

    // 1) 缺试剂无法升级 -> 回调 onBuildBlocked 并触发 hint.reagent.shortage
    const state = createRun({ mode: 'classic', difficulty: 'nightmare', roomId: 'room-301', autoBed: true, seed: 505 });
    state.screen = 'game';
    state.player.dream = 5000;
    state.player.reagent = 50;
    const tile = findFreeTile(state);
    const mine = build(state, 'dream_mine', {}, tile);
    assert.equal(mine.ok, true);
    state.player.reagent = 0;
    // 把矿机升到需要试剂的等级（查看哪级升级需要试剂：先置为 level 2 或确保升级需要 reagent）
    const bObj = state.buildings.find((b) => b.id === mine.id);
    bObj.level = 3;
    state.ui.selectedBuildingId = bObj.id;
    inspector.update(state);

    const upBtn = inspector.el.querySelector('[data-insp="upgrade"]');
    assert.equal(upBtn.getAttribute('aria-disabled'), 'true');
    assert.match(upBtn.getAttribute('data-reason') || '', /缺试剂/);
    upBtn.dispatchClick(upBtn);

    assert.ok(notified.some((n) => /缺试剂/.test(n.msg)));
    assert.equal(bridge.getActiveHint()?.id, 'hint.reagent.shortage', 'inspector 缺试剂拦截应触发 hint.reagent.shortage');

    // 2) 缺试剂无法研究进阶（acid Lv.3 阶段 1 -> 阶段 2）
    bridge.dismissHint('hint.reagent.shortage');
    const machine2 = createTutorialMachine({
      initial: { guide: { status: TUTORIAL_STATUS.COMPLETED, stepId: null, updatedAt: 1 }, hints: {}, chaptersRead: [] },
    });
    const bridge2 = createTutorialTriggerBridge({ machine: machine2, resolveResourceReason: disabledReasonForResource });
    const insp2 = createInspector({
      notify: () => {},
      onBuildBlocked: (detail) => bridge2.onAction({
        type: 'buildBlocked',
        buildType: detail.type,
        stage: detail.stage,
        cost: detail.cost,
        reason: detail.reason,
      }, state),
    });
    const acidTile = findFreeTile(state);
    const acidRes = build(state, 'acid', { stage: 1 }, acidTile);
    const acidObj = state.buildings.find((b) => b.id === acidRes.id);
    acidObj.level = 3;
    state.ui.selectedBuildingId = acidObj.id;
    insp2.update(state);

    const evoBtn = insp2.el.querySelector('[data-insp="evolve"]');
    assert.equal(evoBtn.hidden, false);
    assert.equal(evoBtn.getAttribute('aria-disabled'), 'true');
    assert.match(evoBtn.getAttribute('data-reason') || '', /缺试剂/);
    evoBtn.dispatchClick(evoBtn);
    assert.equal(bridge2.getActiveHint()?.id, 'hint.reagent.shortage', 'inspector 缺试剂进阶拦截应触发 hint.reagent.shortage');

    // 3) 反例：被干扰禁用时不触发缺试剂 onBuildBlocked
    const blockedCalls = [];
    const insp3 = createInspector({ notify: () => {}, onBuildBlocked: (d) => blockedCalls.push(d) });
    acidObj.disabledUntil = state.now + 5;
    insp3.update(state);
    const evoDis = insp3.el.querySelector('[data-insp="evolve"]');
    evoDis.dispatchClick(evoDis);
    assert.equal(blockedCalls.length, 0);
  });
});

test('Phase 4-2：hint.door.firstHit 文案改为跨端中性表述并保留数值注入', () => {
  const hint = getContextualHint('hint.door.firstHit');
  assert.ok(hint);
  assert.equal(/按\s*R/.test(hint.template), false, '不应包含桌面快捷键 按 R');
  assert.equal(/按\s*R/.test(hint.body), false);
  assert.match(hint.body, /点击气密门或补门按钮可手动补门/);
  assert.equal(hint.inject.repairMinCost, CONFIG.repair.minCost);
  assert.equal(hint.inject.regenIdleDelay, CONFIG.door.regenIdleDelay);
  assert.equal(hint.inject.neutralizerName, getBuildDef('neutralizer').name);
  assert.equal(hint.inject.repairBotName, getBuildDef('repair_bot').name);
  assert.equal(hint.inject.repairCost, getDoorRepairCost(1, Math.round(CONFIG.nightmare.baseDamage), CONFIG.door.hp[1]));
});

test('Phase 8 渲染守卫：drawMinimap 在桌面保留全部 12 房号、在窄小地图隐藏拥挤编号且严格只读', () => {
  const state = createRun({ seed: 109, autoBed: false });
  const before = JSON.stringify(state);

  const makeMockCtx = () => {
    const texts = [];
    return {
      texts,
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      save() {},
      restore() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      rect() {},
      clip() {},
      arc() {},
      fill() {},
      stroke() {},
      fillRect() {},
      strokeRect() {},
      fillText(text, x, y) { texts.push({ text: String(text), x, y }); },
    };
  };

  // 1280x720 桌面：12 间房号全绘
  const desktopView = createView({ cssW: 1280, cssH: 720, camera: createCameraState() });
  const desktopCtx = makeMockCtx();
  drawMinimap(desktopCtx, { view: desktopView, state, now: 1, reducedMotion: true });
  const desktopTexts = desktopCtx.texts.map((t) => t.text);
  for (const room of ROOMS) {
    assert.ok(desktopTexts.includes(room.number), `1280x720 小地图应绘制房号 ${room.number}`);
  }

  // 390x844 移动竖屏：隐藏拥挤房号，保留标题
  const mobileView = createView({ cssW: 390, cssH: 844, camera: createCameraState() });
  const mobileCtx = makeMockCtx();
  drawMinimap(mobileCtx, { view: mobileView, state, now: 1, reducedMotion: true });
  const mobileTexts = mobileCtx.texts.map((t) => t.text);
  assert.ok(mobileTexts.includes('楼层平面'));
  for (const room of ROOMS) {
    assert.equal(mobileTexts.includes(room.number), false, `390x844 窄小地图不应绘制拥挤房号 ${room.number}`);
  }

  assert.equal(JSON.stringify(state), before, 'drawMinimap 绝不修改 state');
});

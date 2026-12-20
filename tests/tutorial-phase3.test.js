// Phase 3 交互式引导实战单元测试与契约守卫（零第三方依赖）。
// 运行：node --test tests/tutorial-phase3.test.js

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CONFIG,
  DIFFICULTIES,
  TUTORIAL_RUN_CONFIG,
  ACID_STAGES,
  BLIND_BOX_DEF,
  WEAKNESS_MULT,
  RESIST_MULT,
  REACTIONS,
  getBedUpgradeCost,
  getDoorUpgradeCost,
  getDeviceDef,
  getDeviceStats,
  getSeriesMeta,
  getRunDifficultyProfile,
  getRoom,
  getRoomFloorMeta,
  isBuildableTile,
} from '../src/content/index.js';
import {
  createRun,
  step,
  boardBed,
  setPlayerMoveTarget,
  build,
  upgradeBed,
  upgradeDoor,
  sellBuilding,
} from '../src/game/index.js';
import {
  createTutorialMachine,
  TUTORIAL_STATUS,
} from '../src/tutorial/state.js';
import {
  GUIDED_TUTORIAL_STEPS,
  GUIDED_ADVANCE_REFS,
  getGuidedStep,
  getGuidedStepIndex,
  getNextGuidedStep,
  getTutorialChapter,
  renderTemplate,
} from '../src/tutorial/steps.js';
import {
  GUIDED_TRIGGER_MAP,
  evaluateTutorialPredicates,
  createTutorialTriggerBridge,
} from '../src/tutorial/triggers.js';
import {
  createDock,
  createMobileBuildSheet,
} from '../src/ui/dock.js';
import { createHud } from '../src/ui/hud.js';
import { createUI } from '../src/ui/index.js';
import {
  computeGuideBubblePlacement,
  resolveGuideHighlightTarget,
  renderGuideBubbleMarkup,
  createTutorialGuideOverlay,
} from '../src/ui/tutorial.js';
import { loadSave, saveSave, recordRun, mergeAchievements } from '../src/core/storage.js';
import { findEmojiMatches } from '../tools/check-production.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function countChineseSentences(text) {
  return String(text || '')
    .split(/[。！？]/)
    .map((part) => part.trim())
    .filter(Boolean).length;
}

const VOID_TAGS = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'path', 'circle', 'rect', 'line', 'polygon', 'polyline', 'ellipse']);

class MockElement {
  constructor(tag = 'div', ownerDocument = null) {
    this.tagName = String(tag).toUpperCase();
    this.ownerDocument = ownerDocument;
    this.attrs = new Map();
    this.children = [];
    this.parentElement = null;
    this._text = '';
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
  const doc = {
    defaultView: { innerWidth: 1280, innerHeight: 720 },
    createElement: (tag) => new MockElement(tag, doc),
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.document = doc;
  try {
    return fn(doc);
  } finally {
    globalThis.document = prevDoc;
  }
}

function findFreeTile(state) {
  const room = getRoom(state.player.roomId);
  const occupied = new Set((state.buildings || []).filter((b) => b?.tile).map((b) => `${b.tile.x},${b.tile.y}`));
  for (let y = 0; y < room.h; y += 1) {
    for (let x = 0; x < room.w; x += 1) {
      if (isBuildableTile(room, { x, y }) && !occupied.has(`${x},${y}`)) {
        return { x, y };
      }
    }
  }
  return null;
}

function findAdjacentFreeTile(state, anchorTile) {
  const room = getRoom(state.player.roomId);
  const occupied = new Set((state.buildings || []).filter((b) => b?.tile).map((b) => `${b.tile.x},${b.tile.y}`));
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const t = { x: anchorTile.x + dx, y: anchorTile.y + dy };
    if (isBuildableTile(room, t) && !occupied.has(`${t.x},${t.y}`)) return t;
  }
  return null;
}

test('Phase 3 9 步任务链数据定义：id 唯一、全部数值从 src/content 注入、无魔法数与 Emoji、每步 1–3 句中文', () => {
  assert.equal(GUIDED_TUTORIAL_STEPS.length, 9, 'Phase 3 必须包含完整 9 步实战任务链');
  const seen = new Set();
  const stripPlaceholders = (tpl) => String(tpl || '').replace(/\{[A-Za-z0-9_]+\}/g, '');

  for (const stepDef of GUIDED_TUTORIAL_STEPS) {
    assert.ok(!seen.has(stepDef.id), `重复 step id: ${stepDef.id}`);
    seen.add(stepDef.id);
    assert.ok(getTutorialChapter(stepDef.chapter), `步骤 ${stepDef.id} 章节引用非法: ${stepDef.chapter}`);
    assert.equal(findEmojiMatches(stepDef.title).length, 0);
    assert.equal(findEmojiMatches(stepDef.body).length, 0);
    assert.ok(!/\{[A-Za-z0-9_]+\}/.test(stepDef.body), `${stepDef.id} 存在未替换占位符`);
    assert.ok(!/\d/.test(stripPlaceholders(stepDef.template)), `${stepDef.id} 模板禁止手写阿拉伯数字: ${stepDef.template}`);
    assert.equal(stepDef.body, renderTemplate(stepDef.template, stepDef.inject));

    const sentences = countChineseSentences(stepDef.body);
    assert.ok(sentences >= 1 && sentences <= 3, `${stepDef.id} body 句数应为 1..3，实际 ${sentences}`);

    if (stepDef.advance.type === 'event') {
      assert.ok(GUIDED_ADVANCE_REFS.event.includes(stepDef.advance.ref));
    } else if (stepDef.advance.type === 'state') {
      assert.ok(GUIDED_ADVANCE_REFS.state.includes(stepDef.advance.ref));
    } else {
      assert.equal(stepDef.advance.type, 'manual');
      assert.equal(stepDef.advance.ref, null);
    }
  }

  // 逐项核对关键数值与 content 严格一致
  const bedLv2 = getBedUpgradeCost(1);
  const doorLv2 = getDoorUpgradeCost(1);
  const dreamMineDef = getDeviceDef('dream_mine');
  const dreamMineLv1 = getDeviceStats('dream_mine', 1);
  const analyzerDef = getDeviceDef('analyzer');
  const catalystDef = getDeviceDef('catalyst');
  const catalyticRxn = REACTIONS.find((r) => r.id === 'catalytic_oxidation');

  assert.equal(getGuidedStep('guide.p3.boarding').inject.boardingDuration, CONFIG.boarding.duration);
  assert.equal(getGuidedStep('guide.p3.dreamEconomy').inject.analyzerCostDream, analyzerDef.buildCost.dream);
  assert.equal(getGuidedStep('guide.p3.dreamEconomy').inject.dreamMineCostReagent, dreamMineDef.buildCost.reagent);
  assert.equal(getGuidedStep('guide.p3.dreamEconomy').inject.dreamMineIncomeLv1, dreamMineLv1.dreamPerSec);
  assert.equal(getGuidedStep('guide.p3.firstTurret').inject.silicaRange, ACID_STAGES[0].baseRange);
  assert.equal(getGuidedStep('guide.p3.firstTurret').inject.weaknessMult, WEAKNESS_MULT);
  assert.equal(getGuidedStep('guide.p3.firstTurret').inject.resistMult, RESIST_MULT);
  assert.equal(getGuidedStep('guide.p3.bedGate').inject.bedUpgradeDreamLv2, bedLv2.dream);
  assert.equal(getGuidedStep('guide.p3.bedGate').inject.bedGateDoorLevel, CONFIG.bed.doorGate[4]);
  assert.equal(getGuidedStep('guide.p3.upgradeDoor').inject.doorCostLv2, doorLv2.dream);
  assert.equal(getGuidedStep('guide.p3.upgradeDoor').inject.doorHpLv2, CONFIG.door.hp[2]);
  assert.equal(getGuidedStep('guide.p3.reactionChain').inject.analyzerCostDream, analyzerDef.buildCost.dream);
  assert.equal(getGuidedStep('guide.p3.reactionChain').inject.catalystCostReagent, catalystDef.buildCost.reagent);
  assert.equal(getGuidedStep('guide.p3.reactionChain').inject.acidDmgBonusPct, Math.round(catalyticRxn.effect.acidDamageBonus * 100));
  assert.equal(getGuidedStep('guide.p3.blindboxDemolish').inject.blindBoxName, BLIND_BOX_DEF.name);
  assert.equal(getGuidedStep('guide.p3.blindboxDemolish').inject.sellRefundPct, Math.round(CONFIG.sellRefund * 100));
  assert.equal(getGuidedStep('guide.p3.nightmareRetreat').inject.burnHealReductionPct, Math.round(CONFIG.nightmare.burnHealReduction * 100));
  assert.equal(getGuidedStep('guide.p3.secondaryAndFinish').inject.nightmareSecondaryAt, DIFFICULTIES.nightmare.secondaryAt);
  assert.equal(getGuidedStep('guide.p3.secondaryAndFinish').inject.tutorialSecondaryAt, TUTORIAL_RUN_CONFIG.secondaryAt);
  assert.equal(getGuidedStepIndex(GUIDED_TUTORIAL_STEPS[0].id), 0);
  assert.equal(getNextGuidedStep(GUIDED_TUTORIAL_STEPS[0].id).id, GUIDED_TUTORIAL_STEPS[1].id);
});

test('triggers 映射表与状态机完整覆盖 9 步顺序推进及乱序/预览防护', () => {
  assert.equal(GUIDED_TRIGGER_MAP.length, GUIDED_TUTORIAL_STEPS.length);
  for (let i = 0; i < GUIDED_TUTORIAL_STEPS.length; i += 1) {
    assert.equal(GUIDED_TRIGGER_MAP[i].stepId, GUIDED_TUTORIAL_STEPS[i].id);
    assert.equal(GUIDED_TRIGGER_MAP[i].advanceType, GUIDED_TUTORIAL_STEPS[i].advance.type);
    assert.equal(GUIDED_TRIGGER_MAP[i].advanceRef, GUIDED_TUTORIAL_STEPS[i].advance.ref);
    assert.ok(GUIDED_TRIGGER_MAP[i].triggerSource.length > 0);
    assert.ok(GUIDED_TRIGGER_MAP[i].outOfOrderGuard.length > 0);
  }

  const machine = createTutorialMachine({ steps: GUIDED_TUTORIAL_STEPS });
  const bridge = createTutorialTriggerBridge({ machine });
  machine.start();

  const state = createRun({
    mode: 'tutorial',
    difficulty: TUTORIAL_RUN_CONFIG.difficulty,
    seed: TUTORIAL_RUN_CONFIG.seed,
    autoBed: false,
  });

  // 乱序事件（未上床时提前发建造、升门、回巢事件）均不得推进第 1 步
  assert.equal(bridge.onAction({ type: 'build', ok: true, buildType: 'dream_mine' }, state).advanced, false);
  assert.equal(bridge.onAction({ type: 'upgradeDoor', ok: true, level: 2 }, state).advanced, false);
  assert.equal(machine.getCurrentStep().id, 'guide.p3.boarding');

  // Step 1: 找一间未锁定的空宿舍并走到床旁上床入住
  const openRoom = Object.keys(state.rooms).find((rid) => !state.rooms[rid].locked && !state.rooms[rid].breached) || 'room-301';
  const bedTarget = getRoomFloorMeta(openRoom).bedAccessWorld;
  setPlayerMoveTarget(state, bedTarget);
  for (let i = 0; i < 160; i += 1) {
    step(state, 0.2);
    if (Math.hypot(state.player.pos.x - bedTarget.x, state.player.pos.y - bedTarget.y) <= 0.6) break;
  }
  if (!state.player.inBed) {
    const boardRes = boardBed(state, openRoom);
    assert.equal(boardRes.ok, true, boardRes.error || '应能成功上床');
  }
  assert.equal(state.player.inBed, true);
  assert.equal(bridge.observeState(state).advanced, true);
  assert.equal(machine.getCurrentStep().id, 'guide.p3.dreamEconomy');

  // Step 2: 在第 2 步提前开盲盒并拆除，既不能推进第 2 步也不能在到达第 7 步时跳过盲盒前置条件
  state.player.dream = 5000;
  state.player.reagent = 100;
  const earlyBoxTile = findFreeTile(state);
  const earlyBox = build(state, 'blind_box', {}, earlyBoxTile);
  assert.equal(earlyBox.ok, true);
  assert.equal(bridge.onAction({ type: 'build', ok: true, buildType: 'blind_box', id: earlyBox.id }, state).advanced, false);
  assert.equal(sellBuilding(state, earlyBox.id).ok, true);
  assert.equal(bridge.onAction({ type: 'sell', ok: true, id: earlyBox.id }, state).advanced, false);
  assert.equal(machine.getCurrentStep().id, 'guide.p3.dreamEconomy');

  // 正式建梦晶矿机 -> 推进到 Step 3
  const mineTile = findFreeTile(state);
  const mineRes = build(state, 'dream_mine', {}, mineTile);
  assert.equal(mineRes.ok, true);
  assert.equal(bridge.observeState(state).advanced, true);
  assert.equal(machine.getCurrentStep().id, 'guide.p3.firstTurret');

  // Step 3: 建硅酸炮台 -> 推进到 Step 4
  const acidTile = findFreeTile(state);
  const acidRes = build(state, 'acid', { stage: 1 }, acidTile);
  assert.equal(acidRes.ok, true);
  assert.equal(bridge.observeState(state).advanced, true);
  assert.equal(machine.getCurrentStep().id, 'guide.p3.bedGate');

  // Step 4: 升床到 3 级后被 4 级门门槛拦下 -> 推进到 Step 5
  assert.equal(upgradeBed(state).ok, true); // Lv.2
  assert.equal(bridge.onAction({ type: 'upgradeBed', ok: true, level: 2 }, state).advanced, false);
  assert.equal(upgradeBed(state).ok, true); // Lv.3
  const gateFail = upgradeBed(state);
  assert.equal(gateFail.ok, false);
  assert.match(gateFail.error, /气密门/);
  assert.equal(bridge.onAction({ type: 'upgradeBed', ok: false, reason: 'doorGate', error: gateFail.error }, state).advanced, true);
  assert.equal(machine.getCurrentStep().id, 'guide.p3.upgradeDoor');

  // Step 5: 升气密门 -> 推进到 Step 6
  assert.equal(upgradeDoor(state).ok, true);
  assert.equal(evaluateTutorialPredicates(state)['player.doorLevelAtLeast2'], true);
  assert.equal(bridge.observeState(state).advanced, true);
  assert.equal(machine.getCurrentStep().id, 'guide.p3.reactionChain');

  // Step 6: 仅设置悬停预览不放建筑不得推进；在硅酸炮台相邻格真实放催化台才推进
  state.ui.buildMode = { type: 'catalyst' };
  state.ui.hoverTile = findAdjacentFreeTile(state, acidTile);
  assert.equal(bridge.observeState(state).advanced, false);
  const catTile = findAdjacentFreeTile(state, acidTile);
  assert.ok(catTile, '硅酸炮台旁应有空邻格');
  assert.equal(build(state, 'catalyst', {}, catTile).ok, true);
  assert.ok(state.reactions.some((r) => r.id === 'catalytic_oxidation'), '模拟层应真实激活催化氧化');
  assert.equal(bridge.observeState(state).advanced, true);
  assert.equal(machine.getCurrentStep().id, 'guide.p3.blindboxDemolish');

  // Step 7: 直接拆既有建筑（本步未先开盲盒）不得推进；先开盲盒再拆才推进
  assert.equal(sellBuilding(state, mineRes.id).ok, true);
  assert.equal(bridge.onAction({ type: 'sell', ok: true, id: mineRes.id }, state).advanced, false);
  assert.equal(machine.getCurrentStep().id, 'guide.p3.blindboxDemolish');

  for (let i = 0; i < 15; i += 1) step(state, 1);
  state.player.dream = 5000;
  const boxTile = findFreeTile(state);
  const boxRes = build(state, 'blind_box', {}, boxTile);
  assert.equal(boxRes.ok, true, boxRes.error || '盲盒冷却结束后应可开启');
  bridge.onAction({ type: 'build', ok: true, buildType: 'blind_box', id: boxRes.id }, state);
  assert.equal(machine.getCurrentStep().id, 'guide.p3.blindboxDemolish');
  assert.equal(sellBuilding(state, boxRes.id).ok, true);
  assert.equal(bridge.onAction({ type: 'sell', ok: true, id: boxRes.id }, state).advanced, true);
  assert.equal(machine.getCurrentStep().id, 'guide.p3.nightmareRetreat');

  // Step 8: 梦魇进入 retreat 回巢 -> 推进到 Step 9
  state.activeNightmares.push({ id: 'nm-tut', type: 'formaldehyde', state: 'retreat', hp: 100, maxHp: 1000 });
  assert.equal(bridge.observeState(state).advanced, true);
  assert.equal(machine.getCurrentStep().id, 'guide.p3.secondaryAndFinish');

  // Step 9: manual 步骤只能通过确认完成
  assert.equal(bridge.observeState(state).advanced, false);
  assert.equal(bridge.onAction({ type: 'confirmManual' }, state).advanced, true);
  assert.equal(machine.getSnapshot().status, TUTORIAL_STATUS.COMPLETED);
});

test('教程局固定种子模拟结果完全确定性，且参数独立于正常难度', () => {
  const runScript = () => {
    const s = createRun({ mode: 'tutorial', roomId: 'room-301', autoBed: true });
    s.screen = 'game';
    const free1 = findFreeTile(s);
    build(s, 'acid', { stage: 1 }, free1);
    for (let i = 0; i < 360; i += 1) {
      step(s, 0.25);
      if (s.result) break;
    }
    return JSON.stringify({
      seed: s.seed,
      difficulty: s.difficulty,
      mode: s.mode,
      now: s.now,
      nightElapsed: s.nightElapsed,
      dream: s.player.dream,
      reagent: s.player.reagent,
      doorHp: s.player.doorHp,
      pressure: s.pressure,
      nightmares: s.activeNightmares.map((n) => ({ id: n.id, type: n.type, hp: n.hp, state: n.state })),
      stats: s.stats,
    });
  };

  assert.equal(runScript(), runScript(), '相同教程种子 + 操作序列必须产生字节级一致的模拟结果');

  const tutState = createRun({ mode: 'tutorial', roomId: 'room-301', autoBed: true });
  const easyState = createRun({ mode: 'classic', difficulty: 'easy', seed: 123, roomId: 'room-301', autoBed: true });
  const tutProfile = getRunDifficultyProfile(tutState);
  const easyProfile = getRunDifficultyProfile(easyState);
  assert.ok(tutProfile.xpMult < easyProfile.xpMult, '教程局梦魇压力倍率应低于简单难度');
  assert.ok(tutProfile.hpMult < easyProfile.hpMult, '教程局梦魇血量倍率应低于简单难度');
  assert.ok(tutProfile.dmgMult < easyProfile.dmgMult, '教程局梦魇伤害倍率应低于简单难度');
  assert.equal(easyProfile, DIFFICULTIES.easy, '正常局必须原样使用 DIFFICULTIES.easy');
});

test('只读性断言：教程层开启与关闭时正常对局模拟结果字节级一致，且触发桥接不修改冻结 state', () => {
  const simulateNormal = (withTutorialObserver) => {
    const s = createRun({ mode: 'classic', difficulty: 'normal', seed: 98765, roomId: 'room-301', autoBed: true });
    s.screen = 'game';
    const tile = findFreeTile(s);
    build(s, 'acid', { stage: 1 }, tile);

    let machine = null;
    let bridge = null;
    if (withTutorialObserver) {
      machine = createTutorialMachine({ steps: GUIDED_TUTORIAL_STEPS });
      machine.start();
      bridge = createTutorialTriggerBridge({ machine });
    }

    for (let i = 0; i < 240; i += 1) {
      step(s, 0.25);
      if (withTutorialObserver) bridge.observeState(s);
      if (s.result) break;
    }
    return JSON.stringify(s);
  };

  assert.equal(
    simulateNormal(true),
    simulateNormal(false),
    '开启或关闭教程观察层时，正常对局模拟状态必须完全一致',
  );

  // 冻结 state 验证 bridge 绝对只读
  const frozen = Object.freeze({
    mode: 'tutorial',
    phase: 'night',
    player: Object.freeze({ inBed: true, bedLevel: 2, doorLevel: 2, reagent: 10 }),
    buildings: Object.freeze([]),
    reactions: Object.freeze([]),
    activeNightmares: Object.freeze([]),
    stats: Object.freeze({ builds: 0, reactions: 0, kills: 0 }),
  });
  const m = createTutorialMachine({ steps: GUIDED_TUTORIAL_STEPS });
  m.start();
  const b = createTutorialTriggerBridge({ machine: m });
  assert.doesNotThrow(() => {
    b.observeState(frozen);
    b.onAction({ type: 'upgradeDoor', ok: true }, frozen);
  });
});

test('UI 高亮与气泡：9 步目标在桌面与移动抽屉中可唯一解析、气泡防遮挡、失败降级记日志不卡死', () => {
  withMockDocument((doc) => {
    const state = createRun({ mode: 'tutorial', roomId: 'room-301', autoBed: true });
    state.player.dream = 50; // 保留缺资源卡片用于第 4 步测试 data-build-state / data-build-cost
    state.player.reagent = 0;

    const host = doc.createElement('div');
    const hud = createHud({
      call(name, args = []) {
        if (name === 'startBuild') state.ui.buildMode = { type: args[0], ...(args[1] || {}) };
        else if (name === 'cancelBuild') state.ui.buildMode = null;
      },
      notify() {},
      openOverlay() {},
      togglePause() {},
    });
    host.appendChild(hud.el);

    // 1) 桌面激活状态：全部 9 步均可定位，且每步所需 data-build-* 在页面中唯一
    hud.update(state);

    assert.equal(host.querySelectorAll('[data-build-dock]').length, 1);
    assert.equal(host.querySelectorAll('[data-build-preview]').length, 1);

    // 第 2 步先引导切 economy，点击 economy 标签后指向唯一 analyzer
    const step2Tab = resolveGuideHighlightTarget(getGuidedStep('guide.p3.dreamEconomy'), state, { root: host });
    assert.equal(step2Tab.selector, '[data-build-tab="economy"]');
    const ecoTabBtn = host.querySelector('[data-build-tab="economy"]');
    ecoTabBtn.dispatchClick(ecoTabBtn);
    const step2Target = resolveGuideHighlightTarget(getGuidedStep('guide.p3.dreamEconomy'), state, { root: host });
    assert.equal(step2Target.fallbackUsed, false);
    assert.match(step2Target.selector, /data-build-item="analyzer"/);
    assert.equal(host.querySelectorAll('[data-build-item="analyzer"]').length, 1);

    // 第 3 步切到 tower 后检查硅酸炮台
    const towerTabBtn = host.querySelector('[data-build-tab="tower"]');
    towerTabBtn.dispatchClick(towerTabBtn);
    const step3Target = resolveGuideHighlightTarget(getGuidedStep('guide.p3.firstTurret'), state, { root: host });
    assert.equal(step3Target.selector, '[data-build-item="acid"]');
    assert.equal(host.querySelectorAll('[data-build-item="acid"]').length, 1);

    // 第 4 步可定位不可建状态与成本缺口
    const step4Target = resolveGuideHighlightTarget(getGuidedStep('guide.p3.bedGate'), state, { root: host });
    assert.equal(step4Target.selector, '[data-build-state="poor"]');

    // 第 5 步定位桌面升门按钮
    const step5Target = resolveGuideHighlightTarget(getGuidedStep('guide.p3.upgradeDoor'), state, { root: host });
    assert.equal(step5Target.selector, '[data-ref="doorUpBtn"]');

    // 第 6 步有试剂且进入预览时定位 [data-build-preview]
    state.player.reagent = Math.max(10, getDeviceDef('catalyst').buildCost.reagent);
    state.ui.buildMode = { type: 'catalyst' };
    hud.update(state);
    const step6Target = resolveGuideHighlightTarget(getGuidedStep('guide.p3.reactionChain'), state, { root: host });
    assert.equal(step6Target.selector, '[data-build-preview]');
    state.ui.buildMode = null;

    // 第 7 步开盲盒 -> 选中建筑后定位唯一 [data-build-demolish]
    state.player.dream = 500;
    const placed = build(state, 'acid', { stage: 1 }, findFreeTile(state));
    assert.equal(placed.ok, true, placed.error || '应能成功放置硅酸炮台');
    state.ui.selectedBuildingId = placed.id;
    hud.update(state);
    assert.equal(host.querySelectorAll('[data-build-demolish]').length, 1);
    const step7Target = resolveGuideHighlightTarget(
      getGuidedStep('guide.p3.blindboxDemolish'),
      state,
      { root: host, subPhase: { blindBoxOpened: true } },
    );
    assert.equal(step7Target.selector, '[data-build-demolish]');

    // 第 9 步定位 [data-ref="dawnLabel"]
    const step9Target = resolveGuideHighlightTarget(getGuidedStep('guide.p3.secondaryAndFinish'), state, { root: host });
    assert.equal(step9Target.selector, '[data-ref="dawnLabel"]');

    // 2) 移动端半开与全开抽屉定位测试
    state.ui.inputMode = 'touch';
    state.ui.selectedBuildingId = null;
    hud.update(state);
    const openMobileBtn = host.querySelector('[data-ref="mobileBuildBtn"]');
    openMobileBtn.dispatchClick(openMobileBtn);
    const mobileSheet = host.querySelector('.mbuild-sheet');
    assert.equal(mobileSheet.hidden, false);
    const mEcoTab = mobileSheet.querySelector('[data-build-tab="economy"]');
    mEcoTab.dispatchClick(mEcoTab);
    const mobileHalfTarget = resolveGuideHighlightTarget(getGuidedStep('guide.p3.dreamEconomy'), state, { root: host });
    assert.equal(mobileHalfTarget.fallbackUsed, false);
    assert.match(mobileHalfTarget.selector, /analyzer/);

    const snapBtn = mobileSheet.querySelector('[data-ms-snap]');
    snapBtn.dispatchClick(snapBtn);
    assert.equal(mobileSheet.dataset.sheetSnap, 'full');
    const mobileFullTarget = resolveGuideHighlightTarget(getGuidedStep('guide.p3.dreamEconomy'), state, { root: host });
    assert.equal(mobileFullTarget.fallbackUsed, false);
    assert.match(mobileFullTarget.selector, /analyzer/);
    state.ui.inputMode = 'pointer';

    // 2b) 保留 dock/mobile 导出的引用
    void createDock;
    void createMobileBuildSheet;

    // 3) 定位失败降级（如目录内卡片意外缺失）：降级指向 [data-build-dock] 并记录日志
    const brokenRoot = doc.createElement('div');
    const bareDock = doc.createElement('div');
    bareDock.setAttribute('data-build-dock', '1');
    const ecoTab = doc.createElement('button');
    ecoTab.setAttribute('data-build-tab', 'economy');
    ecoTab.classList.add('is-active');
    bareDock.appendChild(ecoTab);
    brokenRoot.appendChild(bareDock);

    const warnings = [];
    const fallbackRes = resolveGuideHighlightTarget(
      getGuidedStep('guide.p3.dreamEconomy'),
      state,
      { root: brokenRoot, logger: { warn: (msg) => warnings.push(msg) } },
    );
    assert.equal(fallbackRes.fallbackUsed, true);
    assert.equal(fallbackRes.selector, '[data-build-dock]');
    assert.equal(warnings.length, 1);

    // 4) 气泡定位在桌面 1280x720 与移动 390x844 下绝不遮挡目标元素本身
    for (const vp of [{ width: 1280, height: 720 }, { width: 390, height: 844 }]) {
      const targetRect = { left: 40, top: vp.height - 200, width: 180, height: 60 };
      const pos = computeGuideBubblePlacement(targetRect, { width: 320, height: 170 }, vp);
      assert.equal(pos.overlapsTarget, false, `${vp.width}x${vp.height} 下气泡不得遮挡高亮目标`);
      assert.ok(pos.left >= 0 && pos.left + pos.width <= vp.width);
      assert.ok(pos.top >= 0 && pos.top + 170 <= vp.height);
    }

    // 5) 气泡渲染与 overlay 生命周期
    const snap = {
      status: 'in-progress',
      stepIndex: 0,
      totalSteps: 9,
      currentStep: GUIDED_TUTORIAL_STEPS[0],
    };
    const markup = renderGuideBubbleMarkup(snap, { subHint: '点选空宿舍床位' });
    assert.ok(markup.includes('步骤 1 / 9'));
    assert.equal(findEmojiMatches(markup).length, 0);

    const overlay = createTutorialGuideOverlay({
      doc,
      resolveRoot: () => host,
      resolveCanvasRect: () => ({ left: 200, top: 200, width: 90, height: 90 }),
    });
    state.screen = 'game';
    overlay.update({ state, snapshot: snap, overlayOpen: false });
    assert.equal(overlay.el.hidden, false);
    overlay.update({ state, snapshot: snap, overlayOpen: true });
    assert.equal(overlay.el.hidden, true);
    overlay.destroy();
  });
});

test('中途退出保存 tutorial.guide 进度可续，跳过/完成不污染 records 与成就', () => {
  const store = new Map();
  const prevLS = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };
  try {
    const machine = createTutorialMachine({ steps: GUIDED_TUTORIAL_STEPS, now: () => 12345 });
    machine.start();
    machine.handleEvent('player.boardedBed'); // 推进到第 2 步
    machine.markChapterRead('ch02-boarding');

    const loaded0 = loadSave();
    saveSave({
      settings: loaded0.settings,
      records: loaded0.records,
      tutorial: machine.toSaveData(),
    });

    // 模拟中途退出后重新打开游戏：恢复到第 2 步且不丢失已读章节
    const reloaded = loadSave();
    assert.equal(reloaded.tutorial.guide.status, 'in-progress');
    assert.equal(reloaded.tutorial.guide.stepId, 'guide.p3.dreamEconomy');
    assert.deepEqual(reloaded.tutorial.chaptersRead, ['ch02-boarding']);

    const resumedMachine = createTutorialMachine({ steps: GUIDED_TUTORIAL_STEPS, initial: reloaded.tutorial });
    assert.equal(resumedMachine.getSnapshot().stepIndex, 1);
    assert.equal(resumedMachine.getCurrentStep().id, 'guide.p3.dreamEconomy');

    // 验证源码中 detectPhaseEnd 对 tutorial 模式跳过战绩与成就记录，且 startRun 不覆盖教程主/副魇预览
    const controllerSrc = readFileSync(path.join(ROOT, 'src/app/controller.js'), 'utf8');
    assert.match(controllerSrc, /if\s*\(\s*state\.mode\s*===\s*['"]tutorial['"]\s*\)\s*\{[\s\S]*?return;\s*\}/);
    assert.match(controllerSrc, /if\s*\(\s*mode\s*!==\s*['"]tutorial['"]\s*\)\s*\{[\s\S]*?run\.nightmarePreview\s*=\s*preview;/);
    const tutPreviewRun = createRun({
      mode: 'tutorial',
      difficulty: TUTORIAL_RUN_CONFIG.difficulty,
      seed: TUTORIAL_RUN_CONFIG.seed,
      nightmareId: TUTORIAL_RUN_CONFIG.mainNightmareId,
      secondaryNightmareId: TUTORIAL_RUN_CONFIG.secondaryNightmareId,
    });
    assert.equal(tutPreviewRun.nightmarePreview.mainId, TUTORIAL_RUN_CONFIG.mainNightmareId);
    assert.equal(tutPreviewRun.nightmarePreview.secondaryId, TUTORIAL_RUN_CONFIG.secondaryNightmareId);

    // 验证当 guide.status 为 skipped 或 completed 时，即使未写入 hd-tutorial-seen-v1，切回正常局也不再弹出旧 5 页弹窗
    for (const statusVal of ['skipped', 'completed']) {
      withMockDocument((doc) => {
        const uiRoot = doc.createElement('div');
        const ui = createUI({
          root: uiRoot,
          autoStyles: false,
          autoTutorial: true,
          getTutorial: () => ({ guide: { status: statusVal, stepId: null, updatedAt: 10 }, hints: {}, chaptersRead: [] }),
        });
        const normalRun = createRun({ mode: 'classic', difficulty: 'normal', seed: 111, autoBed: false });
        normalRun.screen = 'game';
        normalRun.phase = 'prep';
        ui.update(normalRun, 0);
        assert.equal(uiRoot.querySelector('.panel--tutorial'), null, `guide.status=${statusVal} 时不应弹出旧 5 页弹窗`);
        ui.destroy();
      });
    }
    void recordRun;
    void mergeAchievements;
  } finally {
    if (prevLS === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevLS;
  }
});

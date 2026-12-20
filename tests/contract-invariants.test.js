// 代码化契约与架构不变式守卫（替代 docs/CONTRACT.md、CONTRACT_V2.md、DESIGN.md 中的规则文字）。
// 运行：node --test tests/contract-invariants.test.js

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import * as contentApi from '../src/content/index.js';
import * as gameApi from '../src/game/index.js';
import * as uiApi from '../src/ui/index.js';
import * as renderApi from '../src/render/index.js';
import { deriveHudStage, buildFacilityViewModel } from '../src/ui/hud.js';
import {
  getDockCatalog, cardBuildInfo, unavailableReason, getNeighborReactionSuggestions,
} from '../src/ui/dock.js';
import { buildInspectorViewModel } from '../src/ui/inspector.js';
import { BALANCE_TARGETS } from '../tools/balance-sim.mjs';
import {
  checkZeroDependencies,
  checkPureEsm,
  checkLayerBoundaries,
  checkNoNetworkApis,
  checkUiAndA11yContracts,
  checkNoDomInGame,
  checkExternalResources,
  checkNoEmoji,
  findEmojiMatches,
  runProductionChecks,
} from '../tools/check-production.mjs';

function createStubCanvas(width = 1280, height = 720) {
  const noop = () => {};
  const grad = { addColorStop: noop };
  const ctx = {
    canvas: null,
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    imageSmoothingEnabled: true,
    save: noop,
    restore: noop,
    scale: noop,
    translate: noop,
    rotate: noop,
    transform: noop,
    setTransform: noop,
    resetTransform: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    bezierCurveTo: noop,
    arc: noop,
    arcTo: noop,
    ellipse: noop,
    rect: noop,
    roundRect: noop,
    clip: noop,
    fill: noop,
    stroke: noop,
    fillRect: noop,
    strokeRect: noop,
    clearRect: noop,
    drawImage: noop,
    fillText: noop,
    strokeText: noop,
    setLineDash: noop,
    getLineDash: () => [],
    measureText: (t) => ({ width: String(t || '').length * 8 }),
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    createPattern: () => null,
  };
  const canvas = {
    width,
    height,
    clientWidth: width,
    clientHeight: height,
    style: {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height, right: width, bottom: height }),
    getContext: (kind) => (kind === '2d' ? ctx : null),
  };
  ctx.canvas = canvas;
  return canvas;
}

test('公共模块导出契约完整：content / game / ui / render', () => {
  for (const key of [
    'CONFIG', 'DIFFICULTIES', 'ROOMS', 'ACID_STAGES', 'SPECIAL_TOWERS',
    'DEVICES', 'SPECIAL_FACILITIES', 'NIGHTMARES', 'REACTIONS',
    'ACHIEVEMENTS', 'DAILY_MODIFIERS', 'ROOMMATE_TRAITS',
    'getDailyPlan', 'getDailyEffects',
  ]) {
    assert.ok(key in contentApi, `src/content/index.js 缺少导出 ${key}`);
  }

  for (const fn of [
    'createRun', 'step', 'getPreviewStats', 'build', 'upgradeBuilding',
    'sellBuilding', 'evolveAcid', 'getAvailableAcidStages', 'getBuildLimit',
    'upgradeBed', 'upgradeDoor', 'repairDoor', 'useShower',
    'answerRoommateRequest', 'collectRoommateRelic', 'boardBed',
  ]) {
    assert.equal(typeof gameApi[fn], 'function', `src/game/index.js 缺少函数导出 ${fn}`);
  }

  assert.equal(typeof uiApi.createUI, 'function', 'src/ui/index.js 缺少 createUI');
  assert.equal(typeof renderApi.createRenderer, 'function', 'src/render/index.js 缺少 createRenderer');
});

test('GameState 形状、事件/FX 上限与结算结构不变式', () => {
  const state = gameApi.createRun({ roomId: 'room-301', difficulty: 'normal', seed: 42, autoBed: true });
  for (const key of [
    'version', 'screen', 'phase', 'difficulty', 'seed', 'roomId',
    'now', 'prepRemaining', 'nightElapsed', 'clock', 'dawnAt', 'spawnAt',
    'player', 'acidUnlocked', 'buildings', 'reactions', 'activeNightmares',
    'minions', 'roommates', 'pressure', 'events', 'fx', 'ui', 'stats', 'result',
  ]) {
    assert.ok(key in state, `GameState 缺少字段 ${key}`);
  }

  state.screen = 'game';
  for (let i = 0; i < 400; i += 1) {
    gameApi.step(state, 0.25);
    assert.ok(state.events.length <= contentApi.CONFIG.fx.maxEvents, 'state.events 超出 maxEvents 上限');
    assert.ok(state.fx.length <= contentApi.CONFIG.fx.maxFx, 'state.fx 超出 maxFx 上限');
    if (state.result) break;
  }

  // 压低血量触发一次真实失败结算并检查 result 结构
  if (!state.result) {
    state.player.doorHp = 1;
    for (let i = 0; i < 400 && !state.result; i += 1) gameApi.step(state, 0.25);
  }
  if (state.result) {
    for (const k of ['outcome', 'reason', 'grade', 'title', 'lines']) {
      assert.ok(k in state.result, `state.result 缺少字段 ${k}`);
    }
    assert.ok(Array.isArray(state.result.lines) && state.result.lines.length >= 3);
  }
});

test('渲染层与 UI 视图模型对 state 严格只读（零突变）', () => {
  const state = gameApi.createRun({ roomId: 'room-301', difficulty: 'normal', seed: 77, autoBed: true });
  state.screen = 'game';
  for (let i = 0; i < 80; i += 1) gameApi.step(state, 0.25);

  const beforeRender = JSON.stringify(state);
  const originalDocument = globalThis.document;
  globalThis.document = { createElement: () => createStubCanvas(256, 256) };
  try {
    const renderer = renderApi.createRenderer(createStubCanvas(1280, 720));
    renderer.render(state, state.now, 1 / 60);
    renderer.pickTile(640, 360, state);
    renderer.destroy();
  } finally {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
  assert.equal(JSON.stringify(state), beforeRender, 'renderer.render/pickTile 不得修改 state');

  const beforeUi = JSON.stringify(state);
  deriveHudStage(state);
  buildFacilityViewModel(state);
  const catalog = getDockCatalog();
  for (const item of catalog) {
    cardBuildInfo(item, state);
    unavailableReason(item, state);
  }
  getNeighborReactionSuggestions(state, { x: 2, y: 2 });
  if (state.buildings[0]) buildInspectorViewModel(state.buildings[0], state);
  assert.equal(JSON.stringify(state), beforeUi, 'UI 视图模型函数不得修改 state');
});

test('全部游戏内容数据均使用非空中文文案且禁止 Emoji', () => {
  const buckets = [
    ...contentApi.ROOMS,
    ...contentApi.ACID_STAGES,
    ...contentApi.SPECIAL_TOWERS,
    ...contentApi.DEVICES,
    ...contentApi.SPECIAL_FACILITIES,
    ...contentApi.NIGHTMARES,
    ...contentApi.REACTIONS,
    ...contentApi.ACHIEVEMENTS,
    ...contentApi.DAILY_MODIFIERS,
    ...Object.values(contentApi.ROOMMATE_TRAITS),
  ];
  for (const entry of buckets) {
    const label = entry.name || entry.title || entry.label;
    assert.ok(typeof label === 'string' && /[\u4e00-\u9fff]/.test(label), `内容项缺少中文名称: ${JSON.stringify(entry)}`);
    assert.equal(findEmojiMatches(JSON.stringify(entry)).length, 0, `内容项禁止包含 Emoji: ${label}`);
  }
});

test('平衡模拟器契约：废除通关率上限，保留 AFK 必败与 Lv.14 前 AI 存活守卫', () => {
  assert.equal(BALANCE_TARGETS.winRateCapped, false);
  assert.deepEqual(BALANCE_TARGETS.afk, { min: 0, max: 0 });
  assert.ok(typeof BALANCE_TARGETS.minAiAliveBeforeLv14 === 'number' && BALANCE_TARGETS.minAiAliveBeforeLv14 >= 1);
  for (const diff of Object.values(contentApi.DIFFICULTIES)) {
    assert.equal('targetWin' in diff, false, `${diff.id} 难度不得再保留 targetWin 通关率上限字段`);
  }
});

test('生产门禁全部通过，且对每类违规样本均能可靠失败拦截', () => {
  const prod = runProductionChecks();
  assert.equal(prod.ok, true, `生产门禁报错:\n${prod.errors.join('\n')}`);

  const tmp = mkdtempSync(path.join(os.tmpdir(), 'hd-guard-'));
  try {
    mkdirSync(path.join(tmp, 'src', 'game'), { recursive: true });
    mkdirSync(path.join(tmp, 'src', 'ui'), { recursive: true });
    mkdirSync(path.join(tmp, 'styles'), { recursive: true });

    writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({
      name: 'bad-pkg',
      type: 'commonjs',
      dependencies: { lodash: '4.17.21' },
    }));
    assert.equal(checkZeroDependencies(tmp).ok, false, '应拦截非 module 与 npm 依赖');

    writeFileSync(path.join(tmp, 'src', 'game', 'bad.js'), [
      "import { createUI } from '../ui/index.js';",
      "const x = require('fs');",
      'const el = document.querySelector("#ui");',
      'fetch("https://evil.example.com/a");',
      'export const msg = "🔥";',
    ].join('\n'));
    writeFileSync(path.join(tmp, 'src', 'ui', 'index.js'), 'export const createUI = () => {};');
    writeFileSync(path.join(tmp, 'index.html'), '<html><body></body></html>');
    writeFileSync(path.join(tmp, 'styles', 'base.css'), 'body { color: red; }');

    assert.equal(checkPureEsm(tmp).ok, false, '应拦截 require()');
    assert.equal(checkLayerBoundaries(tmp).ok, false, '应拦截 game -> ui 跨层导入');
    assert.equal(checkNoDomInGame(tmp).ok, false, '应拦截 game 层 document');
    assert.equal(checkNoNetworkApis(tmp).ok, false, '应拦截 fetch 网络请求');
    assert.equal(checkExternalResources(tmp).ok, false, '应拦截外部 https URL');
    assert.equal(checkNoEmoji(tmp).ok, false, '应拦截 Emoji');
    assert.equal(checkUiAndA11yContracts(tmp).ok, false, '应拦截缺失入口/Token/降动效');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

// Phase 4 局内上下文提示（L3）单元测试与只读/持久化契约（零第三方依赖）。
// 运行：node --test tests/tutorial-phase4.test.js

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CONFIG,
  DIFFICULTIES,
  TUTORIAL_RUN_CONFIG,
  ACID_STAGES,
  getDeviceDef,
  getDeviceStats,
  getBedUpgradeCost,
  getDoorRepairCost,
  getBuildingSellRefund,
  getRoom,
  isBuildableTile,
} from '../src/content/index.js';
import {
  createRun,
  step,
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
  HINT_AUTO_DISMISS_MS,
  CONTEXTUAL_HINT_IDS,
  CONTEXTUAL_HINTS,
  getContextualHint,
  buildContextualHint,
  formatSellRefundSummary,
  renderTemplate,
} from '../src/tutorial/steps.js';
import {
  CONTEXTUAL_HINT_TRIGGER_MAP,
  createTutorialTriggerBridge,
} from '../src/tutorial/triggers.js';
import {
  renderContextualHintMarkup,
  computeContextualHintPlacement,
} from '../src/ui/tutorial.js';
import { disabledReasonForResource } from '../src/ui/kit.js';
import { loadSave, saveSave } from '../src/core/storage.js';
import { findEmojiMatches } from '../tools/check-production.mjs';

function countChineseSentences(text) {
  return String(text || '')
    .split(/[。！？]/)
    .map((part) => part.trim())
    .filter(Boolean).length;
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

function makeCompletedMachine(nowValue = 1765600000000) {
  return createTutorialMachine({
    initial: {
      guide: { status: TUTORIAL_STATUS.COMPLETED, stepId: null, updatedAt: nowValue },
      hints: {},
      chaptersRead: [],
    },
    now: () => nowValue,
  });
}

function makeBridge(machine, autoDismissMs = HINT_AUTO_DISMISS_MS) {
  return createTutorialTriggerBridge({
    machine,
    resolveResourceReason: disabledReasonForResource,
    autoDismissMs,
  });
}

function setupClassicNightRun({ difficulty = 'normal', seed = 20261214 } = {}) {
  const state = createRun({
    mode: 'classic',
    roomId: 'room-301',
    difficulty,
    seed,
    autoBed: true,
    nightmareId: 'formaldehyde',
    secondaryNightmareId: 'benzene',
  });
  state.screen = 'game';
  return state;
}

test('6 条上下文提示数据规范：ID/优先级/中文/无Emoji/零手写魔法数/<=2句且数值可溯源', () => {
  const expectedIds = [
    'hint.door.firstHit',
    'hint.reagent.shortage',
    'hint.nightmare.retreat',
    'hint.bed.gateBlocked',
    'hint.blindbox.firstOpen',
    'hint.secondary.incoming',
  ];
  assert.deepEqual(CONTEXTUAL_HINT_IDS, expectedIds);
  assert.equal(CONTEXTUAL_HINTS.length, 6);
  assert.equal(CONTEXTUAL_HINT_TRIGGER_MAP.length, 6);
  assert.equal(HINT_AUTO_DISMISS_MS, 5000);

  const stripPlaceholders = (tpl) => String(tpl || '').replace(/\{[A-Za-z0-9_]+\}/g, '');
  CONTEXTUAL_HINTS.forEach((hint, idx) => {
    assert.equal(hint.id, expectedIds[idx]);
    assert.equal(hint.priority, idx + 1);
    assert.equal(CONTEXTUAL_HINT_TRIGGER_MAP[idx].hintId, hint.id);
    assert.equal(CONTEXTUAL_HINT_TRIGGER_MAP[idx].priority, hint.priority);
    assert.ok(/[\u4e00-\u9fff]/.test(hint.title));
    assert.ok(/[\u4e00-\u9fff]/.test(hint.body));
    assert.equal(findEmojiMatches(hint.title).length, 0);
    assert.equal(findEmojiMatches(hint.body).length, 0);
    assert.ok(!/\{[A-Za-z0-9_]+\}/.test(hint.body), `${hint.id} 存在未替换占位符`);
    assert.ok(!/\d/.test(stripPlaceholders(hint.template)), `${hint.id} 模板不得出现手写数字`);
    assert.equal(hint.body, renderTemplate(hint.template, hint.inject));
    const sentences = countChineseSentences(hint.body);
    assert.ok(sentences >= 1 && sentences <= 2, `${hint.id} 文案应 <= 2 句（实际 ${sentences}）`);
    assert.equal(getContextualHint(hint.id)?.id, hint.id);
  });

  // 校验各条默认注入与 src/content 一致
  const doorHint = getContextualHint('hint.door.firstHit');
  assert.equal(doorHint.inject.repairMinCost, CONFIG.repair.minCost);
  assert.equal(doorHint.inject.neutralizerName, getDeviceDef('neutralizer').name);
  assert.equal(doorHint.inject.repairBotName, getDeviceDef('repair_bot').name);
  assert.equal(doorHint.inject.regenIdleDelay, CONFIG.door.regenIdleDelay);

  const reagentHint = getContextualHint('hint.reagent.shortage');
  assert.equal(reagentHint.inject.startingReagent, CONFIG.startingReagent);
  assert.equal(reagentHint.inject.analyzerName, getDeviceDef('analyzer').name);
  assert.equal(reagentHint.inject.analyzerCostDream, getDeviceDef('analyzer').buildCost.dream);
  assert.equal(reagentHint.inject.analyzerRateLv1, getDeviceStats('analyzer', 1).reagentPerSec);

  const retreatHint = getContextualHint('hint.nightmare.retreat');
  const sulfuric = ACID_STAGES.find((s) => s.id === 'sulfuric');
  assert.equal(retreatHint.inject.retreatDuration, CONFIG.nightmare.retreatDuration);
  assert.equal(retreatHint.inject.retreatHealTargetPct, Math.round(CONFIG.nightmare.retreatHealTargetPct * 100));
  assert.equal(retreatHint.inject.sulfuricName, sulfuric.name);
  assert.equal(retreatHint.inject.burnHealReductionPct, Math.round(CONFIG.nightmare.burnHealReduction * 100));
  assert.equal(retreatHint.inject.retreatCooldown, CONFIG.nightmare.retreatCooldown);

  const customBuilt = buildContextualHint('hint.blindbox.firstOpen', { refundSummary: '60 梦能' });
  assert.ok(customBuilt.body.includes('60 梦能'));
});

test('1) hint.door.firstHit：门首次受击触发且注入修门费；未上床/未受击/已读/教程局不触发', () => {
  // 1a. 反例：未上床或满血未受击不触发
  const m1 = makeCompletedMachine(1000);
  const b1 = makeBridge(m1);
  const corridorState = setupClassicNightRun();
  corridorState.player.inBed = false;
  corridorState.events.push({ id: 901, kind: 'door_hit', text: '气密门受击' });
  assert.equal(b1.observeState(corridorState).hintTriggered, false);

  corridorState.player.inBed = true;
  corridorState.events = [];
  assert.equal(b1.observeState(corridorState).hintTriggered, false);

  // 1b. 正例：玩家房门受击掉血触发，并准确注入 getDoorRepairCost 数值
  const dmg = 40;
  corridorState.player.doorHp = corridorState.player.doorMaxHp - dmg;
  corridorState.events.push({ id: 902, kind: 'door_hit', text: `气密门受到 ${dmg} 点伤害` });
  const hitRes = b1.observeState(corridorState);
  assert.equal(hitRes.hintTriggered, true);
  assert.equal(hitRes.activeHint.id, 'hint.door.firstHit');
  const expectedCost = getDoorRepairCost(1, dmg, corridorState.player.doorMaxHp);
  assert.equal(hitRes.activeHint.inject.repairCost, expectedCost);
  assert.ok(hitRes.activeHint.body.includes(String(expectedCost)));

  // 1c. 本局及跨局关闭后不再重复
  b1.dismissHint('hint.door.firstHit');
  assert.ok(m1.hasHintTriggered('hint.door.firstHit'));
  corridorState.player.doorHp -= 20;
  corridorState.events.push({ id: 903, kind: 'door_hit', text: '再次受击' });
  assert.equal(b1.observeState(corridorState).hintTriggered, false);

  const reloaded = createTutorialMachine({ initial: m1.toSaveData() });
  const b2 = makeBridge(reloaded);
  const nextRun = setupClassicNightRun({ seed: 999 });
  nextRun.player.doorHp -= 30;
  nextRun.events.push({ id: 904, kind: 'door_hit', text: '新局受击' });
  assert.equal(b2.observeState(nextRun).hintTriggered, false);

  // 1d. 教程局内不触发
  const mTut = createTutorialMachine();
  mTut.start();
  const bTut = makeBridge(mTut);
  const tutRun = createRun({ mode: 'tutorial', roomId: 'room-301', difficulty: 'easy', seed: TUTORIAL_RUN_CONFIG.seed, autoBed: true });
  tutRun.screen = 'game';
  bTut.observeState(tutRun);
  tutRun.player.doorHp -= 40;
  tutRun.events.push({ id: 905, kind: 'door_hit', text: '教程局受击' });
  bTut.observeState(tutRun);
  assert.equal(bTut.getActiveHint(), null);
  assert.equal(mTut.hasHintTriggered('hint.door.firstHit'), false);
});

test('2) hint.reagent.shortage：试剂不足拦建造触发且缺口走 disabledReasonForResource；纯缺梦能/冷却/教程局不触发', () => {
  const m = makeCompletedMachine(2000);
  const bridge = makeBridge(m);
  const state = setupClassicNightRun();
  state.player.dream = 500;
  state.player.reagent = 0;

  // 2a. 反例：纯缺梦能建造失败不触发（层析仪纯梦能建造）
  state.player.dream = 10;
  const dreamOnlyReason = disabledReasonForResource(state, getDeviceDef('analyzer').buildCost);
  assert.equal(
    bridge.onAction({ type: 'buildBlocked', buildType: 'analyzer', cost: getDeviceDef('analyzer').buildCost, reason: dreamOnlyReason }, state).hintTriggered,
    false,
  );
  // 2a-1b. 梦晶矿机现为纯试剂建造：缺试剂时返回缺试剂提示且可触发试剂不足引导
  state.player.dream = 500;
  const mineCost = getDeviceDef('dream_mine').buildCost;
  assert.equal(mineCost.dream, 0);
  assert.equal(disabledReasonForResource(state, mineCost), `缺试剂 ${mineCost.reagent}`);
  // 2a-2. 反例：冷却中不触发
  assert.equal(
    bridge.onAction({ type: 'buildBlocked', buildType: 'blind_box', reason: '冷却 10s' }, state).hintTriggered,
    false,
  );

  // 2b. 正例：催化台（纯试剂建造）因试剂不足被拦
  state.player.dream = 500;
  state.player.reagent = 1;
  const catCost = getDeviceDef('catalyst').buildCost;
  const expectedReason = disabledReasonForResource(state, catCost);
  const expectedMissing = `缺试剂 ${catCost.reagent - 1}`;
  assert.equal(expectedReason, expectedMissing);
  const blockedRes = bridge.onAction({
    type: 'buildBlocked',
    buildType: 'catalyst',
    cost: catCost,
    reason: expectedReason,
  }, state);
  assert.equal(blockedRes.hintTriggered, true);
  assert.equal(blockedRes.activeHint.id, 'hint.reagent.shortage');
  assert.equal(blockedRes.activeHint.inject.shortageReason, expectedReason);
  assert.ok(blockedRes.activeHint.body.includes(expectedMissing));
  assert.ok(blockedRes.activeHint.body.includes(getDeviceDef('analyzer').name));

  // 2c. 关闭后跨局不再重复
  bridge.dismissHint('hint.reagent.shortage');
  const nextBridge = makeBridge(createTutorialMachine({ initial: m.toSaveData() }));
  assert.equal(
    nextBridge.onAction({ type: 'buildBlocked', buildType: 'catalyst', cost: catCost, reason: expectedReason }, state).hintTriggered,
    false,
  );

  // 2d. 教程局不触发
  const mTut = createTutorialMachine();
  mTut.start();
  const tutBridge = makeBridge(mTut);
  const tutState = { ...state, mode: 'tutorial' };
  assert.equal(
    tutBridge.onAction({ type: 'buildBlocked', buildType: 'catalyst', cost: catCost, reason: expectedReason }, tutState).hintTriggered,
    false,
  );
});

test('3) hint.nightmare.retreat：梦魇首次回巢触发；未回巢/已读/教程局不触发', () => {
  const m = makeCompletedMachine(3000);
  const bridge = makeBridge(m);
  const state = setupClassicNightRun();
  state.phase = 'night';
  state.activeNightmares = [{ id: 'nm-1', type: 'formaldehyde', state: 'attack', hp: 900, maxHp: 1200 }];

  // 3a. 未回巢不触发
  assert.equal(bridge.observeState(state).hintTriggered, false);

  // 3b. 首次回巢触发
  state.activeNightmares[0].state = 'retreat';
  const res = bridge.observeState(state);
  assert.equal(res.hintTriggered, true);
  assert.equal(res.activeHint.id, 'hint.nightmare.retreat');
  assert.ok(res.activeHint.body.includes(ACID_STAGES.find((s) => s.id === 'sulfuric').name));

  // 3c. 关闭并跨局不再重复
  bridge.dismissHint('hint.nightmare.retreat');
  const nextBridge = makeBridge(createTutorialMachine({ initial: m.toSaveData() }));
  assert.equal(nextBridge.observeState(state).hintTriggered, false);

  // 3d. 教程局不触发
  const mTut = createTutorialMachine();
  mTut.start();
  const tutBridge = makeBridge(mTut);
  const tutState = { ...state, mode: 'tutorial', activeNightmares: [{ id: 'nm-1', state: 'attack' }] };
  tutBridge.observeState(tutState);
  tutState.activeNightmares[0].state = 'retreat';
  tutBridge.observeState(tutState);
  assert.equal(tutBridge.getActiveHint(), null);
});

test('4) hint.bed.gateBlocked：升床被门门槛拦下触发；缺资源失败/已读/教程局不触发', () => {
  const m = makeCompletedMachine(4000);
  const bridge = makeBridge(m);
  const state = setupClassicNightRun();
  state.player.dream = 5000;
  state.player.reagent = 50;

  // 升床到 3 级成功，不触发门槛提示
  assert.equal(upgradeBed(state).ok, true);
  assert.equal(upgradeBed(state).ok, true);
  assert.equal(state.player.bedLevel, 3);
  assert.equal(bridge.onAction({ type: 'upgradeBed', ok: true, level: 3 }, state).hintTriggered, false);

  // 4a. 反例：缺资源失败（把门先升至 2 级、清空梦能后升 4 级床）不触发门槛提示
  const noResState = setupClassicNightRun({ seed: 4001 });
  noResState.player.dream = 5000;
  noResState.player.reagent = 50;
  assert.equal(upgradeBed(noResState).ok, true);
  assert.equal(upgradeBed(noResState).ok, true);
  assert.equal(upgradeDoor(noResState).ok, true);
  noResState.player.dream = 0;
  const resFail = upgradeBed(noResState);
  assert.equal(resFail.ok, false);
  const costLv4 = getBedUpgradeCost(3);
  assert.equal(
    bridge.onAction({
      type: 'upgradeBed',
      ok: false,
      reason: disabledReasonForResource(noResState, costLv4),
      cost: costLv4,
      error: resFail.error,
    }, noResState).hintTriggered,
    false,
  );

  // 4b. 正例：3 -> 4 级被 1 级门门槛拦下
  const gateFail = upgradeBed(state);
  assert.equal(gateFail.ok, false);
  assert.match(gateFail.error, /气密门/);
  const gateRes = bridge.onAction({ type: 'upgradeBed', ok: false, reason: 'doorGate', error: gateFail.error }, state);
  assert.equal(gateRes.hintTriggered, true);
  assert.equal(gateRes.activeHint.id, 'hint.bed.gateBlocked');
  assert.equal(gateRes.activeHint.inject.targetBedLevel, 4);
  assert.equal(gateRes.activeHint.inject.requiredDoorLevel, CONFIG.bed.doorGate[4]);
  assert.equal(gateRes.activeHint.inject.currentDoorLevel, 1);

  // 4c. 跨局不重复
  bridge.dismissHint('hint.bed.gateBlocked');
  const nextBridge = makeBridge(createTutorialMachine({ initial: m.toSaveData() }));
  assert.equal(nextBridge.onAction({ type: 'upgradeBed', ok: false, reason: 'doorGate', error: gateFail.error }, state).hintTriggered, false);

  // 4d. 教程局不触发
  const mTut = createTutorialMachine();
  mTut.start();
  const tutBridge = makeBridge(mTut);
  const tutState = { ...state, mode: 'tutorial' };
  tutBridge.onAction({ type: 'upgradeBed', ok: false, reason: 'doorGate', error: gateFail.error }, tutState);
  assert.equal(tutBridge.getActiveHint(), null);
  assert.equal(mTut.hasHintTriggered('hint.bed.gateBlocked'), false);
});

test('5) hint.blindbox.firstOpen：开盲盒出设施或即时补给均触发并注入返还额；起始设施/未开拆除/教程局不触发', () => {
  // 5a. 反例：起始随机设施与普通建造、拆未开占位盲盒都不触发
  const m = makeCompletedMachine(5000);
  const bridge = makeBridge(m);
  const state = setupClassicNightRun({ seed: 5001 });
  state.buildings = [{
    id: 'starter-1',
    type: 'dream_mine',
    level: 1,
    tile: findFreeTile(state),
    isStarter: true,
    fromBlindBox: false,
  }];
  assert.equal(bridge.observeState(state).hintTriggered, false);

  // 建普通炮台不触发
  state.player.dream = 500;
  const acidTile = findFreeTile(state);
  const acidRes = build(state, 'acid', { stage: 1 }, acidTile);
  assert.equal(acidRes.ok, true);
  assert.equal(bridge.onAction({ type: 'build', ok: true, buildType: 'acid', id: acidRes.id }, state).hintTriggered, false);

  // 建盲盒后未开启即直接拆除，不触发开盲盒提示
  const boxTile = findFreeTile(state);
  const boxRes = build(state, 'blind_box', {}, boxTile);
  assert.equal(boxRes.ok, true);
  assert.equal(bridge.onAction({ type: 'build', ok: true, buildType: 'blind_box', id: boxRes.id }, state).hintTriggered, false);
  assert.equal(sellBuilding(state, boxRes.id).ok, true);
  assert.equal(bridge.onAction({ type: 'sell', ok: true, id: boxRes.id }, state).hintTriggered, false);

  // 5b. 正例 A：真实盲盒等待开出（无论开出建筑还是即时补给）均触发并注入返还
  state.player.dream = 500;
  state.now += CONFIG.blindBox.cooldown + 1;
  const realTile = findFreeTile(state);
  const realBoxRes = build(state, 'blind_box', {}, realTile);
  assert.equal(realBoxRes.ok, true);
  bridge.observeState(state);
  for (let i = 0; i < 90; i += 1) {
    step(state, 1 / 60);
    const obs = bridge.observeState(state);
    if (obs.hintTriggered) {
      assert.equal(obs.activeHint.id, 'hint.blindbox.firstOpen');
      break;
    }
  }
  assert.ok(m.hasHintTriggered('hint.blindbox.firstOpen'), '真实开盲盒后应触发并持久化 hint.blindbox.firstOpen');

  // 5c. 正例 B：独立验证开出带 fromBlindBox 的建筑时，返还额严格等于 getBuildingSellRefund(b)
  const m2 = makeCompletedMachine(5002);
  const bridge2 = makeBridge(m2);
  const s2 = setupClassicNightRun({ seed: 5002 });
  bridge2.observeState(s2);
  const openedFacility = {
    id: 'bb-open-1',
    type: 'dream_mine',
    level: 1,
    tile: findFreeTile(s2),
    fromBlindBox: true,
    blindBoxPaidDream: 80,
    invested: { dream: 80, reagent: 0 },
  };
  s2.buildings.push(openedFacility);
  const obs2 = bridge2.observeState(s2);
  assert.equal(obs2.hintTriggered, true);
  assert.equal(obs2.activeHint.id, 'hint.blindbox.firstOpen');
  const expectedSummary = formatSellRefundSummary(getBuildingSellRefund(openedFacility));
  assert.equal(obs2.activeHint.inject.refundSummary, expectedSummary);
  assert.ok(obs2.activeHint.body.includes(expectedSummary));

  // 5d. 教程局不触发
  const mTut = createTutorialMachine();
  mTut.start();
  const bTut = makeBridge(mTut);
  const sTut = { ...s2, mode: 'tutorial' };
  assert.equal(bTut.observeState(sTut).hintTriggered, false);
});

test('6) hint.secondary.incoming：双魇难度前30秒触发并注入数值；简单/普通/过早/已出场/教程局不触发', () => {
  const m = makeCompletedMachine(6000);
  const bridge = makeBridge(m);

  // 6a. 反例：普通/简单难度没有次魇，不触发
  const normalState = setupClassicNightRun({ difficulty: 'normal' });
  normalState.phase = 'night';
  normalState.nightElapsed = 300;
  assert.equal(bridge.observeState(normalState).hintTriggered, false);

  // 6a-2. 反例：噩梦难度距离次魇还大于 30 秒，不触发
  const nmState = setupClassicNightRun({ difficulty: 'nightmare' });
  nmState.phase = 'night';
  nmState.nightElapsed = DIFFICULTIES.nightmare.secondaryAt - TUTORIAL_RUN_CONFIG.secondaryWarnBefore - 5;
  assert.equal(bridge.observeState(nmState).hintTriggered, false);

  // 6b. 正例：剩余 25 秒进入预警窗口触发
  nmState.nightElapsed = DIFFICULTIES.nightmare.secondaryAt - 25;
  const warnRes = bridge.observeState(nmState);
  assert.equal(warnRes.hintTriggered, true);
  assert.equal(warnRes.activeHint.id, 'hint.secondary.incoming');
  assert.equal(warnRes.activeHint.inject.remainingSec, 25);
  assert.equal(warnRes.activeHint.inject.secondaryAt, DIFFICULTIES.nightmare.secondaryAt);
  assert.ok(warnRes.activeHint.body.includes('25'));
  assert.ok(warnRes.activeHint.body.includes(String(DIFFICULTIES.nightmare.secondaryAt)));

  // 6c. 跨局不重复（换深渊难度也不重复）
  bridge.dismissHint('hint.secondary.incoming');
  const nextBridge = makeBridge(createTutorialMachine({ initial: m.toSaveData() }));
  const abyssState = setupClassicNightRun({ difficulty: 'abyss' });
  abyssState.phase = 'night';
  abyssState.nightElapsed = DIFFICULTIES.abyss.secondaryAt - 10;
  assert.equal(nextBridge.observeState(abyssState).hintTriggered, false);

  // 6d. 教程局不触发
  const mTut = createTutorialMachine();
  mTut.start();
  const bTut = makeBridge(mTut);
  const tutState = { ...nmState, mode: 'tutorial' };
  assert.equal(bTut.observeState(tutState).hintTriggered, false);
});

test('并发排队按 1→6 顺序展示、最多 1 条、手动关闭即记已读并切队首、5 秒自动消散且暂停冻结', () => {
  const m = makeCompletedMachine(7000);
  const bridge = makeBridge(m, 5000);
  const state = setupClassicNightRun({ difficulty: 'nightmare' });
  state.phase = 'night';
  bridge.observeState(state);

  // 同帧并发触发：第 6 条（次魇）、第 3 条（回巢）、第 1 条（受击）
  state.player.doorHp -= 20;
  state.events.push({ id: 7001, kind: 'door_hit', text: '门受击' });
  state.activeNightmares = [{ id: 'nm-1', state: 'retreat' }];
  state.nightElapsed = DIFFICULTIES.nightmare.secondaryAt - 20;

  const res = bridge.observeState(state);
  assert.equal(res.hintTriggered, true);
  assert.equal(bridge.getActiveHint().id, 'hint.door.firstHit', '并发时优先级 1 应排在最前');
  assert.deepEqual(
    bridge.getHintQueue().map((h) => h.id),
    ['hint.nightmare.retreat', 'hint.secondary.incoming'],
    '其余并发提示应按 3 -> 6 排序排队',
  );
  assert.equal(m.hasHintTriggered('hint.door.firstHit'), true);
  assert.equal(m.hasHintTriggered('hint.nightmare.retreat'), false);

  // 暂停与模态期间倒计时冻结
  const pausedTick = bridge.tickHints(6, { paused: true });
  assert.equal(pausedTick.changed, false);
  assert.equal(bridge.getActiveHint().id, 'hint.door.firstHit');

  // 非暂停流逝 3 秒仍在展示，流逝满 5 秒自动消散并弹出队首（3 号）
  assert.equal(bridge.tickHints(3).changed, false);
  assert.equal(bridge.getActiveHint().remainingMs, 2000);
  const expired = bridge.tickHints(2.1);
  assert.equal(expired.changed, true);
  assert.equal(bridge.getActiveHint().id, 'hint.nightmare.retreat');
  assert.equal(m.hasHintTriggered('hint.nightmare.retreat'), true);

  // 手动关闭 3 号后弹出 6 号，再关闭 6 号彻底清空
  const d1 = bridge.dismissHint('hint.nightmare.retreat');
  assert.equal(d1.dismissed, true);
  assert.equal(bridge.getActiveHint().id, 'hint.secondary.incoming');
  assert.equal(m.hasHintTriggered('hint.secondary.incoming'), true);

  const d2 = bridge.dismissHint('hint.secondary.incoming');
  assert.equal(d2.dismissed, true);
  assert.equal(bridge.getActiveHint(), null);
  assert.deepEqual(bridge.getHintQueue(), []);
});

test('tutorial.hints 持久化读写与旧存档兼容：不破坏旧字段且跨存档重开不再触发', () => {
  const store = new Map();
  const prevLS = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };
  try {
    // 旧存档无 tutorial 字段
    const legacy = {
      settings: { volume: 0.4, muted: false, reducedMotion: false, shake: true },
      records: { runs: 5, wins: 2, bestNight: 310, bestGrade: 'B', achievements: { first_win: 100 } },
    };
    store.set('horrible-dorm-reaction-v1', JSON.stringify(legacy));
    const loadedLegacy = loadSave();
    assert.deepEqual(loadedLegacy.tutorial.hints, {});
    assert.equal(loadedLegacy.records.runs, 5);

    const m1 = createTutorialMachine({ initial: loadedLegacy.tutorial, now: () => 88888 });
    const b1 = makeBridge(m1);
    const state = setupClassicNightRun({ difficulty: 'nightmare' });
    state.phase = 'night';
    state.nightElapsed = DIFFICULTIES.nightmare.secondaryAt - 15;
    assert.equal(b1.observeState(state).hintTriggered, true);

    saveSave({ settings: loadedLegacy.settings, records: loadedLegacy.records, tutorial: m1.toSaveData() });
    const reloaded = loadSave();
    assert.equal(reloaded.tutorial.hints['hint.secondary.incoming'], 88888);
    assert.equal(reloaded.records.runs, 5);

    // 重新启动状态机与桥接器：已读提示不再触发
    const m2 = createTutorialMachine({ initial: reloaded.tutorial });
    const b2 = makeBridge(m2);
    assert.equal(b2.observeState(state).hintTriggered, false);
  } finally {
    if (prevLS === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevLS;
  }
});

test('只读性断言：开启上下文提示观察并触发/关闭多条提示后，正常局模拟结果完全一致', () => {
  function runSimulation(withHints) {
    const state = createRun({
      mode: 'classic',
      roomId: 'room-301',
      difficulty: 'nightmare',
      seed: 20261215,
      autoBed: true,
      nightmareId: 'formaldehyde',
      secondaryNightmareId: 'benzene',
    });
    state.screen = 'game';

    let bridge = null;
    if (withHints) {
      bridge = makeBridge(makeCompletedMachine(9000));
      bridge.observeState(state);
    }

    for (let sec = 0; sec < 305; sec += 1) {
      if (sec === 1) {
        const tile = findFreeTile(state);
        const res = build(state, 'dream_mine', {}, tile);
        if (bridge) bridge.onAction({ type: 'build', ok: res.ok, buildType: 'dream_mine', id: res.id }, state);
      }
      if (sec === 5) {
        // 故意尝试建缺试剂的催化台
        const cost = getDeviceDef('catalyst').buildCost;
        const reason = disabledReasonForResource(state, cost);
        if (bridge) bridge.onAction({ type: 'buildBlocked', buildType: 'catalyst', cost, reason }, state);
      }
      if (sec === 35) {
        const tile = findFreeTile(state);
        const res = build(state, 'acid', { stage: 1 }, tile);
        if (bridge) bridge.onAction({ type: 'build', ok: res.ok, buildType: 'acid', id: res.id }, state);
      }
      if (sec === 60) {
        const ub = upgradeBed(state);
        if (bridge) bridge.onAction({ type: 'upgradeBed', ok: ub.ok, error: ub.error }, state);
      }
      for (let f = 0; f < 60; f += 1) {
        step(state, 1 / 60);
        if (bridge) {
          bridge.tickHints(1 / 60, { paused: Boolean(state.paused) });
          bridge.observeState(state);
          if (f === 30 && bridge.getActiveHint()?.id === 'hint.reagent.shortage') {
            bridge.dismissHint('hint.reagent.shortage');
          }
        }
      }
    }

    return {
      nightElapsed: state.nightElapsed,
      phase: state.phase,
      player: state.player,
      buildings: state.buildings,
      activeNightmares: state.activeNightmares,
      reactions: state.reactions,
      stats: state.stats,
      pressure: state.pressure,
      hintTriggeredCount: bridge ? Object.keys(bridge.onAction({}, null).snapshot.hints).length : 0,
    };
  }

  const baseline = runSimulation(false);
  const withHints = runSimulation(true);
  assert.ok(withHints.hintTriggeredCount >= 2, '只读对局中应真实触发至少 2 条上下文提示');
  assert.deepEqual(withHints.player, baseline.player);
  assert.deepEqual(withHints.buildings, baseline.buildings);
  assert.deepEqual(withHints.activeNightmares, baseline.activeNightmares);
  assert.deepEqual(withHints.reactions, baseline.reactions);
  assert.deepEqual(withHints.stats, baseline.stats);
  assert.deepEqual(withHints.pressure, baseline.pressure);
  assert.equal(withHints.nightElapsed, baseline.nightElapsed);
  assert.equal(withHints.phase, baseline.phase);
});

test('UI 提示气泡渲染与定位：含数值注入标记、无 Emoji、桌面与移动均不溢出且避开抽屉与档案卡', () => {
  for (const hint of CONTEXTUAL_HINTS) {
    const html = renderContextualHintMarkup({ ...hint, remainingMs: 4000, totalMs: 5000 });
    assert.ok(html.includes('局内提示'));
    assert.ok(html.includes('data-hint-dismiss="1"'));
    assert.ok(html.includes(`data-hint-open-chapter="${hint.chapter}"`));
    assert.ok(html.includes('class="tut-val"'));
    assert.equal(findEmojiMatches(html).length, 0);
  }

  // 桌面 1280x720：避开顶部 HUD、底部建造坞、右下档案卡
  const desktopAvoid = [
    { left: 0, top: 580, width: 1280, height: 140 }, // dock__bar
    { left: 960, top: 380, width: 300, height: 200 }, // inspector
  ];
  const dPos = computeContextualHintPlacement(
    { width: 340, height: 176 },
    { width: 1280, height: 720 },
    { hudTopRect: { left: 0, top: 0, width: 1280, height: 60 }, avoidRects: desktopAvoid },
  );
  assert.ok(dPos.left >= 0 && dPos.left + dPos.width <= 1280);
  assert.ok(dPos.top >= 62 && dPos.top + 176 <= 580);

  // 移动 390x844：避开顶部 HUD 与底部半开建造抽屉/档案卡
  const mobileAvoid = [
    { left: 0, top: 440, width: 390, height: 404 }, // mbuild-sheet (half)
  ];
  const mPos = computeContextualHintPlacement(
    { width: 344, height: 176 },
    { width: 390, height: 844 },
    { hudTopRect: { left: 0, top: 0, width: 390, height: 96 }, avoidRects: mobileAvoid },
  );
  assert.ok(mPos.left >= 0 && mPos.left + mPos.width <= 390);
  assert.ok(mPos.top >= 96 && mPos.top + 176 <= 440);
});

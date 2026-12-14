// 碱金属炮（锂→钠→钾→铷→铯→钫）专项单元测试：
// 验证 6 阶段解锁进阶、0.5s 投掷喷水延迟引爆、全额范围伤与双倍清虫、「遇水爆燃」反应链、标本虫伤害微调与渲染只读。

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ALKALI_STAGES,
  CONFIG,
  REACTIONS,
  getRoomFloorMeta,
  getSeriesStats,
} from '../src/content/index.js';
import {
  build,
  createRun,
  evolveAcid,
  step,
  upgradeBuilding,
} from '../src/game/index.js';
import { spawnMinion } from '../src/game/nightmare.js';
import { monsterState } from '../src/game/internals.js';
import { createFxSystem } from '../src/render/fx.js';

function advance(state, seconds, dt = 0.05) {
  let left = seconds;
  while (left > 1e-9) {
    const chunk = Math.min(dt, left);
    step(state, chunk);
    left -= chunk;
  }
}

test('碱金属炮 6 阶段可独立解锁进阶并直建高阶，绝不串改其他系列', () => {
  assert.equal(ALKALI_STAGES.length, 6);
  assert.deepEqual(ALKALI_STAGES.map((s) => s.id), ['lithium', 'sodium', 'potassium', 'rubidium', 'cesium', 'francium']);

  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 301, autoBed: true });
  state.player.dream = 1e6;
  state.player.reagent = 1e4;
  state.buildings = [];

  const b1 = build(state, 'alkali', { stage: 1 }, { x: 4, y: 5 });
  assert.equal(b1.ok, true);
  assert.equal(upgradeBuilding(state, b1.id).ok, true);
  assert.equal(upgradeBuilding(state, b1.id).ok, true);
  const evo = evolveAcid(state, b1.id);
  assert.equal(evo.ok, true);
  assert.equal(state.alkaliUnlocked, 2);
  assert.equal(state.acidUnlocked, 1);
  assert.equal(state.oxidUnlocked, 1);
  assert.equal(state.chelateUnlocked, 1);

  state.alkaliUnlocked = 6;
  const b6 = build(state, 'alkali', { stage: 6 }, { x: 3, y: 5 });
  assert.equal(b6.ok, true);
  const built = state.buildings.find((b) => b.id === b6.id);
  assert.equal(built.stage, 6);
});

test('碱金属炸弹先投掷再自动喷水，0.5s 延迟后引爆全额范围伤并对标本虫造成 2× 伤害', () => {
  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 302, nightmareId: 'formaldehyde', autoBed: true });
  state.player.dream = 1e6;
  state.player.reagent = 1e4;
  state.player.doorMaxHp = 1e9;
  state.player.doorHp = 1e9;
  state.buildings = [];
  state.alkaliUnlocked = 2;

  const built = build(state, 'alkali', { stage: 2 }, { x: 4, y: 5 });
  assert.equal(built.ok, true);

  // 推进到刚进入夜晚并唤出甲醛本体与 3 只标本虫
  advance(state, state.spawnAt + 0.1 - state.now, 0.1);
  const nm = state.activeNightmares[0];
  nm.type = 'formaldehyde';
  nm.state = 'attack';
  nm.targetRoomId = 'room-301';
  nm.pos = { ...getRoomFloorMeta('room-301').doorOutsideWorld };
  nm.maxHp = 1e8;
  nm.hp = 1e8;

  const minions = [
    spawnMinion(state, 'specimen', 'room-301', { parentNightmare: nm }),
    spawnMinion(state, 'specimen', 'room-301', { parentNightmare: nm }),
    spawnMinion(state, 'specimen', 'room-301', { parentNightmare: nm }),
  ];
  for (const m of minions) {
    m.hp = 1e5;
    m.maxHp = 1e5;
  }

  // 推进 0.1s 触发投掷，此时炸弹应进入 state.bombs 且尚未引爆扣血
  const hpBeforeThrow = nm.hp;
  const minionHpBefore = minions[0].hp;
  advance(state, 0.1, 0.05);
  assert.equal(state.bombs.length, 1, '发射后应立刻出现待引爆的碱金属炸弹');
  const bomb = state.bombs[0];
  assert.ok(Math.abs((bomb.detonateAt - bomb.createdAt) - 0.5) < 1e-6, '引爆延迟应为 0.5s');
  assert.ok(Math.abs((bomb.sprayAt - bomb.createdAt) - 0.25) < 1e-6, '自动喷水时间点应为 0.25s');
  assert.equal(nm.hp, hpBeforeThrow, '0.1s 投掷期间梦魇不应提前掉血');
  assert.equal(minions[0].hp, minionHpBefore, '0.1s 投掷期间标本虫不应提前掉血');

  // 推进到 0.35s（喷水期未爆）仍不提前扣血
  advance(state, 0.25, 0.05);
  assert.equal(state.bombs.length, 1, '0.35s 喷水蓄爆期炸弹仍应存在');
  assert.equal(nm.hp, hpBeforeThrow);

  // 推进越过 0.50s 引爆点：全部范围内目标同时受全额爆炸伤，标本虫吃 2× 倍率
  advance(state, 0.25, 0.05);
  assert.equal(state.bombs.length, 0, '引爆后炸弹应从 state.bombs 清除');
  const stats = getSeriesStats('alkali', 2, 1);
  // 钠（heat）打甲醛（弱 heat 1.5×）= 80 * 1.5 = 120
  const nmLoss = hpBeforeThrow - nm.hp;
  assert.ok(Math.abs(nmLoss - stats.damage * 1.5) < 1e-3, `梦魇应受 1.5× 热弱点伤 ${stats.damage * 1.5}，实际 ${nmLoss}`);
  for (const m of minions) {
    const mLoss = minionHpBefore - m.hp;
    assert.ok(Math.abs(mLoss - stats.damage * 2.0) < 1e-3, `全部标本虫应受 2× 全额伤 ${stats.damage * 2.0}，实际 ${mLoss}`);
  }
});

test('钾灼烧打断甲醛防腐回血，铷施加破甲，中和池触发遇水爆燃反应链', () => {
  assert.ok(REACTIONS.some((r) => r.id === 'water_detonation'));

  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 303, nightmareId: 'formaldehyde', autoBed: true });
  state.player.dream = 1e6;
  state.player.reagent = 1e4;
  state.player.doorMaxHp = 1e9;
  state.player.doorHp = 1e9;
  state.buildings = [];
  state.alkaliUnlocked = 4;

  // 放 3 阶钾 + 4 阶铷 + 相邻中和池
  const kRes = build(state, 'alkali', { stage: 3 }, { x: 4, y: 5 });
  const rbRes = build(state, 'alkali', { stage: 4 }, { x: 3, y: 5 });
  const nRes = build(state, 'neutralizer', {}, { x: 4, y: 4 });
  assert.equal(kRes.ok && rbRes.ok && nRes.ok, true);
  assert.ok(state.reactions.some((r) => r.id === 'water_detonation'), '相邻中和池应激活遇水爆燃');

  advance(state, state.spawnAt + 0.1 - state.now, 0.1);
  const nm = state.activeNightmares[0];
  nm.type = 'formaldehyde';
  nm.state = 'attack';
  nm.targetRoomId = 'room-301';
  nm.pos = { ...getRoomFloorMeta('room-301').doorOutsideWorld };
  nm.maxHp = 1e8;
  nm.hp = 1e8;

  // 推进 0.8s 让两颗炸弹均完成投掷与引爆
  advance(state, 0.8, 0.05);
  const ns = monsterState(state, nm.id);
  assert.ok(ns.burnUntil > state.now, '钾炮台水爆应为甲醛施加灼烧以打断自愈');
  assert.ok(ns.sunderUntil > state.now && ns.sunderPct >= 0.14, '铷炮台水爆应施加破甲效果');

  // 对比遇水爆燃 +22% 伤害加成：单独验证 3 阶钾打 1 个大血小怪时应打出 230 * 1.22 * 2
  const state2 = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 304, nightmareId: 'formaldehyde', autoBed: true });
  state2.player.dream = 1e6;
  state2.player.reagent = 1e4;
  state2.buildings = [];
  state2.alkaliUnlocked = 3;
  build(state2, 'alkali', { stage: 3 }, { x: 4, y: 5 });
  build(state2, 'neutralizer', {}, { x: 4, y: 4 });
  advance(state2, state2.spawnAt + 0.1 - state2.now, 0.1);
  const m = spawnMinion(state2, 'specimen', 'room-301');
  m.hp = 1e5;
  m.maxHp = 1e5;
  advance(state2, 0.7, 0.05);
  const expected = getSeriesStats('alkali', 3, 1).damage * 1.22 * 2.0;
  assert.ok(Math.abs((1e5 - m.hp) - expected) < 1e-2, `遇水爆燃后对虫伤应为 ${expected}，实际 ${1e5 - m.hp}`);
});

test('标本虫母体伤害系数已下调为 0.28×，且特效系统严格只读 state.bombs', () => {
  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 305, nightmareId: 'formaldehyde', autoBed: true });
  state.player.dream = 1e6;
  state.player.reagent = 1e4;
  state.buildings = [];
  build(state, 'alkali', { stage: 1 }, { x: 4, y: 5 });

  advance(state, state.spawnAt + 0.1 - state.now, 0.1);
  const nm = state.activeNightmares[0];
  nm.type = 'formaldehyde';
  nm.state = 'attack';
  nm.targetRoomId = 'room-301';
  nm.pos = { ...getRoomFloorMeta('room-301').doorOutsideWorld };

  const sp = spawnMinion(state, 'specimen', 'room-301', { parentNightmare: nm });
  const expectedDmg = Math.max(3, Math.round(nm.damage * 0.28 * 10) / 10);
  assert.equal(sp.damage, expectedDmg, `标本虫伤害应为母体 0.28× (${expectedDmg})，实际 ${sp.damage}`);

  // 推进 0.1s 产生炸弹，检验 fx.js 只读渲染
  advance(state, 0.1, 0.05);
  const snapshot = JSON.stringify(state.bombs);
  const fx = createFxSystem();
  const noopCtx = {
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
    beginPath() {}, arc() {}, moveTo() {}, lineTo() {}, stroke() {}, fill() {},
    ellipse() {}, fillRect() {}, strokeText() {}, fillText() {}, setLineDash() {},
    drawImage() {},
    measureText: () => ({ width: 20 }),
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  const env = {
    state,
    now: state.now,
    simNow: state.now,
    view: { cssW: 1280, cssH: 720, camX: 34, camY: 23, zoom: 1, tilePx: 48 },
  };
  fx.sync(env);
  fx.update(0.016, env);
  fx.drawWorld(noopCtx, env);
  assert.equal(JSON.stringify(state.bombs), snapshot, '渲染特效系统不得修改 state.bombs');
});

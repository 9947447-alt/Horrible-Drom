// 梦魇加强与深渊梯队验证：周期性技能重放、汞物理减伤、残血门死磕、回巢减伤与难度经验加速。
import test from 'node:test';
import assert from 'node:assert/strict';

import { CONFIG, DIFFICULTIES, FLOORPLAN, NIGHTMARES, getRoomFloorMeta } from '../src/content/index.js';
import { build, createRun, evolveAcid, step, upgradeBuilding } from '../src/game/index.js';
import { applyDamageToNightmare } from '../src/game/damage.js';
import { monsterState } from '../src/game/internals.js';
import { resolveRunPreview } from '../src/app/controller.js';

function advance(state, seconds, dt = 0.1) {
  let left = seconds;
  while (left > 1e-9 && (state.phase === 'prep' || state.phase === 'night')) {
    const slice = Math.min(dt, left);
    step(state, slice);
    left -= slice;
  }
}

test('苯环幽影与硫化氢在持续攻门期间可周期性重复施放招牌干扰技能', () => {
  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 701, autoBed: true });
  state.player.doorMaxHp = 1e9;
  state.player.doorHp = 1e9;
  state.player.dream = 1e5;
  state.buildings = [];
  const bRes = build(state, 'acid', { stage: 1 }, { x: 4, y: 5 });
  assert.equal(bRes.ok, true);
  const tower = state.buildings.find((b) => b.id === bRes.id);

  // 直接提升压力等级至 Lv.6 后等到生成主魇
  state.pressure.level = 6;
  state.pressure.xp = CONFIG.nightmare.pressureXpForLevel[6];
  advance(state, state.spawnAt + 0.5 - state.now, 0.1);

  const nm = state.activeNightmares[0];
  assert.ok(nm);
  nm.type = 'benzene';
  nm.state = 'attack';
  nm.targetRoomId = 'room-301';
  const ns = monsterState(state, nm.id);
  ns.nextSwitchAt = state.now + 999;
  ns.shieldUntil = 0;
  tower.disabledUntil = 0;

  // 推进 22 秒，确认苯环至少触发一次周期性停机脉冲与护盾
  let sawDisable = false;
  let sawShield = false;
  for (let i = 0; i < 220; i += 1) {
    advance(state, 0.1, 0.1);
    if (tower.disabledUntil > state.now) sawDisable = true;
    if (ns.shieldUntil > state.now) sawShield = true;
  }
  assert.equal(sawDisable, true, '苯环幽影应周期性触发共振脉冲停机玩家炮台');
  assert.equal(sawShield, true, '苯环幽影 Lv.6+ 应周期性刷新六元护盾');

  // 切为硫化氢验证周期性酸雾侵蚀且不再施加任何臭气锁修
  nm.type = 'hydrogen_sulfide';
  nm.statuses.repairLockUntil = 0;
  ns.nextAcidMistAt = 0;
  ns.nextCloudAt = 0;
  ns.dots = [];
  let sawAcidMist = false;
  for (let i = 0; i < 220; i += 1) {
    advance(state, 0.1, 0.1);
    if (ns.dots.some((d) => d.kind === 'mist')) sawAcidMist = true;
    assert.equal(nm.statuses.repairLockUntil || 0, 0, '移除臭气锁修后梦魇不得再施加 repairLockUntil');
  }
  assert.equal(sawAcidMist, true, '硫化氢在持续攻门期间应触发周期性酸雾侵蚀');

  // 切为白磷验证火墙也不再施加锁修
  nm.type = 'phosphorus';
  state.pressure.level = 9;
  ns.nextFireWallAt = 0;
  for (let i = 0; i < 150; i += 1) {
    advance(state, 0.1, 0.1);
    assert.equal(nm.statuses.repairLockUntil || 0, 0, '白磷火墙不得再施加 repairLockUntil');
  }
});

test('汞形怪 Lv.6 起物理抗性生效（物理伤害减免 30%）', () => {
  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 702, autoBed: true });
  state.player.doorMaxHp = 1e9;
  state.player.doorHp = 1e9;
  state.pressure.level = 6;
  state.pressure.xp = CONFIG.nightmare.pressureXpForLevel[6];
  advance(state, state.spawnAt + 0.5 - state.now, 0.1);

  const nm = state.activeNightmares[0];
  nm.type = 'mercury';
  nm.maxHp = 1e6;
  nm.hp = 1e6;
  const ns = monsterState(state, nm.id);
  ns.shieldUntil = 0;
  advance(state, 0.2, 0.1);

  assert.ok(ns.physicalResistUntil > state.now, '汞形怪 Lv.6 应激活 physicalResistUntil');
  // 汞自身抗 physical (0.5×)，叠加 Lv.6 physicalResistUntil (0.7×) 合计 0.35× -> 350
  const dealt = applyDamageToNightmare(state, nm, 1000, 'physical', { silent: true });
  assert.ok(Math.abs(dealt - 350) < 1e-6, `期望物理伤害减免至 350，实际为 ${dealt}`);
});

test('目标气密门残血（<=45%）时梦魇死磕不换房', () => {
  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 703, autoBed: true });
  advance(state, state.spawnAt + 0.5 - state.now, 0.1);

  const nm = state.activeNightmares[0];
  const ns = monsterState(state, nm.id);
  const meta301 = getRoomFloorMeta('room-301');
  nm.state = 'attack';
  nm.targetRoomId = 'room-301';
  nm.pos = { ...meta301.doorOutsideWorld };
  nm.hp = nm.maxHp;
  state.player.doorMaxHp = 10000;
  state.player.doorHp = 3500; // 35% <= 45%
  ns.nextSwitchAt = state.now + 0.2;

  advance(state, 1.0, 0.1);
  assert.equal(nm.targetRoomId, 'room-301', '目标门血量 <=45% 时梦魇不得轻易换房放过残血门');
  assert.ok(ns.nextSwitchAt > state.now, '应顺延下一次换房计时');
});

test('回巢逃跑梦魇拥有 25% 减伤但高伤/王水仍可击杀', () => {
  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 704, autoBed: true });
  state.player.doorMaxHp = 1e9;
  state.player.doorHp = 1e9;
  advance(state, state.spawnAt + 0.5 - state.now, 0.1);

  const nm = state.activeNightmares[0];
  nm.type = 'benzene';
  nm.state = 'retreat';
  nm.maxHp = 1e5;
  nm.hp = 1e5;
  const ns = monsterState(state, nm.id);
  ns.shieldUntil = 0;

  // 对无物理抗性的苯环在 retreat 状态造成 1000 点物理伤害，应受 25% 回巢减伤变为 750
  const reduced = applyDamageToNightmare(state, nm, 1000, 'physical', { silent: true });
  assert.ok(Math.abs(reduced - 750) < 1e-6, `回巢减伤后期望 750，实际 ${reduced}`);

  // ignoreResistAndShield（如王水炮真伤）应无视回巢减伤
  const trueDmg = applyDamageToNightmare(state, nm, 1000, 'corrosion', {
    silent: true,
    ignoreResistAndShield: true,
    fixedTypeMult: 1.35,
  });
  assert.ok(Math.abs(trueDmg - 1350) < 1e-6);

  // 残血直接可击杀
  applyDamageToNightmare(state, nm, nm.hp + 100, 'heat', { silent: true });
  assert.equal(nm.state, 'dead');
});

test('深渊与噩梦的难度梯队及经验成长倍率严格递增', () => {
  const e = DIFFICULTIES.easy;
  const n = DIFFICULTIES.normal;
  const nm = DIFFICULTIES.nightmare;
  const a = DIFFICULTIES.abyss;

  assert.ok(a.hpMult > nm.hpMult && nm.hpMult > n.hpMult && n.hpMult > e.hpMult);
  assert.ok(a.dmgMult > nm.dmgMult && nm.dmgMult > n.dmgMult && n.dmgMult > e.dmgMult);
  assert.ok(a.xpMult > nm.xpMult && nm.xpMult > n.xpMult && n.xpMult > e.xpMult);
  assert.ok(a.economyMult < nm.economyMult && nm.economyMult < n.economyMult && n.economyMult < e.economyMult);
  assert.ok(a.secondaryAt < nm.secondaryAt);

  // 深渊模式下相同夜晚时间累计的压力经验应明显高于普通模式
  const normalState = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 705, autoBed: true });
  const abyssState = createRun({ roomId: 'room-301', difficulty: 'abyss', seed: 705, autoBed: true });
  normalState.player.doorMaxHp = 1e9;
  normalState.player.doorHp = 1e9;
  abyssState.player.doorMaxHp = 1e9;
  abyssState.player.doorHp = 1e9;
  advance(normalState, CONFIG.prepDuration + 40, 0.25);
  advance(abyssState, CONFIG.prepDuration + 40, 0.25);
  assert.ok(abyssState.pressure.xp > normalState.pressure.xp * 1.05);
});

test('开局主魇首个索敌纯随机覆盖玩家与多名 AI 队友房间且同 seed 可复现', () => {
  const pickedRooms = new Set();
  let playerHits = 0;
  let aiHits = 0;

  for (let i = 0; i < 30; i += 1) {
    const seed = 900 + i * 37;
    const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed, autoBed: true });
    advance(state, state.spawnAt + 0.1 - state.now, 0.1);
    const nm = state.activeNightmares[0];
    assert.ok(nm && nm.targetRoomId, '主魇出生应选定目标房间');
    const occupied = new Set([
      state.player.roomId,
      ...state.roommates.filter((rm) => rm.alive && rm.inBed).map((rm) => rm.roomId),
    ]);
    assert.equal(occupied.has(nm.targetRoomId), true, '只能索敌已入住的存活房间');
    pickedRooms.add(nm.targetRoomId);
    if (nm.targetRoomId === state.player.roomId) playerHits += 1;
    else aiHits += 1;
  }

  assert.ok(playerHits >= 1, `30 局内至少应命中 1 次玩家房间（实际 ${playerHits}）`);
  assert.ok(aiHits >= 10, `30 局内应有大量开局索敌落在 AI 队友房间（实际 ${aiHits}）`);
  assert.ok(pickedRooms.size >= 4, `开局索敌应覆盖多数房间而非固定单房（实际命中 ${pickedRooms.size} 间）`);

  const runA = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 12345, autoBed: true });
  const runB = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 12345, autoBed: true });
  advance(runA, runA.spawnAt + 0.1 - runA.now, 0.1);
  advance(runB, runB.spawnAt + 0.1 - runB.now, 0.1);
  assert.equal(runA.activeNightmares[0].targetRoomId, runB.activeNightmares[0].targetRoomId);
});

test('Lv.6+ 压力经验差值严格递增且中后期强度保持可对抗曲线', () => {
  const { pressureXpForLevel, dmgScale, baseDamage, baseInterval } = CONFIG.nightmare;
  let prevDelta = 0;
  for (let lv = 2; lv <= CONFIG.nightmare.maxLevel; lv += 1) {
    const delta = pressureXpForLevel[lv] - pressureXpForLevel[lv - 1];
    assert.ok(delta > prevDelta, `Lv.${lv - 1}->Lv.${lv} 经验差值 (${delta}) 应严格大于上一级 (${prevDelta})`);
    prevDelta = delta;
  }

  for (let lv = 6; lv <= CONFIG.nightmare.maxLevel; lv += 1) {
    const dmgStep = dmgScale[lv] / dmgScale[lv - 1];
    assert.ok(dmgStep <= 1.90, `Lv.${lv} 伤害倍率增长 (${dmgStep.toFixed(2)}) 过高`);
  }

  const lv14Interval = Math.max(0.42, baseInterval * Math.max(0.68, 1 - (14 - 5) * 0.035));
  const lv14NormalDps = (baseDamage * dmgScale[14] * DIFFICULTIES.normal.dmgMult) / lv14Interval;
  const maxDoorHp = CONFIG.door.hp[CONFIG.door.maxLevel];
  const maxDoorCombatRegen = CONFIG.door.regenCombatByLevel[CONFIG.door.maxLevel];
  // 方案 B 满级门战时自动回血已提升至 20%/s，Lv.14 普通梦魇需高于门自愈才能破门且净削血可控（<= 30%/s）
  assert.ok(
    lv14NormalDps / maxDoorHp > maxDoorCombatRegen && lv14NormalDps / maxDoorHp - maxDoorCombatRegen <= 0.30,
    `普通难度 Lv.14 基础 DPS 占满级门血比例异常：${((lv14NormalDps / maxDoorHp) * 100).toFixed(2)}%/s（满级自愈 ${(maxDoorCombatRegen * 100).toFixed(1)}%/s）`,
  );
});

test('每局（含无参 createRun 与重开路径）梦魇完全随机覆盖多形态', () => {
  const unseededMains = new Set();
  for (let i = 0; i < 36; i += 1) {
    const state = createRun({ roomId: 'room-301', difficulty: 'normal', autoBed: true });
    unseededMains.add(state.nightmarePreview.mainId);
  }
  assert.ok(unseededMains.size >= 4, `未传 seed 连开 36 局应出现多种主魇，实际 ${unseededMains.size} 种`);

  const seededMains = new Set();
  for (let i = 0; i < 60; i += 1) {
    const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 1009 + i * 7919, autoBed: true });
    seededMains.add(state.nightmarePreview.mainId);
  }
  assert.equal(seededMains.size, NIGHTMARES.length, '60 组不同 seed 应覆盖全部 6 种主魇');

  const fixed = { mainId: NIGHTMARES[0].id, secondaryId: null };
  assert.deepEqual(resolveRunPreview(fixed, 'normal', { keepPreview: true }), fixed);

  const rerolled = new Set();
  for (let i = 0; i < 30; i += 1) {
    rerolled.add(resolveRunPreview(fixed, 'normal', {}).mainId);
  }
  assert.ok(rerolled.size >= 4, `默认重开路径应重新随机抽取梦魇，实际出现 ${rerolled.size} 种`);
});

test('三大炮台系列独立解锁进阶且实战机制（氧化破盾斩杀/络合降攻修门回能）真实生效', () => {
  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 912, autoBed: true });
  state.player.dream = 1e6;
  state.player.reagent = 1e4;
  state.buildings = [];

  // 氧化与络合独立解锁至阶段 6
  const oxBuild = build(state, 'oxid', { stage: 1 }, { x: 4, y: 5 });
  assert.equal(oxBuild.ok, true);
  assert.equal(upgradeBuilding(state, oxBuild.id).ok, true);
  assert.equal(upgradeBuilding(state, oxBuild.id).ok, true);
  const oxEvo = evolveAcid(state, oxBuild.id);
  assert.equal(oxEvo.ok, true);
  assert.equal(state.oxidUnlocked, 2);
  assert.equal(state.acidUnlocked, 1, '氧化进阶不得串改酸系解锁进度');

  state.oxidUnlocked = 6;
  state.chelateUnlocked = 6;
  state.buildings = [];
  const ox6 = build(state, 'oxid', { stage: 6 }, { x: 4, y: 5 });
  const ch6 = build(state, 'chelate', { stage: 6 }, { x: 4, y: 4 });
  assert.equal(ox6.ok, true);
  assert.equal(ch6.ok, true);

  // 唤醒梦魇测试氧化 6 阶无视回巢减伤 + 破盾，以及络合 6 阶降攻 + 修门回梦能
  state.pressure.level = 6;
  advance(state, state.spawnAt + 0.5 - state.now, 0.1);
  const nm = state.activeNightmares[0];
  nm.type = 'benzene';
  nm.state = 'attack';
  nm.targetRoomId = 'room-301';
  nm.pos = { ...getRoomFloorMeta('room-301').doorOutsideWorld };
  nm.maxHp = 1e8;
  nm.hp = 1e8;
  const ns = monsterState(state, nm.id);
  ns.shieldUntil = state.now + 10;
  nm.statuses.shieldUntil = ns.shieldUntil;

  state.player.doorMaxHp = 10000;
  state.player.doorHp = 8000;
  const dreamBefore = state.player.dream;
  advance(state, 1.8, 0.1);

  assert.ok(ns.shieldUntil <= state.now, '氧化 6 阶二氟化二氧炮应直接击碎梦魇护盾');
  assert.ok(ns.weakenUntil > state.now && ns.weakenPct >= 0.3, '络合 6 阶 EDTA 应施加高额降攻减益');
  assert.ok(ns.attackSlowUntil > state.now && ns.attackSlowPct >= 0.2, '络合 6 阶 EDTA 应施加攻速迟滞');
  assert.ok(state.player.doorHp > 8000 || state.player.dream > dreamBefore, '络合 6 阶命中应触发修门或汲取梦能');

  // 回巢逃跑期间氧化 6 阶应无视 25% 回巢减伤
  nm.state = 'retreat';
  const retreatDealt = applyDamageToNightmare(state, nm, 1000, 'heat', { silent: true, ignoreRetreatDR: true });
  const normalRetreatDealt = applyDamageToNightmare(state, nm, 1000, 'heat', { silent: true });
  assert.ok(retreatDealt > normalRetreatDealt, '氧化 6 阶 ignoreRetreatDR 应对回巢梦魇造成更高伤害');
});

test('持续灼烧/毒雾 DoT 门伤不额外刷压力经验，仅普攻正常累计磨门经验', () => {
  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 951, autoBed: true });
  state.pressure.level = 3;
  state.pressure.xp = CONFIG.nightmare.pressureXpForLevel[3];
  advance(state, state.spawnAt + 0.5 - state.now, 0.1);

  const nm = state.activeNightmares[0];
  assert.ok(nm);
  nm.type = 'phosphorus';
  nm.state = 'attack';
  nm.targetRoomId = 'room-301';
  nm.pos = { ...getRoomFloorMeta('room-301').doorOutsideWorld };
  nm.attackTimer = 999; // 暂停普攻，仅测 DoT 伤害

  state.player.doorMaxHp = 10000;
  state.player.doorHp = 10000;
  const ns = monsterState(state, nm.id);
  ns.nextSwitchAt = state.now + 999;
  ns.nextRetreatAt = state.now + 999;
  ns.dots = [{ kind: 'burn', roomId: 'room-301', dps: 500, until: state.now + 5 }];

  const xpBefore = state.pressure.xp;
  advance(state, 2, 0.1);
  const dotDamageDealt = 10000 - state.player.doorHp;
  assert.ok(dotDamageDealt > 300, 'DoT 应真实削减气密门血量');

  // DoT 期间经验增量应仅包含自然时间增长（xpPerSecond * 2），不含磨门经验
  const expectedTimeOnlyXp = CONFIG.nightmare.xpPerSecond * 2;
  assert.ok(
    Math.abs((state.pressure.xp - xpBefore) - expectedTimeOnlyXp) < 1,
    `DoT 门伤不应额外增加压力经验（实际增量 ${(state.pressure.xp - xpBefore).toFixed(2)}，纯时间应为 ${expectedTimeOnlyXp.toFixed(2)}）`,
  );

  // 恢复一次普攻，应正常计入磨门经验
  ns.dots = [];
  const xpBeforeAtk = state.pressure.xp;
  nm.attackTimer = 0.05;
  advance(state, 0.2, 0.1);
  const expectedMinDoorXp = (nm.damage / state.player.doorMaxHp) * CONFIG.nightmare.xpPerFullDoor * 0.5;
  assert.ok(
    state.pressure.xp - xpBeforeAtk > CONFIG.nightmare.xpPerSecond * 0.2 + expectedMinDoorXp,
    '普攻应正常产生磨门压力经验',
  );
});

test('淘汰经验上限、淘汰长冷却与 Lv7->Lv9 经验跨度防雪崩守卫', () => {
  assert.ok(CONFIG.nightmare.xpPerElimination <= 80, '单次淘汰经验不应过高以防连环跳级');
  assert.ok(CONFIG.roommates.eliminationCooldown >= 70, '连续淘汰冷却应至少 70 秒');
  const lv7To9Span = CONFIG.nightmare.pressureXpForLevel[9] - CONFIG.nightmare.pressureXpForLevel[7];
  assert.ok(lv7To9Span >= 750, `Lv7->Lv9 经验跨度 (${lv7To9Span}) 过小容易被连推跳过中盘`);

  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 952, autoBed: true });
  state.player.doorMaxHp = 1e9;
  state.player.doorHp = 1e9;
  advance(state, state.spawnAt + 0.5 - state.now, 0.1);
  state.nightElapsed = Math.max(state.nightElapsed, CONFIG.roommates.firstEliminationMinTime + 5);

  const [rm1, rm2] = state.roommates;
  rm1.doorHp = 0;
  advance(state, 0.1, 0.1);
  assert.equal(rm1.alive, false, '首名破门舍友应正常淘汰');

  // 冷却期内（<72s）第二名门血归零的舍友应受冷却锁保护保留 1 血
  advance(state, 50, 0.5);
  const xpBeforeSecondTry = state.pressure.xp;
  rm2.doorHp = 0;
  advance(state, 0.1, 0.1);
  assert.equal(rm2.alive, true, '淘汰冷却期内不应连续淘汰第二名舍友');
  assert.ok(rm2.doorHp >= 1, '被冷却保护的舍友门血应保留至少 1 点');
  assert.ok(
    state.pressure.xp - xpBeforeSecondTry < CONFIG.nightmare.xpPerElimination * 0.5,
    '未触发淘汰时不应发放淘汰经验',
  );
});

test('高压期 AI 舍友受攻提前升门且淘汰后梦魇按权重重选目标而非必锁玩家', () => {
  // 1. 高压期（Lv.6+）受攻门血 ~50% 时，有资源的舍友应立刻升门而非死等 <38%
  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 953, autoBed: true });
  state.player.doorMaxHp = 1e9;
  state.player.doorHp = 1e9;
  advance(state, state.spawnAt + 0.5 - state.now, 0.1);
  state.pressure.level = 6;
  state.pressure.xp = CONFIG.nightmare.pressureXpForLevel[6];

  const rm = state.roommates[0];
  rm.bedLevel = 4;
  rm.doorLevel = 4;
  rm.maxDoorHp = CONFIG.door.hp[4];
  rm.doorHp = Math.round(rm.maxDoorHp * 0.50);
  rm.dream = 1e5;
  rm.reagent = 1e4;
  rm.showerReadyAt = state.now + 999;

  const nm = state.activeNightmares[0];
  nm.state = 'attack';
  nm.targetRoomId = rm.roomId;
  nm.attackTimer = 999;
  monsterState(state, nm.id).nextSwitchAt = state.now + 999;

  advance(state, 2.0, 0.1);
  assert.ok(rm.doorLevel >= 5, `Lv.6 受攻 50% 血时舍友应提前升门保命（当前门级 Lv.${rm.doorLevel}）`);

  // 2. 多组 seed 下舍友被淘汰时，梦魇重选目标应分散到其他存活舍友与玩家房间
  const nextTargets = new Set();
  for (let i = 0; i < 16; i += 1) {
    const run = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 2000 + i * 37, autoBed: true });
    run.player.doorMaxHp = 1e9;
    run.player.doorHp = 1e9;
    advance(run, run.spawnAt + 0.5 - run.now, 0.1);
    run.nightElapsed = Math.max(run.nightElapsed, CONFIG.roommates.firstEliminationMinTime + 5);
    const victim = run.roommates[0];
    const hunter = run.activeNightmares[0];
    hunter.targetRoomId = victim.roomId;
    hunter.state = 'attack';
    victim.doorHp = 0;
    advance(run, 0.1, 0.1);
    assert.equal(victim.alive, false);
    assert.notEqual(hunter.targetRoomId, victim.roomId);
    if (hunter.targetRoomId) nextTargets.add(hunter.targetRoomId);
  }
  assert.ok(
    nextTargets.size >= 3,
    `淘汰舍友后梦魇应按权重重选多种存活目标而非 100% 强制锁玩家（实际命中 ${nextTargets.size} 间）`,
  );
});

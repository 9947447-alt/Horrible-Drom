// v4.0 综合验证：12 间大空间四向门房间、68×46 复杂楼层、阶梯物价修复与平滑夜魇成长、
// 梦晶矿机与创意新设施/新反应链、更聪明 AI 室友、走廊点击床位自动寻路。
// 运行：node --test tests/v4-overhaul.test.js

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CONFIG,
  DIFFICULTIES,
  FLOORPLAN,
  ROOMS,
  ROOMMATE_NAMES,
  getAcidStats,
  getBedUpgradeCost,
  getDoorUpgradeCost,
  getDeviceStats,
  getDeviceUpgradeCost,
  getRoom,
  getRoomFloorMeta,
  getSpecialStats,
  isBuildableTile,
} from '../src/content/index.js';
import {
  build,
  createRun,
  findPath,
  getIncomeRates,
  setPlayerMoveTarget,
  step,
  upgradeBuilding,
} from '../src/game/index.js';
import { monsterState } from '../src/game/internals.js';
import { getDockCatalog, cardBuildInfo } from '../src/ui/dock.js';

function advance(state, seconds, dt = 0.05) {
  let elapsed = 0;
  while (
    elapsed < seconds - 1e-9
    && (state.phase === 'prep' || state.phase === 'night')
  ) {
    const slice = Math.min(dt, seconds - elapsed);
    step(state, slice);
    elapsed += slice;
  }
}

function advanceUntil(state, predicate, maxSeconds = 60, dt = 0.05) {
  let elapsed = 0;
  while (
    elapsed < maxSeconds - 1e-9
    && (state.phase === 'prep' || state.phase === 'night')
    && !predicate(state)
  ) {
    const slice = Math.min(dt, secondsLeft(maxSeconds, elapsed));
    step(state, slice);
    elapsed += slice;
  }
  return Boolean(predicate(state));
}

function secondsLeft(maxSeconds, elapsed) {
  return Math.max(0.01, maxSeconds - elapsed);
}

test('v4.0 大楼层地图（84×58）、管井支柱与 20 间含嵌套四向门宿舍均连通', () => {
  assert.equal(FLOORPLAN.width, 84);
  assert.equal(FLOORPLAN.height, 58);
  assert.equal(ROOMS.length, 20);
  assert.ok(Array.isArray(FLOORPLAN.utilityShafts) && FLOORPLAN.utilityShafts.length >= 4);
  assert.ok(Array.isArray(FLOORPLAN.pillars) && FLOORPLAN.pillars.length >= 4);

  const sides = new Set(ROOMS.map((r) => r.doorSide));
  assert.deepEqual([...sides].sort(), ['east', 'north', 'south', 'west']);

  for (const room of ROOMS) {
    let buildable = 0;
    for (let y = 0; y < room.h; y += 1) {
      for (let x = 0; x < room.w; x += 1) {
        if (isBuildableTile(room, { x, y })) buildable += 1;
      }
    }
    const minBuildable = (room.nestedKind === 'alcove_inner' || room.nestedKind === 'door_inner') ? 16 : 36;
    assert.ok(buildable >= minBuildable, `${room.id} 可建格数应 >= ${minBuildable}，实际 ${buildable}`);
    const meta = getRoomFloorMeta(room.id);
    const path = findPath(null, FLOORPLAN.stairs.spawn, meta.bedAccessWorld);
    assert.ok(Array.isArray(path) && path.length > 1, `楼梯间到 ${room.id} 必须可达`);
  }
});

test('v4.0 床与门 I–VIII 严格递增收费（修复 Lv7->8 免费越界）与梦魇平滑升级曲线', () => {
  let prevBed = 0;
  let prevDoor = 0;
  for (let lv = 1; lv < CONFIG.bed.maxLevel; lv += 1) {
    const bc = getBedUpgradeCost(lv);
    const dc = getDoorUpgradeCost(lv);
    assert.ok(bc && bc.dream > prevBed, `床 Lv.${lv}->Lv.${lv + 1} 梦能费用应严格递增`);
    assert.ok(dc && dc.dream > prevDoor, `门 Lv.${lv}->Lv.${lv + 1} 梦能费用应严格递增`);
    prevBed = bc.dream;
    prevDoor = dc.dream;
  }
  assert.equal(getBedUpgradeCost(CONFIG.bed.maxLevel), null);
  assert.equal(getDoorUpgradeCost(CONFIG.door.maxLevel), null);
  assert.ok(CONFIG.nightmare.pressureXpForLevel[8] >= 1200);
  assert.ok(CONFIG.nightmare.pressureXpForLevel[14] >= 4000);
});

test('v4.0 梦晶矿机 I–VIII 独立产梦，与电弧线圈触发「压电采矿」额外 +35%', () => {
  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 101, autoBed: true });
  state.player.dream = 1e6;
  state.player.reagent = 50000;
  if (state.buildings[0]) state.buildings = [];

  const baseRate = getIncomeRates(state).dreamPerSec;
  const mineRes = build(state, 'dream_mine', {}, { x: 4, y: 2 });
  assert.equal(mineRes.ok, true, mineRes.error);

  const lv1Stats = getDeviceStats('dream_mine', 1);
  const withMineRate = getIncomeRates(state).dreamPerSec;
  assert.ok(Math.abs(withMineRate - (baseRate + lv1Stats.dreamPerSec)) < 1e-6);

  for (let lv = 1; lv < 8; lv += 1) {
    const cost = getDeviceUpgradeCost('dream_mine', lv);
    assert.ok(cost && cost.dream === 0 && cost.reagent > 0, `矿机 Lv.${lv}->${lv + 1} 应为纯试剂升级`);
    const up = upgradeBuilding(state, mineRes.id);
    assert.equal(up.ok, true, `矿机升至 ${lv + 1} 级失败: ${up.error}`);
  }
  const lv8Stats = getDeviceStats('dream_mine', 8);
  const lv8Rate = getIncomeRates(state).dreamPerSec;
  assert.ok(Math.abs(lv8Rate - (baseRate + lv8Stats.dreamPerSec)) < 1e-6);

  // 相邻建造电弧线圈 -> 触发压电采矿，矿机产率 +35%
  const teslaRes = build(state, 'tesla_coil', {}, { x: 4, y: 3 });
  assert.equal(teslaRes.ok, true, teslaRes.error);
  step(state, 0.1);
  assert.ok(state.reactions.some((r) => r.id === 'piezo_mining'), '应激活压电采矿反应链');
  const boostedRate = getIncomeRates(state).dreamPerSec;
  assert.ok(
    Math.abs(boostedRate - (baseRate + lv8Stats.dreamPerSec * 1.35)) < 1e-4,
    `压电采矿应使矿机 +35%，预期 ${baseRate + lv8Stats.dreamPerSec * 1.35}，实际 ${boostedRate}`,
  );
});

test('v4.0 液氮冻塔减速与 5 发冰封眩晕 + 「冰酸脆裂」破甲；电弧线圈破盾与棱镜增程', () => {
  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 202, autoBed: true });
  state.player.dream = 10000;
  state.player.reagent = 500;
  const meta = getRoomFloorMeta('room-301');

  // 放置酸塔 + 相邻液氮冻塔 -> 触发冰酸脆裂
  const acidRes = build(state, 'acid', { stage: 1 }, { x: 4, y: 4 });
  const cryoRes = build(state, 'cryo_turret', {}, { x: 4, y: 5 });
  assert.equal(acidRes.ok, true);
  assert.equal(cryoRes.ok, true);

  // 放棱镜增程仪紧邻电弧线圈（(2,3) 距门外 (4,8) 约 5.38 格 > 基础 4.5 格，经棱镜增程可覆盖）
  const teslaTile = { x: 2, y: 3 };
  const prismTile = { x: 2, y: 4 };
  const teslaRes = build(state, 'tesla_coil', {}, teslaTile);
  const prismRes = build(state, 'prism_relay', {}, prismTile);
  assert.equal(teslaRes.ok, true, teslaRes.error);
  assert.equal(prismRes.ok, true, prismRes.error);

  advance(state, state.spawnAt + 0.5 - state.now, 0.05);
  assert.ok(state.reactions.some((r) => r.id === 'cryo_brittle'), '应激活冰酸脆裂');

  const nm = state.activeNightmares[0];
  assert.ok(nm, '应刷出梦魇');
  nm.state = 'attack';
  nm.targetRoomId = 'room-301';
  nm.pos = { ...meta.doorOutsideWorld };
  nm.hp = 50000;
  nm.maxHp = 50000;
  nm.attackTimer = 999;

  // 给梦魇施加护盾，验证电弧线圈命中后破盾并显形
  const ns = monsterState(state, nm.id);
  ns.shieldUntil = state.now + 10;
  ns.shieldPct = 0.5;
  nm.stealthUntil = state.now + 10;

  // 验证棱镜增程距离：没有棱镜时 (2,2) 到门外 (4,7) 距离 ~5.38 > 基础射程 4.2；有棱镜后 +0.7 + ... 可覆盖或打门态命中
  const distToDoor = Math.hypot(meta.doorOutsideWorld.x - (getRoom('room-301').origin.x + teslaTile.x), meta.doorOutsideWorld.y - (getRoom('room-301').origin.y + teslaTile.y));
  const baseRange = getSpecialStats('tesla_coil', 1).range;
  const boost = getDeviceStats('prism_relay', 1).rangeBonus;
  assert.ok(distToDoor > baseRange && distToDoor <= baseRange + boost + CONFIG.boarding.nightmareCollisionRadius + 0.6);

  // 推进足够秒数让液氮冻塔累计 5 发热射触发冰封眩晕 + 电弧线圈命中
  advance(state, 5.2, 0.1);
  assert.ok((nm.statuses.slowUntil || 0) > state.now, '液氮冻塔应持续减速梦魇');
  assert.ok(ns.sunderUntil > state.now, '冰酸脆裂应附加破甲');
  assert.ok((nm.revealUntil || 0) > state.now, '电弧线圈应显形梦魇');
  assert.ok(ns.shieldUntil <= state.now, '电弧线圈命中应击破护盾');
});

test('v4.0 纳米焊门臂（无视锁修）+ 荆棘电极网（反伤与电解自愈甲）+ 震荡干扰塔与「聚焦过载」', () => {
  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 303, autoBed: true });
  state.player.dream = 10000;
  state.player.reagent = 500;
  const meta = getRoomFloorMeta('room-301');

  const botRes = build(state, 'repair_bot', {}, { x: 4, y: 4 });
  const thornsRes = build(state, 'thorns_grid', {}, { x: 4, y: 5 });
  const empRes = build(state, 'emp_beacon', {}, { x: 3, y: 5 });
  const prismRes = build(state, 'prism_relay', {}, { x: 3, y: 4 });
  assert.equal(botRes.ok, true);
  assert.equal(thornsRes.ok, true);
  assert.equal(empRes.ok, true);
  assert.equal(prismRes.ok, true);

  advance(state, state.spawnAt + 0.5 - state.now, 0.05);
  assert.ok(state.reactions.some((r) => r.id === 'electrolytic_armor'), '应激活电解自愈甲');
  assert.ok(state.reactions.some((r) => r.id === 'overclock_lens'), '应激活聚焦过载');

  const nm = state.activeNightmares[0];
  nm.state = 'attack';
  nm.targetRoomId = 'room-301';
  nm.pos = { ...meta.doorOutsideWorld };
  nm.hp = 50000;
  nm.maxHp = 50000;

  // 制造门伤 + 锁维修技能 + 蓄力爆燃待打断
  state.player.doorHp = 80;
  const ns = monsterState(state, nm.id);
  ns.repairLockUntil = state.now + 20;
  nm.statuses.repairLockUntil = ns.repairLockUntil;
  ns.pendingExplosion = { at: state.now + 12, roomId: 'room-301', damage: 500 };

  const hpBefore = state.player.doorHp;
  const nmHpBefore = nm.hp;
  nm.attackTimer = 0.01; // 让梦魇触发一次挠门受反伤
  advance(state, 1.5, 0.05);

  assert.ok(state.player.doorHp > hpBefore - nm.damage, '纳米焊门臂在锁修状态下仍应恢复门耐久');
  assert.ok(nm.hp < nmHpBefore, '荆棘电极网/脉冲塔应对梦魇造成电击伤害');
  assert.equal(ns.pendingExplosion, null, '震荡干扰塔脉冲应打断梦魇蓄力爆燃');
  assert.ok((nm.statuses.stunUntil || 0) > state.now - 1.5, '震荡干扰塔应施加过眩晕');
});

test('v4.0 更聪明的 5 名 AI 室友：抢占互异房间（留 6 空房）、积极升级床门并建造矿机与炮台', () => {
  const state = createRun({ difficulty: 'normal', seed: 19, autoBed: false });
  assert.equal(state.roommates.length, CONFIG.roommates.count);

  // 让玩家走入 301 上床并在后方观察 160 秒 AI 室友经营
  const meta301 = getRoomFloorMeta('room-301');
  const move = setPlayerMoveTarget(state, meta301.bedTilesWorld[0]);
  assert.equal(move.ok, true);
  assert.equal(move.targetBedRoomId, 'room-301');
  const boarded = advanceUntil(state, (s) => s.player.inBed, 20, 0.1);
  assert.equal(boarded, true, '点击 BED 格应自动寻路到 bedAccess 并上床');
  assert.equal(state.player.roomId, 'room-301');
  state.player.doorMaxHp = 1e9;
  state.player.doorHp = 1e9;

  advance(state, 160, 0.2);
  assert.equal(state.phase, 'night');

  const distinctRooms = new Set([state.player.roomId]);
  let bedUpgraded = 0;
  let doorUpgraded = 0;
  let totalBuildings = 0;
  let hasMine = false;
  let hasTower = false;

  for (const rm of state.roommates) {
    assert.ok(rm.roomId && rm.roomId !== state.player.roomId, `${rm.name} 应占领非玩家宿舍`);
    distinctRooms.add(rm.roomId);
    if (rm.bedLevel >= 2) bedUpgraded += 1;
    if (rm.doorLevel >= 2) doorUpgraded += 1;
    totalBuildings += rm.buildings.length;
    if (rm.buildings.some((b) => b.type === 'dream_mine')) hasMine = true;
    if (rm.buildings.some((b) => ['acid', 'oxid', 'chelate', 'alkali', 'cryo_turret', 'tesla_coil'].includes(b.type))) {
      hasTower = true;
    }
  }

  assert.equal(distinctRooms.size, 1 + CONFIG.roommates.count, '6 人应占据 6 间互异的宿舍（留 6 空房）');
  assert.ok(bedUpgraded >= 3, `多数 AI 应升级床位（实际 ${bedUpgraded}/${CONFIG.roommates.count}）`);
  assert.ok(doorUpgraded >= 2, `多数 AI 应升级气密门（实际 ${doorUpgraded}/${CONFIG.roommates.count}）`);
  assert.ok(totalBuildings >= 12, `AI 群组应积极建设防御（实际总建筑 ${totalBuildings}）`);
  assert.equal(hasMine, true, 'AI 应学会建造梦晶矿机');
  assert.equal(hasTower, true, 'AI 应学会建造主炮/反制特化炮台');
});

test('v4.1 取消天亮：双魇长夜超 650s 仍须击退全部梦魇才胜利', () => {
  const state = createRun({ roomId: 'room-301', difficulty: 'nightmare', seed: 42, autoBed: true });
  state.player.dream = 1e5;
  state.player.reagent = 500;
  if (!state.buildings.some((b) => b.type === 'acid')) {
    state.buildings = [];
    build(state, 'acid', { stage: 1 }, getRoom('room-301').starter.tile);
  }
  state.player.doorMaxHp = 1e9;
  state.player.doorHp = 1e9;
  advance(state, state.spawnAt + 5 - state.now, 0.1);

  for (const nm of state.activeNightmares) {
    nm.maxHp = 1e9;
    nm.hp = 1e9;
  }

  // 推进超过 650 秒并让次魇出现，保持梦魇存活
  let stepped = 0;
  while (state.nightElapsed < 650 && stepped < 800) {
    for (const nm of state.activeNightmares) {
      if (nm.state !== 'dead') {
        nm.maxHp = 1e9;
        nm.hp = 1e9;
      }
    }
    advance(state, 1, 0.1);
    stepped += 1;
  }

  assert.equal(state.phase, 'night', '取消天亮后超 650 秒不应自动胜利');
  assert.equal(state.result, null);
  assert.ok(state.activeNightmares.length >= 2, '噩梦难度次魇应已在场');
  assert.ok(state.clock >= 650, 'clock 应同步累计超过 650 秒');

  // 只击退第一只梦魇仍不得胜利
  const doorPos301 = getRoomFloorMeta('room-301').doorOutsideWorld;
  const [first, second] = state.activeNightmares;
  for (const b of state.buildings) b.disabledUntil = 0;
  first.maxHp = 5;
  first.hp = 5;
  first.statuses.stealthUntil = 0;
  first.statuses.shieldUntil = 0;
  monsterState(state, first.id).shieldUntil = 0;
  first.state = 'attack';
  first.targetRoomId = 'room-301';
  first.pos = { ...doorPos301 };
  advance(state, 3.0, 0.05);
  assert.ok(state.stats.kills >= 1, '第一只梦魇应被炮台实际击退');
  assert.equal(state.phase, 'night', '只杀第一只时第二只存活，不应提前判胜');

  // 击退最后一只梦魇后立刻胜利
  for (const b of state.buildings) b.disabledUntil = 0;
  second.maxHp = 5;
  second.hp = 5;
  second.statuses.stealthUntil = 0;
  second.statuses.shieldUntil = 0;
  monsterState(state, second.id).shieldUntil = 0;
  second.state = 'attack';
  second.targetRoomId = 'room-301';
  second.pos = { ...doorPos301 };
  advance(state, 3.0, 0.05);
  assert.equal(state.phase, 'victory');
  assert.equal(state.result?.outcome, 'victory');
  assert.doesNotMatch(state.result?.reason || '', /天亮/);
});

test('v5.0 后期梦魇数值攀升、Lv.14 后狂暴叠加，以及无限次回巢回血机制', () => {
  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 77, autoBed: true });
  state.player.doorMaxHp = 1e9;
  state.player.doorHp = 1e9;
  advance(state, state.spawnAt + 1 - state.now, 0.05);
  const nm = state.activeNightmares[0];
  assert.ok(nm);
  assert.equal(CONFIG.nightmare.maxRetreats, Infinity);

  const lv1Hp = nm.maxHp;
  const lv1Dmg = nm.damage;
  const lv1Interval = nm.attackInterval;

  // 触发多次撤退并验证突破旧版 2 次限制（无限回血，受冷却控制）
  const ns = monsterState(state, nm.id);
  for (let i = 0; i < 4; i += 1) {
    nm.state = 'attack';
    nm.targetRoomId = 'room-301';
    nm.hp = Math.max(1, Math.round(nm.maxHp * 0.08));
    ns.nextRetreatAt = 0;
    advance(state, 0.2, 0.05);
    assert.equal(nm.state, 'retreat', `第 ${i + 1} 次残血应触发撤退`);
    nm.pos = { ...FLOORPLAN.stairs.spawn };
    advance(state, CONFIG.nightmare.retreatDuration + 0.5, 0.1);
  }
  assert.equal(ns.retreatsUsed, 4, '单只梦魇应可无限次撤退回巢回血（已验证 4 次）');

  // 推进压力至 Lv.14 及以上并累加狂暴层数
  state.pressure.xp = CONFIG.nightmare.pressureXpForLevel[14] + CONFIG.nightmare.frenzyXpStep * 2 + 50;
  advance(state, 0.2, 0.05);
  assert.equal(state.pressure.level, 14);
  assert.ok(nm.maxHp > lv1Hp * 10, `Lv.14 血量应大幅提升（lv1=${lv1Hp}, lv14=${nm.maxHp}）`);
  assert.ok(nm.damage > lv1Dmg * 12, `Lv.14+狂暴攻击应显著提升（lv1=${lv1Dmg}, now=${nm.damage}）`);
  assert.ok(nm.attackInterval < lv1Interval, 'Lv.10+ 与狂暴应缩短攻击间隔');
  assert.equal(ns.frenzyStacks, 2, '应正确叠加 2 层狂暴');
});

test('v4.1 AI 舍友全操作 parity：稳定升床/升门 Lv.4+、应急喷淋清 DoT、进化酸系与置换旧塔', () => {
  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 1009, autoBed: true });
  state.player.doorMaxHp = 1e9;
  state.player.doorHp = 1e9;

  // 推进 320 秒，让 8 名 AI 舍友完整经历发育阶段
  let aiShowerUsed = false;
  let clearedDotByShower = false;
  let injectedDotOnce = false;

  for (let sec = 0; sec < 320; sec += 1) {
    // 顺带保护 AI 在前 150 秒不被提前拖走太多，以便充分观察中后期操作
    if (sec === 80 && !injectedDotOnce && state.activeNightmares[0]) {
      const targetRm = state.roommates.find((rm) => rm.alive);
      const nm = state.activeNightmares[0];
      if (targetRm && nm) {
        injectedDotOnce = true;
        targetRm.doorHp = Math.max(1, Math.round(targetRm.maxDoorHp * 0.55));
        const ns = monsterState(state, nm.id);
        ns.dots.push({ kind: 'burn', roomId: targetRm.roomId, dps: 4, until: state.now + 15 });
      }
    }

    advance(state, 1, 0.2);

    for (const rm of state.roommates) {
      if ((rm.showerReadyAt || 0) > state.now) {
        aiShowerUsed = true;
        const hasRemainingDot = state.activeNightmares.some((nm) =>
          (monsterState(state, nm.id).dots || []).some((d) => d.roomId === rm.roomId && d.until > state.now),
        );
        if (!hasRemainingDot && injectedDotOnce) clearedDotByShower = true;
      }
    }
  }

  const alive = state.roommates.filter((rm) => rm.alive);
  assert.ok(alive.length >= 4, '应有多名存活 AI 舍友');
  const maxBed = Math.max(...state.roommates.map((rm) => rm.bedLevel || 1));
  const maxDoor = Math.max(...state.roommates.map((rm) => rm.doorLevel || 1));
  const maxAcid = Math.max(...state.roommates.map((rm) => rm.acidUnlocked || 1));
  const avgBed = state.roommates.reduce((s, r) => s + (r.bedLevel || 1), 0) / state.roommates.length;
  const hasUpgradedMine = state.roommates.some((rm) => rm.buildings.some((b) => b.type === 'dream_mine' && b.level >= 2));

  assert.ok(maxBed >= 4, `AI 舍友最高冷凝床应升到 Lv.4+（实际 Lv.${maxBed}）`);
  assert.ok(maxDoor >= 4, `AI 舍友最高气密门应升到 Lv.4+（实际 Lv.${maxDoor}）`);
  assert.ok(avgBed >= 3.2, `全体 AI 舍友平均床位应明显成长（实际 Lv.${avgBed.toFixed(1)}）`);
  assert.equal(aiShowerUsed, true, 'AI 舍友在受伤/中 DoT 时应主动触发应急喷淋');
  assert.equal(clearedDotByShower, true, 'AI 应急喷淋应冲掉房门持续伤害 DoT');
  assert.equal(hasUpgradedMine, true, 'AI 舍友应会升级梦晶矿机');
  assert.ok(maxAcid >= 2, `AI 舍友应推动酸系研究进阶（实际 Stage ${maxAcid}）`);
});

test('v4.1 建造抽屉卡片（cardBuildInfo）下方展示真实动态数值作用简述', () => {
  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 11, autoBed: true });
  const catalog = getDockCatalog();
  const findItem = (type) => catalog.find((item) => item.type === type);

  const mineInfo = cardBuildInfo(findItem('dream_mine'), state);
  const minePerSec = getDeviceStats('dream_mine', 1).dreamPerSec;
  assert.equal(mineInfo.meta, `产梦能 +${Number.isInteger(minePerSec) ? minePerSec : minePerSec.toFixed(1)}/s`);
  assert.equal(mineInfo.badge, '限 0/4');

  const analyzerInfo = cardBuildInfo(findItem('analyzer'), state);
  assert.equal(analyzerInfo.meta, `产试剂 +${getDeviceStats('analyzer', 1).reagentPerSec.toFixed(2)}/s`);

  const botInfo = cardBuildInfo(findItem('repair_bot'), state);
  const expectedRepairPct = (getDeviceStats('repair_bot', 1).repairPctPerSec * 100).toFixed(1);
  assert.match(botInfo.meta, new RegExp(`焊修门\\s+${expectedRepairPct}%\\/s`));

  const acidInfo = cardBuildInfo(findItem('acid'), state, 1);
  assert.match(acidInfo.meta, new RegExp(`伤害\\s+${getAcidStats(1, 1).damage}`));
});

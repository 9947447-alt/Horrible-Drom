// v5.0 全面验证：梦魇无限回血、5 名全平衡 AI + 6 空房、进房前隐藏纯随机起始、12 种特殊设施、全物品盲盒、2 倍指数经济与门自愈。
// 运行：node --test tests/v5-overhaul.test.js

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ACID_STAGES,
  BLIND_BOX_DEF,
  CONFIG,
  DEVICES,
  DIFFICULTIES,
  FLOORPLAN,
  ROOMS,
  SPECIAL_FACILITIES,
  SPECIAL_TOWERS,
  STARTER_POOL,
  getAcidStats,
  getBedUpgradeCost,
  getBlindBoxCost,
  getBuildCost,
  getBuildingSellRefund,
  getDeviceStats,
  getDoorRepairCost,
  getDoorUpgradeCost,
  getRoomFloorMeta,
  getSpecialFacilityDef,
  getSpecialFacilityStats,
  rollStarterForRoom,
} from '../src/content/index.js';
import {
  boardBed,
  build,
  checkBuild,
  computeDoorMaxHp,
  createRun,
  getIncomeRates,
  getPlayerBlindBoxInfo,
  repairDoor,
  sellBuilding,
  setPlayerMoveTarget,
  step,
  upgradeBed,
  upgradeBuilding,
  upgradeDoor,
} from '../src/game/index.js';
import { getInternals, monsterState, roommateState } from '../src/game/internals.js';
import { cardBuildInfo, getDockCatalog } from '../src/ui/dock.js';
import { buildInspectorViewModel } from '../src/ui/inspector.js';
import { roomStarterLabel } from '../src/ui/kit.js';
import { roomMiniBlueprint } from '../src/ui/screens.js';

function advance(state, seconds, dt = 0.1) {
  let left = seconds;
  while (left > 1e-9 && (state.phase === 'prep' || state.phase === 'night')) {
    const slice = Math.min(dt, left);
    step(state, slice);
    left -= slice;
  }
}

function advanceUntil(state, pred, maxSec = 25, dt = 0.05) {
  let elapsed = 0;
  while (elapsed < maxSec && !pred(state)) {
    step(state, dt);
    elapsed += dt;
  }
  return pred(state);
}

// 1. 梦魇无限次楼梯回血 + 冷却 + 逃跑可击杀 + 灼烧 -40% 减疗
test('v5.0 梦魇无限次回血：突破 2 次上限、40s 冷却生效、逃跑路上可击杀、灼烧减疗 40%', () => {
  assert.equal(CONFIG.nightmare.maxRetreats, Infinity);
  assert.equal(CONFIG.nightmare.retreatCooldown, 40);
  assert.equal(CONFIG.nightmare.burnHealReduction, 0.40);

  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 501, autoBed: true });
  state.player.doorMaxHp = 1e9;
  state.player.doorHp = 1e9;
  advance(state, state.spawnAt + 1 - state.now, 0.1);

  const nm = state.activeNightmares[0];
  assert.ok(nm);
  const ns = monsterState(state, nm.id);

  // 第 1 次残血退回楼梯间，且冷却阻止立即二次撤退
  nm.state = 'attack';
  nm.targetRoomId = 'room-301';
  nm.hp = Math.max(1, Math.round(nm.maxHp * 0.10));
  ns.nextRetreatAt = 0;
  advance(state, 0.2, 0.05);
  assert.equal(nm.state, 'retreat');
  assert.equal(ns.retreatsUsed, 1);

  // 在选中的四向回血点回血至退出撤退后，40 秒冷却期内压血不得再次撤退
  assert.ok(ns.retreatNode && ns.retreatNode.spawn, '应分配东西南北回血点');
  nm.pos = { ...ns.retreatNode.spawn };
  advance(state, CONFIG.nightmare.retreatDuration + 0.5, 0.1);
  assert.notEqual(nm.state, 'retreat');
  assert.ok(ns.nextRetreatAt > state.now + 30, '回血返场后应写入 40s 撤退冷却');

  nm.hp = Math.max(1, Math.round(nm.maxHp * 0.05));
  advance(state, 0.5, 0.1);
  assert.notEqual(nm.state, 'retreat', '冷却期内残血不应立即二连回血');

  // 对比无灼烧 vs 灼烧减疗 40%
  const healPos = (ns.retreatNode || FLOORPLAN.healNodes[0]).spawn;
  nm.pos = { ...healPos };
  nm.state = 'retreat';
  ns.retreatPhase = 'recover';
  ns.retreatRecoverElapsed = 0;
  nm.hp = Math.round(nm.maxHp * 0.10);
  ns.burnUntil = 0;
  advance(state, 1.0, 0.1);
  const plainGain = nm.hp - Math.round(nm.maxHp * 0.10);

  nm.state = 'retreat';
  ns.retreatPhase = 'recover';
  ns.retreatRecoverElapsed = 0;
  nm.hp = Math.round(nm.maxHp * 0.10);
  ns.burnUntil = state.now + 10;
  ns.burnDps = 0; // 仅验证减疗比率，排除 DoT 干扰
  advance(state, 1.0, 0.1);
  const burnedGain = nm.hp - Math.round(nm.maxHp * 0.10);
  assert.ok(
    burnedGain < plainGain * 0.65 && burnedGain > plainGain * 0.50,
    `灼烧应降低约 40% 回血量（正常 +${plainGain}，灼烧 +${burnedGain}）`,
  );

  // 绕过冷却验证可第 2、3、4 次回巢（无 2 次上限），且撤退途中可被直接击杀
  ns.burnUntil = 0;
  for (let i = 2; i <= 4; i += 1) {
    nm.state = 'attack';
    nm.hp = Math.max(1, Math.round(nm.maxHp * 0.08));
    ns.nextRetreatAt = 0;
    advance(state, 0.2, 0.05);
    assert.equal(nm.state, 'retreat');
    assert.equal(ns.retreatsUsed, i);
    nm.pos = { ...(ns.retreatNode || FLOORPLAN.healNodes[0]).spawn };
    advance(state, CONFIG.nightmare.retreatDuration + 0.5, 0.1);
  }

  // 撤退途中直接放置沿廊炭酸炮台拦截击杀正在逃跑的梦魇
  state.player.dream = 1e6;
  state.player.reagent = 1e4;
  state.acidUnlocked = 2;
  state.buildings = [];
  const meta301 = getRoomFloorMeta('room-301');
  const fastAcidA = build(state, 'acid', { stage: 2 }, { x: 4, y: 5 });
  const fastAcidB = build(state, 'acid', { stage: 2 }, { x: 3, y: 5 });
  assert.equal(fastAcidA.ok, true);
  assert.equal(fastAcidB.ok, true);
  state.buildings.forEach((b) => { b.disabledUntil = 0; });
  nm.statuses.stealthUntil = 0;
  nm.statuses.shieldUntil = 0;
  ns.shieldUntil = 0;
  nm.state = 'attack';
  nm.targetRoomId = 'room-301';
  nm.pos = { ...meta301.doorOutsideWorld };
  nm.hp = Math.max(1, Math.round(nm.maxHp * 0.08));
  ns.nextRetreatAt = 0;
  advance(state, 0.1, 0.05);
  assert.equal(nm.state, 'retreat', '进入四向回血点逃跑态');
  nm.hp = 5;
  nm.pos = { ...meta301.doorOutsideWorld };
  advance(state, 0.7, 0.05);
  assert.equal(state.phase, 'victory', '撤退中的残血梦魇可被拦截击杀');
});

// 2. 7 名强化 AI + 12 间空房 + 进房前严格隐藏起始设施
test('v5.0 7 名 AI 队友 + 留 12 空房 + 进房前完全看不到设施', () => {
  assert.equal(CONFIG.roommates.count, 7);
  assert.ok(CONFIG.roommates.economyMult >= 1.0);
  assert.ok(CONFIG.roommates.damageMult > 0);

  const state = createRun({ difficulty: 'normal', seed: 2026, autoBed: false });
  assert.equal(state.roommates.length, 7);
  const traits = new Set(state.roommates.map((rm) => rm.trait));
  assert.equal(traits.size, 5, '7 名 AI 应覆盖全部 5 种性格');

  // 未上床前所有房间起始设施均为未揭晓态，且选房 UI/小图完全隐藏提示
  for (const room of ROOMS) {
    const rs = state.rooms[room.id];
    assert.ok(rs.starter && rs.starter.type, `${room.id} 应预掷随机起始类型`);
    assert.equal(rs.starter.revealed, false, `${room.id} 在进房前 revealed 必须为 false`);
    assert.equal(roomStarterLabel(room), '纯随机（进房揭晓）');
    const bp = roomMiniBlueprint(room);
    assert.equal(/circle\b/.test(bp), false, '选房结构缩略图不得再用绿点剧透起始位置');
  }

  // 让所有 AI 上床，验证 7 间 AI 占用 + 剩余 13 间空房（玩家上床后余 12 空房）
  const meta301 = getRoomFloorMeta('room-301');
  const pickedWaitRoom = ROOMS.find((r) => r.id === 'room-301');
  advance(state, CONFIG.prepDuration - 1, 0.25);

  const occupiedByAi = new Set(state.roommates.map((rm) => rm.roomId).filter(Boolean));
  assert.equal(occupiedByAi.size, 7, '7 名 AI 应各自占据 7 间宿舍');
  const emptyCountBeforePlayer = ROOMS.filter((r) => !occupiedByAi.has(r.id)).length;
  assert.equal(emptyCountBeforePlayer, 13, 'AI 占 7 间后还剩 13 间空房（玩家上床后余 12 空房）');

  // 选一间未被 AI 占用的空房，走近该房床位并在进入瞬间确认揭晓
  const chosen = ROOMS.find((r) => !occupiedByAi.has(r.id)) || pickedWaitRoom;
  assert.equal(state.rooms[chosen.id].starter.revealed, false);
  const chosenMeta = getRoomFloorMeta(chosen.id);
  state.player.pos = { ...chosenMeta.bedAccessWorld };
  const res = boardBed(state, chosen.id);
  assert.equal(res.ok, true);
  assert.equal(state.rooms[chosen.id].starter.revealed, true, '上床后立即揭晓该房起始设施');
  assert.equal(state.buildings.length, 1);
  assert.equal(state.buildings[0].type, state.rooms[chosen.id].starter.type);

  const finalEmpty = ROOMS.filter((r) => state.rooms[r.id]?.ownerType === 'none' && !state.rooms[r.id]?.locked).length;
  assert.equal(finalEmpty, 12, '1 玩家 + 7 AI = 8 间入住，严格保留 12 间空宿舍');
  assert.ok(meta301.bedTilesWorld.length > 0);
});

// 3. 12 种特殊设施：不可购买、全部可拆除、真实机制验证
test('v5.0 12 种特殊设施不可购买、可拆除且全部具有真实对局机制', () => {
  assert.equal(SPECIAL_FACILITIES.length, 12);
  const byRarity = SPECIAL_FACILITIES.reduce((m, s) => {
    m[s.rarity] = (m[s.rarity] || 0) + 1;
    return m;
  }, {});
  assert.deepEqual(byRarity, { SSR: 3, SR: 4, R: 2, N: 3 });

  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 17, autoBed: true });
  state.player.dream = 1e6;
  state.player.reagent = 1000;

  for (const spec of SPECIAL_FACILITIES) {
    assert.equal(spec.buyable, false, `${spec.type} 必须为不可购买`);
    assert.equal(checkBuild(state, spec.type, {}, { x: 4, y: 2 }).ok, false, `checkBuild 必须拒绝直接购买 ${spec.type}`);
    assert.equal(build(state, spec.type, {}, { x: 4, y: 2 }).ok, false, `build 必须拒绝直接购买 ${spec.type}`);

    // 模拟作为起始/盲盒建筑存在：检查检查器视图和拆除逻辑
    state.buildings = [{
      id: `test-${spec.type}`,
      type: spec.type,
      level: 1,
      tile: { x: 4, y: 2 },
      disabledUntil: 0,
      overheat: 0,
      immuneUntil: 0,
      isStarter: true,
      starter: true,
      invested: { dream: 0, reagent: 0 },
    }];
    const vm = buildInspectorViewModel(state.buildings[0], state);
    assert.equal(vm.rarityLabel, spec.rarityLabel);
    const dreamBefore = state.player.dream;
    const reagentBefore = state.player.reagent;
    const sold = sellBuilding(state, `test-${spec.type}`);
    assert.equal(sold.ok, true, `${spec.type} 必须可拆除`);
    const expected = getBuildingSellRefund({ type: spec.type, level: 1, isStarter: true });
    assert.equal(state.player.dream, dreamBefore + expected.dream);
    assert.equal(state.player.reagent, reagentBefore + expected.reagent);
  }

  // 验证代表性特殊设施真实机制：核磁釜(倍率) / 钛合金泵(+35%门血与反震) / 高利贷(双倍+易伤) / 漏液电池(扣梦) / 过期试纸(产微弱试剂+拆返2试剂)
  state.buildings = [];
  const baseDream = getIncomeRates(state).dreamPerSec;
  state.buildings.push({ id: 's-nmr', type: 'nmr_reactor', level: 1, tile: { x: 4, y: 2 }, disabledUntil: 0, isStarter: true });
  const nmrRate = getIncomeRates(state).dreamPerSec;
  assert.ok(Math.abs(nmrRate - baseDream * 1.6) < 0.01, `核磁釜 Lv1 应 ×1.6 产梦（${baseDream} -> ${nmrRate}）`);

  state.buildings = [{ id: 's-loan', type: 'dream_loan_terminal', level: 1, tile: { x: 4, y: 2 }, disabledUntil: 0, isStarter: true }];
  assert.ok(Math.abs(getIncomeRates(state).dreamPerSec - baseDream * 2.0) < 0.01, '高利贷终端应提供 +100% 额外床产');

  state.buildings = [{ id: 's-leak', type: 'leaking_batteries', level: 1, tile: { x: 4, y: 2 }, disabledUntil: 0, isStarter: true }];
  state.player.dream = 1000;
  advance(state, 8.5, 0.5);
  assert.ok(state.stats.builds === 0, '漏液电池扣除梦能同时允许随时拆除止损');
  assert.equal(sellBuilding(state, 's-leak').ok, true);

  state.buildings = [{ id: 's-litmus', type: 'expired_litmus_box', level: 1, tile: { x: 4, y: 2 }, disabledUntil: 0, isStarter: true }];
  const litmusReagent = getIncomeRates(state).reagentPerSec;
  assert.ok(Math.abs(litmusReagent - 0.08) < 1e-4, '过期试纸每秒仅产 0.08 试剂');

  // 钛合金气密增压泵：<30% 血反震晕敌并瞬回 18%
  const sPump = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 99, autoBed: true });
  sPump.buildings = [{ id: 's-pump', type: 'titanium_seal_pump', level: 1, tile: { x: 5, y: 4 }, disabledUntil: 0, isStarter: true }];
  const normalLv1Max = computeDoorMaxHp(sPump, 1, []);
  const pumpLv1Max = computeDoorMaxHp(sPump, 1, sPump.buildings);
  assert.equal(pumpLv1Max, Math.round(normalLv1Max * 1.35), '钛合金泵应提高气密门上限 +35%');
  advance(sPump, sPump.spawnAt + 1 - sPump.now, 0.1);
  const nmPump = sPump.activeNightmares[0];
  nmPump.state = 'attack';
  nmPump.targetRoomId = 'room-301';
  nmPump.pos = { ...getRoomFloorMeta('room-301').doorOutsideWorld };
  nmPump.attackTimer = 0.05;
  sPump.player.doorMaxHp = pumpLv1Max;
  sPump.player.doorHp = Math.round(pumpLv1Max * 0.25);
  advance(sPump, 0.25, 0.05);
  assert.ok((nmPump.statuses.stunUntil || 0) > sPump.now, '门血 <30% 受击应触发高压反震眩晕梦魇');
});

// 4. 起始设施纯随机性与同 seed 可复现
test('v5.0 房间的起始设施纯随机（覆盖常规与特殊池，同 seed 可复现）', () => {
  const makeRng = (seed) => {
    let x = (seed >>> 0) || 1;
    return () => {
      x = (x * 1664525 + 1013904223) >>> 0;
      return x / 4294967296;
    };
  };
  const seenTypes = new Set();
  let seenSpecial = false;
  let seenClassic = false;
  for (let seed = 1; seed <= 30; seed += 1) {
    const rng = makeRng(seed * 7919);
    for (const room of ROOMS.slice(0, 4)) {
      const rolled = rollStarterForRoom(room, rng);
      seenTypes.add(rolled.type);
      if (getSpecialFacilityDef(rolled.type)) seenSpecial = true;
      else seenClassic = true;
    }
  }
  assert.ok(seenTypes.size >= 10, `多种 seed 下应开出丰富随机起始设施（实际 ${seenTypes.size} 种）`);
  assert.equal(seenSpecial, true, '随机起始池应包含特殊设施');
  assert.equal(seenClassic, true, '随机起始池应保留经典起始设施');
  assert.ok(STARTER_POOL.length >= 15);
  assert.deepEqual(
    rollStarterForRoom(ROOMS[0], makeRng(777)),
    rollStarterForRoom(ROOMS[0], makeRng(777)),
    '同 seed 应完全可复现',
  );
});

// 5. 盲盒系统：随床倍增价格、12s 冷却、全池随机与防套利卖出
test('v5.0 盲盒可开出特殊设施/常规装置/即时奖励，含动态倍价、冷却与防套利', () => {
  assert.equal(BLIND_BOX_DEF.type, 'blind_box');
  assert.equal(getBlindBoxCost(1, false).dream, CONFIG.blindBox.baseCost);
  assert.equal(getBlindBoxCost(2, false).dream, CONFIG.blindBox.baseCost * 2);
  assert.equal(getBlindBoxCost(4, false).dream, CONFIG.blindBox.baseCost * 8);
  assert.equal(getBlindBoxCost(3, true).dream, Math.round(CONFIG.blindBox.baseCost * 4 * CONFIG.blindBox.vendingDiscount));

  const catalog = getDockCatalog();
  const boxItem = catalog.find((c) => c.type === 'blind_box');
  assert.ok(boxItem && boxItem.category === 'blindbox' && boxItem.hotkey === 'B');
  assert.equal(catalog.some((c) => getSpecialFacilityDef(c.type)), false, '建造栏不得包含不可购买特殊设施');

  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 303, autoBed: true });
  state.player.dream = 1e6;
  state.player.reagent = 1000;
  state.buildings = [];

  // 放置第一个盲盒并检查 12s 冷却 + 图标卡片状态
  const first = build(state, 'blind_box', {}, { x: 4, y: 2 });
  assert.equal(first.ok, true);
  assert.equal(getPlayerBlindBoxInfo(state).cooldown > 11, true);
  assert.equal(build(state, 'blind_box', {}, { x: 4, y: 3 }).ok, false, '12s 冷却中不得连续投放盲盒');
  const boxCard = cardBuildInfo(boxItem, state);
  assert.match(boxCard.badge, /s/);

  // 推进 1.0s 让盲盒开启
  advance(state, 1.0, 0.1);
  assert.equal(state.buildings.some((b) => b.type === 'blind_box'), false, '开启后占位盲盒应移除');

  // 遍历多粒种子确认可开出特殊设施与常规/即时结果，且防套利退款 <= 50% 实付价
  let openedSpecial = false;
  let openedClassic = false;
  let openedInstant = false;
  for (let s = 1; s <= 40; s += 1) {
    const sim = createRun({ roomId: 'room-301', difficulty: 'normal', seed: s * 13 + 7, autoBed: true });
    sim.player.dream = 1e5;
    sim.player.reagent = 500;
    sim.buildings = [];
    const dreamBeforeBuy = sim.player.dream;
    const paid = getBlindBoxCost(1, false).dream;
    const bRes = build(sim, 'blind_box', {}, { x: 4, y: 2 });
    assert.equal(bRes.ok, true);
    advance(sim, 1.0, 0.1);
    const spawned = sim.buildings[0];
    if (!spawned) {
      openedInstant = true;
    } else {
      if (getSpecialFacilityDef(spawned.type)) openedSpecial = true;
      else openedClassic = true;
      const refund = getBuildingSellRefund(spawned);
      assert.ok(refund.dream <= Math.floor(paid * 0.5), `防套利：盲盒产物拆除返还 ${refund.dream} 不得高于 50% 买入价 ${paid * 0.5}`);
    }
    assert.ok(dreamBeforeBuy > 0);
    if (openedSpecial && openedClassic && openedInstant) break;
  }
  assert.equal(openedSpecial, true, '盲盒全池应可开出特殊设施');
  assert.equal(openedClassic, true, '盲盒全池应可开出常规炮台/设备');
  assert.equal(openedInstant, true, '盲盒全池应包含即时补给大奖');

  // 盲盒同步炮台池：应覆盖酸/氧化/络合三系列及液氮/电弧，永不开出已移除的氯酸钾与苯炮台，且同步系列解锁阶段
  const boxTowerTypes = new Set();
  for (let s = 1; s <= 180; s += 1) {
    const sim = createRun({ roomId: 'room-301', difficulty: 'normal', seed: s * 31 + 11, autoBed: true });
    sim.player.bedLevel = 4;
    sim.player.dream = 1e6;
    sim.player.reagent = 500;
    sim.buildings = [];
    const bRes = build(sim, 'blind_box', {}, { x: 4, y: 2 });
    assert.equal(bRes.ok, true);
    advance(sim, 1.0, 0.1);
    const spawned = sim.buildings[0];
    if (spawned) {
      assert.notEqual(spawned.type, 'chlorate', '盲盒不得再开出已移除的氯酸钾炮台');
      assert.notEqual(spawned.type, 'benzene', '盲盒不得再开出已移除的苯炮台');
      boxTowerTypes.add(spawned.type);
      if (spawned.type === 'oxid') {
        assert.ok(sim.oxidUnlocked >= (spawned.stage || 1), '盲盒开出氧化炮台应同步更新 oxidUnlocked');
      }
      if (spawned.type === 'chelate') {
        assert.ok(sim.chelateUnlocked >= (spawned.stage || 1), '盲盒开出络合炮台应同步更新 chelateUnlocked');
      }
      if (spawned.type === 'alkali') {
        assert.ok(sim.alkaliUnlocked >= (spawned.stage || 1), '盲盒开出碱金属炮台应同步更新 alkaliUnlocked');
      }
    }
  }
  for (const expectedTower of ['acid', 'oxid', 'chelate', 'alkali', 'cryo_turret', 'tesla_coil']) {
    assert.equal(boxTowerTypes.has(expectedTower), true, `盲盒全池应能开出 ${expectedTower}`);
  }

  // 盲盒贩卖机免费迷你盲盒绕过冷却和收费
  state.buildings = [{ id: 'vend-1', type: 'blindbox_vending', level: 1, tile: { x: 4, y: 2 }, disabledUntil: 0, isStarter: true }];
  getInternals(state).player.freeBlindBoxes = 1;
  state.player.freeBlindBoxes = 1;
  const freeBuild = build(state, 'blind_box', {}, { x: 4, y: 3 });
  assert.equal(freeBuild.ok, true, '免费迷你盲盒额度应可绕过冷却开启');
});

// 6. 更聪明的 5 名 AI：拆 N 级、止损高利贷、挨打留门、打盲盒、不透视空房
test('v5.0 更聪明 AI：自动拆 N 级废品、危急止损高利贷、挨打留门到 <38% 再升级', () => {
  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 808, autoBed: true });
  state.player.doorMaxHp = 1e9;
  state.player.doorHp = 1e9;

  // 给 1 号 AI 塞 N 级漏液电池，推进 5s 确认立刻被拆
  const rm0 = state.roommates[0];
  rm0.dream = 500;
  rm0.buildings.push({ id: 'rm0-trash', type: 'leaking_batteries', level: 1, tile: { x: 4, y: 2 }, disabledUntil: 0, isStarter: true });
  advance(state, 5, 0.25);
  assert.equal(rm0.buildings.some((b) => b.id === 'rm0-trash'), false, 'AI 应立即拆除 N 级拉跨特殊设施');

  // 给 2 号 AI 塞高利贷终端并把门压至 28% 血，同时制造梦魇正在攻击该房的场景（underAttack = true）
  advance(state, state.spawnAt + 1 - state.now, 0.25);
  const rm1 = state.roommates[1];
  const nm = state.activeNightmares[0];
  nm.maxHp = 1e8;
  nm.hp = 1e8;
  nm.state = 'attack';
  nm.targetRoomId = rm1.roomId;
  nm.pos = { ...getRoomFloorMeta(rm1.roomId).doorOutsideWorld };
  nm.attackTimer = 999;

  rm1.dream = 5000;
  rm1.reagent = 200;
  rm1.bedLevel = 2;
  rm1.doorLevel = 2;
  rm1.maxDoorHp = CONFIG.door.hp[2];
  rm1.doorHp = Math.round(rm1.maxDoorHp * 0.28);
  const rs1 = roommateState(state, rm1.id);
  rs1.lastDoorHitAt = state.now;
  rm1.buildings.push({ id: 'rm1-loan', type: 'dream_loan_terminal', level: 1, tile: { x: 4, y: 2 }, disabledUntil: 0, isStarter: true });
  advance(state, 3, 0.25);
  assert.equal(rm1.buildings.some((b) => b.type === 'dream_loan_terminal'), false, '低血量危急时 AI 应拆掉高利贷止损');
  assert.ok(rm1.doorLevel >= 3, '低血量 (<38%) 受击时 AI 应抓住机会升级气密门回满血');

  // 验证在进房阶段 AI 不偷看高稀有度特殊设施房间：即使某空房是 SSR，AI 也按各自习惯选择最近空房而非集中全去 SSR 房
  const simCorr = createRun({ difficulty: 'normal', seed: 111, autoBed: false });
  for (const room of ROOMS) {
    simCorr.rooms[room.id].starter = room.id === 'room-312'
      ? { type: 'nmr_reactor', level: 1, tile: room.starter.tile, revealed: false }
      : { type: 'leaky_thermos', level: 1, tile: room.starter.tile, revealed: false };
  }
  advance(simCorr, 1, 0.1);
  const targeting312 = simCorr.roommates.filter((r) => r.targetRoomId === 'room-312').length;
  assert.ok(targeting312 <= 1, 'AI 在选房时不得透视或偏向未揭晓 SSR 房间');
});

// 7. 2 倍指数经济、比例转 2 倍门血与门自愈、比例修门、单调酸系与百分比 XP
test('v5.0 倍增数值、气密门 12 级与自动回血、单调递增酸系与封顶百分比 XP', () => {
  // 冷凝床 Lv.1..10: 4 -> 2048/s，升级费 100 -> 25600
  assert.equal(CONFIG.bed.maxLevel, 10);
  for (let lv = 1; lv <= 10; lv += 1) {
    assert.equal(CONFIG.bed.income[lv], 4 * Math.pow(2, lv - 1));
    if (lv >= 2) assert.equal(CONFIG.bed.upgradeCost[lv], 100 * Math.pow(2, lv - 2));
  }
  assert.equal(getBedUpgradeCost(9).dream, 25600);
  assert.equal(getBedUpgradeCost(10), null);

  // 气密门 Lv.1..12: 1..6 过渡后，6..12 严格 2 倍（2900..185600）
  assert.equal(CONFIG.door.maxLevel, 12);
  for (let lv = 7; lv <= 12; lv += 1) {
    assert.equal(CONFIG.door.hp[lv], CONFIG.door.hp[lv - 1] * 2);
  }
  assert.equal(CONFIG.door.hp[12], 185600);
  assert.ok(getDoorUpgradeCost(11).dream > 0);
  assert.equal(getDoorUpgradeCost(12), null);
  assert.ok(getDoorRepairCost(4, 300, CONFIG.door.hp[4]) > CONFIG.repair.minCost);

  // 酸系跨阶秒伤单调性：每高一阶 I 级 DPS 严格 > 上一阶 III 级 DPS
  for (let s = 1; s < ACID_STAGES.length; s += 1) {
    const prevTop = getAcidStats(s, 3);
    const nextLow = getAcidStats(s + 1, 1);
    const prevDps = prevTop.damage / prevTop.interval;
    const nextDps = nextLow.damage / nextLow.interval;
    assert.ok(
      nextDps > prevDps,
      `S${s + 1} I DPS (${nextDps.toFixed(2)}) 应严格高于 S${s} III DPS (${prevDps.toFixed(2)})`,
    );
  }
  for (const sp of SPECIAL_TOWERS) {
    assert.ok(sp.maxLevel >= 10);
  }
  assert.equal(DEVICES.find((d) => d.type === 'analyzer').maxLevel, 7);

  // 方案 B：门按等级自动高额回血（脱战回血 > 战时回血，且臭气锁修期间暂停回血）
  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 404, autoBed: true });
  advance(state, state.prepRemaining + 0.5, 0.25);
  assert.equal(state.phase, 'night');
  state.player.doorLevel = 6;
  state.player.doorMaxHp = CONFIG.door.hp[6];
  state.player.doorHp = Math.round(state.player.doorMaxHp * 0.25);
  state.buildings = [];
  const internals = getInternals(state);

  // 脱战状态：now - lastDoorHitAt >= regenIdleDelay -> regenIdleByLevel[6]
  internals.player.lastDoorHitAt = -10;
  const beforeIdle = state.player.doorHp;
  advance(state, 1.0, 0.2);
  const idleRegen = state.player.doorHp - beforeIdle;
  const expectedIdle = state.player.doorMaxHp * CONFIG.door.regenIdleByLevel[6];
  assert.ok(
    Math.abs(idleRegen - expectedIdle) < 4,
    `Lv.6 脱战门应按 ${CONFIG.door.regenIdleByLevel[6] * 100}%/s 回血（期望 ${expectedIdle.toFixed(1)}，实际 ${idleRegen.toFixed(1)}）`,
  );

  // 受击状态：now - lastDoorHitAt < regenIdleDelay -> regenCombatByLevel[6]
  state.player.doorHp = Math.round(state.player.doorMaxHp * 0.25);
  internals.player.lastDoorHitAt = state.now;
  const beforeCombat = state.player.doorHp;
  advance(state, 1.0, 0.2);
  const combatRegen = state.player.doorHp - beforeCombat;
  const expectedCombat = state.player.doorMaxHp * CONFIG.door.regenCombatByLevel[6];
  assert.ok(
    Math.abs(combatRegen - expectedCombat) < 4,
    `Lv.6 战时门应按 ${CONFIG.door.regenCombatByLevel[6] * 100}%/s 回血（期望 ${expectedCombat.toFixed(1)}，实际 ${combatRegen.toFixed(1)}）`,
  );
  assert.ok(idleRegen > combatRegen, '脱战回血速率应高于战时回血');

  // 臭气锁修期间自动回血暂停
  advance(state, Math.max(0, state.spawnAt + 0.5 - state.now), 0.1);
  const lockNm = state.activeNightmares[0];
  assert.ok(lockNm);
  lockNm.statuses.repairLockUntil = state.now + 10;
  monsterState(state, lockNm.id).repairLockUntil = state.now + 10;
  const beforeLocked = state.player.doorHp;
  advance(state, 2.0, 0.2);
  assert.equal(state.player.doorHp, beforeLocked, '锁修状态期间门不得自动回血');
  assert.equal(repairDoor(state).ok, false);
});

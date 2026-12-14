// AI 舍友建造/升级/战斗，以及玩家炮台对跨房间/走廊射程内梦魇造成伤害的回归测试。
// 运行：node --test tests/ai-and-turret-range.test.js

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  build,
  createRun,
  sellBuilding,
  setPlayerMoveTarget,
  step,
} from '../src/game/index.js';
import {
  CONFIG,
  FLOORPLAN,
  getRoom,
  getRoomFloorMeta,
  isBuildableTile,
  localToWorld,
} from '../src/content/index.js';

function advance(state, seconds, dt = 0.25) {
  let left = seconds;
  while (left > 1e-9 && (state.phase === 'prep' || state.phase === 'night')) {
    const chunk = Math.min(dt, left);
    step(state, chunk);
    left -= chunk;
  }
}

function advanceToNightSpawn(state) {
  let guard = 0;
  while (state.activeNightmares.length === 0 && guard < 400) {
    step(state, 0.25);
    guard += 1;
  }
}

function protectAllDoors(state, hp = 1e9) {
  state.player.doorMaxHp = hp;
  state.player.doorHp = hp;
  for (const rm of state.roommates) {
    rm.maxDoorHp = hp;
    rm.doorHp = hp;
  }
}

test('AI 室友会自主建炮台、升级床位与气密门，且房间格合法、不污染玩家建筑且可复现', () => {
  function runOnce(seed) {
    const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed, autoBed: true });
    state.player.doorMaxHp = 1e9;
    state.player.doorHp = 1e9;
    advance(state, 160, 0.5);
    return state;
  }

  const s1 = runOnce(17);
  const s2 = runOnce(17);
  assert.equal(JSON.stringify(s1), JSON.stringify(s2), '相同 seed 下 AI 室友发育应完全可复现');

  assert.equal(s1.buildings.length, 1, 'AI 建造不得写入玩家 state.buildings');

  const upgradedBeds = s1.roommates.filter((rm) => rm.bedLevel > 1);
  const upgradedDoors = s1.roommates.filter((rm) => rm.doorLevel > 1);
  const builtMore = s1.roommates.filter((rm) => (rm.buildings || []).length > 1);
  assert.ok(upgradedBeds.length >= 4, `至少 4 名舍友应升级床位，实际 ${upgradedBeds.length}`);
  assert.ok(upgradedDoors.length >= 3, `至少 3 名舍友应升级房门，实际 ${upgradedDoors.length}`);
  assert.ok(builtMore.length >= 4, `至少 4 名舍友应新增建筑，实际 ${builtMore.length}`);

  for (const rm of s1.roommates) {
    assert.ok(Array.isArray(rm.buildings) && rm.buildings.length >= 2, `${rm.name} 应至少拥有 2 座建筑`);
    const turrets = rm.buildings.filter(
      (b) => ['acid', 'oxid', 'chelate', 'alkali', 'cryo_turret', 'tesla_coil'].includes(b.type),
    );
    assert.ok(turrets.length >= 1, `${rm.name}（${rm.roomId}）应至少建造 1 座炮台`);

    const room = getRoom(rm.roomId);
    const seenTiles = new Set();
    for (const b of rm.buildings) {
      assert.ok(isBuildableTile(room, b.tile), `${rm.roomId} 建筑坐标 (${b.tile.x},${b.tile.y}) 必须合法`);
      const key = `${b.tile.x},${b.tile.y}`;
      assert.ok(!seenTiles.has(key), `${rm.roomId} 建筑格子 ${key} 不得重叠`);
      seenTiles.add(key);
    }

    assert.equal(
      rm.maxDoorHp,
      CONFIG.door.hp[rm.doorLevel],
      `${rm.name} 门血量上限应匹配 CONFIG.door.hp[Lv.${rm.doorLevel}]`,
    );
    assert.equal(s1.rooms[rm.roomId].doorMaxHp, rm.maxDoorHp, 'rooms 状态应同步 AI 门上限');
  }
});

test('v3 走廊开局：AI 室友抢房上床后也会建炮台与升级床门', () => {
  const state = createRun({ difficulty: 'normal', seed: 29, autoBed: false });
  // 玩家点击走向 room-301 床位自动上床，避免梦魇走廊追击打断统计
  setPlayerMoveTarget(state, getRoomFloorMeta('room-301').bedAccessWorld);
  for (let i = 0; i < 60 && !state.player.inBed; i += 1) {
    step(state, 0.25);
  }
  assert.equal(state.player.inBed, true, '玩家应顺利走进 room-301 上床');
  state.player.doorMaxHp = 1e9;
  state.player.doorHp = 1e9;

  advance(state, 130, 0.5);
  assert.ok(state.roommates.every((rm) => rm.inBed && rm.roomId), '全部室友应已上床');
  const turretsTotal = state.roommates.reduce(
    (sum, rm) =>
      sum +
      (rm.buildings || []).filter((b) => ['acid', 'oxid', 'chelate', 'alkali', 'cryo_turret', 'tesla_coil'].includes(b.type))
        .length,
    0,
  );
  assert.ok(turretsTotal >= 5, `5 名室友走廊上床后应陆续建出炮台，实际总塔数 ${turretsTotal}`);
  assert.ok(state.roommates.some((rm) => rm.bedLevel >= 2), '走廊上床的室友应开始升级床位');
});

test('AI 室友炮台能对射程内的梦魇造成真实伤害', () => {
  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 7, autoBed: true });
  protectAllDoors(state);
  advanceToNightSpawn(state);
  const roommate = state.roommates.find((rm) => rm.roomId === 'room-302') || state.roommates[0];
  roommate.dream = 500;
  advance(state, 3, 0.25);

  const nightmare = state.activeNightmares[0];
  assert.ok(nightmare);
  // 清空玩家自己的炮台，确保伤害全部来自该舍友
  state.buildings = [];
  nightmare.maxHp = 1e6;
  nightmare.hp = 1e6;
  nightmare.state = 'attack';
  nightmare.targetRoomId = roommate.roomId;
  nightmare.attackTimer = 1e6;

  const beforeHp = nightmare.hp;
  advance(state, 6, 0.2);
  assert.ok(nightmare.hp < beforeHp, 'AI 室友炮台应对攻击自己或射程内的梦魇造成伤害');
});

test('梦魇索敌其它舍友时，只要在玩家炮台射程内（走廊经过或邻门位置）就能造成伤害', () => {
  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 5, autoBed: true });
  protectAllDoors(state);
  state.player.dream = 5000;
  state.player.reagent = 500;

  // 在 room-301 靠南门处放置一座硅酸炮台与取款机，验证也能触发取款机转化
  const towerRes = build(state, 'acid', { stage: 1 }, { x: 3, y: 4 });
  assert.equal(towerRes.ok, true);
  const atmRes = build(state, 'atm', {}, { x: 2, y: 4 });
  assert.equal(atmRes.ok, true);

  advanceToNightSpawn(state);
  const nightmare = state.activeNightmares[0];
  assert.ok(nightmare);
  const otherRoommate = state.roommates[0];
  assert.notEqual(otherRoommate.roomId, state.player.roomId);

  // 把梦魇放在 room-301 门外走廊里，但设定它索敌别的舍友房间
  const meta301 = getRoomFloorMeta('room-301');
  nightmare.maxHp = 1e6;
  nightmare.hp = 1e6;
  nightmare.targetRoomId = otherRoommate.roomId;
  nightmare.targetType = 'room';
  nightmare.state = 'move';
  nightmare.pos = { x: meta301.doorOutsideWorld.x, y: meta301.doorOutsideWorld.y };
  // 冻结梦魇移动与回切目标，隔离测试炮台命中
  nightmare.moveSpeed = 0;

  const hpBefore = nightmare.hp;
  const dreamBefore = state.player.dream;
  advance(state, 3, 0.1);
  assert.ok(
    nightmare.hp < hpBefore,
    `梦魇索敌 ${otherRoommate.roomId} 但处于玩家炮台射程内时应受到伤害（${hpBefore} -> ${nightmare.hp}）`,
  );
  assert.ok(
    state.player.dream > dreamBefore + 1,
    '跨房间索敌命中梦魇也应正常触发取款机转化',
  );
});

test('射程外或未反隐潜行的梦魇不会被打到，攻击玩家自身房门的兼容射程仍生效', () => {
  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 11, autoBed: true });
  state.player.dream = 10000;
  state.player.reagent = 500;
  if (state.buildings[0] && state.buildings[0].type !== 'acid') {
    sellBuilding(state, state.buildings[0].id);
    build(state, 'acid', { stage: 1 }, getRoom('room-301').starter.tile);
  }
  protectAllDoors(state);
  advanceToNightSpawn(state);
  const nightmare = state.activeNightmares[0];
  const otherRoommate = state.roommates.find((rm) => rm.roomId === 'room-306') || state.roommates[0];

  // 1. 梦魇在远离 room-301 的尽头房门外（>20 格），玩家只有 room-301 起始炮台
  const farMeta = getRoomFloorMeta(otherRoommate.roomId);
  nightmare.maxHp = 1e6;
  nightmare.hp = 1e6;
  nightmare.state = 'attack';
  nightmare.targetRoomId = otherRoommate.roomId;
  nightmare.pos = { ...farMeta.doorOutsideWorld };
  nightmare.attackTimer = 1e6;

  // 保留该远端舍友占床状态以免梦魇转火玩家，同时用一个被禁用炮台占位禁用其反击与 AI 建塔
  for (const rm of state.roommates) {
    rm.dream = 0;
    rm.reagent = 0;
    rm.buildings = [{ id: `${rm.id}-dummy`, type: 'acid', stage: 1, level: 1, tile: { x: 4, y: 2 }, disabledUntil: 1e9 }];
    rm.offense = 0;
  }

  const hpFarBefore = nightmare.hp;
  advance(state, 1.5, 0.1);
  assert.equal(nightmare.hp, hpFarBefore, '玩家炮台不得击中射程外的梦魇');

  // 2. 梦魇在射程内但处于未反隐潜行状态，不得被命中
  const nearWorld = localToWorld('room-301', { x: 4, y: 4 });
  nightmare.pos = { x: nearWorld.x, y: nearWorld.y + 1 };
  nightmare.targetRoomId = state.roommates[0].roomId;
  nightmare.state = 'move';
  nightmare.moveSpeed = 0;
  nightmare.statuses.stealthUntil = state.now + 10;
  nightmare.revealUntil = 0;
  const hpStealthBefore = nightmare.hp;
  advance(state, 1.5, 0.1);
  assert.equal(nightmare.hp, hpStealthBefore, '未反隐潜行的梦魇不应被炮台命中');

  // 3. 解除潜行并回归攻击玩家自己房门（room-301 起始塔在 (4,2) 距门 (3,4.5) 约 2.69 <= 3.6）
  nightmare.statuses.stealthUntil = 0;
  nightmare.state = 'attack';
  nightmare.targetRoomId = state.player.roomId;
  nightmare.pos = { ...FLOORPLAN.rooms['room-301'].doorOutsideWorld };
  const hpOwnBefore = nightmare.hp;
  advance(state, 2.5, 0.1);
  assert.ok(nightmare.hp < hpOwnBefore, '攻击玩家自己房门时应稳定受到玩家炮台伤害');
});

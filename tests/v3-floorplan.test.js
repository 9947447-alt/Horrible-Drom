// v3.0 2D 楼层大地图、30s 走位上床、A* 寻路、破门追击与生产门禁验证测试。
// 运行：node --test tests/v3-floorplan.test.js

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CONFIG,
  FLOORPLAN,
  ROOMS,
  ROOMMATE_NAMES,
  TILE_TYPES,
  getFloorTile,
  getRoomFloorMeta,
  localToWorld,
  worldToLocal,
} from '../src/content/index.js';
import {
  boardBed,
  build,
  canBoardBed,
  createRun,
  findPath,
  getIncomeRates,
  hasPath,
  setPlayerMoveInput,
  setPlayerMoveTarget,
  step,
} from '../src/game/index.js';
import {
  findEmojiMatches,
  findExternalUrls,
  runProductionChecks,
} from '../tools/check-production.mjs';

function advance(state, seconds, dt = 0.05) {
  let elapsed = 0;
  while (
    elapsed < seconds - 1e-9 &&
    (state.phase === 'prep' || state.phase === 'night')
  ) {
    const slice = Math.min(dt, seconds - elapsed);
    step(state, slice);
    elapsed += slice;
  }
}

function advanceUntil(state, predicate, maxSeconds = 40, dt = 0.05) {
  let elapsed = 0;
  while (
    elapsed < maxSeconds - 1e-9 &&
    (state.phase === 'prep' || state.phase === 'night') &&
    !predicate(state)
  ) {
    const slice = Math.min(dt, maxSeconds - elapsed);
    step(state, slice);
    elapsed += slice;
  }
  return predicate(state);
}

test('大地图结构与连通性：84×58 网格、20 间含中岛与双嵌套宿舍、楼梯间与四向回血点全连通', () => {
  assert.equal(FLOORPLAN.width, 84);
  assert.equal(FLOORPLAN.height, 58);
  assert.equal(ROOMS.length, 20);
  assert.equal(FLOORPLAN.healNodes.length, 4);

  // 校验 20 间宿舍有效格子（跳过嵌套外房 cutout 镂空区）互不重叠且都在地图内
  const occupiedWorld = new Set();
  for (const room of ROOMS) {
    const meta = getRoomFloorMeta(room.id);
    assert.ok(meta, `${room.id} 应有楼层元数据`);
    assert.ok(Array.isArray(room.partitions) && room.partitions.length >= 1, `${room.id} 应有室内隔断`);
    assert.ok(Array.isArray(room.blocked) && room.blocked.length >= 1, `${room.id} 应有杂物阻挡`);
    const cutoutSet = new Set((room.cutouts || []).map((c) => `${c.x},${c.y}`));

    for (let ly = 0; ly < room.h; ly += 1) {
      for (let lx = 0; lx < room.w; lx += 1) {
        if (cutoutSet.has(`${lx},${ly}`)) continue;
        const world = localToWorld(room.id, { x: lx, y: ly });
        assert.ok(
          world.x >= 0 && world.x < FLOORPLAN.width && world.y >= 0 && world.y < FLOORPLAN.height,
          `${room.id} 世界坐标越界`,
        );
        const key = `${world.x},${world.y}`;
        assert.equal(occupiedWorld.has(key), false, `房间格重叠：${key}`);
        occupiedWorld.add(key);

        const back = worldToLocal(room.id, world);
        assert.deepEqual(back, { x: lx, y: ly });
      }
    }

    assert.equal(
      getFloorTile(meta.doorWallWorld.x, meta.doorWallWorld.y).type,
      TILE_TYPES.DOOR,
      `${room.id} 门格类型应为 door`,
    );

    // 楼梯间出生点到门外走廊、门内、床位均存在 4 邻接可达路径
    const toOutside = findPath(null, FLOORPLAN.stairs.spawn, meta.doorOutsideWorld);
    const toInside = findPath(null, FLOORPLAN.stairs.spawn, meta.doorInsideWorld);
    const toBed = findPath(null, FLOORPLAN.stairs.spawn, meta.bedAccessWorld);
    assert.ok(Array.isArray(toOutside) && toOutside.length > 1, `楼梯间到 ${room.id} 门外不可达`);
    assert.ok(Array.isArray(toInside) && toInside.length > toOutside.length, `楼梯间到 ${room.id} 门内不可达`);
    assert.ok(Array.isArray(toBed) && toBed.length >= toInside.length, `楼梯间到 ${room.id} 床位不可达`);

    for (const stepTile of toBed) {
      const tile = getFloorTile(stepTile.x, stepTile.y);
      assert.notEqual(tile.type, TILE_TYPES.WALL);
      assert.notEqual(tile.type, TILE_TYPES.PARTITION);
      assert.notEqual(tile.type, TILE_TYPES.OBSTACLE);
    }
  }
});

test('开局 30s 走位：WASD 矢量移动防穿墙并上床锁房发育', () => {
  const state = createRun({ seed: 101 });
  assert.equal(state.autoBed, false);
  assert.equal(state.player.inBed, false);
  assert.equal(state.roomId, null);
  assert.equal(state.prepRemaining, 30);
  assert.equal(state.spawnAt, 30);
  assert.equal(state.buildings.length, 0);

  // 未上床时产率为 0 且不能建造
  assert.deepEqual(getIncomeRates(state), { dreamPerSec: 0, reagentPerSec: 0 });
  assert.equal(build(state, 'acid', {}, { x: 2, y: 2 }).ok, false);

  // 玩家从 (42, 25) 向左走到 x=30 后向上撞中庭岛室 room-309 南墙 (y=24)，验证不穿墙
  const meta301 = getRoomFloorMeta('room-301');
  setPlayerMoveInput(state, -1, 0);
  advanceUntil(state, (s) => s.player.pos.x <= 30.1, 6, 0.02);
  setPlayerMoveInput(state, 0, -1);
  advance(state, 1, 0.02);
  assert.ok(state.player.pos.y >= 24.4, `玩家不应穿过墙体，当前 y=${state.player.pos.y}`);

  // 从 x=30 走到中西纵脊 (24.5, 25)，向北到北主环廊 y=10.5，向左进 room-301 门外，进门后绕过隔断走到床边并上床
  setPlayerMoveInput(state, -1, 0);
  advanceUntil(state, (s) => s.player.pos.x <= 24.55, 4, 0.02);
  setPlayerMoveInput(state, 0, -1);
  advanceUntil(state, (s) => s.player.pos.y <= 10.65, 5, 0.02);
  setPlayerMoveInput(state, -1, 0);
  advanceUntil(state, (s) => s.player.pos.x <= meta301.doorOutsideWorld.x + 0.05, 6, 0.02);
  setPlayerMoveInput(state, 0, -1);
  advanceUntil(state, (s) => s.player.pos.y <= meta301.origin.y + 3.05, 6, 0.02);
  setPlayerMoveInput(state, -1, 0);
  advanceUntil(state, (s) => s.player.pos.x <= meta301.bedAccessWorld.x + 0.05, 6, 0.02);
  setPlayerMoveInput(state, 0, -1);
  advanceUntil(state, (s) => canBoardBed(s, 'room-301').canBoard, 6, 0.02);
  setPlayerMoveInput(state, 0, 0);

  const check = canBoardBed(state, 'room-301');
  assert.equal(check.canBoard, true);
  const boarded = boardBed(state, 'room-301');
  assert.equal(boarded.ok, true);
  assert.equal(state.player.inBed, true);
  assert.equal(state.roomId, 'room-301');
  assert.equal(state.rooms['room-301'].locked, true);
  assert.equal(state.rooms['room-301'].ownerId, 'player');
  assert.equal(state.buildings.length, 1);

  const dreamBefore = state.player.dream;
  advance(state, 2);
  assert.ok(state.player.dream > dreamBefore, '上床后冷凝床应开始产梦能');
});

test('点击地面寻路自动上床，且 AI 室友不会抢占玩家房间', () => {
  const state = createRun({ seed: 102 });
  // 若已有室友目标指向 room-301，也必须被安全重定向到其它空房
  const targetRoomId = 'room-301';
  const meta = getRoomFloorMeta(targetRoomId);
  const moveRes = setPlayerMoveTarget(state, meta.bedAccessWorld);
  assert.equal(moveRes.ok, true);
  assert.equal(moveRes.targetBedRoomId, targetRoomId);

  const boarded = advanceUntil(state, (s) => s.player.inBed, 15, 0.05);
  assert.equal(boarded, true, '玩家应通过点击寻路走到床边并自动上床');
  assert.equal(state.player.roomId, targetRoomId);
  assert.equal(state.rooms[targetRoomId].ownerType, 'player');

  // 推进至准备结束，所有 AI 室友全部应占据其它独立宿舍
  advance(state, state.prepRemaining + 1, 0.05);
  assert.equal(state.phase, 'night');
  const occupiedRooms = new Set([state.player.roomId]);
  for (const rm of state.roommates) {
    assert.equal(rm.inBed, true, `室友 ${rm.name} 应已上床`);
    assert.notEqual(rm.roomId, state.player.roomId, `室友 ${rm.name} 不得抢占玩家房间`);
    occupiedRooms.add(rm.roomId);
  }
  assert.equal(occupiedRooms.size, 1 + CONFIG.roommates.count, '玩家与 5 名 AI 舍友应占据 6 间互异的宿舍');
});

test('延迟上床与碰魇判负：30s 结束未上床不立即死；梦魇走廊追击碰撞即刻 result/defeat；及时逃进房可存活', () => {
  // 场景 A：30s 结束未上床，梦魇在楼梯间刷出并沿走廊追击，碰撞才判负
  const state = createRun({ seed: 202 });
  // 玩家走到西外环走廊远处等待 30s
  assert.equal(setPlayerMoveTarget(state, { x: 4, y: 12 }).ok, true);
  advanceUntil(state, (s) => s.now >= 30.2, 32, 0.05);

  assert.equal(state.phase, 'night', '30s 结束未上床不应直接死亡');
  assert.equal(state.result, null);
  assert.equal(state.player.inBed, false);
  assert.equal(state.activeNightmares.length, 1);

  const nightmare = state.activeNightmares[0];
  assert.equal(nightmare.state, 'chase');
  const distAtSpawn = Math.hypot(
    nightmare.pos.x - state.player.pos.x,
    nightmare.pos.y - state.player.pos.y,
  );
  assert.ok(distAtSpawn > 5, '梦魇从楼梯间刷出时应与走廊玩家存在距离');

  // 推进几秒，验证梦魇驶出楼梯间并沿走廊走近
  advance(state, 3.0, 0.05);
  const distLater = Math.hypot(
    nightmare.pos.x - state.player.pos.x,
    nightmare.pos.y - state.player.pos.y,
  );
  assert.ok(distLater < distAtSpawn - 2, '梦魇应沿走廊寻路向未上床玩家移动');

  // 继续推进直至碰撞死亡
  const caught = advanceUntil(state, (s) => s.phase === 'result', 25, 0.05);
  assert.equal(caught, true, '未上床玩家与梦魇实体碰撞应即刻结算');
  assert.equal(state.phase, 'result');
  assert.equal(state.result?.outcome, 'defeat');
  assert.match(state.result?.reason || '', /未上床/);

  // 场景 B：30s 结束后仍可在被追上前跑进未被 AI 占用的空宿舍上床存活
  const escapeRun = createRun({ seed: 203 });
  advance(escapeRun, 0.2, 0.05);
  const aiTargets = new Set(escapeRun.roommates.map((rm) => rm.targetRoomId || rm.roomId).filter(Boolean));
  const safeRoom = ROOMS.find((r) => !aiTargets.has(r.id) && r.nestedKind !== 'door_inner') || ROOMS[0];
  const metaSafe = getRoomFloorMeta(safeRoom.id);
  setPlayerMoveTarget(escapeRun, metaSafe.doorOutsideWorld);
  advanceUntil(escapeRun, (s) => s.now >= 30.2, 32, 0.05);
  assert.equal(escapeRun.phase, 'night');
  assert.equal(escapeRun.player.inBed, false);

  setPlayerMoveTarget(escapeRun, metaSafe.bedAccessWorld);
  const survivedBoard = advanceUntil(escapeRun, (s) => s.player.inBed, 10, 0.05);
  assert.equal(survivedBoard, true);
  assert.equal(escapeRun.phase, 'night');
  assert.equal(escapeRun.result, null);
});

test('梦魇 2D 寻路到门前攻门，破门后穿门绕过隔断入房追击碰撞判负', () => {
  const state = createRun({ seed: 303 });
  const meta301 = getRoomFloorMeta('room-301');
  setPlayerMoveTarget(state, meta301.bedAccessWorld);
  assert.equal(advanceUntil(state, (s) => s.player.inBed, 15, 0.05), true);

  // 等主魇从楼梯间刷出并走向某一已入住房间（玩家或 AI 舍友均可能），随后定向测试 301 破门追击
  assert.equal(advanceUntil(state, (s) => s.activeNightmares.length > 0, 35, 0.1), true);
  const nightmare = state.activeNightmares[0];
  assert.equal(nightmare.state, 'move');
  assert.ok(nightmare.targetRoomId, '开局主魇应随机锁定一个已入住房间');
  nightmare.targetRoomId = 'room-301';
  nightmare.path = [];

  // 验证梦魇沿走廊移动到 301 门外开始挠门
  const reachedDoor = advanceUntil(state, () => nightmare.state === 'attack', 15, 0.05);
  assert.equal(reachedDoor, true, '梦魇应寻路到达 301 门外开始攻击');
  assert.ok(
    Math.hypot(
      nightmare.pos.x - meta301.doorOutsideWorld.x,
      nightmare.pos.y - meta301.doorOutsideWorld.y,
    ) <= CONFIG.nightmare.attackRange + 0.1,
  );

  // 压低门血量，观察梦魇打爆气密门后进入房间追击至碰撞判负
  state.player.doorHp = 5;
  const breachedAndCaught = advanceUntil(state, (s) => s.phase === 'result', 15, 0.05);
  assert.equal(breachedAndCaught, true, '破门后梦魇应闯入房间并捕获玩家');
  assert.equal(state.rooms['room-301'].breached, true);
  assert.equal(state.phase, 'result');
  assert.equal(state.result?.outcome, 'defeat');
  assert.match(state.result?.reason || '', /气密门/);
});

test('30s 走位开局在相同 seed + 相同输入下完全可复现', () => {
  function runScript() {
    const s = createRun({ seed: 555 });
    const meta304 = getRoomFloorMeta('room-304');
    setPlayerMoveTarget(s, meta304.bedAccessWorld);
    advance(s, 40, 0.05);
    return JSON.stringify(s);
  }
  assert.equal(runScript(), runScript());
});

test('生产门禁脚本：当前仓库全量通过，并能准确拦截外链与 Emoji', () => {
  const report = runProductionChecks();
  assert.equal(report.ok, true, `生产门禁失败：\n${report.errors.join('\n')}`);
  assert.ok(report.checks.syntax.checked > 0);
  assert.ok(report.checks.noDom.checked > 0);
  assert.equal(hasPath(null, FLOORPLAN.stairs.spawn, FLOORPLAN.playerSpawn), true);

  // 外链拦截 + SVG XML 命名空间放行
  const safeSvg = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
  assert.equal(findExternalUrls(safeSvg, 'index.html').length, 0);
  const badCdn = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter">';
  assert.equal(findExternalUrls(badCdn, 'index.html').length, 1);
  const badProto = 'background: url(//cdn.example.com/a.png);';
  assert.equal(findExternalUrls(badProto, 'styles/base.css').length, 1);

  // Emoji 拦截 + 正常中文/乘号放行
  assert.equal(findEmojiMatches('普通中文 1.5× 0.5× — 【测试】').length, 0);
  assert.ok(findEmojiMatches('警告：这里出现了🔥').length >= 1);
});

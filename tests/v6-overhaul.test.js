// v6.0 全面守卫测试：84×58 大地图与 20 间房（中岛 + 包夹嵌套 + 门中门嵌套）、东西南北回血点、
// 人机纯随机进房、纯试剂非炮台设施、方案 B 门回血、随机加长进攻窗口与产能设施 [图标]+x 浮动数字。
// 运行：node --test tests/v6-overhaul.test.js

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CONFIG,
  DEVICES,
  DIFFICULTIES,
  FLOORPLAN,
  ROOMS,
  SPECIAL_FACILITIES,
  TILE_TYPES,
  getDeviceUpgradeCost,
  getDoorRegenPct,
  getFloorTile,
  getParentRoomId,
  getRoom,
  getRoomFloorMeta,
  getSpecialFacilityUpgradeCost,
  isBuildableTile,
  localToWorld,
} from '../src/content/index.js';
import {
  boardBed,
  build,
  createRun,
  findPath,
  step,
  upgradeBuilding,
} from '../src/game/index.js';
import { monsterState } from '../src/game/internals.js';
import { createCameraState, createView } from '../src/render/layout.js';
import { createFxSystem } from '../src/render/fx.js';

function advance(state, seconds, dt = 0.1) {
  let left = seconds;
  while (left > 1e-9 && (state.phase === 'prep' || state.phase === 'night')) {
    const slice = Math.min(dt, left);
    step(state, slice);
    left -= slice;
  }
}

test('v6.0 84×58 大地图：20 间宿舍（中庭岛室 + 包夹型嵌套 + 门中门嵌套）与东西南北 4 回血点全连通', () => {
  assert.equal(FLOORPLAN.width, 84);
  assert.equal(FLOORPLAN.height, 58);
  assert.equal(ROOMS.length, 20);

  // 东西南北 4 处梦魇回血点
  assert.equal(FLOORPLAN.healNodes.length, 4);
  const dirs = new Set(FLOORPLAN.healNodes.map((n) => n.id));
  assert.deepEqual([...dirs].sort(), ['east', 'north', 'south', 'west']);
  for (const node of FLOORPLAN.healNodes) {
    assert.equal(getFloorTile(node.spawn.x, node.spawn.y).type, TILE_TYPES.HEAL_NODE);
  }

  // 中庭岛室（不贴外墙角）
  const centerRooms = ROOMS.filter((r) => (
    r.origin.x >= 20 && r.origin.x + r.w <= 64 && r.origin.y >= 12 && r.origin.y + r.h <= 46
  ));
  assert.ok(centerRooms.length >= 4, `地图中部应至少有 4 间宿舍，实际 ${centerRooms.length}`);

  // 嵌套型 A（包夹夹道）与嵌套型 B（真门中门）
  const alcovePairs = ROOMS.filter((r) => r.nestedKind === 'alcove_inner');
  const doorInDoorPairs = ROOMS.filter((r) => r.nestedKind === 'door_inner');
  assert.equal(alcovePairs.length, 2, '应包含 2 组包夹夹道嵌套房');
  assert.equal(doorInDoorPairs.length, 2, '应包含 2 组门中门嵌套房');

  for (const inner of doorInDoorPairs) {
    const parentId = getParentRoomId(inner.id);
    assert.ok(parentId, `${inner.id} 必须关联外房 parentRoomId`);
    const outer = getRoom(parentId);
    assert.ok(outer && outer.nestedKind === 'door_outer');
    assert.ok(Array.isArray(outer.noBuild) && outer.noBuild.length >= 1, `${outer.id} 须保留内门缓冲禁建格`);
    for (const nb of outer.noBuild) {
      assert.equal(isBuildableTile(outer, nb), false, `${outer.id} 禁建格 (${nb.x},${nb.y}) 不可建造`);
    }
    // 内房门外落点直接落在外房室内地面上
    const innerMeta = getRoomFloorMeta(inner.id);
    const outsideTile = getFloorTile(innerMeta.doorOutsideWorld.x, innerMeta.doorOutsideWorld.y);
    assert.equal(outsideTile.roomId, outer.id, `${inner.id} 门外格应直接连通外房 ${outer.id} 室内`);
  }

  // 每间房门外均可往返全部 4 处东西南北回血点
  for (const room of ROOMS) {
    const meta = getRoomFloorMeta(room.id);
    for (const node of FLOORPLAN.healNodes) {
      const path = findPath(null, meta.doorOutsideWorld, node.spawn);
      assert.ok(Array.isArray(path) && path.length > 1, `${room.id} 门外到 ${node.name} 必须可达`);
    }
  }
});

test('v6.0 门中门嵌套规则：外房锁门未破时梦魇须先攻外房门，且外房锁门会安全移出滞留玩家', () => {
  // 1) 外房锁门时安全移出漫游中的玩家
  const roam = createRun({ difficulty: 'normal', seed: 6101, autoBed: false });
  const outer = getRoom('room-317');
  const inner = getRoom('room-318');
  // 把玩家放在 317 室内一个可走格上，然后由 1 号 AI 上床锁住 317
  const outerWalk = localToWorld(outer, { x: 2, y: 5 });
  roam.player.pos = { ...outerWalk };
  roam.player.currentRoomId = outer.id;
  const mate = roam.roommates[0];
  mate.targetRoomId = outer.id;
  mate.pos = { ...getRoomFloorMeta(outer.id).bedAccessWorld };
  advance(roam, 0.5, 0.1);
  if (roam.rooms[outer.id].locked && roam.rooms[outer.id].ownerId === mate.id) {
    assert.notEqual(roam.player.currentRoomId, outer.id, '外房被 AI 锁门后，漫游玩家应被安全移出外房');
  }

  // 2) 外房 317 锁门未破、玩家在内房 318 时，梦魇选定 318 必须先转攻外房 317 门
  const state = createRun({ roomId: inner.id, difficulty: 'normal', seed: 6102, autoBed: true });
  // 确保外房 317 被某名 AI 占据且未破门
  const rm = state.roommates[0];
  if (rm.roomId && state.rooms[rm.roomId]) {
    state.rooms[rm.roomId].locked = false;
    state.rooms[rm.roomId].ownerType = null;
    state.rooms[rm.roomId].ownerId = null;
  }
  rm.roomId = outer.id;
  rm.inBed = true;
  rm.alive = true;
  state.rooms[outer.id].locked = true;
  state.rooms[outer.id].breached = false;
  state.rooms[outer.id].ownerType = 'roommate';
  state.rooms[outer.id].ownerId = rm.id;

  advance(state, state.spawnAt + 0.5 - state.now, 0.1);
  const nm = state.activeNightmares[0];
  assert.ok(nm);
  nm.targetRoomId = inner.id;
  nm.state = 'patrol';
  nm.path = [];
  advance(state, 0.4, 0.1);
  assert.equal(nm.targetRoomId, outer.id, '外房 317 未破门时，指向内房 318 的梦魇应先改攻外房 317 门');
});

test('v6.0 人机队友进房纯随机：多粒种子下 7 名人机覆盖绝大多数房间而非固定近房', () => {
  const autoBedSeen = new Set();
  const corridorSeen = new Set();
  for (let i = 0; i < 24; i += 1) {
    const seed = 7001 + i * 3571;
    const sAuto = createRun({ roomId: 'room-301', difficulty: 'normal', seed, autoBed: true });
    assert.equal(sAuto.roommates.length, 7);
    for (const rm of sAuto.roommates) autoBedSeen.add(rm.roomId);

    const sCorr = createRun({ difficulty: 'normal', seed, autoBed: false });
    advance(sCorr, 0.5, 0.1);
    for (const rm of sCorr.roommates) {
      if (rm.targetRoomId) corridorSeen.add(rm.targetRoomId);
    }
  }
  assert.ok(autoBedSeen.size >= 17, `autoBed 随机分配应覆盖 >=17 间房，实际 ${autoBedSeen.size}`);
  assert.ok(corridorSeen.size >= 16, `走廊抢房纯随机目标应覆盖 >=16 间房，实际 ${corridorSeen.size}`);
});

test('v6.0 纯试剂非炮台设施 + 方案 B 门回血 + 随机加长进攻窗口 + 废除通关率上限', () => {
  // 1) 11 种非层析仪常规设备与 5 种非炮台可升级特殊设施一律纯试剂
  for (const dev of DEVICES) {
    if (dev.type === 'analyzer') {
      assert.ok(dev.buildCost.dream > 0 && dev.buildCost.reagent === 0, '层析仪应保持纯梦能');
      continue;
    }
    assert.equal(dev.buildCost.dream, 0, `${dev.type} 建造应纯试剂`);
    assert.ok(dev.buildCost.reagent > 0, `${dev.type} 建造应消耗试剂`);
    for (let lv = 1; lv < dev.maxLevel; lv += 1) {
      const up = getDeviceUpgradeCost(dev.type, lv);
      assert.equal(up.dream, 0, `${dev.type} Lv.${lv}->${lv + 1} 升级应纯试剂`);
      assert.ok(up.reagent > 0, `${dev.type} Lv.${lv}->${lv + 1} 升级应消耗试剂`);
    }
  }
  const nonTurretSpecials = ['nmr_reactor', 'absolute_zero_spire', 'kekule_prism', 'titanium_seal_pump', 'soxhlet_extractor'];
  for (const type of nonTurretSpecials) {
    const def = SPECIAL_FACILITIES.find((f) => f.type === type);
    assert.ok(def && def.maxLevel > 1);
    for (let lv = 1; lv < def.maxLevel; lv += 1) {
      const up = getSpecialFacilityUpgradeCost(type, lv);
      assert.equal(up.dream, 0, `特殊设施 ${type} Lv.${lv}->${lv + 1} 升级应纯试剂`);
      assert.ok(up.reagent > 0, `特殊设施 ${type} Lv.${lv}->${lv + 1} 升级应消耗试剂`);
    }
  }

  // 2) 方案 B 门回血曲线：前期 2%–10%/s，后期 15%–20%/s
  assert.ok(getDoorRegenPct(1, false) >= 0.02 && getDoorRegenPct(1, false) <= 0.04);
  assert.ok(getDoorRegenPct(4, false) >= 0.09 && getDoorRegenPct(4, false) <= 0.11);
  assert.ok(getDoorRegenPct(8, false) >= 0.15 && getDoorRegenPct(8, false) <= 0.17);
  assert.ok(getDoorRegenPct(12, false) >= 0.195 && getDoorRegenPct(12, false) <= 0.205);

  // 3) 废除 targetWin
  for (const diff of Object.values(DIFFICULTIES)) {
    assert.equal(diff.targetWin, undefined);
  }

  // 4) 随机加长的单房进攻窗口（进入攻门状态后按 [min, max] 随机写入 nextSwitchAt）
  assert.ok(CONFIG.nightmare.targetSwitchIntervalMin >= 30);
  assert.ok(CONFIG.nightmare.targetSwitchIntervalMax > CONFIG.nightmare.targetSwitchIntervalMin + 20);
  const switchDurations = new Set();
  for (let i = 0; i < 12; i += 1) {
    const s = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 9001 + i * 997, autoBed: true });
    s.player.doorMaxHp = 1e9;
    s.player.doorHp = 1e9;
    advance(s, s.spawnAt + 0.5 - s.now, 0.1);
    const nm = s.activeNightmares[0];
    const ns = monsterState(s, nm.id);
    const meta301 = getRoomFloorMeta('room-301');
    nm.targetRoomId = 'room-301';
    nm.state = 'move';
    nm.path = [];
    nm.pos = { ...meta301.doorOutsideWorld };
    ns.nextSwitchAt = s.now + 10;
    advance(s, 0.1, 0.05);
    assert.equal(nm.state, 'attack');
    const dur = ns.nextSwitchAt - s.now;
    assert.ok(
      dur >= CONFIG.nightmare.targetSwitchIntervalMin - 1 && dur <= CONFIG.nightmare.targetSwitchIntervalMax + 1,
      `随机进攻窗口应落在 [${CONFIG.nightmare.targetSwitchIntervalMin}, ${CONFIG.nightmare.targetSwitchIntervalMax}]，实际 ${dur.toFixed(1)}`,
    );
    switchDurations.add(Math.round(dur));
  }
  assert.ok(switchDurations.size >= 4, `不同种子进攻窗口应随机变化，实际仅 ${switchDurations.size} 个值`);
});

test('v6.0 产能设施（床、矿机、层析仪、取款机）上方浮动 [图标]+x 数值且无文字后缀、零状态突变', () => {
  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 8801, autoBed: true });
  state.player.dream = 1e7;
  state.player.reagent = 1e6;
  state.acidUnlocked = 4;
  state.buildings = [];

  assert.equal(build(state, 'dream_mine', {}, { x: 4, y: 2 }).ok, true);
  assert.equal(build(state, 'analyzer', {}, { x: 5, y: 2 }).ok, true);
  assert.equal(build(state, 'atm', {}, { x: 4, y: 4 }).ok, true);
  const acid = build(state, 'acid', { stage: 4 }, { x: 4, y: 5 });
  assert.equal(acid.ok, true);
  upgradeBuilding(state, acid.id);

  // 推进至夜晚并放置梦魇在门外以触发取款机伤害转化
  advance(state, state.spawnAt + 0.5 - state.now, 0.1);
  const nm = state.activeNightmares[0];
  assert.ok(nm);
  nm.state = 'attack';
  nm.targetRoomId = 'room-301';
  nm.pos = { ...getRoomFloorMeta('room-301').doorOutsideWorld };
  nm.hp = 1e9;
  nm.maxHp = 1e9;
  nm.attackTimer = 999;
  state.player.doorMaxHp = 1e9;
  state.player.doorHp = 1e9;

  const seenYield = [];
  for (let i = 0; i < 30; i += 1) {
    step(state, 0.2);
    for (const fx of state.fx) {
      if (fx.kind === 'yield') seenYield.push({ ...fx });
    }
  }

  assert.ok(seenYield.some((f) => f.resource === 'dream'), '应产生梦能浮动产能弹出（床/矿机/取款机）');
  assert.ok(seenYield.some((f) => f.resource === 'reagent'), '应产生试剂浮动产能弹出（层析仪）');
  // 校验床位置、矿机位置、层析仪位置、取款机位置均有弹出
  const hasBedPop = seenYield.some((f) => f.resource === 'dream' && f.x < 2);
  const hasMinePop = seenYield.some((f) => f.resource === 'dream' && f.x === 4 && Math.abs(f.y - 2) < 0.5);
  const hasAnalyzerPop = seenYield.some((f) => f.resource === 'reagent' && f.x === 5 && Math.abs(f.y - 2) < 0.5);
  const hasAtmPop = seenYield.some((f) => f.resource === 'dream' && f.x === 4 && Math.abs(f.y - 4) < 0.5);
  assert.equal(hasBedPop, true, '冷凝床上方应产生梦能浮动产能');
  assert.equal(hasMinePop, true, '梦晶矿机上方应产生梦能浮动产能');
  assert.equal(hasAnalyzerPop, true, '层析仪上方应产生试剂浮动产能');
  assert.equal(hasAtmPop, true, '取款机上方应产生梦能浮动产能');

  for (const pop of seenYield) {
    assert.match(pop.text, /^\+[\d.]+[kM]?$/, `浮动产能文案应仅含 +数值，不含“梦能/试剂”字样，实际 "${pop.text}"`);
    assert.equal(/梦能|试剂/.test(pop.text), false, `浮动产能不得包含单位文字：${pop.text}`);
  }

  // 渲染层绘制 [图标]+x 严格只读不改 state
  const before = JSON.stringify(state);
  const drawnTexts = [];
  const ctx = {
    save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {},
    quadraticCurveTo() {}, arc() {}, rect() {}, fill() {}, stroke() {}, fillRect() {}, strokeRect() {},
    setLineDash() {}, measureText(s) { return { width: String(s).length * 7 }; },
    fillText(text) { drawnTexts.push(String(text)); },
    strokeText() {},
    fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, font: '', textAlign: 'center', textBaseline: 'middle', globalAlpha: 1,
  };
  const view = createView({ cssW: 1280, cssH: 720, camera: createCameraState({ x: 12, y: 6, zoom: 1 }) });
  const fxLayer = createFxSystem();
  fxLayer.drawWorld(ctx, { view, state, dt: 0.016, now: state.now, reducedMotion: false });
  assert.ok(drawnTexts.some((t) => /^\+[\d.]+[kM]?$/.test(t)), '画布应绘制 +x 浮动产能数值');
  assert.equal(drawnTexts.some((t) => /梦能|试剂/.test(t)), false, '浮动产能绘制不得包含“梦能/试剂”文案');
  assert.equal(JSON.stringify(state), before, 'fxLayer.drawWorld 必须严格只读 state');
});

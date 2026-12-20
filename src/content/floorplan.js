// 84×58 多环复杂连通楼层平面图：
// 20 间大宿舍（外环分散 + 中庭岛室 + 包夹夹道嵌套 + 真门中门嵌套）、
// 中央楼梯出生点、东西南北 4 处梦魇回血点与多环走廊统一到一张 2D 网格。
// 整数格 (gx, gy) 的格中心即世界坐标 { x: gx, y: gy }；零 DOM、零随机依赖。

import { ROOMS, ROOM_LOOKUP, getRoom } from './rooms.js';

export const TILE_TYPES = Object.freeze({
  VOID: 'void',
  WALL: 'wall',
  CORRIDOR: 'corridor',
  STAIRS: 'stairs',
  HEAL_NODE: 'heal_node',
  DOOR: 'door',
  FLOOR: 'floor',
  BED: 'bed',
  OBSTACLE: 'obstacle',
  PARTITION: 'partition',
});

const FLOOR_WIDTH = 84;
const FLOOR_HEIGHT = 58;

const HEAL_NODES = [
  { id: 'north', direction: '北', name: '北回血点', x: 40, y: 1, w: 4, h: 3, spawn: { x: 42, y: 2 } },
  { id: 'south', direction: '南', name: '南回血点', x: 40, y: 54, w: 4, h: 3, spawn: { x: 42, y: 55 } },
  { id: 'west', direction: '西', name: '西回血点', x: 1, y: 27, w: 3, h: 4, spawn: { x: 2, y: 28 } },
  { id: 'east', direction: '东', name: '东回血点', x: 80, y: 27, w: 3, h: 4, spawn: { x: 81, y: 28 } },
];

const CORRIDOR_RECTS = [
  // 北主环廊与南主环廊
  { x: 4, y: 10, w: 76, h: 2 },
  { x: 4, y: 46, w: 76, h: 2 },
  // 中央上横廊与中央下横廊
  { x: 4, y: 25, w: 76, h: 2 },
  { x: 4, y: 31, w: 76, h: 2 },
  // 西外环纵廊、中西纵脊、中东纵脊、东外环纵廊
  { x: 4, y: 10, w: 2, h: 38 },
  { x: 24, y: 10, w: 2, h: 38 },
  { x: 58, y: 10, w: 2, h: 38 },
  { x: 78, y: 10, w: 2, h: 38 },
  // 中轴南北脊廊（直通南北回血点与中央大厅）
  { x: 41, y: 4, w: 2, h: 23 },
  { x: 41, y: 31, w: 2, h: 23 },
  // 中庭东西侧翼大厅（绕楼梯间）
  { x: 31, y: 27, w: 7, h: 4 },
  { x: 46, y: 27, w: 7, h: 4 },
  // 东西中轴横贯走廊（直通东西回血点）
  { x: 4, y: 28, w: 27, h: 2 },
  { x: 53, y: 28, w: 27, h: 2 },
  // 嵌套型 A（包夹夹道）公共玄关走廊：313/314 与 315/316
  { x: 60, y: 18, w: 4, h: 2 },
  { x: 20, y: 38, w: 4, h: 2 },
];

const PILLARS = [
  { x: 34, y: 27 },
  { x: 49, y: 27 },
  { x: 34, y: 30 },
  { x: 49, y: 30 },
];

const UTILITY_SHAFTS = [
  { x: 18, y: 3, w: 6, h: 5, label: '北西冷媒井', kind: 'chillers' },
  { x: 60, y: 3, w: 6, h: 5, label: '北东排风井', kind: 'vents' },
  { x: 18, y: 50, w: 6, h: 5, label: '南西蓄水井', kind: 'tanks' },
  { x: 60, y: 50, w: 6, h: 5, label: '南东母线井', kind: 'power' },
];

const CORRIDOR_LIGHTS = [
  { x: 12, y: 10.5, seed: 11 },
  { x: 29, y: 10.5, seed: 17 },
  { x: 54, y: 10.5, seed: 23 },
  { x: 71, y: 10.5, seed: 29 },
  { x: 12, y: 46.5, seed: 37 },
  { x: 29, y: 46.5, seed: 41 },
  { x: 54, y: 46.5, seed: 43 },
  { x: 71, y: 46.5, seed: 47 },
  { x: 24.5, y: 18, seed: 53 },
  { x: 24.5, y: 39, seed: 59 },
  { x: 58.5, y: 18, seed: 61 },
  { x: 58.5, y: 39, seed: 67 },
  { x: 41.5, y: 7, seed: 71 },
  { x: 41.5, y: 50, seed: 73 },
  { x: 14, y: 28.5, seed: 79 },
  { x: 69, y: 28.5, seed: 83 },
  { x: 35, y: 25.5, seed: 89 },
  { x: 49, y: 31.5, seed: 97 },
];

const CORRIDOR_LABELS = [
  { text: '北翼主廊 · 西段', x: 14, y: 10.5 },
  { text: '北翼主廊 · 东段', x: 69, y: 10.5 },
  { text: '南翼主廊 · 西段', x: 14, y: 46.5 },
  { text: '南翼主廊 · 东段', x: 69, y: 46.5 },
  { text: '西中横廊', x: 15, y: 28.5 },
  { text: '东中横廊', x: 68, y: 28.5 },
  { text: '中庭上桥', x: 41.5, y: 25.5 },
  { text: '中庭下桥', x: 41.5, y: 31.5 },
  { text: '西外环廊', x: 4.5, y: 18 },
  { text: '东外环廊', x: 78.5, y: 18 },
  { text: '北回血通道', x: 41.5, y: 7 },
  { text: '南回血通道', x: 41.5, y: 50 },
];

function resolveRoom(roomOrId) {
  if (!roomOrId) return null;
  if (typeof roomOrId === 'string') return ROOM_LOOKUP[roomOrId] || null;
  return roomOrId;
}

function makeTile(x, y, type = TILE_TYPES.WALL, roomId = null) {
  return { x, y, type, roomId };
}

function fillRect(grid, x0, y0, x1, y1, type, roomId = null) {
  for (let y = y0; y <= y1; y += 1) {
    if (y < 0 || y >= FLOOR_HEIGHT) continue;
    for (let x = x0; x <= x1; x += 1) {
      if (x < 0 || x >= FLOOR_WIDTH) continue;
      grid[y][x] = makeTile(x, y, type, roomId);
    }
  }
}

function buildRoomMeta(room) {
  const origin = room.origin || { x: 0, y: 0 };
  const doorSide = room.doorSide || 'south';

  let doorInsideLocal;
  let doorWallLocal;
  let doorOutsideLocal;
  let doorPointLocal;

  if (room.doorLocal) {
    doorInsideLocal = { x: room.doorLocal.x, y: room.doorLocal.y };
  } else if (doorSide === 'north') {
    doorInsideLocal = { x: Math.floor(room.w / 2), y: 0 };
  } else if (doorSide === 'east') {
    doorInsideLocal = { x: room.w - 1, y: Math.floor(room.h / 2) };
  } else if (doorSide === 'west') {
    doorInsideLocal = { x: 0, y: Math.floor(room.h / 2) };
  } else {
    doorInsideLocal = { x: Math.floor(room.w / 2), y: room.h - 1 };
  }

  if (doorSide === 'north') {
    doorWallLocal = { x: doorInsideLocal.x, y: -1 };
    doorOutsideLocal = { x: doorInsideLocal.x, y: -2 };
    doorPointLocal = { x: doorInsideLocal.x, y: -0.5 };
  } else if (doorSide === 'east') {
    doorWallLocal = { x: room.w, y: doorInsideLocal.y };
    doorOutsideLocal = { x: room.w + 1, y: doorInsideLocal.y };
    doorPointLocal = { x: room.w - 0.5, y: doorInsideLocal.y };
  } else if (doorSide === 'west') {
    doorWallLocal = { x: -1, y: doorInsideLocal.y };
    doorOutsideLocal = { x: -2, y: doorInsideLocal.y };
    doorPointLocal = { x: -0.5, y: doorInsideLocal.y };
  } else {
    doorWallLocal = { x: doorInsideLocal.x, y: room.h };
    doorOutsideLocal = { x: doorInsideLocal.x, y: room.h + 1 };
    doorPointLocal = { x: doorInsideLocal.x, y: room.h - 0.5 };
  }

  const toWorld = (p) => ({ x: origin.x + p.x, y: origin.y + p.y });

  const bedTilesWorld = [];
  for (let dy = 0; dy < room.bed.h; dy += 1) {
    for (let dx = 0; dx < room.bed.w; dx += 1) {
      bedTilesWorld.push({
        x: origin.x + room.bed.x + dx,
        y: origin.y + room.bed.y + dy,
      });
    }
  }

  const bedWorldRect = {
    x: origin.x + room.bed.x,
    y: origin.y + room.bed.y,
    w: room.bed.w,
    h: room.bed.h,
  };

  const bedCenterWorld = {
    x: origin.x + room.bed.x + (room.bed.w - 1) / 2,
    y: origin.y + room.bed.y + (room.bed.h - 1) / 2,
  };

  // 整数格终点：取床内最靠近门点的一格，保证 A* 路径精确落入 BED 格内
  const doorPointWorld = toWorld(doorPointLocal);
  let bedAccessWorld = bedTilesWorld[0];
  let bestDist = Infinity;
  for (const bt of bedTilesWorld) {
    const d = Math.hypot(bt.x - doorPointWorld.x, bt.y - doorPointWorld.y);
    if (d < bestDist) {
      bestDist = d;
      bedAccessWorld = { x: bt.x, y: bt.y };
    }
  }

  return {
    roomId: room.id,
    origin: { x: origin.x, y: origin.y },
    w: room.w,
    h: room.h,
    doorSide,
    parentRoomId: room.parentRoomId || null,
    childRoomId: room.childRoomId || null,
    nestedKind: room.nestedKind || null,
    doorInsideLocal,
    doorInsideWorld: toWorld(doorInsideLocal),
    doorWallLocal,
    doorWallWorld: toWorld(doorWallLocal),
    doorOutsideLocal,
    doorOutsideWorld: toWorld(doorOutsideLocal),
    doorPointLocal,
    doorPointWorld,
    bedWorldRect,
    bedCenterWorld,
    bedAccessWorld,
    bedTilesWorld,
  };
}

function buildFloorplan() {
  const grid = Array.from({ length: FLOOR_HEIGHT }, (_, y) =>
    Array.from({ length: FLOOR_WIDTH }, (__, x) => makeTile(x, y, TILE_TYPES.WALL, null)),
  );

  // 1. 主环廊、夹道、中央大厅支柱、楼梯间与东西南北 4 处梦魇回血点
  for (const r of CORRIDOR_RECTS) {
    fillRect(grid, r.x, r.y, r.x + r.w - 1, r.y + r.h - 1, TILE_TYPES.CORRIDOR);
  }
  for (const pillar of PILLARS) {
    grid[pillar.y][pillar.x] = makeTile(pillar.x, pillar.y, TILE_TYPES.WALL, null);
  }
  fillRect(grid, 38, 27, 45, 30, TILE_TYPES.STAIRS);
  for (const node of HEAL_NODES) {
    fillRect(grid, node.x, node.y, node.x + node.w - 1, node.y + node.h - 1, TILE_TYPES.HEAL_NODE);
  }

  // 2. 写入 20 间宿舍与各自四向房门（cutouts 跳过不覆盖，确保嵌套内室与公共夹道保持完整）
  const rooms = {};
  for (const room of ROOMS) {
    const meta = buildRoomMeta(room);
    rooms[room.id] = meta;

    const cutoutSet = new Set((room.cutouts || []).map((p) => `${p.x},${p.y}`));
    const partitionSet = new Set((room.partitions || []).map((p) => `${p.x},${p.y}`));
    const blockedSet = new Set((room.blocked || []).map((p) => `${p.x},${p.y}`));

    for (let ly = 0; ly < room.h; ly += 1) {
      for (let lx = 0; lx < room.w; lx += 1) {
        const key = `${lx},${ly}`;
        if (cutoutSet.has(key)) continue;

        const wx = meta.origin.x + lx;
        const wy = meta.origin.y + ly;
        if (partitionSet.has(key)) {
          grid[wy][wx] = makeTile(wx, wy, TILE_TYPES.PARTITION, room.id);
        } else if (blockedSet.has(key)) {
          grid[wy][wx] = makeTile(wx, wy, TILE_TYPES.OBSTACLE, room.id);
        } else if (
          lx >= room.bed.x &&
          lx < room.bed.x + room.bed.w &&
          ly >= room.bed.y &&
          ly < room.bed.y + room.bed.h
        ) {
          grid[wy][wx] = makeTile(wx, wy, TILE_TYPES.BED, room.id);
        } else {
          grid[wy][wx] = makeTile(wx, wy, TILE_TYPES.FLOOR, room.id);
        }
      }
    }

    const dw = meta.doorWallWorld;
    grid[dw.y][dw.x] = makeTile(dw.x, dw.y, TILE_TYPES.DOOR, room.id);
  }

  return {
    width: FLOOR_WIDTH,
    height: FLOOR_HEIGHT,
    grid,
    rooms,
    corridorRects: CORRIDOR_RECTS,
    pillars: PILLARS,
    utilityShafts: UTILITY_SHAFTS,
    corridorLights: CORRIDOR_LIGHTS,
    corridorLabels: CORRIDOR_LABELS,
    healNodes: HEAL_NODES,
    stairs: {
      x: 38,
      y: 27,
      w: 8,
      h: 4,
      spawn: { x: 42, y: 28 },
    },
    playerSpawn: { x: 42, y: 25 },
    roommateSpawns: [
      { x: 33, y: 25 },
      { x: 37, y: 25 },
      { x: 46, y: 25 },
      { x: 50, y: 25 },
      { x: 33, y: 32 },
      { x: 37, y: 32 },
      { x: 46, y: 32 },
      { x: 50, y: 32 },
    ],
  };
}

export const FLOORPLAN = buildFloorplan();

/**
 * 选取距离给定世界坐标最近的东西南北回血点。
 */
export function getNearestHealNode(worldPos) {
  const nodes = FLOORPLAN.healNodes || [];
  if (!nodes.length) return { id: 'stairs', name: '楼梯间', spawn: { ...FLOORPLAN.stairs.spawn } };
  if (!worldPos || !Number.isFinite(worldPos.x) || !Number.isFinite(worldPos.y)) {
    return nodes[0];
  }
  let best = nodes[0];
  let bestDist = Infinity;
  for (const node of nodes) {
    const d = Math.hypot(worldPos.x - node.spawn.x, worldPos.y - node.spawn.y);
    if (d < bestDist) {
      bestDist = d;
      best = node;
    }
  }
  return best;
}

/**
 * 房间局部坐标 -> 楼层大地图世界坐标。
 */
export function localToWorld(roomOrId, local) {
  const room = resolveRoom(roomOrId) || getRoom(null);
  const origin = room.origin || { x: 0, y: 0 };
  return {
    x: origin.x + Number(local?.x || 0),
    y: origin.y + Number(local?.y || 0),
  };
}

/**
 * 楼层大地图世界坐标 -> 房间局部坐标。
 */
export function worldToLocal(roomOrId, world) {
  const room = resolveRoom(roomOrId) || getRoom(null);
  const origin = room.origin || { x: 0, y: 0 };
  return {
    x: Number(world?.x || 0) - origin.x,
    y: Number(world?.y || 0) - origin.y,
  };
}

export function getFloorTile(x, y) {
  const gx = Math.round(Number(x));
  const gy = Math.round(Number(y));
  if (!Number.isFinite(gx) || !Number.isFinite(gy) || gx < 0 || gy < 0 || gx >= FLOORPLAN.width || gy >= FLOORPLAN.height) {
    return makeTile(gx, gy, TILE_TYPES.VOID, null);
  }
  return FLOORPLAN.grid[gy][gx];
}

export function getRoomFloorMeta(roomOrId) {
  const room = resolveRoom(roomOrId);
  if (!room) return null;
  return FLOORPLAN.rooms[room.id] || null;
}

export function getRoomAtWorld(worldPos) {
  if (!worldPos) return null;
  const tile = getFloorTile(worldPos.x, worldPos.y);
  if (
    tile.roomId &&
    (tile.type === TILE_TYPES.FLOOR || tile.type === TILE_TYPES.BED || tile.type === TILE_TYPES.DOOR)
  ) {
    return tile.roomId;
  }
  return null;
}

export function isNearRoomBed(roomOrId, worldPos, maxDist) {
  const meta = getRoomFloorMeta(roomOrId);
  if (!meta || !worldPos) return false;
  const px = Number(worldPos.x);
  const py = Number(worldPos.y);
  if (!Number.isFinite(px) || !Number.isFinite(py)) return false;
  const limit = Number(maxDist) || 0;
  if (Math.hypot(px - meta.bedCenterWorld.x, py - meta.bedCenterWorld.y) <= limit + 1e-9) {
    return true;
  }
  return meta.bedTilesWorld.some(
    (bt) => Math.hypot(px - bt.x, py - bt.y) <= limit + 1e-9,
  );
}

/**
 * 解析梦魇/爪牙的当前世界坐标。
 */
export function getTargetWorldPos(target) {
  if (!target) return { ...FLOORPLAN.stairs.spawn };
  if (target.pos && Number.isFinite(target.pos.x) && Number.isFinite(target.pos.y)) {
    return { x: target.pos.x, y: target.pos.y };
  }
  const meta = target.targetRoomId ? getRoomFloorMeta(target.targetRoomId) : null;
  if (meta) return { ...meta.doorOutsideWorld };
  return { ...FLOORPLAN.stairs.spawn };
}

/**
 * 判断某房间内指定格子的炮台射程是否够得到世界坐标上的目标。
 * 保留“攻击自己房门”时的局部门口距离兼容判定，同时允许炮台打击走廊或邻近房间门外处于世界射程内的所有目标。
 */
export function isPointInTowerRange(roomOrId, buildingTile, range, targetWorldPos, options = {}) {
  const { isOwnDoorAttack = false, targetRadius = 0.5 } = options;
  const room = resolveRoom(roomOrId);
  const meta = room ? FLOORPLAN.rooms[room.id] : null;
  const maxRange = Number(range);
  if (!meta || !buildingTile || !(maxRange > 0)) return false;

  if (isOwnDoorAttack) {
    const doorDist = Math.hypot(
      buildingTile.x - meta.doorPointLocal.x,
      buildingTile.y - meta.doorPointLocal.y,
    );
    if (doorDist <= maxRange + 1e-9) return true;
  }

  if (targetWorldPos && Number.isFinite(targetWorldPos.x) && Number.isFinite(targetWorldPos.y)) {
    const towerWorld = localToWorld(room, buildingTile);
    const worldDist = Math.hypot(
      towerWorld.x - targetWorldPos.x,
      towerWorld.y - targetWorldPos.y,
    );
    return worldDist <= maxRange + (Number(targetRadius) || 0) + 1e-9;
  }

  return false;
}

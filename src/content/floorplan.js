// v4.0 68×46 四翼多环连通楼层平面图：将 12 间大宿舍、四翼环廊、维修暗道、中庭柱廊与中央楼梯间统一到一张 2D 网格。
// 整数格 (gx, gy) 的格中心即世界坐标 { x: gx, y: gy }；零 DOM、零随机依赖。

import { ROOMS, ROOM_LOOKUP, getRoom } from './rooms.js';

export const TILE_TYPES = Object.freeze({
  VOID: 'void',
  WALL: 'wall',
  CORRIDOR: 'corridor',
  STAIRS: 'stairs',
  DOOR: 'door',
  FLOOR: 'floor',
  BED: 'bed',
  OBSTACLE: 'obstacle',
  PARTITION: 'partition',
});

const FLOOR_WIDTH = 68;
const FLOOR_HEIGHT = 46;

const CORRIDOR_RECTS = [
  // 北主环廊与南主环廊
  { x: 2, y: 11, w: 64, h: 2 },
  { x: 2, y: 33, w: 64, h: 2 },
  // 最西外环廊 & 中西纵脊
  { x: 2, y: 11, w: 2, h: 24 },
  { x: 17, y: 11, w: 2, h: 24 },
  // 中轴南北脊廊
  { x: 33, y: 11, w: 2, h: 9 },
  { x: 33, y: 26, w: 2, h: 9 },
  // 中东纵脊 & 最东外环廊
  { x: 49, y: 11, w: 2, h: 24 },
  { x: 64, y: 11, w: 2, h: 24 },
  // 中庭南北环桥
  { x: 17, y: 18, w: 34, h: 2 },
  { x: 17, y: 26, w: 34, h: 2 },
  // 中庭东西侧翼通道（绕楼梯间）
  { x: 24, y: 20, w: 6, h: 6 },
  { x: 38, y: 20, w: 6, h: 6 },
  { x: 30, y: 20, w: 8, h: 1 },
  { x: 30, y: 25, w: 8, h: 1 },
  // 东西翼检修暗道（穿过 308/309 与 310/311 之间）
  { x: 2, y: 22, w: 22, h: 2 },
  { x: 44, y: 22, w: 22, h: 2 },
];

const PILLARS = [
  { x: 27, y: 20 },
  { x: 40, y: 20 },
  { x: 27, y: 25 },
  { x: 40, y: 25 },
];

const UTILITY_SHAFTS = [
  { x: 20, y: 14, w: 12, h: 3, label: '北西管井 / 冷媒泵组', kind: 'chillers' },
  { x: 36, y: 14, w: 12, h: 3, label: '北东排风 / 化学滤芯井', kind: 'vents' },
  { x: 20, y: 29, w: 12, h: 3, label: '南西蓄水 / 应急水箱', kind: 'tanks' },
  { x: 36, y: 29, w: 12, h: 3, label: '南东配电 / 高压母线', kind: 'power' },
];

const CORRIDOR_LIGHTS = [
  { x: 8, y: 11.5, seed: 11 },
  { x: 23, y: 11.5, seed: 17 },
  { x: 39, y: 11.5, seed: 23 },
  { x: 56, y: 11.5, seed: 29 },
  { x: 8, y: 33.5, seed: 37 },
  { x: 23, y: 33.5, seed: 41 },
  { x: 39, y: 33.5, seed: 43 },
  { x: 56, y: 33.5, seed: 47 },
  { x: 17.5, y: 17, seed: 53 },
  { x: 17.5, y: 28, seed: 59 },
  { x: 49.5, y: 17, seed: 61 },
  { x: 49.5, y: 28, seed: 67 },
  { x: 2.5, y: 22.5, seed: 71 },
  { x: 64.5, y: 22.5, seed: 73 },
  { x: 26.5, y: 22.5, seed: 79 },
  { x: 40.5, y: 22.5, seed: 83 },
];

const CORRIDOR_LABELS = [
  { text: '北翼走廊 · 西段', x: 10, y: 11.5 },
  { text: '北翼走廊 · 中段', x: 33.5, y: 11.5 },
  { text: '北翼走廊 · 东段', x: 56, y: 11.5 },
  { text: '南翼走廊 · 西段', x: 10, y: 33.5 },
  { text: '南翼走廊 · 中段', x: 33.5, y: 33.5 },
  { text: '南翼走廊 · 东段', x: 56, y: 33.5 },
  { text: '西外环廊', x: 2.5, y: 16 },
  { text: '东外环廊', x: 64.5, y: 16 },
  { text: '西检修道', x: 10.5, y: 22.5 },
  { text: '东检修道', x: 56.5, y: 22.5 },
  { text: '中庭北桥', x: 33.5, y: 18.5 },
  { text: '中庭南桥', x: 33.5, y: 26.5 },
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

  // 1. 四翼主环廊、检修暗道、中庭通道与楼梯间
  for (const r of CORRIDOR_RECTS) {
    fillRect(grid, r.x, r.y, r.x + r.w - 1, r.y + r.h - 1, TILE_TYPES.CORRIDOR);
  }
  for (const pillar of PILLARS) {
    grid[pillar.y][pillar.x] = makeTile(pillar.x, pillar.y, TILE_TYPES.WALL, null);
  }
  fillRect(grid, 30, 21, 37, 24, TILE_TYPES.STAIRS);

  // 2. 写入 12 间宿舍与各自四向房门
  const rooms = {};
  for (const room of ROOMS) {
    const meta = buildRoomMeta(room);
    rooms[room.id] = meta;

    const cutoutSet = new Set((room.cutouts || []).map((p) => `${p.x},${p.y}`));
    const partitionSet = new Set((room.partitions || []).map((p) => `${p.x},${p.y}`));
    const blockedSet = new Set((room.blocked || []).map((p) => `${p.x},${p.y}`));

    for (let ly = 0; ly < room.h; ly += 1) {
      for (let lx = 0; lx < room.w; lx += 1) {
        const wx = meta.origin.x + lx;
        const wy = meta.origin.y + ly;
        const key = `${lx},${ly}`;
        if (cutoutSet.has(key)) {
          grid[wy][wx] = makeTile(wx, wy, TILE_TYPES.WALL, null);
        } else if (partitionSet.has(key)) {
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
    stairs: {
      x: 30,
      y: 21,
      w: 8,
      h: 4,
      spawn: { x: 34, y: 22 },
    },
    playerSpawn: { x: 34, y: 19 },
    roommateSpawns: [
      { x: 26, y: 18 },
      { x: 30, y: 18 },
      { x: 37, y: 18 },
      { x: 41, y: 18 },
      { x: 26, y: 27 },
      { x: 30, y: 27 },
      { x: 37, y: 27 },
      { x: 41, y: 27 },
    ],
  };
}

export const FLOORPLAN = buildFloorplan();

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

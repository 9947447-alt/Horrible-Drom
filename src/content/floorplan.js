// v3.0 36×24 连通楼层平面图：将 6 间宿舍、中央双环走廊与楼梯间统一到一张 2D 网格。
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

const FLOOR_WIDTH = 36;
const FLOOR_HEIGHT = 24;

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
  const doorInsideLocal = room.doorLocal
    ? { x: room.doorLocal.x, y: room.doorLocal.y }
    : { x: Math.floor(room.w / 2), y: doorSide === 'north' ? 0 : room.h - 1 };

  const doorWallLocal = doorSide === 'north'
    ? { x: doorInsideLocal.x, y: -1 }
    : { x: doorInsideLocal.x, y: room.h };

  const doorOutsideLocal = doorSide === 'north'
    ? { x: doorInsideLocal.x, y: -2 }
    : { x: doorInsideLocal.x, y: room.h + 1 };

  const doorPointLocal = doorSide === 'north'
    ? { x: doorInsideLocal.x, y: -0.5 }
    : { x: doorInsideLocal.x, y: room.h - 0.5 };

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

  // 整数格终点：取床内靠近门的一侧格子，保证 A* 路径精确落入 BED 格内
  const bedAccessWorld = doorSide === 'north'
    ? { x: origin.x + room.bed.x + room.bed.w - 1, y: origin.y + room.bed.y }
    : { x: origin.x + room.bed.x + room.bed.w - 1, y: origin.y + room.bed.y + room.bed.h - 1 };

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
    doorPointWorld: toWorld(doorPointLocal),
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

  // 1. 中央双环走廊与楼梯间
  fillRect(grid, 1, 8, 34, 9, TILE_TYPES.CORRIDOR);
  fillRect(grid, 1, 13, 34, 14, TILE_TYPES.CORRIDOR);
  fillRect(grid, 1, 10, 3, 12, TILE_TYPES.CORRIDOR);
  fillRect(grid, 13, 10, 13, 12, TILE_TYPES.CORRIDOR);
  fillRect(grid, 14, 10, 20, 12, TILE_TYPES.STAIRS);
  fillRect(grid, 21, 10, 21, 12, TILE_TYPES.CORRIDOR);
  fillRect(grid, 32, 10, 34, 12, TILE_TYPES.CORRIDOR);

  // 2. 写入 6 间宿舍与各自房门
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
    stairs: {
      x: 14,
      y: 10,
      w: 7,
      h: 3,
      spawn: { x: 17, y: 11 },
    },
    playerSpawn: { x: 17, y: 9 },
    roommateSpawns: [
      { x: 15, y: 9 },
      { x: 19, y: 9 },
      { x: 15, y: 13 },
      { x: 17, y: 13 },
      { x: 19, y: 13 },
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

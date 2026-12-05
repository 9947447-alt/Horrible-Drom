// 房间几何与范围判定：所有距离都以「格」为单位（格中心欧氏距离）。
// v3.0：统一重导出大地图世界/局部坐标转换，并保留室内射程与反应链判定语义。

import {
  CONFIG,
  FLOORPLAN,
  TILE_TYPES,
  getBuildDef,
  getBuildingStats,
  getRoom,
  getRoomAtWorld,
  getRoomFloorMeta,
  getTargetWorldPos,
  isBuildableTile,
  isPointInTowerRange,
  localToWorld,
  worldToLocal,
} from '../content/index.js';

export {
  FLOORPLAN,
  TILE_TYPES,
  localToWorld,
  worldToLocal,
  getRoomFloorMeta,
  getRoomAtWorld,
  getTargetWorldPos,
  isPointInTowerRange,
};

const DEVICE_TYPES = new Set([
  'dream_mine',
  'analyzer',
  'condenser',
  'vent',
  'catalyst',
  'neutralizer',
  'accelerator',
  'atm',
  'repair_bot',
  'thorns_grid',
  'emp_beacon',
  'prism_relay',
]);

export function roomOf(state) {
  if (!state || !state.roomId) return null;
  return getRoom(state.roomId);
}

export function buildingById(state, id) {
  return state.buildings.find((building) => building.id === id) || null;
}

export function tileDistance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// 门信息：兼容局部坐标（tile / point / wall）与大地图世界坐标（worldTile / worldPoint / worldWall / worldOutside）。
export function doorInfo(room) {
  const targetRoom = room || getRoom(null);
  const meta = getRoomFloorMeta(targetRoom.id);
  if (meta) {
    return {
      side: meta.doorSide,
      tile: { ...meta.doorInsideLocal },
      point: { ...meta.doorPointLocal },
      wall: { ...meta.doorWallLocal },
      outside: { ...meta.doorOutsideLocal },
      worldTile: { ...meta.doorInsideWorld },
      worldPoint: { ...meta.doorPointWorld },
      worldWall: { ...meta.doorWallWorld },
      worldOutside: { ...meta.doorOutsideWorld },
    };
  }
  const x = Math.floor(targetRoom.w / 2);
  return {
    side: 'south',
    tile: { x, y: targetRoom.h - 1 },
    point: { x, y: targetRoom.h - 0.5 },
    wall: { x, y: targetRoom.h },
    outside: { x, y: targetRoom.h + 1 },
    worldTile: localToWorld(targetRoom, { x, y: targetRoom.h - 1 }),
    worldPoint: localToWorld(targetRoom, { x, y: targetRoom.h - 0.5 }),
    worldWall: localToWorld(targetRoom, { x, y: targetRoom.h }),
    worldOutside: localToWorld(targetRoom, { x, y: targetRoom.h + 1 }),
  };
}

export function doorPoint(state) {
  const room = roomOf(state);
  if (!room) return null;
  return doorInfo(room).point;
}

export function buildingWorldPos(state, building) {
  if (!state || !state.roomId || !building || !building.tile) return null;
  return localToWorld(state.roomId, building.tile);
}

export function isOccupied(state, tile) {
  return state.buildings.some(
    (building) => building.tile && building.tile.x === tile.x && building.tile.y === tile.y,
  );
}

// 放置合法性：必须在房间里、不是床/缺角/隔断/障碍、且没有被已有装置占用。
export function checkTile(state, tile) {
  const room = roomOf(state);
  if (!room) {
    return { ok: false, error: '请先进入空宿舍并躺上冷凝床' };
  }
  if (!tile || !Number.isInteger(tile.x) || !Number.isInteger(tile.y)) {
    return { ok: false, error: '请选择放置格子' };
  }
  if (!isBuildableTile(room, tile)) {
    return { ok: false, error: '该格子无法放置装置' };
  }
  if (isOccupied(state, tile)) {
    return { ok: false, error: '该格子已有装置' };
  }
  return { ok: true };
}

// 功能设备的光环半径（用于反应链 / 加速器 / 取款机等“相邻”判定）。
export function auraRange(building) {
  if (!building || !DEVICE_TYPES.has(building.type)) return 0;
  const stats = getBuildingStats(building);
  if (!stats) return 0;
  return Math.max(Number(stats.range) || 0, Number(stats.revealRange) || 0);
}

// 两个建筑是否“相邻/在彼此的光环范围里”。基础相邻为八方向（对角距离 1.42）。
export function isNear(state, a, b) {
  if (!a || !b) return false;
  const radius = Math.max(1.42, auraRange(a), auraRange(b));
  return tileDistance(a.tile, b.tile) <= radius + 1e-9;
}

export function inRadius(building, radius, point) {
  if (!building || !building.tile || !point) return false;
  return tileDistance(building.tile, point) <= (Number(radius) || 0) + 1e-9;
}

export function doorDistance(state, building) {
  const point = doorPoint(state);
  if (!point || !building || !building.tile) return Infinity;
  return tileDistance(building.tile, point);
}

export function inDoorRangeForRoom(roomId, building) {
  if (!roomId || !building || !building.tile) return false;
  const stats = getBuildingStats(building);
  if (!stats) return false;
  const point = doorInfo(getRoom(roomId)).point;
  return tileDistance(building.tile, point) <= (Number(stats.range) || 0) + 1e-9;
}

// 炮台射程是否够得到玩家门口。
export function inDoorRange(state, building) {
  if (!state || !state.roomId) return false;
  return inDoorRangeForRoom(state.roomId, building);
}

// 判断某房间内炮台的射程是否可命中目标（覆盖自己房门、走廊穿行与邻近目标）。
export function isTargetInTowerRange(roomId, building, targetEntry, rangeOverride) {
  if (!roomId || !building || !building.tile || !targetEntry || !targetEntry.ref) return false;
  const stats = getBuildingStats(building);
  const range = Number(rangeOverride ?? stats?.range) || 0;
  if (!(range > 0)) return false;
  const ref = targetEntry.ref;
  const isOwnDoorAttack =
    targetEntry.kind === 'nightmare'
      ? ref.state === 'attack' && ref.targetRoomId === roomId
      : ref.targetRoomId === roomId;
  return isPointInTowerRange(roomId, building.tile, range, getTargetWorldPos(ref), {
    isOwnDoorAttack,
    targetRadius: CONFIG.boarding.nightmareCollisionRadius,
  });
}

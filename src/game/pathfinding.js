// v3.0 2D 网格寻路（确定性 4 邻接 A*）：零 DOM、无状态污染、支持锁门/破门判定。

import { FLOORPLAN, TILE_TYPES, getFloorTile } from '../content/index.js';

const DIRS = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

const WIDTH = FLOORPLAN.width;
const HEIGHT = FLOORPLAN.height;
const TOTAL = WIDTH * HEIGHT;

function roomAllowsEntry(state, roomId, options) {
  if (!state || options.ignoreRoomLocks) return true;
  const roomState = state.rooms && roomId ? state.rooms[roomId] : null;
  if (!roomState || !roomState.locked || roomState.breached) return true;
  if (options.allowRoomId && roomId === options.allowRoomId) return true;
  if (options.actorId && roomState.ownerId === options.actorId) return true;
  return false;
}

export function isTileWalkable(state, gx, gy, options = {}) {
  const tile = getFloorTile(gx, gy);
  switch (tile.type) {
    case TILE_TYPES.CORRIDOR:
    case TILE_TYPES.STAIRS:
      return true;
    case TILE_TYPES.DOOR:
      if (!state || options.ignoreRoomLocks) return true;
      {
        const roomState = state.rooms && tile.roomId ? state.rooms[tile.roomId] : null;
        if (!roomState || !roomState.locked || roomState.breached) return true;
        return Boolean(options.allowRoomId && tile.roomId === options.allowRoomId);
      }
    case TILE_TYPES.FLOOR:
    case TILE_TYPES.BED:
      return roomAllowsEntry(state, tile.roomId, options);
    case TILE_TYPES.VOID:
    case TILE_TYPES.WALL:
    case TILE_TYPES.OBSTACLE:
    case TILE_TYPES.PARTITION:
    default:
      return false;
  }
}

function reconstructPath(parent, goalIdx) {
  const path = [];
  let cursor = goalIdx;
  while (cursor !== -1) {
    const x = cursor % WIDTH;
    const y = Math.floor(cursor / WIDTH);
    path.push({ x, y });
    cursor = parent[cursor];
  }
  path.reverse();
  return path;
}

/**
 * 在 36×24 大地图上计算从 startPos 到 goalPos 的确定性 4 邻接最短路径。
 * 不可达时返回 null。
 */
export function findPath(state, startPos, goalPos, options = {}) {
  if (!startPos || !goalPos) return null;
  const sx = Math.round(Number(startPos.x));
  const sy = Math.round(Number(startPos.y));
  const gx = Math.round(Number(goalPos.x));
  const gy = Math.round(Number(goalPos.y));

  if (!Number.isFinite(sx) || !Number.isFinite(sy) || !Number.isFinite(gx) || !Number.isFinite(gy)) {
    return null;
  }
  if (sx < 0 || sy < 0 || sx >= WIDTH || sy >= HEIGHT) return null;
  if (gx < 0 || gy < 0 || gx >= WIDTH || gy >= HEIGHT) return null;
  if (!isTileWalkable(state, gx, gy, options)) return null;
  if (sx === gx && sy === gy) return [{ x: sx, y: sy }];
  if (!options.allowUnwalkableStart && !isTileWalkable(state, sx, sy, options)) return null;

  const startIdx = sy * WIDTH + sx;
  const goalIdx = gy * WIDTH + gx;

  const gScore = new Float64Array(TOTAL);
  const fScore = new Float64Array(TOTAL);
  const hScore = new Float64Array(TOTAL);
  const parent = new Int32Array(TOTAL);
  const closed = new Uint8Array(TOTAL);
  const inOpen = new Uint8Array(TOTAL);

  gScore.fill(Infinity);
  fScore.fill(Infinity);
  parent.fill(-1);

  gScore[startIdx] = 0;
  hScore[startIdx] = Math.abs(gx - sx) + Math.abs(gy - sy);
  fScore[startIdx] = hScore[startIdx];
  inOpen[startIdx] = 1;

  const open = [startIdx];

  while (open.length > 0) {
    let bestPos = 0;
    let current = open[0];
    for (let i = 1; i < open.length; i += 1) {
      const idx = open[i];
      if (
        fScore[idx] < fScore[current] - 1e-9 ||
        (Math.abs(fScore[idx] - fScore[current]) <= 1e-9 &&
          (hScore[idx] < hScore[current] - 1e-9 ||
            (Math.abs(hScore[idx] - hScore[current]) <= 1e-9 && idx < current)))
      ) {
        bestPos = i;
        current = idx;
      }
    }

    open[bestPos] = open[open.length - 1];
    open.pop();
    inOpen[current] = 0;

    if (current === goalIdx) {
      return reconstructPath(parent, goalIdx);
    }

    closed[current] = 1;
    const cx = current % WIDTH;
    const cy = Math.floor(current / WIDTH);

    for (let d = 0; d < DIRS.length; d += 1) {
      const nx = cx + DIRS[d][0];
      const ny = cy + DIRS[d][1];
      if (nx < 0 || ny < 0 || nx >= WIDTH || ny >= HEIGHT) continue;
      const nIdx = ny * WIDTH + nx;
      if (closed[nIdx]) continue;
      if (!isTileWalkable(state, nx, ny, options)) continue;

      const tentativeG = gScore[current] + 1;
      if (tentativeG < gScore[nIdx]) {
        parent[nIdx] = current;
        gScore[nIdx] = tentativeG;
        const h = Math.abs(gx - nx) + Math.abs(gy - ny);
        hScore[nIdx] = h;
        fScore[nIdx] = tentativeG + h;
        if (!inOpen[nIdx]) {
          inOpen[nIdx] = 1;
          open.push(nIdx);
        }
      }
    }
  }

  return null;
}

export function hasPath(state, startPos, goalPos, options = {}) {
  return Array.isArray(findPath(state, startPos, goalPos, options));
}

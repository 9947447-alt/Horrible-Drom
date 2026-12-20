// 2D 网格寻路（确定性 4 邻接 A*，二叉最小堆）：零 DOM、无状态污染、支持锁门/破门与四向回血点。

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
    case TILE_TYPES.HEAL_NODE:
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

function isBetterNode(a, b, fScore, hScore) {
  const df = fScore[a] - fScore[b];
  if (df < -1e-9) return true;
  if (df > 1e-9) return false;
  const dh = hScore[a] - hScore[b];
  if (dh < -1e-9) return true;
  if (dh > 1e-9) return false;
  return a < b;
}

function heapPush(heap, posInHeap, idx, fScore, hScore) {
  let pos = heap.length;
  heap.push(idx);
  posInHeap[idx] = pos;
  while (pos > 0) {
    const parentPos = (pos - 1) >> 1;
    const parentIdx = heap[parentPos];
    if (!isBetterNode(idx, parentIdx, fScore, hScore)) break;
    heap[pos] = parentIdx;
    posInHeap[parentIdx] = pos;
    heap[parentPos] = idx;
    posInHeap[idx] = parentPos;
    pos = parentPos;
  }
}

function heapSiftUp(heap, posInHeap, idx, fScore, hScore) {
  let pos = posInHeap[idx];
  while (pos > 0) {
    const parentPos = (pos - 1) >> 1;
    const parentIdx = heap[parentPos];
    if (!isBetterNode(idx, parentIdx, fScore, hScore)) break;
    heap[pos] = parentIdx;
    posInHeap[parentIdx] = pos;
    heap[parentPos] = idx;
    posInHeap[idx] = parentPos;
    pos = parentPos;
  }
}

function heapPop(heap, posInHeap, fScore, hScore) {
  const top = heap[0];
  const last = heap.pop();
  posInHeap[top] = -1;
  if (heap.length > 0) {
    heap[0] = last;
    posInHeap[last] = 0;
    let pos = 0;
    const len = heap.length;
    while (true) {
      const left = (pos << 1) + 1;
      const right = left + 1;
      let best = pos;
      if (left < len && isBetterNode(heap[left], heap[best], fScore, hScore)) best = left;
      if (right < len && isBetterNode(heap[right], heap[best], fScore, hScore)) best = right;
      if (best === pos) break;
      const tmp = heap[pos];
      heap[pos] = heap[best];
      posInHeap[heap[pos]] = pos;
      heap[best] = tmp;
      posInHeap[tmp] = best;
      pos = best;
    }
  }
  return top;
}

/**
 * 在 84×58 大地图上计算从 startPos 到 goalPos 的确定性 4 邻接最短路径。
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
  const posInHeap = new Int32Array(TOTAL);
  const closed = new Uint8Array(TOTAL);

  gScore.fill(Infinity);
  fScore.fill(Infinity);
  parent.fill(-1);
  posInHeap.fill(-1);

  gScore[startIdx] = 0;
  hScore[startIdx] = Math.abs(gx - sx) + Math.abs(gy - sy);
  fScore[startIdx] = hScore[startIdx];

  const open = [];
  heapPush(open, posInHeap, startIdx, fScore, hScore);

  while (open.length > 0) {
    const current = heapPop(open, posInHeap, fScore, hScore);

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
        if (posInHeap[nIdx] === -1) {
          heapPush(open, posInHeap, nIdx, fScore, hScore);
        } else {
          heapSiftUp(open, posInHeap, nIdx, fScore, hScore);
        }
      }
    }
  }

  return null;
}

export function hasPath(state, startPos, goalPos, options = {}) {
  return Array.isArray(findPath(state, startPos, goalPos, options));
}

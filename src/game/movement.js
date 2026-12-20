// v3.0 开局走位、点击地面寻路、AI 室友抢房上床与房门锁定。

import {
  CONFIG,
  FLOORPLAN,
  ROOMS,
  TILE_TYPES,
  getFloorTile,
  getRoom,
  getRoomAtWorld,
  getRoomFloorMeta,
  isNearRoomBed,
} from '../content/index.js';
import { getBuildingLabel, getSpecialFacilityDef, isSpecialFacilityType } from '../content/index.js';
import { getInternals, roommateRandom } from './internals.js';
import { pushEvent, pushFx } from './fx.js';
import { doorInfo } from './geometry.js';
import { buildStarterBuilding } from './build.js';
import { initRoommateRoom } from './roommates.js';
import { ensurePlayable, refreshPlayerDoorMaxHp } from './economy.js';
import { recomputeReactions } from './reactions.js';
import { findPath, isTileWalkable } from './pathfinding.js';

const PLAYER_COLLIDER_RADIUS = 0.22;

function clampUnit(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(-1, Math.min(1, num));
}

function canStandAt(state, x, y, options) {
  const r = PLAYER_COLLIDER_RADIUS;
  return (
    isTileWalkable(state, x - r, y - r, options) &&
    isTileWalkable(state, x + r, y - r, options) &&
    isTileWalkable(state, x - r, y + r, options) &&
    isTileWalkable(state, x + r, y + r, options)
  );
}

export function createRoomStates(playerRoomId, autoBed, initialPlayerDoorMaxHp) {
  const rooms = {};
  for (const room of ROOMS) {
    const isPlayerRoom = Boolean(autoBed && playerRoomId && room.id === playerRoomId);
    rooms[room.id] = {
      roomId: room.id,
      locked: isPlayerRoom,
      breached: false,
      ownerType: isPlayerRoom ? 'player' : 'none',
      ownerId: isPlayerRoom ? 'player' : null,
      doorHp: isPlayerRoom ? initialPlayerDoorMaxHp : initialPlayerDoorMaxHp,
      doorMaxHp: isPlayerRoom ? initialPlayerDoorMaxHp : initialPlayerDoorMaxHp,
    };
  }
  return rooms;
}

export function syncRoomStateDoor(state, roomId, doorHp, doorMaxHp) {
  if (!state || !state.rooms || !roomId || !state.rooms[roomId]) return;
  const entry = state.rooms[roomId];
  entry.doorHp = Math.max(0, Number(doorHp) || 0);
  entry.doorMaxHp = Math.max(1, Number(doorMaxHp) || entry.doorMaxHp || 1);
  if (entry.doorHp <= 0 && entry.locked) {
    entry.breached = true;
  }
}

export function moveEntityAlongPath(state, entity, speed, dt, options = {}) {
  if (!entity || !entity.pos || !Array.isArray(entity.path) || entity.path.length === 0) {
    return 'idle';
  }
  let left = Math.max(0, Number(dt) || 0);
  const moveSpeed = Math.max(0.1, Number(speed) || 1);

  while (left > 1e-9 && entity.path.length > 0) {
    const next = entity.path[0];
    if (options.validateTile && !options.validateTile(next)) {
      return 'blocked';
    }
    const dx = next.x - entity.pos.x;
    const dy = next.y - entity.pos.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= 1e-6) {
      entity.pos.x = next.x;
      entity.pos.y = next.y;
      entity.path.shift();
      continue;
    }
    entity.facing = { x: dx / dist, y: dy / dist };
    const step = moveSpeed * left;
    if (step >= dist) {
      entity.pos.x = next.x;
      entity.pos.y = next.y;
      entity.path.shift();
      left -= dist / moveSpeed;
    } else {
      entity.pos.x += (dx / dist) * step;
      entity.pos.y += (dy / dist) * step;
      left = 0;
    }
  }

  return entity.path.length === 0 ? 'arrived' : 'moving';
}

export function setPlayerMoveInput(state, dx, dy) {
  const playable = ensurePlayable(state);
  if (!playable.ok) return playable;
  if (!state.player || state.player.inBed) {
    return { ok: false, error: '已经躺在床上，无法移动' };
  }
  const ix = clampUnit(dx);
  const iy = clampUnit(dy);
  state.player.moveInput = { x: ix, y: iy };
  if (Math.hypot(ix, iy) > 1e-6) {
    state.player.path = [];
    state.player.moveTarget = null;
    state.player.targetBedRoomId = null;
  }
  return { ok: true, moveInput: state.player.moveInput };
}

export function setPlayerMoveTarget(state, worldPos) {
  const playable = ensurePlayable(state);
  if (!playable.ok) return playable;
  if (!state.player || state.player.inBed) {
    return { ok: false, error: '已经躺在床上，无法移动' };
  }
  if (!worldPos || !Number.isFinite(Number(worldPos.x)) || !Number.isFinite(Number(worldPos.y))) {
    return { ok: false, error: '请选择有效的目标位置' };
  }
  const goal = {
    x: Math.round(Number(worldPos.x)),
    y: Math.round(Number(worldPos.y)),
  };
  const opts = { role: 'player', actorId: 'player', allowUnwalkableStart: true };
  const path = findPath(state, state.player.pos, goal, opts);
  if (!path) {
    return { ok: false, error: '该位置无法到达' };
  }
  const goalTile = getFloorTile(goal.x, goal.y);
  const targetRoomState = goalTile.roomId ? state.rooms?.[goalTile.roomId] : null;
  const isBedClick = goalTile.type === TILE_TYPES.BED && targetRoomState && !targetRoomState.locked;
  let finalGoal = goal;
  let finalPath = path;
  if (isBedClick) {
    const meta = getRoomFloorMeta(goalTile.roomId);
    if (meta && meta.bedAccessWorld) {
      const accessPath = findPath(state, state.player.pos, meta.bedAccessWorld, opts);
      if (accessPath) {
        finalGoal = { ...meta.bedAccessWorld };
        finalPath = accessPath;
      }
    }
  }
  state.player.moveInput = { x: 0, y: 0 };
  state.player.moveTarget = finalGoal;
  state.player.path = finalPath.slice(1);
  state.player.targetBedRoomId = isBedClick ? goalTile.roomId : null;

  return {
    ok: true,
    target: finalGoal,
    path: state.player.path.map((p) => ({ ...p })),
    targetBedRoomId: state.player.targetBedRoomId,
  };
}

export function canBoardBed(state, preferredRoomId = null) {
  if (!state || !state.player) {
    return { canBoard: false, roomId: null, reason: '状态未初始化' };
  }
  if (state.player.inBed) {
    return { canBoard: false, roomId: state.player.roomId, reason: '已经躺在床上' };
  }
  const insideRoomId = getRoomAtWorld(state.player.pos);
  const candidateRoomId = preferredRoomId || insideRoomId;
  if (!candidateRoomId) {
    return { canBoard: false, roomId: null, reason: '请先走进一间空宿舍' };
  }
  if (insideRoomId !== candidateRoomId) {
    return { canBoard: false, roomId: candidateRoomId, reason: '请先进入房间门内' };
  }
  const roomState = state.rooms?.[candidateRoomId];
  if (!roomState || roomState.locked) {
    return { canBoard: false, roomId: candidateRoomId, reason: '这间宿舍已经锁门了' };
  }
  if (!isNearRoomBed(candidateRoomId, state.player.pos, CONFIG.boarding.bedInteractRadius)) {
    return { canBoard: false, roomId: candidateRoomId, reason: '需要再靠近冷凝床一些' };
  }
  return { canBoard: true, roomId: candidateRoomId, reason: null };
}

export function assignRoommateTargets(state) {
  if (!state || !Array.isArray(state.roommates)) return;

  const taken = new Set();
  for (const room of ROOMS) {
    if (state.rooms?.[room.id]?.locked) taken.add(room.id);
  }
  for (const roommate of state.roommates) {
    if (!roommate.alive || roommate.inBed) continue;
    if (roommate.targetRoomId && !taken.has(roommate.targetRoomId)) {
      taken.add(roommate.targetRoomId);
    } else if (roommate.targetRoomId && taken.has(roommate.targetRoomId)) {
      roommate.targetRoomId = null;
      roommate.path = [];
    }
  }

  for (const roommate of state.roommates) {
    if (!roommate.alive || roommate.inBed) continue;
    if (roommate.targetRoomId) {
      if (!Array.isArray(roommate.path) || roommate.path.length === 0) {
        const meta = getRoomFloorMeta(roommate.targetRoomId);
        if (meta) {
          const path = findPath(state, roommate.pos, meta.bedAccessWorld, {
            role: 'roommate',
            actorId: roommate.id,
            allowUnwalkableStart: true,
          });
          roommate.path = path ? path.slice(1) : [];
        }
      }
      continue;
    }

    // 人机队友进房完全纯随机：从所有尚未被锁定/预约且当前可达的空房中洗牌抽选
    const available = ROOMS.filter((room) => !taken.has(room.id));
    for (let i = available.length - 1; i > 0; i -= 1) {
      const j = Math.floor(roommateRandom(state) * (i + 1)) % (i + 1);
      const tmp = available[i];
      available[i] = available[j];
      available[j] = tmp;
    }

    let pickedRoom = null;
    let pickedPath = null;
    for (const room of available) {
      const meta = getRoomFloorMeta(room.id);
      if (!meta) continue;
      const path = findPath(state, roommate.pos, meta.bedAccessWorld, {
        role: 'roommate',
        actorId: roommate.id,
        allowUnwalkableStart: true,
      });
      if (path) {
        pickedRoom = room;
        pickedPath = path;
        break;
      }
    }

    if (!pickedRoom) continue;
    taken.add(pickedRoom.id);
    roommate.targetRoomId = pickedRoom.id;
    roommate.path = pickedPath ? pickedPath.slice(1) : [];
  }
}

export function boardBed(state, roomId = null) {
  const playable = ensurePlayable(state);
  if (!playable.ok) return playable;
  const check = canBoardBed(state, roomId);
  if (!check.canBoard) {
    return { ok: false, error: check.reason || '当前无法上床' };
  }

  const room = getRoom(check.roomId);
  const meta = getRoomFloorMeta(room.id);
  const door = doorInfo(room);

  state.player.inBed = true;
  state.player.roomId = room.id;
  state.roomId = room.id;
  state.player.currentRoomId = room.id;
  state.player.pos = { x: meta.bedCenterWorld.x, y: meta.bedCenterWorld.y };
  state.player.moveInput = { x: 0, y: 0 };
  state.player.moveTarget = null;
  state.player.path = [];
  state.player.targetBedRoomId = null;
  state.doorTile = door.tile;
  state.doorPoint = door.point;

  if (!state.rooms) state.rooms = createRoomStates(room.id, true, state.player.doorMaxHp);
  const existingStarter = state.rooms[room.id]?.starter || room.starter;
  if (existingStarter) existingStarter.revealed = true;
  state.rooms[room.id] = {
    roomId: room.id,
    locked: true,
    breached: false,
    ownerType: 'player',
    ownerId: 'player',
    doorHp: state.player.doorHp,
    doorMaxHp: state.player.doorMaxHp,
    starter: existingStarter || null,
  };

  let starterBuilding = null;
  if (state.buildings.length === 0) {
    starterBuilding = buildStarterBuilding(room, existingStarter);
    if (starterBuilding) state.buildings.push(starterBuilding);
    const internals = getInternals(state);
    internals.buildingSeq = Math.max(internals.buildingSeq, 1);
  }
  refreshPlayerDoorMaxHp(state, true);
  recomputeReactions(state);

  // 防止已预约或刚进入该房间的 AI 室友继续滞留或抢房
  for (const roommate of state.roommates) {
    if (!roommate.alive || roommate.inBed) continue;
    if (getRoomAtWorld(roommate.pos) === room.id) {
      roommate.pos = { x: meta.doorOutsideWorld.x, y: meta.doorOutsideWorld.y };
    }
    if (roommate.targetRoomId === room.id) {
      roommate.targetRoomId = null;
      roommate.path = [];
    }
  }
  assignRoommateTargets(state);

  // 若有梦魇在玩家上床瞬间也站在该房内，将其推至门外开始攻门
  for (const nightmare of state.activeNightmares) {
    if (!nightmare || nightmare.state === 'dead') continue;
    if (getRoomAtWorld(nightmare.pos) === room.id) {
      nightmare.pos = { x: meta.doorOutsideWorld.x, y: meta.doorOutsideWorld.y };
      nightmare.targetRoomId = room.id;
      nightmare.targetType = 'room';
      nightmare.state = 'attack';
      nightmare.path = [];
      nightmare.attackTimer = Math.max(0.4, nightmare.attackInterval * 0.6);
    }
  }

  const starterLabel = starterBuilding ? getBuildingLabel(starterBuilding) : '无';
  const specialDef = starterBuilding && isSpecialFacilityType(starterBuilding.type)
    ? getSpecialFacilityDef(starterBuilding.type)
    : null;
  const starterTag = specialDef ? `【${specialDef.rarityLabel}】` : '';
  pushEvent(state, `你躺上了 ${room.number}「${room.name}」的冷凝床，随机揭晓：${starterTag}${starterLabel}！`, 'build');
  pushFx(state, {
    kind: 'text',
    space: 'tile',
    x: room.bed.x,
    y: room.bed.y,
    text: starterBuilding ? `${starterTag}${starterLabel}` : '已上床',
    color: specialDef ? specialDef.accent : '#7ed9a7',
    ttl: 1.8,
  });

  return { ok: true, roomId: room.id };
}

function movePlayerByInput(state, dt) {
  const input = state.player.moveInput || { x: 0, y: 0 };
  const len = Math.hypot(input.x, input.y);
  if (len <= 1e-6) return;

  const nx = input.x / len;
  const ny = input.y / len;
  state.player.facing = { x: nx, y: ny };
  const speed = state.player.speed || CONFIG.boarding.playerSpeed;
  const stepDist = speed * dt;
  const opts = { role: 'player', actorId: 'player' };

  if (Math.abs(nx) > 1e-6) {
    const nextX = state.player.pos.x + nx * stepDist;
    if (canStandAt(state, nextX, state.player.pos.y, opts)) {
      state.player.pos.x = nextX;
    } else if (Math.abs(ny) < 0.35) {
      const alignedY = Math.round(state.player.pos.y);
      if (
        Math.abs(state.player.pos.y - alignedY) <= 0.45 &&
        canStandAt(state, nextX, alignedY, opts)
      ) {
        const diffY = alignedY - state.player.pos.y;
        const nudge = Math.sign(diffY) * Math.min(Math.abs(diffY), stepDist);
        if (canStandAt(state, state.player.pos.x, state.player.pos.y + nudge, opts)) {
          state.player.pos.y += nudge;
        }
      }
    }
  }

  if (Math.abs(ny) > 1e-6) {
    const nextY = state.player.pos.y + ny * stepDist;
    if (canStandAt(state, state.player.pos.x, nextY, opts)) {
      state.player.pos.y = nextY;
    } else if (Math.abs(nx) < 0.35) {
      const alignedX = Math.round(state.player.pos.x);
      if (
        Math.abs(state.player.pos.x - alignedX) <= 0.45 &&
        canStandAt(state, alignedX, nextY, opts)
      ) {
        const diffX = alignedX - state.player.pos.x;
        const nudge = Math.sign(diffX) * Math.min(Math.abs(diffX), stepDist);
        if (canStandAt(state, state.player.pos.x + nudge, state.player.pos.y, opts)) {
          state.player.pos.x += nudge;
        }
      }
    }
  }
}

function lockRoommateIntoBed(state, roommate, roomId) {
  const room = getRoom(roomId);
  const meta = getRoomFloorMeta(room.id);
  roommate.inBed = true;
  roommate.roomId = room.id;
  roommate.targetRoomId = room.id;
  roommate.pos = { x: meta.bedCenterWorld.x, y: meta.bedCenterWorld.y };
  roommate.path = [];
  initRoommateRoom(state, roommate, room.id);
  if (state.rooms) {
    const existingStarter = state.rooms[room.id]?.starter || null;
    if (existingStarter) existingStarter.revealed = true;
    state.rooms[room.id] = {
      roomId: room.id,
      locked: true,
      breached: false,
      ownerType: 'roommate',
      ownerId: roommate.id,
      doorHp: roommate.doorHp,
      doorMaxHp: roommate.maxDoorHp,
      starter: existingStarter,
    };
  }
  // 若玩家正站在刚被 AI 锁住的房间（含门中门外室）或正在自动寻路前往该房，将其移出门外并清路径防困死
  if (state.player && !state.player.inBed) {
    const playerInThisRoom = getRoomAtWorld(state.player.pos) === room.id;
    const targetBlocked = state.player.targetBedRoomId === room.id
      || (room.childRoomId && state.player.targetBedRoomId === room.childRoomId && getRoomAtWorld(state.player.pos) !== room.childRoomId);
    if (playerInThisRoom) {
      state.player.pos = { x: meta.doorOutsideWorld.x, y: meta.doorOutsideWorld.y };
      state.player.currentRoomId = getRoomAtWorld(state.player.pos);
    }
    if (playerInThisRoom || targetBlocked) {
      state.player.path = [];
      state.player.moveTarget = null;
      state.player.targetBedRoomId = null;
    }
  }
  // 其他尚未上床且恰好路过本室（尤其是门中门外室）的 AI 室友也移出门外重选空房
  let needReassign = false;
  for (const other of state.roommates || []) {
    if (!other || other === roommate || !other.alive || other.inBed) continue;
    if (getRoomAtWorld(other.pos) === room.id) {
      other.pos = { x: meta.doorOutsideWorld.x, y: meta.doorOutsideWorld.y };
      other.targetRoomId = null;
      other.path = [];
      needReassign = true;
    } else if (other.targetRoomId === room.id || (room.childRoomId && other.targetRoomId === room.childRoomId && getRoomAtWorld(other.pos) !== room.childRoomId)) {
      other.targetRoomId = null;
      other.path = [];
      needReassign = true;
    }
  }
  if (needReassign) assignRoommateTargets(state);
  pushEvent(state, `舍友 ${roommate.name} 进驻 ${room.number}「${room.name}」并锁上了门。`, 'info');
}

function tickPlayerMovement(state, dt) {
  if (!state.player || state.player.inBed) return;
  const input = state.player.moveInput || { x: 0, y: 0 };
  if (Math.hypot(input.x, input.y) > 1e-6) {
    movePlayerByInput(state, dt);
  } else if (Array.isArray(state.player.path) && state.player.path.length > 0) {
    const opts = { role: 'player', actorId: 'player' };
    const status = moveEntityAlongPath(
      state,
      state.player,
      state.player.speed || CONFIG.boarding.playerSpeed,
      dt,
      {
        validateTile: (tile) => isTileWalkable(state, tile.x, tile.y, opts),
      },
    );
    if (status === 'blocked') {
      state.player.path = [];
      state.player.moveTarget = null;
      state.player.targetBedRoomId = null;
    }
  }

  state.player.currentRoomId = getRoomAtWorld(state.player.pos);

  if (state.player.targetBedRoomId) {
    const targetRoomState = state.rooms?.[state.player.targetBedRoomId];
    if (!targetRoomState || targetRoomState.locked) {
      state.player.path = [];
      state.player.moveTarget = null;
      state.player.targetBedRoomId = null;
    } else if (canBoardBed(state, state.player.targetBedRoomId).canBoard) {
      boardBed(state, state.player.targetBedRoomId);
    }
  }
}

function tickRoommateMovement(state, dt) {
  if (!Array.isArray(state.roommates) || state.roommates.length === 0) return;

  let needsReassign = false;
  for (const roommate of state.roommates) {
    if (!roommate.alive || roommate.inBed) continue;
    if (!roommate.targetRoomId || state.rooms?.[roommate.targetRoomId]?.locked) {
      roommate.targetRoomId = null;
      roommate.path = [];
      needsReassign = true;
    }
  }
  if (needsReassign) assignRoommateTargets(state);

  for (const roommate of state.roommates) {
    if (!roommate.alive || roommate.inBed || !roommate.targetRoomId) continue;
    const targetRoomState = state.rooms?.[roommate.targetRoomId];
    if (!targetRoomState || targetRoomState.locked) {
      roommate.targetRoomId = null;
      roommate.path = [];
      assignRoommateTargets(state);
      continue;
    }

    const opts = { role: 'roommate', actorId: roommate.id };
    const status = moveEntityAlongPath(
      state,
      roommate,
      CONFIG.boarding.roommateSpeed,
      dt,
      {
        validateTile: (tile) => isTileWalkable(state, tile.x, tile.y, opts),
      },
    );
    if (status === 'blocked') {
      roommate.targetRoomId = null;
      roommate.path = [];
      assignRoommateTargets(state);
      continue;
    }

    const insideRoomId = getRoomAtWorld(roommate.pos);
    if (
      insideRoomId === roommate.targetRoomId &&
      isNearRoomBed(roommate.targetRoomId, roommate.pos, CONFIG.boarding.bedInteractRadius)
    ) {
      lockRoommateIntoBed(state, roommate, roommate.targetRoomId);
    }
  }
}

export function tickMovement(state, dt) {
  tickPlayerMovement(state, dt);
  tickRoommateMovement(state, dt);
}

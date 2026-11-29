// AI 舍友：自主经济、建造/升级炮台与床门、反应链与炮台战斗、淘汰节奏。

import {
  CONFIG,
  DIFFICULTIES,
  getBedUpgradeCost,
  getBuildCost,
  getBuildDef,
  getBuildingStats,
  getDeviceStats,
  getDoorUpgradeCost,
  getRoom,
  getUpgradeCost,
  isBuildableTile,
} from '../content/index.js';
import { getInternals, roommateRandom, roommateState } from './internals.js';
import { pushEvent, pushFx } from './fx.js';
import { applyDamageToMinion, applyDamageToNightmare } from './damage.js';
import { syncRoomDoor } from './economy.js';
import { addPressureXp } from './pressure.js';
import { createRoommateRelic } from './social.js';
import {
  collectCombatTargets,
  computeTowerContextsForRoom,
  filterAndSortTargetsForTower,
  fireTowerShot,
  isTowerType,
} from './combat.js';
import { doorInfo, inDoorRangeForRoom, isNear, tileDistance } from './geometry.js';
import { computeReactionPairs } from './reactions.js';

const TRAIT_BUILD_PLANS = {
  economist: {
    targetTurrets: 3,
    doorRatio: 0.75,
    bedFirst: true,
    devices: ['condenser', 'atm', 'analyzer'],
    turrets: ['acid', 'benzene', 'acid'],
  },
  gunner: {
    targetTurrets: 5,
    doorRatio: 0.85,
    bedFirst: false,
    devices: ['accelerator', 'analyzer'],
    turrets: ['acid', 'chlorate', 'benzene', 'acid', 'chlorate'],
  },
  turtle: {
    targetTurrets: 3,
    doorRatio: 1.0,
    bedFirst: false,
    devices: ['neutralizer', 'analyzer', 'condenser'],
    turrets: ['acid', 'acid', 'chlorate'],
  },
  chemist: {
    targetTurrets: 4,
    doorRatio: 0.8,
    bedFirst: false,
    devices: ['analyzer', 'catalyst', 'accelerator'],
    turrets: ['acid', 'chlorate', 'benzene', 'acid'],
  },
  lucky: {
    targetTurrets: 4,
    doorRatio: 0.85,
    bedFirst: false,
    devices: ['atm', 'catalyst', 'analyzer'],
    turrets: ['acid', 'benzene', 'chlorate', 'acid'],
  },
};

export function createRoommateStarterBuilding(room, roommateId) {
  const starter = room && room.starter;
  if (!starter) return null;
  const building = {
    id: `${roommateId}-b-1`,
    type: starter.type,
    level: starter.level || 1,
    tile: { x: starter.tile.x, y: starter.tile.y },
    isStarter: true,
    overheat: 0,
    disabledUntil: 0,
    invested: { dream: 0, reagent: 0 },
  };
  if (starter.type === 'acid') building.stage = starter.stage || 1;
  return building;
}

function getDoorMaxHpForLevel(state, level) {
  const base = CONFIG.door.hp[level] || CONFIG.roommates.baseDoorHp;
  const mult = state?.dailyEffects?.doorHpMult || 1;
  return Math.max(1, Math.round(base * mult));
}

export function initRoommateRoom(state, roommate, roomId) {
  if (!roommate) return;
  const room = getRoom(roomId || roommate.roomId);
  roommate.bedLevel = Math.max(1, Math.floor(Number(roommate.bedLevel) || 1));
  roommate.doorLevel = Math.max(1, Math.floor(Number(roommate.doorLevel) || 1));
  roommate.acidUnlocked = Math.max(1, Math.floor(Number(roommate.acidUnlocked) || 1));
  if (!Number.isFinite(roommate.dream)) roommate.dream = CONFIG.startingDream;
  if (!Number.isFinite(roommate.reagent)) roommate.reagent = CONFIG.startingReagent;
  if (!Array.isArray(roommate.buildings)) roommate.buildings = [];

  const targetMaxHp = getDoorMaxHpForLevel(state, roommate.doorLevel);
  if (!Number.isFinite(roommate.maxDoorHp) || roommate.maxDoorHp < targetMaxHp) {
    roommate.maxDoorHp = targetMaxHp;
  }
  if (!Number.isFinite(roommate.doorHp)) {
    roommate.doorHp = roommate.maxDoorHp;
  }

  if (room && roommate.buildings.length === 0) {
    const starter = createRoommateStarterBuilding(room, roommate.id);
    if (starter) roommate.buildings.push(starter);
  }
}

function canAfford(roommate, cost) {
  if (!cost) return false;
  return (
    (roommate.dream || 0) + 1e-6 >= (cost.dream || 0) &&
    (roommate.reagent || 0) + 1e-6 >= (cost.reagent || 0)
  );
}

function spend(roommate, cost) {
  if (!cost) return;
  roommate.dream = Math.max(0, (roommate.dream || 0) - (cost.dream || 0));
  roommate.reagent = Math.max(0, (roommate.reagent || 0) - (cost.reagent || 0));
}

function freeTiles(room, buildings) {
  const occupied = new Set(
    (buildings || [])
      .filter((b) => b && b.tile)
      .map((b) => `${b.tile.x},${b.tile.y}`),
  );
  const list = [];
  for (let y = 0; y < room.h; y += 1) {
    for (let x = 0; x < room.w; x += 1) {
      const tile = { x, y };
      if (!isBuildableTile(room, tile)) continue;
      if (occupied.has(`${x},${y}`)) continue;
      list.push(tile);
    }
  }
  return list;
}

function getRoommateTowerState(rs, buildingId) {
  if (!rs.towers) rs.towers = new Map();
  let entry = rs.towers.get(buildingId);
  if (!entry) {
    entry = {
      cooldown: 0,
      shots: 0,
      burstTimer: 0,
      speedDebuffUntil: 0,
      speedDebuffPct: 0,
    };
    rs.towers.set(buildingId, entry);
  }
  return entry;
}

function pickTileForType(room, buildings, type, opts = {}) {
  const tiles = freeTiles(room, buildings);
  if (tiles.length === 0) return null;
  const doorPt = doorInfo(room).point;
  const towers = buildings.filter((b) => isTowerType(b.type));
  const buffers = buildings.filter(
    (b) => b.type === 'catalyst' || b.type === 'accelerator' || b.type === 'atm',
  );

  if (isTowerType(type)) {
    const sample = type === 'acid'
      ? { type, stage: opts.stage || 1, level: 1 }
      : { type, level: 1 };
    const range = Number(getBuildingStats(sample)?.range) || 3.3;
    const inRangeTiles = tiles.filter((t) => tileDistance(t, doorPt) <= range + 1e-9);
    const pool = inRangeTiles.length > 0 ? inRangeTiles : tiles;
    pool.sort((a, b) => {
      const adjA = buffers.filter((d) => isNear(null, { tile: a }, d)).length;
      const adjB = buffers.filter((d) => isNear(null, { tile: b }, d)).length;
      if (adjA !== adjB) return adjB - adjA;
      return tileDistance(a, doorPt) - tileDistance(b, doorPt);
    });
    return pool[0];
  }

  if (type === 'neutralizer') {
    tiles.sort((a, b) => tileDistance(a, doorPt) - tileDistance(b, doorPt));
    return tiles[0];
  }

  if (type === 'catalyst' || type === 'accelerator' || type === 'atm') {
    tiles.sort((a, b) => {
      const adjA = towers.filter((t) => isNear(null, { tile: a }, t)).length;
      const adjB = towers.filter((t) => isNear(null, { tile: b }, t)).length;
      if (adjA !== adjB) return adjB - adjA;
      return tileDistance(a, doorPt) - tileDistance(b, doorPt);
    });
    return tiles[0];
  }

  // analyzer / condenser / vent：优先放在远离房门的格子，给前排炮台留位
  tiles.sort((a, b) => tileDistance(b, doorPt) - tileDistance(a, doorPt));
  return tiles[0];
}

function placeRoommateBuilding(roommate, rs, room, type, opts = {}) {
  const def = getBuildDef(type);
  if (!def) return false;
  if (def.maxCount) {
    const count = roommate.buildings.filter((b) => b.type === type).length;
    if (count >= def.maxCount) return false;
  }
  const stage = type === 'acid' ? Math.min(roommate.acidUnlocked || 1, opts.stage || 1) : undefined;
  const cost = getBuildCost(type, { stage });
  if (!canAfford(roommate, cost)) return false;
  const tile = pickTileForType(room, roommate.buildings, type, { stage });
  if (!tile) return false;

  spend(roommate, cost);
  rs.buildingSeq = (rs.buildingSeq || roommate.buildings.length || 1) + 1;
  const building = {
    id: `${roommate.id}-b-${rs.buildingSeq}`,
    type,
    level: 1,
    tile: { x: tile.x, y: tile.y },
    isStarter: false,
    overheat: 0,
    disabledUntil: 0,
    invested: { dream: cost.dream || 0, reagent: cost.reagent || 0 },
  };
  if (type === 'acid') building.stage = stage;
  roommate.buildings.push(building);
  return true;
}

function tryUpgradeRoommateBuilding(roommate, building) {
  if (!building) return false;
  const cost = getUpgradeCost(building);
  if (!cost) return false;
  if (!canAfford(roommate, cost)) return false;
  spend(roommate, cost);
  if (building.type === 'acid' && cost.kind === 'evolve') {
    building.stage = cost.nextStage;
    building.level = 1;
    roommate.acidUnlocked = Math.max(roommate.acidUnlocked || 1, cost.nextStage);
  } else {
    building.level = cost.nextLevel || (building.level + 1);
  }
  return true;
}

function tryRepairDoor(state, roommate, underAttack) {
  const ratio = underAttack ? 0.68 : 0.45;
  if (roommate.doorHp >= roommate.maxDoorHp * ratio) return false;
  const missing = Math.max(0, roommate.maxDoorHp - roommate.doorHp);
  if (missing <= 1) return false;
  const cost = Math.max(CONFIG.repair.minCost, Math.ceil(missing * CONFIG.repair.costPerHp));
  if ((roommate.dream || 0) < cost) return false;
  roommate.dream -= cost;
  roommate.doorHp = roommate.maxDoorHp;
  syncRoomDoor(state, roommate.roomId, roommate.doorHp, roommate.maxDoorHp);
  return true;
}

function tryUpgradeDoor(state, roommate) {
  const cost = getDoorUpgradeCost(roommate.doorLevel || 1);
  if (!cost || !canAfford(roommate, cost)) return false;
  spend(roommate, cost);
  roommate.doorLevel = cost.nextLevel;
  roommate.maxDoorHp = getDoorMaxHpForLevel(state, roommate.doorLevel);
  roommate.doorHp = roommate.maxDoorHp;
  syncRoomDoor(state, roommate.roomId, roommate.doorHp, roommate.maxDoorHp);
  return true;
}

function tryUpgradeBed(roommate) {
  const nextLevel = (roommate.bedLevel || 1) + 1;
  const gate = CONFIG.bed.doorGate[nextLevel];
  if (gate && (roommate.doorLevel || 1) < gate) return false;
  const cost = getBedUpgradeCost(roommate.bedLevel || 1);
  if (!cost || !canAfford(roommate, cost)) return false;
  spend(roommate, cost);
  roommate.bedLevel = cost.nextLevel;
  return true;
}

function tickRoommateEconomy(state, roommate, dt) {
  const diff = DIFFICULTIES[state.difficulty] || DIFFICULTIES.normal;
  const econMult =
    (diff.economyMult || 1) *
    (state.dailyEffects?.economyMult || 1) *
    CONFIG.roommates.economyMult;

  let dreamPerSec = CONFIG.bed.income[roommate.bedLevel] || 0;
  let reagentPerSec = 0;
  for (const building of roommate.buildings) {
    if (!building || building.disabledUntil > state.now) continue;
    if (building.type === 'condenser') {
      dreamPerSec += getDeviceStats('condenser', building.level).dreamPerSec || 0;
    } else if (building.type === 'analyzer') {
      reagentPerSec += getDeviceStats('analyzer', building.level).reagentPerSec || 0;
    }
  }
  roommate.dream = (roommate.dream || 0) + dreamPerSec * econMult * dt;
  roommate.reagent = (roommate.reagent || 0) + reagentPerSec * econMult * dt;
}

function tickRoommateAI(state, roommate, rs, dt) {
  rs.aiTimer = (rs.aiTimer ?? 0) - dt;
  if (rs.aiTimer > 0) return;
  const minInt = CONFIG.roommates.decisionIntervalMin || 1.2;
  const maxInt = CONFIG.roommates.decisionIntervalMax || 2.0;
  rs.aiTimer = minInt + roommateRandom(state) * Math.max(0.1, maxInt - minInt);

  const room = getRoom(roommate.roomId);
  if (!room) return;
  const plan = TRAIT_BUILD_PLANS[roommate.trait] || TRAIT_BUILD_PLANS.economist;
  const underAttack = (state.activeNightmares || []).some(
    (n) => n && n.state === 'attack' && n.targetRoomId === roommate.roomId,
  );

  // 1. 门残血优先修门
  if (tryRepairDoor(state, roommate, underAttack)) return;

  // 2. 遭强攻时优先升门
  if (underAttack && roommate.doorHp < roommate.maxDoorHp * 0.75) {
    if (tryUpgradeDoor(state, roommate)) return;
  }

  const towers = roommate.buildings.filter((b) => isTowerType(b.type));
  const turretsInDoorRange = towers.filter((b) => inDoorRangeForRoom(room.id, b));

  // 3. 保底建出第一座有效防守炮台（尤其是 302/303/304/306 这类起始非炮台宿舍）
  if (turretsInDoorRange.length === 0) {
    const stage = canAfford(roommate, getBuildCost('acid', { stage: roommate.acidUnlocked }))
      ? roommate.acidUnlocked
      : 1;
    if (placeRoommateBuilding(roommate, rs, room, 'acid', { stage })) return;
  }

  // 4. 卡床门禁或门等级明显落后时升门（缺梦能时存钱不乱花，缺试剂则允许继续补层析仪）
  const nextBedGate = CONFIG.bed.doorGate[(roommate.bedLevel || 1) + 1];
  const desiredDoorLevel = Math.max(
    nextBedGate || 1,
    Math.min(CONFIG.door.maxLevel, Math.ceil((roommate.bedLevel || 1) * plan.doorRatio)),
  );
  if ((roommate.doorLevel || 1) < desiredDoorLevel) {
    if (tryUpgradeDoor(state, roommate)) return;
    const doorCost = getDoorUpgradeCost(roommate.doorLevel || 1);
    if (doorCost && (roommate.reagent || 0) >= (doorCost.reagent || 0)) {
      return;
    }
  }

  // 5. 前期稳健发育：经济流先拉床，非经济流在至少 1 塔后也稳步升床（缺梦能时适当攒钱）
  if (
    (roommate.bedLevel || 1) < CONFIG.bed.maxLevel &&
    (plan.bedFirst || (roommate.bedLevel || 1) < 3 || towers.length >= 2)
  ) {
    if (tryUpgradeBed(roommate)) return;
    if ((roommate.bedLevel || 1) < 3 && plan.bedFirst) {
      return;
    }
  }

  // 6. 需要试剂来源：尽早补一台层析仪
  const hasAnalyzer = roommate.buildings.some((b) => b.type === 'analyzer');
  if (!hasAnalyzer && (roommate.bedLevel >= 2 || towers.length >= 2)) {
    if (placeRoommateBuilding(roommate, rs, room, 'analyzer')) return;
  }

  // 7. 补齐炮台与辅助装置（每格只能建 1 个，按性格偏好交替）
  const free = freeTiles(room, roommate.buildings);
  if (free.length > 0) {
    if (towers.length < plan.targetTurrets) {
      const nextTurret =
        roommate.trait === 'lucky' && roommateRandom(state) < 0.35
          ? (roommateRandom(state) < 0.5 ? 'chlorate' : 'benzene')
          : (plan.turrets[towers.length % plan.turrets.length] || 'acid');
      if (
        placeRoommateBuilding(roommate, rs, room, nextTurret, {
          stage: roommate.acidUnlocked || 1,
        })
      ) {
        return;
      }
      if (nextTurret !== 'acid' && placeRoommateBuilding(roommate, rs, room, 'acid', { stage: 1 })) {
        return;
      }
    }

    for (const devType of plan.devices) {
      if (!roommate.buildings.some((b) => b.type === devType)) {
        if (placeRoommateBuilding(roommate, rs, room, devType)) return;
      }
    }
  }

  // 8. 升级/进阶已有炮台与关键设施
  const upgradables = roommate.buildings
    .filter((b) => Boolean(getUpgradeCost(b)))
    .sort((a, b) => {
      const towerScore = (isTowerType(b.type) ? 1 : 0) - (isTowerType(a.type) ? 1 : 0);
      if (towerScore !== 0) return towerScore;
      return (a.level || 1) - (b.level || 1);
    });
  for (const b of upgradables) {
    if (tryUpgradeRoommateBuilding(roommate, b)) return;
  }

  // 9. 剩余资源继续升床或升门
  if (tryUpgradeBed(roommate)) return;
  tryUpgradeDoor(state, roommate);
}

function updateRoommateDerivedStats(roommate, rs) {
  let turretDps = 0;
  let towerCount = 0;
  for (const building of roommate.buildings) {
    if (!isTowerType(building.type)) continue;
    towerCount += 1;
    const stats = getBuildingStats(building);
    if (!stats) continue;
    const interval = Math.max(0.25, stats.interval || 1);
    turretDps += ((stats.damage || 0) / interval) * CONFIG.roommates.damageMult;
  }
  const offenseBonus = Number(rs.offenseBonus) || 0;
  roommate.offense = Math.round((Math.max(CONFIG.roommates.baseOffense, turretDps) + offenseBonus) * 10) / 10;
  const rawThreat = 0.45 + (roommate.bedLevel || 1) * 0.04 + towerCount * 0.04;
  roommate.threat = Math.round(Math.min(0.85, rawThreat) * 100) / 100;
}

function tickRoommateCombat(state, roommate, rs, allTargets, dt) {
  const room = getRoom(roommate.roomId);
  if (!room) return;
  const doorPt = doorInfo(room).point;
  const pairs = computeReactionPairs(roommate.buildings, doorPt);
  const reactionIds = new Set(pairs.map((p) => p.id));
  const contexts = computeTowerContextsForRoom(roommate.roomId, roommate.buildings, {
    quench: reactionIds.has('electromagnetic_quench'),
    catalytic: reactionIds.has('catalytic_oxidation'),
    detonation: reactionIds.has('detonation_oxidation'),
    aromatic: reactionIds.has('aromatic_resonance'),
  });

  let firedTowerCount = 0;
  const atmOptions = {
    buildings: roommate.buildings,
    atmMap: rs.atm || (rs.atm = new Map()),
    onGain: (gain) => {
      roommate.dream = (roommate.dream || 0) + gain;
    },
  };
  const bonusPerShot = Number(rs.offenseBonus) || 0;

  for (const building of roommate.buildings) {
    const context = contexts.get(building.id);
    if (!context) continue;
    firedTowerCount += 1;
    const tower = getRoommateTowerState(rs, building.id);

    if (building.overheat > 0) {
      building.overheat = Math.max(0, building.overheat - dt);
      tower.shots = 0;
      continue;
    }
    if (building.disabledUntil > state.now) continue;

    tower.cooldown = Math.max(0, tower.cooldown - dt * context.speedMult);
    const towerTargets = filterAndSortTargetsForTower(
      roommate.roomId,
      building,
      context.stats.range,
      allTargets,
    );
    if (towerTargets.length === 0) {
      tower.cooldown = 0;
      continue;
    }
    if (tower.cooldown > 0) continue;
    const interval = Math.max(0.15, context.stats.interval || 1);
    tower.cooldown = interval;
    fireTowerShot(state, building, context, tower, towerTargets, {
      damageScale: CONFIG.roommates.damageMult,
      flatBonus: bonusPerShot * interval,
      silent: true,
      suppressEvents: true,
      atmOptions,
    });
  }

  // 保底自卫反击：仅当该宿舍暂无炮台时保留原低频反击，确保刚上床或未建塔前不会零还手
  if (firedTowerCount === 0) {
    rs.timer -= dt;
    if (rs.timer <= 0) {
      rs.timer = CONFIG.roommates.damageTickInterval;
      const target = state.activeNightmares.find(
        (nightmare) =>
          nightmare.state === 'attack' && nightmare.targetRoomId === roommate.roomId,
      );
      if (target) applyDamageToNightmare(state, target, roommate.offense, 'physical', { silent: true });
      const minion = state.minions.find(
        (m) => m.alive && m.targetRoomId === roommate.roomId,
      );
      if (minion) applyDamageToMinion(state, minion, roommate.offense * 1.5, { silent: true });
    }
  }
}

export function tickRoommates(state, dt) {
  if (!state || !Array.isArray(state.roommates) || !state.roommates.length) return;
  const internals = getInternals(state);
  const isNight = state.phase === 'night';
  const allTargets = isNight ? collectCombatTargets(state) : [];

  for (let i = 0; i < state.roommates.length; i += 1) {
    const roommate = state.roommates[i];
    if (!roommate.alive || !roommate.inBed || !roommate.roomId) continue;

    // 门已归零时优先结算淘汰判定（防止门被击破后同帧被 AI 修满复活）
    if (isNight && roommate.doorHp <= 0) {
      const allowed =
        state.nightElapsed >= CONFIG.roommates.firstEliminationMinTime &&
        state.now - internals.lastEliminationAt >= CONFIG.roommates.eliminationCooldown;
      if (!allowed) {
        roommate.doorHp = 1;
        syncRoomDoor(state, roommate.roomId, roommate.doorHp, roommate.maxDoorHp);
        continue;
      }
      const deadRoomId = roommate.roomId;
      internals.lastEliminationAt = state.now;
      roommate.alive = false;
      roommate.doorHp = 0;
      if (state.rooms && deadRoomId && state.rooms[deadRoomId]) {
        state.rooms[deadRoomId].locked = false;
        state.rooms[deadRoomId].breached = true;
        state.rooms[deadRoomId].ownerType = 'none';
        state.rooms[deadRoomId].ownerId = null;
        state.rooms[deadRoomId].doorHp = 0;
      }
      addPressureXp(state, CONFIG.nightmare.xpPerElimination);
      pushEvent(state, `舍友 ${roommate.name} 的房门被拖走了……`, 'elimination');
      pushFx(state, {
        kind: 'skill',
        space: 'screen',
        x: 0,
        y: 0,
        text: `${roommate.name} 被淘汰`,
        color: roommate.color,
        ttl: 2,
      });
      createRoommateRelic(state, roommate);
      for (const nightmare of state.activeNightmares) {
        if (nightmare.targetRoomId === deadRoomId) {
          if (state.player && state.player.inBed && state.player.roomId) {
            nightmare.targetRoomId = state.player.roomId;
            nightmare.targetType = 'room';
            if (nightmare.state !== 'dead' && nightmare.state !== 'retreat') {
              nightmare.state = 'move';
              nightmare.path = [];
            }
          } else {
            nightmare.targetRoomId = null;
            nightmare.targetType = 'player_roaming';
            if (nightmare.state !== 'dead' && nightmare.state !== 'retreat') {
              nightmare.state = 'chase';
              nightmare.path = [];
            }
          }
        }
      }
      continue;
    }

    const rs = roommateState(state, roommate.id);
    if (!rs.staggered) {
      rs.staggered = true;
      rs.aiTimer = 0.25 + i * 0.22;
    }

    initRoommateRoom(state, roommate, roommate.roomId);
    tickRoommateEconomy(state, roommate, dt);
    tickRoommateAI(state, roommate, rs, dt);
    updateRoommateDerivedStats(roommate, rs);
    syncRoomDoor(state, roommate.roomId, roommate.doorHp, roommate.maxDoorHp);

    if (!isNight) continue;

    tickRoommateCombat(state, roommate, rs, allTargets, dt);
  }
}

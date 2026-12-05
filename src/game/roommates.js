// AI 舍友（高智商版）：
// 自主经济（床位 + 梦晶矿机 + 层析仪 + 取款机）、弱点反制建塔、反应链拼装、受击应急防线、升级进阶与全设备运行。

import {
  CONFIG,
  DIFFICULTIES,
  getBedUpgradeCost,
  getBuildCost,
  getBuildDef,
  getBuildingStats,
  getDeviceStats,
  getDoorUpgradeCost,
  getNightmare,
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
import { tickRoomDevices } from './devices.js';
import { doorInfo, inDoorRangeForRoom, isNear, tileDistance } from './geometry.js';
import { computeReactionPairs } from './reactions.js';

const TRAIT_BUILD_PLANS = {
  economist: {
    targetTurrets: 6,
    targetMines: 3,
    doorRatio: 0.85,
    devices: ['dream_mine', 'analyzer', 'tesla_coil', 'atm', 'prism_relay', 'repair_bot'],
  },
  gunner: {
    targetTurrets: 8,
    targetMines: 2,
    doorRatio: 0.9,
    devices: ['dream_mine', 'analyzer', 'accelerator', 'prism_relay', 'emp_beacon', 'catalyst'],
  },
  turtle: {
    targetTurrets: 6,
    targetMines: 2,
    doorRatio: 1.0,
    devices: ['dream_mine', 'repair_bot', 'thorns_grid', 'neutralizer', 'analyzer', 'condenser'],
  },
  chemist: {
    targetTurrets: 7,
    targetMines: 2,
    doorRatio: 0.9,
    devices: ['dream_mine', 'analyzer', 'catalyst', 'cryo_turret', 'accelerator', 'vent'],
  },
  lucky: {
    targetTurrets: 7,
    targetMines: 2,
    doorRatio: 0.9,
    devices: ['dream_mine', 'analyzer', 'atm', 'thorns_grid', 'prism_relay', 'catalyst'],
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
      hitCount: 0,
      speedDebuffUntil: 0,
      speedDebuffPct: 0,
    };
    rs.towers.set(buildingId, entry);
  }
  return entry;
}

function reactionAffinity(tile, buildings, type) {
  const fake = { tile };
  let score = 0;
  for (const b of buildings) {
    if (!b || !b.tile || !isNear(null, fake, b)) continue;
    if (type === 'acid' && (b.type === 'catalyst' || b.type === 'cryo_turret' || b.type === 'prism_relay' || b.type === 'accelerator')) score += 4;
    if (type === 'chlorate' && (b.type === 'catalyst' || b.type === 'prism_relay' || b.type === 'accelerator')) score += 4;
    if (type === 'benzene' && (b.type === 'accelerator' || b.type === 'prism_relay')) score += 4;
    if (type === 'cryo_turret' && (b.type === 'acid' || b.type === 'prism_relay' || b.type === 'accelerator')) score += 4;
    if (type === 'tesla_coil' && (b.type === 'dream_mine' || b.type === 'prism_relay' || b.type === 'accelerator')) score += 5;
    if (type === 'dream_mine' && b.type === 'tesla_coil') score += 6;
    if (type === 'catalyst' && (b.type === 'acid' || b.type === 'chlorate')) score += 5;
    if (type === 'accelerator' && (b.type === 'benzene' || b.type === 'condenser' || isTowerType(b.type))) score += 4;
    if (type === 'prism_relay' && (b.type === 'emp_beacon' || isTowerType(b.type))) score += 5;
    if (type === 'emp_beacon' && b.type === 'prism_relay') score += 6;
    if (type === 'repair_bot' && b.type === 'thorns_grid') score += 5;
    if (type === 'thorns_grid' && b.type === 'repair_bot') score += 5;
    if (type === 'atm' && isTowerType(b.type)) score += 5;
    if (type === 'condenser' && (b.type === 'vent' || b.type === 'accelerator')) score += 4;
    if (type === 'vent' && b.type === 'condenser') score += 4;
  }
  return score;
}

function pickTileForType(room, buildings, type, opts = {}) {
  const tiles = freeTiles(room, buildings);
  if (tiles.length === 0) return null;
  const doorPt = doorInfo(room).point;
  const relays = buildings.filter((b) => b.type === 'prism_relay');

  if (isTowerType(type)) {
    const sample = type === 'acid'
      ? { type, stage: opts.stage || 1, level: 1 }
      : { type, level: 1 };
    const baseRange = Number(getBuildingStats(sample)?.range) || 3.8;
    const inRangeTiles = tiles.filter((t) => {
      let extra = 0;
      for (const r of relays) {
        const rs = getDeviceStats('prism_relay', r.level);
        if (tileDistance(t, r.tile) <= Math.max(1.42, rs.range) + 1e-9) extra += rs.rangeBonus || 0;
      }
      return tileDistance(t, doorPt) <= baseRange + extra + 1e-9;
    });
    const pool = inRangeTiles.length > 0 ? inRangeTiles : tiles;
    pool.sort((a, b) => {
      const affA = reactionAffinity(a, buildings, type);
      const affB = reactionAffinity(b, buildings, type);
      if (affA !== affB) return affB - affA;
      return tileDistance(a, doorPt) - tileDistance(b, doorPt);
    });
    return pool[0];
  }

  if (type === 'neutralizer' || type === 'thorns_grid' || type === 'condenser' || type === 'vent' || type === 'emp_beacon') {
    tiles.sort((a, b) => {
      const affA = reactionAffinity(a, buildings, type);
      const affB = reactionAffinity(b, buildings, type);
      const distA = tileDistance(a, doorPt);
      const distB = tileDistance(b, doorPt);
      return (distA - affA * 0.45) - (distB - affB * 0.45);
    });
    return tiles[0];
  }

  if (type === 'catalyst' || type === 'accelerator' || type === 'atm' || type === 'prism_relay' || type === 'repair_bot') {
    tiles.sort((a, b) => {
      const affA = reactionAffinity(a, buildings, type);
      const affB = reactionAffinity(b, buildings, type);
      if (affA !== affB) return affB - affA;
      return tileDistance(a, doorPt) - tileDistance(b, doorPt);
    });
    return tiles[0];
  }

  // dream_mine / analyzer：优先放在离门较远的后排（但若梦晶矿能紧贴现有电弧线圈则优先贴靠）
  tiles.sort((a, b) => {
    const affA = reactionAffinity(a, buildings, type);
    const affB = reactionAffinity(b, buildings, type);
    if (affA !== affB) return affB - affA;
    return tileDistance(b, doorPt) - tileDistance(a, doorPt);
  });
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
  const ratio = underAttack ? 0.62 : 0.45;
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

function getActiveNightmareDef(state) {
  const active = (state.activeNightmares || []).find((n) => n && n.state !== 'dead');
  const id = active ? active.type : state.nightmarePreview?.mainId;
  return id ? getNightmare(id) : null;
}

function pickCounterTowerType(state, roommate, towers) {
  const def = getActiveNightmareDef(state);
  const weak = new Set(def?.weaknesses || []);
  const resist = new Set(def?.resistances || []);
  const hasMine = roommate.buildings.some((b) => b.type === 'dream_mine');
  const hasAcid = towers.some((t) => t.type === 'acid');
  const countOf = (type) => towers.filter((t) => t.type === type).length;

  // 若主魇弱电或已有矿机可凑压电采矿，高度优先电弧线圈
  if ((weak.has('electric') || (hasMine && countOf('tesla_coil') === 0)) && !resist.has('electric')) {
    if (countOf('tesla_coil') < 2) return 'tesla_coil';
  }
  // 若主魇弱冷或已有酸塔可凑冰酸脆裂，优先液氮冻塔
  if ((weak.has('cold') || (hasAcid && countOf('cryo_turret') === 0)) && !resist.has('cold')) {
    if (countOf('cryo_turret') < 2) return 'cryo_turret';
  }
  // 若主魇弱热，优先氯酸钾炮台
  if (weak.has('heat') && !resist.has('heat') && countOf('chlorate') < 2) {
    return 'chlorate';
  }
  // 双魇或控场补充苯炮台
  if (countOf('benzene') === 0 && towers.length >= 2) {
    return 'benzene';
  }
  // 常规按性格倾向与缺口轮转
  const candidates = ['acid', 'cryo_turret', 'tesla_coil', 'chlorate', 'benzene'];
  candidates.sort((a, b) => countOf(a) - countOf(b));
  return candidates[0];
}

function tickRoommateEconomy(state, roommate, dt) {
  const diff = DIFFICULTIES[state.difficulty] || DIFFICULTIES.normal;
  const econMult =
    (diff.economyMult || 1) *
    (state.dailyEffects?.economyMult || 1) *
    CONFIG.roommates.economyMult;

  let dreamPerSec = CONFIG.bed.income[roommate.bedLevel] || 0;
  let reagentPerSec = 0;
  const teslas = roommate.buildings.filter((b) => b && b.type === 'tesla_coil' && b.disabledUntil <= state.now);
  for (const building of roommate.buildings) {
    if (!building || building.disabledUntil > state.now) continue;
    if (building.type === 'condenser') {
      dreamPerSec += getDeviceStats('condenser', building.level).dreamPerSec || 0;
    } else if (building.type === 'dream_mine') {
      let yieldPerSec = getDeviceStats('dream_mine', building.level).dreamPerSec || 0;
      if (teslas.some((t) => isNear(null, building, t))) {
        yieldPerSec *= 1.35;
      }
      dreamPerSec += yieldPerSec;
    } else if (building.type === 'analyzer') {
      reagentPerSec += getDeviceStats('analyzer', building.level).reagentPerSec || 0;
    }
  }
  roommate.dream = (roommate.dream || 0) + dreamPerSec * econMult * dt;
  roommate.reagent = (roommate.reagent || 0) + reagentPerSec * econMult * dt;
}

function executeAiAction(state, roommate, rs, room) {
  const plan = TRAIT_BUILD_PLANS[roommate.trait] || TRAIT_BUILD_PLANS.economist;
  const underAttack = (state.activeNightmares || []).some(
    (n) => n && n.state === 'attack' && n.targetRoomId === roommate.roomId,
  );
  const nightmareDef = getActiveNightmareDef(state);
  const hpPct = roommate.maxDoorHp > 0 ? roommate.doorHp / roommate.maxDoorHp : 1;

  // 0. 受攻危机处理：优先升门满血或修门，再补焊门臂 / 电极网
  if (underAttack && hpPct < 0.78) {
    if (tryUpgradeDoor(state, roommate)) return true;
    if (tryRepairDoor(state, roommate, true)) return true;
    if (!roommate.buildings.some((b) => b.type === 'repair_bot') && placeRoommateBuilding(roommate, rs, room, 'repair_bot')) {
      return true;
    }
    if (!roommate.buildings.some((b) => b.type === 'thorns_grid') && placeRoommateBuilding(roommate, rs, room, 'thorns_grid')) {
      return true;
    }
  } else if (tryRepairDoor(state, roommate, false)) {
    return true;
  }

  const towers = roommate.buildings.filter((b) => isTowerType(b.type));
  const turretsInDoorRange = towers.filter((b) => inDoorRangeForRoom(room.id, b));

  // 1. 保底第 1 座有效炮台
  if (turretsInDoorRange.length === 0) {
    const stage = canAfford(roommate, getBuildCost('acid', { stage: roommate.acidUnlocked }))
      ? roommate.acidUnlocked
      : 1;
    if (placeRoommateBuilding(roommate, rs, room, 'acid', { stage })) return true;
    return false;
  }

  // 2. 经济跃迁：尽早将 1 级床升到 2 级（80 梦能 +2.5/s 性价比远高于第 2 座 1 级炮台）
  if ((roommate.bedLevel || 1) === 1 && !underAttack) {
    if (tryUpgradeBed(roommate)) return true;
    const bed2Cost = getBedUpgradeCost(1);
    if (bed2Cost && (roommate.dream || 0) >= bed2Cost.dream * 0.35) return false;
  }
  const mines = roommate.buildings.filter((b) => b.type === 'dream_mine');
  if (mines.length === 0) {
    if (placeRoommateBuilding(roommate, rs, room, 'dream_mine')) return true;
    const mineCost = getBuildCost('dream_mine');
    if (mineCost && (roommate.dream || 0) >= mineCost.dream * 0.6) return false;
  }

  const analyzers = roommate.buildings.filter((b) => b.type === 'analyzer');
  if (analyzers.length === 0 && (roommate.bedLevel >= 2 || mines.length >= 1)) {
    if (placeRoommateBuilding(roommate, rs, room, 'analyzer')) return true;
  }

  // 3. 按压力等级与床门禁保持门等级同步
  const nextBedGate = CONFIG.bed.doorGate[(roommate.bedLevel || 1) + 1];
  const nightFloorDoor = state.phase === 'night' && (roommate.bedLevel || 1) >= 2 ? 2 : 1;
  const pressureTargetDoor = Math.min(
    CONFIG.door.maxLevel,
    Math.max(nightFloorDoor, Math.ceil((state.pressure?.level || 1) * 0.55) + (roommate.trait === 'turtle' ? 1 : 0)),
  );
  const desiredDoorLevel = Math.max(
    nextBedGate || 1,
    pressureTargetDoor,
    Math.min(CONFIG.door.maxLevel, Math.ceil((roommate.bedLevel || 1) * plan.doorRatio)),
  );
  if ((roommate.doorLevel || 1) < desiredDoorLevel) {
    if (tryUpgradeDoor(state, roommate)) return true;
    const doorCost = getDoorUpgradeCost(roommate.doorLevel || 1);
    if (doorCost && (roommate.reagent || 0) >= (doorCost.reagent || 0) && (roommate.dream || 0) >= doorCost.dream * 0.65) {
      return false;
    }
  }

  // 4. 针对特殊梦魇补克制装置（一氧化碳 -> 通风柜；硫化氢 -> 纳米焊门臂）
  if (nightmareDef?.id === 'carbon_monoxide' && !roommate.buildings.some((b) => b.type === 'vent')) {
    if (placeRoommateBuilding(roommate, rs, room, 'vent')) return true;
  }
  if (nightmareDef?.id === 'hydrogen_sulfide' && !roommate.buildings.some((b) => b.type === 'repair_bot')) {
    if (placeRoommateBuilding(roommate, rs, room, 'repair_bot')) return true;
  }

  // 5. 经济性价比比较：比较升级床 vs 新建梦晶矿机 vs 升级已有梦晶矿机
  const econOptions = [];
  if ((roommate.bedLevel || 1) < CONFIG.bed.maxLevel) {
    const bedCost = getBedUpgradeCost(roommate.bedLevel || 1);
    const gate = CONFIG.bed.doorGate[(roommate.bedLevel || 1) + 1];
    if (bedCost && (!gate || (roommate.doorLevel || 1) >= gate)) {
      const gain = (CONFIG.bed.income[bedCost.nextLevel] || 0) - (CONFIG.bed.income[roommate.bedLevel] || 0);
      const effCost = (bedCost.dream || 0) + (bedCost.reagent || 0) * 18;
      econOptions.push({ kind: 'bed', cost: bedCost, score: gain / Math.max(1, effCost) });
    }
  }
  if (mines.length < plan.targetMines && freeTiles(room, roommate.buildings).length > 0) {
    const mineCost = getBuildCost('dream_mine');
    if (mineCost) {
      const hasTesla = towers.some((t) => t.type === 'tesla_coil');
      const gain = (getDeviceStats('dream_mine', 1).dreamPerSec || 3) * (hasTesla ? 1.35 : 1);
      econOptions.push({ kind: 'buildMine', cost: mineCost, score: gain / Math.max(1, mineCost.dream) });
    }
  }
  for (const m of mines) {
    const upCost = getUpgradeCost(m);
    if (!upCost) continue;
    const curStats = getDeviceStats('dream_mine', m.level);
    const nextStats = getDeviceStats('dream_mine', upCost.nextLevel);
    const gain = (nextStats.dreamPerSec || 0) - (curStats.dreamPerSec || 0);
    const effCost = (upCost.dream || 0) + (upCost.reagent || 0) * 18;
    econOptions.push({ kind: 'upgradeMine', building: m, cost: upCost, score: gain / Math.max(1, effCost) });
  }
  econOptions.sort((a, b) => b.score - a.score);

  const bestEcon = econOptions[0];
  if (bestEcon && (towers.length >= 2 || bestEcon.score >= 0.014)) {
    if (bestEcon.kind === 'bed' && tryUpgradeBed(roommate)) return true;
    if (bestEcon.kind === 'buildMine' && placeRoommateBuilding(roommate, rs, room, 'dream_mine')) return true;
    if (bestEcon.kind === 'upgradeMine' && tryUpgradeRoommateBuilding(roommate, bestEcon.building)) return true;
  }

  // 6. 建造反制炮台与核心反应链搭档
  const free = freeTiles(room, roommate.buildings);
  if (free.length > 0) {
    if (towers.length < plan.targetTurrets) {
      const targetType = pickCounterTowerType(state, roommate, towers);
      if (placeRoommateBuilding(roommate, rs, room, targetType, { stage: roommate.acidUnlocked || 1 })) {
        return true;
      }
      if (targetType !== 'acid' && towers.length < 3 && placeRoommateBuilding(roommate, rs, room, 'acid', { stage: 1 })) {
        return true;
      }
    }

    for (const devType of plan.devices) {
      const def = getBuildDef(devType);
      const count = roommate.buildings.filter((b) => b.type === devType).length;
      const limit = def?.maxCount || 1;
      if (count < Math.min(limit, devType === 'dream_mine' ? plan.targetMines : 1)) {
        if (placeRoommateBuilding(roommate, rs, room, devType)) return true;
      }
    }
  }

  // 7. 升级与进阶已有炮台/关键设施（优先升满炮台、矿机、焊门臂/电极网）
  const upgradables = roommate.buildings
    .filter((b) => Boolean(getUpgradeCost(b)))
    .sort((a, b) => {
      const prio = (x) => (isTowerType(x.type) ? 3 : (x.type === 'dream_mine' || x.type === 'repair_bot' || x.type === 'thorns_grid' ? 2 : 1));
      const dp = prio(b) - prio(a);
      if (dp !== 0) return dp;
      return (a.level || 1) - (b.level || 1);
    });
  for (const b of upgradables) {
    if (tryUpgradeRoommateBuilding(roommate, b)) return true;
  }

  // 8. 兜底升级床/门
  if (tryUpgradeBed(roommate)) return true;
  return tryUpgradeDoor(state, roommate);
}

function tickRoommateAI(state, roommate, rs, dt) {
  const underAttack = (state.activeNightmares || []).some(
    (n) => n && n.state === 'attack' && n.targetRoomId === roommate.roomId,
  );
  rs.aiTimer = (rs.aiTimer ?? 0) - dt;
  if (rs.aiTimer > 0) return;
  const minInt = underAttack
    ? (CONFIG.roommates.emergencyInterval || 0.22)
    : (CONFIG.roommates.decisionIntervalMin || 0.45);
  const maxInt = underAttack
    ? (CONFIG.roommates.emergencyInterval || 0.22) + 0.12
    : (CONFIG.roommates.decisionIntervalMax || 0.85);
  rs.aiTimer = minInt + roommateRandom(state) * Math.max(0.05, maxInt - minInt);

  const room = getRoom(roommate.roomId);
  if (!room) return;
  if (executeAiAction(state, roommate, rs, room)) {
    // 资金充足时允许同跳再跟进一次高价值操作，避免中后期积压资源
    executeAiAction(state, roommate, rs, room);
  }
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
  const rawThreat = 0.45 + (roommate.bedLevel || 1) * 0.04 + towerCount * 0.03;
  roommate.threat = Math.round(Math.min(0.85, rawThreat) * 100) / 100;
}

function tickRoommateCombat(state, roommate, rs, allTargets, dt) {
  const room = getRoom(roommate.roomId);
  if (!room) return;
  const doorPt = doorInfo(room).point;
  const pairs = computeReactionPairs(roommate.buildings, doorPt);
  const reactionIds = new Set(pairs.map((p) => p.id));

  // 运行室友宿舍内的所有功能设备（冷凝器、通风柜、中和池、纳米焊门臂、震荡脉冲塔）
  tickRoomDevices(
    state,
    roommate.roomId,
    roommate.buildings,
    {
      reactionIds,
      deviceTimers: rs.deviceTimers || (rs.deviceTimers = new Map()),
      silent: true,
      getDoorMaxHp: () => roommate.maxDoorHp,
      healDoor: (amount) => {
        if (amount > 0) {
          roommate.doorHp = Math.min(roommate.maxDoorHp, roommate.doorHp + amount);
        }
      },
    },
    dt,
  );

  const contexts = computeTowerContextsForRoom(roommate.roomId, roommate.buildings, {
    quench: reactionIds.has('electromagnetic_quench'),
    catalytic: reactionIds.has('catalytic_oxidation'),
    detonation: reactionIds.has('detonation_oxidation'),
    aromatic: reactionIds.has('aromatic_resonance'),
    cryoBrittle: reactionIds.has('cryo_brittle'),
    piezoMining: reactionIds.has('piezo_mining'),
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
      context.effectiveRange || context.stats.range,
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

  // 保底自卫反击：仅当该宿舍暂无炮台时保留低频反击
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

    // 门已归零时优先结算淘汰判定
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
      rs.aiTimer = 0.15 + i * 0.1;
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

// AI 舍友（玩家级完全平权版）：
// 100% 经济与火力平权，会侦察避坑/秒拆“拉完了”设施、卡残血升门白嫖满血、
// 攒钱跳级倍增床/矿机/层析仪、开盲盒、升级全部强力特殊设施、打灼烧减疗与反应链。

import {
  CONFIG,
  getRunDifficultyProfile,
  getBedUpgradeCost,
  getBlindBoxCost,
  getBuildCost,
  getBuildDef,
  getBuildingSellRefund,
  getBuildingStats,
  getDeviceStats,
  getDoorRepairCost,
  getDoorUpgradeCost,
  getNightmare,
  getRoom,
  getSeriesMeta,
  getSeriesUnlocked,
  getSpecialFacilityDef,
  getSpecialFacilityStats,
  getUpgradeCost,
  isBuildableTile,
  isSeriesTowerType,
  isSpecialFacilityType,
  setSeriesUnlocked,
} from '../content/index.js';
import { getInternals, monsterState, roommateRandom, roommateState } from './internals.js';
import { pushEvent, pushFx } from './fx.js';
import { applyDamageToMinion, applyDamageToNightmare } from './damage.js';
import {
  computeRoomEconomyRates,
  isRepairLocked,
  refreshRoommateDoorMaxHp,
  syncRoomDoor,
} from './economy.js';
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
import { placeRoommateBlindBox } from './blindbox.js';
import { doorInfo, inDoorRangeForRoom, isNear, tileDistance } from './geometry.js';
import { computeReactionPairs } from './reactions.js';
import { retargetNightmareAfterRoomCleared } from './nightmare.js';

const TRAIT_BUILD_PLANS = {
  economist: {
    targetTurrets: 6,
    targetMines: 3,
    doorRatio: 0.9,
    blindBoxRichMult: 2.8,
    devices: ['dream_mine', 'analyzer', 'tesla_coil', 'atm', 'prism_relay', 'repair_bot'],
  },
  gunner: {
    targetTurrets: 8,
    targetMines: 2,
    doorRatio: 0.9,
    blindBoxRichMult: 2.5,
    devices: ['dream_mine', 'analyzer', 'accelerator', 'prism_relay', 'emp_beacon', 'catalyst'],
  },
  turtle: {
    targetTurrets: 6,
    targetMines: 2,
    doorRatio: 1.0,
    blindBoxRichMult: 3.0,
    devices: ['dream_mine', 'repair_bot', 'thorns_grid', 'neutralizer', 'analyzer', 'condenser'],
  },
  chemist: {
    targetTurrets: 7,
    targetMines: 2,
    doorRatio: 0.9,
    blindBoxRichMult: 2.4,
    devices: ['dream_mine', 'analyzer', 'catalyst', 'cryo_turret', 'accelerator', 'vent'],
  },
  lucky: {
    targetTurrets: 7,
    targetMines: 2,
    doorRatio: 0.9,
    blindBoxRichMult: 1.35,
    devices: ['dream_mine', 'analyzer', 'atm', 'thorns_grid', 'prism_relay', 'catalyst'],
  },
};

export function createRoommateStarterBuilding(room, roommateId, rolledStarter = null) {
  const starter = rolledStarter || (room && room.starter);
  if (!starter) return null;
  const isSpecial = isSpecialFacilityType(starter.type);
  const cost = isSpecial
    ? { dream: 0, reagent: 0 }
    : (getBuildCost(starter.type, { stage: starter.stage || 1 }) || { dream: 0, reagent: 0 });
  const building = {
    id: `${roommateId}-b-1`,
    type: starter.type,
    level: starter.level || 1,
    tile: { x: starter.tile.x, y: starter.tile.y },
    isStarter: true,
    overheat: 0,
    disabledUntil: 0,
    immuneUntil: 0,
    invested: { dream: cost.dream || 0, reagent: cost.reagent || 0 },
  };
  if (isSeriesTowerType(starter.type)) building.stage = starter.stage || 1;
  return building;
}

export function initRoommateRoom(state, roommate, roomId) {
  if (!roommate) return;
  const targetRoomId = roomId || roommate.roomId;
  const room = getRoom(targetRoomId);
  roommate.bedLevel = Math.max(1, Math.floor(Number(roommate.bedLevel) || 1));
  roommate.doorLevel = Math.max(1, Math.floor(Number(roommate.doorLevel) || 1));
  roommate.acidUnlocked = Math.max(1, Math.floor(Number(roommate.acidUnlocked) || 1));
  roommate.oxidUnlocked = Math.max(1, Math.floor(Number(roommate.oxidUnlocked) || 1));
  roommate.chelateUnlocked = Math.max(1, Math.floor(Number(roommate.chelateUnlocked) || 1));
  roommate.alkaliUnlocked = Math.max(1, Math.floor(Number(roommate.alkaliUnlocked) || 1));
  if (!Number.isFinite(roommate.showerReadyAt)) roommate.showerReadyAt = 0;
  if (!Number.isFinite(roommate.dream)) roommate.dream = CONFIG.startingDream;
  if (!Number.isFinite(roommate.reagent)) roommate.reagent = CONFIG.startingReagent;
  if (!Array.isArray(roommate.buildings)) roommate.buildings = [];

  if (room && roommate.buildings.length === 0) {
    const roomStarter = state?.rooms?.[room.id]?.starter || room.starter;
    if (state?.rooms?.[room.id]?.starter) {
      state.rooms[room.id].starter.revealed = true;
    }
    const starter = createRoommateStarterBuilding(room, roommate.id, roomStarter);
    if (starter) roommate.buildings.push(starter);
  }
  refreshRoommateDoorMaxHp(state, roommate, !Number.isFinite(roommate.doorHp));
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
    if (!b || !b.tile) continue;
    const dist = tileDistance(tile, b.tile);
    if (b.type === 'kekule_prism' && isTowerType(type) && dist <= 1.42 + 1e-9) score += 7;
    if ((b.type === 'leaky_thermos' || b.type === 'leaking_batteries') && isTowerType(type) && dist <= 1.42 + 1e-9) score -= 4;
    if (!isNear(null, fake, b)) continue;
    if (type === 'acid' && (b.type === 'catalyst' || b.type === 'cryo_turret' || b.type === 'prism_relay' || b.type === 'accelerator')) score += 4;
    if (type === 'oxid' && (b.type === 'catalyst' || b.type === 'prism_relay' || b.type === 'accelerator')) score += 5;
    if (type === 'chelate' && (b.type === 'accelerator' || b.type === 'condenser' || b.type === 'prism_relay')) score += 5;
    if (type === 'alkali' && (b.type === 'neutralizer' || b.type === 'prism_relay' || b.type === 'accelerator')) score += 6;
    if (type === 'neutralizer' && b.type === 'alkali') score += 5;
    if (type === 'cryo_turret' && (b.type === 'acid' || b.type === 'prism_relay' || b.type === 'accelerator')) score += 4;
    if (type === 'tesla_coil' && (b.type === 'dream_mine' || b.type === 'prism_relay' || b.type === 'accelerator')) score += 5;
    if (type === 'dream_mine' && b.type === 'tesla_coil') score += 6;
    if (type === 'catalyst' && (b.type === 'acid' || b.type === 'oxid')) score += 5;
    if (type === 'accelerator' && (b.type === 'chelate' || b.type === 'condenser' || isTowerType(b.type))) score += 4;
    if (type === 'prism_relay' && (b.type === 'emp_beacon' || isTowerType(b.type))) score += 5;
    if (type === 'emp_beacon' && b.type === 'prism_relay') score += 6;
    if (type === 'repair_bot' && b.type === 'thorns_grid') score += 5;
    if (type === 'thorns_grid' && b.type === 'repair_bot') score += 5;
    if (type === 'atm' && isTowerType(b.type)) score += 5;
    if (type === 'condenser' && (b.type === 'vent' || b.type === 'chelate' || b.type === 'accelerator')) score += 4;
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
    const sample = isSeriesTowerType(type)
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

  tiles.sort((a, b) => {
    const affA = reactionAffinity(a, buildings, type);
    const affB = reactionAffinity(b, buildings, type);
    if (affA !== affB) return affB - affA;
    return tileDistance(b, doorPt) - tileDistance(a, doorPt);
  });
  return tiles[0];
}

function sellRoommateBuilding(state, roommate, rs, building) {
  const idx = roommate.buildings.indexOf(building);
  if (idx < 0) return false;
  const refund = getBuildingSellRefund(building);
  roommate.dream = (roommate.dream || 0) + (refund.dream || 0);
  roommate.reagent = (roommate.reagent || 0) + (refund.reagent || 0);
  roommate.buildings.splice(idx, 1);
  rs.towers?.delete(building.id);
  rs.deviceTimers?.delete(building.id);
  rs.atm?.delete(building.id);
  if (building.type === 'titanium_seal_pump') {
    refreshRoommateDoorMaxHp(state, roommate, false);
  }
  return true;
}

function placeRoommateBuilding(roommate, rs, room, type, opts = {}) {
  const def = getBuildDef(type);
  if (!def || def.buyable === false || type === 'blind_box') return false;
  if (def.maxCount) {
    const count = roommate.buildings.filter((b) => b.type === type).length;
    if (count >= def.maxCount) return false;
  }
  const stage = isSeriesTowerType(type) ? Math.min(getSeriesUnlocked(roommate, type), opts.stage || 1) : undefined;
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
    immuneUntil: 0,
    invested: { dream: cost.dream || 0, reagent: cost.reagent || 0 },
  };
  if (isSeriesTowerType(type)) building.stage = stage;
  roommate.buildings.push(building);
  return true;
}

function tryUpgradeRoommateBuilding(state, roommate, building) {
  if (!building) return false;
  const cost = getUpgradeCost(building);
  if (!cost || !canAfford(roommate, cost)) return false;
  spend(roommate, cost);
  if (!building.invested) building.invested = { dream: 0, reagent: 0 };
  building.invested.dream += cost.dream || 0;
  building.invested.reagent += cost.reagent || 0;
  if (isSeriesTowerType(building.type) && cost.kind === 'evolve') {
    const prevUnlocked = getSeriesUnlocked(roommate, building.type);
    building.stage = cost.nextStage;
    building.level = 1;
    const unlocked = setSeriesUnlocked(roommate, building.type, cost.nextStage);
    if (state.phase === 'night' && unlocked > prevUnlocked && (unlocked === 4 || unlocked === 6)) {
      pushEvent(state, `${roommate.name} 的${getSeriesMeta(building.type).label}进阶到了第 ${unlocked} 阶段。`, 'upgrade');
    }
  } else {
    building.level = cost.nextLevel || (building.level + 1);
    if (building.type === 'titanium_seal_pump') {
      refreshRoommateDoorMaxHp(state, roommate, false);
    }
  }
  return true;
}

function trySellTrashOrOutdated(state, roommate, rs, room, underAttack, hpPct) {
  // 1. 秒拆「拉完了」N 档特殊设施，立刻换启动梦能/试剂腾黄金格
  const trash = roommate.buildings.find((b) => {
    const sp = getSpecialFacilityDef(b?.type);
    return sp && sp.rarity === 'N';
  });
  if (trash) {
    return sellRoommateBuilding(state, roommate, rs, trash);
  }

  // 2. 高利贷终端止损：被围攻且门血危急时立刻拆掉止损
  if (underAttack && hpPct < 0.35) {
    const loan = roommate.buildings.find((b) => b?.type === 'dream_loan_terminal');
    if (loan) return sellRoommateBuilding(state, roommate, rs, loan);
  }

  // 3. 淘汰低阶旧系列主炮（兼容酸/氧化/络合/碱金属四大系列）
  const towers = roommate.buildings.filter((b) => isTowerType(b.type));
  if (towers.length < 3) return false;
  const freeCount = freeTiles(room, roommate.buildings).length;
  const candidates = roommate.buildings.filter((b) => {
    if (!b || !isSeriesTowerType(b.type)) return false;
    const unlocked = getSeriesUnlocked(roommate, b.type);
    const stage = b.stage || 1;
    return (unlocked >= 4 && stage <= unlocked - 2) || (freeCount <= 4 && unlocked >= 3 && stage <= 1);
  });
  if (candidates.length === 0) return false;
  candidates.sort((a, b) => (a.stage || 1) - (b.stage || 1) || (a.level || 1) - (b.level || 1));
  return sellRoommateBuilding(state, roommate, rs, candidates[0]);
}

function roomHasActiveDots(state, roomId) {
  for (const nm of state.activeNightmares || []) {
    if (!nm || nm.state === 'dead') continue;
    const ns = monsterState(state, nm.id);
    if (Array.isArray(ns.dots) && ns.dots.some((d) => d.roomId === roomId && d.until > state.now)) {
      return true;
    }
  }
  return false;
}

function tryUseRoommateShower(state, roommate, rs, underAttack, hpPct) {
  if (state.now < (roommate.showerReadyAt || 0)) return false;
  const missing = (roommate.maxDoorHp || 0) - (roommate.doorHp || 0);
  if (missing <= 1) return false;
  const hasDot = roomHasActiveDots(state, roommate.roomId);
  const repairLocked = isRepairLocked(state);
  const emergency = (underAttack && hpPct < 0.65) || hasDot || (repairLocked && hpPct < 0.78);
  if (!emergency) return false;

  const heal = Math.round(roommate.maxDoorHp * CONFIG.shower.healPct);
  roommate.doorHp = Math.min(roommate.maxDoorHp, roommate.doorHp + heal);
  syncRoomDoor(state, roommate.roomId, roommate.doorHp, roommate.maxDoorHp);
  roommate.showerReadyAt = state.now + CONFIG.shower.cooldown;
  rs.purifyUntil = state.now + CONFIG.shower.purifySeconds;
  const internals = getInternals(state);
  for (const ns of internals.monsters.values()) {
    if (Array.isArray(ns.dots)) ns.dots = ns.dots.filter((dot) => dot.roomId !== roommate.roomId);
  }
  if (state.phase === 'night') {
    pushEvent(state, `${roommate.name} 启动应急喷淋，稳住了气密门。`, 'shower');
  }
  return true;
}

function tryRepairDoor(state, roommate, underAttack) {
  if (isRepairLocked(state)) return false;
  // 脱战且血量 > 55% 时蹭门自动回血省钱；受攻时 < 45% 才手动急救修门
  const ratio = underAttack ? 0.45 : 0.55;
  if (roommate.doorHp >= roommate.maxDoorHp * ratio) return false;
  const missing = Math.max(0, roommate.maxDoorHp - roommate.doorHp);
  if (missing <= 1) return false;
  const cost = getDoorRepairCost(roommate.doorLevel || 1, missing, roommate.maxDoorHp);
  if ((roommate.dream || 0) < cost) return false;
  roommate.dream -= cost;
  roommate.doorHp = roommate.maxDoorHp;
  syncRoomDoor(state, roommate.roomId, roommate.doorHp, roommate.maxDoorHp);
  return true;
}

function tryUpgradeDoor(state, roommate) {
  if (isRepairLocked(state)) return false;
  const cost = getDoorUpgradeCost(roommate.doorLevel || 1);
  if (!cost || !canAfford(roommate, cost)) return false;
  spend(roommate, cost);
  roommate.doorLevel = cost.nextLevel;
  refreshRoommateDoorMaxHp(state, roommate, true);
  if (state.phase === 'night' && (roommate.doorLevel === 4 || roommate.doorLevel === 7 || roommate.doorLevel === 10 || roommate.doorLevel === 12)) {
    pushEvent(state, `${roommate.name} 将气密门加固到了 Lv.${roommate.doorLevel}。`, 'upgrade');
  }
  return true;
}

function tryUpgradeBed(state, roommate) {
  const nextLevel = (roommate.bedLevel || 1) + 1;
  const gate = CONFIG.bed.doorGate[nextLevel];
  if (gate && (roommate.doorLevel || 1) < gate) return false;
  const cost = getBedUpgradeCost(roommate.bedLevel || 1);
  if (!cost || !canAfford(roommate, cost)) return false;
  spend(roommate, cost);
  roommate.bedLevel = cost.nextLevel;
  if (state.phase === 'night' && (roommate.bedLevel === 4 || roommate.bedLevel === 6 || roommate.bedLevel === 8 || roommate.bedLevel === 10)) {
    pushEvent(state, `${roommate.name} 把冷凝床升级到了 Lv.${roommate.bedLevel}。`, 'upgrade');
  }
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

  if (
    (def?.id === 'formaldehyde' || def?.id === 'mercury')
    && countOf('alkali') < 1
    && towers.length >= 1
  ) {
    return 'alkali';
  }
  if ((weak.has('electric') || (hasMine && countOf('tesla_coil') === 0)) && !resist.has('electric')) {
    if (countOf('tesla_coil') < 2) return 'tesla_coil';
  }
  if ((weak.has('cold') || (hasAcid && countOf('cryo_turret') === 0)) && !resist.has('cold')) {
    if (countOf('cryo_turret') < 2) return 'cryo_turret';
  }
  if (weak.has('heat') && !resist.has('heat') && countOf('oxid') < 2) {
    return 'oxid';
  }
  if (countOf('chelate') === 0 && towers.length >= 2) {
    return 'chelate';
  }
  const candidates = ['acid', 'oxid', 'chelate', 'alkali', 'cryo_turret', 'tesla_coil'];
  candidates.sort((a, b) => countOf(a) - countOf(b));
  return candidates[0];
}

export function getRoommateIncomeRates(state, roommate) {
  const diff = getRunDifficultyProfile(state);
  const econMult =
    (diff.economyMult || 1) *
    (state.dailyEffects?.economyMult || 1) *
    (CONFIG.roommates.economyMult || 1);
  const base = computeRoomEconomyRates(state, roommate.bedLevel || 1, roommate.buildings || [], 1);
  return {
    dreamPerSec: base.dreamPerSec * econMult,
    reagentPerSec: base.reagentPerSec * econMult,
    bedIncome: base.bedIncome * econMult,
  };
}

function canReserveForGoal(roommate, cost, rates, maxDreamWait = 28, maxReagentWait = 36) {
  if (!cost) return false;
  const dreamGap = Math.max(0, (cost.dream || 0) - (roommate.dream || 0));
  const reagentGap = Math.max(0, (cost.reagent || 0) - (roommate.reagent || 0));
  if (dreamGap > 0 && rates.dreamPerSec <= 0) return false;
  if (reagentGap > 0 && rates.reagentPerSec <= 0) return false;
  const dreamWait = dreamGap / Math.max(0.5, rates.dreamPerSec);
  const reagentWait = reagentGap / Math.max(0.05, rates.reagentPerSec);
  return dreamWait <= maxDreamWait && reagentWait <= maxReagentWait;
}

function tickRoommateEconomy(state, roommate, dt) {
  const rates = getRoommateIncomeRates(state, roommate);
  roommate.dream = (roommate.dream || 0) + rates.dreamPerSec * dt;
  roommate.reagent = (roommate.reagent || 0) + rates.reagentPerSec * dt;
}

function isCombatTower(b) {
  return b && isTowerType(b.type) && b.type !== 'leaky_thermos';
}

function executeAiAction(state, roommate, rs, room) {
  const plan = TRAIT_BUILD_PLANS[roommate.trait] || TRAIT_BUILD_PLANS.economist;
  const underAttack = (state.activeNightmares || []).some(
    (n) => n && n.state === 'attack' && n.targetRoomId === roommate.roomId,
  );
  const nightmareDef = getActiveNightmareDef(state);
  const hpPct = roommate.maxDoorHp > 0 ? roommate.doorHp / roommate.maxDoorHp : 1;
  const rates = getRoommateIncomeRates(state, roommate);
  const repairLocked = isRepairLocked(state);
  const pressureLevel = state.pressure?.level || 1;
  const emergencyUpgradePct = pressureLevel >= 5 ? 0.65 : 0.48;
  const emergencyRepairPct = pressureLevel >= 5 ? 0.68 : 0.50;

  // -1. 秒拆「拉完了」设施，或在危险血线拆高利贷止损
  if (trySellTrashOrOutdated(state, roommate, rs, room, underAttack, hpPct)) return true;

  // 0. 受攻/DoT 危机处理：优先升门满血提档，锁修或买不起时立刻开喷淋/修门防暴毙
  if (underAttack) {
    if (!repairLocked && hpPct < emergencyUpgradePct && tryUpgradeDoor(state, roommate)) return true;
    if (tryUseRoommateShower(state, roommate, rs, underAttack, hpPct)) return true;
    if (!repairLocked && hpPct < emergencyRepairPct && tryRepairDoor(state, roommate, true)) return true;
    if (hpPct < 0.78) {
      if (!roommate.buildings.some((b) => b.type === 'neutralizer') && placeRoommateBuilding(roommate, rs, room, 'neutralizer')) {
        return true;
      }
      if (!roommate.buildings.some((b) => b.type === 'repair_bot') && placeRoommateBuilding(roommate, rs, room, 'repair_bot')) {
        return true;
      }
      if (!roommate.buildings.some((b) => b.type === 'thorns_grid') && placeRoommateBuilding(roommate, rs, room, 'thorns_grid')) {
        return true;
      }
      if (!roommate.buildings.some((b) => b.type === 'condenser') && placeRoommateBuilding(roommate, rs, room, 'condenser')) {
        return true;
      }
    }
  } else {
    if (tryUseRoommateShower(state, roommate, rs, false, hpPct)) return true;
    if (!repairLocked && tryRepairDoor(state, roommate, false)) return true;
  }

  // 免费盲盒随有随开
  const freeTilesList = freeTiles(room, roommate.buildings);
  if ((rs.freeBlindBoxes || 0) > 0 && freeTilesList.length > 0) {
    const boxTile = pickTileForType(room, roommate.buildings, 'dream_mine');
    if (boxTile && placeRoommateBlindBox(state, roommate, rs, boxTile)) return true;
  }

  const towers = roommate.buildings.filter(isCombatTower);
  const turretsInDoorRange = towers.filter((b) => inDoorRangeForRoom(room.id, b));

  // 1. 保底第 1 座真炮台
  if (turretsInDoorRange.length === 0) {
    const stage = canAfford(roommate, getBuildCost('acid', { stage: roommate.acidUnlocked }))
      ? roommate.acidUnlocked
      : 1;
    if (placeRoommateBuilding(roommate, rs, room, 'acid', { stage })) return true;
    return false;
  }

  // 2. 早期经济跃迁：1 级床 -> 2 级，并尽快配齐多层析仪（纯试剂生态总源头）
  const bedLevel = roommate.bedLevel || 1;
  if (bedLevel === 1 && !underAttack) {
    if (tryUpgradeBed(state, roommate)) return true;
    const bed2Cost = getBedUpgradeCost(1);
    if (bed2Cost && canReserveForGoal(roommate, bed2Cost, rates, 35, 10)) return false;
  }

  const analyzers = roommate.buildings.filter((b) => b.type === 'analyzer');
  const desiredAnalyzers = bedLevel >= 7 ? 4 : (bedLevel >= 5 ? 3 : (bedLevel >= 3 ? 2 : 1));
  if (analyzers.length < desiredAnalyzers && freeTilesList.length > 0) {
    if (placeRoommateBuilding(roommate, rs, room, 'analyzer')) return true;
  }

  // 2.5 纯试剂并行轨：有富裕试剂且不卡即将到来的门/床试剂门槛时，立即造/升纯试剂经济与防线设施
  const doorLevel = roommate.doorLevel || 1;
  const nextBedGate = CONFIG.bed.doorGate[bedLevel + 1];
  const nextDoorCost = getDoorUpgradeCost(doorLevel);
  const nextBedCost = getBedUpgradeCost(bedLevel);
  const reservedReagent =
    (nextDoorCost && doorLevel < Math.max(nextBedGate || 1, Math.min(CONFIG.door.maxLevel, pressureLevel + 1)) ? (nextDoorCost.reagent || 0) : 0) +
    (nextBedCost && (!nextBedGate || doorLevel >= nextBedGate) ? (nextBedCost.reagent || 0) * 0.5 : 0);
  const spareReagent = Math.max(0, (roommate.reagent || 0) - reservedReagent);
  if (spareReagent >= 14) {
    // 优先核心护门与高回报矿机/增幅纯试剂建造
    const urgentReagentBuilds = ['dream_mine', 'neutralizer', 'repair_bot', 'condenser', 'thorns_grid', 'catalyst', 'accelerator', 'prism_relay', 'emp_beacon'];
    const minesCount = roommate.buildings.filter((b) => b.type === 'dream_mine').length;
    const targetMineCount = Math.min(plan.targetMines + 1, bedLevel >= 7 ? 4 : (bedLevel >= 5 ? 3 : (bedLevel >= 3 ? 2 : 1)));
    for (const devType of urgentReagentBuilds) {
      if (freeTilesList.length === 0) break;
      const curCount = roommate.buildings.filter((b) => b.type === devType).length;
      const wantCount = devType === 'dream_mine' ? targetMineCount : 1;
      if (curCount >= wantCount) continue;
      if (devType === 'vent' && nightmareDef?.id !== 'carbon_monoxide') continue;
      const cost = getBuildCost(devType);
      if (cost && !(cost.dream > 0) && (cost.reagent || 0) <= spareReagent) {
        if (placeRoommateBuilding(roommate, rs, room, devType)) return true;
      }
    }
    // 纯试剂升级矿机、护门与非炮台特殊设施
    const pureReagentUps = roommate.buildings
      .map((b) => ({ building: b, cost: getUpgradeCost(b) }))
      .filter((item) => item.cost && !(item.cost.dream > 0) && (item.cost.reagent || 0) > 0 && item.cost.reagent <= spareReagent)
      .sort((a, b) => {
        const prio = (x) => {
          if (x.type === 'nmr_reactor' || x.type === 'titanium_seal_pump' || x.type === 'soxhlet_extractor') return 5;
          if (x.type === 'dream_mine') return 4;
          if (x.type === 'repair_bot' || x.type === 'neutralizer' || x.type === 'kekule_prism' || x.type === 'absolute_zero_spire') return 3;
          return 2;
        };
        const dp = prio(b.building) - prio(a.building);
        if (dp !== 0) return dp;
        return (a.cost.reagent || 0) - (b.cost.reagent || 0);
      });
    for (const item of pureReagentUps) {
      if (tryUpgradeRoommateBuilding(state, roommate, item.building)) return true;
    }
  }

  if (bedLevel >= 2 && towers.length < 2 && freeTilesList.length > 0) {
    const hasChelate = towers.some((t) => t.type === 'chelate');
    const secondType = !hasChelate && pressureLevel >= 2 ? 'chelate' : pickCounterTowerType(state, roommate, towers);
    const unlockedStage = isSeriesTowerType(secondType) ? getSeriesUnlocked(roommate, secondType) : 1;
    const stage = isSeriesTowerType(secondType) && canAfford(roommate, getBuildCost(secondType, { stage: unlockedStage }))
      ? unlockedStage
      : 1;
    if (placeRoommateBuilding(roommate, rs, room, secondType, { stage })) return true;
    if (secondType !== 'acid' && placeRoommateBuilding(roommate, rs, room, 'acid', { stage: 1 })) return true;
  }

  // 3. 门等级与床门禁、压力等级同步（高压期超前梦魇 1 级，推至 Lv.12）
  const basePressureDoor = pressureLevel >= 4
    ? Math.min(CONFIG.door.maxLevel, pressureLevel + 1)
    : Math.max(1, pressureLevel);
  const pressureTargetDoor = Math.min(
    CONFIG.door.maxLevel,
    Math.max(
      bedLevel >= 2 ? 2 : 1,
      basePressureDoor + (roommate.trait === 'turtle' ? 1 : 0),
    ),
  );
  const desiredDoorLevel = Math.max(
    nextBedGate || 1,
    pressureTargetDoor,
    Math.min(CONFIG.door.maxLevel, Math.ceil(bedLevel * plan.doorRatio)),
  );
  if (!repairLocked && doorLevel < desiredDoorLevel) {
    const holdForHeal = underAttack && hpPct >= emergencyUpgradePct && !(nextBedGate && doorLevel < nextBedGate);
    if (!holdForHeal && tryUpgradeDoor(state, roommate)) return true;
    const doorCost = getDoorUpgradeCost(doorLevel);
    if (doorCost && (doorCost.reagent || 0) > (roommate.reagent || 0)) {
      if (analyzers.length < desiredAnalyzers && placeRoommateBuilding(roommate, rs, room, 'analyzer')) return true;
      for (const a of analyzers) {
        if (tryUpgradeRoommateBuilding(state, roommate, a)) return true;
      }
    }
    const maxDoorWait = nextBedGate && doorLevel < nextBedGate ? 50 : 35;
    if (!holdForHeal && canReserveForGoal(roommate, doorCost, rates, maxDoorWait, 55)) {
      return false;
    }
  }

  // 4. 针对特殊梦魇补克制（通风柜 / 焊门臂 / 络合降攻）
  if (nightmareDef?.id === 'carbon_monoxide' && !roommate.buildings.some((b) => b.type === 'vent')) {
    if (placeRoommateBuilding(roommate, rs, room, 'vent')) return true;
  }
  if (!roommate.buildings.some((b) => b.type === 'repair_bot')) {
    if (placeRoommateBuilding(roommate, rs, room, 'repair_bot')) return true;
  }

  // 5. 建出第 1 座梦晶矿机，然后全经济动态 ROI 排序（床 Lv.1-10 / 矿机 Lv.1-10 / 层析仪 Lv.1-7 / 核磁 / 索氏）
  const mines = roommate.buildings.filter((b) => b.type === 'dream_mine');
  if (mines.length === 0 && bedLevel >= 2 && freeTilesList.length > 0) {
    if (placeRoommateBuilding(roommate, rs, room, 'dream_mine')) return true;
    const mineCost = getBuildCost('dream_mine');
    if (mineCost && (mineCost.reagent || 0) > (roommate.reagent || 0) && analyzers.length === 0) {
      if (placeRoommateBuilding(roommate, rs, room, 'analyzer')) return true;
    }
  }

  // 推进全部已建造主炮系列（酸/氧化/络合/碱金属）解锁进化
  const targetSeriesStage = bedLevel >= 3 ? Math.min(CONFIG.acid.maxStage, Math.ceil(bedLevel * 0.72)) : 1;
  if (bedLevel >= 3) {
    const leadSeries = roommate.buildings
      .filter((b) => isSeriesTowerType(b.type) && (b.stage || 1) < CONFIG.acid.maxStage && getSeriesUnlocked(roommate, b.type) < targetSeriesStage)
      .sort((a, b) => ((b.stage || 1) * 10 + (b.level || 1)) - ((a.stage || 1) * 10 + (a.level || 1)))[0];
    if (leadSeries) {
      const seriesCost = getUpgradeCost(leadSeries);
      if (seriesCost && (seriesCost.dream || 0) <= Math.max(400, rates.dreamPerSec * 28)) {
        if (tryUpgradeRoommateBuilding(state, roommate, leadSeries)) return true;
        if (canReserveForGoal(roommate, seriesCost, rates, 22, 32)) return false;
      }
    }
  }

  const reagentShadow = Math.max(8, rates.dreamPerSec / Math.max(0.2, rates.reagentPerSec));
  const econOptions = [];

  if (bedLevel < CONFIG.bed.maxLevel) {
    const bedCost = getBedUpgradeCost(bedLevel);
    const gate = CONFIG.bed.doorGate[bedLevel + 1];
    if (bedCost && (!gate || doorLevel >= gate)) {
      const gain = (CONFIG.bed.income[bedCost.nextLevel] || 0) - (CONFIG.bed.income[bedLevel] || 0);
      const effCost = (bedCost.dream || 0) + (bedCost.reagent || 0) * reagentShadow;
      econOptions.push({ kind: 'bed', cost: bedCost, score: (gain / Math.max(1, effCost)) * 1.25 });
    }
  }

  const maxMinesForBed = Math.min(
    plan.targetMines,
    bedLevel >= 7 ? 4 : (bedLevel >= 5 ? 3 : (bedLevel >= 3 ? 2 : 1)),
  );
  if (mines.length < maxMinesForBed && freeTilesList.length > 0) {
    const mineCost = getBuildCost('dream_mine');
    if (mineCost) {
      const hasTesla = towers.some((t) => t.type === 'tesla_coil');
      const gain = (getDeviceStats('dream_mine', 1).dreamPerSec || 4) * (hasTesla ? 1.35 : 1);
      const effCost = (mineCost.dream || 0) + (mineCost.reagent || 0) * reagentShadow;
      econOptions.push({ kind: 'buildMine', cost: mineCost, score: gain / Math.max(1, effCost) });
    }
  }
  for (const m of mines) {
    const upCost = getUpgradeCost(m);
    if (!upCost) continue;
    const curStats = getDeviceStats('dream_mine', m.level);
    const nextStats = getDeviceStats('dream_mine', upCost.nextLevel);
    const gain = (nextStats.dreamPerSec || 0) - (curStats.dreamPerSec || 0);
    const effCost = (upCost.dream || 0) + (upCost.reagent || 0) * reagentShadow;
    const mineLagMult = m.level <= Math.max(1, bedLevel - 2) ? 2.15 : 1.0;
    econOptions.push({ kind: 'upgradeBuilding', building: m, cost: upCost, score: (gain / Math.max(1, effCost)) * mineLagMult });
  }
  for (const a of analyzers) {
    const upCost = getUpgradeCost(a);
    if (!upCost) continue;
    const curStats = getDeviceStats('analyzer', a.level);
    const nextStats = getDeviceStats('analyzer', upCost.nextLevel);
    const gain = ((nextStats.reagentPerSec || 0) - (curStats.reagentPerSec || 0)) * reagentShadow;
    econOptions.push({ kind: 'upgradeBuilding', building: a, cost: upCost, score: (gain / Math.max(1, upCost.dream || 1)) * 1.05 });
  }
  for (const sp of roommate.buildings.filter((b) => b.type === 'nmr_reactor' || b.type === 'soxhlet_extractor')) {
    const upCost = getUpgradeCost(sp);
    if (!upCost) continue;
    let gain = 0;
    if (sp.type === 'nmr_reactor') {
      const curM = getSpecialFacilityStats('nmr_reactor', sp.level).incomeMult || 1;
      const nxtM = getSpecialFacilityStats('nmr_reactor', upCost.nextLevel).incomeMult || 1;
      gain = (rates.bedIncome || 4) * (nxtM - curM);
    } else {
      const curR = getSpecialFacilityStats('soxhlet_extractor', sp.level).reagentPerSec || 0;
      const nxtR = getSpecialFacilityStats('soxhlet_extractor', upCost.nextLevel).reagentPerSec || 0;
      gain = (nxtR - curR) * reagentShadow;
    }
    const effCost = (upCost.dream || 0) + (upCost.reagent || 0) * reagentShadow;
    econOptions.push({ kind: 'upgradeBuilding', building: sp, cost: upCost, score: gain / Math.max(1, effCost) });
  }

  econOptions.sort((a, b) => b.score - a.score);
  for (const econ of econOptions) {
    if (econ.kind === 'bed' && tryUpgradeBed(state, roommate)) return true;
    if (econ.kind === 'buildMine' && placeRoommateBuilding(roommate, rs, room, 'dream_mine')) return true;
    if (econ.kind === 'upgradeBuilding' && tryUpgradeRoommateBuilding(state, roommate, econ.building)) return true;
    if ((econ.cost.reagent || 0) > (roommate.reagent || 0) && analyzers.length === 0) {
      if (placeRoommateBuilding(roommate, rs, room, 'analyzer')) return true;
    }
    if (canReserveForGoal(roommate, econ.cost, rates, 45, 50)) {
      return false;
    }
  }

  // 6. 升级强力特殊设施 + 全系列主炮进化 + 升级主力炮台
  const evolvableSeries = roommate.buildings.find(
    (b) => isSeriesTowerType(b.type) && b.level >= CONFIG.acid.maxTier && (b.stage || 1) < CONFIG.acid.maxStage && getUpgradeCost(b),
  );
  if (evolvableSeries) {
    if (tryUpgradeRoommateBuilding(state, roommate, evolvableSeries)) return true;
    const evolveCost = getUpgradeCost(evolvableSeries);
    if (canReserveForGoal(roommate, evolveCost, rates, 18, 28)) return false;
  }

  const combatUpgrades = roommate.buildings
    .filter((b) => isCombatTower(b) || (isSpecialFacilityType(b.type) && !['nmr_reactor', 'soxhlet_extractor'].includes(b.type)))
    .map((b) => ({ building: b, cost: getUpgradeCost(b) }))
    .filter((item) => Boolean(item.cost))
    .sort((a, b) => {
      const rank = (x) => {
        if (x.type === 'aqua_regia_cannon' || x.type === 'absolute_zero_spire') return 5;
        if (x.type === 'kekule_prism' || x.type === 'titanium_seal_pump') return 4;
        if (isSeriesTowerType(x.type) && (x.stage || 1) === getSeriesUnlocked(roommate, x.type)) return 3;
        if (isCombatTower(x)) return 2;
        return 1;
      };
      const dr = rank(b.building) - rank(a.building);
      if (dr !== 0) return dr;
      return (a.cost.dream || 0) - (b.cost.dream || 0);
    });
  for (const item of combatUpgrades) {
    if (tryUpgradeRoommateBuilding(state, roommate, item.building)) return true;
  }

  // 7. 盲盒策略（lucky 积极抽；其余性格经济宽裕且空位 >= 4 格时抽）+ 扩建反制炮台与设备
  if (freeTilesList.length >= 4 && bedLevel >= 2 && state.now >= (rs.blindBoxReadyAt || 0)) {
    const hasVending = roommate.buildings.some((b) => b.type === 'blindbox_vending');
    const boxCost = getBlindBoxCost(bedLevel, hasVending);
    if ((roommate.dream || 0) >= boxCost.dream * plan.blindBoxRichMult) {
      const boxTile = pickTileForType(room, roommate.buildings, 'dream_mine');
      if (boxTile && placeRoommateBlindBox(state, roommate, rs, boxTile)) return true;
    }
  }

  const maxTurretsForBed = Math.min(plan.targetTurrets, 1 + bedLevel);
  if (freeTilesList.length > 0) {
    if (towers.length < maxTurretsForBed) {
      const targetType = pickCounterTowerType(state, roommate, towers);
      const targetStage = isSeriesTowerType(targetType) ? getSeriesUnlocked(roommate, targetType) : undefined;
      if (placeRoommateBuilding(roommate, rs, room, targetType, { stage: targetStage })) {
        return true;
      }
      if (targetType !== 'acid' && towers.length < 3 && placeRoommateBuilding(roommate, rs, room, 'acid', { stage: roommate.acidUnlocked || 1 })) {
        return true;
      }
    }

    for (const devType of plan.devices) {
      if (devType === 'dream_mine') continue;
      const def = getBuildDef(devType);
      const count = roommate.buildings.filter((b) => b.type === devType).length;
      const limit = def?.maxCount || 1;
      if (count < Math.min(limit, devType === 'analyzer' ? 2 : 1)) {
        if (placeRoommateBuilding(roommate, rs, room, devType)) return true;
      }
    }
  }

  // 8. 升级其余功能装置至满级
  const deviceUpgrades = roommate.buildings
    .filter((b) => !isCombatTower(b) && Boolean(getUpgradeCost(b)))
    .sort((a, b) => (a.level || 1) - (b.level || 1));
  for (const b of deviceUpgrades) {
    if (tryUpgradeRoommateBuilding(state, roommate, b)) return true;
  }

  // 9. 兜底升级床/门
  if (tryUpgradeBed(state, roommate)) return true;
  return !repairLocked && tryUpgradeDoor(state, roommate);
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
  for (let actIdx = 0; actIdx < 3; actIdx += 1) {
    if (!executeAiAction(state, roommate, rs, room)) break;
  }
}

function updateRoommateDerivedStats(roommate, rs) {
  let turretDps = 0;
  let towerCount = 0;
  for (const building of roommate.buildings) {
    if (!isCombatTower(building)) continue;
    towerCount += 1;
    const stats = getBuildingStats(building);
    if (!stats) continue;
    const interval = Math.max(0.25, stats.interval || 1);
    turretDps += ((stats.damage || 0) / interval) * (CONFIG.roommates.damageMult || 1);
  }
  const offenseBonus = Number(rs.offenseBonus) || 0;
  roommate.offense = Math.round((Math.max(CONFIG.roommates.baseOffense, turretDps) + offenseBonus) * 10) / 10;
  let loanThreat = 0;
  for (const b of roommate.buildings) {
    if (b?.type === 'dream_loan_terminal') {
      loanThreat += getSpecialFacilityStats('dream_loan_terminal', b.level)?.threatBonus || 1.8;
    }
  }
  const rawThreat = 0.55 + (roommate.bedLevel || 1) * 0.08 + towerCount * 0.05 + loanThreat;
  roommate.threat = Math.round(Math.min(3.5, rawThreat) * 100) / 100;
}

function tickRoommateCombat(state, roommate, rs, allTargets, dt) {
  const room = getRoom(roommate.roomId);
  if (!room) return;
  const doorPt = doorInfo(room).point;
  const pairs = computeReactionPairs(roommate.buildings, doorPt);
  const reactionIds = new Set(pairs.map((p) => p.id));

  tickRoomDevices(
    state,
    roommate.roomId,
    roommate.buildings,
    {
      reactionIds,
      deviceTimers: rs.deviceTimers || (rs.deviceTimers = new Map()),
      silent: true,
      damageScale: CONFIG.roommates.damageMult || 1,
      getDoorMaxHp: () => roommate.maxDoorHp,
      getBedLevel: () => roommate.bedLevel || 1,
      getDream: () => roommate.dream || 0,
      onDreamGain: (gain) => {
        roommate.dream = (roommate.dream || 0) + gain;
      },
      onDreamLeak: (leak) => {
        roommate.dream = Math.max(0, (roommate.dream || 0) - leak);
      },
      onFreeBlindBox: (maxCharges) => {
        const cur = rs.freeBlindBoxes || 0;
        if (cur < maxCharges) rs.freeBlindBoxes = cur + 1;
      },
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
    waterDetonation: reactionIds.has('water_detonation'),
  }, {
    now: state.now,
    overclockUntil: rs.overclockUntil || 0,
  });

  let firedTowerCount = 0;
  const atmOptions = {
    buildings: roommate.buildings,
    atmMap: rs.atm || (rs.atm = new Map()),
    onGain: (gain) => {
      roommate.dream = (roommate.dream || 0) + gain;
    },
    onReagentGain: (gain) => {
      roommate.reagent = (roommate.reagent || 0) + gain;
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
      damageScale: CONFIG.roommates.damageMult || 1,
      flatBonus: bonusPerShot * interval,
      silent: true,
      suppressEvents: true,
      atmOptions,
      roomId: roommate.roomId,
    });
  }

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
          retargetNightmareAfterRoomCleared(state, nightmare, deadRoomId);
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

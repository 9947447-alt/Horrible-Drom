// 未知试剂盲盒：放置倒计时、全物品池随机抽取（含特殊设施/常规高阶塔与设备/即时补给）及防套利结算。

import {
  CONFIG,
  DEVICES,
  SERIES_TOWER_TYPES,
  SPECIAL_FACILITIES,
  SPECIAL_TOWERS,
  getBlindBoxCost,
  getBuildCost,
  getBuildingLabel,
  getSeriesUnlocked,
  getSpecialFacilityDef,
  isSeriesTowerType,
  isSpecialFacilityType,
  setSeriesUnlocked,
} from '../content/index.js';
import { getInternals, monsterState, roommateState } from './internals.js';
import { pushEvent, pushFx } from './fx.js';
import {
  refreshPlayerDoorMaxHp,
  refreshRoommateDoorMaxHp,
  syncRoomDoor,
} from './economy.js';
import { recomputeReactions } from './reactions.js';

const SSR_FACILITIES = SPECIAL_FACILITIES.filter((f) => f.rarity === 'SSR');
const SR_FACILITIES = SPECIAL_FACILITIES.filter((f) => f.rarity === 'SR');
const R_FACILITIES = SPECIAL_FACILITIES.filter((f) => f.rarity === 'R');
const N_FACILITIES = SPECIAL_FACILITIES.filter((f) => f.rarity === 'N');

function pickWeighted(rngFn, table) {
  const total = table.reduce((sum, item) => sum + item.weight, 0);
  let roll = Math.max(0, Math.min(0.999999, rngFn())) * total;
  for (const item of table) {
    roll -= item.weight;
    if (roll <= 0) return item;
  }
  return table[table.length - 1];
}

function pickFrom(rngFn, list) {
  return list[Math.floor(rngFn() * list.length) % list.length];
}

function resolveBoxBuilding({
  box,
  buildings,
  bedLevel,
  acidUnlocked,
  unlockedHolder,
  rngFn,
}) {
  const isMini = Boolean(box.isFreeMini);
  const table = [
    { kind: 'SSR', weight: isMini ? 2.5 : 5 },
    { kind: 'SR', weight: 13 },
    { kind: 'R', weight: 7 },
    { kind: 'N', weight: 15 },
    { kind: 'tower', weight: 22 },
    { kind: 'device', weight: 20 },
    { kind: 'instant', weight: isMini ? 20.5 : 18 },
  ];
  const bucket = pickWeighted(rngFn, table).kind;

  const trySpecial = (pool) => {
    const def = pickFrom(rngFn, pool);
    const sameCount = buildings.filter((b) => b && b.type === def.type).length;
    if (def.maxPerRoom && sameCount >= def.maxPerRoom) {
      return { kind: 'instant', subKind: 'dream_jackpot' };
    }
    const maxLv = def.maxLevel || 1;
    let level = 1;
    if (maxLv > 1 && def.rarity === 'SSR') {
      level = Math.min(maxLv, Math.max(1, Math.floor(bedLevel / 2)));
    } else if (maxLv > 1 && def.rarity === 'SR') {
      level = Math.min(maxLv, Math.max(1, Math.floor((bedLevel + 1) / 3)));
    } else if (maxLv > 1 && def.rarity === 'R') {
      level = Math.min(maxLv, Math.max(1, Math.floor((bedLevel + 1) / 2)));
    }
    return { kind: 'building', type: def.type, level, rarity: def.rarity };
  };

  if (bucket === 'SSR') return trySpecial(SSR_FACILITIES);
  if (bucket === 'SR') return trySpecial(SR_FACILITIES);
  if (bucket === 'R') return trySpecial(R_FACILITIES);
  if (bucket === 'N') return trySpecial(N_FACILITIES);

  if (bucket === 'tower') {
    const specialTypes = SPECIAL_TOWERS.map((t) => t.type);
    const towerPool = [...SERIES_TOWER_TYPES, ...specialTypes];
    const pickedType = pickFrom(rngFn, towerPool);
    if (isSeriesTowerType(pickedType)) {
      const baseUnlocked = unlockedHolder
        ? getSeriesUnlocked(unlockedHolder, pickedType)
        : (pickedType === 'acid' ? (acidUnlocked || 1) : 1);
      const bonusStage = rngFn() < 0.35 ? 1 : 0;
      const stage = Math.min(CONFIG.acid.maxStage, Math.max(1, baseUnlocked + bonusStage));
      const level = bedLevel >= 6 ? 3 : (bedLevel >= 3 ? 2 : 1);
      return { kind: 'building', type: pickedType, stage, level };
    }
    const spec = SPECIAL_TOWERS.find((t) => t.type === pickedType) || SPECIAL_TOWERS[0];
    const lv = Math.min(spec.maxLevel || 10, Math.max(1, bedLevel - 1 + (rngFn() < 0.35 ? 1 : 0)));
    return { kind: 'building', type: spec.type, level: lv };
  }

  if (bucket === 'device') {
    const eligible = DEVICES.filter((d) => {
      if (!d.maxCount) return true;
      const count = buildings.filter((b) => b && b.type === d.type).length;
      return count < d.maxCount + 1; // 盲盒允许突破常规上限 +1
    });
    if (!eligible.length) {
      return { kind: 'instant', subKind: 'dream_jackpot' };
    }
    const dev = pickFrom(rngFn, eligible);
    const maxLv = dev.maxLevel || 3;
    const level = Math.min(maxLv, Math.max(1, Math.round((bedLevel * maxLv) / CONFIG.bed.maxLevel)));
    return { kind: 'building', type: dev.type, level };
  }

  const r = rngFn();
  if (r < 0.40) return { kind: 'instant', subKind: 'dream_jackpot' };
  if (r < 0.68) return { kind: 'instant', subKind: 'reagent_crate' };
  if (r < 0.84) return { kind: 'instant', subKind: 'door_shield' };
  return { kind: 'instant', subKind: 'overclock' };
}

function applyBoxOutcomeForPlayer(state, box, outcome, rngFn) {
  const internals = getInternals(state);
  const index = state.buildings.indexOf(box);
  if (index < 0) return;

  if (outcome.kind === 'building') {
    const face = getBuildCost(outcome.type, { stage: outcome.stage || 1 }) || { dream: 80, reagent: 0 };
    const paid = box.paidDream || CONFIG.blindBox.baseCost;
    const isSpec = isSpecialFacilityType(outcome.type);
    const pureReagentInvested = !isSpec && !(face.dream > 0) && (face.reagent > 0)
      ? Math.min(face.reagent, Math.max(2, Math.round(paid / 40)))
      : 0;
    const spawned = {
      id: box.id,
      type: outcome.type,
      level: outcome.level || 1,
      tile: { x: box.tile.x, y: box.tile.y },
      disabledUntil: 0,
      overheat: 0,
      immuneUntil: 0,
      isStarter: false,
      starter: false,
      fromBlindBox: true,
      blindBoxPaidDream: paid,
      invested: isSpec
        ? { dream: 0, reagent: 0 }
        : {
          dream: face.dream > 0 ? Math.min(face.dream, paid) : 0,
          reagent: pureReagentInvested,
        },
    };
    if (isSeriesTowerType(outcome.type)) {
      spawned.stage = outcome.stage || 1;
      setSeriesUnlocked(state, outcome.type, spawned.stage);
    }
    state.buildings[index] = spawned;
    if (spawned.type === 'titanium_seal_pump') {
      refreshPlayerDoorMaxHp(state, false);
    }
    recomputeReactions(state);
    const special = getSpecialFacilityDef(spawned.type);
    const tag = special ? `【${special.rarityLabel}】` : '';
    const color = special?.accent || '#ff9af2';
    pushEvent(state, `盲盒开出 ${tag}${getBuildingLabel(spawned)}！`, 'build');
    pushFx(state, {
      kind: 'skill',
      space: 'tile',
      x: spawned.tile.x,
      y: spawned.tile.y,
      text: `${tag}${getBuildingLabel(spawned)}`,
      color,
      ttl: 1.6,
    });
    return;
  }

  // 即时补给/增益：移除占位盲盒，保留空格
  state.buildings.splice(index, 1);
  const bedLv = box.bedLevelAtOpen || state.player.bedLevel || 1;
  const refCost = box.paidDream || getBlindBoxCost(bedLv, false).dream;

  if (outcome.subKind === 'dream_jackpot') {
    const mult = 1.5 + rngFn() * 0.7;
    const gain = Math.round(refCost * mult);
    state.player.dream += gain;
    state.stats.dreamEarned += gain;
    pushEvent(state, `盲盒爆出梦能暴击：+${gain} 梦能！`, 'coin');
    pushFx(state, { kind: 'text', space: 'tile', x: box.tile.x, y: box.tile.y, text: `+${gain} 梦能`, color: '#ffd86b', ttl: 1.5 });
  } else if (outcome.subKind === 'reagent_crate') {
    const gain = Math.max(4, Math.round(Math.pow(2, bedLv - 1) * 2.5));
    state.player.reagent += gain;
    state.stats.reagentEarned += gain;
    pushEvent(state, `盲盒开出浓缩试剂箱：+${gain} 试剂！`, 'coin');
    pushFx(state, { kind: 'text', space: 'tile', x: box.tile.x, y: box.tile.y, text: `+${gain} 试剂`, color: '#63e0c2', ttl: 1.5 });
  } else if (outcome.subKind === 'door_shield') {
    const heal = Math.round(state.player.doorMaxHp * 0.5);
    state.player.doorHp = Math.min(state.player.doorMaxHp, state.player.doorHp + heal);
    syncRoomDoor(state, state.player.roomId, state.player.doorHp, state.player.doorMaxHp);
    internals.player.purifyUntil = Math.max(internals.player.purifyUntil || 0, state.now + 8);
    for (const ns of internals.monsters.values()) {
      if (Array.isArray(ns.dots)) ns.dots = ns.dots.filter((d) => d.roomId !== state.player.roomId);
    }
    pushEvent(state, `盲盒开出气密急救罐：门体瞬回 ${heal} 点并净化 8 秒！`, 'shower');
    pushFx(state, { kind: 'text', space: 'door', x: 0, y: 0, text: '急救护盾', color: '#8fd8ff', ttl: 1.5 });
  } else {
    internals.player.overclockUntil = Math.max(internals.player.overclockUntil || 0, state.now + 15);
    pushEvent(state, '盲盒开出催化超频剂：全房炮台攻速 +45%，持续 15 秒！', 'reaction');
    pushFx(state, { kind: 'skill', space: 'tile', x: box.tile.x, y: box.tile.y, text: '全房超频 +45%', color: '#ff9af2', ttl: 1.6 });
  }
}

function applyBoxOutcomeForRoommate(state, roommate, rs, box, outcome, rngFn) {
  const index = roommate.buildings.indexOf(box);
  if (index < 0) return;
  if (outcome.kind === 'building') {
    const isSpec = isSpecialFacilityType(outcome.type);
    const paid = box.paidDream || CONFIG.blindBox.baseCost;
    const spawned = {
      id: box.id,
      type: outcome.type,
      level: outcome.level || 1,
      tile: { x: box.tile.x, y: box.tile.y },
      disabledUntil: 0,
      overheat: 0,
      immuneUntil: 0,
      isStarter: false,
      fromBlindBox: true,
      blindBoxPaidDream: paid,
      invested: isSpec ? { dream: 0, reagent: 0 } : { dream: paid, reagent: 0 },
    };
    if (isSeriesTowerType(outcome.type)) {
      spawned.stage = outcome.stage || 1;
      setSeriesUnlocked(roommate, outcome.type, spawned.stage);
    }
    roommate.buildings[index] = spawned;
    if (spawned.type === 'titanium_seal_pump') {
      refreshRoommateDoorMaxHp(state, roommate, false);
    }
    return;
  }

  roommate.buildings.splice(index, 1);
  const bedLv = box.bedLevelAtOpen || roommate.bedLevel || 1;
  const refCost = box.paidDream || getBlindBoxCost(bedLv, false).dream;
  if (outcome.subKind === 'dream_jackpot') {
    roommate.dream += Math.round(refCost * (1.5 + rngFn() * 0.7));
  } else if (outcome.subKind === 'reagent_crate') {
    roommate.reagent += Math.max(4, Math.round(Math.pow(2, bedLv - 1) * 2.5));
  } else if (outcome.subKind === 'door_shield') {
    roommate.doorHp = Math.min(roommate.maxDoorHp, roommate.doorHp + Math.round(roommate.maxDoorHp * 0.5));
    rs.purifyUntil = Math.max(rs.purifyUntil || 0, state.now + 8);
    syncRoomDoor(state, roommate.roomId, roommate.doorHp, roommate.maxDoorHp);
  } else {
    rs.overclockUntil = Math.max(rs.overclockUntil || 0, state.now + 15);
  }
}

export function placeRoommateBlindBox(state, roommate, rs, tile) {
  if (!roommate || !tile) return false;
  const hasVending = roommate.buildings.some(
    (b) => b && b.type === 'blindbox_vending' && b.disabledUntil <= state.now,
  );
  const freeCharges = rs.freeBlindBoxes || 0;
  if (freeCharges <= 0 && state.now < (rs.blindBoxReadyAt || 0)) return false;
  const regular = getBlindBoxCost(roommate.bedLevel || 1, hasVending);
  if (freeCharges <= 0 && (roommate.dream || 0) < regular.dream) return false;

  if (freeCharges > 0) {
    rs.freeBlindBoxes = Math.max(0, freeCharges - 1);
  } else {
    roommate.dream -= regular.dream;
    rs.blindBoxReadyAt = state.now + (CONFIG.blindBox?.cooldown || 12);
  }
  rs.buildingSeq = (rs.buildingSeq || roommate.buildings.length || 1) + 1;
  roommate.buildings.push({
    id: `${roommate.id}-b-${rs.buildingSeq}`,
    type: 'blind_box',
    level: 1,
    tile: { x: tile.x, y: tile.y },
    disabledUntil: 0,
    overheat: 0,
    immuneUntil: 0,
    isStarter: false,
    invested: { dream: freeCharges > 0 ? 0 : regular.dream, reagent: 0 },
    openAt: state.now + (CONFIG.blindBox?.openDelay || 0.65),
    paidDream: freeCharges > 0 ? Math.round(regular.dream * 0.5) : regular.dream,
    isFreeMini: freeCharges > 0,
    bedLevelAtOpen: roommate.bedLevel || 1,
  });
  return true;
}

export function tickBlindBoxes(state) {
  if (!state || (state.phase !== 'prep' && state.phase !== 'night')) return;
  const internals = getInternals(state);
  const rngFn = () => internals.blindBoxRng();

  if (state.player?.inBed && Array.isArray(state.buildings)) {
    const dueBoxes = state.buildings.filter((b) => b && b.type === 'blind_box' && state.now >= (b.openAt || 0));
    for (const box of dueBoxes) {
      const outcome = resolveBoxBuilding({
        box,
        buildings: state.buildings,
        bedLevel: box.bedLevelAtOpen || state.player.bedLevel || 1,
        acidUnlocked: state.acidUnlocked || 1,
        unlockedHolder: state,
        rngFn,
      });
      applyBoxOutcomeForPlayer(state, box, outcome, rngFn);
    }
  }

  for (const rm of state.roommates || []) {
    if (!rm || !rm.alive || !rm.inBed || !Array.isArray(rm.buildings)) continue;
    const dueBoxes = rm.buildings.filter((b) => b && b.type === 'blind_box' && state.now >= (b.openAt || 0));
    if (!dueBoxes.length) continue;
    const rs = roommateState(state, rm.id);
    for (const box of dueBoxes) {
      const outcome = resolveBoxBuilding({
        box,
        buildings: rm.buildings,
        bedLevel: box.bedLevelAtOpen || rm.bedLevel || 1,
        acidUnlocked: rm.acidUnlocked || 1,
        unlockedHolder: rm,
        rngFn,
      });
      applyBoxOutcomeForRoommate(state, rm, rs, box, outcome, rngFn);
    }
  }
}

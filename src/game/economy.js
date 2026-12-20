// 经济与玩家操作：冷凝床/矿机/层析仪/特殊设施产出、床与门升级、自动回血、维修、淋浴。

import {
  CONFIG,
  getRunDifficultyProfile,
  getBedUpgradeCost,
  getBlindBoxCost,
  getBuildingSellRefund,
  getDeviceStats,
  getDoorRegenPct,
  getDoorRepairCost,
  getDoorUpgradeCost,
  getRoom,
  getSpecialFacilityStats,
} from '../content/index.js';
import { getInternals, roommateState } from './internals.js';
import { isNear } from './geometry.js';
import { pushEvent, pushFx } from './fx.js';

export function ensurePlayable(state) {
  if (!state || (state.phase !== 'prep' && state.phase !== 'night')) {
    return { ok: false, error: '本局已经结束' };
  }
  return { ok: true };
}

export function ensureInBed(state) {
  if (!state || !state.player || !state.player.inBed || !state.roomId) {
    return { ok: false, error: '请先进入空宿舍并躺上冷凝床' };
  }
  return { ok: true };
}

export function syncRoomDoor(state, roomId, doorHp, doorMaxHp) {
  if (!state || !state.rooms || !roomId || !state.rooms[roomId]) return;
  const entry = state.rooms[roomId];
  entry.doorHp = Math.max(0, Number(doorHp) || 0);
  if (doorMaxHp !== undefined) {
    entry.doorMaxHp = Math.max(1, Number(doorMaxHp) || entry.doorMaxHp || 1);
  }
  if (entry.doorHp <= 0 && entry.locked) {
    entry.breached = true;
  }
}

export function computeDoorMaxHp(state, doorLevel, buildings = []) {
  const lv = Math.max(1, Math.min(CONFIG.door.maxLevel, Math.floor(Number(doorLevel) || 1)));
  const base = CONFIG.door.hp[lv] || 200;
  const dailyMult = state?.dailyEffects?.doorHpMult || 1;
  let pumpBonus = 0;
  if (Array.isArray(buildings)) {
    for (const b of buildings) {
      if (!b || b.type !== 'titanium_seal_pump') continue;
      const stats = getSpecialFacilityStats('titanium_seal_pump', b.level || 1);
      pumpBonus += stats?.doorHpBonus || 0;
    }
  }
  pumpBonus = Math.min(1.2, pumpBonus);
  return Math.max(1, Math.round(base * dailyMult * (1 + pumpBonus)));
}

export function refreshPlayerDoorMaxHp(state, fullHeal = false) {
  if (!state || !state.player) return;
  const newMax = computeDoorMaxHp(state, state.player.doorLevel, state.buildings);
  const oldMax = state.player.doorMaxHp || newMax;
  state.player.doorMaxHp = newMax;
  if (fullHeal) {
    state.player.doorHp = newMax;
  } else if (newMax > oldMax) {
    state.player.doorHp = Math.min(newMax, state.player.doorHp + (newMax - oldMax));
  } else {
    state.player.doorHp = Math.min(newMax, state.player.doorHp);
  }
  syncRoomDoor(state, state.player.roomId, state.player.doorHp, state.player.doorMaxHp);
}

export function refreshRoommateDoorMaxHp(state, roommate, fullHeal = false) {
  if (!roommate) return;
  const newMax = computeDoorMaxHp(state, roommate.doorLevel, roommate.buildings);
  const oldMax = roommate.maxDoorHp || newMax;
  roommate.maxDoorHp = newMax;
  if (fullHeal) {
    roommate.doorHp = newMax;
  } else if (newMax > oldMax) {
    roommate.doorHp = Math.min(newMax, roommate.doorHp + (newMax - oldMax));
  } else {
    roommate.doorHp = Math.min(newMax, roommate.doorHp);
  }
  if (roommate.roomId) {
    syncRoomDoor(state, roommate.roomId, roommate.doorHp, roommate.maxDoorHp);
  }
}

export function canPayCost(state, cost) {
  if (!cost) return { ok: true };
  const dream = Number(cost.dream) || 0;
  const reagent = Number(cost.reagent) || 0;
  if (state.player.dream < dream) return { ok: false, error: '梦能不足' };
  if (state.player.reagent < reagent) return { ok: false, error: '试剂不足' };
  return { ok: true };
}

export function payCost(state, cost) {
  if (!cost) return;
  state.player.dream = Math.max(0, state.player.dream - (Number(cost.dream) || 0));
  state.player.reagent = Math.max(0, state.player.reagent - (Number(cost.reagent) || 0));
}

export function refundCost(state, cost) {
  if (!cost) return;
  state.player.dream += Number(cost.dream) || 0;
  state.player.reagent += Number(cost.reagent) || 0;
}

export function addInvested(building, cost) {
  if (!building.invested) building.invested = { dream: 0, reagent: 0 };
  building.invested.dream += Number(cost.dream) || 0;
  building.invested.reagent += Number(cost.reagent) || 0;
}

export function investedRefund(building) {
  return getBuildingSellRefund(building);
}

export function getDreamMultiplier(state) {
  const internals = getInternals(state);
  if (internals.player.dreamMultUntil > state.now) return internals.player.dreamMult;
  return 1;
}

/**
 * 玩家与 AI 共用的单房经济速率计算（未乘难度/队友系数）。
 */
export function computeRoomEconomyRates(state, bedLevel, buildings = [], dreamMult = 1) {
  const now = state?.now || 0;
  const bedIncome = CONFIG.bed.income[bedLevel] || 0;
  let nmrMult = 1;
  let extraDream = 0;
  let mineIncome = 0;
  let reagentPerSec = 0;

  const teslas = [];
  for (const b of buildings) {
    if (!b || b.disabledUntil > now) continue;
    if (b.type === 'tesla_coil') teslas.push(b);
  }

  for (const building of buildings) {
    if (!building || building.disabledUntil > now) continue;
    if (building.type === 'analyzer') {
      reagentPerSec += getDeviceStats('analyzer', building.level).reagentPerSec || 0;
    } else if (building.type === 'dream_mine') {
      let yieldPerSec = getDeviceStats('dream_mine', building.level).dreamPerSec || 0;
      if (teslas.some((t) => isNear(state, building, t))) {
        yieldPerSec *= 1.35;
      }
      mineIncome += yieldPerSec;
    } else if (building.type === 'nmr_reactor') {
      const stats = getSpecialFacilityStats('nmr_reactor', building.level);
      nmrMult += Math.max(0, (stats?.incomeMult || 1) - 1);
    } else if (building.type === 'soxhlet_extractor') {
      const stats = getSpecialFacilityStats('soxhlet_extractor', building.level);
      extraDream += bedIncome * (stats?.bedDreamShare || 0);
      reagentPerSec += stats?.reagentPerSec || 0;
    } else if (building.type === 'dream_loan_terminal') {
      const stats = getSpecialFacilityStats('dream_loan_terminal', building.level);
      extraDream += bedIncome * (stats?.bedDreamShare || 0);
    } else if (building.type === 'expired_litmus_box') {
      const stats = getSpecialFacilityStats('expired_litmus_box', building.level);
      reagentPerSec += stats?.reagentPerSec || 0;
    }
  }

  const dreamPerSec = (bedIncome * dreamMult + mineIncome) * nmrMult + extraDream;
  return { dreamPerSec, reagentPerSec, bedIncome, nmrMult };
}

// UI / getPreviewStats 用的当前收入（每秒）
export function getIncomeRates(state) {
  if (!state || !state.player || !state.player.inBed) {
    return { dreamPerSec: 0, reagentPerSec: 0 };
  }
  const difficulty = getRunDifficultyProfile(state);
  const dailyEconomyMult =
    state.dailyEffects && Number.isFinite(Number(state.dailyEffects.economyMult))
      ? Number(state.dailyEffects.economyMult)
      : 1;
  const base = computeRoomEconomyRates(
    state,
    state.player.bedLevel,
    state.buildings,
    getDreamMultiplier(state),
  );
  return {
    dreamPerSec: base.dreamPerSec * difficulty.economyMult * dailyEconomyMult,
    reagentPerSec: base.reagentPerSec * difficulty.economyMult * dailyEconomyMult,
  };
}

export function formatYieldAmount(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n >= 1000000) return `+${(n / 1000000).toFixed(1)}M`;
  if (n >= 10000) return `+${(n / 1000).toFixed(1)}k`;
  if (n >= 1000) return `+${(n / 1000).toFixed(2).replace(/\.?0+$/, '')}k`;
  if (n >= 10) return `+${Math.round(n)}`;
  if (Math.abs(n - Math.round(n)) < 0.05) return `+${Math.round(n)}`;
  return `+${n.toFixed(1)}`;
}

function emitPlayerYieldPopups(state, dt) {
  if (!state || !state.player || !state.player.inBed || !state.player.roomId) return;
  const internals = getInternals(state);
  const timers = internals.yieldTimers;
  const accum = internals.yieldAccum;
  const room = getRoom(state.player.roomId);
  if (!room) return;

  const difficulty = getRunDifficultyProfile(state);
  const dailyEcon =
    state.dailyEffects && Number.isFinite(Number(state.dailyEffects.economyMult))
      ? Number(state.dailyEffects.economyMult)
      : 1;
  const econMult = (difficulty.economyMult || 1) * dailyEcon;
  const dreamMult = getDreamMultiplier(state);
  const now = state.now;
  const buildings = state.buildings || [];

  let nmrMult = 1;
  const teslas = [];
  for (const b of buildings) {
    if (!b || b.disabledUntil > now) continue;
    if (b.type === 'tesla_coil') teslas.push(b);
    if (b.type === 'nmr_reactor') {
      const st = getSpecialFacilityStats('nmr_reactor', b.level);
      nmrMult += Math.max(0, (st?.incomeMult || 1) - 1);
    }
  }

  const pushYield = (key, resource, x, y, ratePerSec, stagger = 0) => {
    if (!(ratePerSec > 0)) return;
    const prev = timers.has(key) ? timers.get(key) : (0.55 + (stagger % 5) * 0.14);
    const next = prev - dt;
    if (next > 0) {
      timers.set(key, next);
      return;
    }
    const interval = 1.05;
    timers.set(key, interval);
    const text = formatYieldAmount(ratePerSec * interval);
    if (!text) return;
    pushFx(state, {
      kind: 'yield',
      resource,
      space: 'tile',
      x,
      y,
      text,
      color: resource === 'reagent' ? '#63f2cf' : '#ffd86b',
      ttl: 1.0,
    });
  };

  // 1. 冷凝床上方浮动产能数值（[梦能图标]+x）
  const bedRate = (CONFIG.bed.income[state.player.bedLevel] || 0) * dreamMult * nmrMult * econMult;
  const bedX = room.bed.x + (room.bed.w - 1) * 0.5;
  const bedY = room.bed.y - 0.15;
  pushYield('bed', 'dream', bedX, bedY, bedRate, 0);

  // 2. 矿机、层析仪、取款机（累积结算）及产能特殊设施上方浮动 [图标]+x
  const rawBed = CONFIG.bed.income[state.player.bedLevel] || 0;
  for (let i = 0; i < buildings.length; i += 1) {
    const b = buildings[i];
    if (!b || !b.tile || b.disabledUntil > now) continue;
    const px = b.tile.x;
    const py = b.tile.y - 0.25;
    if (b.type === 'dream_mine') {
      let yieldRate = getDeviceStats('dream_mine', b.level).dreamPerSec || 0;
      if (teslas.some((t) => isNear(state, b, t))) yieldRate *= 1.35;
      pushYield(`mine:${b.id}`, 'dream', px, py, yieldRate * nmrMult * econMult, i + 1);
    } else if (b.type === 'analyzer') {
      const rate = (getDeviceStats('analyzer', b.level).reagentPerSec || 0) * econMult;
      pushYield(`ana:${b.id}`, 'reagent', px, py, rate, i + 1);
    } else if (b.type === 'soxhlet_extractor') {
      const st = getSpecialFacilityStats('soxhlet_extractor', b.level);
      const dRate = rawBed * (st?.bedDreamShare || 0) * econMult;
      const rRate = (st?.reagentPerSec || 0) * econMult;
      pushYield(`sox-d:${b.id}`, 'dream', px - 0.22, py, dRate, i + 1);
      pushYield(`sox-r:${b.id}`, 'reagent', px + 0.22, py, rRate, i + 3);
    } else if (b.type === 'dream_loan_terminal') {
      const st = getSpecialFacilityStats('dream_loan_terminal', b.level);
      pushYield(`loan:${b.id}`, 'dream', px, py, rawBed * (st?.bedDreamShare || 0) * econMult, i + 2);
    } else if (b.type === 'expired_litmus_box') {
      const st = getSpecialFacilityStats('expired_litmus_box', b.level);
      pushYield(`litmus:${b.id}`, 'reagent', px, py, (st?.reagentPerSec || 0) * econMult, i + 2);
    } else if (b.type === 'atm') {
      const accKey = `atm:${b.id}`;
      const acc = accum.get(accKey);
      if (acc && acc.amount >= 0.5 && now >= acc.flushAt) {
        const text = formatYieldAmount(acc.amount);
        acc.amount = 0;
        acc.flushAt = now + 0.85;
        if (text) {
          pushFx(state, {
            kind: 'yield',
            resource: 'dream',
            space: 'tile',
            x: px,
            y: py,
            text,
            color: '#ffd86b',
            ttl: 1.0,
          });
        }
      }
    }
  }
}

export function tickEconomy(state, dt) {
  const income = getIncomeRates(state);
  const dream = income.dreamPerSec * dt;
  const reagent = income.reagentPerSec * dt;
  if (dream > 0) {
    state.player.dream += dream;
    state.stats.dreamEarned += dream;
  }
  if (reagent > 0) {
    state.player.reagent += reagent;
    state.stats.reagentEarned += reagent;
  }
  emitPlayerYieldPopups(state, dt);
}

// 「臭气锁修」等技能会在一段时间内锁住维修与升级
export function isRepairLocked(state) {
  return state.activeNightmares.some(
    (nightmare) =>
      nightmare.state !== 'dead' &&
      nightmare.statuses &&
      nightmare.statuses.repairLockUntil > state.now,
  );
}

// 气密门自动回血（方案 B：按门级从前期 2%–10%/s 成长至后期 15%–20%/s，受锁修暂停）
export function tickDoorRegen(state, dt) {
  if (!state || state.phase !== 'night' || isRepairLocked(state)) return;
  const internals = getInternals(state);
  const idleDelay = CONFIG.door.regenIdleDelay ?? 3;

  if (
    state.player &&
    state.player.inBed &&
    state.player.doorHp > 0 &&
    state.player.doorHp < state.player.doorMaxHp
  ) {
    const lastHit = internals.player.lastDoorHitAt ?? -1e9;
    const isIdle = state.now - lastHit >= idleDelay;
    const pct = getDoorRegenPct(state.player.doorLevel, isIdle);
    state.player.doorHp = Math.min(
      state.player.doorMaxHp,
      state.player.doorHp + state.player.doorMaxHp * pct * dt,
    );
    syncRoomDoor(state, state.player.roomId, state.player.doorHp, state.player.doorMaxHp);
  }

  for (const rm of state.roommates || []) {
    if (!rm || !rm.alive || !rm.inBed || !rm.roomId) continue;
    if (rm.doorHp <= 0 || rm.doorHp >= rm.maxDoorHp) continue;
    const rs = roommateState(state, rm.id);
    const lastHit = rs.lastDoorHitAt ?? -1e9;
    const isIdle = state.now - lastHit >= idleDelay;
    const pct = getDoorRegenPct(rm.doorLevel, isIdle);
    rm.doorHp = Math.min(rm.maxDoorHp, rm.doorHp + rm.maxDoorHp * pct * dt);
    syncRoomDoor(state, rm.roomId, rm.doorHp, rm.maxDoorHp);
  }
}

export function getPlayerBlindBoxInfo(state) {
  if (!state || !state.player) {
    return { cost: getBlindBoxCost(1, false), cooldown: 0, freeCharges: 0, hasVending: false };
  }
  const internals = getInternals(state);
  const hasVending = (state.buildings || []).some(
    (b) => b && b.type === 'blindbox_vending' && b.disabledUntil <= state.now,
  );
  const freeCharges = internals.player.freeBlindBoxes || 0;
  const cooldown = Math.max(0, (internals.player.blindBoxReadyAt || 0) - state.now);
  const regularCost = getBlindBoxCost(state.player.bedLevel || 1, hasVending);
  return {
    cost: freeCharges > 0 ? { dream: 0, reagent: 0 } : regularCost,
    regularCost,
    cooldown,
    freeCharges,
    hasVending,
  };
}

export function upgradeBed(state) {
  const playable = ensurePlayable(state);
  if (!playable.ok) return playable;
  const inBed = ensureInBed(state);
  if (!inBed.ok) return inBed;
  const nextLevel = state.player.bedLevel + 1;
  if (nextLevel > CONFIG.bed.maxLevel) return { ok: false, error: '冷凝床已达到最高等级' };
  const gate = CONFIG.bed.doorGate[nextLevel];
  if (gate && state.player.doorLevel < gate) {
    return { ok: false, error: `需要气密门达到 ${gate} 级才能继续升级冷凝床` };
  }
  const cost = getBedUpgradeCost(state.player.bedLevel) || { dream: 0, reagent: 0 };
  const afford = canPayCost(state, cost);
  if (!afford.ok) return afford;
  payCost(state, cost);
  state.player.bedLevel = nextLevel;
  pushEvent(state, `冷凝床升级到 ${nextLevel} 级。`, 'upgrade');
  pushFx(state, {
    kind: 'text',
    space: 'tile',
    x: 0,
    y: 0,
    text: `床 Lv.${nextLevel}`,
    color: '#8fd8ff',
    ttl: 1.1,
  });
  return { ok: true, level: nextLevel };
}

export function upgradeDoor(state) {
  const playable = ensurePlayable(state);
  if (!playable.ok) return playable;
  const inBed = ensureInBed(state);
  if (!inBed.ok) return inBed;
  if (isRepairLocked(state)) return { ok: false, error: '门被臭气锁住，暂时无法维修或升级' };
  const nextLevel = state.player.doorLevel + 1;
  if (nextLevel > CONFIG.door.maxLevel) return { ok: false, error: '气密门已达到最高等级' };
  const cost = getDoorUpgradeCost(state.player.doorLevel) || { dream: 0, reagent: 0 };
  const afford = canPayCost(state, cost);
  if (!afford.ok) return afford;
  payCost(state, cost);
  state.player.doorLevel = nextLevel;
  refreshPlayerDoorMaxHp(state, true);
  pushEvent(state, `气密门升级到 ${nextLevel} 级，门体恢复完整。`, 'upgrade');
  pushFx(state, {
    kind: 'text',
    space: 'door',
    x: 0,
    y: 0,
    text: `门 Lv.${nextLevel}`,
    color: '#ffc75a',
    ttl: 1.2,
  });
  return { ok: true, level: nextLevel };
}

export function repairDoor(state) {
  const playable = ensurePlayable(state);
  if (!playable.ok) return playable;
  const inBed = ensureInBed(state);
  if (!inBed.ok) return inBed;
  if (isRepairLocked(state)) return { ok: false, error: '门被臭气锁住，暂时无法维修' };
  const missing = state.player.doorMaxHp - state.player.doorHp;
  if (missing <= 0) return { ok: false, error: '气密门状态良好，无需维修' };
  const cost = {
    dream: getDoorRepairCost(state.player.doorLevel, missing, state.player.doorMaxHp),
    reagent: 0,
  };
  const afford = canPayCost(state, cost);
  if (!afford.ok) return afford;
  payCost(state, cost);
  state.player.doorHp = state.player.doorMaxHp;
  syncRoomDoor(state, state.player.roomId, state.player.doorHp, state.player.doorMaxHp);
  state.stats.repairs += 1;
  pushEvent(state, `维修气密门（${Math.round(missing)} 点）。`, 'repair');
  pushFx(state, { kind: 'text', space: 'door', x: 0, y: 0, text: '维修', color: '#7ed9a7', ttl: 1 });
  return { ok: true, repaired: Math.round(missing) };
}

export function useShower(state) {
  const playable = ensurePlayable(state);
  if (!playable.ok) return playable;
  const inBed = ensureInBed(state);
  if (!inBed.ok) return inBed;
  if (state.now < state.player.showerReadyAt) {
    return { ok: false, error: `淋浴冷却中（${Math.ceil(state.player.showerReadyAt - state.now)} 秒）` };
  }
  const missing = state.player.doorMaxHp - state.player.doorHp;
  if (missing <= 0) return { ok: false, error: '气密门状态良好，不需要淋浴' };
  const heal = Math.round(state.player.doorMaxHp * CONFIG.shower.healPct);
  state.player.doorHp = Math.min(state.player.doorMaxHp, state.player.doorHp + heal);
  syncRoomDoor(state, state.player.roomId, state.player.doorHp, state.player.doorMaxHp);
  state.player.showerReadyAt = state.now + CONFIG.shower.cooldown;
  const internals = getInternals(state);
  internals.player.purifyUntil = state.now + CONFIG.shower.purifySeconds;
  // 淋浴冲掉门上的持续伤害
  for (const ns of internals.monsters.values()) {
    if (Array.isArray(ns.dots)) ns.dots = ns.dots.filter((dot) => dot.roomId !== state.player.roomId);
  }
  pushEvent(state, `冲了个战斗澡，门体回复 ${heal} 点。`, 'shower');
  pushFx(state, { kind: 'text', space: 'door', x: 0, y: 0, text: '淋浴', color: '#8fd8ff', ttl: 1.2 });
  return { ok: true, healed: heal, readyAt: state.player.showerReadyAt };
}

// 供测试 / UI 判断淋浴冷却
export function getShowerRemaining(state) {
  return Math.max(0, state.player.showerReadyAt - state.now);
}

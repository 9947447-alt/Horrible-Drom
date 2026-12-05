// 经济与玩家操作：冷凝床/层析仪产出、床与门升级、维修、淋浴。

import { CONFIG, DIFFICULTIES, getBedUpgradeCost, getDoorUpgradeCost, getDeviceStats } from '../content/index.js';
import { getInternals } from './internals.js';
import { isNear } from './geometry.js';
import { pushEvent, pushFx } from './fx.js';
import { hasReaction } from './reactions.js';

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

// 拆除返还：按累计投入的 50% 计算
export function investedRefund(building) {
  const invested = building.invested || { dream: 0, reagent: 0 };
  return {
    dream: Math.floor((invested.dream || 0) * CONFIG.sellRefund),
    reagent: Math.floor((invested.reagent || 0) * CONFIG.sellRefund),
  };
}

export function getDreamMultiplier(state) {
  const internals = getInternals(state);
  if (internals.player.dreamMultUntil > state.now) return internals.player.dreamMult;
  return 1;
}

// UI / getPreviewStats 用的当前收入（每秒）
export function getIncomeRates(state) {
  if (!state || !state.player || !state.player.inBed) {
    return { dreamPerSec: 0, reagentPerSec: 0 };
  }
  const difficulty = DIFFICULTIES[state.difficulty] || DIFFICULTIES.normal;
  // v2.1 每日修饰词：economyMult 只影响收入，不影响价格（classic 恒为 1）
  const dailyEconomyMult =
    state.dailyEffects && Number.isFinite(Number(state.dailyEffects.economyMult))
      ? Number(state.dailyEffects.economyMult)
      : 1;
  const bedIncome = CONFIG.bed.income[state.player.bedLevel] || 0;
  let mineIncome = 0;
  let reagentPerSec = 0;
  const piezo = hasReaction(state, 'piezo_mining');
  const teslas = piezo ? state.buildings.filter((b) => b.type === 'tesla_coil' && b.disabledUntil <= state.now) : [];
  for (const building of state.buildings) {
    if (building.disabledUntil > state.now) continue;
    if (building.type === 'analyzer') {
      reagentPerSec += getDeviceStats('analyzer', building.level).reagentPerSec || 0;
    } else if (building.type === 'dream_mine') {
      let yieldPerSec = getDeviceStats('dream_mine', building.level).dreamPerSec || 0;
      if (piezo && teslas.some((t) => isNear(state, building, t))) {
        yieldPerSec *= 1.35;
      }
      mineIncome += yieldPerSec;
    }
  }
  return {
    dreamPerSec: (bedIncome * getDreamMultiplier(state) + mineIncome) * difficulty.economyMult * dailyEconomyMult,
    reagentPerSec: reagentPerSec * difficulty.economyMult * dailyEconomyMult,
  };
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
  state.player.doorMaxHp = CONFIG.door.hp[nextLevel];
  state.player.doorHp = state.player.doorMaxHp;
  syncRoomDoor(state, state.player.roomId, state.player.doorHp, state.player.doorMaxHp);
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
    dream: Math.max(CONFIG.repair.minCost, Math.ceil(missing * CONFIG.repair.costPerHp)),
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


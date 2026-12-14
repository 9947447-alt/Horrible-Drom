// 模拟主循环：60Hz 固定子步推进准备/夜晚、刷怪、战斗、压力、胜负。

import { BUILD_DEFS, getSpecialFacilityStats } from '../content/index.js';
import { getInternals } from './internals.js';
import { pruneFx, pushEvent } from './fx.js';
import { getIncomeRates, getPlayerBlindBoxInfo, tickDoorRegen, tickEconomy } from './economy.js';
import { getVentThreatReduction, tickDevices } from './devices.js';
import { isTowerType, tickPendingBombs, tickTowers } from './combat.js';
import { tickBlindBoxes } from './blindbox.js';
import {
  applyPressureLevels,
  hasPendingNightmare,
  tickMinions,
  tickNightmares,
  tickSpawns,
} from './nightmare.js';
import { tickRoommates } from './roommates.js';
import { tickSocial } from './social.js';
import { tickPressure } from './pressure.js';
import { finishRun } from './result.js';
import { getAvailableAcidStages, getBuildLimit } from './build.js';
import { tickMovement } from './movement.js';

const SUBSTEP = 1 / 60;
// 极端 dt（例如切后台回来）保护：最多补算 300 秒，其余丢弃。
const MAX_STEP_SECONDS = 300;

export function step(state, dt) {
  if (!state || (state.phase !== 'prep' && state.phase !== 'night') || state.paused) return state;
  let left = Number(dt);
  if (!Number.isFinite(left) || left <= 0) return state;
  left = Math.min(left, MAX_STEP_SECONDS);
  while (left > 1e-9 && (state.phase === 'prep' || state.phase === 'night')) {
    const sub = Math.min(SUBSTEP, left);
    tick(state, sub);
    left -= sub;
  }
  return state;
}

function enterNight(state) {
  state.phase = 'night';
  state.prepRemaining = 0;
  if (state.player && !state.player.inBed) {
    pushEvent(state, '熄灯了！梦魇正从楼梯间上来，快找空宿舍上床！', 'warning');
  } else {
    pushEvent(state, '熄灯了。梦魇正在走廊里醒来，守住气密门。', 'warning');
  }
}

function updatePlayerThreat(state) {
  if (!state.player || !state.player.inBed) {
    state.player.threat = 1;
    return;
  }
  const towerCount = state.buildings.filter((building) => isTowerType(building.type)).length;
  const ventReduction = getVentThreatReduction(state);
  let loanThreat = 0;
  for (const b of state.buildings) {
    if (b && b.type === 'dream_loan_terminal' && b.disabledUntil <= state.now) {
      loanThreat += getSpecialFacilityStats('dream_loan_terminal', b.level)?.threatBonus || 1.8;
    }
  }
  const base = 2.4 + towerCount * 0.35 + state.player.bedLevel * 0.12 + loanThreat;
  state.player.threat = Math.max(0.6, base * (1 - Math.min(0.5, ventReduction)));
}

function cleanupEntities(state) {
  for (let i = state.activeNightmares.length - 1; i >= 0; i -= 1) {
    if (state.activeNightmares[i].state === 'dead') state.activeNightmares.splice(i, 1);
  }
  for (let i = state.minions.length - 1; i >= 0; i -= 1) {
    if (!state.minions[i].alive) state.minions.splice(i, 1);
  }
}

function checkVictory(state) {
  if (state.activeNightmares.length === 0 && !hasPendingNightmare(state)) {
    finishRun(state, 'victory', '所有梦魇都被滴定干净');
  }
}

function tick(state, dt) {
  state.now += dt;

  // ---------- 准备阶段：角色走位抢房；上床后立即产梦能 ----------
  if (state.phase === 'prep') {
    state.prepRemaining = Math.max(0, state.prepRemaining - dt);
    tickMovement(state, dt);
    if (state.player && state.player.inBed) {
      tickEconomy(state, dt);
    }
    tickRoommates(state, dt);
    tickBlindBoxes(state);
    if (state.prepRemaining <= 1e-9) enterNight(state);
    pruneFx(state);
    return;
  }

  // ---------- 夜晚 ----------
  state.nightElapsed += dt;
  state.clock = state.nightElapsed;

  tickMovement(state, dt);
  if (state.player && state.player.inBed) {
    tickEconomy(state, dt);
  }
  updatePlayerThreat(state);
  tickDevices(state, dt);
  tickDoorRegen(state, dt);
  tickSpawns(state);
  tickNightmares(state, dt);
  if (state.result) {
    pruneFx(state);
    return;
  }
  tickMinions(state, dt);
  tickTowers(state, dt);
  tickRoommates(state, dt);
  tickPendingBombs(state);
  tickBlindBoxes(state);
  tickSocial(state, dt);

  const newLevels = tickPressure(state, dt);
  if (newLevels.length > 0) applyPressureLevels(state, newLevels);

  cleanupEntities(state);
  pruneFx(state);

  // 门破判定：autoBed 兼容模式直接门破失败；自由走位模式破门后转入梦魇入房追击
  if (state.player && state.player.inBed && state.player.doorHp <= 0) {
    if (state.autoBed) {
      finishRun(state, 'defeat', '气密门被梦魇击破');
      return;
    }
    if (state.rooms && state.player.roomId && state.rooms[state.player.roomId]) {
      state.rooms[state.player.roomId].breached = true;
    }
  }
  checkVictory(state);
}

/**
 * UI 用的只读预览数据（收入、当前梦魇、建造上限等）。
 * activeNightmares / buildCount 均为数量，详细信息从 state 中读取。
 */
export function getPreviewStats(state) {
  const internals = getInternals(state);
  const income = getIncomeRates(state);
  const buildLimits = {};
  for (const def of BUILD_DEFS) {
    buildLimits[def.type] = getBuildLimit(state, def.type);
  }
  const pendingSpawn = !internals.mainSpawned && state.now < state.spawnAt;
  const blindBoxInfo = getPlayerBlindBoxInfo(state);
  return {
    dreamPerSec: Math.round(income.dreamPerSec * 100) / 100,
    reagentPerSec: Math.round(income.reagentPerSec * 100) / 100,
    activeNightmares: state.activeNightmares.filter((nightmare) => nightmare.state !== 'dead').length,
    buildCount: state.buildings.length,
    acidUnlocked: state.acidUnlocked,
    alkaliUnlocked: state.alkaliUnlocked,
    availableAcidStages: getAvailableAcidStages(state),
    buildLimits,
    blindBoxCost: blindBoxInfo.cost,
    blindBoxRegularCost: blindBoxInfo.regularCost,
    blindBoxCooldown: Math.round(blindBoxInfo.cooldown * 10) / 10,
    freeBlindBoxes: blindBoxInfo.freeCharges,
    doorHpPct: state.player.doorMaxHp > 0 ? state.player.doorHp / state.player.doorMaxHp : 0,
    clock: state.clock,
    nextSpawnIn: pendingSpawn ? Math.max(0, state.spawnAt - state.now) : 0,
    nextLevelXp: state.pressure.nextLevelXp,
    activeReactions: state.reactions.map((pair) => ({ id: pair.id, name: pair.name })),
    nightmarePreview: state.nightmarePreview || null,
    difficulty: state.difficulty,
  };
}


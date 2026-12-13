// 新手教程事件触发与只读状态映射层（纯逻辑、零 DOM 依赖、严禁修改游戏 state）。

import { TUTORIAL_STATUS } from './state.js';

export const GUIDED_TRIGGER_MAP = Object.freeze([
  Object.freeze({
    stepId: 'guide.p3.boarding',
    advanceType: 'event',
    advanceRef: 'player.boardedBed',
    triggerSource: '玩家在走廊靠近空宿舍冷凝床上床关门（state.player.inBed 从 false 变为 true 或 boardBed 成功）',
    outOfOrderGuard: '仅当当前步骤为 guide.p3.boarding 时推进；若进局已处于上床状态或提前触发其它事件不会跳步。',
  }),
  Object.freeze({
    stepId: 'guide.p3.dreamEconomy',
    advanceType: 'event',
    advanceRef: 'tutorial.economyBuilt',
    triggerSource: '玩家建造 1 座产能设施（dream_mine 梦晶矿机，或在该步建任意 economy 分类装置）并产出梦能',
    outOfOrderGuard: '起始随机设施不计入本步增量；仅当前步骤为 guide.p3.dreamEconomy 时响应增量或建造动作。',
  }),
  Object.freeze({
    stepId: 'guide.p3.firstTurret',
    advanceType: 'event',
    advanceRef: 'tutorial.turretBuilt',
    triggerSource: '玩家放置 1 座硅酸炮台（acid 系列或在该步建任意炮台）',
    outOfOrderGuard: '仅当当前步骤为 guide.p3.firstTurret 时响应，早先已有的炮台不会提前跳过。',
  }),
  Object.freeze({
    stepId: 'guide.p3.bedGate',
    advanceType: 'event',
    advanceRef: 'tutorial.bedGateBlocked',
    triggerSource: '尝试升级冷凝床首次被气密门等级门槛拦下（upgradeBed 返回 doorGate 失败），或已满足门等级并升床达门槛级时安全兜底触发',
    outOfOrderGuard: '仅当当前步骤为 guide.p3.bedGate 时推进；其他步骤里的门槛提示不会跨步推进。',
  }),
  Object.freeze({
    stepId: 'guide.p3.upgradeDoor',
    advanceType: 'state',
    advanceRef: 'player.doorLevelAtLeast2',
    triggerSource: '状态谓词 player.doorLevel >= 2 为真时推进',
    outOfOrderGuard: '通过状态机 evaluateState 只在当前步骤为 guide.p3.upgradeDoor 时判定，前置步骤提前升门不会跳步。',
  }),
  Object.freeze({
    stepId: 'guide.p3.reactionChain',
    advanceType: 'event',
    advanceRef: 'tutorial.reactionTriggered',
    triggerSource: '模拟层 state.reactions 真实激活新反应链（不以放置预览为准）',
    outOfOrderGuard: '以模拟层 state.reactions / stats.reactions 真实变化为唯一判据；仅在本步响应，不响应预览态。',
  }),
  Object.freeze({
    stepId: 'guide.p3.blindboxDemolish',
    advanceType: 'event',
    advanceRef: 'tutorial.blindboxAndDemolish',
    triggerSource: '本步内先开启/放置 1 次盲盒，随后拆除 1 座己方装置完成返还闭环',
    outOfOrderGuard: '本步内部追踪 blindBoxOpenedInStep；提前在前面步骤开盲盒或拆设施不计入，直接拆除未先开盲盒也不推进。',
  }),
  Object.freeze({
    stepId: 'guide.p3.nightmareRetreat',
    advanceType: 'event',
    advanceRef: 'tutorial.nightmareRetreated',
    triggerSource: '场上梦魇血量压低并首次进入 retreat 回巢状态（或在本步已被直接击杀时防死锁触发）',
    outOfOrderGuard: '仅当当前步骤为 guide.p3.nightmareRetreat 时推进；未进本步前的回巢不跳步。',
  }),
  Object.freeze({
    stepId: 'guide.p3.secondaryAndFinish',
    advanceType: 'manual',
    advanceRef: null,
    triggerSource: '玩家点击引导气泡「完成引导」或教程局进入结算相时确认完成',
    outOfOrderGuard: 'manual 步骤不响应任何游戏事件或状态谓词，防止意外自动完成。',
  }),
]);

export function evaluateTutorialPredicates(state) {
  const player = state && typeof state === 'object' ? state.player : null;
  const bedLevel = Number(player?.bedLevel) || 1;
  const doorLevel = Number(player?.doorLevel) || 1;
  return {
    'player.bedLevelAtLeast2': bedLevel >= 2,
    'player.doorLevelAtLeast2': doorLevel >= 2,
  };
}

function countPlayerType(state, type) {
  const buildings = Array.isArray(state?.buildings) ? state.buildings : [];
  let count = 0;
  for (const b of buildings) {
    if (b && b.type === type && !b.isStarter) count += 1;
  }
  return count;
}

function isEconomyDeviceType(type) {
  return type === 'dream_mine' || type === 'analyzer' || type === 'atm';
}

function isTurretBuildType(type) {
  return type === 'acid' || type === 'oxid' || type === 'chelate' || type === 'cryo_turret' || type === 'tesla_coil';
}

function isEndedState(state) {
  const phase = state?.phase;
  return phase === 'victory' || phase === 'defeat' || phase === 'result' || Boolean(state?.result);
}

/**
 * 创建新手教程事件触发桥接器。
 * 严格只读 state，绝不向游戏 state 写入任何属性；全部进度推进均通过 machine 公开接口完成。
 */
export function createTutorialTriggerBridge({ machine } = {}) {
  if (!machine || typeof machine.getSnapshot !== 'function') {
    throw new Error('createTutorialTriggerBridge: 需要提供有效的教程状态机实例');
  }

  let baselineInit = false;
  let lastRunIdentity = '';
  let prevInBed = false;
  let prevMineCount = 0;
  let prevAcidCount = 0;
  let prevTotalBuilds = 0;
  let prevReactionCount = 0;
  let prevReactionStats = 0;
  let prevKills = 0;
  let prevRetreatingCount = 0;

  let trackedStepId = null;
  let blindBoxOpenedInStep = false;
  let knownBlindBoxIds = new Set();
  let bedGateAttempted = false;

  function resetStepLocalFlags(stepId, state = null) {
    if (trackedStepId === stepId) return;
    trackedStepId = stepId;
    blindBoxOpenedInStep = false;
    bedGateAttempted = false;
    knownBlindBoxIds = new Set();
    if (state && Array.isArray(state.buildings)) {
      for (const b of state.buildings) {
        if (b && b.id && (b.type === 'blind_box' || b.fromBlindBox)) {
          knownBlindBoxIds.add(b.id);
        }
      }
    }
  }

  function syncBaselineFromState(state) {
    const runIdentity = `${state?.mode || ''}|${state?.seed ?? ''}|${state?.autoBed ? 1 : 0}`;
    if (!baselineInit || runIdentity !== lastRunIdentity) {
      baselineInit = true;
      lastRunIdentity = runIdentity;
      prevInBed = Boolean(state?.player?.inBed);
      prevMineCount = countPlayerType(state, 'dream_mine');
      prevAcidCount = countPlayerType(state, 'acid');
      prevTotalBuilds = Number(state?.stats?.builds) || 0;
      prevReactionCount = Array.isArray(state?.reactions) ? state.reactions.length : 0;
      prevReactionStats = Number(state?.stats?.reactions) || 0;
      prevKills = Number(state?.stats?.kills) || 0;
      prevRetreatingCount = Array.isArray(state?.activeNightmares)
        ? state.activeNightmares.filter((n) => n && n.state === 'retreat').length
        : 0;
    }
  }

  function reset() {
    baselineInit = false;
    lastRunIdentity = '';
    prevInBed = false;
    prevMineCount = 0;
    prevAcidCount = 0;
    prevTotalBuilds = 0;
    prevReactionCount = 0;
    prevReactionStats = 0;
    prevKills = 0;
    prevRetreatingCount = 0;
    trackedStepId = null;
    blindBoxOpenedInStep = false;
    knownBlindBoxIds.clear();
    bedGateAttempted = false;
  }

  function getSubPhase() {
    return {
      blindBoxOpened: blindBoxOpenedInStep,
      bedGateAttempted,
    };
  }

  function handleAction(action, state) {
    if (!action || typeof action !== 'object') {
      return { advanced: false, snapshot: machine.getSnapshot() };
    }
    const snap = machine.getSnapshot();
    if (snap.status !== TUTORIAL_STATUS.IN_PROGRESS) {
      return { advanced: false, snapshot: snap };
    }
    const step = snap.currentStep;
    const stepId = step ? step.id : null;
    resetStepLocalFlags(stepId, state);
    if (state) syncBaselineFromState(state);

    let advanced = false;

    if (action.type === 'confirmManual') {
      const res = machine.confirmManual();
      advanced = Boolean(res.advanced);
    } else if (action.type === 'boardBed' && action.ok) {
      const res = machine.handleEvent('player.boardedBed');
      advanced = Boolean(res.advanced);
      if (state) prevInBed = Boolean(state.player?.inBed);
    } else if (action.type === 'build' && action.ok) {
      if (stepId === 'guide.p3.dreamEconomy' && isEconomyDeviceType(action.buildType)) {
        advanced = Boolean(machine.handleEvent('tutorial.economyBuilt').advanced);
      } else if (stepId === 'guide.p3.firstTurret' && isTurretBuildType(action.buildType)) {
        advanced = Boolean(machine.handleEvent('tutorial.turretBuilt').advanced);
      } else if (stepId === 'guide.p3.blindboxDemolish' && action.buildType === 'blind_box') {
        blindBoxOpenedInStep = true;
      }
    } else if (action.type === 'upgradeBed') {
      if (stepId === 'guide.p3.bedGate') {
        const err = String(action.error || '');
        const isDoorGate = action.reason === 'doorGate' || /气密门/.test(err);
        const isResourceBlocked = action.reason === 'resource' || /不足|缺/.test(err);
        const bedLv = Number(state?.player?.bedLevel) || 1;
        const doorLv = Number(state?.player?.doorLevel) || 1;
        if (!action.ok && isDoorGate) {
          bedGateAttempted = true;
          advanced = Boolean(machine.handleEvent('tutorial.bedGateBlocked').advanced);
        } else if (!action.ok && isResourceBlocked && bedLv >= 3) {
          // 若玩家已升过门导致床升 4 级卡试剂/梦能，同样算看到门槛与缺口提示，防卡死
          bedGateAttempted = true;
          advanced = Boolean(machine.handleEvent('tutorial.bedGateBlocked').advanced);
        } else if (action.ok && bedLv >= 4 && doorLv >= 2) {
          bedGateAttempted = true;
          advanced = Boolean(machine.handleEvent('tutorial.bedGateBlocked').advanced);
        }
      }
    } else if (action.type === 'upgradeDoor' && action.ok) {
      if (state) {
        const res = machine.evaluateState(evaluateTutorialPredicates(state));
        advanced = Boolean(res.advanced);
      }
    } else if (action.type === 'sell' && action.ok) {
      if (stepId === 'guide.p3.blindboxDemolish' && blindBoxOpenedInStep) {
        advanced = Boolean(machine.handleEvent('tutorial.blindboxAndDemolish').advanced);
      }
    }

    if (state) {
      observeState(state);
    }
    return { advanced, snapshot: machine.getSnapshot() };
  }

  function observeState(state) {
    const snap = machine.getSnapshot();
    if (!state || typeof state !== 'object' || snap.status !== TUTORIAL_STATUS.IN_PROGRESS) {
      return { advanced: false, snapshot: snap };
    }
    syncBaselineFromState(state);

    let advanced = false;
    for (let guard = 0; guard < 4; guard += 1) {
      const current = machine.getSnapshot();
      if (current.status !== TUTORIAL_STATUS.IN_PROGRESS || !current.currentStep) break;
      const step = current.currentStep;
      resetStepLocalFlags(step.id, state);

      let stepChanged = false;

      if (step.advance?.type === 'state') {
        const evalRes = machine.evaluateState(evaluateTutorialPredicates(state));
        stepChanged = Boolean(evalRes.advanced);
      } else if (step.id === 'guide.p3.boarding') {
        const inBedNow = Boolean(state.player?.inBed);
        if (!prevInBed && inBedNow) {
          stepChanged = Boolean(machine.handleEvent('player.boardedBed').advanced);
        }
        prevInBed = inBedNow;
      } else if (step.id === 'guide.p3.dreamEconomy') {
        const mineNow = countPlayerType(state, 'dream_mine');
        const totalBuildsNow = Number(state.stats?.builds) || 0;
        if (mineNow > prevMineCount) {
          stepChanged = Boolean(machine.handleEvent('tutorial.economyBuilt').advanced);
        } else if (totalBuildsNow > prevTotalBuilds && countPlayerType(state, 'analyzer') > 0) {
          stepChanged = Boolean(machine.handleEvent('tutorial.economyBuilt').advanced);
        }
        prevMineCount = mineNow;
        prevTotalBuilds = totalBuildsNow;
      } else if (step.id === 'guide.p3.firstTurret') {
        const acidNow = countPlayerType(state, 'acid');
        if (acidNow > prevAcidCount) {
          stepChanged = Boolean(machine.handleEvent('tutorial.turretBuilt').advanced);
        }
        prevAcidCount = acidNow;
      } else if (step.id === 'guide.p3.reactionChain') {
        const reactionsNow = Array.isArray(state.reactions) ? state.reactions.length : 0;
        const reactionStatsNow = Number(state.stats?.reactions) || 0;
        if (reactionsNow > 0 && (prevReactionCount === 0 || reactionStatsNow > prevReactionStats)) {
          stepChanged = Boolean(machine.handleEvent('tutorial.reactionTriggered').advanced);
        }
        prevReactionCount = reactionsNow;
        prevReactionStats = reactionStatsNow;
      } else if (step.id === 'guide.p3.blindboxDemolish') {
        for (const b of state.buildings || []) {
          if (b && b.id && (b.type === 'blind_box' || b.fromBlindBox) && !knownBlindBoxIds.has(b.id)) {
            knownBlindBoxIds.add(b.id);
            blindBoxOpenedInStep = true;
          }
        }
      } else if (step.id === 'guide.p3.nightmareRetreat') {
        const active = Array.isArray(state.activeNightmares) ? state.activeNightmares : [];
        const retreatingNow = active.filter((n) => n && n.state === 'retreat').length;
        const killsNow = Number(state.stats?.kills) || 0;
        if (retreatingNow > prevRetreatingCount || (retreatingNow > 0 && prevRetreatingCount === 0) || killsNow > prevKills) {
          stepChanged = Boolean(machine.handleEvent('tutorial.nightmareRetreated').advanced);
        }
        prevRetreatingCount = retreatingNow;
        prevKills = killsNow;
      } else if (step.id === 'guide.p3.secondaryAndFinish') {
        if (state.mode === 'tutorial' && isEndedState(state)) {
          stepChanged = Boolean(machine.confirmManual().advanced);
        }
      }

      prevInBed = Boolean(state.player?.inBed);
      prevMineCount = countPlayerType(state, 'dream_mine');
      prevAcidCount = countPlayerType(state, 'acid');
      prevTotalBuilds = Number(state.stats?.builds) || 0;
      prevReactionCount = Array.isArray(state.reactions) ? state.reactions.length : 0;
      prevReactionStats = Number(state.stats?.reactions) || 0;
      prevKills = Number(state.stats?.kills) || 0;
      prevRetreatingCount = Array.isArray(state.activeNightmares)
        ? state.activeNightmares.filter((n) => n && n.state === 'retreat').length
        : 0;

      if (!stepChanged) break;
      advanced = true;
    }

    return { advanced, snapshot: machine.getSnapshot() };
  }

  return {
    reset,
    getSubPhase,
    onAction: handleAction,
    observeState,
  };
}

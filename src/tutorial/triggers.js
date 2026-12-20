// 新手教程事件触发与只读状态映射层（纯逻辑、零 DOM 依赖、严禁修改游戏 state）。

import {
  CONFIG,
  TUTORIAL_RUN_CONFIG,
  getRunDifficultyProfile,
  getBuildCost,
  getDoorRepairCost,
  getBuildingSellRefund,
} from '../content/index.js';
import { TUTORIAL_STATUS } from './state.js';
import {
  HINT_AUTO_DISMISS_MS,
  buildContextualHint,
  formatSellRefundSummary,
} from './steps.js';

export const CONTEXTUAL_HINT_TRIGGER_MAP = Object.freeze([
  Object.freeze({
    hintId: 'hint.door.firstHit',
    priority: 1,
    triggerSource: '正常对局玩家已上床时，events 出现未处理 door_hit 事件或玩家 doorHp 较上帧下降',
    antiDuplicateGuard: '仅触发一次并立即写入 machine.hints；教程局、未上床与门血未降不触发。',
  }),
  Object.freeze({
    hintId: 'hint.reagent.shortage',
    priority: 2,
    triggerSource: '正常对局尝试建造/升级/进阶时，disabledReasonForResource 返回包含“缺试剂 N”的拦截原因',
    antiDuplicateGuard: '仅匹配含试剂缺口的资源拦截；纯缺梦能、冷却、上限或门级门槛不触发。',
  }),
  Object.freeze({
    hintId: 'hint.nightmare.retreat',
    priority: 3,
    triggerSource: '正常对局 activeNightmares 中首次出现处于 retreat 回巢状态的梦魇',
    antiDuplicateGuard: '仅当 retreat 数量较上帧增加时触发；普攻追击或未回巢直接击杀不触发。',
  }),
  Object.freeze({
    hintId: 'hint.bed.gateBlocked',
    priority: 4,
    triggerSource: '正常对局升级冷凝床因气密门等级门槛（doorGate）被拦截',
    antiDuplicateGuard: '仅在 upgradeBed 失败且为气密门门槛时触发；资源不足失败不触发。',
  }),
  Object.freeze({
    hintId: 'hint.blindbox.firstOpen',
    priority: 5,
    triggerSource: '正常对局玩家首次开启盲盒（产出 fromBlindBox 设施或占位盲盒开出即时补给消失）',
    antiDuplicateGuard: '过滤起始随机设施与玩家主动拆除未开盲盒，仅首次开启触发并注入返还金额。',
  }),
  Object.freeze({
    hintId: 'hint.secondary.incoming',
    priority: 6,
    triggerSource: '双魇难度正常对局夜间在次魇出现前 warnBefore（30）秒窗口内且次魇尚未生成',
    antiDuplicateGuard: '仅在 secondary 为真且剩余秒数处于 (0, warnBefore] 时触发；无次魇难度或已生成后不触发。',
  }),
]);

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
    triggerSource: '玩家建造 1 座产能设施（analyzer 层析仪 / dream_mine 梦晶矿机等 economy 分类装置）并产出资源',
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

function countPlayerEconomyDevices(state) {
  const buildings = Array.isArray(state?.buildings) ? state.buildings : [];
  let count = 0;
  for (const b of buildings) {
    if (b && isEconomyDeviceType(b.type) && !b.isStarter) count += 1;
  }
  return count;
}

function isTurretBuildType(type) {
  return type === 'acid' || type === 'oxid' || type === 'chelate' || type === 'alkali' || type === 'cryo_turret' || type === 'tesla_coil';
}

function isEndedState(state) {
  const phase = state?.phase;
  return phase === 'victory' || phase === 'defeat' || phase === 'result' || Boolean(state?.result);
}

/**
 * 创建新手教程事件触发桥接器。
 * 严格只读 state，绝不向游戏 state 写入任何属性；全部进度推进均通过 machine 公开接口完成。
 */
export function createTutorialTriggerBridge({
  machine,
  resolveResourceReason = null,
  autoDismissMs = HINT_AUTO_DISMISS_MS,
} = {}) {
  if (!machine || typeof machine.getSnapshot !== 'function') {
    throw new Error('createTutorialTriggerBridge: 需要提供有效的教程状态机实例');
  }

  const hintDurationMs = Math.max(500, Number(autoDismissMs) || HINT_AUTO_DISMISS_MS);

  let baselineInit = false;
  let lastRunIdentity = '';
  let prevInBed = false;
  let prevEconomyCount = 0;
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

  // Phase 4 L3 上下文提示只读观察状态（仅观察 state，绝不修改 state）
  let activeHint = null;
  let hintQueue = [];
  let hintBaselineInit = false;
  let hintRunIdentity = '';
  let prevDoorHp = 0;
  let prevDoorMaxHp = 0;
  let prevHintRetreatingCount = 0;
  let seenDoorHitIds = new Set();
  let pendingBlindBoxes = new Map();
  let knownOpenedBlindBoxIds = new Set();
  let soldBuildingIds = new Set();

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
      prevEconomyCount = countPlayerEconomyDevices(state);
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

  function clearHintTracking({ clearActive = true } = {}) {
    if (clearActive) {
      activeHint = null;
      hintQueue = [];
    }
    hintBaselineInit = false;
    hintRunIdentity = '';
    prevDoorHp = 0;
    prevDoorMaxHp = 0;
    prevHintRetreatingCount = 0;
    seenDoorHitIds.clear();
    pendingBlindBoxes.clear();
    knownOpenedBlindBoxIds.clear();
    soldBuildingIds.clear();
  }

  function reset() {
    baselineInit = false;
    lastRunIdentity = '';
    prevInBed = false;
    prevEconomyCount = 0;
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
    clearHintTracking({ clearActive: true });
  }

  function getSubPhase() {
    return {
      blindBoxOpened: blindBoxOpenedInStep,
      bedGateAttempted,
    };
  }

  function cloneHint(hint) {
    if (!hint) return null;
    return {
      ...hint,
      inject: { ...(hint.inject || {}) },
    };
  }

  function getActiveHint() {
    return cloneHint(activeHint);
  }

  function getHintQueue() {
    return hintQueue.map((item) => cloneHint(item));
  }

  function canTriggerHints(state) {
    if (!state || typeof state !== 'object') return false;
    if (state.mode === 'tutorial') return false;
    if (state.screen === 'menu' || state.screen === 'roomSelect') return false;
    if (isEndedState(state)) return false;
    return true;
  }

  function syncHintBaseline(state) {
    const runIdentity = `${state?.mode || ''}|${state?.difficulty || ''}|${state?.seed ?? ''}|${state?.roomId || ''}`;
    if (!hintBaselineInit || runIdentity !== hintRunIdentity) {
      hintBaselineInit = true;
      hintRunIdentity = runIdentity;
      prevDoorHp = Number(state?.player?.doorHp) || 0;
      prevDoorMaxHp = Number(state?.player?.doorMaxHp) || 0;
      prevHintRetreatingCount = Array.isArray(state?.activeNightmares)
        ? state.activeNightmares.filter((n) => n && n.state === 'retreat').length
        : 0;
      seenDoorHitIds = new Set();
      if (Array.isArray(state?.events)) {
        for (const ev of state.events) {
          if (ev && ev.id != null && ev.kind === 'door_hit') {
            seenDoorHitIds.add(ev.id);
          }
        }
      }
      pendingBlindBoxes = new Map();
      knownOpenedBlindBoxIds = new Set();
      soldBuildingIds = new Set();
      if (Array.isArray(state?.buildings)) {
        for (const b of state.buildings) {
          if (!b || !b.id) continue;
          if (b.type === 'blind_box') {
            pendingBlindBoxes.set(b.id, {
              paidDream: b.paidDream || b.blindBoxPaidDream || CONFIG.blindBox.baseCost,
            });
          } else if (b.fromBlindBox) {
            knownOpenedBlindBoxIds.add(b.id);
          }
        }
      }
    }
  }

  function enqueueHint(hintId, injectOverrides = {}, state = null) {
    if (!canTriggerHints(state)) return { triggered: false, persisted: false };
    if (typeof machine.hasHintTriggered === 'function' && machine.hasHintTriggered(hintId)) {
      return { triggered: false, persisted: false };
    }
    if (activeHint?.id === hintId || hintQueue.some((item) => item.id === hintId)) {
      return { triggered: false, persisted: false };
    }
    const payload = buildContextualHint(hintId, injectOverrides);
    if (!payload) return { triggered: false, persisted: false };

    if (!activeHint) {
      activeHint = {
        ...payload,
        remainingMs: hintDurationMs,
        totalMs: hintDurationMs,
      };
      const res = typeof machine.triggerHint === 'function' ? machine.triggerHint(hintId) : { triggered: false };
      return { triggered: true, persisted: Boolean(res?.triggered) };
    }

    hintQueue.push({
      ...payload,
      remainingMs: hintDurationMs,
      totalMs: hintDurationMs,
    });
    hintQueue.sort((a, b) => a.priority - b.priority);
    return { triggered: true, persisted: false };
  }

  function promoteNextHint() {
    while (hintQueue.length > 0) {
      const next = hintQueue.shift();
      if (!next) continue;
      if (typeof machine.hasHintTriggered === 'function' && machine.hasHintTriggered(next.id)) {
        continue;
      }
      activeHint = {
        ...next,
        remainingMs: hintDurationMs,
        totalMs: hintDurationMs,
      };
      const res = typeof machine.triggerHint === 'function' ? machine.triggerHint(next.id) : { triggered: false };
      return { promoted: true, persisted: Boolean(res?.triggered) };
    }
    activeHint = null;
    return { promoted: false, persisted: false };
  }

  function dismissHint(hintId = null) {
    if (!activeHint) {
      return {
        dismissed: false,
        persisted: false,
        activeHint: null,
        snapshot: machine.getSnapshot(),
      };
    }
    if (hintId && activeHint.id !== hintId) {
      const idx = hintQueue.findIndex((item) => item.id === hintId);
      if (idx >= 0) {
        hintQueue.splice(idx, 1);
        const res = typeof machine.triggerHint === 'function' ? machine.triggerHint(hintId) : { triggered: false };
        return {
          dismissed: true,
          persisted: Boolean(res?.triggered),
          activeHint: getActiveHint(),
          snapshot: machine.getSnapshot(),
        };
      }
      return {
        dismissed: false,
        persisted: false,
        activeHint: getActiveHint(),
        snapshot: machine.getSnapshot(),
      };
    }

    const closingId = activeHint.id;
    let persisted = false;
    if (typeof machine.triggerHint === 'function') {
      persisted = Boolean(machine.triggerHint(closingId)?.triggered) || persisted;
    }
    activeHint = null;
    const promoted = promoteNextHint();
    persisted = promoted.persisted || persisted;
    return {
      dismissed: true,
      persisted,
      activeHint: getActiveHint(),
      snapshot: machine.getSnapshot(),
    };
  }

  function tickHints(dtSec, { paused = false, overlayOpen = false } = {}) {
    if (!activeHint) {
      return { changed: false, persisted: false, activeHint: null, snapshot: machine.getSnapshot() };
    }
    if (paused || overlayOpen) {
      return { changed: false, persisted: false, activeHint: getActiveHint(), snapshot: machine.getSnapshot() };
    }
    const deltaMs = Math.max(0, Number(dtSec) || 0) * 1000;
    if (deltaMs <= 0) {
      return { changed: false, persisted: false, activeHint: getActiveHint(), snapshot: machine.getSnapshot() };
    }
    activeHint.remainingMs = Math.max(0, activeHint.remainingMs - deltaMs);
    if (activeHint.remainingMs <= 0) {
      const closed = dismissHint(activeHint.id);
      return {
        changed: true,
        persisted: closed.persisted,
        activeHint: closed.activeHint,
        snapshot: closed.snapshot,
      };
    }
    return {
      changed: false,
      persisted: false,
      activeHint: getActiveHint(),
      snapshot: machine.getSnapshot(),
    };
  }

  function evaluateHintAction(action, state) {
    if (!action || typeof action !== 'object' || !canTriggerHints(state)) {
      return { triggered: false, persisted: false };
    }
    syncHintBaseline(state);

    if (action.type === 'build' && action.ok && action.buildType === 'blind_box' && action.id) {
      pendingBlindBoxes.set(action.id, {
        paidDream: Number(action.paidDream) || CONFIG.blindBox.baseCost,
      });
      return { triggered: false, persisted: false };
    }

    if (action.type === 'sell' && action.ok && action.id) {
      soldBuildingIds.add(action.id);
      pendingBlindBoxes.delete(action.id);
      return { triggered: false, persisted: false };
    }

    if (action.type === 'upgradeBed' && action.ok === false) {
      const err = String(action.error || '');
      const isDoorGate = action.reason === 'doorGate' || /气密门/.test(err);
      if (isDoorGate) {
        const bedLv = Math.max(1, Math.floor(Number(state.player?.bedLevel) || 1));
        const doorLv = Math.max(1, Math.floor(Number(state.player?.doorLevel) || 1));
        const targetBedLevel = bedLv + 1;
        const requiredDoorLevel = CONFIG.bed.doorGate[targetBedLevel];
        if (requiredDoorLevel && doorLv < requiredDoorLevel) {
          return enqueueHint('hint.bed.gateBlocked', {
            targetBedLevel,
            requiredDoorLevel,
            currentDoorLevel: doorLv,
          }, state);
        }
        return { triggered: false, persisted: false };
      }
    }

    const isResourceBlockedAction = (
      action.type === 'buildBlocked'
      || (action.ok === false && (
        action.type === 'build'
        || action.type === 'upgradeBuilding'
        || action.type === 'evolveAcid'
        || action.type === 'upgradeDoor'
        || action.type === 'upgradeBed'
      ))
    );
    if (isResourceBlockedAction) {
      let cost = action.cost && typeof action.cost === 'object' ? action.cost : null;
      if (!cost && action.buildType) {
        cost = getBuildCost(action.buildType, action.stage ? { stage: action.stage } : {});
      }
      const resolvedReason = typeof resolveResourceReason === 'function' && cost
        ? resolveResourceReason(state, cost)
        : '';
      const rawReason = resolvedReason || (typeof action.reason === 'string' ? action.reason : '');
      if (/缺试剂\s*\d+/.test(rawReason)) {
        return enqueueHint('hint.reagent.shortage', { shortageReason: rawReason }, state);
      }
    }

    return { triggered: false, persisted: false };
  }

  function observeContextualHints(state) {
    if (!state || typeof state !== 'object') {
      return { triggered: false, persisted: false };
    }
    if (state.mode === 'tutorial') {
      if (activeHint || hintQueue.length > 0) clearHintTracking({ clearActive: true });
      return { triggered: false, persisted: false };
    }
    if (!canTriggerHints(state)) {
      return { triggered: false, persisted: false };
    }
    syncHintBaseline(state);

    let triggered = false;
    let persisted = false;
    const recordEnqueue = (hintId, overrides) => {
      const res = enqueueHint(hintId, overrides, state);
      if (res.triggered) triggered = true;
      if (res.persisted) persisted = true;
    };

    // 1. 门首次受击（优先级 1）
    const inBed = Boolean(state.player?.inBed);
    const doorHpNow = Number(state.player?.doorHp) || 0;
    const doorMaxNow = Number(state.player?.doorMaxHp) || CONFIG.door.hp[1];
    let hitEventDetected = false;
    if (Array.isArray(state.events)) {
      for (const ev of state.events) {
        if (!ev || ev.id == null || ev.kind !== 'door_hit') continue;
        if (!seenDoorHitIds.has(ev.id)) {
          seenDoorHitIds.add(ev.id);
          hitEventDetected = true;
        }
      }
      if (seenDoorHitIds.size > 160) {
        seenDoorHitIds = new Set(Array.from(seenDoorHitIds).slice(-80));
      }
    }
    const hpDropped = prevDoorHp > 0 && doorMaxNow === prevDoorMaxHp && doorHpNow < prevDoorHp - 0.5;
    if (inBed && (hitEventDetected || hpDropped)) {
      const actualMissing = Math.round(doorMaxNow - doorHpNow);
      const missingHp = actualMissing > 0 ? actualMissing : Math.round(CONFIG.nightmare.baseDamage);
      const repairCost = getDoorRepairCost(state.player?.doorLevel || 1, missingHp, doorMaxNow);
      recordEnqueue('hint.door.firstHit', { repairCost });
    }
    prevDoorHp = doorHpNow;
    prevDoorMaxHp = doorMaxNow;

    // 3. 梦魇首次回巢（优先级 3）
    const activeNms = Array.isArray(state.activeNightmares) ? state.activeNightmares : [];
    const retreatingNow = activeNms.filter((n) => n && n.state === 'retreat').length;
    if (retreatingNow > 0 && (prevHintRetreatingCount === 0 || retreatingNow > prevHintRetreatingCount)) {
      recordEnqueue('hint.nightmare.retreat', {});
    }
    prevHintRetreatingCount = retreatingNow;

    // 5. 首次开盲盒（优先级 5）
    const buildings = Array.isArray(state.buildings) ? state.buildings : [];
    const currentBoxIds = new Set();
    let openedSampleRefund = null;
    for (const b of buildings) {
      if (!b || !b.id) continue;
      if (b.type === 'blind_box') {
        currentBoxIds.add(b.id);
        if (!pendingBlindBoxes.has(b.id)) {
          pendingBlindBoxes.set(b.id, {
            paidDream: b.paidDream || b.blindBoxPaidDream || CONFIG.blindBox.baseCost,
          });
        }
      } else if (b.fromBlindBox && !knownOpenedBlindBoxIds.has(b.id)) {
        knownOpenedBlindBoxIds.add(b.id);
        pendingBlindBoxes.delete(b.id);
        if (!openedSampleRefund) openedSampleRefund = getBuildingSellRefund(b);
      }
    }
    for (const [boxId, meta] of Array.from(pendingBlindBoxes.entries())) {
      if (!currentBoxIds.has(boxId)) {
        pendingBlindBoxes.delete(boxId);
        if (!soldBuildingIds.has(boxId) && !knownOpenedBlindBoxIds.has(boxId)) {
          knownOpenedBlindBoxIds.add(boxId);
          if (!openedSampleRefund) {
            openedSampleRefund = getBuildingSellRefund({
              type: 'blind_box',
              blindBoxPaidDream: meta?.paidDream || CONFIG.blindBox.baseCost,
            });
          }
        }
      }
    }
    if (openedSampleRefund) {
      recordEnqueue('hint.blindbox.firstOpen', {
        refundSummary: formatSellRefundSummary(openedSampleRefund),
      });
    }

    // 6. 次魇出现前 30 秒预警（优先级 6）
    const profile = getRunDifficultyProfile(state);
    if (profile?.secondary && Number.isFinite(profile.secondaryAt) && state.phase === 'night') {
      const effectiveSecondaryAt = Math.max(60, profile.secondaryAt + (state.dailyEffects?.secondaryAtDelta || 0));
      const warnBefore = Math.max(1, Number(profile.secondaryWarnBefore) || TUTORIAL_RUN_CONFIG.secondaryWarnBefore);
      const secondaryAlreadyActive = activeNms.some((n) => n && n.secondary);
      const elapsed = Number(state.nightElapsed) || 0;
      const remaining = effectiveSecondaryAt - elapsed;
      if (!secondaryAlreadyActive && remaining > 0 && remaining <= warnBefore) {
        recordEnqueue('hint.secondary.incoming', {
          remainingSec: Math.max(1, Math.ceil(remaining)),
          secondaryAt: Math.round(effectiveSecondaryAt),
        });
      }
    }

    return { triggered, persisted };
  }

  function handleAction(action, state) {
    if (!action || typeof action !== 'object') {
      return {
        advanced: false,
        hintTriggered: false,
        persisted: false,
        activeHint: getActiveHint(),
        snapshot: machine.getSnapshot(),
      };
    }
    const snap = machine.getSnapshot();
    let advanced = false;

    if (snap.status === TUTORIAL_STATUS.IN_PROGRESS) {
      const step = snap.currentStep;
      const stepId = step ? step.id : null;
      resetStepLocalFlags(stepId, state);
      if (state) syncBaselineFromState(state);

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
    }

    const hintActionRes = evaluateHintAction(action, state);
    let hintTriggered = Boolean(hintActionRes.triggered);
    let persisted = Boolean(hintActionRes.persisted);

    if (state) {
      const obsRes = observeState(state);
      advanced = advanced || Boolean(obsRes.advanced);
      hintTriggered = hintTriggered || Boolean(obsRes.hintTriggered);
      persisted = persisted || Boolean(obsRes.persisted);
    }

    return {
      advanced,
      hintTriggered,
      persisted,
      activeHint: getActiveHint(),
      snapshot: machine.getSnapshot(),
    };
  }

  function observeState(state) {
    const snap = machine.getSnapshot();
    if (!state || typeof state !== 'object') {
      return {
        advanced: false,
        hintTriggered: false,
        persisted: false,
        activeHint: getActiveHint(),
        snapshot: snap,
      };
    }

    let advanced = false;
    if (snap.status === TUTORIAL_STATUS.IN_PROGRESS) {
      syncBaselineFromState(state);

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
          const economyNow = countPlayerEconomyDevices(state);
          const totalBuildsNow = Number(state.stats?.builds) || 0;
          if (economyNow > prevEconomyCount) {
            stepChanged = Boolean(machine.handleEvent('tutorial.economyBuilt').advanced);
          }
          prevEconomyCount = economyNow;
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
        prevEconomyCount = countPlayerEconomyDevices(state);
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
    }

    const hintObs = observeContextualHints(state);

    return {
      advanced,
      hintTriggered: Boolean(hintObs.triggered),
      persisted: Boolean(hintObs.persisted),
      activeHint: getActiveHint(),
      snapshot: machine.getSnapshot(),
    };
  }

  return {
    reset,
    getSubPhase,
    getActiveHint,
    getHintQueue,
    dismissHint,
    tickHints,
    onAction: handleAction,
    observeState,
  };
}

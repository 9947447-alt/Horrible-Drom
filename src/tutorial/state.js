// 新手教程状态机（纯逻辑、零 DOM 依赖、不写入任何游戏状态）。

import { TUTORIAL_STEPS } from './steps.js';

export const TUTORIAL_STATUS = Object.freeze({
  NOT_STARTED: 'not-started',
  IN_PROGRESS: 'in-progress',
  COMPLETED: 'completed',
  SKIPPED: 'skipped',
});

const VALID_STATUSES = new Set(Object.values(TUTORIAL_STATUS));

function sanitizeTimestamp(value) {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

function sanitizeHints(rawHints) {
  const result = {};
  if (!rawHints || typeof rawHints !== 'object' || Array.isArray(rawHints)) return result;
  for (const [key, value] of Object.entries(rawHints)) {
    if (typeof key !== 'string' || !key) continue;
    const ts = Number(value);
    if (Number.isFinite(ts) && ts >= 0) {
      result[key] = ts;
    }
  }
  return result;
}

function sanitizeChaptersRead(rawChapters) {
  if (!Array.isArray(rawChapters)) return [];
  const seen = new Set();
  const result = [];
  for (const entry of rawChapters) {
    if (typeof entry !== 'string' || !entry || seen.has(entry)) continue;
    seen.add(entry);
    result.push(entry);
  }
  return result;
}

function normalizeSteps(steps) {
  if (!Array.isArray(steps)) return [];
  return steps.filter((step) => step && typeof step === 'object' && typeof step.id === 'string' && step.id.length > 0);
}

export function createTutorialMachine({ steps = TUTORIAL_STEPS, initial = null, now = () => Date.now() } = {}) {
  const stepList = normalizeSteps(steps);
  const nowFn = typeof now === 'function' ? now : () => Date.now();

  let status = TUTORIAL_STATUS.NOT_STARTED;
  let stepIndex = -1;
  let updatedAt = 0;
  let hints = {};
  let chaptersRead = [];

  if (initial && typeof initial === 'object') {
    const rawGuide = initial.guide && typeof initial.guide === 'object' ? initial.guide : {};
    const rawStatus = VALID_STATUSES.has(rawGuide.status) ? rawGuide.status : TUTORIAL_STATUS.NOT_STARTED;
    updatedAt = sanitizeTimestamp(rawGuide.updatedAt);
    hints = sanitizeHints(initial.hints);
    chaptersRead = sanitizeChaptersRead(initial.chaptersRead);

    if (rawStatus === TUTORIAL_STATUS.IN_PROGRESS) {
      if (stepList.length === 0) {
        status = TUTORIAL_STATUS.COMPLETED;
        stepIndex = -1;
      } else {
        const matchedIndex = typeof rawGuide.stepId === 'string'
          ? stepList.findIndex((step) => step.id === rawGuide.stepId)
          : -1;
        status = TUTORIAL_STATUS.IN_PROGRESS;
        stepIndex = matchedIndex >= 0 ? matchedIndex : 0;
      }
    } else {
      status = rawStatus;
      stepIndex = -1;
    }
  }

  function currentStep() {
    if (status !== TUTORIAL_STATUS.IN_PROGRESS) return null;
    if (stepIndex < 0 || stepIndex >= stepList.length) return null;
    return stepList[stepIndex];
  }

  function currentStepId() {
    const step = currentStep();
    return step ? step.id : null;
  }

  function touch() {
    updatedAt = sanitizeTimestamp(nowFn());
  }

  function advanceInternal() {
    if (status !== TUTORIAL_STATUS.IN_PROGRESS) return false;
    const nextIndex = stepIndex + 1;
    if (nextIndex >= stepList.length) {
      status = TUTORIAL_STATUS.COMPLETED;
      stepIndex = -1;
    } else {
      stepIndex = nextIndex;
    }
    touch();
    return true;
  }

  function getSnapshot() {
    const step = currentStep();
    return {
      status,
      stepId: step ? step.id : null,
      stepIndex: step ? stepIndex : -1,
      totalSteps: stepList.length,
      currentStep: step,
      updatedAt,
      hints: { ...hints },
      chaptersRead: chaptersRead.slice(),
      waitingForConfirm: Boolean(step && step.advance?.type === 'manual'),
    };
  }

  function getCurrentStep() {
    return currentStep();
  }

  function toSaveData() {
    return {
      guide: {
        status,
        stepId: currentStepId(),
        updatedAt,
      },
      hints: { ...hints },
      chaptersRead: chaptersRead.slice(),
    };
  }

  function start() {
    if (status !== TUTORIAL_STATUS.NOT_STARTED) {
      return { changed: false, snapshot: getSnapshot() };
    }
    if (stepList.length === 0) {
      status = TUTORIAL_STATUS.COMPLETED;
      stepIndex = -1;
    } else {
      status = TUTORIAL_STATUS.IN_PROGRESS;
      stepIndex = 0;
    }
    touch();
    return { changed: true, snapshot: getSnapshot() };
  }

  function confirmManual() {
    const step = currentStep();
    if (!step || step.advance?.type !== 'manual') {
      return { advanced: false, snapshot: getSnapshot() };
    }
    advanceInternal();
    return { advanced: true, snapshot: getSnapshot() };
  }

  function handleEvent(eventName) {
    if (typeof eventName !== 'string' || !eventName) {
      return { advanced: false, snapshot: getSnapshot() };
    }
    const step = currentStep();
    if (!step || step.advance?.type !== 'event' || step.advance.ref !== eventName) {
      return { advanced: false, snapshot: getSnapshot() };
    }
    advanceInternal();
    return { advanced: true, snapshot: getSnapshot() };
  }

  function evaluateState(predicateSource) {
    if (typeof predicateSource !== 'function' && (!predicateSource || typeof predicateSource !== 'object')) {
      return { advanced: false, stepsAdvanced: 0, snapshot: getSnapshot() };
    }
    const readPredicate = typeof predicateSource === 'function'
      ? (ref) => Boolean(predicateSource(ref))
      : (ref) => Boolean(predicateSource[ref]);

    let stepsAdvanced = 0;
    for (let guard = 0; guard < stepList.length; guard += 1) {
      const step = currentStep();
      if (!step || step.advance?.type !== 'state') break;
      if (!readPredicate(step.advance.ref)) break;
      advanceInternal();
      stepsAdvanced += 1;
    }
    return { advanced: stepsAdvanced > 0, stepsAdvanced, snapshot: getSnapshot() };
  }

  function skipStep() {
    const step = currentStep();
    if (!step || step.skippable === false) {
      return { skipped: false, snapshot: getSnapshot() };
    }
    advanceInternal();
    return { skipped: true, snapshot: getSnapshot() };
  }

  function skip() {
    if (status === TUTORIAL_STATUS.COMPLETED || status === TUTORIAL_STATUS.SKIPPED) {
      return { changed: false, snapshot: getSnapshot() };
    }
    status = TUTORIAL_STATUS.SKIPPED;
    stepIndex = -1;
    touch();
    return { changed: true, snapshot: getSnapshot() };
  }

  function replay({ resetHints = false, resetChapters = false } = {}) {
    if (resetHints) hints = {};
    if (resetChapters) chaptersRead = [];
    if (stepList.length === 0) {
      status = TUTORIAL_STATUS.COMPLETED;
      stepIndex = -1;
    } else {
      status = TUTORIAL_STATUS.IN_PROGRESS;
      stepIndex = 0;
    }
    touch();
    return { changed: true, snapshot: getSnapshot() };
  }

  function reset({ resetHints = false, resetChapters = false } = {}) {
    if (resetHints) hints = {};
    if (resetChapters) chaptersRead = [];
    status = TUTORIAL_STATUS.NOT_STARTED;
    stepIndex = -1;
    touch();
    return { changed: true, snapshot: getSnapshot() };
  }

  function triggerHint(hintId) {
    if (typeof hintId !== 'string' || !hintId || Object.prototype.hasOwnProperty.call(hints, hintId)) {
      return { triggered: false, snapshot: getSnapshot() };
    }
    hints[hintId] = sanitizeTimestamp(nowFn());
    return { triggered: true, snapshot: getSnapshot() };
  }

  function hasHintTriggered(hintId) {
    return typeof hintId === 'string' && Object.prototype.hasOwnProperty.call(hints, hintId);
  }

  function markChapterRead(chapterId) {
    if (typeof chapterId !== 'string' || !chapterId || chaptersRead.includes(chapterId)) {
      return { added: false, snapshot: getSnapshot() };
    }
    chaptersRead.push(chapterId);
    return { added: true, snapshot: getSnapshot() };
  }

  function isChapterRead(chapterId) {
    return typeof chapterId === 'string' && chaptersRead.includes(chapterId);
  }

  return {
    getSnapshot,
    getCurrentStep,
    toSaveData,
    start,
    confirmManual,
    handleEvent,
    evaluateState,
    skipStep,
    skip,
    replay,
    reset,
    triggerHint,
    hasHintTriggered,
    markChapterRead,
    isChapterRead,
  };
}

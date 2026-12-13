// 新手教程步骤与章节纯数据定义（零 DOM 依赖，所有数值由 src/content 导出注入）。

import {
  CONFIG,
  ROOMS,
  getBedUpgradeCost,
  getDeviceDef,
  getDeviceStats,
} from '../content/index.js';

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const key of Object.keys(value)) {
    deepFreeze(value[key]);
  }
  return value;
}

export const ADVANCE_TYPES = Object.freeze(['event', 'state', 'manual']);

export const VALID_ADVANCE_REFS = deepFreeze({
  event: ['player.boardedBed', 'device.analyzerBuilt'],
  state: ['player.bedLevelAtLeast2'],
});

export function renderTemplate(template, inject = {}) {
  const source = typeof template === 'string' ? template : '';
  const values = inject && typeof inject === 'object' ? inject : {};
  return source.replace(/\{([A-Za-z0-9_]+)\}/g, (match, key) => (
    Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match
  ));
}

const bedLv2 = getBedUpgradeCost(1);
const firstBedReagentLevel = CONFIG.bed.upgradeReagent.findIndex((amount) => amount > 0);
const bedReagentAtGate = CONFIG.bed.upgradeReagent[firstBedReagentLevel];
const bedDoorGateAtReagent = CONFIG.bed.doorGate[firstBedReagentLevel];
const analyzerDef = getDeviceDef('analyzer');
const analyzerLv1 = getDeviceStats('analyzer', 1);
const dreamMineDef = getDeviceDef('dream_mine');

function createStep({ id, chapter, title, template, inject = {}, advance, highlight = null, skippable = true }) {
  return {
    id,
    chapter,
    title,
    template,
    inject: { ...inject },
    body: renderTemplate(template, inject),
    advance: {
      type: advance.type,
      ref: advance.type === 'manual' ? null : advance.ref,
    },
    highlight: highlight ?? null,
    skippable: skippable !== false,
  };
}

function createParagraph({ template, inject = {} }) {
  return {
    template,
    inject: { ...inject },
    text: renderTemplate(template, inject),
  };
}

// Phase 1：仅落地第一章「目标与胜负、入住阶段、经济双资源」；后续章节留到 Phase 2/3 补充。
export const TUTORIAL_STEPS = deepFreeze([
  createStep({
    id: 'guide.goal.overview',
    chapter: 'ch1-basics',
    title: '守住气密门，击退梦魇',
    template: '这栋宿舍共有 {roomCount} 间宿舍，你将与 {roommateCount} 名舍友共同守夜。气密门初始血量为 {doorHpLv1}，守住房门并彻底击退梦魇即可获胜；房门被攻破则本局失败。',
    inject: {
      roomCount: ROOMS.length,
      roommateCount: CONFIG.roommates.count,
      doorHpLv1: CONFIG.door.hp[1],
    },
    advance: { type: 'manual', ref: null },
    highlight: null,
    skippable: true,
  }),
  createStep({
    id: 'guide.boarding.findRoom',
    chapter: 'ch1-basics',
    title: '倒计时内抢占空宿舍上床',
    template: '熄灯前有 {boardingDuration} 秒入住时间，快选一间空宿舍走近冷凝床并上床关门。每间房的起始设施进房才会揭晓，梦魇将在 {spawnDelay} 秒后现身。',
    inject: {
      boardingDuration: CONFIG.boarding.duration,
      spawnDelay: CONFIG.spawnDelay,
    },
    advance: { type: 'event', ref: 'player.boardedBed' },
    highlight: 'canvas:bed',
    skippable: true,
  }),
  createStep({
    id: 'guide.economy.dreamResource',
    chapter: 'ch1-basics',
    title: '认识梦能与冷凝床',
    template: '开局自带 {startingDream} 梦能，一级冷凝床每秒产出 {bedIncomeLv1} 梦能。攒够 {bedUpgradeDreamLv2} 梦能升级冷凝床后，产率会翻倍到每秒 {bedIncomeLv2} 梦能。',
    inject: {
      startingDream: CONFIG.startingDream,
      bedIncomeLv1: CONFIG.bed.income[1],
      bedUpgradeDreamLv2: bedLv2.dream,
      bedIncomeLv2: CONFIG.bed.income[2],
    },
    advance: { type: 'manual', ref: null },
    highlight: '#hud-resources',
    skippable: true,
  }),
  createStep({
    id: 'guide.economy.upgradeBed',
    chapter: 'ch1-basics',
    title: '升级冷凝床加速产出',
    template: '消耗 {bedUpgradeDreamLv2} 梦能将冷凝床升至二级，把每秒梦能产率提升到 {bedIncomeLv2}。尽早提升经济产率，才能稳住后续防线与炮台节奏。',
    inject: {
      bedUpgradeDreamLv2: bedLv2.dream,
      bedIncomeLv2: CONFIG.bed.income[2],
    },
    advance: { type: 'state', ref: 'player.bedLevelAtLeast2' },
    highlight: '#hud-bed-btn',
    skippable: true,
  }),
  createStep({
    id: 'guide.economy.reagentResource',
    chapter: 'ch1-basics',
    title: '建造层析仪产出试剂',
    template: '开局试剂为 {startingReagent} 且不会自动增长，请花 {analyzerCostDream} 梦能建造{analyzerName}，每秒产出 {analyzerRateLv1} 试剂。冷凝床从 {bedReagentLevel} 级起需要试剂，并受 {bedDoorGateLevel} 级气密门门槛限制。',
    inject: {
      startingReagent: CONFIG.startingReagent,
      analyzerName: analyzerDef.name,
      analyzerCostDream: analyzerDef.buildCost.dream,
      analyzerRateLv1: analyzerLv1.reagentPerSec,
      bedReagentLevel: firstBedReagentLevel,
      bedDoorGateLevel: bedDoorGateAtReagent,
    },
    advance: { type: 'event', ref: 'device.analyzerBuilt' },
    highlight: '#dock-analyzer',
    skippable: true,
  }),
]);

export const TUTORIAL_CHAPTERS = deepFreeze([
  {
    id: 'ch1-basics',
    title: '第一章：目标与胜负、入住阶段与经济双资源',
    summary: '掌握守夜胜负条件、开局抢房上床节奏，以及梦能与试剂双资源的运转规律。',
    paragraphs: [
      createParagraph({
        template: '本局包含 {roomCount} 间宿舍与 {roommateCount} 名舍友，气密门初始血量为 {doorHpLv1}。守住气密门并彻底击退全部梦魇即可获胜，房门被攻破或未及时进房被梦魇追上则本局失败。',
        inject: {
          roomCount: ROOMS.length,
          roommateCount: CONFIG.roommates.count,
          doorHpLv1: CONFIG.door.hp[1],
        },
      }),
      createParagraph({
        template: '开局共有 {boardingDuration} 秒入住倒计时，需尽快走入空宿舍并靠近冷凝床上床锁门。每间房的隐藏起始设施在进房后揭晓，梦魇会在 {spawnDelay} 秒后从楼梯口现身。',
        inject: {
          boardingDuration: CONFIG.boarding.duration,
          spawnDelay: CONFIG.spawnDelay,
        },
      }),
      createParagraph({
        template: '开局资源为 {startingDream} 梦能与 {startingReagent} 试剂，一级冷凝床每秒产出 {bedIncomeLv1} 梦能，花费 {bedUpgradeDreamLv2} 梦能升至二级后产率提升至每秒 {bedIncomeLv2} 梦能。冷凝床升至 {bedReagentLevel} 级起需要额外消耗 {bedReagentAtGate} 试剂，且要求气密门至少达到 {bedDoorGateLevel} 级。',
        inject: {
          startingDream: CONFIG.startingDream,
          startingReagent: CONFIG.startingReagent,
          bedIncomeLv1: CONFIG.bed.income[1],
          bedUpgradeDreamLv2: bedLv2.dream,
          bedIncomeLv2: CONFIG.bed.income[2],
          bedReagentLevel: firstBedReagentLevel,
          bedReagentAtGate: bedReagentAtGate,
          bedDoorGateLevel: bedDoorGateAtReagent,
        },
      }),
      createParagraph({
        template: '试剂不会自动增长，需花费 {analyzerCostDream} 梦能建造{analyzerName}，一级每秒产出 {analyzerRateLv1} 试剂且支持纯梦能升级。中后期还可花费 {dreamMineCostDream} 梦能建造{dreamMineName}（上限 {dreamMineMaxCount} 座）扩充梦能来源。',
        inject: {
          analyzerCostDream: analyzerDef.buildCost.dream,
          analyzerName: analyzerDef.name,
          analyzerRateLv1: analyzerLv1.reagentPerSec,
          dreamMineCostDream: dreamMineDef.buildCost.dream,
          dreamMineName: dreamMineDef.name,
          dreamMineMaxCount: dreamMineDef.maxCount,
        },
      }),
    ],
    stepIds: TUTORIAL_STEPS.filter((step) => step.chapter === 'ch1-basics').map((step) => step.id),
  },
]);

const STEP_INDEX_MAP = new Map(TUTORIAL_STEPS.map((step, index) => [step.id, index]));
const CHAPTER_MAP = new Map(TUTORIAL_CHAPTERS.map((chapter) => [chapter.id, chapter]));

export function getTutorialStepIndex(stepId) {
  if (typeof stepId !== 'string' || !STEP_INDEX_MAP.has(stepId)) return -1;
  return STEP_INDEX_MAP.get(stepId);
}

export function getTutorialStep(stepId) {
  const index = getTutorialStepIndex(stepId);
  return index >= 0 ? TUTORIAL_STEPS[index] : null;
}

export function getNextTutorialStep(stepId) {
  const index = getTutorialStepIndex(stepId);
  if (index < 0 || index + 1 >= TUTORIAL_STEPS.length) return null;
  return TUTORIAL_STEPS[index + 1];
}

export function getTutorialChapter(chapterId) {
  if (typeof chapterId !== 'string') return null;
  return CHAPTER_MAP.get(chapterId) || null;
}

export function getChapterSteps(chapterId) {
  const chapter = getTutorialChapter(chapterId);
  if (!chapter) return [];
  return chapter.stepIds.map((id) => getTutorialStep(id)).filter(Boolean);
}

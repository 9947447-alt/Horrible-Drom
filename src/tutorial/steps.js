// 新手教程步骤与全部 12 章纯数据定义（零 DOM 依赖，所有数值由 src/content 导出注入）。

import {
  CONFIG,
  DIFFICULTIES,
  TUTORIAL_RUN_CONFIG,
  ROOMS,
  ACID_STAGES,
  BLIND_BOX_DEF,
  WEAKNESS_MULT,
  RESIST_MULT,
  REACTIONS,
  TUTORIAL_CHAPTER_DEFS,
  renderTemplate,
  getBedUpgradeCost,
  getDoorUpgradeCost,
  getDoorRepairCost,
  getDeviceDef,
  getDeviceStats,
  getSeriesMeta,
  getBuildingSellRefund,
} from '../content/index.js';

export { renderTemplate };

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

const bedLv2 = getBedUpgradeCost(1);
const doorLv2 = getDoorUpgradeCost(1);
const firstBedReagentLevel = CONFIG.bed.upgradeReagent.findIndex((amount) => amount > 0);
const bedDoorGateAtReagent = CONFIG.bed.doorGate[firstBedReagentLevel];
const analyzerDef = getDeviceDef('analyzer');
const analyzerLv1 = getDeviceStats('analyzer', 1);
const dreamMineDef = getDeviceDef('dream_mine');
const dreamMineLv1 = getDeviceStats('dream_mine', 1);
const catalystDef = getDeviceDef('catalyst');
const acidSeriesMeta = getSeriesMeta('acid');
const silicaStage = ACID_STAGES[0];
const sulfuricStage = ACID_STAGES.find((stage) => stage.id === 'sulfuric') || ACID_STAGES[3];
const catalyticReaction = REACTIONS.find((reaction) => reaction.id === 'catalytic_oxidation') || REACTIONS[0];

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

// Phase 1 既有 5 个实战引导步骤（Phase 3 再扩充其余章节实战步骤，此处保持步骤 id 与逻辑稳定）。
export const TUTORIAL_STEPS = deepFreeze([
  createStep({
    id: 'guide.goal.overview',
    chapter: 'ch01-goal',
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
    chapter: 'ch02-boarding',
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
    chapter: 'ch03-economy',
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
    chapter: 'ch03-economy',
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
    chapter: 'ch03-economy',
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

// Phase 2：补全全部 12 章图鉴教程章节数据，并与实战步骤双向绑定。
export const TUTORIAL_CHAPTERS = deepFreeze(
  TUTORIAL_CHAPTER_DEFS.map((chapter) => ({
    ...chapter,
    stepIds: TUTORIAL_STEPS.filter((step) => step.chapter === chapter.id).map((step) => step.id),
  })),
);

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

// Phase 3：9 步交互式引导实战任务链（全部数值由 src/content 导出注入，禁止手写魔法数）。
export const GUIDED_ADVANCE_REFS = deepFreeze({
  event: [
    'player.boardedBed',
    'tutorial.economyBuilt',
    'tutorial.turretBuilt',
    'tutorial.bedGateBlocked',
    'tutorial.reactionTriggered',
    'tutorial.blindboxAndDemolish',
    'tutorial.nightmareRetreated',
  ],
  state: ['player.doorLevelAtLeast2'],
});

function createGuidedStep({
  id,
  chapter,
  title,
  template,
  inject = {},
  advance,
  highlight = null,
  highlightFlow = [],
  skippable = true,
}) {
  return {
    ...createStep({ id, chapter, title, template, inject, advance, highlight, skippable }),
    highlightFlow: Array.isArray(highlightFlow) ? highlightFlow.slice() : [],
  };
}

export const GUIDED_TUTORIAL_STEPS = deepFreeze([
  createGuidedStep({
    id: 'guide.p3.boarding',
    chapter: 'ch02-boarding',
    title: '入住空宿舍并上床锁门',
    template: '熄灯前有 {boardingDuration} 秒抢房时间，移动或点击空宿舍靠近冷凝床即可上床关门。梦魇将在 {spawnDelay} 秒后从楼梯间现身。',
    inject: {
      boardingDuration: CONFIG.boarding.duration,
      spawnDelay: CONFIG.spawnDelay,
    },
    advance: { type: 'event', ref: 'player.boardedBed' },
    highlight: 'canvas:dorm-room',
    highlightFlow: ['canvas:dorm-room'],
    skippable: true,
  }),
  createGuidedStep({
    id: 'guide.p3.dreamEconomy',
    chapter: 'ch03-economy',
    title: '建产能设施产资源',
    template: '一级冷凝床每秒产出 {bedIncomeLv1} 梦能。打开建造抽屉切到「{economyTabLabel}」，先花 {analyzerCostDream} 梦能建造{analyzerName}产出试剂，随后仅需 {dreamMineCostReagent} 试剂即可建造{dreamMineName}（每秒额外产 {dreamMineIncomeLv1} 梦能）。',
    inject: {
      bedIncomeLv1: CONFIG.bed.income[1],
      economyTabLabel: '产能',
      analyzerCostDream: analyzerDef.buildCost.dream,
      analyzerName: analyzerDef.name,
      dreamMineCostReagent: dreamMineDef.buildCost.reagent,
      dreamMineName: dreamMineDef.name,
      dreamMineIncomeLv1: dreamMineLv1.dreamPerSec,
    },
    advance: { type: 'event', ref: 'tutorial.economyBuilt' },
    highlight: '[data-build-item="analyzer"]',
    highlightFlow: [
      '[data-build-dock]',
      '[data-build-tab="economy"]',
      '[data-build-item="analyzer"]',
      '[data-build-cost]',
      'canvas:build-tile',
    ],
    skippable: true,
  }),
  createGuidedStep({
    id: 'guide.p3.firstTurret',
    chapter: 'ch05-towers',
    title: '建第一座炮台并读弱点抗性',
    template: '切到「{towerTabLabel}」选中{silicaName}（射程 {silicaRange} 格），看清放置预览的射程圈后落格建造。命中梦魇弱点伤害乘 {weaknessMult}，撞到抗性则乘 {resistMult}。',
    inject: {
      towerTabLabel: '炮台',
      silicaName: silicaStage.name,
      silicaRange: silicaStage.baseRange,
      weaknessMult: WEAKNESS_MULT,
      resistMult: RESIST_MULT,
    },
    advance: { type: 'event', ref: 'tutorial.turretBuilt' },
    highlight: '[data-build-item="acid"]',
    highlightFlow: [
      '[data-build-tab="tower"]',
      '[data-build-item="acid"]',
      '[data-build-preview]',
      'canvas:build-tile',
    ],
    skippable: true,
  }),
  createGuidedStep({
    id: 'guide.p3.bedGate',
    chapter: 'ch03-economy',
    title: '升床发育与门槛规则',
    template: '升床到第 {bedGateTargetLevel} 级需气密门先达 {bedGateDoorLevel} 级并备齐 {bedReagentLv4} 试剂（二级升床需 {bedUpgradeDreamLv2} 梦能）。尝试升床遇门槛或看卡片不可建状态与缺口数字，即可判清欠缺项。',
    inject: {
      bedGateTargetLevel: firstBedReagentLevel,
      bedGateDoorLevel: bedDoorGateAtReagent,
      bedReagentLv4: CONFIG.bed.upgradeReagent[firstBedReagentLevel],
      bedUpgradeDreamLv2: bedLv2.dream,
    },
    advance: { type: 'event', ref: 'tutorial.bedGateBlocked' },
    highlight: '[data-build-state]',
    highlightFlow: ['[data-build-state]', '[data-build-cost]'],
    skippable: true,
  }),
  createGuidedStep({
    id: 'guide.p3.upgradeDoor',
    chapter: 'ch04-door',
    title: '补升气密门稳住防线',
    template: '消耗 {doorCostLv2} 梦能把气密门升到二级，耐久从 {doorHpLv1} 提至 {doorHpLv2} 并回满。气密门战时也会按等级自动回血（脱战 {regenIdleDelay} 秒后回血更快），门够硬才能解锁高阶床位。',
    inject: {
      doorCostLv2: doorLv2.dream,
      doorHpLv1: CONFIG.door.hp[1],
      doorHpLv2: CONFIG.door.hp[2],
      regenIdleDelay: CONFIG.door.regenIdleDelay,
    },
    advance: { type: 'state', ref: 'player.doorLevelAtLeast2' },
    highlight: '[data-ref="doorUpBtn"]',
    highlightFlow: ['[data-ref="doorUpBtn"]'],
    skippable: true,
  }),
  createGuidedStep({
    id: 'guide.p3.reactionChain',
    chapter: 'ch07-reactions',
    title: '按预览触发相邻反应链',
    template: '先建{analyzerName}（{analyzerCostDream} 梦能）产试剂，再依放置预览在{acidName}邻格放置{catalystName}（纯试剂 {catalystCostReagent}）。真实触发「{reactionName}」后酸系伤害提升 {acidDmgBonusPct}%。',
    inject: {
      analyzerName: analyzerDef.name,
      analyzerCostDream: analyzerDef.buildCost.dream,
      acidName: acidSeriesMeta.name,
      catalystName: catalystDef.name,
      catalystCostReagent: catalystDef.buildCost.reagent,
      reactionName: catalyticReaction.name,
      acidDmgBonusPct: Math.round((catalyticReaction.effect?.acidDamageBonus || 0) * 100),
    },
    advance: { type: 'event', ref: 'tutorial.reactionTriggered' },
    highlight: '[data-build-preview]',
    highlightFlow: [
      '[data-build-tab="buff"]',
      '[data-build-item="catalyst"]',
      '[data-build-preview]',
      'canvas:build-tile',
    ],
    skippable: true,
  }),
  createGuidedStep({
    id: 'guide.p3.blindboxDemolish',
    chapter: 'ch08-blindbox',
    title: '开一次盲盒与拆除返还',
    template: '切到「{blindBoxTabLabel}」开一次{blindBoxName}（起价 {blindBoxBaseCost} 梦能、随床位翻倍，冷却 {blindBoxCooldown} 秒），随机抽出设施或补给。若开出不合用的设备，选中后点常显的拆除入口可返还 {sellRefundPct}% 成本。',
    inject: {
      blindBoxTabLabel: '盲盒',
      blindBoxBaseCost: CONFIG.blindBox.baseCost,
      blindBoxName: BLIND_BOX_DEF.name,
      blindBoxCooldown: CONFIG.blindBox.cooldown,
      sellRefundPct: Math.round(CONFIG.sellRefund * 100),
    },
    advance: { type: 'event', ref: 'tutorial.blindboxAndDemolish' },
    highlight: '[data-build-demolish]',
    highlightFlow: [
      '[data-build-tab="blindbox"]',
      '[data-build-item="blind_box"]',
      'canvas:build-tile',
      'canvas:building-select',
      '[data-build-demolish]',
    ],
    skippable: true,
  }),
  createGuidedStep({
    id: 'guide.p3.nightmareRetreat',
    chapter: 'ch09-nightmares',
    title: '观察梦魇回巢与灼烧减疗',
    template: '梦魇血量低于 {retreatHpPct}% 会退回东西南北回血点回血至 {retreatHealTargetPct}%。实战将酸系进阶为{sulfuricName}可使回血效率降低 {burnHealReductionPct}%，并能顺路拦截击杀。',
    inject: {
      retreatHpPct: Math.round(CONFIG.nightmare.retreatHpPct * 100),
      retreatHealTargetPct: Math.round(CONFIG.nightmare.retreatHealTargetPct * 100),
      sulfuricName: sulfuricStage.name,
      burnHealReductionPct: Math.round(CONFIG.nightmare.burnHealReduction * 100),
    },
    advance: { type: 'event', ref: 'tutorial.nightmareRetreated' },
    highlight: 'canvas:nightmare-retreat',
    highlightFlow: ['canvas:nightmare-retreat'],
    skippable: true,
  }),
  createGuidedStep({
    id: 'guide.p3.secondaryAndFinish',
    chapter: 'ch12-playbook',
    title: '次魇预告与正式守夜准备',
    template: '双魇局会在后期钻出第二只梦魇（本引导局第 {tutorialSecondaryAt} 秒、噩梦 {nightmareSecondaryAt} 秒、深渊 {abyssSecondaryAt} 秒，提前 {secondaryWarnBefore} 秒预警），出现前记得补足火力。点击完成即可去图鉴深究或直接开正式局。',
    inject: {
      tutorialSecondaryAt: TUTORIAL_RUN_CONFIG.secondaryAt,
      nightmareSecondaryAt: DIFFICULTIES.nightmare.secondaryAt,
      abyssSecondaryAt: DIFFICULTIES.abyss.secondaryAt,
      secondaryWarnBefore: TUTORIAL_RUN_CONFIG.secondaryWarnBefore,
    },
    advance: { type: 'manual', ref: null },
    highlight: '[data-ref="dawnLabel"]',
    highlightFlow: ['[data-ref="dawnLabel"]'],
    skippable: true,
  }),
]);

const GUIDED_INDEX_MAP = new Map(GUIDED_TUTORIAL_STEPS.map((step, index) => [step.id, index]));

export function getGuidedStepIndex(stepId) {
  if (typeof stepId !== 'string' || !GUIDED_INDEX_MAP.has(stepId)) return -1;
  return GUIDED_INDEX_MAP.get(stepId);
}

export function getGuidedStep(stepId) {
  const index = getGuidedStepIndex(stepId);
  return index >= 0 ? GUIDED_TUTORIAL_STEPS[index] : null;
}

export function getNextGuidedStep(stepId) {
  const index = getGuidedStepIndex(stepId);
  if (index < 0 || index + 1 >= GUIDED_TUTORIAL_STEPS.length) return null;
  return GUIDED_TUTORIAL_STEPS[index + 1];
}

// Phase 4：局内上下文提示（L3）纯数据定义与内容注入（每条仅在首次发生时触发，跨局持久化不再重复）。
export const HINT_AUTO_DISMISS_MS = 5000;

export const CONTEXTUAL_HINT_IDS = Object.freeze([
  'hint.door.firstHit',
  'hint.reagent.shortage',
  'hint.nightmare.retreat',
  'hint.bed.gateBlocked',
  'hint.blindbox.firstOpen',
  'hint.secondary.incoming',
]);

const neutralizerDef = getDeviceDef('neutralizer');
const repairBotDef = getDeviceDef('repair_bot');
const sampleBlindBoxRefund = getBuildingSellRefund({
  type: 'blind_box',
  blindBoxPaidDream: CONFIG.blindBox.baseCost,
});
const defaultRepairCostSample = getDoorRepairCost(
  1,
  Math.round(CONFIG.nightmare.baseDamage),
  CONFIG.door.hp[1],
);

export function formatSellRefundSummary(refund) {
  const dream = Math.max(0, Math.floor(Number(refund?.dream) || 0));
  const reagent = Math.max(0, Math.floor(Number(refund?.reagent) || 0));
  if (dream > 0 && reagent > 0) return `${dream} 梦能、${reagent} 试剂`;
  if (reagent > 0) return `${reagent} 试剂`;
  return `${dream} 梦能`;
}

function createContextualHint({ id, priority, chapter, title, template, inject = {} }) {
  return {
    id,
    priority,
    chapter,
    title,
    template,
    inject: { ...inject },
    body: renderTemplate(template, inject),
  };
}

export const CONTEXTUAL_HINTS = deepFreeze([
  createContextualHint({
    id: 'hint.door.firstHit',
    priority: 1,
    chapter: 'ch04-door',
    title: '气密门首次受击',
    template: '点击气密门或补门按钮可手动补门（当前修门约 {repairCost} 梦能，最低 {repairMinCost} 梦能），或建{neutralizerName}、{repairBotName}稳住耐久。脱战 {regenIdleDelay} 秒后门体还会自动回血，避免空耗。',
    inject: {
      repairCost: defaultRepairCostSample,
      repairMinCost: CONFIG.repair.minCost,
      neutralizerName: neutralizerDef.name,
      repairBotName: repairBotDef.name,
      regenIdleDelay: CONFIG.door.regenIdleDelay,
    },
  }),
  createContextualHint({
    id: 'hint.reagent.shortage',
    priority: 2,
    chapter: 'ch03-economy',
    title: '试剂不足受阻',
    template: '当前建造因试剂受阻（{shortageReason}），开局试剂为 {startingReagent} 且不会自动增长。先建{analyzerName}（{analyzerCostDream} 梦能，每秒产 {analyzerRateLv1} 试剂）补齐产能后再建。',
    inject: {
      shortageReason: `缺试剂 ${catalystDef.buildCost.reagent}`,
      startingReagent: CONFIG.startingReagent,
      analyzerName: analyzerDef.name,
      analyzerCostDream: analyzerDef.buildCost.dream,
      analyzerRateLv1: analyzerLv1.reagentPerSec,
    },
  }),
  createContextualHint({
    id: 'hint.nightmare.retreat',
    priority: 3,
    chapter: 'ch09-nightmares',
    title: '梦魇首次回巢',
    template: '梦魇残血回巢将持续 {retreatDuration} 秒并尝试回血至 {retreatHealTargetPct}%。进阶{sulfuricName}可使回血效率降低 {burnHealReductionPct}%，趁其回血冷却 {retreatCooldown} 秒窗口补足火力追击。',
    inject: {
      retreatDuration: CONFIG.nightmare.retreatDuration,
      retreatHealTargetPct: Math.round(CONFIG.nightmare.retreatHealTargetPct * 100),
      sulfuricName: sulfuricStage.name,
      burnHealReductionPct: Math.round(CONFIG.nightmare.burnHealReduction * 100),
      retreatCooldown: CONFIG.nightmare.retreatCooldown,
    },
  }),
  createContextualHint({
    id: 'hint.bed.gateBlocked',
    priority: 4,
    chapter: 'ch03-economy',
    title: '升床触发门级门槛',
    template: '冷凝床升至第 {targetBedLevel} 级前，气密门须先达到 {requiredDoorLevel} 级（当前 {currentDoorLevel} 级）。按先升门再升床的顺序推进，防线与经济才能同步解锁。',
    inject: {
      targetBedLevel: firstBedReagentLevel,
      requiredDoorLevel: bedDoorGateAtReagent,
      currentDoorLevel: 1,
    },
  }),
  createContextualHint({
    id: 'hint.blindbox.firstOpen',
    priority: 5,
    chapter: 'ch08-blindbox',
    title: '盲盒设施可拆除返还',
    template: '若开出不合用的设施，选中后拆除可返还 {refundSummary}（常规装置返还 {sellRefundPct}% 成本）。及时腾出格子换主力设备，避免占位拖慢节奏。',
    inject: {
      refundSummary: formatSellRefundSummary(sampleBlindBoxRefund),
      sellRefundPct: Math.round(CONFIG.sellRefund * 100),
    },
  }),
  createContextualHint({
    id: 'hint.secondary.incoming',
    priority: 6,
    chapter: 'ch11-difficulty',
    title: '次魇即将现身',
    template: '第二只梦魇将在 {remainingSec} 秒后现身（本难度第 {secondaryAt} 秒刷出）。趁最后窗口补齐炮台火力并把气密门修满或升一级，避免双线承压。',
    inject: {
      remainingSec: TUTORIAL_RUN_CONFIG.secondaryWarnBefore,
      secondaryAt: DIFFICULTIES.nightmare.secondaryAt,
    },
  }),
]);

const CONTEXTUAL_HINT_MAP = new Map(CONTEXTUAL_HINTS.map((hint) => [hint.id, hint]));

export function getContextualHint(hintId) {
  if (typeof hintId !== 'string') return null;
  return CONTEXTUAL_HINT_MAP.get(hintId) || null;
}

export function buildContextualHint(hintId, injectOverrides = {}) {
  const base = getContextualHint(hintId);
  if (!base) return null;
  const inject = { ...base.inject };
  if (injectOverrides && typeof injectOverrides === 'object') {
    for (const [key, value] of Object.entries(injectOverrides)) {
      if (value !== undefined && value !== null && Object.prototype.hasOwnProperty.call(inject, key)) {
        inject[key] = value;
      }
    }
  }
  return {
    id: base.id,
    priority: base.priority,
    chapter: base.chapter,
    title: base.title,
    template: base.template,
    inject,
    body: renderTemplate(base.template, inject),
  };
}

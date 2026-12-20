import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CONFIG,
  DIFFICULTIES,
  ROOMS,
  ROOMMATE_NAMES,
  DAMAGE_TYPES,
  TOWER_SERIES,
  ACID_STAGES,
  SPECIAL_TOWERS,
  DEVICES,
  SPECIAL_FACILITIES,
  BLIND_BOX_DEF,
  STARTER_POOL,
  NIGHTMARES,
  WEAKNESS_MULT,
  RESIST_MULT,
  REACTIONS,
  ROOMMATE_TRAITS,
  RELIC_REWARDS,
  ACHIEVEMENTS,
  DAILY_MODIFIERS,
  TUTORIAL_CHAPTER_DEFS,
  getBedUpgradeCost,
  getDoorUpgradeCost,
  getDeviceDef,
  getDeviceStats,
  getBlindBoxCost,
} from '../src/content/index.js';
import {
  ADVANCE_TYPES,
  VALID_ADVANCE_REFS,
  TUTORIAL_STEPS,
  TUTORIAL_CHAPTERS,
  renderTemplate,
  getTutorialStep,
  getTutorialStepIndex,
  getNextTutorialStep,
  getTutorialChapter,
  getChapterSteps,
} from '../src/tutorial/steps.js';
import { hasIcon } from '../src/ui/icons.js';
import { findEmojiMatches } from '../tools/check-production.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const EXPECTED_CHAPTER_IDS = [
  'ch01-goal',
  'ch02-boarding',
  'ch03-economy',
  'ch04-door',
  'ch05-towers',
  'ch06-devices',
  'ch07-reactions',
  'ch08-blindbox',
  'ch09-nightmares',
  'ch10-roommates',
  'ch11-difficulty',
  'ch12-playbook',
];

function countChineseSentences(text) {
  return String(text || '')
    .split(/[。！？]/)
    .map((part) => part.trim())
    .filter(Boolean).length;
}

test('教程步骤 id 全局唯一、字段完整且 advance/highlight/skippable 合法', () => {
  assert.ok(TUTORIAL_STEPS.length >= 5, 'Phase 1 实战步骤应完整保留');

  const seenIds = new Set();
  const validAdvanceTypes = new Set(ADVANCE_TYPES);
  const validEventRefs = new Set(VALID_ADVANCE_REFS.event);
  const validStateRefs = new Set(VALID_ADVANCE_REFS.state);

  for (const step of TUTORIAL_STEPS) {
    assert.equal(typeof step.id, 'string');
    assert.ok(step.id.length > 0, '步骤 id 不可为空');
    assert.ok(!seenIds.has(step.id), `步骤 id 重复: ${step.id}`);
    seenIds.add(step.id);

    assert.equal(typeof step.chapter, 'string');
    assert.ok(getTutorialChapter(step.chapter), `步骤 ${step.id} 引用了不存在的章节 ${step.chapter}`);

    assert.equal(typeof step.title, 'string');
    assert.ok(/[\u4e00-\u9fff]/.test(step.title), `步骤 ${step.id} title 须为中文`);
    assert.equal(typeof step.body, 'string');
    assert.ok(/[\u4e00-\u9fff]/.test(step.body), `步骤 ${step.id} body 须为中文`);

    assert.ok(step.advance && validAdvanceTypes.has(step.advance.type), `步骤 ${step.id} advance.type 非法`);
    if (step.advance.type === 'manual') {
      assert.equal(step.advance.ref, null, `manual 步骤 ${step.id} 的 ref 应为 null`);
    } else if (step.advance.type === 'event') {
      assert.ok(validEventRefs.has(step.advance.ref), `event 步骤 ${step.id} 的 ref 不在合法集合: ${step.advance.ref}`);
    } else if (step.advance.type === 'state') {
      assert.ok(validStateRefs.has(step.advance.ref), `state 步骤 ${step.id} 的 ref 不在合法集合: ${step.advance.ref}`);
    }

    assert.ok(
      step.highlight === null || (typeof step.highlight === 'string' && step.highlight.length > 0),
      `步骤 ${step.id} highlight 须为 null 或非空字符串`,
    );
    assert.equal(typeof step.skippable, 'boolean');
  }
});

test('12 章图鉴教程齐全、图标有效且与 content 同源', () => {
  assert.equal(TUTORIAL_CHAPTERS.length, 12, '必须包含全部 12 章教程');
  assert.deepEqual(TUTORIAL_CHAPTERS.map((c) => c.id), EXPECTED_CHAPTER_IDS);
  assert.deepEqual(TUTORIAL_CHAPTER_DEFS.map((c) => c.id), EXPECTED_CHAPTER_IDS);

  TUTORIAL_CHAPTERS.forEach((chapter, index) => {
    assert.equal(chapter.order, index + 1, `${chapter.id} order 应连续递增`);
    assert.ok(/[\u4e00-\u9fff]/.test(chapter.title), `${chapter.id} title 须为中文`);
    assert.ok(/[\u4e00-\u9fff]/.test(chapter.summary), `${chapter.id} summary 须为中文`);
    assert.equal(hasIcon(chapter.icon), true, `${chapter.id} icon (${chapter.icon}) 须存在于 icons.js`);
    assert.ok(Array.isArray(chapter.paragraphs) && chapter.paragraphs.length >= 3, `${chapter.id} 至少应有 3 段`);
    assert.equal(chapter.paragraphs.length, TUTORIAL_CHAPTER_DEFS[index].paragraphs.length);
  });
});

test('教程文案遵守中文纪律：无 Emoji、无未替换占位符、无手写魔法数、每步不超过 3 句', () => {
  const stripPlaceholders = (tpl) => String(tpl || '').replace(/\{[A-Za-z0-9_]+\}/g, '');

  for (const step of TUTORIAL_STEPS) {
    assert.equal(findEmojiMatches(step.title).length, 0, `${step.id} title 禁止 Emoji`);
    assert.equal(findEmojiMatches(step.body).length, 0, `${step.id} body 禁止 Emoji`);
    assert.ok(!/\{[A-Za-z0-9_]+\}/.test(step.body), `${step.id} body 存在未替换占位符: ${step.body}`);
    assert.ok(!/\d/.test(stripPlaceholders(step.template)), `${step.id} template 禁止手写阿拉伯数字魔法数: ${step.template}`);
    assert.equal(step.body, renderTemplate(step.template, step.inject), `${step.id} body 应由 template + inject 渲染`);

    const sentences = countChineseSentences(step.body);
    assert.ok(sentences >= 1 && sentences <= 3, `${step.id} body 句数应为 1..3（实际 ${sentences}）`);
  }

  for (const chapter of TUTORIAL_CHAPTERS) {
    assert.equal(findEmojiMatches(chapter.title).length, 0, `${chapter.id} title 禁止 Emoji`);
    assert.equal(findEmojiMatches(chapter.summary).length, 0, `${chapter.id} summary 禁止 Emoji`);
    assert.ok(!/\d/.test(chapter.title), `${chapter.id} title 禁止手写魔法数`);
    assert.ok(!/\d/.test(chapter.summary), `${chapter.id} summary 禁止手写魔法数`);

    for (const para of chapter.paragraphs) {
      assert.equal(findEmojiMatches(para.heading || '').length, 0, `${chapter.id} heading 禁止 Emoji`);
      assert.equal(findEmojiMatches(para.text).length, 0, `${chapter.id} 段落禁止 Emoji`);
      assert.ok(/[\u4e00-\u9fff]/.test(para.text), `${chapter.id} 段落须为中文`);
      assert.ok(!/\{[A-Za-z0-9_]+\}/.test(para.text), `${chapter.id} 段落存在未替换占位符: ${para.text}`);
      assert.ok(!/\d/.test(stripPlaceholders(para.template)), `${chapter.id} 段落模板禁止手写魔法数: ${para.template}`);
      assert.equal(para.text, renderTemplate(para.template, para.inject));
    }
  }
});

test('步骤与全部 12 章核心注入数值与 src/content 导出严格一致', () => {
  const bedLv2 = getBedUpgradeCost(1);
  const doorLv2 = getDoorUpgradeCost(1);
  const firstBedReagentLevel = CONFIG.bed.upgradeReagent.findIndex((v) => v > 0);
  const bedDoorGateAtReagent = CONFIG.bed.doorGate[firstBedReagentLevel];
  const analyzerDef = getDeviceDef('analyzer');
  const analyzerLv1 = getDeviceStats('analyzer', 1);
  const dreamMineDef = getDeviceDef('dream_mine');

  // 1) 实战步骤注入数值校验
  const expectedByStepId = {
    'guide.goal.overview': {
      roomCount: ROOMS.length,
      roommateCount: CONFIG.roommates.count,
      doorHpLv1: CONFIG.door.hp[1],
    },
    'guide.boarding.findRoom': {
      boardingDuration: CONFIG.boarding.duration,
      spawnDelay: CONFIG.spawnDelay,
    },
    'guide.economy.dreamResource': {
      startingDream: CONFIG.startingDream,
      bedIncomeLv1: CONFIG.bed.income[1],
      bedUpgradeDreamLv2: bedLv2.dream,
      bedIncomeLv2: CONFIG.bed.income[2],
    },
    'guide.economy.upgradeBed': {
      bedUpgradeDreamLv2: bedLv2.dream,
      bedIncomeLv2: CONFIG.bed.income[2],
    },
    'guide.economy.reagentResource': {
      startingReagent: CONFIG.startingReagent,
      analyzerName: analyzerDef.name,
      analyzerCostDream: analyzerDef.buildCost.dream,
      analyzerRateLv1: analyzerLv1.reagentPerSec,
      bedReagentLevel: firstBedReagentLevel,
      bedDoorGateLevel: bedDoorGateAtReagent,
    },
  };

  for (const [stepId, expectedInject] of Object.entries(expectedByStepId)) {
    const step = getTutorialStep(stepId);
    assert.ok(step, `缺少预期步骤 ${stepId}`);
    assert.deepEqual(step.inject, expectedInject, `${stepId} 注入数值与 src/content 不一致`);
    for (const val of Object.values(expectedInject)) {
      assert.ok(step.body.includes(String(val)), `${stepId} body 应包含注入值 ${val}`);
    }
  }

  // 2) 12 章核心数值逐章核对
  const ch1 = getTutorialChapter('ch01-goal');
  assert.equal(ch1.paragraphs[0].inject.roomCount, ROOMS.length);
  assert.equal(ch1.paragraphs[0].inject.roommateCount, CONFIG.roommates.count);
  assert.equal(ch1.paragraphs[0].inject.doorHpLv1, CONFIG.door.hp[1]);
  assert.equal(ch1.paragraphs[0].inject.dawnSeconds, DIFFICULTIES.normal.dawnSeconds);
  assert.equal(ch1.paragraphs[2].inject.dailyModCount, DAILY_MODIFIERS.length);
  assert.equal(ch1.paragraphs[2].inject.achievementCount, ACHIEVEMENTS.length);

  const ch2 = getTutorialChapter('ch02-boarding');
  assert.equal(ch2.paragraphs[0].inject.boardingDuration, CONFIG.boarding.duration);
  assert.equal(ch2.paragraphs[0].inject.playerSpeed, CONFIG.boarding.playerSpeed);
  assert.equal(ch2.paragraphs[0].inject.roommateSpeed, CONFIG.boarding.roommateSpeed);
  assert.equal(ch2.paragraphs[0].inject.spawnDelay, CONFIG.spawnDelay);
  assert.equal(ch2.paragraphs[1].inject.emptyRoomCount, ROOMS.length - CONFIG.roommates.count - 1);
  assert.equal(ch2.paragraphs[2].inject.starterPoolCount, STARTER_POOL.length);
  assert.equal(ch2.paragraphs[2].inject.specialFacCount, SPECIAL_FACILITIES.length);

  const ch3 = getTutorialChapter('ch03-economy');
  assert.equal(ch3.paragraphs[0].inject.startingDream, CONFIG.startingDream);
  assert.equal(ch3.paragraphs[0].inject.startingReagent, CONFIG.startingReagent);
  assert.equal(ch3.paragraphs[1].inject.bedMaxLevel, CONFIG.bed.maxLevel);
  assert.equal(ch3.paragraphs[1].inject.bedIncomeCurve, CONFIG.bed.income.slice(1).join(' / '));
  assert.equal(ch3.paragraphs[1].inject.bedCostLv2, bedLv2.dream);
  assert.equal(ch3.paragraphs[2].inject.mineMaxCount, dreamMineDef.maxCount);
  assert.equal(ch3.paragraphs[3].inject.analyzerRateCurve, analyzerDef.reagentPerSec.slice(1).join(' / '));

  const ch4 = getTutorialChapter('ch04-door');
  assert.equal(ch4.paragraphs[0].inject.doorMaxLevel, CONFIG.door.maxLevel);
  assert.equal(ch4.paragraphs[0].inject.doorHpCurve, CONFIG.door.hp.slice(1).join(' / '));
  assert.equal(ch4.paragraphs[0].inject.doorCostLv2, doorLv2.dream);
  for (const [bedLv, doorLv] of Object.entries(CONFIG.bed.doorGate)) {
    assert.ok(ch4.paragraphs[1].text.includes(`床${bedLv}级需门${doorLv}级`), `门系统应覆盖床${bedLv}级门槛`);
  }
  assert.equal(ch4.paragraphs[2].inject.repairRatioPct, Math.round(CONFIG.repair.costRatio * 100));
  assert.equal(ch4.paragraphs[2].inject.repairMinCost, CONFIG.repair.minCost);
  assert.equal(ch4.paragraphs[2].inject.regenIdleDelay, CONFIG.door.regenIdleDelay);
  assert.equal(ch4.paragraphs[3].inject.showerCooldown, CONFIG.shower.cooldown);
  assert.equal(ch4.paragraphs[3].inject.showerHealPct, Math.round(CONFIG.shower.healPct * 100));
  assert.equal(ch4.paragraphs[3].inject.showerPurifySec, CONFIG.shower.purifySeconds);

  const ch5 = getTutorialChapter('ch05-towers');
  assert.equal(ch5.paragraphs[0].inject.seriesCount, TOWER_SERIES.length);
  assert.equal(ch5.paragraphs[0].inject.specialCount, SPECIAL_TOWERS.length);
  assert.equal(ch5.paragraphs[0].inject.maxStage, CONFIG.acid.maxStage);
  assert.equal(ch5.paragraphs[0].inject.maxTier, CONFIG.acid.maxTier);
  const dmgPara = ch5.paragraphs[ch5.paragraphs.length - 1];
  assert.equal(dmgPara.inject.damageTypeCount, Object.keys(DAMAGE_TYPES).length);
  assert.equal(dmgPara.inject.weaknessMult, WEAKNESS_MULT);
  assert.equal(dmgPara.inject.resistMult, RESIST_MULT);

  const ch8 = getTutorialChapter('ch08-blindbox');
  assert.equal(ch8.paragraphs[0].inject.blindBoxName, BLIND_BOX_DEF.name);
  assert.equal(ch8.paragraphs[0].inject.baseCost, CONFIG.blindBox.baseCost);
  assert.equal(ch8.paragraphs[0].inject.costLv2, getBlindBoxCost(2, false).dream);
  assert.equal(ch8.paragraphs[0].inject.cooldown, CONFIG.blindBox.cooldown);
  assert.equal(ch8.paragraphs[1].inject.specialFacCount, SPECIAL_FACILITIES.length);
  for (const sf of SPECIAL_FACILITIES) {
    assert.ok(ch8.paragraphs[1].text.includes(sf.name), `第 8 章应覆盖特殊设施 ${sf.name}`);
  }
  assert.equal(ch8.paragraphs[2].inject.sellRefundPct, Math.round(CONFIG.sellRefund * 100));

  const ch9 = getTutorialChapter('ch09-nightmares');
  assert.equal(ch9.paragraphs[0].inject.maxLevel, CONFIG.nightmare.maxLevel);
  assert.equal(ch9.paragraphs[0].inject.baseHp, CONFIG.nightmare.baseHp);
  assert.equal(ch9.paragraphs[0].inject.skillLevels, CONFIG.pressure.skillsAt.join(' / '));
  assert.equal(ch9.paragraphs[1].inject.burnHealReductionPct, Math.round(CONFIG.nightmare.burnHealReduction * 100));
  assert.equal(ch9.paragraphs[2].inject.frenzyXpStep, CONFIG.nightmare.frenzyXpStep);
  assert.equal(ch9.paragraphs[2].inject.switchMin, CONFIG.nightmare.targetSwitchIntervalMin);
  assert.equal(ch9.paragraphs[2].inject.switchMax, CONFIG.nightmare.targetSwitchIntervalMax);

  const ch10 = getTutorialChapter('ch10-roommates');
  assert.equal(ch10.paragraphs[0].inject.rosterCount, ROOMMATE_NAMES.length);
  assert.equal(ch10.paragraphs[0].inject.roommateCount, CONFIG.roommates.count);
  assert.equal(ch10.paragraphs[0].inject.aggroWeight, CONFIG.nightmare.roommateAggroWeight);
  const relicPara = ch10.paragraphs[ch10.paragraphs.length - 1];
  assert.equal(relicPara.inject.relicCount, RELIC_REWARDS.length);
  for (const r of RELIC_REWARDS) {
    assert.ok(relicPara.text.includes(r.label), `第 10 章应覆盖遗物奖励 ${r.label}`);
  }

  const ch11 = getTutorialChapter('ch11-difficulty');
  const nmDiffPara = ch11.paragraphs.find((p) => p.refType === 'difficulty' && p.refId === 'nightmare');
  const abyssDiffPara = ch11.paragraphs.find((p) => p.refType === 'difficulty' && p.refId === 'abyss');
  assert.ok(nmDiffPara && nmDiffPara.text.includes(String(DIFFICULTIES.nightmare.secondaryAt)));
  assert.ok(abyssDiffPara && abyssDiffPara.text.includes(String(DIFFICULTIES.abyss.secondaryAt)));
  assert.equal(abyssDiffPara.inject.xpMult, DIFFICULTIES.abyss.xpMult);
  assert.ok(abyssDiffPara.text.includes('4 分钟'), '深渊次魇时间应严格以 config.js 的 240 秒（4 分钟）为准');

  const ch12 = getTutorialChapter('ch12-playbook');
  assert.equal(ch12.paragraphs[0].inject.boardingDuration, CONFIG.boarding.duration);
  assert.equal(ch12.paragraphs[0].inject.bedLv2Dream, bedLv2.dream);
  assert.equal(ch12.paragraphs[2].inject.sellRefundPct, Math.round(CONFIG.sellRefund * 100));
  assert.equal(ch12.paragraphs[3].inject.burnHealReductionPct, Math.round(CONFIG.nightmare.burnHealReduction * 100));
});

test('设备、反应链、炮台、梦魇、舍友流派与难度条目与源码一一对应无遗漏无臆造', () => {
  // 第 6 章：12 种设备严格一一对应
  const ch6 = getTutorialChapter('ch06-devices');
  const deviceParas = ch6.paragraphs.filter((p) => p.refType === 'device');
  assert.deepEqual(
    deviceParas.map((p) => p.refId),
    DEVICES.map((d) => d.type),
    '第 6 章设备条目必须与 src/content/towers.js DEVICES 严格一一对应',
  );
  for (const def of DEVICES) {
    const para = deviceParas.find((p) => p.refId === def.type);
    assert.equal(para.inject.name, def.name);
    assert.equal(para.inject.maxLevel, def.maxLevel);
    assert.ok(typeof para.inject.costText === 'string' && para.inject.costText.length > 0);
    if (def.buildCost.dream > 0) assert.ok(para.inject.costText.includes(String(def.buildCost.dream)));
    if (def.buildCost.reagent > 0) assert.ok(para.inject.costText.includes(String(def.buildCost.reagent)));
  }

  // 第 7 章：10 条反应链严格一一对应
  const ch7 = getTutorialChapter('ch07-reactions');
  const reactionParas = ch7.paragraphs.filter((p) => p.refType === 'reaction');
  assert.deepEqual(
    reactionParas.map((p) => p.refId),
    REACTIONS.map((r) => r.id),
    '第 7 章反应链条目必须与 src/content/reactions.js REACTIONS 严格一一对应',
  );
  for (const reaction of REACTIONS) {
    const para = reactionParas.find((p) => p.refId === reaction.id);
    assert.equal(para.inject.name, reaction.name);
    assert.equal(para.inject.desc, reaction.desc);
  }

  // 第 7 章：确认新版氧化主炮/络合主炮反应链组合准确
  const detOx = reactionParas.find((p) => p.refId === 'detonation_oxidation');
  assert.ok(detOx && detOx.inject.requiresText.includes('氧化主炮'));
  const resPara = reactionParas.find((p) => p.refId === 'aromatic_resonance');
  assert.ok(resPara && resPara.inject.name === '配位共振' && resPara.inject.requiresText.includes('络合主炮'));

  // 第 5 章：3 条六阶段主炮进化线（18 阶段）+ 2 座特化炮台严格一一对应
  const ch5 = getTutorialChapter('ch05-towers');
  assert.deepEqual(
    ch5.paragraphs.filter((p) => p.refType === 'tower_series').map((p) => p.refId),
    TOWER_SERIES.map((s) => s.type),
    '第 5 章主炮系列必须与 TOWER_SERIES（acid/oxid/chelate）一一对应',
  );
  assert.deepEqual(
    ch5.paragraphs.filter((p) => p.refType === 'series_stage').map((p) => p.refId),
    TOWER_SERIES.flatMap((s) => s.stages.map((st) => `${s.type}:${st.id}`)),
    '第 5 章全部 18 个主炮阶段必须与源码一一对应',
  );
  assert.deepEqual(
    ch5.paragraphs.filter((p) => p.refType === 'special_tower').map((p) => p.refId),
    SPECIAL_TOWERS.map((t) => t.type),
    '第 5 章特化炮台必须与 SPECIAL_TOWERS（cryo_turret/tesla_coil）一一对应',
  );

  // 第 9 章：6 种梦魇严格一一对应
  const ch9 = getTutorialChapter('ch09-nightmares');
  assert.deepEqual(
    ch9.paragraphs.filter((p) => p.refType === 'nightmare').map((p) => p.refId),
    NIGHTMARES.map((n) => n.id),
  );

  // 第 10 章：5 种舍友流派严格一一对应
  const ch10 = getTutorialChapter('ch10-roommates');
  assert.deepEqual(
    ch10.paragraphs.filter((p) => p.refType === 'roommate_trait').map((p) => p.refId),
    Object.keys(ROOMMATE_TRAITS),
  );

  // 第 11 章：4 档难度严格一一对应
  const ch11 = getTutorialChapter('ch11-difficulty');
  assert.deepEqual(
    ch11.paragraphs.filter((p) => p.refType === 'difficulty').map((p) => p.refId),
    Object.keys(DIFFICULTIES),
  );
});

test('章节引用完整且查询函数边界行为正确', () => {
  assert.equal(TUTORIAL_CHAPTERS.length, 12);
  const allReferencedStepIds = new Set();

  for (const chapter of TUTORIAL_CHAPTERS) {
    assert.ok(Array.isArray(chapter.stepIds), `${chapter.id} stepIds 须为数组`);
    const localSet = new Set();
    for (const stepId of chapter.stepIds) {
      assert.ok(!localSet.has(stepId), `章节 ${chapter.id} 包含重复 stepId: ${stepId}`);
      localSet.add(stepId);
      allReferencedStepIds.add(stepId);
      const step = getTutorialStep(stepId);
      assert.ok(step, `章节 ${chapter.id} 引用了不存在的步骤 ${stepId}`);
      assert.equal(step.chapter, chapter.id, `步骤 ${stepId} 的 chapter 与章节 ${chapter.id} 双向不一致`);
    }
    const chapterSteps = getChapterSteps(chapter.id);
    assert.deepEqual(chapterSteps.map((s) => s.id), chapter.stepIds);
  }

  for (const step of TUTORIAL_STEPS) {
    assert.ok(allReferencedStepIds.has(step.id), `步骤 ${step.id} 未被任何章节引用`);
  }

  assert.equal(getTutorialStepIndex(TUTORIAL_STEPS[0].id), 0);
  assert.equal(getTutorialStepIndex('nonexistent'), -1);
  assert.equal(getTutorialStep('nonexistent'), null);
  assert.equal(getNextTutorialStep(TUTORIAL_STEPS[0].id).id, TUTORIAL_STEPS[1].id);
  assert.equal(getNextTutorialStep(TUTORIAL_STEPS[TUTORIAL_STEPS.length - 1].id), null);
  assert.equal(getTutorialChapter('nonexistent'), null);
  assert.deepEqual(getChapterSteps('nonexistent'), []);
});

test('纯数据与状态机模块严禁 DOM/Storage 依赖', () => {
  const domRe = /\b(window|document|localStorage|sessionStorage|requestAnimationFrame)\b/;
  for (const rel of ['src/content/tutorial-chapters.js', 'src/tutorial/steps.js', 'src/tutorial/state.js']) {
    const code = readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(domRe.test(code), false, `${rel} 不得引用 DOM/Window/Storage`);
  }
});

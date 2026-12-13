import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CONFIG,
  ROOMS,
  getBedUpgradeCost,
  getDeviceDef,
  getDeviceStats,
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
import { findEmojiMatches } from '../tools/check-production.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function countChineseSentences(text) {
  return String(text || '')
    .split(/[。！？]/)
    .map((part) => part.trim())
    .filter(Boolean).length;
}

test('教程步骤 id 全局唯一、字段完整且 advance/highlight/skippable 合法', () => {
  assert.ok(TUTORIAL_STEPS.length >= 3, '第一章至少应包含目标/入住/经济相关步骤');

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
    assert.ok(Array.isArray(chapter.paragraphs) && chapter.paragraphs.length >= 3);
    for (const para of chapter.paragraphs) {
      assert.equal(findEmojiMatches(para.text).length, 0, `${chapter.id} 段落禁止 Emoji`);
      assert.ok(/[\u4e00-\u9fff]/.test(para.text), `${chapter.id} 段落须为中文`);
      assert.ok(!/\{[A-Za-z0-9_]+\}/.test(para.text), `${chapter.id} 段落存在未替换占位符`);
      assert.ok(!/\d/.test(stripPlaceholders(para.template)), `${chapter.id} 段落模板禁止手写魔法数: ${para.template}`);
      assert.equal(para.text, renderTemplate(para.template, para.inject));
    }
  }
});

test('教程所有注入数值与 src/content 导出严格一致', () => {
  const bedLv2 = getBedUpgradeCost(1);
  const firstBedReagentLevel = CONFIG.bed.upgradeReagent.findIndex((v) => v > 0);
  const bedReagentAtGate = CONFIG.bed.upgradeReagent[firstBedReagentLevel];
  const bedDoorGateAtReagent = CONFIG.bed.doorGate[firstBedReagentLevel];
  const analyzerDef = getDeviceDef('analyzer');
  const analyzerLv1 = getDeviceStats('analyzer', 1);
  const dreamMineDef = getDeviceDef('dream_mine');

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

  const ch1 = getTutorialChapter('ch1-basics');
  assert.ok(ch1, '缺少第一章 ch1-basics');
  assert.equal(ch1.paragraphs[0].inject.roomCount, ROOMS.length);
  assert.equal(ch1.paragraphs[0].inject.roommateCount, CONFIG.roommates.count);
  assert.equal(ch1.paragraphs[0].inject.doorHpLv1, CONFIG.door.hp[1]);
  assert.equal(ch1.paragraphs[1].inject.boardingDuration, CONFIG.boarding.duration);
  assert.equal(ch1.paragraphs[1].inject.spawnDelay, CONFIG.spawnDelay);
  assert.equal(ch1.paragraphs[2].inject.bedReagentAtGate, bedReagentAtGate);
  assert.equal(ch1.paragraphs[2].inject.bedDoorGateLevel, bedDoorGateAtReagent);
  assert.equal(ch1.paragraphs[3].inject.analyzerCostDream, analyzerDef.buildCost.dream);
  assert.equal(ch1.paragraphs[3].inject.analyzerRateLv1, analyzerLv1.reagentPerSec);
  assert.equal(ch1.paragraphs[3].inject.dreamMineCostDream, dreamMineDef.buildCost.dream);
  assert.equal(ch1.paragraphs[3].inject.dreamMineMaxCount, dreamMineDef.maxCount);
});

test('章节引用完整且查询函数边界行为正确', () => {
  assert.ok(TUTORIAL_CHAPTERS.length >= 1);
  const allReferencedStepIds = new Set();

  for (const chapter of TUTORIAL_CHAPTERS) {
    assert.ok(Array.isArray(chapter.stepIds) && chapter.stepIds.length > 0);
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

test('src/tutorial/steps.js 与 src/tutorial/state.js 严禁 DOM/Storage 依赖', () => {
  const domRe = /\b(window|document|localStorage|sessionStorage|requestAnimationFrame)\b/;
  for (const rel of ['src/tutorial/steps.js', 'src/tutorial/state.js']) {
    const code = readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(domRe.test(code), false, `${rel} 不得引用 DOM/Window/Storage`);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';

import { TUTORIAL_STEPS } from '../src/tutorial/steps.js';
import { createTutorialMachine, TUTORIAL_STATUS } from '../src/tutorial/state.js';

function makeClock(start = 1000, step = 100) {
  let current = start;
  return () => {
    current += step;
    return current;
  };
}

test('初始状态为 not-started，start() 启动到第一步且重复调用幂等', () => {
  const machine = createTutorialMachine({ now: makeClock(1000, 50) });
  const init = machine.getSnapshot();
  assert.equal(init.status, TUTORIAL_STATUS.NOT_STARTED);
  assert.equal(init.stepId, null);
  assert.equal(init.stepIndex, -1);
  assert.equal(init.currentStep, null);
  assert.equal(init.waitingForConfirm, false);
  assert.equal(init.totalSteps, TUTORIAL_STEPS.length);

  const started = machine.start();
  assert.equal(started.changed, true);
  assert.equal(started.snapshot.status, TUTORIAL_STATUS.IN_PROGRESS);
  assert.equal(started.snapshot.stepIndex, 0);
  assert.equal(started.snapshot.stepId, TUTORIAL_STEPS[0].id);
  assert.equal(started.snapshot.waitingForConfirm, true);
  assert.equal(started.snapshot.updatedAt, 1050);

  const again = machine.start();
  assert.equal(again.changed, false);
  assert.equal(again.snapshot.stepId, TUTORIAL_STEPS[0].id);
  assert.equal(again.snapshot.updatedAt, 1050);
});

test('完整推进第一章全部步骤（manual -> event -> manual -> state -> event -> completed）', () => {
  const machine = createTutorialMachine({ now: makeClock(2000, 10) });
  machine.start();

  // Step 1: manual
  assert.equal(machine.getCurrentStep().id, 'guide.goal.overview');
  assert.equal(machine.getSnapshot().waitingForConfirm, true);
  assert.equal(machine.handleEvent('player.boardedBed').advanced, false);
  assert.equal(machine.evaluateState({ 'player.bedLevelAtLeast2': true }).advanced, false);
  assert.equal(machine.confirmManual().advanced, true);

  // Step 2: event
  assert.equal(machine.getCurrentStep().id, 'guide.boarding.findRoom');
  assert.equal(machine.getSnapshot().waitingForConfirm, false);
  assert.equal(machine.confirmManual().advanced, false);
  assert.equal(machine.handleEvent('player.boardedBed').advanced, true);

  // Step 3: manual
  assert.equal(machine.getCurrentStep().id, 'guide.economy.dreamResource');
  assert.equal(machine.getSnapshot().waitingForConfirm, true);
  assert.equal(machine.confirmManual().advanced, true);

  // Step 4: state
  assert.equal(machine.getCurrentStep().id, 'guide.economy.upgradeBed');
  assert.equal(machine.evaluateState({ 'player.bedLevelAtLeast2': false }).advanced, false);
  assert.equal(machine.evaluateState({ 'player.bedLevelAtLeast2': true }).advanced, true);

  // Step 5: event -> completed
  assert.equal(machine.getCurrentStep().id, 'guide.economy.reagentResource');
  const finish = machine.handleEvent('device.analyzerBuilt');
  assert.equal(finish.advanced, true);
  assert.equal(finish.snapshot.status, TUTORIAL_STATUS.COMPLETED);
  assert.equal(finish.snapshot.stepId, null);
  assert.equal(finish.snapshot.stepIndex, -1);
  assert.equal(machine.getCurrentStep(), null);

  // 完成后继续发送事件、确认、跳过均保持 completed 不崩
  assert.equal(machine.handleEvent('player.boardedBed').advanced, false);
  assert.equal(machine.confirmManual().advanced, false);
  assert.equal(machine.skip().changed, false);
  assert.equal(machine.getSnapshot().status, TUTORIAL_STATUS.COMPLETED);
});

test('事件乱序、重复历史事件、非法入参均不崩溃、不跳步、不回退', () => {
  const machine = createTutorialMachine({ now: makeClock(3000, 10) });

  // not-started 阶段收到乱序事件或非法参数不崩
  for (const input of ['player.boardedBed', 'device.analyzerBuilt', '', null, undefined, 123, {}]) {
    assert.equal(machine.handleEvent(input).advanced, false);
  }
  for (const stateInput of [null, undefined, 42, 'bad', {}]) {
    assert.equal(machine.evaluateState(stateInput).advanced, false);
  }
  assert.equal(machine.getSnapshot().status, TUTORIAL_STATUS.NOT_STARTED);

  machine.start();
  // 在 Step 1（manual）提前发送 Step 2 / Step 5 事件，必须留在 Step 1
  assert.equal(machine.handleEvent('device.analyzerBuilt').advanced, false);
  assert.equal(machine.handleEvent('player.boardedBed').advanced, false);
  assert.equal(machine.getCurrentStep().id, 'guide.goal.overview');

  machine.confirmManual();
  // 在 Step 2（event: player.boardedBed）收到未来事件或未知事件，必须留在 Step 2
  assert.equal(machine.handleEvent('device.analyzerBuilt').advanced, false);
  assert.equal(machine.handleEvent('unknown.event').advanced, false);
  assert.equal(machine.getCurrentStep().id, 'guide.boarding.findRoom');

  // 触发 Step 2 事件进入 Step 3，再重复发送历史事件 player.boardedBed 不回退、不跳步
  assert.equal(machine.handleEvent('player.boardedBed').advanced, true);
  assert.equal(machine.getCurrentStep().id, 'guide.economy.dreamResource');
  assert.equal(machine.handleEvent('player.boardedBed').advanced, false);
  assert.equal(machine.getCurrentStep().id, 'guide.economy.dreamResource');
});

test('state 谓词支持函数与对象，连续 state 步骤顺序推进并在遇到 manual/event 时停止', () => {
  const customSteps = [
    { id: 's1', chapter: 'c1', title: '一', body: '一。', advance: { type: 'state', ref: 'cond.a' }, highlight: null, skippable: true },
    { id: 's2', chapter: 'c1', title: '二', body: '二。', advance: { type: 'state', ref: 'cond.b' }, highlight: null, skippable: true },
    { id: 's3', chapter: 'c1', title: '三', body: '三。', advance: { type: 'manual', ref: null }, highlight: null, skippable: false },
  ];
  const machine = createTutorialMachine({ steps: customSteps, now: makeClock(4000, 10) });
  machine.start();

  // 使用函数谓词：s1、s2 同时满足，应连进两步停在 s3（manual）
  const res = machine.evaluateState((ref) => ref === 'cond.a' || ref === 'cond.b');
  assert.equal(res.advanced, true);
  assert.equal(res.stepsAdvanced, 2);
  assert.equal(res.snapshot.stepId, 's3');
  assert.equal(res.snapshot.waitingForConfirm, true);

  // s3 skippable=false，skipStep 不允许跳过
  assert.equal(machine.skipStep().skipped, false);
  assert.equal(machine.getCurrentStep().id, 's3');

  // confirmManual 后完成
  assert.equal(machine.confirmManual().advanced, true);
  assert.equal(machine.getSnapshot().status, TUTORIAL_STATUS.COMPLETED);
});

test('单步 skipStep、整段 skip()、replay() 与 reset() 行为正确', () => {
  const machine = createTutorialMachine({ now: makeClock(5000, 10) });
  machine.start();
  machine.triggerHint('hint.door.firstHit');
  machine.markChapterRead('ch1-basics');

  // 单步跳过第一步
  const stepSkip = machine.skipStep();
  assert.equal(stepSkip.skipped, true);
  assert.equal(stepSkip.snapshot.stepIndex, 1);

  // 整段跳过进入 skipped
  const allSkip = machine.skip();
  assert.equal(allSkip.changed, true);
  assert.equal(allSkip.snapshot.status, TUTORIAL_STATUS.SKIPPED);
  assert.equal(allSkip.snapshot.stepId, null);
  assert.equal(machine.skip().changed, false);

  // 从 skipped 重玩：重置回第一步，默认保留已触发提示与已读章节
  const replayed = machine.replay();
  assert.equal(replayed.changed, true);
  assert.equal(replayed.snapshot.status, TUTORIAL_STATUS.IN_PROGRESS);
  assert.equal(replayed.snapshot.stepIndex, 0);
  assert.equal(replayed.snapshot.stepId, TUTORIAL_STEPS[0].id);
  assert.equal(machine.hasHintTriggered('hint.door.firstHit'), true);
  assert.equal(machine.isChapterRead('ch1-basics'), true);

  // reset 回到 not-started
  const resetRes = machine.reset();
  assert.equal(resetRes.snapshot.status, TUTORIAL_STATUS.NOT_STARTED);
  assert.equal(resetRes.snapshot.stepId, null);
});

test('快照不可篡改内部状态，提示单次触发，存档互转与损坏 stepId 安全回退', () => {
  const machine = createTutorialMachine({ now: makeClock(6000, 100) });
  machine.start();

  const snap = machine.getSnapshot();
  snap.stepIndex = 999;
  snap.hints['fake.hint'] = 1;
  snap.chaptersRead.push('fake-chapter');
  assert.equal(machine.getSnapshot().stepIndex, 0);
  assert.equal(machine.hasHintTriggered('fake.hint'), false);
  assert.equal(machine.isChapterRead('fake-chapter'), false);

  // 提示每条只触发一次，不覆盖首次时间戳
  const firstHint = machine.triggerHint('hint.reagent.shortage');
  assert.equal(firstHint.triggered, true);
  const firstTs = firstHint.snapshot.hints['hint.reagent.shortage'];
  const secondHint = machine.triggerHint('hint.reagent.shortage');
  assert.equal(secondHint.triggered, false);
  assert.equal(secondHint.snapshot.hints['hint.reagent.shortage'], firstTs);

  // 章节去重
  assert.equal(machine.markChapterRead('ch1-basics').added, true);
  assert.equal(machine.markChapterRead('ch1-basics').added, false);

  // 推进到第 2 步后导出存档并恢复
  machine.confirmManual();
  const saved = machine.toSaveData();
  assert.deepEqual(Object.keys(saved).sort(), ['chaptersRead', 'guide', 'hints']);
  assert.equal(saved.guide.status, TUTORIAL_STATUS.IN_PROGRESS);
  assert.equal(saved.guide.stepId, TUTORIAL_STEPS[1].id);

  const restored = createTutorialMachine({ initial: saved });
  assert.equal(restored.getSnapshot().status, TUTORIAL_STATUS.IN_PROGRESS);
  assert.equal(restored.getSnapshot().stepId, TUTORIAL_STEPS[1].id);
  assert.equal(restored.hasHintTriggered('hint.reagent.shortage'), true);
  assert.equal(restored.isChapterRead('ch1-basics'), true);

  // 损坏的 stepId 安全回退到第一步，不崩溃
  const recovered = createTutorialMachine({
    initial: {
      guide: { status: 'in-progress', stepId: 'guide.nonexistent', updatedAt: 99 },
      hints: { 'hint.door.firstHit': 88 },
      chaptersRead: ['ch1-basics'],
    },
  });
  assert.equal(recovered.getSnapshot().status, TUTORIAL_STATUS.IN_PROGRESS);
  assert.equal(recovered.getSnapshot().stepIndex, 0);
  assert.equal(recovered.getSnapshot().stepId, TUTORIAL_STEPS[0].id);
});

test('状态机只读不修改外部传入对象', () => {
  const machine = createTutorialMachine({ now: makeClock(7000, 10) });
  machine.start();
  machine.confirmManual();
  machine.handleEvent('player.boardedBed');
  machine.confirmManual();

  const externalGamePredicates = Object.freeze({ 'player.bedLevelAtLeast2': true });
  const before = JSON.stringify(externalGamePredicates);
  const res = machine.evaluateState(externalGamePredicates);
  assert.equal(res.advanced, true);
  assert.equal(JSON.stringify(externalGamePredicates), before);
});

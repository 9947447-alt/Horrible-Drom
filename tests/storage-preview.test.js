import test from 'node:test';
import assert from 'node:assert/strict';
import { recordRun, recordDaily } from '../src/core/storage.js';
import { pickNightmarePreview } from '../src/app/controller.js';
import { NIGHTMARES } from '../src/content/index.js';

const VALID_NIGHTMARE_IDS = new Set(NIGHTMARES.map((item) => item.id));

test('recordRun 最佳评级按 S > A > B > C > D 排序且不被低评级覆盖', () => {
  let records = {
    runs: 0,
    wins: 0,
    bestNight: 0,
    bestGrade: '',
    byDifficulty: {},
    achievements: {},
    daily: {},
  };

  records = recordRun(records, {
    difficulty: 'normal',
    result: { outcome: 'victory', grade: 'B' },
    nightElapsed: 480,
    grade: 'B',
  });
  assert.equal(records.bestGrade, 'B');

  records = recordRun(records, {
    difficulty: 'normal',
    result: { outcome: 'victory', grade: 'S' },
    nightElapsed: 480,
    grade: 'S',
  });
  assert.equal(records.bestGrade, 'S');

  records = recordRun(records, {
    difficulty: 'normal',
    result: { outcome: 'victory', grade: 'C' },
    nightElapsed: 480,
    grade: 'C',
  });
  assert.equal(records.bestGrade, 'S');
});

test('recordRun 评级边界：D→C→B→A→S 递增、S 后写入 A 不降级、失败局及无效值处理', () => {
  let records = {
    runs: 0,
    wins: 0,
    bestNight: 0,
    bestGrade: '?',
    byDifficulty: {},
    achievements: {},
    daily: {},
  };

  for (const grade of ['D', 'C', 'B', 'A', 'S']) {
    records = recordRun(records, {
      difficulty: 'easy',
      result: { outcome: 'victory', grade },
      nightElapsed: 360,
    });
    assert.equal(records.bestGrade, grade);
  }

  records = recordRun(records, {
    difficulty: 'easy',
    result: { outcome: 'victory', grade: 'A' },
    nightElapsed: 360,
  });
  assert.equal(records.bestGrade, 'S');

  records = recordRun(records, {
    difficulty: 'easy',
    result: { outcome: 'victory', grade: '' },
    nightElapsed: 360,
  });
  assert.equal(records.bestGrade, 'S');

  records = recordRun(records, {
    difficulty: 'easy',
    result: { outcome: 'victory', grade: 'Z' },
    nightElapsed: 360,
  });
  assert.equal(records.bestGrade, 'S');

  records = recordRun(records, {
    difficulty: 'easy',
    result: { outcome: 'defeat', grade: 'D' },
    nightElapsed: 120,
  });
  assert.equal(records.bestGrade, 'S');
});

test('recordDaily 最佳评级按 S > A > B > C > D 更新并兼容 result.grade 与顶层 grade', () => {
  const key = '2026-11-23';
  const records = { daily: {} };

  recordDaily(records, key, {
    result: { outcome: 'victory', grade: 'B' },
    nightElapsed: 480,
  });
  assert.equal(records.daily[key].bestGrade, 'B');

  recordDaily(records, key, {
    result: { outcome: 'victory' },
    nightElapsed: 480,
    grade: 'S',
  });
  assert.equal(records.daily[key].bestGrade, 'S');

  recordDaily(records, key, {
    result: { outcome: 'victory', grade: 'C' },
    nightElapsed: 480,
    grade: 'C',
  });
  assert.equal(records.daily[key].bestGrade, 'S');

  recordDaily(records, key, {
    result: { outcome: 'defeat', grade: 'A' },
    nightElapsed: 200,
    grade: 'A',
  });
  assert.equal(records.daily[key].bestGrade, 'S');
});

test('pickNightmarePreview 在深渊与噩梦难度均返回有效且不同于主魇的副魇预览', () => {
  for (const difficulty of ['abyss', 'nightmare']) {
    for (let i = 0; i < 20; i += 1) {
      const preview = pickNightmarePreview(difficulty);
      assert.ok(VALID_NIGHTMARE_IDS.has(preview.mainId), `${difficulty} mainId 应有效`);
      assert.ok(preview.secondaryId, `${difficulty} 第 ${i + 1} 次应返回非空 secondaryId`);
      assert.ok(VALID_NIGHTMARE_IDS.has(preview.secondaryId), `${difficulty} secondaryId 应有效`);
      assert.notEqual(preview.secondaryId, preview.mainId, `${difficulty} 副魇不得与主魇相同`);
    }
  }
});

test('pickNightmarePreview 在单魇或未知难度不生成副魇预览', () => {
  for (const difficulty of ['easy', 'normal', 'unknown']) {
    const preview = pickNightmarePreview(difficulty);
    assert.ok(VALID_NIGHTMARE_IDS.has(preview.mainId));
    assert.equal(preview.secondaryId, null);
  }
});

test('pickNightmarePreview 连续抽样覆盖全部梦魇形态（无锁定偏置）', () => {
  const mains = new Set();
  const secondaries = new Set();
  for (let i = 0; i < 120; i += 1) {
    const preview = pickNightmarePreview('nightmare');
    mains.add(preview.mainId);
    if (preview.secondaryId) secondaries.add(preview.secondaryId);
  }
  assert.equal(mains.size, NIGHTMARES.length, '主魇应覆盖全部 6 种梦魇');
  assert.equal(secondaries.size, NIGHTMARES.length, '副魇应覆盖全部 6 种梦魇');
});

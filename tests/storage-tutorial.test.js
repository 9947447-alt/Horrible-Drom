import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_SETTINGS,
  DEFAULT_TUTORIAL,
  normalizeTutorial,
  loadSave,
  saveSave,
} from '../src/core/storage.js';

const STORAGE_KEY = 'horrible-dorm-reaction-v1';

function createMemoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
}

function withMockStorage(storage, fn) {
  const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    writable: true,
    configurable: true,
  });
  try {
    return fn();
  } finally {
    if (prevDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', prevDescriptor);
    } else {
      delete globalThis.localStorage;
    }
  }
}

test('空存储加载返回默认 tutorial 结构且每次返回独立副本', () => {
  const mem = createMemoryStorage();
  withMockStorage(mem, () => {
    const first = loadSave();
    assert.deepEqual(first.tutorial, DEFAULT_TUTORIAL);

    first.tutorial.guide.status = 'completed';
    first.tutorial.hints['hint.door.firstHit'] = 123;
    first.tutorial.chaptersRead.push('ch1-basics');

    const second = loadSave();
    assert.deepEqual(second.tutorial, DEFAULT_TUTORIAL);
    assert.equal(DEFAULT_TUTORIAL.guide.status, 'not-started');
    assert.deepEqual(DEFAULT_TUTORIAL.hints, {});
    assert.deepEqual(DEFAULT_TUTORIAL.chaptersRead, []);
  });
});

test('旧存档（无 tutorial 字段）加载时保留旧 settings/records 并自动补齐 tutorial 默认值', () => {
  const legacyPayload = {
    settings: { volume: 0.35, muted: true, reducedMotion: true, shake: false },
    records: {
      runs: 7,
      wins: 3,
      bestNight: 420,
      bestGrade: 'A',
      byDifficulty: {
        easy: { wins: 2, runs: 3, bestNight: 380 },
        normal: { wins: 1, runs: 4, bestNight: 420 },
      },
      achievements: { first_win: 1700000000000 },
      daily: { '2026-12-13': { runs: 1, wins: 1, bestNight: 300, bestGrade: 'A' } },
    },
    savedAt: 1700000000100,
  };
  const mem = createMemoryStorage({ [STORAGE_KEY]: JSON.stringify(legacyPayload) });

  withMockStorage(mem, () => {
    const loaded = loadSave();
    assert.deepEqual(loaded.settings, legacyPayload.settings);
    assert.equal(loaded.records.runs, 7);
    assert.equal(loaded.records.wins, 3);
    assert.equal(loaded.records.bestGrade, 'A');
    assert.equal(loaded.records.achievements.first_win, 1700000000000);
    assert.deepEqual(loaded.tutorial, {
      guide: { status: 'not-started', stepId: null, updatedAt: 0 },
      hints: {},
      chaptersRead: [],
    });
  });
});

test('tutorial 新字段（guide/hints/chaptersRead）经 saveSave 与 loadSave 往返一致', () => {
  const mem = createMemoryStorage();
  withMockStorage(mem, () => {
    const base = loadSave();
    const cases = [
      {
        guide: { status: 'in-progress', stepId: 'guide.boarding.findRoom', updatedAt: 1765580000100 },
        hints: { 'hint.door.firstHit': 1765580000200, 'hint.reagent.shortage': 1765580000300 },
        chaptersRead: ['ch1-basics'],
      },
      {
        guide: { status: 'completed', stepId: null, updatedAt: 1765580000900 },
        hints: { 'hint.door.firstHit': 1765580000200 },
        chaptersRead: ['ch1-basics', 'ch2-defense'],
      },
      {
        guide: { status: 'skipped', stepId: null, updatedAt: 1765580001200 },
        hints: {},
        chaptersRead: [],
      },
    ];

    for (const tutorial of cases) {
      saveSave({ settings: base.settings, records: base.records, tutorial });
      const loaded = loadSave();
      assert.deepEqual(loaded.tutorial, tutorial);
    }
  });
});

test('saveSave 保持既有签名兼容：旧调用 saveSave({ settings, records }) 不抹除已保存的 tutorial', () => {
  const mem = createMemoryStorage();
  withMockStorage(mem, () => {
    const savedTutorial = {
      guide: { status: 'in-progress', stepId: 'guide.economy.upgradeBed', updatedAt: 1765580005000 },
      hints: { 'hint.bed.gateBlocked': 1765580005100 },
      chaptersRead: ['ch1-basics'],
    };
    const initial = loadSave();
    saveSave({ settings: initial.settings, records: initial.records, tutorial: savedTutorial });

    const nextSettings = { ...DEFAULT_SETTINGS, volume: 0.25, muted: true };
    saveSave({ settings: nextSettings, records: initial.records });

    const after = loadSave();
    assert.deepEqual(after.settings, nextSettings);
    assert.deepEqual(after.tutorial, savedTutorial);
  });
});

test('损坏或异常类型的 tutorial 字段能安全归一化，且 localStorage 不可用时不抛错', () => {
  const normalized = normalizeTutorial({
    guide: { status: 'invalid-status', stepId: 123, updatedAt: -5 },
    hints: { ok: 1200, badNaN: 'abc', badNeg: -1, '': 100 },
    chaptersRead: ['ch1-basics', '', 42, 'ch1-basics', 'ch2-combat'],
  });
  assert.deepEqual(normalized, {
    guide: { status: 'not-started', stepId: null, updatedAt: 0 },
    hints: { ok: 1200 },
    chaptersRead: ['ch1-basics', 'ch2-combat'],
  });

  const brokenStorage = {
    getItem() {
      throw new Error('storage blocked');
    },
    setItem() {
      throw new Error('quota exceeded');
    },
  };
  withMockStorage(brokenStorage, () => {
    const loaded = loadSave();
    assert.deepEqual(loaded.tutorial, DEFAULT_TUTORIAL);
    assert.doesNotThrow(() => saveSave(loaded));
  });
});

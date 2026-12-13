// 本地存档：设置、最佳记录、已解锁体验。所有失败都静默回退。

const KEY = 'horrible-dorm-reaction-v1';

const GRADE_RANK = { S: 5, A: 4, B: 3, C: 2, D: 1 };

export function pickBetterGrade(current, candidate) {
  const cur = typeof current === 'string' ? current.trim().toUpperCase() : '';
  const next = typeof candidate === 'string' ? candidate.trim().toUpperCase() : '';
  const nextRank = GRADE_RANK[next] || 0;
  if (!nextRank) return cur;
  const curRank = GRADE_RANK[cur] || 0;
  return nextRank > curRank ? next : cur;
}

export const DEFAULT_SETTINGS = {
  volume: 0.55,
  muted: false,
  reducedMotion: false,
  shake: true,
};

const TUTORIAL_STATUSES = new Set(['not-started', 'in-progress', 'completed', 'skipped']);

export const DEFAULT_TUTORIAL = {
  guide: {
    status: 'not-started',
    stepId: null,
    updatedAt: 0,
  },
  hints: {},
  chaptersRead: [],
};

const DEFAULT_RECORDS = {
  runs: 0,
  wins: 0,
  bestNight: 0,
  bestGrade: '',
  byDifficulty: {
    easy: { wins: 0, runs: 0, bestNight: 0 },
    normal: { wins: 0, runs: 0, bestNight: 0 },
    nightmare: { wins: 0, runs: 0, bestNight: 0 },
    abyss: { wins: 0, runs: 0, bestNight: 0 },
  },
  achievements: {},
  daily: {},
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function safeParse(raw) {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
}

export function normalizeTutorial(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const rawGuide = source.guide && typeof source.guide === 'object' && !Array.isArray(source.guide)
    ? source.guide
    : {};
  const status = TUTORIAL_STATUSES.has(rawGuide.status) ? rawGuide.status : DEFAULT_TUTORIAL.guide.status;
  const stepId = typeof rawGuide.stepId === 'string' && rawGuide.stepId.length > 0 ? rawGuide.stepId : null;
  const rawUpdatedAt = Number(rawGuide.updatedAt);
  const updatedAt = Number.isFinite(rawUpdatedAt) && rawUpdatedAt >= 0 ? rawUpdatedAt : 0;

  const hints = {};
  if (source.hints && typeof source.hints === 'object' && !Array.isArray(source.hints)) {
    for (const [key, value] of Object.entries(source.hints)) {
      if (typeof key !== 'string' || !key) continue;
      const ts = Number(value);
      if (Number.isFinite(ts) && ts >= 0) {
        hints[key] = ts;
      }
    }
  }

  const chaptersRead = [];
  if (Array.isArray(source.chaptersRead)) {
    const seen = new Set();
    for (const id of source.chaptersRead) {
      if (typeof id !== 'string' || !id || seen.has(id)) continue;
      seen.add(id);
      chaptersRead.push(id);
    }
  }

  return {
    guide: { status, stepId, updatedAt },
    hints,
    chaptersRead,
  };
}

export function loadSave() {
  let data = null;
  try {
    data = safeParse(localStorage.getItem(KEY));
  } catch {
    data = null;
  }
  const settings = { ...clone(DEFAULT_SETTINGS), ...(data?.settings || {}) };
  settings.volume = Math.min(1, Math.max(0, Number(settings.volume) || 0));
  const records = { ...clone(DEFAULT_RECORDS), ...(data?.records || {}) };
  records.byDifficulty = { ...clone(DEFAULT_RECORDS.byDifficulty), ...(data?.records?.byDifficulty || {}) };
  records.achievements = { ...(data?.records?.achievements || {}) };
  records.daily = { ...(data?.records?.daily || {}) };
  const tutorial = normalizeTutorial(data?.tutorial);
  return { settings, records, tutorial };
}

export function saveSave({ settings, records, tutorial } = {}) {
  try {
    let resolvedTutorial;
    if (tutorial === undefined) {
      const existing = safeParse(localStorage.getItem(KEY));
      resolvedTutorial = normalizeTutorial(existing?.tutorial);
    } else {
      resolvedTutorial = normalizeTutorial(tutorial);
    }
    localStorage.setItem(KEY, JSON.stringify({
      settings,
      records,
      tutorial: resolvedTutorial,
      savedAt: Date.now(),
    }));
  } catch {
    // 隐私模式/磁盘满：游戏仍可继续，只是不持久化。
  }
}

export function recordRun(records, { difficulty, result, nightElapsed, grade }) {
  const next = clone(records || DEFAULT_RECORDS);
  next.runs += 1;
  const bucket = next.byDifficulty[difficulty] || (next.byDifficulty[difficulty] = { wins: 0, runs: 0, bestNight: 0 });
  bucket.runs += 1;
  if (result?.outcome === 'victory') {
    next.wins += 1;
    bucket.wins += 1;
    const night = Math.round(nightElapsed || 0);
    if (night > bucket.bestNight) bucket.bestNight = night;
    if (night > next.bestNight) next.bestNight = night;
    next.bestGrade = pickBetterGrade(next.bestGrade, grade || result.grade);
  }
  return next;
}

// 把新成就写入 records，返回真正新增的 id。
export function mergeAchievements(records, ids = [], at = Date.now()) {
  const next = records || { achievements: {} };
  if (!next.achievements) next.achievements = {};
  const unlocked = [];
  for (const id of ids) {
    if (!id || next.achievements[id]) continue;
    next.achievements[id] = at;
    unlocked.push(id);
  }
  return unlocked;
}

// 每日挑战独立记录。
export function recordDaily(records, key, { result, nightElapsed, grade }) {
  if (!key) return records;
  const next = records || {};
  if (!next.daily) next.daily = {};
  const bucket = next.daily[key] || { runs: 0, wins: 0, bestNight: 0, bestGrade: '' };
  bucket.runs += 1;
  if (result?.outcome === 'victory') {
    bucket.wins += 1;
    const night = Math.round(nightElapsed || 0);
    if (night > bucket.bestNight) bucket.bestNight = night;
    bucket.bestGrade = pickBetterGrade(bucket.bestGrade, grade || result?.grade);
  }
  next.daily[key] = bucket;
  return next;
}

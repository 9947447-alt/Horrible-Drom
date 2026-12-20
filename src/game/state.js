// 创建一局新游戏（GameState 初始化）：5 名 AI 队友、保留 6 间空房、12 间纯随机隐藏起始设施。

import {
  CONFIG,
  DIFFICULTIES,
  TUTORIAL_RUN_CONFIG,
  FLOORPLAN,
  NIGHTMARES,
  ROOMS,
  ROOMMATE_NAMES,
  getDailyEffects,
  getRoom,
  getRoomFloorMeta,
  rollStarterForRoom,
} from '../content/index.js';
import { getInternals } from './internals.js';
import { pushEvent } from './fx.js';
import { recomputeReactions } from './reactions.js';
import { doorInfo } from './geometry.js';
import { refreshPlayerDoorMaxHp, refreshRoommateDoorMaxHp } from './economy.js';
import { createRng, normalizeSeed } from './rng.js';
import { getNextLevelXp } from './pressure.js';
import { buildStarterBuilding } from './build.js';
import { createRoommateStarterBuilding } from './roommates.js';
import { assignRoommateTargets, createRoomStates } from './movement.js';

export const DEFAULT_SETTINGS = {
  volume: 0.6,
  muted: false,
  reducedMotion: false,
  shake: true,
};

const TRAIT_ORDER = ['economist', 'gunner', 'turtle', 'chemist', 'lucky'];
const SPREAD_SPAWN_INDICES = [0, 3, 4, 7, 1, 6, 2, 5];

function pickRoommatesRoster(seed) {
  const count = CONFIG.roommates.count || 7;
  const rng = createRng(normalizeSeed(`${seed}:roommates:roster`));
  const selected = [];
  const usedNames = new Set();

  for (let i = 0; i < count; i += 1) {
    const trait = TRAIT_ORDER[i % TRAIT_ORDER.length];
    const pool = ROOMMATE_NAMES.filter(
      (entry) => entry.trait === trait && !usedNames.has(entry.name),
    );
    const fallback = ROOMMATE_NAMES.filter((entry) => !usedNames.has(entry.name));
    const list = pool.length ? pool : fallback;
    const entry = list[Math.floor(rng() * list.length) % list.length] || ROOMMATE_NAMES[i % ROOMMATE_NAMES.length];
    usedNames.add(entry.name);
    selected.push(entry);
  }
  return selected;
}

function shuffleWithRng(list, rng) {
  const arr = list.slice();
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1)) % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function buildRoommates(playerRoomId, autoBed, dailyEffects, seed, rooms) {
  const otherRooms = ROOMS.filter((room) => room.id !== playerRoomId);
  const roomPickRng = createRng(normalizeSeed(`${seed}:roommates:auto-rooms`));
  const randomRooms = shuffleWithRng(otherRooms, roomPickRng);
  const initialDoorMaxHp = Math.max(
    1,
    Math.round((CONFIG.door.hp[1] || CONFIG.roommates.baseDoorHp) * (dailyEffects?.doorHpMult || 1)),
  );
  const roster = pickRoommatesRoster(seed);
  return roster.map((entry, index) => {
    const id = `r-${index + 1}`;
    const spawnIdx = SPREAD_SPAWN_INDICES[index % SPREAD_SPAWN_INDICES.length];
    const spawn = FLOORPLAN.roommateSpawns[spawnIdx] || FLOORPLAN.roommateSpawns[index % FLOORPLAN.roommateSpawns.length] || FLOORPLAN.playerSpawn;
    const room = autoBed ? (randomRooms[index] || ROOMS[index % ROOMS.length]) : null;
    const meta = room ? getRoomFloorMeta(room.id) : null;
    const roomStarter = room && rooms?.[room.id]?.starter ? rooms[room.id].starter : null;
    if (roomStarter) roomStarter.revealed = Boolean(autoBed);
    const starter = autoBed && room ? createRoommateStarterBuilding(room, id, roomStarter) : null;
    return {
      id,
      roomId: room ? room.id : null,
      targetRoomId: room ? room.id : null,
      inBed: Boolean(autoBed && room),
      pos: meta ? { ...meta.bedCenterWorld } : { ...spawn },
      facing: { x: 0, y: meta ? 1 : -1 },
      path: [],
      name: entry.name,
      color: entry.color,
      alive: true,
      bedLevel: 1,
      doorLevel: 1,
      dream: CONFIG.startingDream,
      reagent: CONFIG.startingReagent,
      acidUnlocked: 1,
      oxidUnlocked: 1,
      chelateUnlocked: 1,
      alkaliUnlocked: 1,
      buildings: starter ? [starter] : [],
      doorHp: initialDoorMaxHp,
      maxDoorHp: initialDoorMaxHp,
      showerReadyAt: 0,
      offense: CONFIG.roommates.baseOffense,
      threat: 0.6,
      trait: entry.trait || TRAIT_ORDER[index % TRAIT_ORDER.length],
      bond: 0,
      request: null,
      relic: null,
    };
  });
}

// 每日挑战参数归一化：模拟层只认 { key, seed, modifierIds, label }。
function normalizeDaily(daily) {
  const source = daily && typeof daily === 'object' ? daily : {};
  const modifierIds = Array.isArray(source.modifierIds)
    ? source.modifierIds.filter((id) => typeof id === 'string')
    : [];
  const key = typeof source.key === 'string' && source.key ? source.key : 'daily';
  const label = typeof source.label === 'string' && source.label ? source.label : `每日守夜 · ${key}`;
  return { key, seed: source.seed, modifierIds, label };
}

function generateRandomSeed() {
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    cryptoObj.getRandomValues(buf);
    return buf[0] || 1;
  }
  return ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0) || 1;
}

// 选房预览：由 seed（或显式传入的 id）决定本局主魇 / 副魇，UI 可在选房时展示。
function buildNightmarePreview({ seed, difficulty, nightmareId, secondaryNightmareId, forceSecondary = false }) {
  const ids = NIGHTMARES.map((def) => def.id);
  const mainId = ids.includes(nightmareId)
    ? nightmareId
    : ids[normalizeSeed(`${seed}:main`) % ids.length];
  const diff = DIFFICULTIES[difficulty] || DIFFICULTIES.normal;
  const others = ids.filter((id) => id !== mainId);
  let secondaryId = null;
  if (diff.secondary || forceSecondary) {
    secondaryId = ids.includes(secondaryNightmareId) && secondaryNightmareId !== mainId
      ? secondaryNightmareId
      : others[normalizeSeed(`${seed}:secondary`) % others.length];
  }
  return { mainId, secondaryId };
}

export function createRun({
  roomId,
  difficulty,
  seed,
  settings,
  nightmareId,
  secondaryNightmareId,
  mode = 'classic',
  daily = null,
  autoBed = false,
} = {}) {
  const immediateBed = Boolean(autoBed);
  const room = immediateBed ? getRoom(roomId) : null;
  const meta = room ? getRoomFloorMeta(room.id) : null;
  const dailyMode = mode === 'daily';
  const tutorialMode = mode === 'tutorial';
  const normalizedDaily = dailyMode ? normalizeDaily(daily) : null;
  const dailyEffects = getDailyEffects(normalizedDaily ? normalizedDaily.modifierIds : []);
  const difficultyId = tutorialMode
    ? TUTORIAL_RUN_CONFIG.difficulty
    : (dailyMode ? 'normal' : (DIFFICULTIES[difficulty] ? difficulty : 'normal'));
  const rawSeed = tutorialMode
    ? (seed ?? TUTORIAL_RUN_CONFIG.seed)
    : (dailyMode && normalizedDaily.seed !== undefined ? normalizedDaily.seed : seed);
  const numericSeed = normalizeSeed(rawSeed ?? generateRandomSeed());
  const door = room ? doorInfo(room) : null;
  const baseDoorHp = CONFIG.door.hp[1] || 200;
  const initialDoorMaxHp = Math.max(1, Math.round(baseDoorHp * dailyEffects.doorHpMult));
  const rooms = createRoomStates(room ? room.id : null, immediateBed, initialDoorMaxHp);

  // 为全部 12 间宿舍生成纯随机起始设施（进房前隐藏：revealed = false）
  const starterRng = createRng(normalizeSeed(`${numericSeed}:starters`));
  for (const r of ROOMS) {
    rooms[r.id].starter = rollStarterForRoom(r, starterRng);
  }
  if (immediateBed && room && rooms[room.id]?.starter) {
    rooms[room.id].starter.revealed = true;
  }

  const roommates = buildRoommates(room ? room.id : null, immediateBed, dailyEffects, numericSeed, rooms);

  if (immediateBed) {
    for (const rm of roommates) {
      if (rm.inBed && rm.roomId && rooms[rm.roomId]) {
        Object.assign(rooms[rm.roomId], {
          roomId: rm.roomId,
          locked: true,
          breached: false,
          ownerType: 'roommate',
          ownerId: rm.id,
          doorHp: rm.doorHp,
          doorMaxHp: rm.maxDoorHp,
        });
      }
    }
  }

  const playerStarter = room ? (rooms[room.id]?.starter || room.starter) : null;
  const state = {
    version: CONFIG.version,
    screen: 'game',
    phase: 'prep',
    paused: false,
    difficulty: difficultyId,
    seed: numericSeed,
    autoBed: immediateBed,
    roomId: room ? room.id : null,
    now: 0,
    prepRemaining: CONFIG.prepDuration,
    nightElapsed: 0,
    clock: 0,
    dawnAt: null,
    mode: dailyMode ? 'daily' : (tutorialMode ? 'tutorial' : 'classic'),
    daily: normalizedDaily
      ? {
        key: normalizedDaily.key,
        seed: numericSeed,
        modifierIds: normalizedDaily.modifierIds.slice(),
        label: normalizedDaily.label,
      }
      : null,
    dailyEffects,
    spawnAt: CONFIG.spawnDelay,
    floorplan: {
      width: FLOORPLAN.width,
      height: FLOORPLAN.height,
      stairsSpawn: { ...FLOORPLAN.stairs.spawn },
      healNodes: (FLOORPLAN.healNodes || []).map((node) => ({
        id: node.id,
        name: node.name,
        spawn: { ...node.spawn },
      })),
    },
    rooms,
    player: {
      roomId: room ? room.id : null,
      inBed: immediateBed,
      currentRoomId: room ? room.id : null,
      pos: meta ? { ...meta.bedCenterWorld } : { ...FLOORPLAN.playerSpawn },
      facing: { x: 0, y: -1 },
      speed: CONFIG.boarding.playerSpeed,
      moveInput: { x: 0, y: 0 },
      moveTarget: null,
      path: [],
      targetBedRoomId: null,
      dream: CONFIG.startingDream,
      reagent: CONFIG.startingReagent,
      bedLevel: 1,
      doorLevel: 1,
      doorHp: initialDoorMaxHp,
      doorMaxHp: initialDoorMaxHp,
      showerReadyAt: 0,
      blindBoxReadyAt: 0,
      freeBlindBoxes: 0,
      threat: 1,
    },
    acidUnlocked: 1,
    oxidUnlocked: 1,
    chelateUnlocked: 1,
    alkaliUnlocked: 1,
    buildings: room ? [buildStarterBuilding(room, playerStarter)] : [],
    reactions: [],
    activeNightmares: [],
    minions: [],
    bombs: [],
    roommates,
    pressure: { level: 1, xp: 0, nextLevelXp: getNextLevelXp(1) },
    events: [],
    fx: [],
    ui: {
      buildMode: null,
      selectedBuildingId: null,
      hoverTile: null,
    },
    stats: {
      dreamEarned: 0,
      reagentEarned: 0,
      damageDealt: 0,
      kills: 0,
      builds: 0,
      reactions: 0,
      repairs: 0,
      roommateSupports: 0,
      relics: 0,
    },
    result: null,
    settings: { ...DEFAULT_SETTINGS, ...(settings || {}) },
    doorTile: door ? door.tile : null,
    doorPoint: door ? door.point : null,
    nightmarePreview: buildNightmarePreview({
      seed: numericSeed,
      difficulty: difficultyId,
      nightmareId: tutorialMode ? (nightmareId || TUTORIAL_RUN_CONFIG.mainNightmareId) : nightmareId,
      secondaryNightmareId: tutorialMode ? (secondaryNightmareId || TUTORIAL_RUN_CONFIG.secondaryNightmareId) : secondaryNightmareId,
      forceSecondary: tutorialMode && TUTORIAL_RUN_CONFIG.secondary,
    }),
  };

  getInternals(state);
  if (immediateBed) {
    refreshPlayerDoorMaxHp(state, true);
    for (const rm of state.roommates) {
      if (rm.inBed) refreshRoommateDoorMaxHp(state, rm, true);
    }
    pushEvent(state, '熄灯前的最后准备：先躺上冷凝床，再决定门与炮台。', 'warning', 0);
    recomputeReactions(state);
  } else {
    assignRoommateTargets(state);
    pushEvent(state, '熄灯倒计时 30 秒：设施进房揭晓，快选一间空宿舍上床！', 'warning', 0);
  }
  return state;
}

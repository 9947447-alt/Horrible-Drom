// 创建一局新游戏（GameState 初始化）。

import {
  CONFIG,
  DIFFICULTIES,
  FLOORPLAN,
  NIGHTMARES,
  ROOMS,
  ROOMMATE_NAMES,
  getBuildCost,
  getDailyEffects,
  getRoom,
  getRoomFloorMeta,
} from '../content/index.js';
import { getInternals } from './internals.js';
import { pushEvent } from './fx.js';
import { recomputeReactions } from './reactions.js';
import { doorInfo } from './geometry.js';
import { normalizeSeed } from './rng.js';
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

// 室友性格（trait）与内容 ROOMMATE_NAMES 一一对应，缺失时按顺序回退。
const TRAIT_FALLBACK = ['economist', 'gunner', 'turtle', 'chemist', 'lucky'];

function buildRoommates(playerRoomId, autoBed, dailyEffects) {
  const otherRooms = ROOMS.filter((room) => room.id !== playerRoomId);
  const initialDoorMaxHp = Math.max(
    1,
    Math.round((CONFIG.door.hp[1] || CONFIG.roommates.baseDoorHp) * (dailyEffects?.doorHpMult || 1)),
  );
  return ROOMMATE_NAMES.map((entry, index) => {
    const id = `r-${index + 1}`;
    const spawn = FLOORPLAN.roommateSpawns[index] || FLOORPLAN.playerSpawn;
    const room = autoBed ? (otherRooms[index] || ROOMS[index] || ROOMS[0]) : null;
    const meta = room ? getRoomFloorMeta(room.id) : null;
    const starter = autoBed && room ? createRoommateStarterBuilding(room, id) : null;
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
      buildings: starter ? [starter] : [],
      doorHp: initialDoorMaxHp,
      maxDoorHp: initialDoorMaxHp,
      offense: CONFIG.roommates.baseOffense,
      threat: 0.6,
      // v2.1 室友网络
      trait: entry.trait || TRAIT_FALLBACK[index % TRAIT_FALLBACK.length],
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

// 选房预览：由 seed（或显式传入的 id）决定本局主魇 / 副魇，UI 可在选房时展示。
function buildNightmarePreview({ seed, difficulty, nightmareId, secondaryNightmareId }) {
  const ids = NIGHTMARES.map((def) => def.id);
  const mainId = ids.includes(nightmareId)
    ? nightmareId
    : ids[normalizeSeed(`${seed}:main`) % ids.length];
  const diff = DIFFICULTIES[difficulty] || DIFFICULTIES.normal;
  const others = ids.filter((id) => id !== mainId);
  let secondaryId = null;
  if (diff.secondary) {
    secondaryId = ids.includes(secondaryNightmareId) && secondaryNightmareId !== mainId
      ? secondaryNightmareId
      : others[normalizeSeed(`${seed}:secondary`) % others.length];
  }
  return { mainId, secondaryId };
}

/**
 * 创建一局。
 * @param {object} options
 * @param {string} [options.roomId] 宿舍 id（autoBed=true 时使用）
 * @param {string} [options.difficulty] easy | normal | nightmare | abyss（daily 模式固定 normal）
 * @param {number|string} [options.seed] 随机种子
 * @param {object} [options.settings] 音量等设置，合并到 state.settings
 * @param {string} [options.nightmareId] 可选：指定主魇（选房预览用）
 * @param {string} [options.secondaryNightmareId] 可选：指定副魇
 * @param {'classic'|'daily'} [options.mode] v2.1：经典 / 每日挑战
 * @param {object} [options.daily] v2.1：每日计划 { key, seed, modifierIds, label }
 * @param {boolean} [options.autoBed=false] v3.0：true 时直接上床开局（兼容旧单测/平衡模拟），默认 false 走走廊开局
 */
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
  // 每日挑战以普通难度为基础；其种子来自 daily.seed，保证同一天所有人同一局。
  const dailyMode = mode === 'daily';
  const normalizedDaily = dailyMode ? normalizeDaily(daily) : null;
  const dailyEffects = getDailyEffects(normalizedDaily ? normalizedDaily.modifierIds : []);
  const difficultyId = dailyMode ? 'normal' : (DIFFICULTIES[difficulty] ? difficulty : 'normal');
  const diff = DIFFICULTIES[difficultyId];
  const rawSeed = dailyMode && normalizedDaily.seed !== undefined ? normalizedDaily.seed : seed;
  const numericSeed = normalizeSeed(rawSeed ?? 1);
  const door = room ? doorInfo(room) : null;
  const baseDoorHp = CONFIG.door.hp[1] || 1;
  const initialDoorMaxHp = Math.max(1, Math.round(baseDoorHp * dailyEffects.doorHpMult));
  const roommates = buildRoommates(room ? room.id : null, immediateBed, dailyEffects);
  const rooms = createRoomStates(room ? room.id : null, immediateBed, initialDoorMaxHp);

  if (immediateBed) {
    for (const rm of roommates) {
      if (rm.inBed && rm.roomId && rooms[rm.roomId]) {
        rooms[rm.roomId] = {
          roomId: rm.roomId,
          locked: true,
          breached: false,
          ownerType: 'roommate',
          ownerId: rm.id,
          doorHp: rm.doorHp,
          doorMaxHp: rm.maxDoorHp,
        };
      }
    }
  }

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
    dawnAt: diff.dawnSeconds + dailyEffects.dawnBonus,
    // v2.1：经典 / 每日挑战与每日修饰词效果（classic 时全部为默认值）
    mode: dailyMode ? 'daily' : 'classic',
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
      threat: 1,
    },
    acidUnlocked: 1,
    buildings: room ? [buildStarterBuilding(room)] : [],
    reactions: [],
    activeNightmares: [],
    minions: [],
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
      // v2.1 室友网络统计
      roommateSupports: 0,
      relics: 0,
    },
    result: null,
    settings: { ...DEFAULT_SETTINGS, ...(settings || {}) },
    // 门位置（上床后绑定；未上床时为 null）
    doorTile: door ? door.tile : null,
    doorPoint: door ? door.point : null,
    // 选房预览：本局将出现的梦魇（确定性的“剧透”）
    nightmarePreview: buildNightmarePreview({
      seed: numericSeed,
      difficulty: difficultyId,
      nightmareId,
      secondaryNightmareId,
    }),
  };

  // 初始化随机源与内部计时
  getInternals(state);
  if (immediateBed) {
    pushEvent(state, '熄灯前的最后准备：先躺上冷凝床，再决定门与炮台。', 'warning', 0);
    recomputeReactions(state);
  } else {
    assignRoommateTargets(state);
    pushEvent(state, '熄灯倒计时 30 秒：快找一间空宿舍走进去躺上冷凝床！', 'warning', 0);
  }
  return state;
}

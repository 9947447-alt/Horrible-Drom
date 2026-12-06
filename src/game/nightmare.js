// 梦魇：生成、2D 走廊/室内 A* 寻路、门前攻门、破门追击、回巢、30 个技能效果、小怪。

import {
  CONFIG,
  DIFFICULTIES,
  FLOORPLAN,
  NIGHTMARES,
  getBuildingLabel,
  getNightmare,
  getRoomFloorMeta,
  ROOMS,
} from '../content/index.js';
import {
  getInternals,
  minionState,
  monsterState,
  nextMinionId,
  nextNightmareId,
  pickRandom,
  random,
  towerState,
} from './internals.js';
import { pushEvent, pushFx } from './fx.js';
import { applyDamageToNightmare, damageDoor } from './damage.js';
import { getPlayerDoorSlow, getWorldChillSlow } from './devices.js';
import { finishRun } from './result.js';
import { findPath } from './pathfinding.js';
import { moveEntityAlongPath } from './movement.js';

const TOWER_TYPES = new Set([
  'acid',
  'chlorate',
  'benzene',
  'cryo_turret',
  'tesla_coil',
  'aqua_regia_cannon',
  'unstable_nitro_flask',
]);

// 内容里没有给出的小怪基础数值，在这里做最小补充（不修改 content）。
const MINION_BASE = {
  droplet: { hp: 52, damage: 5, interval: 1.35 },
  specimen: { hp: 84, damage: 7.5, interval: 1.75 },
};

function isTowerBuilding(building) {
  return TOWER_TYPES.has(building.type);
}

// 根据梦魇等级与难度重算属性（升级时保持当前生命百分比）。
export function recomputeNightmareStats(state, nightmare) {
  const def = getNightmare(nightmare.type);
  const difficulty = DIFFICULTIES[state.difficulty] || DIFFICULTIES.normal;
  const level = Math.max(1, Math.min(CONFIG.nightmare.maxLevel, nightmare.level));
  // v2.1 每日修饰词：梦魇生命 / 攻击乘数（classic 恒为 1）
  const dailyHpMult =
    state.dailyEffects && Number.isFinite(Number(state.dailyEffects.nightmareHpMult))
      ? Number(state.dailyEffects.nightmareHpMult)
      : 1;
  const dailyDmgMult =
    state.dailyEffects && Number.isFinite(Number(state.dailyEffects.nightmareDmgMult))
      ? Number(state.dailyEffects.nightmareDmgMult)
      : 1;
  const lv14Xp = CONFIG.nightmare.pressureXpForLevel[CONFIG.nightmare.maxLevel] || 4600;
  const extraXp = Math.max(0, (state.pressure?.xp || 0) - lv14Xp);
  const frenzyStacks = Math.min(40, Math.floor(extraXp / (CONFIG.nightmare.frenzyXpStep || 900)));
  const frenzyDmgMult = 1 + frenzyStacks * (CONFIG.nightmare.frenzyDamagePerStack || 0.08);
  const frenzySpeedMult = 1 + frenzyStacks * (CONFIG.nightmare.frenzySpeedPerStack || 0.04);
  const lateIntervalMult = level >= 10 ? Math.max(0.76, 1 - (level - 9) * 0.045) : 1;

  const maxHp =
    CONFIG.nightmare.baseHp *
    (def.hpMult || 1) *
    (CONFIG.nightmare.hpScale[level] || 1) *
    difficulty.hpMult *
    dailyHpMult;
  const damage =
    CONFIG.nightmare.baseDamage *
    (def.dmgMult || 1) *
    (CONFIG.nightmare.dmgScale[level] || 1) *
    difficulty.dmgMult *
    dailyDmgMult *
    frenzyDmgMult;
  const ratio = nightmare.maxHp > 0 ? nightmare.hp / nightmare.maxHp : 1;
  nightmare.maxHp = Math.round(maxHp);
  nightmare.hp = Math.round(maxHp * ratio);
  nightmare.damage = Math.round(damage * 10) / 10;
  nightmare.attackInterval = Math.max(
    0.45,
    (CONFIG.nightmare.baseInterval / (def.speed || 1)) * lateIntervalMult / frenzySpeedMult,
  );
  nightmare.moveSpeed = CONFIG.nightmare.moveSpeed * (def.speed || 1);
  if (nightmare.id) {
    monsterState(state, nightmare.id).frenzyStacks = frenzyStacks;
  }
  return nightmare;
}

// ------------------------------ 刷怪 ------------------------------

export function tickSpawns(state) {
  const internals = getInternals(state);
  const difficulty = DIFFICULTIES[state.difficulty] || DIFFICULTIES.normal;

  if (!internals.mainAnnounced && state.now >= state.spawnAt - 5) {
    internals.mainAnnounced = true;
    pushEvent(state, '楼梯间传来湿漉漉的脚步声……', 'warning');
  }
  if (!internals.mainSpawned && state.now >= state.spawnAt) {
    internals.mainSpawned = true;
    spawnNightmare(state, { secondary: false });
  }

  if (!difficulty.secondary) return;
  const secondaryAt = Math.max(60, difficulty.secondaryAt + (state.dailyEffects?.secondaryAtDelta || 0));
  if (!internals.secondaryAnnounced && state.nightElapsed >= secondaryAt - 10) {
    internals.secondaryAnnounced = true;
    pushEvent(state, '某间黑掉的宿舍里，有什么在回应第一声挠门。', 'warning');
  }
  if (!internals.secondarySpawned && state.nightElapsed >= secondaryAt) {
    internals.secondarySpawned = true;
    spawnNightmare(state, { secondary: true });
  }
}

export function spawnNightmare(state, options = {}) {
  const secondary = Boolean(options.secondary);
  const preview = state.nightmarePreview || {};
  const mainId = preview.mainId;
  let type = options.type;
  if (!type) {
    if (secondary) {
      const candidates = NIGHTMARES.filter((def) => def.id !== mainId);
      type = preview.secondaryId && preview.secondaryId !== mainId
        ? preview.secondaryId
        : pickRandom(state, candidates).id;
    } else {
      type = mainId || pickRandom(state, NIGHTMARES).id;
    }
  }
  const def = getNightmare(type);
  const inBed = Boolean(state.player && state.player.inBed && state.player.roomId);
  let spawnPos = { ...FLOORPLAN.stairs.spawn };
  if (secondary && state.rooms) {
    const emptyRooms = ROOMS.filter(
      (r) => state.rooms[r.id] && !state.rooms[r.id].locked && !state.rooms[r.id].breached,
    );
    const chosen = pickRandom(state, emptyRooms);
    const emptyMeta = chosen ? getRoomFloorMeta(chosen.id) : null;
    if (emptyMeta?.doorOutsideWorld) spawnPos = { ...emptyMeta.doorOutsideWorld };
  }
  const nightmare = {
    id: nextNightmareId(state),
    type: def.id,
    secondary,
    level: state.pressure.level,
    hp: 0,
    maxHp: 0,
    damage: 0,
    attackInterval: CONFIG.nightmare.baseInterval,
    attackTimer: 0,
    state: inBed ? 'move' : 'chase',
    targetType: inBed ? 'room' : 'player_roaming',
    targetRoomId: inBed ? state.player.roomId : null,
    pos: spawnPos,
    facing: { x: 0, y: -1 },
    moveSpeed: CONFIG.nightmare.moveSpeed * (def.speed || 1),
    path: [],
    spawnAt: state.now,
    announceAt: state.now,
    disabledUntil: 0,
    revealUntil: 0,
    statuses: {
      burnUntil: 0,
      slowUntil: 0,
      stunUntil: 0,
      repairLockUntil: 0,
      stealthUntil: 0,
      shieldUntil: 0,
    },
    skillLevelsFired: [],
  };
  recomputeNightmareStats(state, nightmare);
  nightmare.hp = nightmare.maxHp;
  const ns = monsterState(state, nightmare.id);
  ns.attackAt = state.now;
  ns.nextSwitchAt = state.now + getSwitchInterval(state, nightmare);
  ns.lastState = nightmare.state;
  ns.repathAt = 0;
  state.activeNightmares.push(nightmare);

  // 已经达到的等级技能在现身时立即结算一次（周期性技能由每帧逻辑接管）。
  for (const skill of def.skills) {
    if (skill.level <= state.pressure.level) {
      nightmare.skillLevelsFired.push(skill.level);
      fireNightmareSkill(state, nightmare, skill);
    }
  }

  pushEvent(
    state,
    secondary
      ? `第二只梦魇现身：${def.name}（Lv.${nightmare.level}）`
      : `梦魇从楼梯间上来了：${def.name}（Lv.${nightmare.level}）`,
    'warning',
  );
  pushFx(state, {
    kind: 'skill',
    space: 'screen',
    x: 0,
    y: 0,
    text: def.name,
    color: def.accent,
    ttl: 2.4,
  });
  return nightmare;
}

// ------------------------------ 压力升级 ------------------------------

export function applyPressureLevels(state, levels) {
  for (const level of levels) {
    for (const nightmare of state.activeNightmares) {
      if (nightmare.state === 'dead') continue;
      nightmare.level = level;
      recomputeNightmareStats(state, nightmare);
      const def = getNightmare(nightmare.type);
      for (const skill of def.skills) {
        if (skill.level !== level) continue;
        if (nightmare.skillLevelsFired.includes(level)) continue;
        nightmare.skillLevelsFired.push(level);
        fireNightmareSkill(state, nightmare, skill);
      }
    }
    pushEvent(state, `压力等级提升：Lv.${level}`, 'level_up');
  }
}

// ------------------------------ 每帧 AI ------------------------------

function weightedPick(state, items) {
  const total = items.reduce((sum, item) => sum + Math.max(0.001, item.weight), 0);
  let roll = random(state) * total;
  for (const item of items) {
    roll -= Math.max(0.001, item.weight);
    if (roll <= 0) return item.roomId;
  }
  return items[items.length - 1].roomId;
}

function getSwitchInterval(state, nightmare) {
  const def = getNightmare(nightmare.type);
  const base = CONFIG.nightmare.targetSwitchInterval;
  if (def.id === 'carbon_monoxide' && state.pressure.level >= 12) return base * 0.5;
  return base;
}

function switchTarget(state, nightmare, ns) {
  const candidates = [];
  if (state.player && state.player.inBed && state.player.roomId) {
    candidates.push({ roomId: state.player.roomId, weight: Math.max(0.6, state.player.threat || 1) });
  }
  for (const roommate of state.roommates) {
    if (roommate.alive && roommate.inBed && roommate.roomId) {
      candidates.push({ roomId: roommate.roomId, weight: Math.max(0.05, roommate.threat || 0.6) });
    }
  }
  if (candidates.length === 0) {
    nightmare.targetRoomId = null;
    nightmare.targetType = 'player_roaming';
    nightmare.state = 'chase';
    nightmare.path = [];
    ns.nextSwitchAt = state.now + getSwitchInterval(state, nightmare);
    return;
  }
  const others = candidates.filter((item) => item.roomId !== nightmare.targetRoomId);
  const pool = others.length > 0 ? others : candidates;
  const nextRoomId = weightedPick(state, pool);
  const changed = nextRoomId !== nightmare.targetRoomId;
  nightmare.targetRoomId = nextRoomId;
  nightmare.targetType = 'room';
  ns.nextSwitchAt = state.now + getSwitchInterval(state, nightmare);
  if (changed) {
    nightmare.state = 'move';
    nightmare.path = [];
    ns.repathAt = 0;
  }
  const def = getNightmare(nightmare.type);
  if (nightmare.targetRoomId === state.player.roomId) {
    pushEvent(state, `${def.name} 转向你的房间。`, 'attack');
  } else {
    const roommate = state.roommates.find((rm) => rm.roomId === nightmare.targetRoomId);
    pushEvent(state, `${def.name} 转向 ${roommate ? roommate.name : '舍友'} 的房间。`, 'attack');
  }
}

function ensureTarget(state, nightmare, ns) {
  if (state.player && state.player.inBed && state.player.roomId) {
    if (nightmare.targetRoomId === state.player.roomId) return true;
  }
  const roommate = state.roommates.find(
    (rm) => rm.roomId === nightmare.targetRoomId && rm.alive && rm.inBed,
  );
  if (roommate) return true;
  if (state.player && state.player.inBed && state.player.roomId) {
    nightmare.targetRoomId = state.player.roomId;
    nightmare.targetType = 'room';
    ns.nextSwitchAt = state.now + getSwitchInterval(state, nightmare);
    return true;
  }
  const aliveRoommate = state.roommates.find((rm) => rm.alive && rm.inBed);
  if (aliveRoommate) {
    nightmare.targetRoomId = aliveRoommate.roomId;
    nightmare.targetType = 'room';
    ns.nextSwitchAt = state.now + getSwitchInterval(state, nightmare);
    return true;
  }
  nightmare.targetRoomId = null;
  nightmare.targetType = 'player_roaming';
  return false;
}

function enterRetreat(state, nightmare, ns) {
  const def = getNightmare(nightmare.type);
  ns.retreatsUsed = (ns.retreatsUsed || 0) + 1;
  nightmare.state = 'retreat';
  nightmare.path = [];
  ns.repathAt = 0;
  ns.retreatPhase = 'move';
  ns.retreatMoveElapsed = 0;
  ns.retreatRecoverElapsed = 0;
  ns.retreatUntil = state.now + 30;
  pushEvent(state, `${def.name} 血量见底，开始退回楼梯间回血！`, 'warning');
  pushFx(state, {
    kind: 'skill',
    space: 'screen',
    x: 0,
    y: 0,
    text: '回巢回血',
    color: def.accent,
    ttl: 1.6,
  });
}

function performAttack(state, nightmare, def) {
  const ns = monsterState(state, nightmare.id);
  const stealthed = nightmare.statuses.stealthUntil > state.now && (nightmare.revealUntil || 0) <= state.now;
  let damage = nightmare.damage;
  if (stealthed && state.pressure.level >= 9) damage *= 1.8; // 背刺
  damageDoor(state, damage, { roomId: nightmare.targetRoomId, nightmare, kind: 'attack' });
  ns.lastAttackAt = state.now;
}

function tickDots(state, nightmare, ns, dt) {
  if (!Array.isArray(ns.dots) || ns.dots.length === 0) return;
  const now = state.now;
  for (const dot of ns.dots) {
    if (dot.until <= now) continue;
    damageDoor(state, dot.dps * dt, {
      roomId: dot.roomId || nightmare.targetRoomId,
      nightmare,
      kind: dot.kind || 'dot',
    });
  }
  ns.dots = ns.dots.filter((dot) => dot.until > now);
}

function healPercent(state, nightmare, percentPerSecond, dt) {
  const ns = monsterState(state, nightmare.id);
  const burned = (ns.burnUntil > state.now) || (nightmare.statuses?.burnUntil > state.now);
  const healMult = burned ? (1 - (CONFIG.nightmare.burnHealReduction ?? 0.40)) : 1;
  nightmare.hp = Math.min(
    nightmare.maxHp,
    nightmare.hp + nightmare.maxHp * percentPerSecond * healMult * dt,
  );
}

function applyPassives(state, nightmare, ns, def, dt) {
  const level = state.pressure.level;
  const ratio = nightmare.maxHp > 0 ? nightmare.hp / nightmare.maxHp : 1;

  // 汞形怪：按损失生命分裂液滴
  if (def.id === 'mercury' && level >= 3) {
    const thresholds = [0.75, 0.5, 0.25];
    while (ns.splitCount < thresholds.length && ratio <= thresholds[ns.splitCount]) {
      ns.splitCount += 1;
      const bonus = level >= 14 ? 1.5 : 1;
      spawnMinion(state, 'droplet', nightmare.targetRoomId, { bonus, parentNightmare: nightmare });
    }
  }

  // 甲醛标本：未被灼烧时自愈
  if (def.id === 'formaldehyde' && level >= 6 && nightmare.statuses.burnUntil <= state.now && ns.burnUntil <= state.now) {
    healPercent(state, nightmare, 0.015, dt);
  }

  // 汞形怪 Lv12 重构：有小怪时缓慢回血（受灼烧减疗）
  if (def.id === 'mercury' && level >= 12) {
    const hasMinion = state.minions.some((m) => m.alive && m.targetRoomId === nightmare.targetRoomId);
    if (hasMinion) healPercent(state, nightmare, 0.005, dt);
  }

  // 终焉形态：按伤害比例持续灼烧/腐蚀门
  if (nightmare.targetRoomId) {
    if (def.id === 'phosphorus' && level >= 14) {
      damageDoor(state, nightmare.damage * 0.4 * dt, { roomId: nightmare.targetRoomId, nightmare, kind: 'dot' });
    }
    if (def.id === 'hydrogen_sulfide' && level >= 14) {
      damageDoor(state, nightmare.damage * 0.15 * dt, { roomId: nightmare.targetRoomId, nightmare, kind: 'dot' });
    }
  }
}

function runPeriodicSkills(state, nightmare, ns, def, dt) {
  const level = state.pressure.level;
  const now = state.now;

  if (def.id === 'formaldehyde' && level >= 3) {
    if (!ns.nextSummonAt) ns.nextSummonAt = now + 6;
    if (now >= ns.nextSummonAt) {
      const count = level >= 14 ? 3 : 2;
      const bonus = level >= 14 ? 1.4 : 1;
      for (let i = 0; i < count; i += 1) {
        spawnMinion(state, 'specimen', nightmare.targetRoomId, { bonus, parentNightmare: nightmare });
      }
      ns.nextSummonAt = now + (level >= 14 ? 9 : 18);
    }
  }

  if (def.id === 'mercury' && level >= 9) {
    if (!ns.nextRainAt) ns.nextRainAt = now + 10;
    if (now >= ns.nextRainAt) {
      const bonus = level >= 14 ? 1.5 : 1;
      for (let i = 0; i < 2; i += 1) {
        spawnMinion(state, 'droplet', nightmare.targetRoomId, { bonus, parentNightmare: nightmare });
      }
      ns.nextRainAt = now + 20;
    }
  }

  if (def.id === 'carbon_monoxide' && level >= 3) {
    if (nightmare.statuses.stealthUntil <= now && now >= ns.nextStealthAt) {
      nightmare.statuses.stealthUntil = now + (level >= 14 ? 9 : 6);
      ns.nextStealthAt = now + 14;
      pushFx(state, {
        kind: 'skill',
        space: 'door',
        x: 0,
        y: 0,
        text: '无形',
        color: '#a9b7c7',
        ttl: 1.2,
      });
    }
  }

  if (def.id === 'phosphorus' && level >= 12) {
    if (!ns.nextExplosionAt) ns.nextExplosionAt = now + 12;
    if (now >= ns.nextExplosionAt && !ns.pendingExplosion) {
      const targetMaxHp = nightmare.targetRoomId === state.player?.roomId
        ? (state.player?.doorMaxHp || 200)
        : (state.rooms?.[nightmare.targetRoomId]?.doorMaxHp || 200);
      ns.pendingExplosion = {
        at: now + 2,
        damage: Math.min(nightmare.damage * 2.8, targetMaxHp * 0.25),
      };
      ns.nextExplosionAt = now + 24;
      pushEvent(state, '白磷鬼火开始蓄力，门口越来越亮……', 'warning');
    }
  }
}

function getNightmareMoveRate(state, nightmare, ns) {
  if (nightmare.statuses.stunUntil > state.now) return 0;
  let slow = getWorldChillSlow(state, nightmare);
  if (nightmare.statuses.slowUntil > state.now) slow = Math.max(slow, ns.slowPct || 0);
  if (nightmare.state === 'attack' && nightmare.targetRoomId === state.player.roomId) {
    slow = Math.max(slow, getPlayerDoorSlow(state));
  }
  return Math.max(0.2, 1 - Math.min(0.8, slow));
}

function checkNightmarePlayerCollision(state, nightmare) {
  if (!nightmare || nightmare.state === 'dead' || !nightmare.pos) return false;
  if (!state || !state.player || !state.player.pos || state.result) return false;
  const hitRadius =
    CONFIG.boarding.playerCollisionRadius + CONFIG.boarding.nightmareCollisionRadius;
  const dist = Math.hypot(
    nightmare.pos.x - state.player.pos.x,
    nightmare.pos.y - state.player.pos.y,
  );
  if (dist > hitRadius) return false;

  if (!state.player.inBed) {
    finishRun(state, 'defeat', '未上床时被梦魇捕获', { phase: 'result' });
    return true;
  }

  const playerRoomState = state.player.roomId && state.rooms?.[state.player.roomId];
  if (!state.autoBed && playerRoomState && playerRoomState.breached) {
    finishRun(state, 'defeat', '气密门被击破，梦魇闯入房间捕获了你', { phase: 'result' });
    return true;
  }
  return false;
}

function stepChaseToward(state, nightmare, ns, goalPos, goalTile, pathOptions, dt) {
  const rate = getNightmareMoveRate(state, nightmare, ns);
  if (rate <= 0) return;
  const speed =
    (nightmare.moveSpeed || CONFIG.nightmare.moveSpeed) *
    CONFIG.nightmare.chaseSpeedMult *
    rate;
  if (!Array.isArray(nightmare.path) || nightmare.path.length === 0 || state.now >= ns.repathAt) {
    const path = findPath(state, nightmare.pos, goalTile, {
      role: 'nightmare',
      allowUnwalkableStart: true,
      ...pathOptions,
    });
    nightmare.path = path ? path.slice(1) : [];
    ns.repathAt = state.now + CONFIG.nightmare.repathInterval;
  }
  if (nightmare.path.length > 0) {
    moveEntityAlongPath(state, nightmare, speed, dt);
    return;
  }
  const dx = goalPos.x - nightmare.pos.x;
  const dy = goalPos.y - nightmare.pos.y;
  const dist = Math.hypot(dx, dy);
  if (dist > 1e-6) {
    const step = Math.min(dist, speed * dt);
    nightmare.pos.x += (dx / dist) * step;
    nightmare.pos.y += (dy / dist) * step;
    nightmare.facing = { x: dx / dist, y: dy / dist };
  }
}

export function tickNightmares(state, dt) {
  if (!state.activeNightmares.length) return;
  const playerRoomId = state.player.roomId;
  const doorSlow = getPlayerDoorSlow(state);

  for (const nightmare of state.activeNightmares) {
    if (!nightmare || nightmare.state === 'dead') continue;
    const def = getNightmare(nightmare.type);
    const ns = monsterState(state, nightmare.id);

    // 兼容旧单测：若外部直接把 state 置为 'attack'，将位置同步到目标门外
    if (nightmare.state === 'attack' && ns.lastState !== 'attack') {
      const targetMeta = getRoomFloorMeta(nightmare.targetRoomId || playerRoomId);
      if (targetMeta) {
        nightmare.pos = { ...targetMeta.doorOutsideWorld };
        nightmare.path = [];
      }
      ns.lastState = 'attack';
    }

    // 压力等级与后期狂暴同步（技能由 applyPressureLevels 统一结算）
    if (nightmare.level !== state.pressure.level) {
      nightmare.level = state.pressure.level;
      recomputeNightmareStats(state, nightmare);
    } else {
      const lv14Xp = CONFIG.nightmare.pressureXpForLevel[CONFIG.nightmare.maxLevel] || 4600;
      const targetFrenzy = Math.min(
        40,
        Math.floor(Math.max(0, (state.pressure?.xp || 0) - lv14Xp) / (CONFIG.nightmare.frenzyXpStep || 900)),
      );
      if (targetFrenzy > (ns.frenzyStacks || 0)) {
        recomputeNightmareStats(state, nightmare);
        if (nightmare === state.activeNightmares[0]) {
          pushEvent(state, `黑夜狂暴强化（第 ${targetFrenzy} 层）：梦魇伤害与攻速再度攀升！`, 'level_up');
        }
      }
    }

    applyPassives(state, nightmare, ns, def, dt);

    // 灼烧 DoT（酸阶段 4+ / 6 命中附加）
    if (ns.burnUntil > state.now && ns.burnDps > 0) {
      applyDamageToNightmare(state, nightmare, ns.burnDps * dt, 'heat', { silent: true });
      if (nightmare.state === 'dead') continue;
    } else if (ns.burnUntil <= state.now) {
      ns.burnDps = 0;
    }

    // 回巢判定（无限次回血，全等级可触发；每次回血返场后有 40s 冷却且逃跑路上可被拦截）
    const retreatPct = (state.pressure?.level || 1) >= 14
      ? (CONFIG.nightmare.retreatLateHpPct ?? 0.16)
      : (CONFIG.nightmare.retreatHpPct ?? 0.20);
    if (
      (nightmare.state === 'attack' || (nightmare.state === 'chase' && state.player.inBed)) &&
      nightmare.maxHp > 0 &&
      nightmare.hp / nightmare.maxHp <= retreatPct &&
      state.now >= (ns.nextRetreatAt || 0)
    ) {
      enterRetreat(state, nightmare, ns);
    }

    if (nightmare.state === 'retreat') {
      const stairPos = FLOORPLAN.stairs.spawn;
      if ((ns.retreatPhase || 'move') === 'move') {
        ns.retreatMoveElapsed = (ns.retreatMoveElapsed || 0) + dt;
        const rate = getNightmareMoveRate(state, nightmare, ns);
        if (Math.hypot(nightmare.pos.x - stairPos.x, nightmare.pos.y - stairPos.y) > 0.6 && rate > 0) {
          if (!Array.isArray(nightmare.path) || nightmare.path.length === 0 || state.now >= ns.repathAt) {
            const path = findPath(state, nightmare.pos, stairPos, {
              role: 'nightmare',
              allowUnwalkableStart: true,
            });
            nightmare.path = path ? path.slice(1) : [];
            ns.repathAt = state.now + CONFIG.nightmare.repathInterval;
          }
          moveEntityAlongPath(state, nightmare, (nightmare.moveSpeed || CONFIG.nightmare.moveSpeed) * 1.05 * rate, dt);
        }
        if (Math.hypot(nightmare.pos.x - stairPos.x, nightmare.pos.y - stairPos.y) <= 0.6 || ns.retreatMoveElapsed >= 4.0) {
          ns.retreatPhase = 'recover';
          ns.retreatRecoverElapsed = 0;
        }
      } else {
        ns.retreatRecoverElapsed = (ns.retreatRecoverElapsed || 0) + dt;
        healPercent(state, nightmare, CONFIG.nightmare.healPerSecondPct, dt);
        const targetHp = nightmare.maxHp * (CONFIG.nightmare.retreatHealTargetPct ?? 0.72);
        if (nightmare.hp >= targetHp || ns.retreatRecoverElapsed >= (CONFIG.nightmare.retreatDuration || 9)) {
          ns.retreatPhase = null;
          ns.nextRetreatAt = state.now + (CONFIG.nightmare.retreatCooldown ?? 40);
          nightmare.state = state.player.inBed ? 'move' : 'chase';
          nightmare.path = [];
          ns.repathAt = 0;
          nightmare.attackTimer = Math.max(0.4, nightmare.attackInterval * 0.6);
          ns.nextSwitchAt = state.now + getSwitchInterval(state, nightmare);
          pushEvent(state, `${def.name} 舔好伤口重返走廊。`, 'attack');
        }
      }
      ns.lastState = nightmare.state;
      continue;
    }

    // 未上床玩家：梦魇从楼梯间沿走廊/未锁房间实时寻路追击，实体碰撞才判负
    if (!state.player.inBed) {
      nightmare.state = 'chase';
      nightmare.targetType = 'player_roaming';
      nightmare.targetRoomId = state.player.currentRoomId || null;
      stepChaseToward(state, nightmare, ns, state.player.pos, state.player.pos, {}, dt);
      ns.lastState = nightmare.state;
      if (checkNightmarePlayerCollision(state, nightmare)) return;
      continue;
    }

    ensureTarget(state, nightmare, ns);
    const targetMeta = getRoomFloorMeta(nightmare.targetRoomId);
    const targetRoomState = nightmare.targetRoomId ? state.rooms?.[nightmare.targetRoomId] : null;

    // 玩家房门已破（v3 自由模式）：梦魇穿门进入房间绕过隔断直扑床位
    if (
      !state.autoBed &&
      nightmare.targetRoomId === playerRoomId &&
      targetRoomState &&
      targetRoomState.breached &&
      targetMeta
    ) {
      nightmare.state = 'chase';
      nightmare.targetType = 'room_breach';
      stepChaseToward(
        state,
        nightmare,
        ns,
        state.player.pos || targetMeta.bedCenterWorld,
        targetMeta.bedAccessWorld,
        { allowRoomId: playerRoomId },
        dt,
      );
      ns.lastState = nightmare.state;
      if (checkNightmarePlayerCollision(state, nightmare)) return;
      continue;
    }

    if (nightmare.state === 'chase') {
      nightmare.state = 'move';
      nightmare.targetType = 'room';
      nightmare.path = [];
      ns.repathAt = 0;
    }

    // 游荡 / 移动 → 沿走廊寻路至目标门外再开始攻门
    if (nightmare.state === 'roam' || nightmare.state === 'move') {
      nightmare.state = 'move';
      const goal = targetMeta ? targetMeta.doorOutsideWorld : FLOORPLAN.stairs.spawn;
      if (Math.hypot(nightmare.pos.x - goal.x, nightmare.pos.y - goal.y) <= CONFIG.nightmare.attackRange) {
        nightmare.pos = { x: goal.x, y: goal.y };
        nightmare.state = 'attack';
        nightmare.path = [];
        nightmare.attackTimer = Math.max(0.4, nightmare.attackInterval * 0.6);
        ns.nextSwitchAt = state.now + getSwitchInterval(state, nightmare);
        pushEvent(state, `${def.name} 开始挠门。`, 'attack');
        ns.lastState = nightmare.state;
        continue;
      }
      const rate = getNightmareMoveRate(state, nightmare, ns);
      if (rate > 0) {
        const speed = (nightmare.moveSpeed || CONFIG.nightmare.moveSpeed) * rate;
        if (!Array.isArray(nightmare.path) || nightmare.path.length === 0 || state.now >= ns.repathAt) {
          const path = findPath(state, nightmare.pos, goal, {
            role: 'nightmare',
            allowUnwalkableStart: true,
          });
          nightmare.path = path ? path.slice(1) : [];
          ns.repathAt = state.now + CONFIG.nightmare.repathInterval;
        }
        moveEntityAlongPath(state, nightmare, speed, dt);
        if (Math.hypot(nightmare.pos.x - goal.x, nightmare.pos.y - goal.y) <= CONFIG.nightmare.attackRange) {
          nightmare.pos = { x: goal.x, y: goal.y };
          nightmare.state = 'attack';
          nightmare.path = [];
          nightmare.attackTimer = Math.max(0.4, nightmare.attackInterval * 0.6);
          ns.nextSwitchAt = state.now + getSwitchInterval(state, nightmare);
          pushEvent(state, `${def.name} 开始挠门。`, 'attack');
        }
      }
      ns.lastState = nightmare.state;
      continue;
    }

    runPeriodicSkills(state, nightmare, ns, def, dt);
    tickDots(state, nightmare, ns, dt);

    // 已蓄力的爆燃
    if (ns.pendingExplosion && state.now >= ns.pendingExplosion.at) {
      const burst = ns.pendingExplosion;
      ns.pendingExplosion = null;
      damageDoor(state, burst.damage, { roomId: nightmare.targetRoomId, nightmare, kind: 'skill' });
      pushEvent(state, `${def.name} 的爆燃轰在门上！`, 'attack');
      pushFx(state, {
        kind: 'skill',
        space: 'door',
        x: 0,
        y: 0,
        text: '爆燃',
        color: def.accent,
        ttl: 1.2,
      });
    }

    // 攻击节奏
    if (nightmare.statuses.stunUntil <= state.now) {
      let slow = getWorldChillSlow(state, nightmare);
      if (nightmare.targetRoomId === playerRoomId) slow = Math.max(slow, doorSlow);
      if (nightmare.statuses.slowUntil > state.now) slow = Math.max(slow, ns.slowPct || 0);
      let rate = 1 - Math.min(0.8, slow);
      if (def.id === 'phosphorus' && state.pressure.level >= 6 && nightmare.hp < nightmare.maxHp * 0.4) {
        rate *= 1.25; // 低血狂暴
      }
      nightmare.attackTimer -= dt * Math.max(0.15, rate);
      if (nightmare.attackTimer <= 0) {
        nightmare.attackTimer = Math.max(0.45, nightmare.attackInterval);
        performAttack(state, nightmare, def);
      }
    }

    if (
      !state.autoBed &&
      nightmare.targetRoomId === playerRoomId &&
      state.player.doorHp <= 0 &&
      targetRoomState &&
      targetRoomState.breached
    ) {
      nightmare.state = 'chase';
      nightmare.targetType = 'room_breach';
      nightmare.path = [];
      ns.repathAt = 0;
      pushEvent(state, `${def.name} 撞破了气密门，冲进了宿舍！`, 'warning');
    } else if (state.now >= ns.nextSwitchAt) {
      switchTarget(state, nightmare, ns);
    }

    ns.lastState = nightmare.state;
  }
}

// ------------------------------ 小怪 ------------------------------

export function spawnMinion(state, kind, targetRoomId, options = {}) {
  const base = MINION_BASE[kind] || MINION_BASE.droplet;
  const pressure = state.pressure.level;
  const scale = 1 + (pressure - 1) * 0.16;
  const bonus = options.bonus || 1;
  const parent = options.parentNightmare;
  const hp = parent
    ? Math.max(40, Math.round(parent.maxHp * (kind === 'droplet' ? 0.035 : 0.055) * bonus))
    : Math.round(base.hp * scale * bonus);
  const damage = parent
    ? Math.max(3, Math.round(parent.damage * (kind === 'droplet' ? 0.28 : 0.38) * bonus * 10) / 10)
    : Math.round(base.damage * scale * bonus * 10) / 10;
  const minion = {
    id: nextMinionId(state),
    kind,
    hp,
    maxHp: hp,
    damage,
    attackInterval: base.interval,
    targetRoomId,
    alive: true,
  };
  state.minions.push(minion);
  const ms = minionState(state, minion.id);
  ms.attackTimer = base.interval;
  pushFx(state, {
    kind: 'text',
    space: 'door',
    x: 0,
    y: 0,
    text: kind === 'droplet' ? '液滴' : '标本虫',
    color: kind === 'droplet' ? '#c9d6de' : '#e8b6c8',
    ttl: 1,
  });
  return minion;
}

export function tickMinions(state, dt) {
  if (!state.minions.length) return;
  for (const minion of state.minions) {
    if (!minion.alive) continue;
    const roomAlive =
      (state.player.inBed && minion.targetRoomId === state.player.roomId) ||
      state.roommates.some((rm) => rm.roomId === minion.targetRoomId && rm.alive && rm.inBed);
    if (!roomAlive) {
      minion.alive = false;
      continue;
    }
    const ms = minionState(state, minion.id);
    ms.attackTimer -= dt;
    if (ms.attackTimer <= 0) {
      ms.attackTimer = minion.attackInterval;
      damageDoor(state, minion.damage, { roomId: minion.targetRoomId, kind: 'minion' });
    }
  }
}

// ------------------------------ 技能效果 ------------------------------

function pickTower(state) {
  const towers = state.buildings.filter(
    (building) =>
      isTowerBuilding(building) &&
      building.disabledUntil <= state.now &&
      (building.immuneUntil || 0) <= state.now,
  );
  return pickRandom(state, towers);
}

export function fireNightmareSkill(state, nightmare, skill) {
  const def = getNightmare(nightmare.type);
  const ns = monsterState(state, nightmare.id);
  const internals = getInternals(state);
  const now = state.now;

  pushEvent(state, `${def.name} 施放【${skill.name}】`, 'skill');
  pushFx(state, {
    kind: 'skill',
    space: 'screen',
    x: 0,
    y: 0,
    text: skill.name,
    color: def.accent,
    ttl: 1.6,
  });

  switch (skill.kind) {
    case 'disable_tower': {
      const tower = pickTower(state);
      if (tower) {
        tower.disabledUntil = now + 2.5;
        pushEvent(state, `${getBuildingLabel(tower)} 被共振干扰停机 2.5 秒。`, 'warning');
      }
      break;
    }
    case 'disable_tower_wide': {
      for (let i = 0; i < 2; i += 1) {
        const tower = pickTower(state);
        if (tower) tower.disabledUntil = now + 2.5;
      }
      break;
    }
    case 'final_disable': {
      for (const building of state.buildings) {
        if (isTowerBuilding(building) && (building.immuneUntil || 0) <= now) {
          building.disabledUntil = now + 3.2;
        }
      }
      break;
    }
    case 'shield': {
      ns.shieldUntil = now + 5;
      ns.shieldPct = 0.3;
      break;
    }
    case 'corridor_storm': {
      ns.dots.push({ kind: 'storm', roomId: nightmare.targetRoomId, dps: nightmare.damage * 0.55, until: now + 8 });
      break;
    }
    case 'burn_door': {
      ns.dots.push({ kind: 'burn', roomId: nightmare.targetRoomId, dps: nightmare.damage * 0.45, until: now + 6 });
      break;
    }
    case 'fire_wall': {
      for (const other of state.activeNightmares) {
        if (other.state === 'dead') continue;
        other.statuses.repairLockUntil = Math.max(other.statuses.repairLockUntil || 0, now + 6);
      }
      ns.dots.push({ kind: 'fire', roomId: nightmare.targetRoomId, dps: nightmare.damage * 0.35, until: now + 6 });
      break;
    }
    case 'explosion': {
      const targetMaxHp = nightmare.targetRoomId === state.player?.roomId
        ? (state.player?.doorMaxHp || 200)
        : (state.rooms?.[nightmare.targetRoomId]?.doorMaxHp || 200);
      ns.pendingExplosion = { at: now + 2, damage: Math.min(nightmare.damage * 2.8, targetMaxHp * 0.25) };
      break;
    }
    case 'repair_lock': {
      for (const other of state.activeNightmares) {
        if (other.state === 'dead') continue;
        other.statuses.repairLockUntil = Math.max(other.statuses.repairLockUntil || 0, now + 4);
      }
      pushEvent(state, '门被瘴气锁住，暂时无法维修或升级 4 秒。', 'warning');
      break;
    }
    case 'corrosion_cloud': {
      internals.player.towerSlowUntil = now + 6;
      internals.player.towerSlowMult = 0.75;
      break;
    }
    case 'toxic_fog': {
      ns.dots.push({ kind: 'toxic', roomId: nightmare.targetRoomId, dps: nightmare.damage * 0.28, until: now + 10 });
      break;
    }
    case 'choke': {
      internals.player.dreamMultUntil = now + 5;
      internals.player.dreamMult = 0.55;
      break;
    }
    case 'stealth':
    case 'final_stealth': {
      nightmare.statuses.stealthUntil = now + (skill.kind === 'final_stealth' ? 9 : 6);
      ns.nextStealthAt = now + 14;
      break;
    }
    case 'income_cut': {
      internals.player.dreamMultUntil = now + 6;
      internals.player.dreamMult = 0.7;
      break;
    }
    case 'summon': {
      const bonus = state.pressure.level >= 14 ? 1.4 : 1;
      for (let i = 0; i < 2; i += 1) spawnMinion(state, 'specimen', nightmare.targetRoomId, { bonus, parentNightmare: nightmare });
      break;
    }
    case 'droplet_rain': {
      for (let i = 0; i < 2; i += 1) spawnMinion(state, 'droplet', nightmare.targetRoomId, { parentNightmare: nightmare });
      break;
    }
    case 'fix': {
      const tower = pickTower(state);
      if (tower) {
        const towerInternals = towerState(state, tower.id);
        towerInternals.speedDebuffUntil = now + 6;
        towerInternals.speedDebuffPct = 0.4;
        pushEvent(state, `${getBuildingLabel(tower)} 被标本固定，攻速下降。`, 'warning');
      }
      break;
    }
    case 'enrage':
    case 'physical_resist':
    case 'split':
    case 'reform':
    case 'final_mercury':
    case 'backstab':
    case 'target_switch':
    case 'regen':
    case 'door_vuln':
    case 'final_specimen':
    default:
      // 被动技能：生效逻辑分散在 applyPassives / performAttack / damageDoor 中
      break;
  }
}

// 供引擎判断是否还有未出场的主线梦魇
export function hasPendingNightmare(state) {
  const internals = getInternals(state);
  const difficulty = DIFFICULTIES[state.difficulty] || DIFFICULTIES.normal;
  if (!internals.mainSpawned) return true;
  if (difficulty.secondary && !internals.secondarySpawned) return true;
  return false;
}

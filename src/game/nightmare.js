// 梦魇：生成、2D 走廊/室内 A* 寻路、门前攻门、破门追击、回巢、30 个技能效果、小怪。

import {
  CONFIG,
  getRunDifficultyProfile,
  FLOORPLAN,
  NIGHTMARES,
  getBuildingLabel,
  getNearestHealNode,
  getNightmare,
  getParentRoomId,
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
  'oxid',
  'chelate',
  'alkali',
  'cryo_turret',
  'tesla_coil',
  'aqua_regia_cannon',
  'unstable_nitro_flask',
]);

// 内容里没有给出的小怪基础数值，在这里做最小补充（不修改 content）。
const MINION_BASE = {
  droplet: { hp: 52, damage: 5, interval: 1.35 },
  specimen: { hp: 84, damage: 6.0, interval: 1.75 },
};

function isTowerBuilding(building) {
  return TOWER_TYPES.has(building.type);
}

// 根据梦魇等级与难度重算属性（升级时保持当前生命百分比）。
export function recomputeNightmareStats(state, nightmare) {
  const def = getNightmare(nightmare.type);
  const difficulty = getRunDifficultyProfile(state);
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
  const lateIntervalMult = level >= 6 ? Math.max(0.68, 1 - (level - 5) * 0.035) : 1;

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
    0.42,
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
  const difficulty = getRunDifficultyProfile(state);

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
  const warnBefore = Math.max(10, Number(difficulty.secondaryWarnBefore) || 10);
  if (!internals.secondaryAnnounced && state.nightElapsed >= secondaryAt - warnBefore) {
    internals.secondaryAnnounced = true;
    pushEvent(state, '某间黑掉的宿舍里，有什么在回应第一声挠门。', 'warning');
  }
  if (!internals.secondarySpawned && state.nightElapsed >= secondaryAt) {
    internals.secondarySpawned = true;
    spawnNightmare(state, { secondary: true });
  }
}

function pickRandomOccupiedRoomId(state) {
  const occupied = [];
  if (state.player && state.player.inBed && state.player.roomId) {
    occupied.push(state.player.roomId);
  }
  for (const rm of state.roommates || []) {
    if (rm && rm.alive && rm.inBed && rm.roomId) {
      occupied.push(rm.roomId);
    }
  }
  return occupied.length > 0 ? pickRandom(state, occupied) : null;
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
  const initialRoomId = inBed ? (options.targetRoomId || pickRandomOccupiedRoomId(state)) : null;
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
    state: initialRoomId ? 'move' : 'chase',
    targetType: initialRoomId ? 'room' : 'player_roaming',
    targetRoomId: initialRoomId,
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
  const minSec = Number(CONFIG.nightmare.targetSwitchIntervalMin) || 36;
  const maxSec = Math.max(minSec, Number(CONFIG.nightmare.targetSwitchIntervalMax) || 74);
  const base = minSec + random(state) * (maxSec - minSec);
  if (def.id === 'carbon_monoxide' && state.pressure.level >= 12) return base * 0.55;
  return base;
}

/**
 * 解析嵌套型 B（真·门中门）前置破门目标：若目标内室的外室已锁且尚未被破门，梦魇须先攻破外室气密门。
 */
function resolveReachableTargetRoomId(state, roomId) {
  if (!roomId || !state?.rooms) return roomId;
  let cur = roomId;
  const visited = new Set();
  while (cur && !visited.has(cur)) {
    visited.add(cur);
    const parentId = getParentRoomId(cur);
    if (!parentId) break;
    const parentState = state.rooms[parentId];
    if (parentState && parentState.locked && !parentState.breached) {
      cur = parentId;
      continue;
    }
    break;
  }
  return cur;
}

function collectRoomTargetCandidates(state, excludeRoomId = null, selfNightmare = null) {
  const otherTargets = new Set();
  if (selfNightmare) {
    for (const nm of state.activeNightmares || []) {
      if (!nm || nm === selfNightmare || nm.state === 'dead' || !nm.targetRoomId) continue;
      otherTargets.add(nm.targetRoomId);
    }
  }
  const candidates = [];
  if (state.player && state.player.inBed && state.player.roomId && state.player.roomId !== excludeRoomId) {
    const resolved = resolveReachableTargetRoomId(state, state.player.roomId);
    if (resolved === state.player.roomId) {
      candidates.push({ roomId: state.player.roomId, weight: Math.max(0.6, state.player.threat || 1) });
    }
  }
  for (const roommate of state.roommates) {
    if (roommate.alive && roommate.inBed && roommate.roomId && roommate.roomId !== excludeRoomId) {
      const resolved = resolveReachableTargetRoomId(state, roommate.roomId);
      if (resolved !== roommate.roomId) continue;
      const baseWeight = Math.max(0.05, roommate.threat || 0.6);
      // 双魇防合围：若另一只梦魇已锁定该 AI 房，显著压低权重以自然分流
      const weight = otherTargets.has(roommate.roomId) ? baseWeight * 0.22 : baseWeight;
      candidates.push({ roomId: roommate.roomId, weight });
    }
  }
  return candidates;
}

function assignTargetRoom(state, nightmare, ns, nextRoomId, options = {}) {
  const effectiveRoomId = resolveReachableTargetRoomId(state, nextRoomId);
  const changed = effectiveRoomId !== nightmare.targetRoomId;
  nightmare.targetRoomId = effectiveRoomId;
  nightmare.targetType = 'room';
  // 赶路期间不消耗攻门时间，真正进入 attack 状态时再开启随机攻门窗口计时
  ns.nextSwitchAt = state.now + getSwitchInterval(state, nightmare);
  if (changed && nightmare.state !== 'dead' && nightmare.state !== 'retreat') {
    nightmare.state = 'move';
    nightmare.path = [];
    ns.repathAt = 0;
  }
  if (options.announce) {
    const def = getNightmare(nightmare.type);
    if (nightmare.targetRoomId === state.player.roomId) {
      pushEvent(state, `${def.name} 转向你的房间。`, 'attack');
    } else {
      const roommate = state.roommates.find((rm) => rm.roomId === nightmare.targetRoomId);
      pushEvent(state, `${def.name} 转向 ${roommate ? roommate.name : '舍友'} 的房间。`, 'attack');
    }
  }
}

function switchTarget(state, nightmare, ns) {
  const candidates = collectRoomTargetCandidates(state, null, nightmare);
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
  assignTargetRoom(state, nightmare, ns, weightedPick(state, pool), { announce: true });
}

/**
 * 房间被攻破淘汰后，按当前存活房间权重重新索敌，避免固定强制转火玩家。
 */
export function retargetNightmareAfterRoomCleared(state, nightmare, clearedRoomId) {
  if (!nightmare || nightmare.targetRoomId !== clearedRoomId) return;
  const ns = monsterState(state, nightmare.id);
  const candidates = collectRoomTargetCandidates(state, clearedRoomId, nightmare);
  if (candidates.length > 0) {
    assignTargetRoom(state, nightmare, ns, weightedPick(state, candidates), { announce: false });
    return;
  }
  nightmare.targetRoomId = null;
  nightmare.targetType = 'player_roaming';
  ns.repathAt = 0;
  if (nightmare.state !== 'dead' && nightmare.state !== 'retreat') {
    nightmare.state = 'chase';
    nightmare.path = [];
  }
}

function ensureTarget(state, nightmare, ns) {
  if (nightmare.targetRoomId) {
    const resolved = resolveReachableTargetRoomId(state, nightmare.targetRoomId);
    if (resolved !== nightmare.targetRoomId) {
      nightmare.targetRoomId = resolved;
      nightmare.path = [];
      ns.repathAt = 0;
      if (nightmare.state === 'attack') nightmare.state = 'move';
    }
  }
  if (state.player && state.player.inBed && state.player.roomId) {
    if (nightmare.targetRoomId === state.player.roomId) return true;
  }
  const roommate = state.roommates.find(
    (rm) => rm.roomId === nightmare.targetRoomId && rm.alive && rm.inBed,
  );
  if (roommate) return true;
  const candidates = collectRoomTargetCandidates(state, null, nightmare);
  if (candidates.length > 0) {
    nightmare.targetRoomId = weightedPick(state, candidates);
    nightmare.targetType = 'room';
    ns.nextSwitchAt = state.now + getSwitchInterval(state, nightmare);
    return true;
  }
  const nextRoomId = pickRandomOccupiedRoomId(state);
  if (nextRoomId) {
    nightmare.targetRoomId = resolveReachableTargetRoomId(state, nextRoomId);
    nightmare.targetType = 'room';
    ns.nextSwitchAt = state.now + getSwitchInterval(state, nightmare);
    return true;
  }
  nightmare.targetRoomId = null;
  nightmare.targetType = 'player_roaming';
  return false;
}

function pickRetreatHealNode(state, nightmare) {
  const nodes = (FLOORPLAN.healNodes || []).slice();
  if (!nodes.length) return { id: 'stairs', name: '楼梯间', spawn: { ...FLOORPLAN.stairs.spawn } };
  const pos = nightmare?.pos || FLOORPLAN.stairs.spawn;
  nodes.sort(
    (a, b) =>
      Math.hypot(pos.x - a.spawn.x, pos.y - a.spawn.y) -
      Math.hypot(pos.x - b.spawn.x, pos.y - b.spawn.y),
  );
  for (const node of nodes) {
    const path = findPath(state, pos, node.spawn, {
      role: 'nightmare',
      allowUnwalkableStart: true,
    });
    if (path && path.length > 0) return node;
  }
  return getNearestHealNode(pos);
}

function enterRetreat(state, nightmare, ns) {
  const def = getNightmare(nightmare.type);
  const healNode = pickRetreatHealNode(state, nightmare);
  ns.retreatsUsed = (ns.retreatsUsed || 0) + 1;
  ns.retreatNode = healNode;
  nightmare.state = 'retreat';
  nightmare.path = [];
  ns.repathAt = 0;
  ns.retreatPhase = 'move';
  ns.retreatMoveElapsed = 0;
  ns.retreatRecoverElapsed = 0;
  ns.retreatUntil = state.now + 30;
  pushEvent(state, `${def.name} 血量见底，开始退回${healNode.name}回血！`, 'warning');
  pushFx(state, {
    kind: 'skill',
    space: 'screen',
    x: 0,
    y: 0,
    text: `退回${healNode.name}`,
    color: def.accent,
    ttl: 1.6,
  });
}

function performAttack(state, nightmare, def) {
  const ns = monsterState(state, nightmare.id);
  const stealthed = nightmare.statuses.stealthUntil > state.now && (nightmare.revealUntil || 0) <= state.now;
  let damage = nightmare.damage;
  if (stealthed && state.pressure.level >= 9) damage *= 1.85; // 背刺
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
      skipXp: true,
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
    healPercent(state, nightmare, 0.018, dt);
  }

  // 汞形怪 Lv6 物理抗性（30% 物理减伤） & Lv12 有小怪时持续回血
  if (def.id === 'mercury' && level >= 6) {
    ns.physicalResistUntil = Math.max(ns.physicalResistUntil || 0, state.now + 1);
  }
  if (def.id === 'mercury' && level >= 12) {
    const hasMinion = state.minions.some((m) => m.alive && m.targetRoomId === nightmare.targetRoomId);
    if (hasMinion) healPercent(state, nightmare, 0.008, dt);
  }

  // 终焉形态：按伤害比例持续灼烧/腐蚀门
  if (nightmare.targetRoomId) {
    if (def.id === 'phosphorus' && level >= 14) {
      damageDoor(state, nightmare.damage * 0.4 * dt, {
        roomId: nightmare.targetRoomId,
        nightmare,
        kind: 'dot',
        skipXp: true,
      });
    }
    if (def.id === 'hydrogen_sulfide' && level >= 14) {
      damageDoor(state, nightmare.damage * 0.15 * dt, {
        roomId: nightmare.targetRoomId,
        nightmare,
        kind: 'dot',
        skipXp: true,
      });
    }
  }
}

function getRoomBuildings(state, roomId) {
  if (!roomId || roomId === state.player?.roomId) return state.buildings || [];
  const rm = (state.roommates || []).find((r) => r.roomId === roomId && r.alive);
  return rm ? (rm.buildings || []) : [];
}

function getTargetDoorRatio(state, roomId) {
  if (!roomId) return 1;
  if (roomId === state.player?.roomId) {
    const maxHp = state.player?.doorMaxHp || 0;
    return maxHp > 0 ? (state.player.doorHp || 0) / maxHp : 1;
  }
  const rm = (state.roommates || []).find((r) => r.roomId === roomId && r.alive);
  if (!rm || !rm.maxDoorHp) return 1;
  return (rm.doorHp || 0) / rm.maxDoorHp;
}

function runPeriodicSkills(state, nightmare, ns, def, dt) {
  const level = state.pressure.level;
  const now = state.now;
  const internals = getInternals(state);
  const targetRoomId = nightmare.targetRoomId;
  const targetingPlayer = !targetRoomId || targetRoomId === state.player?.roomId;

  // 苯环幽影：周期性停机脉冲、六元护盾、芳烃雨与离域风暴
  if (def.id === 'benzene') {
    if (level >= 3) {
      if (!ns.nextDisableAt) ns.nextDisableAt = now + 8;
      if (now >= ns.nextDisableAt) {
        const count = level >= 9 ? 2 : 1;
        for (let i = 0; i < count; i += 1) {
          const tower = pickTower(state, targetRoomId);
          if (tower) {
            tower.disabledUntil = Math.max(tower.disabledUntil || 0, now + 2.8);
            if (targetingPlayer) {
              pushEvent(state, `${getBuildingLabel(tower)} 被共振脉冲停机 2.8 秒。`, 'warning');
            }
          }
        }
        ns.nextDisableAt = now + (level >= 9 ? 14 : 16);
      }
    }
    if (level >= 6) {
      if (!ns.nextShieldAt) ns.nextShieldAt = now + 10;
      if (now >= ns.nextShieldAt) {
        ns.shieldUntil = now + 5;
        ns.shieldPct = 0.30;
        nightmare.statuses.shieldUntil = ns.shieldUntil;
        ns.nextShieldAt = now + 18;
      }
    }
    if (level >= 12 && targetRoomId) {
      if (!ns.nextStormAt) ns.nextStormAt = now + 11;
      if (now >= ns.nextStormAt) {
        ns.dots.push({ kind: 'storm', roomId: targetRoomId, dps: nightmare.damage * 0.52, until: now + 8 });
        ns.nextStormAt = now + 20;
      }
    }
    if (level >= 14) {
      if (!ns.nextFinalDisableAt) ns.nextFinalDisableAt = now + 14;
      if (now >= ns.nextFinalDisableAt) {
        for (const building of getRoomBuildings(state, targetRoomId)) {
          if (isTowerBuilding(building) && (building.immuneUntil || 0) <= now) {
            building.disabledUntil = Math.max(building.disabledUntil || 0, now + 2.9);
          }
        }
        if (targetingPlayer) pushEvent(state, '离域风暴席卷房间，全部装置失谐 2.9 秒！', 'warning');
        ns.nextFinalDisableAt = now + 24;
      }
    }
  }

  // 白磷鬼火：周期性灼烧门、火墙持续受热与高热爆燃
  if (def.id === 'phosphorus') {
    if (level >= 3 && targetRoomId) {
      if (!ns.nextBurnDoorAt) ns.nextBurnDoorAt = now + 9;
      if (now >= ns.nextBurnDoorAt) {
        ns.dots.push({ kind: 'burn', roomId: targetRoomId, dps: nightmare.damage * 0.50, until: now + 6 });
        ns.nextBurnDoorAt = now + 15;
      }
    }
    if (level >= 9 && targetRoomId) {
      if (!ns.nextFireWallAt) ns.nextFireWallAt = now + 11;
      if (now >= ns.nextFireWallAt) {
        ns.dots.push({ kind: 'fire', roomId: targetRoomId, dps: nightmare.damage * 0.40, until: now + 6 });
        ns.nextFireWallAt = now + 20;
      }
    }
    if (level >= 12) {
      if (!ns.nextExplosionAt) ns.nextExplosionAt = now + 10;
      if (now >= ns.nextExplosionAt && !ns.pendingExplosion) {
        const targetMaxHp = targetRoomId === state.player?.roomId
          ? (state.player?.doorMaxHp || 200)
          : (state.rooms?.[targetRoomId]?.doorMaxHp || 200);
        ns.pendingExplosion = {
          at: now + 2,
          damage: Math.min(nightmare.damage * 3.0, targetMaxHp * 0.28),
        };
        ns.nextExplosionAt = now + 22;
        if (targetingPlayer) pushEvent(state, '白磷鬼火开始蓄力，门口越来越亮……', 'warning');
      }
    }
  }

  // 硫化氢：周期性酸雾侵蚀、腐蚀云减速、毒雾与窒息
  if (def.id === 'hydrogen_sulfide') {
    if (level >= 3 && targetRoomId) {
      if (!ns.nextAcidMistAt) ns.nextAcidMistAt = now + 8;
      if (now >= ns.nextAcidMistAt) {
        ns.dots.push({ kind: 'mist', roomId: targetRoomId, dps: nightmare.damage * 0.28, until: now + 6 });
        ns.nextAcidMistAt = now + 16;
      }
    }
    if (level >= 6) {
      if (!ns.nextCloudAt) ns.nextCloudAt = now + 10;
      if (now >= ns.nextCloudAt) {
        if (targetingPlayer) {
          internals.player.towerSlowUntil = now + 6;
          internals.player.towerSlowMult = 0.75;
        } else {
          const tower = pickTower(state, targetRoomId);
          if (tower) tower.disabledUntil = Math.max(tower.disabledUntil || 0, now + 2.0);
        }
        ns.nextCloudAt = now + 18;
      }
    }
    if (level >= 9 && targetRoomId) {
      if (!ns.nextToxicFogAt) ns.nextToxicFogAt = now + 11;
      if (now >= ns.nextToxicFogAt) {
        ns.dots.push({ kind: 'toxic', roomId: targetRoomId, dps: nightmare.damage * 0.35, until: now + 10 });
        ns.nextToxicFogAt = now + 20;
      }
    }
    if (level >= 12 && targetingPlayer) {
      if (!ns.nextChokeAt) ns.nextChokeAt = now + 12;
      if (now >= ns.nextChokeAt) {
        internals.player.dreamMultUntil = now + 6;
        internals.player.dreamMult = 0.55;
        ns.nextChokeAt = now + 22;
      }
    }
  }

  // 甲醛标本：召唤标本虫与固定减速
  if (def.id === 'formaldehyde' && level >= 3) {
    if (!ns.nextSummonAt) ns.nextSummonAt = now + 6;
    if (now >= ns.nextSummonAt) {
      const count = level >= 14 ? 3 : 2;
      const bonus = level >= 14 ? 1.4 : 1;
      for (let i = 0; i < count; i += 1) {
        spawnMinion(state, 'specimen', nightmare.targetRoomId, { bonus, parentNightmare: nightmare });
      }
      ns.nextSummonAt = now + (level >= 14 ? 8 : 14);
    }
  }
  if (def.id === 'formaldehyde' && level >= 9) {
    if (!ns.nextFixAt) ns.nextFixAt = now + 8;
    if (now >= ns.nextFixAt) {
      const tower = pickTower(state, targetRoomId);
      if (tower) {
        if (targetingPlayer) {
          const towerInternals = towerState(state, tower.id);
          towerInternals.speedDebuffUntil = now + 6;
          towerInternals.speedDebuffPct = 0.4;
          pushEvent(state, `${getBuildingLabel(tower)} 被标本固定，攻速下降。`, 'warning');
        } else {
          tower.disabledUntil = Math.max(tower.disabledUntil || 0, now + 2.2);
        }
      }
      ns.nextFixAt = now + 16;
    }
  }

  // 汞形怪：滴雨召唤
  if (def.id === 'mercury' && level >= 9) {
    if (!ns.nextRainAt) ns.nextRainAt = now + 10;
    if (now >= ns.nextRainAt) {
      const bonus = level >= 14 ? 1.5 : 1;
      for (let i = 0; i < 2; i += 1) {
        spawnMinion(state, 'droplet', nightmare.targetRoomId, { bonus, parentNightmare: nightmare });
      }
      ns.nextRainAt = now + 16;
    }
  }

  // 一氧化碳：潜行与窒息减产
  if (def.id === 'carbon_monoxide' && level >= 3) {
    if (nightmare.statuses.stealthUntil <= now && now >= ns.nextStealthAt) {
      nightmare.statuses.stealthUntil = now + (level >= 14 ? 9 : 6);
      ns.nextStealthAt = now + 12;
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
  if (def.id === 'carbon_monoxide' && level >= 6 && targetingPlayer) {
    if (!ns.nextIncomeCutAt) ns.nextIncomeCutAt = now + 9;
    if (now >= ns.nextIncomeCutAt) {
      internals.player.dreamMultUntil = now + 6;
      internals.player.dreamMult = 0.65;
      ns.nextIncomeCutAt = now + 18;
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
  const slowCap = nightmare.state === 'retreat' ? 0.45 : 0.8;
  const minRate = nightmare.state === 'retreat' ? 0.55 : 0.2;
  return Math.max(minRate, 1 - Math.min(slowCap, slow));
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
      if (!ns.retreatNode) ns.retreatNode = pickRetreatHealNode(state, nightmare);
      const healPos = ns.retreatNode?.spawn || getNearestHealNode(nightmare.pos).spawn;
      const moveTimeout = CONFIG.nightmare.retreatMoveTimeout ?? 12;
      if ((ns.retreatPhase || 'move') === 'move') {
        ns.retreatMoveElapsed = (ns.retreatMoveElapsed || 0) + dt;
        const rate = getNightmareMoveRate(state, nightmare, ns);
        if (Math.hypot(nightmare.pos.x - healPos.x, nightmare.pos.y - healPos.y) > 0.8 && rate > 0) {
          if (!Array.isArray(nightmare.path) || nightmare.path.length === 0 || state.now >= ns.repathAt) {
            const path = findPath(state, nightmare.pos, healPos, {
              role: 'nightmare',
              allowUnwalkableStart: true,
            });
            nightmare.path = path ? path.slice(1) : [];
            ns.repathAt = state.now + CONFIG.nightmare.repathInterval;
          }
          moveEntityAlongPath(state, nightmare, (nightmare.moveSpeed || CONFIG.nightmare.moveSpeed) * 1.2 * rate, dt);
        }
        if (Math.hypot(nightmare.pos.x - healPos.x, nightmare.pos.y - healPos.y) <= 0.8 || ns.retreatMoveElapsed >= moveTimeout) {
          ns.retreatPhase = 'recover';
          ns.retreatRecoverElapsed = 0;
        }
      } else {
        ns.retreatRecoverElapsed = (ns.retreatRecoverElapsed || 0) + dt;
        healPercent(state, nightmare, CONFIG.nightmare.healPerSecondPct, dt);
        const targetHp = nightmare.maxHp * (CONFIG.nightmare.retreatHealTargetPct ?? 0.80);
        if (nightmare.hp >= targetHp || ns.retreatRecoverElapsed >= (CONFIG.nightmare.retreatDuration || 9)) {
          ns.retreatPhase = null;
          ns.retreatNode = null;
          ns.nextRetreatAt = state.now + (CONFIG.nightmare.retreatCooldown ?? 42);
          nightmare.state = state.player.inBed ? 'move' : 'chase';
          nightmare.path = [];
          ns.repathAt = 0;
          nightmare.attackTimer = Math.max(0.4, nightmare.attackInterval * 0.6);
          ns.nextSwitchAt = state.now + getSwitchInterval(state, nightmare);
          pushEvent(state, `${def.name} 在回血点舔好伤口，重返走廊。`, 'attack');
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
      if (ns.attackSlowUntil > state.now) {
        rate *= 1 - Math.min(0.4, ns.attackSlowPct || 0);
      }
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
      const doorRatio = getTargetDoorRatio(state, nightmare.targetRoomId);
      if (doorRatio > 0 && doorRatio <= 0.50) {
        ns.nextSwitchAt = state.now + 12;
      } else {
        switchTarget(state, nightmare, ns);
      }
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
    ? Math.max(3, Math.round(parent.damage * (kind === 'droplet' ? 0.28 : 0.28) * bonus * 10) / 10)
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

function pickTower(state, roomId) {
  const towers = getRoomBuildings(state, roomId).filter(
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
  const targetRoomId = nightmare.targetRoomId;
  const targetingPlayer = !targetRoomId || targetRoomId === state.player?.roomId;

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
      const tower = pickTower(state, targetRoomId);
      if (tower) {
        tower.disabledUntil = now + 2.8;
        if (targetingPlayer) pushEvent(state, `${getBuildingLabel(tower)} 被共振干扰停机 2.8 秒。`, 'warning');
      }
      break;
    }
    case 'disable_tower_wide': {
      for (let i = 0; i < 2; i += 1) {
        const tower = pickTower(state, targetRoomId);
        if (tower) tower.disabledUntil = now + 2.8;
      }
      break;
    }
    case 'final_disable': {
      for (const building of getRoomBuildings(state, targetRoomId)) {
        if (isTowerBuilding(building) && (building.immuneUntil || 0) <= now) {
          building.disabledUntil = now + 3.2;
        }
      }
      break;
    }
    case 'shield': {
      ns.shieldUntil = now + 5;
      ns.shieldPct = 0.35;
      nightmare.statuses.shieldUntil = ns.shieldUntil;
      break;
    }
    case 'corridor_storm': {
      ns.dots.push({ kind: 'storm', roomId: targetRoomId, dps: nightmare.damage * 0.60, until: now + 8 });
      break;
    }
    case 'burn_door': {
      ns.dots.push({ kind: 'burn', roomId: targetRoomId, dps: nightmare.damage * 0.50, until: now + 6 });
      break;
    }
    case 'fire_wall': {
      ns.dots.push({ kind: 'fire', roomId: targetRoomId, dps: nightmare.damage * 0.40, until: now + 6 });
      break;
    }
    case 'explosion': {
      const targetMaxHp = targetRoomId === state.player?.roomId
        ? (state.player?.doorMaxHp || 200)
        : (state.rooms?.[targetRoomId]?.doorMaxHp || 200);
      ns.pendingExplosion = { at: now + 2, damage: Math.min(nightmare.damage * 3.2, targetMaxHp * 0.30) };
      break;
    }
    case 'acid_mist': {
      if (targetRoomId) {
        ns.dots.push({ kind: 'mist', roomId: targetRoomId, dps: nightmare.damage * 0.28, until: now + 6 });
      }
      break;
    }
    case 'corrosion_cloud': {
      internals.player.towerSlowUntil = now + 6;
      internals.player.towerSlowMult = 0.75;
      break;
    }
    case 'toxic_fog': {
      ns.dots.push({ kind: 'toxic', roomId: targetRoomId, dps: nightmare.damage * 0.35, until: now + 10 });
      break;
    }
    case 'choke': {
      internals.player.dreamMultUntil = now + 6;
      internals.player.dreamMult = 0.55;
      break;
    }
    case 'stealth':
    case 'final_stealth': {
      nightmare.statuses.stealthUntil = now + (skill.kind === 'final_stealth' ? 9 : 6);
      ns.nextStealthAt = now + 12;
      break;
    }
    case 'income_cut': {
      internals.player.dreamMultUntil = now + 6;
      internals.player.dreamMult = 0.65;
      break;
    }
    case 'summon': {
      const bonus = state.pressure.level >= 14 ? 1.4 : 1;
      for (let i = 0; i < 2; i += 1) spawnMinion(state, 'specimen', targetRoomId, { bonus, parentNightmare: nightmare });
      break;
    }
    case 'droplet_rain': {
      for (let i = 0; i < 2; i += 1) spawnMinion(state, 'droplet', targetRoomId, { parentNightmare: nightmare });
      break;
    }
    case 'fix': {
      const tower = pickTower(state, targetRoomId);
      if (tower) {
        const towerInternals = towerState(state, tower.id);
        towerInternals.speedDebuffUntil = now + 6;
        towerInternals.speedDebuffPct = 0.4;
        if (targetingPlayer) pushEvent(state, `${getBuildingLabel(tower)} 被标本固定，攻速下降。`, 'warning');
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
  const difficulty = getRunDifficultyProfile(state);
  if (!internals.mainSpawned) return true;
  if (difficulty.secondary && !internals.secondarySpawned) return true;
  return false;
}

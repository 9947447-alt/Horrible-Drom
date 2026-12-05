// 伤害与门体结算：统一处理伤害类型倍率、减伤、压力经验与统计。

import {
  CONFIG,
  DAMAGE_TYPES,
  WEAKNESS_MULT,
  RESIST_MULT,
  getNightmare,
  getDeviceStats,
} from '../content/index.js';
import { getInternals, monsterState, roommateState } from './internals.js';
import { pushEvent, pushFx } from './fx.js';
import { doorInfo, doorPoint, getTargetWorldPos, tileDistance } from './geometry.js';
import { syncRoomDoor } from './economy.js';
import { addPressureXp } from './pressure.js';
import { hasReaction } from './reactions.js';
import { getRoom } from '../content/index.js';

/**
 * 伤害类型倍率：弱点 1.5×，抗性 0.5×。
 * 第一个参数既接受梦魇对象，也接受梦魇类型 id（便于 UI 展示弱点图标）。
 */
export function getDamageMultiplier(nightmare, damageType) {
  const def = getNightmare(typeof nightmare === 'string' ? nightmare : nightmare && nightmare.type);
  if (!def) return 1;
  if ((def.weaknesses || []).includes(damageType)) return WEAKNESS_MULT;
  if ((def.resistances || []).includes(damageType)) return RESIST_MULT;
  return 1;
}

function killNightmare(state, nightmare) {
  nightmare.state = 'dead';
  state.stats.kills += 1;
  const def = getNightmare(nightmare.type);
  pushEvent(state, `${def.name} 被滴定干净了。`, 'ghost_hit');
  pushFx(state, {
    kind: 'skill',
    space: 'screen',
    x: 0,
    y: 0,
    text: `${def.short} 消散`,
    color: def.accent,
    ttl: 2,
  });
}

/**
 * 对梦魇造成伤害。opts.silent 用于设备/舍友的持续伤害（不刷飘字）。
 * 返回实际造成的伤害（已含类型倍率与减伤）。
 */
export function applyDamageToNightmare(state, nightmare, amount, damageType = 'physical', opts = {}) {
  if (!nightmare || nightmare.state === 'dead') return 0;
  const raw = Number(amount);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  const ns = monsterState(state, nightmare.id);
  let damage = raw * getDamageMultiplier(nightmare, damageType);
  if (ns.sunderUntil > state.now) damage *= 1 + ns.sunderPct;
  if (ns.shieldUntil > state.now) damage *= 1 - ns.shieldPct;
  if (damageType === 'physical' && ns.physicalResistUntil > state.now) damage *= 0.7;
  nightmare.hp = Math.max(0, nightmare.hp - damage);
  state.stats.damageDealt += damage;
  if (!opts.silent) {
    const type = DAMAGE_TYPES[damageType] || DAMAGE_TYPES.physical;
    const bossIndex = Math.max(0, (state.activeNightmares || []).indexOf(nightmare));
    pushFx(state, {
      kind: 'damage',
      space: 'boss',
      x: 0,
      y: bossIndex,
      text: `${Math.max(1, Math.round(damage))}`,
      color: type.color,
      ttl: 0.65,
    });
  }
  if (nightmare.hp <= 0) killNightmare(state, nightmare);
  return damage;
}

export function applyDamageToMinion(state, minion, amount, opts = {}) {
  if (!minion || !minion.alive) return 0;
  const raw = Number(amount);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  minion.hp = Math.max(0, minion.hp - raw);
  state.stats.damageDealt += raw;
  if (!opts.silent) {
    const isPlayerDoor = minion.targetRoomId && minion.targetRoomId === state.player?.roomId;
    const wp = isPlayerDoor ? null : getTargetWorldPos(minion);
    pushFx(state, {
      kind: 'damage',
      space: isPlayerDoor ? 'door' : 'world',
      x: wp ? wp.x : 0,
      y: wp ? wp.y : 0,
      text: `${Math.max(1, Math.round(raw))}`,
      color: '#d9c9ad',
      ttl: 0.6,
    });
  }
  if (minion.hp <= 0) {
    minion.alive = false;
    addPressureXp(state, CONFIG.nightmare.xpPerMinion);
  }
  return raw;
}

// 靠近门的中和池 + “中和屏障” + “电解自愈甲”反应链提供的总减伤（上限 55%）。
export function getDoorDamageReduction(state) {
  if (!state || !state.player || !state.player.inBed || !state.roomId) return 0;
  const point = doorPoint(state);
  if (!point) return 0;
  let reduction = 0;
  for (const building of state.buildings) {
    if (building.type !== 'neutralizer' || building.disabledUntil > state.now) continue;
    const stats = getDeviceStats('neutralizer', building.level);
    if (tileDistance(building.tile, point) <= stats.range + 1e-9) {
      reduction += stats.doorDamageReduction || 0;
    }
  }
  if (hasReaction(state, 'neutralization_barrier')) reduction += 0.12;
  if (hasReaction(state, 'electrolytic_armor')) reduction += 0.10;
  return Math.min(0.55, reduction);
}

function applyThornsReflect(state, roomId, buildings, rawDamage, attacker, silent) {
  if (!attacker || attacker.state === 'dead' || !Array.isArray(buildings) || !buildings.length) return;
  const point = doorInfo(getRoom(roomId)).point;
  let reflectDamage = 0;
  for (const b of buildings) {
    if (!b || b.type !== 'thorns_grid' || b.disabledUntil > state.now) continue;
    const stats = getDeviceStats('thorns_grid', b.level);
    if (tileDistance(b.tile, point) <= (Number(stats?.range) || 0) + 1e-9) {
      reflectDamage += rawDamage * (stats.reflectPct || 0) + (stats.flatReflect || 0);
    }
  }
  if (reflectDamage > 0) {
    applyDamageToNightmare(state, attacker, reflectDamage, 'electric', { silent });
  }
}

/**
 * 伤害某一扇门（玩家或 AI 舍友）。
 * opts: { roomId, nightmare, kind: 'attack'|'dot'|'skill'|'minion' }
 */
export function damageDoor(state, amount, opts = {}) {
  const raw = Number(amount);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  const roomId = opts.roomId || state.player.roomId;
  const isPlayer = roomId === state.player.roomId;
  let damage = raw;

  if (isPlayer) {
    if (opts.kind && opts.kind !== 'attack' && opts.kind !== 'minion') {
      const internals = getInternals(state);
      if (internals.player.purifyUntil > state.now) damage *= 0.5;
    }
    if (opts.nightmare && opts.nightmare.type === 'formaldehyde' && state.pressure.level >= 12) {
      // 甲醛 Lv12「浸泡」：门受到的伤害增加
      damage *= 1.2;
    }
    damage = Math.max(0, damage * (1 - getDoorDamageReduction(state)));
    state.player.doorHp = Math.max(0, state.player.doorHp - damage);
    syncRoomDoor(state, roomId, state.player.doorHp, state.player.doorMaxHp);
    if (damage >= 1) {
      pushEvent(state, `气密门受到 ${Math.round(damage)} 点伤害。`, 'door_hit');
      pushFx(state, {
        kind: 'damage',
        space: 'door',
        x: 0,
        y: 0,
        text: `-${Math.round(damage)}`,
        color: '#ff6b57',
        ttl: 0.7,
      });
    }
    if ((opts.kind === 'attack' || opts.kind === 'minion') && opts.nightmare) {
      applyThornsReflect(state, roomId, state.buildings, raw, opts.nightmare, false);
    }
  } else {
    const roommate = state.roommates.find((rm) => rm.roomId === roomId && rm.alive);
    if (!roommate) return 0;
    if (opts.kind && opts.kind !== 'attack' && opts.kind !== 'minion') {
      if (roommateState(state, roommate.id).purifyUntil > state.now) damage *= 0.5;
    }
    if (opts.nightmare && opts.nightmare.type === 'formaldehyde' && state.pressure.level >= 12) {
      damage *= 1.2;
    }
    let reduction = 0;
    if (Array.isArray(roommate.buildings) && roommate.buildings.length > 0) {
      const rmDoor = doorInfo(getRoom(roomId)).point;
      let hasBot = false;
      let hasThorns = false;
      for (const b of roommate.buildings) {
        if (!b || b.disabledUntil > state.now) continue;
        if (b.type === 'repair_bot') hasBot = true;
        if (b.type === 'thorns_grid') hasThorns = true;
        if (b.type !== 'neutralizer') continue;
        const stats = getDeviceStats('neutralizer', b.level);
        if (tileDistance(b.tile, rmDoor) <= (Number(stats?.range) || 0) + 1e-9) {
          reduction += stats.doorDamageReduction || 0;
        }
      }
      if (hasBot && hasThorns) reduction += 0.1;
      reduction = Math.min(0.55, reduction);
    }
    damage = Math.max(0, damage * (1 - reduction));
    roommate.doorHp = Math.max(0, roommate.doorHp - damage);
    syncRoomDoor(state, roomId, roommate.doorHp, roommate.maxDoorHp);
    if ((opts.kind === 'attack' || opts.kind === 'minion') && opts.nightmare) {
      applyThornsReflect(state, roomId, roommate.buildings, raw, opts.nightmare, true);
    }
  }

  addPressureXp(
    state,
    damage * CONFIG.nightmare.xpPerDoorDamage * (isPlayer ? 1 : CONFIG.nightmare.roommateAggroWeight),
  );
  return damage;
}

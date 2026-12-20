// 伤害与门体结算：伤害倍率、低温脆断、增压泵反震、高利贷易伤、百分比压力经验。

import {
  CONFIG,
  DAMAGE_TYPES,
  WEAKNESS_MULT,
  RESIST_MULT,
  getNightmare,
  getDeviceStats,
  getSpecialFacilityStats,
  getRoom,
} from '../content/index.js';
import { getInternals, monsterState, roommateState } from './internals.js';
import { pushEvent, pushFx } from './fx.js';
import { doorInfo, doorPoint, getTargetWorldPos, tileDistance } from './geometry.js';
import { syncRoomDoor } from './economy.js';
import { addPressureXp } from './pressure.js';
import { hasReaction } from './reactions.js';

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

export function applyDamageToNightmare(state, nightmare, amount, damageType = 'physical', opts = {}) {
  if (!nightmare || nightmare.state === 'dead') return 0;
  const raw = Number(amount);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  const ns = monsterState(state, nightmare.id);
  let damage = opts.ignoreResistAndShield
    ? raw * (Number(opts.fixedTypeMult) || 1)
    : raw * getDamageMultiplier(nightmare, damageType);

  if (ns.sunderUntil > state.now) damage *= 1 + ns.sunderPct;
  if (!opts.ignoreResistAndShield) {
    if (ns.shieldUntil > state.now) damage *= 1 - ns.shieldPct;
    if (damageType === 'physical' && ns.physicalResistUntil > state.now) damage *= 0.7;
    if (nightmare.state === 'retreat' && !opts.ignoreRetreatDR) damage *= 0.75;
  }
  // 绝对零度超流塔：残血 ≤ 22% 低温脆断全源增伤
  if (ns.brittleUntil > state.now && nightmare.maxHp > 0 && nightmare.hp / nightmare.maxHp <= 0.22) {
    damage *= 1 + (ns.brittleBonus || 0.35);
  }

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

function applyThornsReflect(state, roomId, buildings, rawDamage, attacker, silent, damageScale = 1) {
  if (!attacker || attacker.state === 'dead' || !Array.isArray(buildings) || !buildings.length) return;
  const point = doorInfo(getRoom(roomId)).point;
  let reflectDamage = 0;
  for (const b of buildings) {
    if (!b || b.type !== 'thorns_grid' || b.disabledUntil > state.now) continue;
    const stats = getDeviceStats('thorns_grid', b.level);
    if (tileDistance(b.tile, point) <= (Number(stats?.range) || 0) + 1e-9) {
      reflectDamage += (rawDamage * (stats.reflectPct || 0) + (stats.flatReflect || 0)) * damageScale;
    }
  }
  if (reflectDamage > 0) {
    applyDamageToNightmare(state, attacker, reflectDamage, 'electric', { silent });
  }
}

function getRoomVulnMult(state, buildings) {
  if (!Array.isArray(buildings)) return 1;
  let mult = 1;
  for (const b of buildings) {
    if (!b || b.type !== 'dream_loan_terminal' || b.disabledUntil > state.now) continue;
    const stats = getSpecialFacilityStats('dream_loan_terminal', b.level || 1);
    mult *= stats?.doorVulnMult || 1.15;
  }
  return mult;
}

function maybeTriggerPumpSurge(state, buildings, holderState, doorHp, doorMaxHp, attacker, silent) {
  if (!(doorHp > 0 && doorMaxHp > 0 && doorHp / doorMaxHp < 0.30)) return 0;
  if (state.now < (holderState.pumpCooldownUntil || 0)) return 0;
  let bestStats = null;
  for (const b of buildings || []) {
    if (!b || b.type !== 'titanium_seal_pump' || b.disabledUntil > state.now) continue;
    const s = getSpecialFacilityStats('titanium_seal_pump', b.level || 1);
    if (!bestStats || s.level > bestStats.level) bestStats = s;
  }
  if (!bestStats) return 0;
  holderState.pumpCooldownUntil = state.now + (bestStats.surgeCooldown || 35);
  const heal = Math.round(doorMaxHp * (bestStats.surgeHealPct || 0.18));
  if (attacker && attacker.state !== 'dead') {
    attacker.statuses.stunUntil = Math.max(attacker.statuses.stunUntil || 0, state.now + (bestStats.surgeStun || 2.0));
  }
  if (!silent) {
    pushEvent(state, `钛合金气密增压泵高压反震：震晕梦魇并瞬回 ${heal} 门血！`, 'shower');
    pushFx(state, { kind: 'text', space: 'door', x: 0, y: 0, text: '高压反震', color: '#8fe6c4', ttl: 1.4 });
  }
  return heal;
}

export function damageDoor(state, amount, opts = {}) {
  const raw = Number(amount);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  const roomId = opts.roomId || state.player.roomId;
  const isPlayer = roomId === state.player.roomId;
  let damage = raw;
  if (opts.nightmare && opts.nightmare.id) {
    const ns = monsterState(state, opts.nightmare.id);
    if (ns.weakenUntil > state.now && ns.weakenPct > 0) {
      damage *= 1 - Math.min(0.45, ns.weakenPct);
    }
  }
  let targetMaxHp = state.player?.doorMaxHp || 200;
  let hpBefore = 0;

  if (isPlayer) {
    const internals = getInternals(state);
    if (opts.kind && opts.kind !== 'attack' && opts.kind !== 'minion' && opts.kind !== 'backfire') {
      if (internals.player.purifyUntil > state.now) damage *= 0.5;
    }
    if (opts.nightmare && opts.nightmare.type === 'formaldehyde' && state.pressure.level >= 12) {
      damage *= 1.25;
    }
    damage *= getRoomVulnMult(state, state.buildings);
    if (opts.kind !== 'backfire') {
      damage = Math.max(0, damage * (1 - getDoorDamageReduction(state)));
    }
    targetMaxHp = state.player.doorMaxHp || 200;
    hpBefore = Math.max(0, state.player.doorHp || 0);
    state.player.doorHp = Math.max(0, state.player.doorHp - damage);
    internals.player.lastDoorHitAt = state.now;
    const surgeHeal = maybeTriggerPumpSurge(
      state, state.buildings, internals.player, state.player.doorHp, targetMaxHp, opts.nightmare, false,
    );
    if (surgeHeal > 0) {
      state.player.doorHp = Math.min(targetMaxHp, state.player.doorHp + surgeHeal);
    }
    syncRoomDoor(state, roomId, state.player.doorHp, targetMaxHp);
    if (damage >= 1 && opts.kind !== 'backfire') {
      pushEvent(state, `气密门受到 ${Math.round(damage)} 点伤害。`, 'door_hit');
      pushFx(state, { kind: 'damage', space: 'door', x: 0, y: 0, text: `-${Math.round(damage)}`, color: '#ff6b57', ttl: 0.7 });
    }
    if (!opts.skipThorns && (opts.kind === 'attack' || opts.kind === 'minion') && opts.nightmare) {
      applyThornsReflect(state, roomId, state.buildings, raw, opts.nightmare, false);
    }
  } else {
    const roommate = state.roommates.find((rm) => rm.roomId === roomId && rm.alive);
    if (!roommate) return 0;
    const rs = roommateState(state, roommate.id);
    if (opts.kind && opts.kind !== 'attack' && opts.kind !== 'minion' && opts.kind !== 'backfire') {
      if (rs.purifyUntil > state.now) damage *= 0.5;
    }
    if (opts.nightmare && opts.nightmare.type === 'formaldehyde' && state.pressure.level >= 12) {
      damage *= 1.25;
    }
    damage *= getRoomVulnMult(state, roommate.buildings);
    let reduction = 0;
    if (opts.kind !== 'backfire' && Array.isArray(roommate.buildings) && roommate.buildings.length > 0) {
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
    targetMaxHp = roommate.maxDoorHp || 200;
    hpBefore = Math.max(0, roommate.doorHp || 0);
    roommate.doorHp = Math.max(0, roommate.doorHp - damage);
    rs.lastDoorHitAt = state.now;
    const surgeHeal = maybeTriggerPumpSurge(
      state, roommate.buildings, rs, roommate.doorHp, targetMaxHp, opts.nightmare, true,
    );
    if (surgeHeal > 0) {
      roommate.doorHp = Math.min(targetMaxHp, roommate.doorHp + surgeHeal);
    }
    syncRoomDoor(state, roomId, roommate.doorHp, targetMaxHp);
    if (!opts.skipThorns && (opts.kind === 'attack' || opts.kind === 'minion') && opts.nightmare) {
      applyThornsReflect(state, roomId, roommate.buildings, raw, opts.nightmare, true, CONFIG.roommates.damageMult || 1);
    }
  }

  if (!opts.skipXp) {
    // 溢出门外伤不计入压力经验，避免 Lv14 击打低级门触发无限狂暴滚雪球
    const xpDamage = Math.min(damage, hpBefore);
    addPressureXp(
      state,
      (xpDamage / Math.max(1, targetMaxHp)) *
        (CONFIG.nightmare.xpPerFullDoor || 55) *
        (isPlayer ? 1 : CONFIG.nightmare.roommateAggroWeight),
    );
  }
  return damage;
}

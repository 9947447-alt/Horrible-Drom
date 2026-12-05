// 功能设备：冷凝器、通风柜、中和池、纳米焊门臂、震荡干扰塔等（玩家与 AI 舍友共用）。

import { CONFIG, getBuildingStats, getDeviceStats, getRoom } from '../content/index.js';
import { getInternals, monsterState } from './internals.js';
import {
  doorInfo,
  doorPoint,
  getTargetWorldPos,
  inRadius,
  isPointInTowerRange,
  localToWorld,
} from './geometry.js';
import { applyDamageToMinion, applyDamageToNightmare } from './damage.js';
import { pushFx } from './fx.js';
import { hasReaction } from './reactions.js';

// 冷凝器 + 低温凝析对玩家门口梦魇的总减速（取最强值，不叠加）。
export function getPlayerDoorSlow(state) {
  if (!state || !state.player || !state.player.inBed || !state.roomId) return 0;
  const point = doorPoint(state);
  if (!point) return 0;
  const bonus = hasReaction(state, 'low_temp_condensation') ? 0.12 : 0;
  let slow = 0;
  for (const building of state.buildings) {
    if (building.type !== 'condenser' || building.disabledUntil > state.now) continue;
    const stats = getDeviceStats('condenser', building.level);
    if (!inRadius(building, stats.range, point)) continue;
    slow = Math.max(slow, (stats.slowPct || 0) + bonus);
  }
  return Math.min(0.75, slow);
}

// 通风柜对玩家威胁的削减（降低梦魇切换目标时选中玩家的权重）。
export function getVentThreatReduction(state) {
  if (!state || !state.player || !state.player.inBed || !state.roomId) return 0;
  const point = doorPoint(state);
  if (!point) return 0;
  let reduction = 0;
  for (const building of state.buildings) {
    if (building.type !== 'vent' || building.disabledUntil > state.now) continue;
    const stats = getDeviceStats('vent', building.level);
    if (!inRadius(building, stats.revealRange, point)) continue;
    reduction = Math.max(reduction, stats.threatReduction || 0);
  }
  return reduction;
}

/**
 * 推进指定房间的全部功能设备效果（玩家房间与 AI 宿舍共用）。
 */
export function tickRoomDevices(state, roomId, buildings, options = {}, dt = 0) {
  if (!state || !roomId || !Array.isArray(buildings) || !buildings.length) return;
  const room = getRoom(roomId);
  if (!room) return;
  const point = doorInfo(room).point;
  if (!point) return;

  const reactionIds = options.reactionIds || new Set();
  const barrier = reactionIds.has('neutralization_barrier');
  const condensation = reactionIds.has('low_temp_condensation');
  const electrolytic = reactionIds.has('electrolytic_armor');
  const overclock = reactionIds.has('overclock_lens');
  const timers = options.deviceTimers || getInternals(state).deviceTimers;
  const silent = Boolean(options.silent);
  const healDoor = typeof options.healDoor === 'function' ? options.healDoor : () => {};
  const getDoorMaxHp = typeof options.getDoorMaxHp === 'function' ? options.getDoorMaxHp : () => 0;

  for (const building of buildings) {
    if (!building || building.disabledUntil > state.now) continue;
    const stats = getBuildingStats(building);
    if (!stats) continue;

    switch (building.type) {
      case 'condenser': {
        if (!inRadius(building, stats.range, point)) break;
        const damage = (stats.coldDps || 0) * dt;
        if (damage <= 0) break;
        for (const nightmare of state.activeNightmares) {
          if (nightmare.state !== 'attack' || nightmare.targetRoomId !== roomId) continue;
          applyDamageToNightmare(state, nightmare, damage, 'cold', { silent: true });
        }
        break;
      }
      case 'vent': {
        const revealRange = condensation ? (stats.revealRange || 0) + 0.6 : stats.revealRange || 0;
        if (!inRadius(building, revealRange, point)) break;
        for (const nightmare of state.activeNightmares) {
          if (nightmare.state !== 'attack' || nightmare.targetRoomId !== roomId) continue;
          nightmare.revealUntil = Math.max(nightmare.revealUntil || 0, state.now + 2.5);
          const damage = (stats.windDps || 0) * dt;
          if (damage > 0) applyDamageToNightmare(state, nightmare, damage, 'wind', { silent: true });
        }
        break;
      }
      case 'neutralizer': {
        if (!inRadius(building, stats.range, point)) break;
        const regen = (stats.repairPerSec || 0) + (barrier ? 2 : 0);
        healDoor(regen * dt);
        for (const nightmare of state.activeNightmares) {
          const ns = monsterState(state, nightmare.id);
          if (!Array.isArray(ns.dots) || ns.dots.length === 0) continue;
          ns.dots = ns.dots.filter((dot) => dot.roomId !== roomId || dot.kind !== 'corrosion');
        }
        break;
      }
      case 'repair_bot': {
        if (!inRadius(building, stats.range, point)) break;
        const maxHp = Math.max(0, Number(getDoorMaxHp()) || 0);
        const pct = (stats.repairPctPerSec || 0) * (electrolytic ? 1.3 : 1);
        if (maxHp > 0 && pct > 0) {
          healDoor(maxHp * pct * dt);
        }
        break;
      }
      case 'emp_beacon': {
        const interval = Math.max(1.5, (stats.pulseInterval || 8) * (overclock ? 0.8 : 1));
        const prev = timers.has(building.id) ? timers.get(building.id) : 1.0;
        const next = prev - dt;
        if (next > 0) {
          timers.set(building.id, next);
          break;
        }
        const range = (stats.range || 4.5) + (overclock ? 1.2 : 0);
        const hitNightmares = [];
        for (const nightmare of state.activeNightmares) {
          if (!nightmare || nightmare.state === 'dead') continue;
          const isOwnDoorAttack = nightmare.state === 'attack' && nightmare.targetRoomId === roomId;
          const inHit = isPointInTowerRange(roomId, building.tile, range, getTargetWorldPos(nightmare), {
            isOwnDoorAttack,
            targetRadius: CONFIG.boarding.nightmareCollisionRadius,
          });
          if (inHit) hitNightmares.push(nightmare);
        }
        const hitMinions = [];
        for (const minion of state.minions) {
          if (!minion || !minion.alive) continue;
          const inHit = isPointInTowerRange(roomId, building.tile, range, getTargetWorldPos(minion), {
            isOwnDoorAttack: minion.targetRoomId === roomId,
            targetRadius: CONFIG.boarding.nightmareCollisionRadius,
          });
          if (inHit) hitMinions.push(minion);
        }
        if (hitNightmares.length === 0 && hitMinions.length === 0) {
          timers.set(building.id, 0);
          break;
        }
        timers.set(building.id, interval);
        for (const n of hitNightmares) {
          applyDamageToNightmare(state, n, stats.pulseDamage || 24, 'electric', { silent });
          if (n.state !== 'dead') {
            n.statuses.stunUntil = Math.max(n.statuses.stunUntil || 0, state.now + (stats.stunDuration || 0.9));
            n.revealUntil = Math.max(n.revealUntil || 0, state.now + 3);
            const ns = monsterState(state, n.id);
            if (ns.pendingExplosion) ns.pendingExplosion = null;
          }
        }
        for (const m of hitMinions) {
          applyDamageToMinion(state, m, (stats.pulseDamage || 24) * 1.2, { silent });
        }
        if (!silent) {
          const wp = localToWorld(roomId, building.tile);
          pushFx(state, {
            kind: 'reaction',
            space: 'world',
            x: wp.x,
            y: wp.y,
            text: '震荡脉冲',
            color: '#8cb4ff',
            ttl: 1.0,
          });
        }
        break;
      }
      default:
        break;
    }
  }
}

export function tickDevices(state, dt) {
  if (!state || !state.player || !state.player.inBed || !state.roomId || !state.buildings.length) return;
  const internals = getInternals(state);
  tickRoomDevices(
    state,
    state.player.roomId,
    state.buildings,
    {
      reactionIds: internals.reactionIds,
      deviceTimers: internals.deviceTimers,
      silent: false,
      getDoorMaxHp: () => state.player.doorMaxHp,
      healDoor: (amount) => {
        if (amount > 0) {
          state.player.doorHp = Math.min(state.player.doorMaxHp, state.player.doorHp + amount);
        }
      },
    },
    dt,
  );
}

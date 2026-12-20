// 功能设备与特殊设施运行（玩家与 AI 舍友共用同一套底层逻辑）。

import {
  CONFIG,
  getRunDifficultyProfile,
  getBuildingStats,
  getDeviceStats,
  getNightmare,
  getRoom,
  getSpecialFacilityStats,
} from '../content/index.js';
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
import { formatYieldAmount } from './economy.js';
import { pushEvent, pushFx } from './fx.js';
import { hasReaction } from './reactions.js';

// 冷凝器 + 低温凝析 + 绝对零度超流塔对玩家门口梦魇的总减速（取最强值，不叠加）。
export function getPlayerDoorSlow(state) {
  if (!state || !state.player || !state.player.inBed || !state.roomId) return 0;
  const point = doorPoint(state);
  if (!point) return 0;
  const bonus = hasReaction(state, 'low_temp_condensation') ? 0.12 : 0;
  let slow = 0;
  for (const building of state.buildings) {
    if (!building || building.disabledUntil > state.now) continue;
    if (building.type === 'condenser') {
      const stats = getDeviceStats('condenser', building.level);
      if (!inRadius(building, stats.range, point)) continue;
      slow = Math.max(slow, (stats.slowPct || 0) + bonus);
    } else if (building.type === 'absolute_zero_spire') {
      const stats = getSpecialFacilityStats('absolute_zero_spire', building.level);
      if (!stats || !inRadius(building, stats.range, point)) continue;
      slow = Math.max(slow, stats.slowPct || 0);
    }
  }
  return Math.min(0.75, slow);
}

// 全楼层「绝对零度超流塔」对移动中 / 逃跑中梦魇的极寒减速
export function getWorldChillSlow(state, nightmare) {
  if (!state || !nightmare || nightmare.state === 'dead') return 0;
  const targetPos = getTargetWorldPos(nightmare);
  let slow = 0;

  const checkBuildings = (roomId, buildings) => {
    if (!roomId || !Array.isArray(buildings)) return;
    for (const b of buildings) {
      if (!b || b.type !== 'absolute_zero_spire' || b.disabledUntil > state.now) continue;
      const stats = getSpecialFacilityStats('absolute_zero_spire', b.level);
      if (!stats) continue;
      const isOwnDoorAttack = nightmare.state === 'attack' && nightmare.targetRoomId === roomId;
      if (isPointInTowerRange(roomId, b.tile, stats.range || 5.5, targetPos, {
        isOwnDoorAttack,
        targetRadius: CONFIG.boarding.nightmareCollisionRadius,
      })) {
        slow = Math.max(slow, stats.slowPct || 0.4);
      }
    }
  };

  if (state.player?.inBed && state.player.roomId) {
    checkBuildings(state.player.roomId, state.buildings);
  }
  for (const rm of state.roommates || []) {
    if (!rm || !rm.alive || !rm.inBed || !rm.roomId) continue;
    checkBuildings(rm.roomId, rm.buildings);
  }
  return slow;
}

// 通风柜与黑市高利贷对房间威胁的影响（只作用玩家或单独计算）。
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
 * 推进指定房间的全部功能设备与特殊设施效果（玩家房间与 AI 宿舍共用）。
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
  const damageScale = Number.isFinite(Number(options.damageScale)) ? Math.max(0, Number(options.damageScale)) : 1;
  const healDoor = typeof options.healDoor === 'function' ? options.healDoor : () => {};
  const getDoorMaxHp = typeof options.getDoorMaxHp === 'function' ? options.getDoorMaxHp : () => 0;
  const getBedLevel = typeof options.getBedLevel === 'function' ? options.getBedLevel : () => 1;
  const getDream = typeof options.getDream === 'function' ? options.getDream : () => 0;
  const onDreamGain = typeof options.onDreamGain === 'function' ? options.onDreamGain : () => {};
  const onDreamLeak = typeof options.onDreamLeak === 'function' ? options.onDreamLeak : () => {};
  const onFreeBlindBox = typeof options.onFreeBlindBox === 'function' ? options.onFreeBlindBox : () => {};

  const diffEcon = getRunDifficultyProfile(state).economyMult || 1;
  const dailyEcon = state.dailyEffects?.economyMult || 1;

  for (const building of buildings) {
    if (!building || building.disabledUntil > state.now) continue;
    const stats = getBuildingStats(building);
    if (!stats) continue;

    switch (building.type) {
      case 'condenser': {
        if (!inRadius(building, stats.range, point)) break;
        const damage = (stats.coldDps || 0) * damageScale * dt;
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
          const damage = (stats.windDps || 0) * damageScale * dt;
          if (damage > 0) applyDamageToNightmare(state, nightmare, damage, 'wind', { silent: true });
        }
        break;
      }
      case 'neutralizer': {
        if (!inRadius(building, stats.range, point)) break;
        const maxHp = Math.max(0, Number(getDoorMaxHp()) || 0);
        const regen = (stats.repairPerSec || 0) + (barrier ? 2 : 0) + maxHp * (stats.repairPctPerSec || 0);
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
          applyDamageToNightmare(state, n, (stats.pulseDamage || 45) * damageScale, 'electric', { silent });
          if (n.state !== 'dead') {
            n.statuses.stunUntil = Math.max(n.statuses.stunUntil || 0, state.now + (stats.stunDuration || 1.0));
            n.revealUntil = Math.max(n.revealUntil || 0, state.now + 3);
            const ns = monsterState(state, n.id);
            if (ns.pendingExplosion) ns.pendingExplosion = null;
          }
        }
        for (const m of hitMinions) {
          applyDamageToMinion(state, m, (stats.pulseDamage || 45) * 1.2 * damageScale, { silent });
        }
        if (!silent) {
          const wp = localToWorld(roomId, building.tile);
          pushFx(state, { kind: 'reaction', space: 'world', x: wp.x, y: wp.y, text: '震荡脉冲', color: '#8cb4ff', ttl: 1.0 });
        }
        break;
      }
      case 'nmr_reactor': {
        const interval = stats.pulseInterval || 25;
        const prev = timers.has(building.id) ? timers.get(building.id) : interval;
        const next = prev - dt;
        if (next > 0) {
          timers.set(building.id, next);
          break;
        }
        timers.set(building.id, interval);
        const bedIncome = CONFIG.bed.income[getBedLevel()] || 4;
        const pulseDream = Math.round(bedIncome * (stats.pulseBedMult || 10) * diffEcon * dailyEcon);
        if (pulseDream > 0) {
          onDreamGain(pulseDream);
          if (!silent) {
            pushEvent(state, `核磁共振反应釜凝结脉冲：+${pulseDream} 梦能！`, 'coin');
            pushFx(state, {
              kind: 'yield',
              resource: 'dream',
              space: 'tile',
              x: building.tile.x,
              y: building.tile.y - 0.25,
              text: formatYieldAmount(pulseDream) || `+${pulseDream}`,
              color: '#ffd86b',
              ttl: 1.25,
            });
          }
        }
        break;
      }
      case 'absolute_zero_spire': {
        const range = stats.range || 5.5;
        const inRange = [];
        for (const n of state.activeNightmares) {
          if (!n || n.state === 'dead') continue;
          const isOwnDoorAttack = n.state === 'attack' && n.targetRoomId === roomId;
          if (isPointInTowerRange(roomId, building.tile, range, getTargetWorldPos(n), {
            isOwnDoorAttack,
            targetRadius: CONFIG.boarding.nightmareCollisionRadius,
          })) {
            inRange.push(n);
            const ns = monsterState(state, n.id);
            if ((stats.coldDps || 0) > 0) {
              applyDamageToNightmare(state, n, stats.coldDps * damageScale * dt, 'cold', { silent: true });
            }
            if (n.state !== 'dead' && n.maxHp > 0 && n.hp / n.maxHp <= (stats.brittleHpPct || 0.22)) {
              ns.brittleUntil = state.now + 1.5;
              ns.brittleBonus = Math.max(ns.brittleBonus || 0, stats.brittleBonus || 0.35);
            }
          }
        }
        const pInt = stats.pulseInterval || 6;
        const prev = timers.has(building.id) ? timers.get(building.id) : 1.5;
        const next = prev - dt;
        if (next > 0) {
          timers.set(building.id, next);
          break;
        }
        if (inRange.length === 0) {
          timers.set(building.id, 0);
          break;
        }
        timers.set(building.id, pInt);
        for (const n of inRange) {
          if (n.state === 'dead') continue;
          applyDamageToNightmare(state, n, (stats.coldDps || 25) * 1.5 * damageScale, 'cold', { silent });
          if (n.state !== 'dead') {
            n.statuses.stunUntil = Math.max(n.statuses.stunUntil || 0, state.now + (stats.freezeDuration || 1.8));
            n.revealUntil = Math.max(n.revealUntil || 0, state.now + 3);
            const ns = monsterState(state, n.id);
            if (ns.pendingExplosion) ns.pendingExplosion = null;
          }
        }
        if (!silent) {
          const wp = localToWorld(roomId, building.tile);
          pushFx(state, { kind: 'reaction', space: 'world', x: wp.x, y: wp.y, text: '绝对零度冰封', color: '#78f0ff', ttl: 1.2 });
        }
        break;
      }
      case 'kekule_prism': {
        const sInt = stats.shieldInterval || 15;
        const prev = timers.has(building.id) ? timers.get(building.id) : 0.4;
        const next = prev - dt;
        if (next > 0) {
          timers.set(building.id, next);
          break;
        }
        timers.set(building.id, sInt);
        const dur = stats.shieldDuration || 8;
        for (const other of buildings) {
          if (!other || other === building) continue;
          if (Math.hypot(other.tile.x - building.tile.x, other.tile.y - building.tile.y) <= 1.42 + 1e-9) {
            other.immuneUntil = Math.max(other.immuneUntil || 0, state.now + dur);
          }
        }
        break;
      }
      case 'titanium_seal_pump': {
        const maxHp = Math.max(0, Number(getDoorMaxHp()) || 0);
        const pct = stats.repairPctPerSec || 0.008;
        if (maxHp > 0 && pct > 0) {
          healDoor(maxHp * pct * dt);
        }
        break;
      }
      case 'blindbox_vending': {
        const interval = stats.freeBoxInterval || 65;
        const prev = timers.has(building.id) ? timers.get(building.id) : interval;
        const next = prev - dt;
        if (next > 0) {
          timers.set(building.id, next);
          break;
        }
        timers.set(building.id, interval);
        onFreeBlindBox(stats.freeBoxMax || 2);
        break;
      }
      case 'leaking_batteries': {
        const interval = stats.leakInterval || 8;
        const prev = timers.has(building.id) ? timers.get(building.id) : interval;
        const next = prev - dt;
        if (next > 0) {
          timers.set(building.id, next);
          break;
        }
        timers.set(building.id, interval);
        const curDream = Math.max(0, Number(getDream()) || 0);
        const leak = Math.min(curDream, Math.max(stats.leakMin || 2, Math.floor(curDream * (stats.leakPct || 0.02))));
        if (leak > 0) {
          onDreamLeak(leak);
          if (!silent) {
            pushEvent(state, `漏液电池腐蚀电路，漏失 ${leak} 梦能（建议拆除）。`, 'warning');
          }
        }
        break;
      }
      case 'expired_litmus_box': {
        const prev = timers.has(building.id) ? timers.get(building.id) : 4;
        const next = prev - dt;
        if (next > 0) {
          timers.set(building.id, next);
          break;
        }
        const bWorld = localToWorld(roomId, building.tile);
        const nearN = state.activeNightmares.find((n) => {
          if (!n || n.state === 'dead') return false;
          const np = getTargetWorldPos(n);
          return Math.hypot(np.x - bWorld.x, np.y - bWorld.y) <= (stats.senseRange || 5);
        });
        if (!nearN) {
          timers.set(building.id, 1);
          break;
        }
        timers.set(building.id, 12);
        if (!silent) {
          const def = getNightmare(nearN.type);
          const colorWord = (nearN.type === 'phosphorus' || nearN.type === 'hydrogen_sulfide') ? '变绿了' : '变红了';
          pushEvent(state, `过期石蕊试纸${colorWord}：检测到 ${def.name}，但并无卵用。`, 'info');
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
      getBedLevel: () => state.player.bedLevel || 1,
      getDream: () => state.player.dream || 0,
      onDreamGain: (gain) => {
        state.player.dream += gain;
        state.stats.dreamEarned += gain;
      },
      onDreamLeak: (leak) => {
        state.player.dream = Math.max(0, state.player.dream - leak);
      },
      onFreeBlindBox: (maxCharges) => {
        const cur = internals.player.freeBlindBoxes || 0;
        if (cur < maxCharges) {
          internals.player.freeBlindBoxes = cur + 1;
          state.player.freeBlindBoxes = internals.player.freeBlindBoxes;
          pushEvent(state, `盲盒贩卖机存好 1 次免费迷你盲盒（当前 ${internals.player.freeBlindBoxes}/${maxCharges}）。`, 'coin');
        }
      },
      healDoor: (amount) => {
        if (amount > 0) {
          state.player.doorHp = Math.min(state.player.doorMaxHp, state.player.doorHp + amount);
        }
      },
    },
    dt,
  );
}

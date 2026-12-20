// 炮台战斗：射程、攻速、范围/连锁、反应链增伤、过热、取款机/索氏提取、特殊炮台机制。

import { CONFIG, FLOORPLAN, getBuildingStats, getDeviceStats, getSpecialFacilityStats } from '../content/index.js';
import { getInternals, monsterState, nextBombId, random, towerState } from './internals.js';
import {
  getTargetWorldPos,
  inDoorRangeForRoom,
  isTargetInTowerRange,
  localToWorld,
} from './geometry.js';
import { pushEvent, pushFx } from './fx.js';
import { applyDamageToMinion, applyDamageToNightmare, damageDoor } from './damage.js';
import { syncRoomDoor } from './economy.js';
import { hasReaction } from './reactions.js';

const TOWER_TYPES = new Set([
  'acid',
  'oxid',
  'chelate',
  'alkali',
  'cryo_turret',
  'tesla_coil',
  'aqua_regia_cannon',
  'unstable_nitro_flask',
  'leaky_thermos',
]);

export function isTowerType(type) {
  return TOWER_TYPES.has(type);
}

// 玩家门口及已破门闯入玩家房间内的进攻目标（梦魇 / 小怪）
export function collectDoorTargets(state) {
  if (!state || !state.player || !state.player.inBed || !state.player.roomId) return [];
  const targets = [];
  for (const nightmare of state.activeNightmares) {
    if (!nightmare || (nightmare.state !== 'attack' && nightmare.state !== 'chase')) continue;
    if (nightmare.targetRoomId !== state.player.roomId) continue;
    const stealthed =
      nightmare.statuses && nightmare.statuses.stealthUntil > state.now;
    if (stealthed && !(nightmare.revealUntil > state.now)) continue;
    targets.push({ kind: 'nightmare', ref: nightmare });
  }
  for (const minion of state.minions) {
    if (!minion.alive || minion.targetRoomId !== state.player.roomId) continue;
    targets.push({ kind: 'minion', ref: minion });
  }
  return targets;
}

// 收集全楼层当前可被任意炮台索敌的所有活跃目标（不限目标房间，含走廊移动、攻门、追击、回巢）。
export function collectCombatTargets(state) {
  if (!state) return [];
  const targets = [];
  for (const nightmare of state.activeNightmares || []) {
    if (!nightmare || nightmare.state === 'dead') continue;
    const stealthed =
      nightmare.statuses && nightmare.statuses.stealthUntil > state.now;
    if (stealthed && !(nightmare.revealUntil > state.now)) continue;
    targets.push({ kind: 'nightmare', ref: nightmare });
  }
  for (const minion of state.minions || []) {
    if (!minion || !minion.alive) continue;
    targets.push({ kind: 'minion', ref: minion });
  }
  return targets;
}

export function filterAndSortTargetsForTower(roomId, building, range, allTargets) {
  if (!roomId || !building || !building.tile || !Array.isArray(allTargets) || !allTargets.length) {
    return [];
  }
  const towerWorld = localToWorld(roomId, building.tile);
  const matched = [];
  for (const entry of allTargets) {
    if (!isTargetInTowerRange(roomId, building, entry, range)) continue;
    const pos = getTargetWorldPos(entry.ref);
    const dist = Math.hypot(towerWorld.x - pos.x, towerWorld.y - pos.y);
    const sameRoom = entry.ref.targetRoomId === roomId;
    const priority =
      entry.kind === 'nightmare'
        ? (sameRoom ? 0 : 1)
        : (sameRoom ? 2 : 3);
    matched.push({ entry, priority, dist });
  }
  matched.sort((a, b) => (a.priority !== b.priority ? a.priority - b.priority : a.dist - b.dist));
  return matched.map((item) => item.entry);
}

// 计算指定房间内各炮台的战斗上下文（玩家与 AI 共用）。
export function computeTowerContextsForRoom(roomId, buildings, reactionFlags = {}, extra = {}) {
  const contexts = new Map();
  if (!Array.isArray(buildings) || !buildings.length) return contexts;
  const now = extra.now || 0;
  const accelerators = buildings.filter((b) => b.type === 'accelerator' && !(b.disabledUntil > now));
  const catalysts = buildings.filter((b) => b.type === 'catalyst' && !(b.disabledUntil > now));
  const condensers = buildings.filter((b) => b.type === 'condenser' && !(b.disabledUntil > now));
  const neutralizers = buildings.filter((b) => b.type === 'neutralizer' && !(b.disabledUntil > now));
  const relays = buildings.filter((b) => b.type === 'prism_relay' && !(b.disabledUntil > now));
  const kekules = buildings.filter((b) => b.type === 'kekule_prism' && !(b.disabledUntil > now));
  const leakyThermos = buildings.filter((b) => b.type === 'leaky_thermos');
  const leakingBats = buildings.filter((b) => b.type === 'leaking_batteries');
  const cryos = buildings.filter((b) => b.type === 'cryo_turret');
  const acids = buildings.filter((b) => b.type === 'acid');
  const mines = buildings.filter((b) => b.type === 'dream_mine');

  const quench = Boolean(reactionFlags.quench);
  const catalytic = Boolean(reactionFlags.catalytic);
  const detonation = Boolean(reactionFlags.detonation);
  const aromatic = Boolean(reactionFlags.aromatic);
  const cryoBrittle = Boolean(reactionFlags.cryoBrittle);
  const piezoMining = Boolean(reactionFlags.piezoMining);
  const waterDetonation = Boolean(reactionFlags.waterDetonation);
  const roomOverclock = (extra.overclockUntil || 0) > now;

  for (const building of buildings) {
    if (!TOWER_TYPES.has(building.type)) continue;
    const stats = getBuildingStats(building);
    if (!stats) continue;
    const context = {
      stats,
      inRange: false,
      effectiveRange: Number(stats.range) || 0,
      rangeBonus: 0,
      damageMult: 1,
      speedMult: roomOverclock ? 1.45 : 1,
      chains: stats.chains || 0,
      aoe: stats.aoe || 0,
      spread: false,
      applySunder: false,
      periodicBurst: 0,
      electric: false,
      extraElectricDamage: 0,
      stunChance: 0,
    };

    // 凯库勒共振棱柱：相邻 8 格全能增幅 + 反应链增强 +20%
    let kekuleBoost = 1;
    for (const kp of kekules) {
      if (Math.hypot(building.tile.x - kp.tile.x, building.tile.y - kp.tile.y) > 1.42 + 1e-9) continue;
      const kpStats = getSpecialFacilityStats('kekule_prism', kp.level);
      context.damageMult += kpStats.damageBonus || 0.35;
      context.speedMult *= 1 + (kpStats.attackSpeedBonus || 0.25);
      context.rangeBonus += kpStats.rangeBonus || 1.2;
      kekuleBoost = Math.max(kekuleBoost, 1 + (kpStats.reactionBoost || 0.2));
    }

    // 漏水老暖水瓶 / 漏液电池堆：相邻 8 格轻微减速惩罚
    for (const lt of leakyThermos) {
      if (lt === building) continue;
      if (Math.hypot(building.tile.x - lt.tile.x, building.tile.y - lt.tile.y) <= 1.42 + 1e-9) {
        context.speedMult *= 0.95;
      }
    }
    for (const lb of leakingBats) {
      if (Math.hypot(building.tile.x - lb.tile.x, building.tile.y - lb.tile.y) <= 1.42 + 1e-9) {
        context.speedMult *= 0.90;
      }
    }

    // 加速器光环：攻速 / 电属性
    for (const accelerator of accelerators) {
      const accelStats = getDeviceStats('accelerator', accelerator.level);
      const distance = Math.hypot(
        building.tile.x - accelerator.tile.x,
        building.tile.y - accelerator.tile.y,
      );
      if (distance > accelStats.range + 1e-9) continue;
      context.speedMult *= 1 + accelStats.attackSpeedBonus;
      if (accelStats.electric) {
        context.electric = true;
        context.extraElectricDamage += stats.damage * 0.15;
      }
      if (quench) context.stunChance += 0.08;
    }

    // 棱镜增程仪光环：提升射程与伤害
    for (const relay of relays) {
      const relayStats = getDeviceStats('prism_relay', relay.level);
      const distance = Math.hypot(
        building.tile.x - relay.tile.x,
        building.tile.y - relay.tile.y,
      );
      if (distance > Math.max(1.42, relayStats.range) + 1e-9) continue;
      context.rangeBonus += relayStats.rangeBonus || 0;
      context.damageMult += relayStats.damageBonus || 0;
    }

    // 催化氧化：酸系伤害提升、灼烧扩散
    if (building.type === 'acid' && catalytic) {
      for (const catalyst of catalysts) {
        const catalystStats = getDeviceStats('catalyst', catalyst.level);
        const distance = Math.hypot(
          building.tile.x - catalyst.tile.x,
          building.tile.y - catalyst.tile.y,
        );
        if (distance > Math.max(1.42, catalystStats.range) + 1e-9) continue;
        context.damageMult += 0.24 * (1 + catalystStats.reactionBoost) * kekuleBoost;
        context.spread = true;
      }
    }

    // 冷凝器相邻络合主炮：低温稳态配位增伤
    if (building.type === 'chelate') {
      for (const condenser of condensers) {
        const condStats = getDeviceStats('condenser', condenser.level);
        const distance = Math.hypot(
          building.tile.x - condenser.tile.x,
          building.tile.y - condenser.tile.y,
        );
        if (distance > Math.max(1.42, condStats.range) + 1e-9) continue;
        context.damageMult += 0.18 * kekuleBoost;
      }
    }

    // 爆鸣氧化：氧化主炮与催化台相邻增伤扩圈并触发周期爆裂
    if (building.type === 'oxid' && detonation) {
      for (const catalyst of catalysts) {
        const catalystStats = getDeviceStats('catalyst', catalyst.level);
        const distance = Math.hypot(
          building.tile.x - catalyst.tile.x,
          building.tile.y - catalyst.tile.y,
        );
        if (distance > Math.max(1.42, catalystStats.range) + 1e-9) continue;
        context.damageMult += 0.2 * (1 + catalystStats.reactionBoost) * kekuleBoost;
        context.aoe += 0.35 * (1 + catalystStats.reactionBoost);
        context.periodicBurst = 4.5;
      }
    }

    // 配位共振：络合主炮与加速器相邻折射目标 +1 且攻速提升
    if (building.type === 'chelate' && aromatic) {
      for (const accelerator of accelerators) {
        const accelStats = getDeviceStats('accelerator', accelerator.level);
        const distance = Math.hypot(
          building.tile.x - accelerator.tile.x,
          building.tile.y - accelerator.tile.y,
        );
        if (distance > accelStats.range + 1e-9) continue;
        context.chains += 1;
        context.speedMult *= 1.25;
      }
    }

    // 冰酸脆裂：液氮冻塔与酸系相邻提升伤害并附加破甲
    if (cryoBrittle && (building.type === 'acid' || building.type === 'cryo_turret')) {
      const partners = building.type === 'acid' ? cryos : acids;
      if (partners.some((p) => Math.hypot(building.tile.x - p.tile.x, building.tile.y - p.tile.y) <= 1.42 + 1e-9)) {
        context.damageMult += 0.25 * kekuleBoost;
        context.applySunder = true;
      }
    }

    // 压电采矿：电弧线圈相邻梦晶矿机提升伤害
    if (piezoMining && building.type === 'tesla_coil') {
      if (mines.some((m) => Math.hypot(building.tile.x - m.tile.x, building.tile.y - m.tile.y) <= 1.42 + 1e-9)) {
        context.damageMult += 0.15 * kekuleBoost;
      }
    }

    // 遇水爆燃：碱金属炮与中和池相邻，伤害 +22%，爆炸范围 +0.4 格
    if (building.type === 'alkali' && waterDetonation) {
      for (const neutralizer of neutralizers) {
        const nStats = getDeviceStats('neutralizer', neutralizer.level);
        const distance = Math.hypot(
          building.tile.x - neutralizer.tile.x,
          building.tile.y - neutralizer.tile.y,
        );
        if (distance > Math.max(1.42, nStats.range) + 1e-9) continue;
        context.damageMult += 0.22 * kekuleBoost;
        context.aoe += 0.4;
      }
    }

    context.effectiveRange = (Number(stats.range) || 0) + context.rangeBonus;
    if (roomId) {
      context.inRange =
        inDoorRangeForRoom(roomId, building) ||
        context.rangeBonus > 0;
    }

    contexts.set(building.id, context);
  }
  return contexts;
}

export function getTowerContexts(state) {
  const internals = getInternals(state);
  return computeTowerContextsForRoom(state.roomId || state.player?.roomId, state.buildings, {
    quench: hasReaction(state, 'electromagnetic_quench'),
    catalytic: hasReaction(state, 'catalytic_oxidation'),
    detonation: hasReaction(state, 'detonation_oxidation'),
    aromatic: hasReaction(state, 'aromatic_resonance'),
    cryoBrittle: hasReaction(state, 'cryo_brittle'),
    piezoMining: hasReaction(state, 'piezo_mining'),
    waterDetonation: hasReaction(state, 'water_detonation'),
  }, {
    now: state.now,
    overclockUntil: internals.player.overclockUntil || 0,
  });
}

function convertDamageToDream(state, sourceBuilding, dealt, atmOptions = {}) {
  if (!(dealt > 0)) return;
  const internals = getInternals(state);
  const second = Math.floor(state.now);
  const buildings = atmOptions.buildings || state.buildings;
  const atmMap = atmOptions.atmMap || internals.atm;
  for (const atm of buildings) {
    if (atm.type !== 'atm' || atm.disabledUntil > state.now) continue;
    const stats = getDeviceStats('atm', atm.level);
    const distance = Math.hypot(
      sourceBuilding.tile.x - atm.tile.x,
      sourceBuilding.tile.y - atm.tile.y,
    );
    if (distance > stats.range + 1e-9) continue;
    let record = atmMap.get(atm.id);
    if (!record || record.second !== second) {
      record = { second, earned: 0 };
      atmMap.set(atm.id, record);
    }
    const remaining = Math.max(0, stats.capPerSec - record.earned);
    const gain = Math.min(remaining, dealt * stats.conversion);
    if (gain <= 0) continue;
    record.earned += gain;
    if (atmOptions.onGain) {
      atmOptions.onGain(gain);
    } else {
      state.player.dream += gain;
      state.stats.dreamEarned += gain;
      const accKey = `atm:${atm.id}`;
      let acc = internals.yieldAccum.get(accKey);
      if (!acc) {
        acc = { amount: 0, flushAt: state.now + 0.35 };
        internals.yieldAccum.set(accKey, acc);
      }
      acc.amount += gain;
      if (state.now - internals.lastCoinEventAt >= 3 && gain >= 1) {
        internals.lastCoinEventAt = state.now;
        pushEvent(state, `取款机结算 +${Math.round(gain)} 梦能。`, 'coin');
      }
    }
  }
}

function siphonDamageToReagent(state, sourceBuilding, dealt, atmOptions = {}) {
  if (!(dealt > 0)) return;
  const internals = getInternals(state);
  const second = Math.floor(state.now);
  const buildings = atmOptions.buildings || state.buildings;
  const siphonMap = atmOptions.atmMap || internals.atm;
  for (const soxhlet of buildings) {
    if (soxhlet.type !== 'soxhlet_extractor' || soxhlet.disabledUntil > state.now) continue;
    const stats = getSpecialFacilityStats('soxhlet_extractor', soxhlet.level);
    if (!stats) continue;
    const distance = Math.hypot(
      sourceBuilding.tile.x - soxhlet.tile.x,
      sourceBuilding.tile.y - soxhlet.tile.y,
    );
    if (distance > (stats.siphonRange || 4.5) + 1e-9) continue;
    const key = `soxhlet:${soxhlet.id}`;
    let record = siphonMap.get(key);
    if (!record || record.second !== second) {
      record = { second, earned: 0 };
      siphonMap.set(key, record);
    }
    const remaining = Math.max(0, (stats.siphonCapPerSec || 0.6) - record.earned);
    const gain = Math.min(remaining, dealt * 0.002);
    if (gain <= 0) continue;
    record.earned += gain;
    if (atmOptions.onReagentGain) {
      atmOptions.onReagentGain(gain);
    } else {
      state.player.reagent += gain;
      state.stats.reagentEarned += gain;
    }
  }
}

function applyBurnToNightmare(state, nightmare, dealt, burnPct) {
  if (!nightmare || nightmare.state === 'dead' || !(burnPct > 0)) return;
  const ns = monsterState(state, nightmare.id);
  ns.burnUntil = Math.max(ns.burnUntil || 0, state.now + 3);
  ns.burnDps = Math.max(ns.burnDps || 0, dealt * burnPct + 1);
  nightmare.statuses.burnUntil = ns.burnUntil;
}

function hitTarget(state, entry, amount, damageType, sourceBuilding, silent = false, atmOptions = {}, dmgOpts = {}) {
  let dealt = 0;
  if (entry.kind === 'nightmare') {
    dealt = applyDamageToNightmare(state, entry.ref, amount, damageType, { ...dmgOpts, silent });
  } else {
    dealt = applyDamageToMinion(state, entry.ref, amount, { silent });
  }
  if (sourceBuilding) {
    convertDamageToDream(state, sourceBuilding, dealt, atmOptions);
    siphonDamageToReagent(state, sourceBuilding, dealt, atmOptions);
  }
  return dealt;
}

export function applyAcidHitEffects(state, building, context, nightmare, dealt) {
  if (building.type !== 'acid') return;
  const now = state.now;
  const ns = monsterState(state, nightmare.id);
  const stats = context.stats;
  const effects = stats.effects || {};
  if (effects.slow) {
    ns.slowUntil = now + 2.5;
    ns.slowPct = Math.max(ns.slowPct || 0, effects.slow);
    nightmare.statuses.slowUntil = ns.slowUntil;
  }
  if (effects.knockback) {
    nightmare.attackTimer = Math.max(0, (nightmare.attackTimer || 0) - 0.15);
  }
  if (effects.sunder) {
    ns.sunderUntil = now + 4;
    ns.sunderPct = Math.max(ns.sunderPct || 0, effects.sunder);
  }
  if (effects.burn) {
    applyBurnToNightmare(state, nightmare, dealt, effects.burn);
  }
  if (effects.reveal) {
    nightmare.revealUntil = Math.max(nightmare.revealUntil || 0, now + effects.reveal);
  }
  if (effects.purge) {
    ns.dots = [];
  }
}

function launchAlkaliBomb(state, building, context, primary, options = {}) {
  const {
    damageScale = 1,
    flatBonus = 0,
    silent = false,
    suppressEvents = false,
    atmOptions = {},
    roomId = state.player?.roomId,
  } = options;
  const sourceStats = context.stats;
  const effects = sourceStats.effects || {};
  const damageType = sourceStats.damageType || 'heat';
  const amount = sourceStats.damage * context.damageMult * damageScale + flatBonus;

  const fromWorld = roomId && building?.tile
    ? localToWorld(roomId, building.tile)
    : getTargetWorldPos(primary.ref);
  const basePos = getTargetWorldPos(primary.ref);
  let tx = basePos.x;
  let ty = basePos.y;
  if (
    primary.kind === 'nightmare'
    && primary.ref.state !== 'attack'
    && primary.ref.facing
    && (primary.ref.moveSpeed || 0) > 0
  ) {
    const lead = Math.min(1.0, (primary.ref.moveSpeed || 0) * 0.22);
    const fx = Number(primary.ref.facing.x) || 0;
    const fy = Number(primary.ref.facing.y) || 0;
    const fLen = Math.hypot(fx, fy);
    if (fLen > 1e-6) {
      tx += (fx / fLen) * lead;
      ty += (fy / fLen) * lead;
    }
  }
  const toWorld = {
    x: Math.max(0.5, Math.min((FLOORPLAN.width || 84) - 0.5, tx)),
    y: Math.max(0.5, Math.min((FLOORPLAN.height || 58) - 0.5, ty)),
  };

  const delay = effects.bombDelay ?? 0.5;
  const sprayOffset = effects.sprayAt ?? 0.25;
  const sprayAt = state.now + sprayOffset;
  const detonateAt = state.now + delay;
  const radius = Math.max(1.2, context.aoe || sourceStats.aoe || 1.6);
  const accent = sourceStats.accent || '#ffd15c';
  const stage = building.stage || 1;
  const id = nextBombId(state);

  if (!Array.isArray(state.bombs)) state.bombs = [];
  state.bombs.push({
    id,
    roomId,
    tile: building?.tile ? { x: building.tile.x, y: building.tile.y } : null,
    fromWorld: { x: fromWorld.x, y: fromWorld.y },
    toWorld,
    radius,
    stage,
    accent,
    damageType,
    createdAt: state.now,
    sprayAt,
    detonateAt,
  });

  const internals = getInternals(state);
  internals.pendingBombs.push({
    id,
    building,
    roomId,
    toWorld,
    radius,
    amount,
    damageType,
    minionMult: effects.minionMult || 2.0,
    splashRatio: effects.splashRatio ?? 1.0,
    burnPct: effects.burn || 0,
    sunderPct: effects.sunder || 0,
    extraElectricDamage: context.electric ? context.extraElectricDamage * damageScale : 0,
    stunChance: context.stunChance || 0,
    silent,
    suppressEvents,
    atmOptions,
    detonateAt,
    accent,
    stage,
  });
}

export function tickPendingBombs(state) {
  if (!state) return;
  const internals = getInternals(state);
  if (!Array.isArray(internals.pendingBombs) || internals.pendingBombs.length === 0) return;

  const ready = [];
  const remaining = [];
  for (const bomb of internals.pendingBombs) {
    if (state.now >= bomb.detonateAt) ready.push(bomb);
    else remaining.push(bomb);
  }
  if (ready.length === 0) return;
  internals.pendingBombs = remaining;

  const hitRadius = CONFIG.boarding?.nightmareCollisionRadius ?? 0.5;
  const readyIds = new Set(ready.map((b) => b.id));
  if (Array.isArray(state.bombs) && state.bombs.length > 0) {
    state.bombs = state.bombs.filter((b) => b && !readyIds.has(b.id));
  }

  for (const bomb of ready) {
    const reach = bomb.radius + hitRadius + 1e-9;
    let totalDealt = 0;

    for (const nightmare of state.activeNightmares || []) {
      if (!nightmare || nightmare.state === 'dead') continue;
      const stealthed = nightmare.statuses && nightmare.statuses.stealthUntil > state.now;
      if (stealthed && !(nightmare.revealUntil > state.now)) continue;
      const pos = getTargetWorldPos(nightmare);
      if (Math.hypot(pos.x - bomb.toWorld.x, pos.y - bomb.toWorld.y) > reach) continue;

      const dealt = hitTarget(
        state,
        { kind: 'nightmare', ref: nightmare },
        bomb.amount * bomb.splashRatio,
        bomb.damageType,
        bomb.building,
        bomb.silent,
        bomb.atmOptions,
      );
      totalDealt += dealt;
      if (nightmare.state !== 'dead') {
        if (bomb.burnPct > 0) applyBurnToNightmare(state, nightmare, dealt, bomb.burnPct);
        if (bomb.sunderPct > 0) {
          const ns = monsterState(state, nightmare.id);
          ns.sunderUntil = Math.max(ns.sunderUntil || 0, state.now + 4);
          ns.sunderPct = Math.max(ns.sunderPct || 0, bomb.sunderPct);
        }
        if (bomb.extraElectricDamage > 0) {
          hitTarget(state, { kind: 'nightmare', ref: nightmare }, bomb.extraElectricDamage, 'electric', bomb.building, true, bomb.atmOptions);
        }
        if (bomb.stunChance > 0 && random(state) < bomb.stunChance) {
          nightmare.statuses.stunUntil = Math.max(nightmare.statuses.stunUntil || 0, state.now + 0.8);
        }
      }
    }

    for (const minion of state.minions || []) {
      if (!minion || !minion.alive) continue;
      const pos = getTargetWorldPos(minion);
      if (Math.hypot(pos.x - bomb.toWorld.x, pos.y - bomb.toWorld.y) > reach) continue;

      const dealt = hitTarget(
        state,
        { kind: 'minion', ref: minion },
        bomb.amount * bomb.splashRatio * bomb.minionMult,
        bomb.damageType,
        bomb.building,
        bomb.silent,
        bomb.atmOptions,
      );
      totalDealt += dealt;
    }

    pushFx(state, {
      kind: 'bomb_blast',
      space: 'world',
      x: bomb.toWorld.x,
      y: bomb.toWorld.y,
      radius: bomb.radius,
      color: bomb.accent,
      text: '',
      ttl: 0.45,
    });

    if (!bomb.suppressEvents && totalDealt > 0) {
      if (state.now - internals.lastGhostHitEventAt >= 0.6) {
        internals.lastGhostHitEventAt = state.now;
        pushEvent(state, `碱金属炸弹水爆命中目标，造成 ${Math.round(totalDealt)} 点范围伤害。`, 'ghost_hit');
      }
    }
  }
}

export function fireTowerShot(state, building, context, tower, targets, options = {}) {
  const primary = targets[0];
  if (!primary) return;
  if (building.type === 'alkali') {
    launchAlkaliBomb(state, building, context, primary, options);
    return;
  }
  const {
    damageScale = 1,
    flatBonus = 0,
    silent = false,
    suppressEvents = false,
    atmOptions = {},
    roomId = state.player?.roomId,
  } = options;
  const sourceStats = context.stats;
  const damageType = sourceStats.damageType || 'physical';
  let amount = sourceStats.damage * context.damageMult * damageScale + flatBonus;

  // 电弧线圈：命中带护盾目标时触发 1.5× 破盾伤害，并短暂反隐
  if (building.type === 'tesla_coil' && primary.kind === 'nightmare') {
    const nsPrimary = monsterState(state, primary.ref.id);
    if (sourceStats.shieldBreak && nsPrimary.shieldUntil > state.now) {
      amount *= 1.5;
      nsPrimary.shieldUntil = Math.min(nsPrimary.shieldUntil, state.now);
      if (primary.ref.statuses) primary.ref.statuses.shieldUntil = 0;
    }
    if (sourceStats.revealDuration) {
      primary.ref.revealUntil = Math.max(primary.ref.revealUntil || 0, state.now + sourceStats.revealDuration);
    }
  }

  // 氧化系列：破盾增伤 / 击穿护盾 / 残血斩杀 / 无视回巢减伤
  const oxidEffects = building.type === 'oxid' ? (sourceStats.effects || {}) : null;
  if (oxidEffects && primary.kind === 'nightmare') {
    const nsPrimary = monsterState(state, primary.ref.id);
    const hasShield = nsPrimary.shieldUntil > state.now;
    if (hasShield && oxidEffects.shieldBreak) {
      amount *= 1.35;
      nsPrimary.shieldUntil = Math.min(nsPrimary.shieldUntil, state.now);
      if (primary.ref.statuses) primary.ref.statuses.shieldUntil = 0;
    } else if (hasShield && oxidEffects.shieldBonus) {
      amount *= 1 + oxidEffects.shieldBonus;
    }
    if (
      oxidEffects.executePct > 0
      && primary.ref.maxHp > 0
      && primary.ref.hp / primary.ref.maxHp <= oxidEffects.executePct
    ) {
      amount *= 1 + (oxidEffects.executeBonus || 0);
    }
  }

  const dmgOpts = building.type === 'aqua_regia_cannon'
    ? { ignoreResistAndShield: true, fixedTypeMult: sourceStats.fixedWeaknessMult || 1.35 }
    : (oxidEffects?.ignoreRetreatDR ? { ignoreRetreatDR: true } : {});

  const dealt = hitTarget(state, primary, amount, damageType, building, silent, atmOptions, dmgOpts);

  if (primary.kind === 'nightmare') {
    applyAcidHitEffects(state, building, context, primary.ref, dealt);

    // 氧化系列：显形 + 累计命中触发高热过氧爆燃
    if (oxidEffects && primary.ref.state !== 'dead') {
      if (oxidEffects.reveal) {
        primary.ref.revealUntil = Math.max(primary.ref.revealUntil || 0, state.now + oxidEffects.reveal);
      }
      if (oxidEffects.oxidMarkEvery > 0) {
        tower.oxidHits = (tower.oxidHits || 0) + 1;
        if (tower.oxidHits >= oxidEffects.oxidMarkEvery) {
          tower.oxidHits = 0;
          const burstAmt = amount * (oxidEffects.oxidMarkMult || 0.65);
          hitTarget(state, primary, burstAmt, 'heat', building, silent, atmOptions, dmgOpts);
          if (!suppressEvents) {
            pushFx(state, {
              kind: 'text',
              space: 'boss',
              x: 0,
              y: Math.max(0, (state.activeNightmares || []).indexOf(primary.ref)),
              text: '过氧爆燃',
              color: '#ff944d',
              ttl: 0.9,
            });
          }
        }
      }
    }

    // 络合系列：降攻、攻速迟滞、显形、减速与累计定身
    if (building.type === 'chelate' && primary.ref.state !== 'dead') {
      const chelateFx = sourceStats.effects || {};
      const nsPrimary = monsterState(state, primary.ref.id);
      if (chelateFx.weakenPct > 0) {
        nsPrimary.weakenUntil = Math.max(nsPrimary.weakenUntil || 0, state.now + 3.5);
        nsPrimary.weakenPct = Math.max(nsPrimary.weakenPct || 0, chelateFx.weakenPct);
      }
      if (chelateFx.attackSlow > 0) {
        nsPrimary.attackSlowUntil = Math.max(nsPrimary.attackSlowUntil || 0, state.now + 3.5);
        nsPrimary.attackSlowPct = Math.max(nsPrimary.attackSlowPct || 0, chelateFx.attackSlow);
      }
      if (chelateFx.slow > 0) {
        nsPrimary.slowUntil = Math.max(nsPrimary.slowUntil || 0, state.now + 2.5);
        nsPrimary.slowPct = Math.max(nsPrimary.slowPct || 0, chelateFx.slow);
        primary.ref.statuses.slowUntil = nsPrimary.slowUntil;
      }
      if (chelateFx.reveal > 0) {
        primary.ref.revealUntil = Math.max(primary.ref.revealUntil || 0, state.now + chelateFx.reveal);
      }
      if (chelateFx.snareEvery > 0) {
        tower.snareHits = (tower.snareHits || 0) + 1;
        if (tower.snareHits >= chelateFx.snareEvery) {
          tower.snareHits = 0;
          const dur = chelateFx.snareDuration || 0.75;
          primary.ref.statuses.stunUntil = Math.max(primary.ref.statuses.stunUntil || 0, state.now + dur);
          if (!suppressEvents) {
            pushFx(state, {
              kind: 'text',
              space: 'boss',
              x: 0,
              y: Math.max(0, (state.activeNightmares || []).indexOf(primary.ref)),
              text: '配位钳制',
              color: '#63f2c8',
              ttl: 0.9,
            });
          }
        }
      }
    }

    // 王水超导炮：目标当前 HP 1.2% 真伤（封顶 3× 面板伤）+ 25% 破甲 + 灼烧减疗
    if (building.type === 'aqua_regia_cannon' && primary.ref.state !== 'dead') {
      const pctAmt = Math.min(
        amount * (sourceStats.hpPctCapMult || 3),
        primary.ref.hp * (sourceStats.hpPctDamage || 0.012),
      );
      if (pctAmt > 0) {
        hitTarget(state, primary, pctAmt, 'corrosion', building, true, atmOptions, {
          ignoreResistAndShield: true,
          fixedTypeMult: 1,
        });
      }
      if (primary.ref.state !== 'dead') {
        const nsPrimary = monsterState(state, primary.ref.id);
        nsPrimary.sunderUntil = Math.max(nsPrimary.sunderUntil || 0, state.now + (sourceStats.sunderDuration || 4));
        nsPrimary.sunderPct = Math.max(nsPrimary.sunderPct || 0, sourceStats.sunderPct || 0.25);
        applyBurnToNightmare(state, primary.ref, dealt, sourceStats.burnPct || 0.12);
      }
    }

    // 不稳定硝化反应瓶：灼烧减疗
    if (building.type === 'unstable_nitro_flask' && primary.ref.state !== 'dead') {
      applyBurnToNightmare(state, primary.ref, dealt, sourceStats.burnPct || 0.16);
    }

    if (context.applySunder && primary.ref.state !== 'dead') {
      const nsPrimary = monsterState(state, primary.ref.id);
      nsPrimary.sunderUntil = Math.max(nsPrimary.sunderUntil, state.now + 3.5);
      nsPrimary.sunderPct = Math.max(nsPrimary.sunderPct || 0, 0.15);
    }

    // 液氮冻塔：减速 + 累计 5 发冰封眩晕
    if (building.type === 'cryo_turret' && primary.ref.state !== 'dead') {
      const nsPrimary = monsterState(state, primary.ref.id);
      nsPrimary.slowUntil = Math.max(nsPrimary.slowUntil, state.now + 2.5);
      nsPrimary.slowPct = Math.max(nsPrimary.slowPct || 0, sourceStats.slowPct || 0.18);
      primary.ref.statuses.slowUntil = nsPrimary.slowUntil;
      tower.hitCount = (tower.hitCount || 0) + 1;
      if (tower.hitCount >= (sourceStats.freezeEvery || 5)) {
        tower.hitCount = 0;
        const dur = sourceStats.freezeDuration || 0.9;
        primary.ref.statuses.stunUntil = Math.max(primary.ref.statuses.stunUntil || 0, state.now + dur);
        if (!suppressEvents) {
          pushFx(state, {
            kind: 'text',
            space: 'boss',
            x: 0,
            y: Math.max(0, (state.activeNightmares || []).indexOf(primary.ref)),
            text: '冰封',
            color: '#7de3ff',
            ttl: 0.9,
          });
        }
      }
    }
  }

  // 加速器 II 级附带的电属性
  if (context.electric && context.extraElectricDamage > 0) {
    hitTarget(state, primary, context.extraElectricDamage * damageScale, 'electric', building, true, atmOptions);
  }

  // 连锁（苯 / 电弧 / 络合折射）
  if (context.chains > 0) {
    let chained = 0;
    const chelateFx = building.type === 'chelate' ? (sourceStats.effects || {}) : null;
    for (const entry of targets) {
      if (entry === primary) continue;
      if (chained >= context.chains) break;
      hitTarget(state, entry, amount * 0.7, damageType, building, true, atmOptions);
      if (chelateFx && entry.kind === 'nightmare' && entry.ref.state !== 'dead') {
        const nsEntry = monsterState(state, entry.ref.id);
        if (chelateFx.weakenPct > 0) {
          nsEntry.weakenUntil = Math.max(nsEntry.weakenUntil || 0, state.now + 3.5);
          nsEntry.weakenPct = Math.max(nsEntry.weakenPct || 0, chelateFx.weakenPct);
        }
        if (chelateFx.attackSlow > 0) {
          nsEntry.attackSlowUntil = Math.max(nsEntry.attackSlowUntil || 0, state.now + 3.5);
          nsEntry.attackSlowPct = Math.max(nsEntry.attackSlowPct || 0, chelateFx.attackSlow);
        }
      }
      chained += 1;
    }
  }

  // 络合系列：命中反哺本房气密门耐久与梦能
  if (building.type === 'chelate' && dealt > 0 && roomId) {
    const chelateFx = sourceStats.effects || {};
    const isPlayerRoom = roomId === state.player?.roomId;
    const holder = isPlayerRoom
      ? state.player
      : (state.roommates || []).find((rm) => rm && rm.roomId === roomId && rm.alive);
    if (holder) {
      const maxHp = isPlayerRoom ? (holder.doorMaxHp || 200) : (holder.maxDoorHp || 200);
      const healAmt = (chelateFx.doorHealOnHit || 0) + (chelateFx.doorHealPct ? maxHp * chelateFx.doorHealPct : 0);
      if (healAmt > 0 && holder.doorHp > 0 && holder.doorHp < maxHp) {
        holder.doorHp = Math.min(maxHp, holder.doorHp + healAmt);
        syncRoomDoor(state, roomId, holder.doorHp, maxHp);
      }
      if (chelateFx.dreamOnHit > 0) {
        holder.dream = (holder.dream || 0) + chelateFx.dreamOnHit;
        if (isPlayerRoom) state.stats.dreamEarned += chelateFx.dreamOnHit;
      }
    }
  }

  // 溅射 / 范围（酸阶段 4+、氯酸钾、硝化瓶）
  if (context.aoe > 0) {
    const splash = Math.min(0.8, 0.35 + context.aoe * 0.2);
    for (const entry of targets) {
      if (entry === primary) continue;
      const sd = hitTarget(state, entry, amount * splash, damageType, building, true, atmOptions);
      if (building.type === 'unstable_nitro_flask' && entry.kind === 'nightmare') {
        applyBurnToNightmare(state, entry.ref, sd, sourceStats.burnPct || 0.16);
      }
    }
  }

  // 催化氧化「灼烧 / 腐蚀扩散」
  if (context.spread && context.aoe === 0 && building.type === 'acid') {
    for (const entry of targets) {
      if (entry === primary) continue;
      const spreadDealt = hitTarget(state, entry, amount * 0.25, 'heat', building, true, atmOptions);
      if (entry.kind === 'nightmare' && spreadDealt > 0) {
        applyBurnToNightmare(state, entry.ref, spreadDealt, 0.1);
      }
    }
  }

  // 爆鸣氧化：周期性大范围爆裂
  if (context.periodicBurst > 0) {
    tower.burstTimer += sourceStats.interval || 1;
    if (tower.burstTimer >= context.periodicBurst) {
      tower.burstTimer = 0;
      for (const entry of targets) {
        hitTarget(state, entry, amount * 1.4, 'heat', building, silent, atmOptions);
      }
      if (!suppressEvents) {
        pushFx(state, { kind: 'reaction', space: 'tile', x: building.tile.x, y: building.tile.y, text: '爆鸣氧化', color: '#ff8d6b', ttl: 1.1 });
      }
    }
  }

  // 不稳定硝化反应瓶：12% 概率回火震伤本房气密门
  if (building.type === 'unstable_nitro_flask' && sourceStats.backfireChance > 0) {
    if (random(state) < sourceStats.backfireChance) {
      building.disabledUntil = Math.max(building.disabledUntil || 0, state.now + (sourceStats.backfireDisableSec || 1.5));
      if (roomId) {
        const roomMax = roomId === state.player?.roomId
          ? (state.player.doorMaxHp || 200)
          : (state.rooms?.[roomId]?.doorMaxHp || 200);
        damageDoor(state, roomMax * (sourceStats.backfireDoorPct || 0.025), {
          roomId,
          kind: 'backfire',
          skipXp: true,
          skipThorns: true,
        });
      }
      if (!suppressEvents) {
        pushEvent(state, '不稳定硝化瓶发生回火！震损气密门并短暂停机。', 'warning');
        pushFx(state, { kind: 'text', space: 'tile', x: building.tile.x, y: building.tile.y, text: '回火!', color: '#ff6b57', ttl: 1.1 });
      }
    }
  }

  // 过热冷却（通用机制保留）
  if (sourceStats.overheatAfter) {
    tower.shots += 1;
    if (tower.shots >= sourceStats.overheatAfter) {
      tower.shots = 0;
      building.overheat = sourceStats.overheatDuration || 3.2;
      if (!suppressEvents) {
        pushEvent(state, `${sourceStats.name || '炮台'}过热，需要冷却。`, 'warning');
        pushFx(state, { kind: 'text', space: 'tile', x: building.tile.x, y: building.tile.y, text: '过热', color: '#ff8d6b', ttl: 1.2 });
      }
    }
  }

  // 电磁淬火：概率眩晕
  if (context.stunChance > 0 && primary.kind === 'nightmare' && random(state) < context.stunChance) {
    primary.ref.statuses.stunUntil = Math.max(
      primary.ref.statuses.stunUntil || 0,
      state.now + 0.8,
    );
  }

  if (!suppressEvents) {
    const internals = getInternals(state);
    if (state.now - internals.lastGhostHitEventAt >= 0.6) {
      internals.lastGhostHitEventAt = state.now;
      pushEvent(state, `炮台命中梦魇，造成 ${Math.round(dealt)} 点伤害。`, 'ghost_hit');
    }
  }
}

export function tickTowers(state, dt) {
  if (!state || !state.player || !state.player.inBed || !state.player.roomId || !state.buildings.length) return;
  const internals = getInternals(state);
  const contexts = getTowerContexts(state);
  const allTargets = collectCombatTargets(state);
  for (const building of state.buildings) {
    const context = contexts.get(building.id);
    if (!context) continue;
    const tower = towerState(state, building.id);

    if (building.overheat > 0) {
      building.overheat = Math.max(0, building.overheat - dt);
      tower.shots = 0;
      continue;
    }
    if (building.disabledUntil > state.now) continue;

    let speed = context.speedMult;
    if (internals.player.towerSlowUntil > state.now) speed *= internals.player.towerSlowMult;
    if (tower.speedDebuffUntil > state.now) speed *= 1 - tower.speedDebuffPct;
    tower.cooldown = Math.max(0, tower.cooldown - dt * speed);

    const towerTargets = filterAndSortTargetsForTower(
      state.player.roomId,
      building,
      context.effectiveRange || context.stats.range,
      allTargets,
    );
    if (towerTargets.length === 0) {
      tower.cooldown = 0;
      continue;
    }
    if (tower.cooldown > 0) continue;
    tower.cooldown = Math.max(0.15, context.stats.interval || 1);
    fireTowerShot(state, building, context, tower, towerTargets, { roomId: state.player.roomId });
  }
}

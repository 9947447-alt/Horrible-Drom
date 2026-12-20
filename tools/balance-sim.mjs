#!/usr/bin/env node
// 无头平衡模拟器：用简单的“玩家机器人”跑不同难度/种子，输出胜率、时长、门压。
// 用法：node tools/balance-sim.mjs [--runs 20] [--difficulty normal] [--strategy mixed] [--assert]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createRun, step, build, upgradeBuilding, sellBuilding, upgradeBed, upgradeDoor,
  repairDoor, useShower, evolveAcid, getBuildLimit, getIncomeRates, getPlayerBlindBoxInfo,
} from '../src/game/index.js';
import {
  CONFIG, DIFFICULTIES, ROOMS, getRoom, isBuildableTile,
  getBuildCost, getUpgradeCost, getAcidBuildCost, getAcidStats, getBuildingStats,
  getSpecialStats, getBedUpgradeCost, getDoorUpgradeCost, getSpecialFacilityDef,
} from '../src/content/index.js';

export const BALANCE_TARGETS = Object.freeze({
  afk: { min: 0, max: 0 },
  winRateCapped: false,
  minAiAliveBeforeLv14: 1,
});

const __filename = fileURLToPath(import.meta.url);
const argv = process.argv.slice(2);
function arg(name, fallback) {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : fallback;
}
const RUNS = Number(arg('runs', '20'));
const DIFFICULTY = arg('difficulty', 'normal');
const STRATEGY = arg('strategy', 'mixed');
const ROOM_ID = arg('room', 'room-301');
const CORRIDOR = argv.includes('--corridor');
const AFK = argv.includes('--afk');
const ASSERT_MODE = argv.includes('--assert');

// 调参覆盖（仅模拟进程内，不写文件）：--base-hp 2200 --base-dmg 16 --interval 1.8 --normal-hp 1.2 等
for (const [key, value] of Object.entries({
  baseHp: arg('base-hp'), baseDamage: arg('base-dmg'), baseInterval: arg('interval'),
})) {
  if (value !== undefined && value !== '') CONFIG.nightmare[key] = Number(value);
}
for (const diff of ['easy', 'normal', 'nightmare', 'abyss']) {
  const hp = arg(`${diff}-hp`); const dmg = arg(`${diff}-dmg`);
  if (hp) DIFFICULTIES[diff].hpMult = Number(hp);
  if (dmg) DIFFICULTIES[diff].dmgMult = Number(dmg);
}

function freeTiles(state) {
  const room = getRoom(state.roomId);
  const list = [];
  for (let y = 0; y < room.h; y += 1) {
    for (let x = 0; x < room.w; x += 1) {
      const tile = { x, y };
      if (!isBuildableTile(room, tile)) continue;
      if (state.buildings.some((b) => b.tile.x === x && b.tile.y === y)) continue;
      list.push(tile);
    }
  }
  return list;
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function doorDistance(state, tile) {
  return dist(tile, state.doorPoint);
}

function count(state, type) {
  return state.buildings.filter((b) => b.type === type).length;
}

function canAfford(state, cost) {
  if (!cost) return false;
  return state.player.dream >= (cost.dream || 0) && state.player.reagent >= (cost.reagent || 0);
}

function pickTile(state, type, options = {}) {
  const free = freeTiles(state);
  if (!free.length) return null;
  const anchor = options.anchor;
  const maxDoor = options.maxDoor;
  let pool = free;
  if (maxDoor != null) pool = pool.filter((t) => doorDistance(state, t) <= maxDoor);
  if (!pool.length) pool = free;
  if (anchor) {
    pool.sort((a, b) => dist(a, anchor) - dist(b, anchor));
  } else if (options.awayFromDoor) {
    pool.sort((a, b) => doorDistance(state, b) - doorDistance(state, a));
  } else {
    pool.sort((a, b) => doorDistance(state, a) - doorDistance(state, b));
  }
  return pool[0] || null;
}

function buildAt(state, type, tile, stage) {
  if (!tile) return null;
  const limit = getBuildLimit(state, type);
  if (limit && limit.max != null && limit.current >= limit.max) return null;
  const result = build(state, type, stage ? { stage } : {}, tile);
  return result?.ok ? result.id : null;
}

function highestAcid(state) {
  return state.acidUnlocked;
}

function maybeUpgradeTowers(state, strategy) {
  // 优先拆除 N 级拉跨特殊设施 & 危急时止损梦能高利贷终端
  for (const b of state.buildings) {
    const spec = getSpecialFacilityDef(b.type);
    if (!spec) continue;
    if (spec.rarity === 'N') {
      const r = sellBuilding(state, b.id);
      if (r?.ok) return r;
    }
    if (b.type === 'dream_loan_terminal' && (state.player.doorMaxHp > 0 && state.player.doorHp / state.player.doorMaxHp < 0.45)) {
      const r = sellBuilding(state, b.id);
      if (r?.ok) return r;
    }
  }
  // 特殊强力设施优先升级（SSR / SR）
  const specialFacs = state.buildings
    .filter((b) => {
      const spec = getSpecialFacilityDef(b.type);
      return spec && (spec.rarity === 'SSR' || spec.rarity === 'SR');
    })
    .sort((a, b) => (a.level || 1) - (b.level || 1));
  for (const sf of specialFacs) {
    const cost = getUpgradeCost(sf);
    if (cost && canAfford(state, cost)) return upgradeBuilding(state, sf.id);
  }
  // 主炮优先：遍历所有酸炮先升到 III，再进阶。
  const acids = state.buildings
    .filter((b) => b.type === 'acid')
    .sort((a, b) => (b.stage * 10 + b.level) - (a.stage * 10 + a.level));
  for (const acid of acids) {
    if (acid.level < 3) {
      if (canAfford(state, getUpgradeCost(acid))) return upgradeBuilding(state, acid.id);
    } else if (acid.stage < 6) {
      if (canAfford(state, getUpgradeCost(acid))) return evolveAcid(state, acid.id);
    }
  }
  if (strategy !== 'acid') {
    const allowedSpecials = new Set(
      strategy === 'mixed'
        ? ['cryo_turret', 'tesla_coil', 'oxid', 'chelate', 'alkali']
        : [strategy],
    );
    const specials = state.buildings
      .filter((b) => allowedSpecials.has(b.type))
      .sort((a, b) => b.level - a.level);
    for (const s of specials) {
      const cost = getUpgradeCost(s);
      if (cost) {
        if (cost.kind === 'evolve' && canAfford(state, cost)) return evolveAcid(state, s.id);
        if (cost.kind === 'level' && canAfford(state, cost)) return upgradeBuilding(state, s.id);
      }
    }
  }
  const econDevices = state.buildings.filter((b) => b.type === 'dream_mine' && b.level < 10);
  for (const d of econDevices) {
    const cost = getUpgradeCost(d);
    if (cost && canAfford(state, cost)) return upgradeBuilding(state, d.id);
  }
  const analyzers = state.buildings.filter((b) => b.type === 'analyzer' && b.level < 7);
  for (const a of analyzers) {
    const cost = getUpgradeCost(a);
    if (cost && canAfford(state, cost)) return upgradeBuilding(state, a.id);
  }
  const devices = state.buildings.filter((b) => (
    b.type === 'accelerator' || b.type === 'catalyst'
    || b.type === 'repair_bot' || b.type === 'thorns_grid'
    || b.type === 'prism_relay' || b.type === 'emp_beacon'
  ));
  for (const d of devices) {
    const cost = getUpgradeCost(d);
    if (cost && canAfford(state, cost)) return upgradeBuilding(state, d.id);
  }
  return null;
}

function canReserve(state, cost, rates, maxDreamWait = 22, maxReagentWait = 28) {
  if (!cost) return false;
  const dreamGap = Math.max(0, (cost.dream || 0) - state.player.dream);
  const reagentGap = Math.max(0, (cost.reagent || 0) - state.player.reagent);
  if (dreamGap > 0 && rates.dreamPerSec <= 0) return false;
  if (reagentGap > 0 && rates.reagentPerSec <= 0) return false;
  return (
    dreamGap / Math.max(0.5, rates.dreamPerSec) <= maxDreamWait &&
    reagentGap / Math.max(0.05, rates.reagentPerSec) <= maxReagentWait
  );
}

function act(state, strategy) {
  if (AFK || (state.phase !== 'prep' && state.phase !== 'night')) return false;
  const p = state.player;
  const doorRatio = p.doorMaxHp > 0 ? p.doorHp / p.doorMaxHp : 1;
  const underAttack = (state.activeNightmares || []).some(
    (n) => n && n.state === 'attack' && n.targetRoomId === state.roomId,
  );
  const rates = getIncomeRates(state);

  // 1) 保命与拆除 N 级废品 / 危急拆高利贷
  for (const b of state.buildings) {
    const spec = getSpecialFacilityDef(b.type);
    if (spec?.rarity === 'N') {
      const r = sellBuilding(state, b.id);
      if (r?.ok) return true;
    }
    if (b.type === 'dream_loan_terminal' && doorRatio < 0.45) {
      const r = sellBuilding(state, b.id);
      if (r?.ok) return true;
    }
  }
  if (doorRatio < 0.65) {
    const shower = useShower(state);
    if (shower.ok) return true;
    if (doorRatio < 0.40) {
      const doorCostLow = getDoorUpgradeCost(p.doorLevel);
      if (doorCostLow && canAfford(state, doorCostLow)) {
        const up = upgradeDoor(state);
        if (up.ok) return true;
      }
      const repair = repairDoor(state);
      if (repair.ok) return true;
    }
  }
  if (underAttack && doorRatio < 0.72) {
    for (const defType of ['repair_bot', 'thorns_grid', 'neutralizer']) {
      if (count(state, defType) === 0) {
        const cost = getBuildCost(defType);
        if (canAfford(state, cost) && buildAt(state, defType, pickTile(state, defType, { maxDoor: 3.3 }))) return true;
      }
    }
  }

  // 1.5) 开局保底第 1 座真炮台 + 早期床 Lv.1->2 跃迁
  const combatTowers = state.buildings.filter((b) => (
    ['acid', 'oxid', 'chelate', 'alkali', 'cryo_turret', 'tesla_coil', 'aqua_regia_cannon', 'unstable_nitro_flask'].includes(b.type)
  ));
  if (combatTowers.length === 0) {
    const stage = highestAcid(state);
    const cost = getAcidBuildCost(stage);
    if (canAfford(state, cost)) {
      const id = buildAt(state, 'acid', pickTile(state, 'acid', { maxDoor: getAcidStats(stage, 1).range - 0.05 }), stage);
      if (id) return true;
    }
    return false;
  }
  if (p.bedLevel === 1 && !underAttack) {
    const b2 = getBedUpgradeCost(1);
    if (b2 && canAfford(state, b2) && upgradeBed(state).ok) return true;
    if (b2 && canReserve(state, b2, rates, 25, 10)) return false;
  }

  // 2) 门同步压力与门禁（受击且门禁达标时卡 <40% 血再升门回满）
  const doorCost = getDoorUpgradeCost(p.doorLevel);
  const bedCost = getBedUpgradeCost(p.bedLevel);
  const gate = CONFIG.bed.doorGate[p.bedLevel + 1] || 1;
  const desiredDoor = Math.max(gate, Math.min(CONFIG.door.maxLevel, Math.ceil((state.pressure?.level || 1) * 0.85)));
  if (doorCost && p.doorLevel < desiredDoor) {
    const holdForHeal = underAttack && doorRatio >= 0.40 && p.doorLevel >= gate;
    if (!holdForHeal && canAfford(state, doorCost) && upgradeDoor(state).ok) return true;
    if (!holdForHeal && canReserve(state, doorCost, rates, p.doorLevel < gate ? 38 : 24, 30)) return false;
  }

  // 2.5) 纯试剂并行轨道：不占用梦能预算，直接花试剂建/升矿机与核心增幅护门设备
  const acidTowerEarly = state.buildings.find((b) => b.type === 'acid');
  const pureReagentEarlyPlan = [
    ...(count(state, 'dream_mine') < Math.min(4, Math.floor(p.bedLevel / 2) + 1)
      ? [{ type: 'dream_mine', opts: { awayFromDoor: true } }]
      : []),
    ...(underAttack || p.doorLevel >= 2
      ? [
        ...(count(state, 'neutralizer') < 1 ? [{ type: 'neutralizer', opts: { maxDoor: 3.0 } }] : []),
        ...(count(state, 'repair_bot') < 1 ? [{ type: 'repair_bot', opts: { maxDoor: 3.5 } }] : []),
      ]
      : []),
    ...(acidTowerEarly && count(state, 'catalyst') < 2
      ? [{ type: 'catalyst', opts: { anchor: acidTowerEarly.tile, maxAnchorDist: 2.2 } }]
      : []),
    ...(acidTowerEarly && count(state, 'prism_relay') < 1
      ? [{ type: 'prism_relay', opts: { anchor: acidTowerEarly.tile, maxAnchorDist: 1.55 } }]
      : []),
    ...(acidTowerEarly && count(state, 'accelerator') < 2
      ? [{ type: 'accelerator', opts: { anchor: acidTowerEarly.tile, maxAnchorDist: 2.2 } }]
      : []),
    ...(acidTowerEarly && count(state, 'atm') < 2
      ? [{ type: 'atm', opts: { anchor: acidTowerEarly.tile, maxAnchorDist: 2.2 } }]
      : []),
  ];
  for (const item of pureReagentEarlyPlan) {
    const c = getBuildCost(item.type);
    if (!c || (c.dream || 0) > 0 || !canAfford(state, c)) continue;
    const tile = pickTile(state, item.type, item.opts);
    if (!tile) continue;
    if (item.opts?.maxAnchorDist && item.opts?.anchor && dist(tile, item.opts.anchor) > item.opts.maxAnchorDist) continue;
    if (buildAt(state, item.type, tile)) return true;
  }
  const pureReagentUpgradeable = state.buildings
    .filter((b) => {
      const uc = getUpgradeCost(b);
      return uc && uc.kind === 'level' && (uc.dream || 0) === 0 && (uc.reagent || 0) > 0 && canAfford(state, uc);
    })
    .sort((a, b) => {
      const prio = (t) => (t === 'dream_mine' ? 0 : (t === 'neutralizer' || t === 'repair_bot' ? 1 : 2));
      return prio(a.type) - prio(b.type) || (a.level || 1) - (b.level || 1);
    });
  if (pureReagentUpgradeable.length > 0 && p.bedLevel >= 2) {
    // 预留少量试剂给门/床/研究，多余试剂直接升级纯试剂设施
    const reagentReserve = Math.max(
      (doorCost?.reagent || 0) * (p.doorLevel < desiredDoor ? 1 : 0.4),
      (bedCost?.reagent || 0) * (p.doorLevel >= gate ? 0.6 : 0),
    );
    const pick = pureReagentUpgradeable[0];
    const uc = getUpgradeCost(pick);
    if (pick.type === 'dream_mine' || p.reagent - (uc?.reagent || 0) >= reagentReserve) {
      if (upgradeBuilding(state, pick.id).ok) return true;
    }
  }

  // 3) 层析仪 + 经济 ROI 滚雪球（床 Lv.1..10 / 矿机 Lv.1..10 / 层析仪 Lv.1..7）
  const targetAnalyzers = p.bedLevel >= 7 ? 4 : (p.bedLevel >= 5 ? 3 : (p.bedLevel >= 3 ? 2 : 1));
  if (count(state, 'analyzer') < targetAnalyzers) {
    const cost = getBuildCost('analyzer');
    if (canAfford(state, cost)) {
      const id = buildAt(state, 'analyzer', pickTile(state, 'analyzer', { awayFromDoor: true }));
      if (id) return true;
    }
  }
  if (count(state, 'dream_mine') === 0 && p.bedLevel >= 2) {
    const cost = getBuildCost('dream_mine');
    if (canAfford(state, cost)) {
      const id = buildAt(state, 'dream_mine', pickTile(state, 'dream_mine', { awayFromDoor: true }));
      if (id) return true;
    }
  }

  // 3.1) 旗舰酸炮阶段同步压力：避免死等经济把酸炮卡在 1 阶
  const desiredAcidStage = Math.min(6, Math.max(1, Math.floor((p.bedLevel + 1) / 2)));
  if (state.acidUnlocked < desiredAcidStage) {
    const leadAcid = state.buildings
      .filter((b) => b.type === 'acid')
      .sort((a, b) => (b.stage * 10 + b.level) - (a.stage * 10 + a.level))[0];
    if (leadAcid) {
      const c = getUpgradeCost(leadAcid);
      if (c && canAfford(state, c)) {
        const res = c.kind === 'evolve' ? evolveAcid(state, leadAcid.id) : upgradeBuilding(state, leadAcid.id);
        if (res?.ok) return true;
      }
      if (c && canReserve(state, c, rates, 18, 22)) return false;
    }
  }

  const econOptions = [];
  if (bedCost && (!gate || p.doorLevel >= gate)) {
    const gain = (CONFIG.bed.income[bedCost.nextLevel] || 0) - (CONFIG.bed.income[p.bedLevel] || 0);
    const eff = (bedCost.dream || 0) + (bedCost.reagent || 0) * 16;
    econOptions.push({ kind: 'bed', cost: bedCost, score: (gain / Math.max(1, eff)) * 1.3 });
  }
  const targetMines = Math.min(4, Math.floor(p.bedLevel / 2) + 1);
  if (count(state, 'dream_mine') < targetMines && freeTiles(state).length > 0) {
    const mc = getBuildCost('dream_mine');
    const eff = mc ? (mc.dream || 0) + (mc.reagent || 0) * 16 : 0;
    if (mc) econOptions.push({ kind: 'buildMine', cost: mc, score: 4 / Math.max(1, eff) });
  }
  for (const m of state.buildings.filter((b) => b.type === 'dream_mine' && b.level < 10)) {
    const uc = getUpgradeCost(m);
    if (!uc) continue;
    const gain = (getBuildingStats({ ...m, level: uc.nextLevel })?.dreamPerSec || 0) - (getBuildingStats(m)?.dreamPerSec || 0);
    const eff = (uc.dream || 0) + (uc.reagent || 0) * 16;
    const lag = m.level <= p.bedLevel - 2 ? 2.0 : 1.0;
    econOptions.push({ kind: 'up', b: m, cost: uc, score: (gain / Math.max(1, eff)) * lag });
  }
  for (const a of state.buildings.filter((b) => b.type === 'analyzer' && b.level < 7)) {
    const uc = getUpgradeCost(a);
    if (!uc) continue;
    const gain = ((getBuildingStats({ ...a, level: uc.nextLevel })?.reagentPerSec || 0) - (getBuildingStats(a)?.reagentPerSec || 0)) * 18;
    econOptions.push({ kind: 'up', b: a, cost: uc, score: gain / Math.max(1, uc.dream || 1) });
  }
  econOptions.sort((a, b) => b.score - a.score);
  for (const e of econOptions) {
    if (e.kind === 'bed' && canAfford(state, e.cost) && upgradeBed(state).ok) return true;
    if (e.kind === 'buildMine' && canAfford(state, e.cost) && buildAt(state, 'dream_mine', pickTile(state, 'dream_mine', { awayFromDoor: true }))) return true;
    if (e.kind === 'up' && canAfford(state, e.cost) && upgradeBuilding(state, e.b.id).ok) return true;
    if (e.kind === 'bed' && canReserve(state, e.cost, rates, 18, 20)) return false;
  }

  // 3.5) 高阶段酸系解锁后置换掉旧 Stage 1-2 酸系炮台
  if (state.acidUnlocked >= 3 && count(state, 'acid') >= 2) {
    const outdated = state.buildings.find((b) => b.type === 'acid' && b.stage <= state.acidUnlocked - 2);
    if (outdated) {
      const s = sellBuilding(state, outdated.id);
      if (s?.ok) return true;
    }
  }

  // 3.6) 盲盒抽奖（有免费券或经济充裕时抽 1 个）
  const free = freeTiles(state);
  if (free.length >= 2) {
    const bb = getPlayerBlindBoxInfo(state);
    if (bb.freeCharges > 0 || (bb.cooldown <= 0 && p.bedLevel >= 2 && p.dream >= bb.cost.dream * 2.1 && state.nightElapsed > 0)) {
      if (canAfford(state, bb.cost)) {
        const tile = pickTile(state, 'blind_box', { awayFromDoor: true });
        if (tile && build(state, 'blind_box', {}, tile)?.ok) return true;
      }
    }
  }

  // 4) 主炮：随床位动态扩建高阶段酸炮
  const acidCount = count(state, 'acid');
  const maxAcids = strategy === 'acid' ? 8 : Math.min(7, 1 + p.bedLevel);
  if (acidCount < maxAcids) {
    const stage = highestAcid(state);
    const cost = getAcidBuildCost(stage);
    if (canAfford(state, cost)) {
      const stats = getAcidStats(stage, 1);
      const tile = pickTile(state, 'acid', { maxDoor: stats.range - 0.05 });
      const id = buildAt(state, 'acid', tile, stage);
      if (id) return true;
    }
  }

  // 5) 特化与主炮补充（混合构建急冻/电弧/氧化/络合/碱金属）
  if (strategy !== 'acid') {
    const hasSummoner = (state.activeNightmares || []).some((n) => n && (n.type === 'formaldehyde' || n.type === 'mercury'));
    const specialPlan = strategy === 'mixed'
      ? (hasSummoner
        ? [
          { type: 'alkali', limit: 1 },
          { type: 'cryo_turret', limit: 1 },
          { type: 'tesla_coil', limit: 1 },
          { type: 'oxid', limit: 1 },
          { type: 'chelate', limit: 1 },
        ]
        : [
          { type: 'cryo_turret', limit: 1 },
          { type: 'tesla_coil', limit: 1 },
          { type: 'oxid', limit: 1 },
          { type: 'chelate', limit: 1 },
          { type: 'alkali', limit: 1 },
        ])
      : [{ type: strategy, limit: 3 }];
    for (const plan of specialPlan) {
      if (count(state, plan.type) >= plan.limit) continue;
      const cost = getBuildCost(plan.type);
      if (canAfford(state, cost)) {
        const range = (plan.type === 'oxid' || plan.type === 'chelate' || plan.type === 'alkali')
          ? 3.8
          : (getSpecialStats(plan.type, 1).range || 3);
        const tile = pickTile(state, plan.type, { maxDoor: range - 0.1 });
        if (buildAt(state, plan.type, tile)) return;
      }
    }
  }

  // 6) 反应与功能设备
  const acidTower = state.buildings.find((b) => b.type === 'acid');
  if (acidTower && count(state, 'prism_relay') < 1) {
    const cost = getBuildCost('prism_relay');
    if (canAfford(state, cost)) {
      const tile = pickTile(state, 'prism_relay', { anchor: acidTower.tile });
      if (tile && dist(tile, acidTower.tile) <= 1.55 && buildAt(state, 'prism_relay', tile)) return;
    }
  }
  if (count(state, 'repair_bot') < 1) {
    const cost = getBuildCost('repair_bot');
    if (canAfford(state, cost)) {
      const tile = pickTile(state, 'repair_bot', { maxDoor: 3.5 });
      if (buildAt(state, 'repair_bot', tile)) return;
    }
  }
  if (count(state, 'thorns_grid') < 1) {
    const cost = getBuildCost('thorns_grid');
    if (canAfford(state, cost)) {
      const tile = pickTile(state, 'thorns_grid', { maxDoor: 3.0 });
      if (buildAt(state, 'thorns_grid', tile)) return;
    }
  }
  if (count(state, 'emp_beacon') < 1) {
    const cost = getBuildCost('emp_beacon');
    if (canAfford(state, cost)) {
      const tile = pickTile(state, 'emp_beacon', { maxDoor: 4.0 });
      if (buildAt(state, 'emp_beacon', tile)) return;
    }
  }
  const catalystCount = count(state, 'catalyst');
  if (acidTower && catalystCount < 2) {
    const cost = getBuildCost('catalyst');
    if (canAfford(state, cost)) {
      const tile = pickTile(state, 'catalyst', { anchor: acidTower.tile });
      if (tile && dist(tile, acidTower.tile) <= 2.2 && buildAt(state, 'catalyst', tile)) return;
    }
  }
  if (count(state, 'condenser') < 1) {
    const cost = getBuildCost('condenser');
    if (canAfford(state, cost)) {
      const tile = pickTile(state, 'condenser', { maxDoor: 3.5 });
      if (buildAt(state, 'condenser', tile)) return;
    }
  }
  const condenser = state.buildings.find((b) => b.type === 'condenser');
  if (condenser && count(state, 'vent') < 1) {
    const cost = getBuildCost('vent');
    if (canAfford(state, cost)) {
      const tile = pickTile(state, 'vent', { anchor: condenser.tile });
      if (tile && dist(tile, condenser.tile) <= 3.2 && buildAt(state, 'vent', tile)) return;
    }
  }
  if (count(state, 'neutralizer') < 1) {
    const cost = getBuildCost('neutralizer');
    if (canAfford(state, cost)) {
      const tile = pickTile(state, 'neutralizer', { maxDoor: 3.0 });
      if (buildAt(state, 'neutralizer', tile)) return;
    }
  }
  if (count(state, 'accelerator') < 2) {
    const cost = getBuildCost('accelerator');
    if (canAfford(state, cost)) {
      const tile = pickTile(state, 'accelerator', { anchor: acidTower?.tile });
      if (tile) {
        const id = buildAt(state, 'accelerator', tile);
        if (id) return;
      }
    }
  }
  if (count(state, 'atm') < 2) {
    const cost = getBuildCost('atm');
    if (canAfford(state, cost)) {
      const tile = pickTile(state, 'atm', { anchor: acidTower?.tile });
      if (tile) {
        const id = buildAt(state, 'atm', tile);
        if (id) return;
      }
    }
  }

  // 7) 升级塔/设备
  return maybeUpgradeTowers(state, strategy);
}

function runSeed(seed) {
  const state = createRun({ roomId: ROOM_ID, difficulty: DIFFICULTY, seed, autoBed: !CORRIDOR });
  let actionClock = 0;
  let lastAction = -1;
  const dt = 0.2;
  let maxPressure = 1;
  let worstDoor = 1;
  let aiShowerUses = 0;
  const lastShowerReady = new Map();
  let aiMaxBed = 1;
  let aiMaxDoor = 1;
  let aiMaxAcid = 1;
  let aiAvgBedSum = 0;
  let minAiAliveBeforeLv14 = state.roommates.length;
  let aiAliveAtLv14 = null;
  let reachedLv14 = false;

  while ((state.phase === 'prep' || state.phase === 'night') && state.now < 2400) {
    step(state, dt);
    actionClock += dt;
    maxPressure = Math.max(maxPressure, state.pressure.level);
    worstDoor = Math.min(worstDoor, state.player.doorHp / state.player.doorMaxHp);
    const curAliveAi = state.roommates.filter((rm) => rm.alive).length;
    if (state.pressure.level < 14) {
      minAiAliveBeforeLv14 = Math.min(minAiAliveBeforeLv14, curAliveAi);
    } else if (!reachedLv14) {
      reachedLv14 = true;
      aiAliveAtLv14 = curAliveAi;
    }
    for (const rm of state.roommates) {
      if ((rm.bedLevel || 1) > aiMaxBed) aiMaxBed = rm.bedLevel || 1;
      if ((rm.doorLevel || 1) > aiMaxDoor) aiMaxDoor = rm.doorLevel || 1;
      if ((rm.acidUnlocked || 1) > aiMaxAcid) aiMaxAcid = rm.acidUnlocked || 1;
      const prevReady = lastShowerReady.get(rm.id) || 0;
      if ((rm.showerReadyAt || 0) > prevReady + 0.1) {
        lastShowerReady.set(rm.id, rm.showerReadyAt);
        aiShowerUses += 1;
      }
    }
    if (actionClock - lastAction >= 0.5) {
      lastAction = actionClock;
      try {
        for (let k = 0; k < 3; k += 1) {
          if (!act(state, STRATEGY)) break;
        }
      } catch (error) { /* keep sim running */ }
    }
  }
  const aliveMates = state.roommates.filter((rm) => rm.alive);
  for (const rm of state.roommates) aiAvgBedSum += (rm.bedLevel || 1);
  return {
    seed,
    outcome: state.result?.outcome || 'timeout',
    reason: state.result?.reason || '',
    night: Math.round(state.nightElapsed),
    door: Math.round(state.player.doorHp),
    worstDoor: +(worstDoor * 100).toFixed(1),
    level: maxPressure,
    kills: state.stats.kills,
    damage: Math.round(state.stats.damageDealt),
    buildings: state.buildings.length,
    acid: state.acidUnlocked,
    reactions: state.reactions.length,
    grade: state.result?.grade || '-',
    aiMaxBed,
    aiMaxDoor,
    aiMaxAcid,
    aiShowerUses,
    aiAlive: aliveMates.length,
    minAiBefore14: minAiAliveBeforeLv14,
    aiAt14: aiAliveAtLv14 == null ? aliveMates.length : aiAliveAtLv14,
    aiAvgBed: +(aiAvgBedSum / Math.max(1, state.roommates.length)).toFixed(1),
  };
}

export function runCli() {
  const results = [];
  for (let i = 0; i < RUNS; i += 1) {
    const seed = 1009 + i * 7919;
    results.push(runSeed(seed));
  }
  const wins = results.filter((r) => r.outcome === 'victory').length;
  const defeats = results.filter((r) => r.outcome === 'defeat').length;
  const timeouts = RUNS - wins - defeats;
  const winRate = wins / Math.max(1, RUNS);
  const minAiBefore14Worst = Math.min(...results.map((r) => r.minAiBefore14));
  const avg = (key) => (results.reduce((sum, r) => sum + r[key], 0) / results.length).toFixed(1);
  console.log(`\n${DIFFICULTY} / ${STRATEGY}${AFK ? ' / AFK' : ''} / ${ROOM_ID} / ${RUNS} seeds`);
  console.log(`wins ${wins}/${RUNS} (${(winRate * 100).toFixed(0)}%) · defeats ${defeats} · timeout ${timeouts}`);
  console.log(`avg night ${avg('night')}s · avg pressure Lv${avg('level')} · avg kills ${avg('kills')} · avg damage ${avg('damage')} · avg worst door ${avg('worstDoor')}% · avg buildings ${avg('buildings')}`);
  console.log(`AI roommates: avgMaxBed Lv.${avg('aiMaxBed')} (avgBed ${avg('aiAvgBed')}) · avgMaxDoor Lv.${avg('aiMaxDoor')} · avgMaxAcid S.${avg('aiMaxAcid')} · avgShowers ${avg('aiShowerUses')} · avgAlive ${avg('aiAlive')} · minAliveBeforeLv14 ${minAiBefore14Worst} (avg ${avg('minAiBefore14')})`);
  console.table(results.map((r) => ({
    seed: r.seed, outcome: r.outcome, night: r.night, door: r.door, worstDoor: r.worstDoor,
    Lv: r.level, kills: r.kills, acid: r.acid, reactions: r.reactions, grade: r.grade,
    aiBed: r.aiMaxBed, aiDoor: r.aiMaxDoor, aiAcid: r.aiMaxAcid, aiPre14: r.minAiBefore14, aiEnd: r.aiAlive,
  })));

  if (ASSERT_MODE) {
    const targetKey = AFK ? 'afk' : DIFFICULTY;
    const errors = [];
    if (timeouts > 0) errors.push(`存在 ${timeouts} 局 timeout`);
    if (AFK && winRate > 0) {
      errors.push(`afk 胜率 ${(winRate * 100).toFixed(1)}% 应为 0%`);
    }
    if (!AFK && minAiBefore14Worst < BALANCE_TARGETS.minAiAliveBeforeLv14) {
      errors.push(`${targetKey} 存在梦魇 Lv.14 之前 AI 全灭（最低存活 ${minAiBefore14Worst}）`);
    }
    if (errors.length > 0) {
      console.error(`[balance-sim] FAIL: ${errors.join('; ')}`);
      process.exit(1);
    }
    console.log(`[balance-sim] PASS: ${targetKey} 胜率 ${(winRate * 100).toFixed(1)}%（无通关率上限），0 timeout，Lv.14 前最低存活 AI=${minAiBefore14Worst}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  runCli();
}

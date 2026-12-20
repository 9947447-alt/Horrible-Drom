// 建造 / 升级 / 拆除 / 酸系进阶 / 盲盒放置与建造上限。

import {
  CONFIG,
  getBuildDef,
  getBuildCost,
  getBuildingLabel,
  getSeriesMeta,
  getSeriesUnlocked,
  getSpecialFacilityDef,
  getUpgradeCost,
  isSeriesTowerType,
  isSpecialFacilityType,
  setSeriesUnlocked,
} from '../content/index.js';
import { getInternals, nextBuildingId } from './internals.js';
import { pushEvent, pushFx } from './fx.js';
import { buildingById, checkTile } from './geometry.js';
import {
  addInvested,
  canPayCost,
  ensureInBed,
  ensurePlayable,
  getPlayerBlindBoxInfo,
  investedRefund,
  payCost,
  refreshPlayerDoorMaxHp,
  refundCost,
} from './economy.js';
import { recomputeReactions } from './reactions.js';

export function buildStarterBuilding(room, rolledStarter = null) {
  const starter = rolledStarter || (room && room.starter);
  if (!starter) return null;
  const isSpecial = isSpecialFacilityType(starter.type);
  const cost = isSpecial
    ? { dream: 0, reagent: 0 }
    : (getBuildCost(starter.type, { stage: starter.stage || 1 }) || { dream: 0, reagent: 0 });
  const building = {
    id: 'b-1',
    type: starter.type,
    level: starter.level || 1,
    tile: { x: starter.tile.x, y: starter.tile.y },
    disabledUntil: 0,
    overheat: 0,
    immuneUntil: 0,
    isStarter: true,
    starter: true, // 旧字段兼容别名
    invested: { dream: cost.dream || 0, reagent: cost.reagent || 0 },
  };
  if (isSeriesTowerType(starter.type)) building.stage = starter.stage || 1;
  return building;
}

export function getBuildLimit(state, type) {
  const def = getBuildDef(type);
  if (!def) return { current: 0, max: 0 };
  const current = state.buildings.filter((building) => building.type === type).length;
  const max = Number.isFinite(def.maxCount) ? def.maxCount : null;
  return { current, max };
}

export function getAvailableAcidStages(state, type = 'acid') {
  const unlocked = getSeriesUnlocked(state, type);
  const stages = [];
  for (let stage = 1; stage <= unlocked; stage += 1) stages.push(stage);
  return stages;
}

// 建造预检查：UI 可用它给按钮生成 disabled 原因
export function checkBuild(state, type, options = {}, tile) {
  const playable = ensurePlayable(state);
  if (!playable.ok) return playable;
  const inBed = ensureInBed(state);
  if (!inBed.ok) return inBed;
  const def = getBuildDef(type);
  if (!def) return { ok: false, error: '未知的建筑类型' };
  if (def.buyable === false) {
    return { ok: false, error: `${def.name}无法直接购买，仅可从随机起始房或盲盒开出` };
  }

  const opts = options || {};
  if (type === 'blind_box') {
    const info = getPlayerBlindBoxInfo(state);
    if (info.freeCharges <= 0 && info.cooldown > 0) {
      return { ok: false, error: `盲盒冷却中（${Math.ceil(info.cooldown)} 秒）` };
    }
    const tileCheck = checkTile(state, tile);
    if (!tileCheck.ok) return tileCheck;
    const afford = canPayCost(state, info.cost);
    if (!afford.ok) return afford;
    return {
      ok: true,
      stage: 1,
      cost: info.cost,
      regularCost: info.regularCost,
      isFreeMini: info.freeCharges > 0,
      def,
      limit: { current: 0, max: null },
    };
  }

  let stage = 1;
  if (isSeriesTowerType(type)) {
    const unlocked = getSeriesUnlocked(state, type);
    const meta = getSeriesMeta(type);
    stage = opts.stage ?? unlocked;
    if (!Number.isInteger(stage) || stage < 1 || stage > meta.stages.length) {
      return { ok: false, error: `非法的${meta.label}阶段` };
    }
    if (stage > unlocked) {
      return { ok: false, error: `${meta.label}第 ${stage} 阶段尚未解锁（当前解锁 ${unlocked} 阶）` };
    }
  }
  const limit = getBuildLimit(state, type);
  if (limit.max !== null && limit.current >= limit.max) {
    return { ok: false, error: `${def.name}最多只能放置 ${limit.max} 座` };
  }
  const tileCheck = checkTile(state, tile);
  if (!tileCheck.ok) return tileCheck;
  const cost = isSeriesTowerType(type) ? getBuildCost(type, { stage }) : getBuildCost(type);
  if (!cost) return { ok: false, error: '该建筑缺少造价配置' };
  const afford = canPayCost(state, cost);
  if (!afford.ok) return afford;
  return { ok: true, stage, cost, def, limit };
}

export function build(state, type, options = {}, tile) {
  const check = checkBuild(state, type, options, tile);
  if (!check.ok) return check;
  payCost(state, check.cost);

  if (type === 'blind_box') {
    const internals = getInternals(state);
    if (check.isFreeMini) {
      internals.player.freeBlindBoxes = Math.max(0, (internals.player.freeBlindBoxes || 0) - 1);
    } else {
      internals.player.blindBoxReadyAt = state.now + (CONFIG.blindBox?.cooldown || 12);
    }
    state.player.freeBlindBoxes = internals.player.freeBlindBoxes || 0;
    state.player.blindBoxReadyAt = internals.player.blindBoxReadyAt || 0;
    const paidDream = check.isFreeMini
      ? Math.round((check.regularCost?.dream || CONFIG.blindBox.baseCost) * 0.5)
      : (check.cost.dream || 0);
    const box = {
      id: nextBuildingId(state),
      type: 'blind_box',
      level: 1,
      tile: { x: tile.x, y: tile.y },
      disabledUntil: 0,
      overheat: 0,
      immuneUntil: 0,
      isStarter: false,
      starter: false,
      invested: { dream: check.isFreeMini ? 0 : (check.cost.dream || 0), reagent: 0 },
      openAt: state.now + (CONFIG.blindBox?.openDelay || 0.65),
      paidDream,
      isFreeMini: Boolean(check.isFreeMini),
      bedLevelAtOpen: state.player.bedLevel || 1,
    };
    state.buildings.push(box);
    state.stats.builds += 1;
    pushEvent(state, check.isFreeMini ? '拆开一枚免费迷你盲盒！' : '放下未知试剂盲盒，正在开启……', 'build');
    pushFx(state, {
      kind: 'text',
      space: 'tile',
      x: box.tile.x,
      y: box.tile.y,
      text: '盲盒开启中',
      color: check.def.accent || '#ff9af2',
      ttl: 0.75,
    });
    return { ok: true, id: box.id, isBlindBox: true };
  }

  const building = {
    id: nextBuildingId(state),
    type,
    level: 1,
    tile: { x: tile.x, y: tile.y },
    disabledUntil: 0,
    overheat: 0,
    immuneUntil: 0,
    isStarter: false,
    starter: false, // 旧字段兼容别名
    invested: { dream: check.cost.dream || 0, reagent: check.cost.reagent || 0 },
  };
  if (isSeriesTowerType(type)) building.stage = check.stage;
  state.buildings.push(building);
  state.stats.builds += 1;
  pushEvent(state, `建成 ${getBuildingLabel(building)}。`, 'build');
  pushFx(state, {
    kind: 'text',
    space: 'tile',
    x: building.tile.x,
    y: building.tile.y,
    text: getBuildingLabel(building),
    color: check.def.accent || '#9ee7d8',
    ttl: 1.2,
  });
  recomputeReactions(state);
  return { ok: true, id: building.id, stage: building.stage };
}

export function upgradeBuilding(state, id) {
  const playable = ensurePlayable(state);
  if (!playable.ok) return playable;
  const inBed = ensureInBed(state);
  if (!inBed.ok) return inBed;
  const building = buildingById(state, id);
  if (!building) return { ok: false, error: '找不到该装置' };
  const cost = getUpgradeCost(building);
  if (!cost) return { ok: false, error: '该装置已达到最高等级' };
  if (cost.kind !== 'level') {
    return { ok: false, error: '系列主炮到达 III 级后需要使用「进阶」研究下一阶段' };
  }
  const afford = canPayCost(state, cost);
  if (!afford.ok) return afford;
  payCost(state, cost);
  addInvested(building, cost);
  building.level = cost.nextLevel;
  if (building.type === 'titanium_seal_pump') {
    refreshPlayerDoorMaxHp(state, false);
  }
  pushEvent(state, `${getBuildingLabel(building)} 升级完成。`, 'upgrade');
  pushFx(state, {
    kind: 'text',
    space: 'tile',
    x: building.tile.x,
    y: building.tile.y,
    text: `Lv.${building.level}`,
    color: '#ffe27a',
    ttl: 1,
  });
  recomputeReactions(state);
  return { ok: true, id: building.id, level: building.level };
}

export function sellBuilding(state, id) {
  const playable = ensurePlayable(state);
  if (!playable.ok) return playable;
  const inBed = ensureInBed(state);
  if (!inBed.ok) return inBed;
  const index = state.buildings.findIndex((building) => building.id === id);
  if (index < 0) return { ok: false, error: '找不到该装置' };
  const building = state.buildings[index];
  const refund = investedRefund(building);
  refundCost(state, refund);
  state.buildings.splice(index, 1);
  if (building.type === 'titanium_seal_pump') {
    refreshPlayerDoorMaxHp(state, false);
  }
  const special = isSpecialFacilityType(building.type) ? getSpecialFacilityDef(building.type) : null;
  const extraTag = special && special.rarity === 'N' ? '（清理废品）' : '';
  const refundText = refund.dream > 0 && refund.reagent > 0
    ? `返还梦能 ${refund.dream} · 试剂 ${refund.reagent}`
    : (refund.reagent > 0 ? `返还试剂 ${refund.reagent}` : `返还梦能 ${refund.dream}`);
  pushEvent(
    state,
    `拆除 ${getBuildingLabel(building)}${extraTag}，${refundText}。`,
    'sell',
  );
  if (refund.dream > 0) {
    pushFx(state, {
      kind: 'yield',
      resource: 'dream',
      space: 'tile',
      x: building.tile.x,
      y: building.tile.y - 0.2,
      text: `+${refund.dream}`,
      color: '#ffc75a',
      ttl: 1,
    });
  } else if (refund.reagent > 0) {
    pushFx(state, {
      kind: 'yield',
      resource: 'reagent',
      space: 'tile',
      x: building.tile.x,
      y: building.tile.y - 0.2,
      text: `+${refund.reagent}`,
      color: '#63f2cf',
      ttl: 1,
    });
  }
  recomputeReactions(state);
  return { ok: true, id: building.id, refund };
}

/**
 * 酸系进阶：III 级酸塔花费研究成本进入下一阶段，同时提升全局解锁阶段。
 * 任意已解锁阶段的 III 级酸塔都可以进阶（不会降低 acidUnlocked）。
 */
export function evolveAcid(state, id) {
  const playable = ensurePlayable(state);
  if (!playable.ok) return playable;
  const inBed = ensureInBed(state);
  if (!inBed.ok) return inBed;
  const building = buildingById(state, id);
  if (!building) return { ok: false, error: '找不到该装置' };
  if (!isSeriesTowerType(building.type)) return { ok: false, error: '只有系列主炮可以进阶' };
  const meta = getSeriesMeta(building.type);
  if (building.level < CONFIG.acid.maxTier) {
    return { ok: false, error: `${meta.short}炮台需要先升到 III 级才能进阶` };
  }
  const cost = getUpgradeCost(building);
  if (!cost || cost.kind !== 'evolve') return { ok: false, error: '已经是最高阶段' };
  const afford = canPayCost(state, cost);
  if (!afford.ok) return afford;
  payCost(state, cost);
  addInvested(building, cost);
  const previousStage = building.stage;
  building.stage = cost.nextStage;
  building.level = 1;
  const unlocked = setSeriesUnlocked(state, building.type, cost.nextStage);
  pushEvent(
    state,
    `${meta.label}研究完成：${getBuildingLabel(building)}（第 ${previousStage} → ${cost.nextStage} 阶段）。`,
    'upgrade',
  );
  pushFx(state, {
    kind: 'skill',
    space: 'tile',
    x: building.tile.x,
    y: building.tile.y,
    text: cost.nextName || `阶段 ${cost.nextStage}`,
    color: meta.accent || '#b8e37a',
    ttl: 1.6,
  });
  recomputeReactions(state);
  return {
    ok: true,
    id: building.id,
    stage: building.stage,
    acidUnlocked: state.acidUnlocked,
    oxidUnlocked: state.oxidUnlocked,
    chelateUnlocked: state.chelateUnlocked,
    alkaliUnlocked: state.alkaliUnlocked,
    seriesUnlocked: unlocked,
  };
}

export function getBuildingById(state, id) {
  return buildingById(state, id);
}

// 实验台建造抽屉：分栏式炮台/设备抽屉、多系列炮台阶段切换、就地更新不吞点击、实时档案预览与费用校验。
// 所有名称与数值均从 src/content/ 读取，不在 UI 中硬编码。

import {
  CONFIG, TOWER_SERIES, ACID_STAGES, SPECIAL_TOWERS, DEVICES, BLIND_BOX_DEF, REACTIONS,
  isSeriesTowerType, getSeriesMeta, getSeriesStages, getSeriesStage, getSeriesBuildCost, getSeriesUnlocked,
  getBuildDef, getBuildCost, getSpecialDef, getSpecialStats, getSpecialUpgradeCost,
  getDeviceDef, getDeviceStats, getDeviceUpgradeCost, getBlindBoxCost,
  getRoom, getRoomFloorMeta, roman,
} from '../content/index.js';
import { icon } from './icons.js';
import {
  esc, fmtNum, fmtPct, costHtml, costText, disabledReasonForResource,
  damageTypeMeta, deviceEffectLine, reactionsForBuildingType, reactionRequiresText,
} from './kit.js';

const HOTKEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

const DEVICE_SUBCATEGORY = {
  dream_mine: 'economy',
  analyzer: 'economy',
  atm: 'economy',
  catalyst: 'buff',
  accelerator: 'buff',
  prism_relay: 'buff',
  condenser: 'control',
  vent: 'control',
  emp_beacon: 'control',
  neutralizer: 'defense',
  repair_bot: 'defense',
  thorns_grid: 'defense',
};

export const MOBILE_DOCK_TABS = [
  { id: 'tower', label: '炮台', icon: 'burst' },
  { id: 'economy', label: '产能', icon: 'dream_mine' },
  { id: 'buff', label: '增幅', icon: 'spark' },
  { id: 'control', label: '控场', icon: 'snow' },
  { id: 'defense', label: '护门', icon: 'shield' },
  { id: 'blindbox', label: '盲盒', icon: 'blind_box' },
];

export function getDockCatalog() {
  const seriesEntries = TOWER_SERIES.map((series, idx) => ({
    type: series.type,
    category: 'tower',
    subCategory: 'tower',
    isSeries: true,
    name: series.name,
    short: series.short,
    icon: series.icon,
    accent: series.accent,
    meta: '六阶段 · I–III',
    hotkey: HOTKEYS[idx] || '',
  }));
  const specialOffset = TOWER_SERIES.length;
  const specials = SPECIAL_TOWERS.map((def, idx) => ({
    type: def.type,
    category: 'tower',
    subCategory: 'tower',
    name: def.name,
    short: def.short || def.name,
    icon: def.icon || 'burst',
    accent: def.accent,
    meta: `Lv I–${roman(def.maxLevel || 10)}`,
    hotkey: HOTKEYS[specialOffset + idx] || '',
  }));
  const towers = seriesEntries.concat(specials);
  const deviceHotkeyOffset = towers.length;
  const devices = DEVICES.filter((def) => def.buyable !== false).map((def, idx) => ({
    type: def.type,
    category: 'device',
    subCategory: DEVICE_SUBCATEGORY[def.type] || 'economy',
    name: def.name,
    short: def.short || def.name,
    icon: def.icon || 'flask',
    accent: def.accent,
    meta: `I–${roman(def.maxLevel || 3)}${def.maxCount ? ` · 限${def.maxCount}` : ''}`,
    hotkey: HOTKEYS[deviceHotkeyOffset + idx] || '',
  }));
  const blindBox = {
    type: BLIND_BOX_DEF.type,
    category: 'blindbox',
    subCategory: 'blindbox',
    name: BLIND_BOX_DEF.name,
    short: BLIND_BOX_DEF.short || '盲盒',
    icon: BLIND_BOX_DEF.icon || 'blind_box',
    accent: BLIND_BOX_DEF.accent || '#ff9af2',
    meta: `全池抽奖 · 冷却 ${CONFIG.blindBox?.cooldown || 12}s`,
    hotkey: 'B',
  };
  return towers.concat(devices, [blindBox]);
}

export function getCatalogBySubCategory(subCategory) {
  return CATALOG.filter((item) => item.subCategory === subCategory);
}

const DEVICE_TYPE_SET = new Set(DEVICES.map((def) => def.type));

function deviceAuraRange(type, level = 1) {
  if (!DEVICE_TYPE_SET.has(type)) return 0;
  const stats = getDeviceStats(type, level);
  if (!stats) return 0;
  return Math.max(Number(stats.range) || 0, Number(stats.revealRange) || 0);
}

export function getNeighborReactionSuggestions(state, tile) {
  if (!state || !tile || !Number.isInteger(tile.x) || !Number.isInteger(tile.y)) return [];
  const buildings = (state.buildings || []).filter((b) => b && b.tile);
  const suggestions = [];
  const seen = new Set();
  const room = state.roomId ? getRoom(state.roomId) : null;
  const meta = room ? getRoomFloorMeta(room.id) : null;

  for (const def of REACTIONS) {
    if (!def || !Array.isArray(def.requires)) continue;
    if (def.id === 'neutralization_barrier') {
      if (meta?.doorPointLocal) {
        const dDoor = Math.hypot(tile.x - meta.doorPointLocal.x, tile.y - meta.doorPointLocal.y);
        const range = Number(getDeviceStats('neutralizer', 1)?.range) || 2.8;
        if (dDoor <= range + 1e-9 && !seen.has(`${def.id}:neutralizer`)) {
          seen.add(`${def.id}:neutralizer`);
          const neutralizerDef = getBuildDef('neutralizer');
          suggestions.push({
            reactionId: def.id,
            reactionName: def.name,
            accent: def.accent || '#c7e8a8',
            buildType: 'neutralizer',
            buildName: neutralizerDef?.name || '中和池',
          });
        }
      }
      continue;
    }
    const [aType, bType] = def.requires;
    for (const b of buildings) {
      const partner = b.type === aType ? bType : (b.type === bType ? aType : null);
      if (!partner) continue;
      const distTiles = Math.hypot(tile.x - b.tile.x, tile.y - b.tile.y);
      const radius = Math.max(1.42, deviceAuraRange(partner, 1), deviceAuraRange(b.type, b.level || 1));
      if (distTiles > radius + 1e-9) continue;
      const key = `${def.id}:${partner}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const partnerDef = isSeriesTowerType(partner) ? { name: getSeriesMeta(partner).name } : getBuildDef(partner);
      suggestions.push({
        reactionId: def.id,
        reactionName: def.name,
        accent: def.accent || '#ffc75a',
        buildType: partner,
        buildName: partnerDef?.name || partner,
      });
    }
  }
  return suggestions;
}

export { getBlindBoxUiInfo };

function getBlindBoxUiInfo(state) {
  const bedLevel = Math.max(1, Number(state && state.player && state.player.bedLevel) || 1);
  const now = Number(state && state.now) || 0;
  const hasVending = ((state && state.buildings) || []).some(
    (b) => b && b.type === 'blindbox_vending' && (Number(b.disabledUntil) || 0) <= now,
  );
  const freeCharges = Math.max(0, Number(state && state.player && state.player.freeBlindBoxes) || 0);
  const cooldown = Math.max(0, (Number(state && state.player && state.player.blindBoxReadyAt) || 0) - now);
  const regularCost = getBlindBoxCost(bedLevel, hasVending);
  return {
    cost: freeCharges > 0 ? { dream: 0, reagent: 0 } : regularCost,
    regularCost,
    cooldown,
    freeCharges,
    hasVending,
  };
}

const CATALOG = getDockCatalog();

function countBuildings(state, type) {
  const list = (state && state.buildings) || [];
  return list.filter((b) => b && b.type === type).length;
}

export function resolveSeriesStageChoice(state, seriesType = 'acid', preferredStage = null) {
  const unlocked = getSeriesUnlocked(state, seriesType);
  if (preferredStage != null) {
    return Math.max(1, Math.min(unlocked, Number(preferredStage) || 1));
  }
  let stage = unlocked;
  while (stage > 1 && disabledReasonForResource(state, getSeriesBuildCost(seriesType, stage))) {
    stage -= 1;
  }
  return stage;
}

export function resolveAcidStageChoice(state, preferredStage) {
  return resolveSeriesStageChoice(state, 'acid', preferredStage);
}

function compactEffectLine(item, stageOrStats) {
  if (!stageOrStats) return '';
  if (isSeriesTowerType(item.type)) {
    const mech = String(stageOrStats.mechanic || '').split('·')[0].trim();
    return `伤害 ${fmtNum(stageOrStats.baseDamage, 0)}${mech ? ` · ${mech}` : ''}`;
  }
  if (item.category === 'tower') {
    switch (item.type) {
      case 'cryo_turret': return `冷伤 ${fmtNum(stageOrStats.damage, 0)} · 减速冰封`;
      case 'tesla_coil': return `电伤 ${fmtNum(stageOrStats.damage, 0)} · 连锁破盾`;
      default: return `伤害 ${fmtNum(stageOrStats.damage, 0)} · 射程 ${fmtNum(stageOrStats.range, 1)}`;
    }
  }
  switch (item.type) {
    case 'dream_mine': return `产梦能 +${fmtNum(stageOrStats.dreamPerSec || 0, 1)}/s`;
    case 'analyzer': return `产试剂 +${fmtNum(stageOrStats.reagentPerSec || 0, 2)}/s`;
    case 'condenser': return `减速 ${fmtPct(stageOrStats.slowPct)} · 冷伤`;
    case 'vent': return `反隐 ${fmtNum(stageOrStats.revealRange || 0, 1)}格 · 减仇`;
    case 'catalyst': return `反应增效 +${fmtPct(stageOrStats.reactionBoost)}`;
    case 'neutralizer': return `修门 ${fmtNum(stageOrStats.repairPerSec || 0, 0)}/s · 减伤`;
    case 'accelerator': return `邻炮攻速 +${fmtPct(stageOrStats.attackSpeedBonus)}`;
    case 'atm': return `伤害转梦 ${fmtPct(stageOrStats.conversion)}`;
    case 'repair_bot': return `焊修门 ${fmtPct(stageOrStats.repairPctPerSec || 0, 1)}/s`;
    case 'thorns_grid': return `受击反伤 ${fmtPct(stageOrStats.reflectPct || 0)}`;
    case 'emp_beacon': return `电磁晕 ${fmtNum(stageOrStats.stunDuration || 0, 1)}s/${fmtNum(stageOrStats.pulseInterval || 8, 0)}s`;
    case 'prism_relay': return `邻炮射程 +${fmtNum(stageOrStats.rangeBonus || 0, 1)}格`;
    default: return deviceEffectLine(item.type, stageOrStats);
  }
}

export function cardBuildInfo(item, state, preferredStage = null) {
  if (isSeriesTowerType(item.type)) {
    const meta = getSeriesMeta(item.type);
    const unlocked = getSeriesUnlocked(state, item.type);
    const activeStage = resolveSeriesStageChoice(state, item.type, preferredStage);
    const stage = getSeriesStage(item.type, activeStage);
    const cost = getSeriesBuildCost(item.type, activeStage);
    return {
      name: item.name,
      activeStage,
      stageName: stage.name,
      badge: `阶段 ${roman(activeStage)}/${roman(unlocked)}`,
      meta: compactEffectLine(item, stage),
      cost,
      accent: stage.accent || meta.accent,
      icon: stage.icon || meta.icon,
      typeMeta: `${meta.label} · ${damageTypeMeta(stage.damageType).name}`,
      statsLine: `伤害 ${fmtNum(stage.baseDamage, 1)} · 间隔 ${fmtNum(stage.baseInterval, 2)}s · 范围 ${fmtNum(stage.baseRange, 1)}`,
      mechanic: stage.mechanic,
      tip: `${stage.name}（${meta.label}阶段 ${activeStage}）：${stage.desc}`,
    };
  }

  if (item.type === 'blind_box') {
    const info = getBlindBoxUiInfo(state);
    const cdText = info.cooldown > 0.05 ? `冷却 ${Math.ceil(info.cooldown)}s` : '可随时投放';
    const badge = info.freeCharges > 0 ? `免费 x${info.freeCharges}` : (info.cooldown > 0.05 ? `${Math.ceil(info.cooldown)}s` : '');
    const meta = info.freeCharges > 0 ? `免费开启 · ${cdText}` : `随床翻倍 · ${cdText}`;
    return {
      name: BLIND_BOX_DEF.name,
      meta,
      badge,
      cost: info.cost,
      accent: BLIND_BOX_DEF.accent,
      icon: BLIND_BOX_DEF.icon || 'blind_box',
      typeMeta: '全物品盲盒',
      statsLine: 'SSR 5% · SR 13% · R 7% · N 15% · 三系列/特化塔/设备 42% · 暴击补给 18%',
      mechanic: BLIND_BOX_DEF.mechanic || '随床位翻倍，全池随机开出（含酸/氧化/络合三系列与特殊设施）',
      tip: `${BLIND_BOX_DEF.desc}（当前价 ${info.freeCharges > 0 ? '免费迷你盒' : costText(info.cost)}，12s 冷却）`,
    };
  }

  const def = getBuildDef(item.type);
  const cost = def && def.buildCost ? { ...def.buildCost } : null;
  let meta = '';
  let badge = '';
  let next = '';
  let statsLine = '';
  if (item.category === 'tower') {
    const special = getSpecialDef(item.type);
    const stats = getSpecialStats(item.type, 1);
    const up = getSpecialUpgradeCost(item.type, 1);
    if (up) next = `下级 ${roman(2)}：${costText(up)}`;
    meta = compactEffectLine(item, stats);
    statsLine = `伤害 ${fmtNum(stats.damage, 1)} · 间隔 ${fmtNum(stats.interval, 2)}s · 范围 ${fmtNum(stats.range, 1)}`;
    if (!meta && special) meta = `Lv I–${roman(special.maxLevel)}`;
  } else {
    const dev = getDeviceDef(item.type);
    const stats = getDeviceStats(item.type, 1);
    const count = countBuildings(state, item.type);
    badge = dev.maxCount ? `限 ${count}/${dev.maxCount}` : '';
    const up = getDeviceUpgradeCost(item.type, 1);
    if (up) next = `下级 ${roman(2)}：${costText(up)}`;
    meta = compactEffectLine(item, stats);
    statsLine = deviceEffectLine(item.type, stats);
  }
  const baseTip = def ? def.desc : item.name;
  return {
    name: def ? def.name : item.name,
    meta,
    badge,
    cost,
    accent: (def && def.accent) || item.accent,
    icon: (def && def.icon) || item.icon,
    typeMeta: def && def.damageType ? damageTypeMeta(def.damageType).name : '辅助设备',
    statsLine,
    mechanic: (def && def.mechanic) || '',
    tip: next ? `${baseTip}｜建造价 ${costText(cost)}；${next}` : baseTip,
  };
}

export function getBuildCardState(item, state, preferredStage = null) {
  if (!item) return { status: 'limit', label: '未知装置', reason: '未知装置' };
  if (isSeriesTowerType(item.type)) {
    const stage = resolveSeriesStageChoice(state, item.type, preferredStage);
    const targetCost = getSeriesBuildCost(item.type, stage);
    const targetReason = disabledReasonForResource(state, targetCost);
    if (!targetReason) return { status: 'ready', label: '可建造', reason: '' };
    const cheapest = getSeriesBuildCost(item.type, 1);
    const cheapestReason = disabledReasonForResource(state, cheapest);
    const reason = cheapestReason ? `最低阶段也造不起：${cheapestReason}` : targetReason;
    return { status: 'poor', label: targetReason, reason };
  }
  if (item.type === 'blind_box') {
    const info = getBlindBoxUiInfo(state);
    if (info.freeCharges > 0) {
      return { status: 'ready', label: `免费可开 x${info.freeCharges}`, reason: '' };
    }
    if (info.cooldown > 0.05) {
      const sec = Math.ceil(info.cooldown);
      return { status: 'cooldown', label: `冷却 ${sec}s`, reason: `盲盒冷却中（还剩 ${sec}s）` };
    }
    const resReason = disabledReasonForResource(state, info.cost);
    if (resReason) return { status: 'poor', label: resReason, reason: resReason };
    return { status: 'ready', label: '可建造', reason: '' };
  }
  const def = getBuildDef(item.type);
  if (!def) return { status: 'limit', label: '未知装置', reason: '未知装置' };
  const count = countBuildings(state, item.type);
  if (def.maxCount && count >= def.maxCount) {
    return {
      status: 'limit',
      label: `已达上限 ${count}/${def.maxCount}`,
      reason: `已达数量上限（${count}/${def.maxCount}）`,
    };
  }
  const resReason = disabledReasonForResource(state, def.buildCost);
  if (resReason) return { status: 'poor', label: resReason, reason: resReason };
  return { status: 'ready', label: '可建造', reason: '' };
}

export function unavailableReason(item, state, preferredStage = null) {
  return getBuildCardState(item, state, preferredStage).reason;
}

export function getItemPreviewRange(item, state, preferredStage = null) {
  if (!item) return { value: 0, label: '' };
  if (isSeriesTowerType(item.type)) {
    const stageNum = resolveSeriesStageChoice(state, item.type, preferredStage);
    const stage = getSeriesStage(item.type, stageNum);
    const value = Number(stage?.baseRange) || 0;
    return { value, label: value > 0 ? '射程' : '' };
  }
  if (item.category === 'tower') {
    const stats = getSpecialStats(item.type, 1);
    const value = Number(stats?.range) || 0;
    return { value, label: value > 0 ? '射程' : '' };
  }
  if (item.category === 'device') {
    const stats = getDeviceStats(item.type, 1);
    const range = Number(stats?.range) || 0;
    const reveal = Number(stats?.revealRange) || 0;
    const value = Math.max(range, reveal);
    return { value, label: value > 0 ? (reveal > range ? '反隐范围' : '作用范围') : '' };
  }
  return { value: 0, label: '' };
}

export function getPlacementPreviewInfo(item, state, preferredStage = null, tile = undefined) {
  const targetTile = tile !== undefined
    ? tile
    : (state?.ui?.hoverTile || state?.ui?.pendingTile || null);
  const tileSuggestions = targetTile ? getNeighborReactionSuggestions(state, targetTile) : [];
  if (!item) {
    return {
      item: null,
      info: null,
      range: { value: 0, label: '' },
      cardState: null,
      tile: targetTile,
      tileSuggestions,
      matchingReactions: [],
      potentialReactions: [],
    };
  }
  const info = cardBuildInfo(item, state, preferredStage);
  const range = getItemPreviewRange(item, state, preferredStage);
  const cardState = getBuildCardState(item, state, preferredStage);
  const matchingReactions = tileSuggestions.filter((sug) => sug.buildType === item.type);
  const potentialReactions = reactionsForBuildingType(item.type);
  return {
    item,
    info,
    range,
    cardState,
    tile: targetTile,
    tileSuggestions,
    matchingReactions,
    potentialReactions,
  };
}

function setAttrIf(node, attr, active, value = '1') {
  if (!node) return;
  if (active) {
    if (node.getAttribute(attr) !== String(value)) node.setAttribute(attr, String(value));
  } else if (node.hasAttribute(attr)) {
    node.removeAttribute(attr);
  }
}

function buildCardHtml(item, state, hotkeyEnabled, selectedStage, contractActive = true) {
  const info = cardBuildInfo(item, state, selectedStage);
  const cardState = getBuildCardState(item, state, selectedStage);
  const reason = cardState.reason;
  const tip = reason ? `${reason}｜${info.tip}` : info.tip;
  const isSeries = isSeriesTowerType(item.type);
  const badgeHtml = isSeries
    ? `<span class="build-card__stage-btn" data-dock-series-badge="${esc(item.type)}"${item.type === 'acid' ? ' data-dock-acid-badge="1"' : ''} title="点击切换${esc(item.name)}阶段">阶段 ${roman(info.activeStage)}${icon('chevronDown', '', 11)}</span>`
    : `<span class="build-card__limit"${info.badge ? '' : ' hidden'}>${esc(info.badge || '')}</span>`;
  const keyHtml = hotkeyEnabled && item.hotkey
    ? `<span class="build-card__key">${esc(item.hotkey)}</span>`
    : '<span class="build-card__key" hidden></span>';
  const itemAttr = contractActive ? ` data-build-item="${esc(item.type)}"` : '';
  const costAttr = contractActive ? ' data-build-cost="1"' : '';
  const stateAttr = contractActive ? ` data-build-state="${esc(cardState.status)}"` : '';
  return `
    <button type="button" class="build-card${reason ? ' is-poor' : ''}${hotkeyEnabled ? '' : ' no-hotkey'}"
      data-dock-build="${esc(item.type)}"${itemAttr} data-tip="${esc(tip)}" title="${esc(tip)}"
      style="--card-accent:${esc(info.accent)}" aria-label="${esc(info.name)}，${esc(info.meta)}，${esc(cardState.label)}">
      <span class="build-card__top">
        <span class="build-card__icon">${icon(info.icon, '', 18)}</span>
        <span class="build-card__name">${esc(info.name)}</span>
        ${keyHtml}
      </span>
      <span class="build-card__meta">${esc(info.meta)}</span>
      <span class="build-card__foot">
        <span class="build-card__cost"${costAttr}>${info.cost && (info.cost.dream || info.cost.reagent) ? costHtml(info.cost) : `<span class="cost cost--free">${item.type === 'blind_box' ? '免费' : '—'}</span>`}</span>
        <span class="build-card__staterow">
          <span class="build-card__state is-${esc(cardState.status)}" data-state-code="${esc(cardState.status)}"${stateAttr}>${esc(cardState.label)}</span>
          ${badgeHtml}
        </span>
      </span>
    </button>`;
}

function stageRowHtml(seriesType, stage, unlocked, selectedStage, state) {
  const stageDef = getSeriesStage(seriesType, stage);
  const cost = getSeriesBuildCost(seriesType, stage);
  const isLocked = stage > unlocked;
  const isCurrent = !isLocked && stage === selectedStage;
  const reason = isLocked
    ? `未解锁 · ${getSeriesMeta(seriesType).label}研究到阶段 ${stage - 1} III 后可解锁`
    : disabledReasonForResource(state, cost);
  const tip = reason ? `${stageDef.name}：${reason}` : `${stageDef.name}：${stageDef.desc}`;
  const acidAttr = seriesType === 'acid' ? ` data-dock-acid="${stage}"` : '';
  return `
    <button type="button" class="stage-row${isLocked ? ' is-locked' : ''}${isCurrent ? ' is-current' : ''}${reason ? ' is-poor' : ''}"
      data-dock-stage="${stage}"${acidAttr} data-tip="${esc(tip)}" title="${esc(tip)}"
      style="--stage-accent:${esc(stageDef.accent)}" aria-label="${esc(stageDef.name)} 阶段 ${stage}">
      <span class="stage-row__badge">${isLocked ? icon('lock', '', 13) : roman(stage)}</span>
      <span class="stage-row__main">
        <b>${esc(stageDef.name)}<em class="stage-row__cur"${isCurrent ? '' : ' hidden'}> 当前</em></b>
        <small>${esc(stageDef.mechanic)} · ${esc(stageDef.desc)}</small>
      </span>
      <span class="stage-row__side">
        <span class="stage-row__dmg">${icon(stageDef.icon || seriesType, '', 13)}${esc(damageTypeMeta(stageDef.damageType).name)} ${fmtNum(stageDef.baseDamage, 1)}</span>
        ${isLocked ? '<span class="stage-row__lock">阶段未解锁</span>' : costHtml(cost)}
      </span>
    </button>`;
}

function previewHtml(item, state, selectedStage, tile = null) {
  const preview = getPlacementPreviewInfo(item, state, selectedStage, tile);
  if (!item || !preview.info) {
    const acidLv = getSeriesUnlocked(state, 'acid');
    const oxidLv = getSeriesUnlocked(state, 'oxid');
    const chelateLv = getSeriesUnlocked(state, 'chelate');
    const alkaliLv = getSeriesUnlocked(state, 'alkali');
    const count = ((state && state.buildings) || []).length;
    const reactions = ((state && state.reactions) || []).length;
    return `
      <div class="dock__preview-head">
        <span class="dock__preview-kicker">放置预览 · 实验台</span>
        <span class="dock__preview-badge">反应 ${reactions}/${REACTIONS.length}</span>
      </div>
      <p class="dock__preview-stats">酸 ${roman(acidLv)} / 氧 ${roman(oxidLv)} / 络 ${roman(chelateLv)} / 碱 ${roman(alkaliLv)} · 已部署 ${count} 座</p>
      <p class="dock__preview-react">点卡进入放置 · 悬停空格查看射程与反应链</p>`;
  }
  const { info, range, matchingReactions, potentialReactions, tile: activeTile } = preview;
  const rangeBadge = range.value > 0
    ? `${range.label} ${fmtNum(range.value, 1)}格`
    : info.typeMeta;
  const coordText = activeTile && Number.isInteger(activeTile.x) && Number.isInteger(activeTile.y)
    ? ` (${activeTile.x},${activeTile.y})`
    : '';
  let reactionClass = 'dock__preview-react';
  let reactionText = '';
  if (matchingReactions.length) {
    reactionClass += ' is-match';
    reactionText = `此格触发：${matchingReactions.map((r) => r.reactionName).join(' · ')}`;
  } else if (activeTile && state?.ui?.buildMode?.type === item.type) {
    reactionText = potentialReactions.length
      ? `此格无邻接反应 · 可配 ${potentialReactions.slice(0, 2).map((r) => r.name).join(' / ')}`
      : '此格可放置 · 独立生效';
  } else if (potentialReactions.length) {
    reactionText = `可配：${potentialReactions.slice(0, 2).map((r) => `${r.name}（${reactionRequiresText(r)}）`).join(' · ')}`;
  } else {
    reactionText = isSeriesTowerType(item.type) ? getSeriesMeta(item.type).positioning : '独立运作 · 可受辅助光环增幅';
  }
  return `
    <div class="dock__preview-head" style="--preview-accent:${esc(info.accent)}">
      <span class="dock__preview-title">${icon(info.icon, '', 14)}<b>${esc(isSeriesTowerType(item.type) ? info.stageName : info.name)}${esc(coordText)}</b></span>
      <span class="dock__preview-badge">${esc(rangeBadge)}</span>
    </div>
    <p class="dock__preview-stats">${esc(info.statsLine || info.tip)}</p>
    <p class="${reactionClass}">${icon('spark', '', 12)}<span>${esc(reactionText)}</span></p>`;
}

export function createDock({ onBuild, onCancel, onBuildBlocked, notify, getState }) {
  const el = document.createElement('footer');
  el.className = 'dock';
  el.setAttribute('aria-label', '实验台建造抽屉');
  el.setAttribute('data-build-dock', '1');
  const tabsHtml = MOBILE_DOCK_TABS.map((tab, idx) => {
    const countLabel = tab.id === 'blindbox' ? 'B' : String(getCatalogBySubCategory(tab.id).length);
    return `
      <button type="button" class="dock-tab${idx === 0 ? ' is-active' : ''}"
        data-dock-tab="${esc(tab.id)}" data-build-tab="${esc(tab.id)}"
        role="tab" aria-selected="${idx === 0 ? 'true' : 'false'}">
        <span class="dock-tab__ico">${icon(tab.icon, '', 14)}</span>
        <span class="dock-tab__label">${esc(tab.label)}</span>
        <span class="dock-tab__count">${esc(countLabel)}</span>
      </button>`;
  }).join('');
  el.innerHTML = `
    <div class="dock__bar">
      <div class="dock__tabs" role="tablist" aria-label="建造分类">${tabsHtml}</div>
      <div class="dock__mode" hidden data-dock-mode>
        <span class="dock__mode-dot" aria-hidden="true"></span>
        <span data-dock-mode-label>建造中</span>
        <button type="button" class="dock__mode-x" data-dock-cancel aria-label="取消建造" title="取消建造（Esc）">${icon('close', '', 12)}</button>
      </div>
    </div>
    <div class="dock__body">
      <div class="dock__cards" data-dock-cards></div>
      <div class="dock__preview" data-dock-preview data-build-preview="1"></div>
    </div>
    <div class="dock-pop paper" data-dock-pop hidden role="dialog" aria-label="选择炮台系列与阶段"></div>`;

  const cardsEl = el.querySelector('[data-dock-cards]');
  const tabs = Array.from(el.querySelectorAll('[data-dock-tab]'));
  const modeEl = el.querySelector('[data-dock-mode]');
  const modeLabel = el.querySelector('[data-dock-mode-label]');
  const popEl = el.querySelector('[data-dock-pop]');
  const previewEl = el.querySelector('[data-dock-preview]');

  let contractActive = true;
  let category = 'tower';
  let state = null;
  let popOpen = false;
  let popSeries = 'acid';
  const selectedStageBySeries = { acid: null, oxid: null, chelate: null, alkali: null };
  const lastShownStageBySeries = { acid: 1, oxid: 1, chelate: 1, alkali: 1 };
  let hoveredType = null;
  let builtCategory = '';
  let lastPopStructKey = '';
  let lastPreviewKey = '';
  let lastRunKey = '';
  let outsideHandler = null;
  const cardRefs = new Map();
  let popRowRefs = [];
  let popSeriesTabRefs = [];

  function applyContractAttrs() {
    setAttrIf(el, 'data-build-dock', contractActive, '1');
    setAttrIf(previewEl, 'data-build-preview', contractActive, '1');
    tabs.forEach((tab) => {
      setAttrIf(tab, 'data-build-tab', contractActive, tab.getAttribute('data-dock-tab') || '');
    });
    cardRefs.forEach((card, type) => {
      setAttrIf(card, 'data-build-item', contractActive, type);
      setAttrIf(card.querySelector('.build-card__cost'), 'data-build-cost', contractActive, '1');
      const stateEl = card.querySelector('.build-card__state');
      if (stateEl) {
        const status = stateEl.getAttribute('data-state-code') || 'ready';
        setAttrIf(stateEl, 'data-build-state', contractActive, status);
      }
    });
  }

  function setContractActive(flag) {
    const next = Boolean(flag);
    if (next === contractActive) return;
    contractActive = next;
    applyContractAttrs();
  }

  function currentState() {
    const s = typeof getState === 'function' ? getState() : state;
    return s || state;
  }

  function effectiveStageFor(s, type) {
    if (!isSeriesTowerType(type)) return null;
    const explicit = selectedStageBySeries[type];
    if (explicit != null) {
      const clamped = resolveSeriesStageChoice(s, type, explicit);
      lastShownStageBySeries[type] = clamped;
      return clamped;
    }
    const buildMode = s && s.ui && s.ui.buildMode;
    if (buildMode && buildMode.type === type && buildMode.stage) {
      const clamped = resolveSeriesStageChoice(s, type, buildMode.stage);
      lastShownStageBySeries[type] = clamped;
      return clamped;
    }
    // 光标悬停当前系列卡或刚点击期间锁定已显示阶段，防止资源上涨导致按钮瞬间跳阶。
    if (hoveredType === type && lastShownStageBySeries[type]) {
      return resolveSeriesStageChoice(s, type, lastShownStageBySeries[type]);
    }
    const resolved = resolveSeriesStageChoice(s, type, null);
    lastShownStageBySeries[type] = resolved;
    return resolved;
  }

  function makeCard(item, hotkeyEnabled, s) {
    const wrap = document.createElement('div');
    const stageChoice = effectiveStageFor(s, item.type);
    wrap.innerHTML = buildCardHtml(item, s, hotkeyEnabled, stageChoice, contractActive).trim();
    return wrap.firstElementChild;
  }

  function renderCards(force = false) {
    const s = currentState();
    if (!force && category === builtCategory && cardRefs.size > 0) return;
    builtCategory = category;
    cardsEl.innerHTML = '';
    cardRefs.clear();
    getCatalogBySubCategory(category).forEach((item) => {
      const card = makeCard(item, true, s);
      cardsEl.appendChild(card);
      cardRefs.set(item.type, card);
    });
    refreshCards();
  }

  function refreshPreview() {
    if (!previewEl) return;
    const s = currentState();
    const armedType = s && s.ui && s.ui.buildMode ? s.ui.buildMode.type : null;
    const targetType = hoveredType || armedType || null;
    const item = targetType ? CATALOG.find((entry) => entry.type === targetType) || null : null;
    const stageChoice = item ? effectiveStageFor(s, item.type) : null;
    const hoverTile = (armedType && s?.ui?.hoverTile) ? s.ui.hoverTile : null;
    const tileKey = hoverTile ? `${hoverTile.x},${hoverTile.y}` : '-';
    const key = [
      item ? item.type : 'summary',
      stageChoice || 0,
      armedType || '',
      tileKey,
      getSeriesUnlocked(s, 'acid'),
      getSeriesUnlocked(s, 'oxid'),
      getSeriesUnlocked(s, 'chelate'),
      getSeriesUnlocked(s, 'alkali'),
      ((s && s.buildings) || []).length,
      ((s && s.reactions) || []).length,
      item ? countBuildings(s, item.type) : 0,
      item && item.type === 'blind_box' ? `${Number(s?.player?.bedLevel) || 1}:${Number(s?.player?.freeBlindBoxes) || 0}:${Math.ceil(Math.max(0, (Number(s?.player?.blindBoxReadyAt) || 0) - (Number(s?.now) || 0)))}` : '',
    ].join('|');
    if (key === lastPreviewKey) return;
    lastPreviewKey = key;
    previewEl.innerHTML = previewHtml(item, s, stageChoice, hoverTile);
  }

  function refreshCards() {
    const s = currentState();
    const armedType = s && s.ui && s.ui.buildMode ? s.ui.buildMode.type : null;
    CATALOG.forEach((item) => {
      const card = cardRefs.get(item.type);
      if (!card) return;
      const stageChoice = effectiveStageFor(s, item.type);
      const cardState = getBuildCardState(item, s, stageChoice);
      const reason = cardState.reason;
      const info = cardBuildInfo(item, s, stageChoice);
      card.classList.toggle('is-poor', Boolean(reason));
      const tip = reason ? `${reason}｜${info.tip}` : info.tip;
      if (card.getAttribute('data-tip') !== tip) card.setAttribute('data-tip', tip);
      if (card.getAttribute('title') !== tip) card.setAttribute('title', tip);
      const nextAria = `${info.name}，${info.meta}，${cardState.label}`;
      if (card.getAttribute('aria-label') !== nextAria) card.setAttribute('aria-label', nextAria);
      card.classList.toggle('is-arming', armedType === item.type);
      card.style.setProperty('--card-accent', info.accent);
      setAttrIf(card, 'data-build-item', contractActive, item.type);
      const icoEl = card.querySelector('.build-card__icon');
      if (icoEl) {
        const nextIco = icon(info.icon, '', 18);
        if (icoEl.innerHTML !== nextIco) icoEl.innerHTML = nextIco;
      }
      const nameEl = card.querySelector('.build-card__name');
      if (nameEl && nameEl.textContent !== info.name) nameEl.textContent = info.name;
      const limitEl = card.querySelector('.build-card__limit');
      if (limitEl) {
        limitEl.hidden = !info.badge;
        if (info.badge && limitEl.textContent !== info.badge) limitEl.textContent = info.badge;
      }
      const metaEl = card.querySelector('.build-card__meta');
      if (metaEl && metaEl.textContent !== info.meta) metaEl.textContent = info.meta;
      const costEl = card.querySelector('.build-card__cost');
      if (costEl) {
        setAttrIf(costEl, 'data-build-cost', contractActive, '1');
        const next = info.cost && (info.cost.dream || info.cost.reagent)
          ? costHtml(info.cost)
          : (item.type === 'blind_box' ? '<span class="cost cost--free">免费</span>' : '');
        if (costEl.innerHTML !== next) costEl.innerHTML = next;
      }
      const stateEl = card.querySelector('.build-card__state');
      if (stateEl) {
        if (stateEl.textContent !== cardState.label) stateEl.textContent = cardState.label;
        if (stateEl.getAttribute('data-state-code') !== cardState.status) {
          stateEl.setAttribute('data-state-code', cardState.status);
        }
        setAttrIf(stateEl, 'data-build-state', contractActive, cardState.status);
        stateEl.classList.toggle('is-ready', cardState.status === 'ready');
        stateEl.classList.toggle('is-poor', cardState.status === 'poor');
        stateEl.classList.toggle('is-cooldown', cardState.status === 'cooldown');
        stateEl.classList.toggle('is-limit', cardState.status === 'limit');
      }
      if (isSeriesTowerType(item.type)) {
        const stageBtn = card.querySelector('[data-dock-series-badge]');
        if (stageBtn) {
          const nextLabel = `阶段 ${roman(info.activeStage)}${icon('chevronDown', '', 11)}`;
          if (stageBtn.innerHTML !== nextLabel) stageBtn.innerHTML = nextLabel;
        }
      }
    });
    tabs.forEach((tab) => {
      const on = tab.getAttribute('data-dock-tab') === category;
      tab.classList.toggle('is-active', on);
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    refreshPreview();
  }

  function setCategory(next) {
    const normalized = next === 'device' ? 'economy' : next;
    if (!MOBILE_DOCK_TABS.some((t) => t.id === normalized)) return;
    if (normalized === category) return;
    category = normalized;
    if (popOpen) closePopover();
    renderCards(true);
    const activeTab = tabs.find((t) => t.getAttribute('data-dock-tab') === category);
    activeTab?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  function popoverPosition() {
    if (!popOpen) return;
    const card = cardRefs.get(popSeries) || cardRefs.get('acid');
    if (!card || !popEl.parentElement) return;
    const dockRect = el.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    const left = Math.max(8, Math.min(cardRect.left - dockRect.left, el.clientWidth - popEl.offsetWidth - 8));
    popEl.style.left = `${left}px`;
  }

  function refreshPopover() {
    if (!popOpen || !popRowRefs.length) return;
    const s = currentState();
    const meta = getSeriesMeta(popSeries);
    const unlocked = getSeriesUnlocked(s, popSeries);
    const stageChoice = effectiveStageFor(s, popSeries);

    for (const tabRef of popSeriesTabRefs) {
      const on = tabRef.series === popSeries;
      tabRef.btn.classList.toggle('is-active', on);
      tabRef.btn.setAttribute('aria-selected', on ? 'true' : 'false');
    }

    for (const ref of popRowRefs) {
      const st = ref.stage;
      const stageDef = getSeriesStage(popSeries, st);
      const cost = getSeriesBuildCost(popSeries, st);
      const isLocked = st > unlocked;
      const isCurrent = !isLocked && st === stageChoice;
      const reason = isLocked
        ? `未解锁 · ${meta.label}研究到阶段 ${st - 1} III 后可解锁`
        : disabledReasonForResource(s, cost);
      const tip = reason ? `${stageDef.name}：${reason}` : `${stageDef.name}：${stageDef.desc}`;
      ref.btn.classList.toggle('is-locked', isLocked);
      ref.btn.classList.toggle('is-current', isCurrent);
      ref.btn.classList.toggle('is-poor', Boolean(reason));
      if (ref.btn.getAttribute('data-tip') !== tip) ref.btn.setAttribute('data-tip', tip);
      if (ref.btn.getAttribute('title') !== tip) ref.btn.setAttribute('title', tip);
      if (ref.curEl) ref.curEl.hidden = !isCurrent;
    }
  }

  function renderPopover(force = false) {
    const s = currentState();
    const meta = getSeriesMeta(popSeries);
    const unlocked = getSeriesUnlocked(s, popSeries);
    const stageChoice = effectiveStageFor(s, popSeries);
    const structKey = `${popSeries}|${unlocked}`;
    if (force || !popOpen || structKey !== lastPopStructKey) {
      lastPopStructKey = structKey;
      const seriesTabsHtml = TOWER_SERIES.map((series) => {
        const on = series.type === popSeries;
        return `
          <button type="button" class="dock-pop__stab${on ? ' is-active' : ''}" data-dock-pop-series="${esc(series.type)}"
            role="tab" aria-selected="${on ? 'true' : 'false'}" style="--series-accent:${esc(series.accent)}">
            <span class="dock-pop__stab-ico">${icon(series.icon, '', 13)}</span>
            <span>${esc(series.label)}</span>
          </button>`;
      }).join('');
      popEl.innerHTML = `
        <div class="dock-pop__head">
          <span class="dock-pop__title">${icon(meta.icon, '', 15)}${esc(meta.name)} · 选择起始阶段</span>
          <span class="dock-pop__unlock">已解锁 I–${roman(unlocked)}</span>
          <button type="button" class="dock-pop__close iconbtn iconbtn--xs" data-dock-pop-close aria-label="关闭阶段选择">${icon('close', '', 14)}</button>
        </div>
        <div class="dock-pop__series" role="tablist" aria-label="切换炮台系列">${seriesTabsHtml}</div>
        <div class="dock-pop__list">
          ${meta.stages.map((st) => stageRowHtml(popSeries, st.stage, unlocked, stageChoice, s)).join('')}
        </div>
        <div class="dock-pop__foot">
          <span>点阶段行直接切换并选用；点主卡本体不弹窗，直接进入建造。</span>
          <span class="dock-pop__tip">${icon('info', '', 13)} ${esc(meta.positioning)}</span>
        </div>`;
      popRowRefs = Array.from(popEl.querySelectorAll('[data-dock-stage]')).map((btn) => ({
        stage: Number(btn.getAttribute('data-dock-stage')) || 1,
        btn,
        curEl: btn.querySelector('.stage-row__cur'),
      }));
      popSeriesTabRefs = Array.from(popEl.querySelectorAll('[data-dock-pop-series]')).map((btn) => ({
        series: btn.getAttribute('data-dock-pop-series'),
        btn,
      }));
    } else {
      refreshPopover();
    }
    popEl.hidden = false;
    popOpen = true;
    popoverPosition();
    if (!outsideHandler) {
      outsideHandler = (event) => {
        if (!el.contains(event.target)) closePopover();
      };
      document.addEventListener('pointerdown', outsideHandler, true);
    }
    el.classList.add('dock--pop-open');
  }

  function closePopover({ restoreFocus = false } = {}) {
    if (!popOpen) return;
    popOpen = false;
    lastPopStructKey = '';
    popRowRefs = [];
    popSeriesTabRefs = [];
    popEl.hidden = true;
    popEl.innerHTML = '';
    el.classList.remove('dock--pop-open');
    if (outsideHandler) {
      document.removeEventListener('pointerdown', outsideHandler, true);
      outsideHandler = null;
    }
    if (restoreFocus) {
      const card = cardRefs.get(popSeries) || cardRefs.get('acid');
      if (card && typeof card.focus === 'function') card.focus();
    }
  }

  function openPopover(seriesType = 'acid') {
    popSeries = isSeriesTowerType(seriesType) ? seriesType : 'acid';
    renderPopover(true);
  }

  function activate(item) {
    if (!item) return;
    const s = currentState();
    closePopover();
    if (isSeriesTowerType(item.type)) {
      const stage = effectiveStageFor(s, item.type);
      const reason = unavailableReason(item, s, stage);
      if (reason) {
        if (/缺(?:梦能|试剂)/.test(reason) && typeof onBuildBlocked === 'function') {
          onBuildBlocked({
            type: item.type,
            stage,
            cost: getSeriesBuildCost(item.type, stage),
            reason,
          });
        }
        if (typeof notify === 'function') notify(`${getSeriesStage(item.type, stage).name}：${reason}`, 'warn');
        return;
      }
      if (typeof onBuild === 'function') onBuild(item.type, { stage });
      return;
    }
    const reason = unavailableReason(item, s, null);
    if (reason) {
      if (/缺(?:梦能|试剂)/.test(reason) && typeof onBuildBlocked === 'function') {
        const cost = item.type === 'blind_box' ? getBlindBoxUiInfo(s).cost : getBuildCost(item.type);
        onBuildBlocked({
          type: item.type,
          stage: null,
          cost,
          reason,
        });
      }
      if (typeof notify === 'function') notify(`${item.name}：${reason}`, 'warn');
      return;
    }
    if (typeof onBuild === 'function') onBuild(item.type, {});
  }

  function handleAction(kind, value) {
    const s = currentState();
    if (kind === 'tab') { setCategory(value); return; }
    if (kind === 'series-badge') {
      const targetSeries = isSeriesTowerType(value) ? value : 'acid';
      if (popOpen && popSeries === targetSeries) closePopover({ restoreFocus: true });
      else openPopover(targetSeries);
      return;
    }
    if (kind === 'pop-series') {
      if (isSeriesTowerType(value) && value !== popSeries) {
        popSeries = value;
        renderPopover(true);
      }
      return;
    }
    if (kind === 'build') {
      const item = CATALOG.find((entry) => entry.type === value);
      if (!item) return;
      if (item.subCategory && item.subCategory !== category) setCategory(item.subCategory);
      activate(item);
      return;
    }
    if (kind === 'stage') {
      const stage = Number(value);
      const unlocked = getSeriesUnlocked(s, popSeries);
      if (stage > unlocked) {
        if (typeof notify === 'function') notify(`阶段 ${stage} 尚未解锁：先研究到阶段 ${stage - 1} 的 III 级`, 'warn');
        return;
      }
      selectedStageBySeries[popSeries] = stage;
      lastShownStageBySeries[popSeries] = stage;
      const cost = getSeriesBuildCost(popSeries, stage);
      const reason = disabledReasonForResource(s, cost);
      if (reason) {
        if (/缺(?:梦能|试剂)/.test(reason) && typeof onBuildBlocked === 'function') {
          onBuildBlocked({
            type: popSeries,
            stage,
            cost,
            reason,
          });
        }
        if (typeof notify === 'function') notify(`${getSeriesStage(popSeries, stage).name}：${reason}`, 'warn');
        refreshCards();
        refreshPopover();
        return;
      }
      const chosenSeries = popSeries;
      closePopover();
      refreshCards();
      if (typeof onBuild === 'function') onBuild(chosenSeries, { stage });
      return;
    }
    if (kind === 'cancel') {
      closePopover();
      if (typeof onCancel === 'function') onCancel();
      return;
    }
    if (kind === 'pop-close') {
      closePopover({ restoreFocus: true });
    }
  }

  el.addEventListener('click', (event) => {
    const tab = event.target.closest('[data-dock-tab]');
    if (tab) { handleAction('tab', tab.getAttribute('data-dock-tab')); return; }
    const seriesBadge = event.target.closest('[data-dock-series-badge]');
    if (seriesBadge) {
      event.stopPropagation();
      handleAction('series-badge', seriesBadge.getAttribute('data-dock-series-badge'));
      return;
    }
    const build = event.target.closest('[data-dock-build]');
    if (build) { handleAction('build', build.getAttribute('data-dock-build')); return; }
    const popSeriesTab = event.target.closest('[data-dock-pop-series]');
    if (popSeriesTab) { handleAction('pop-series', popSeriesTab.getAttribute('data-dock-pop-series')); return; }
    const stage = event.target.closest('[data-dock-stage], [data-dock-acid]');
    if (stage) {
      handleAction('stage', stage.getAttribute('data-dock-stage') || stage.getAttribute('data-dock-acid'));
      return;
    }
    if (event.target.closest('[data-dock-pop-close]')) { handleAction('pop-close'); return; }
    if (event.target.closest('[data-dock-cancel]')) { handleAction('cancel'); }
  });

  el.addEventListener('pointerover', (event) => {
    const card = event.target.closest('[data-dock-build]');
    const next = card ? card.getAttribute('data-dock-build') : null;
    if (next && next !== hoveredType) {
      hoveredType = next;
      refreshPreview();
    }
  });

  el.addEventListener('pointerleave', () => {
    if (hoveredType !== null) {
      hoveredType = null;
      refreshPreview();
    }
  });

  el.addEventListener('focusin', (event) => {
    const card = event.target.closest('[data-dock-build]');
    if (card) {
      hoveredType = card.getAttribute('data-dock-build');
      refreshPreview();
    }
  });

  el.addEventListener('focusout', (event) => {
    if (!el.contains(event.relatedTarget) && hoveredType !== null) {
      hoveredType = null;
      refreshPreview();
    }
  });

  function update(nextState, opts = null) {
    if (opts && typeof opts.contractActive === 'boolean') {
      setContractActive(opts.contractActive);
    }
    state = nextState || state;
    const runKey = state ? `${state.seed}|${state.roomId || ''}|${state.mode || ''}` : '';
    if (runKey && runKey !== lastRunKey) {
      lastRunKey = runKey;
      selectedStageBySeries.acid = null;
      selectedStageBySeries.oxid = null;
      selectedStageBySeries.chelate = null;
      selectedStageBySeries.alkali = null;
      lastShownStageBySeries.acid = 1;
      lastShownStageBySeries.oxid = 1;
      lastShownStageBySeries.chelate = 1;
      lastShownStageBySeries.alkali = 1;
      popSeries = 'acid';
      if (popOpen) closePopover();
      if (category !== 'tower') setCategory('tower');
    }
    renderCards(false);
    refreshCards();
    const buildMode = state && state.ui && state.ui.buildMode;
    const active = Boolean(buildMode);
    if (modeEl) modeEl.hidden = !active;
    if (active && modeLabel) {
      const type = buildMode.type;
      let label = '建造中';
      if (isSeriesTowerType(type)) label = `建造 · ${getSeriesStage(type, buildMode.stage || 1).short}`;
      else {
        const item = CATALOG.find((entry) => entry.type === type);
        label = `建造 · ${item ? item.short : type}`;
      }
      if (modeLabel.textContent !== label) modeLabel.textContent = label;
    }
    if (popOpen) renderPopover(false);
  }

  function handleHotkey(key) {
    const upper = String(key || '').toUpperCase();
    if (!HOTKEYS.includes(upper) && upper !== 'B') return false;
    if (popOpen) closePopover();
    const item = CATALOG.find((entry) => entry.hotkey === upper);
    if (!item) return false;
    if (item.subCategory && item.subCategory !== category) setCategory(item.subCategory);
    activate(item);
    return true;
  }

  function handleEscape() {
    if (popOpen) { closePopover({ restoreFocus: true }); return true; }
    return false;
  }

  renderCards(true);

  return {
    el,
    update,
    setContractActive,
    setCategory,
    handleHotkey,
    handleEscape,
    closePopover,
    isPopoverOpen: () => popOpen,
    destroy() {
      if (outsideHandler) document.removeEventListener('pointerdown', outsideHandler, true);
      outsideHandler = null;
    },
  };
}

export function createMobileBuildSheet({ onBuild, onBuildAt, onToggleContinuous, onClose, onBuildBlocked, notify, getState }) {
  const el = document.createElement('section');
  el.className = 'mobile-sheet mbuild-sheet is-half';
  el.hidden = true;
  el.dataset.sheetSnap = 'half';
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', '手机建造面板');
  el.setAttribute('data-build-dock', '1');
  el.innerHTML = `
    <div class="mobile-sheet__head mbuild-sheet__head" data-ms-head>
      <span class="mbuild-sheet__handle" aria-hidden="true"></span>
      <div class="mobile-sheet__heading">
        <span class="mobile-sheet__ico">${icon('grid', '', 16)}</span>
        <div class="mobile-sheet__titles">
          <b data-ms-title>建造装置</b>
          <small data-ms-sub>按用途分栏 · 点卡片立即选用</small>
        </div>
      </div>
      <div class="mbuild-sheet__head-actions">
        <button type="button" class="btn btn--quiet btn--xs mbuild-cont" data-ms-cont hidden aria-pressed="false">
          ${icon('restart', 'btn__ico', 13)}<span class="btn__label">连续放置</span>
        </button>
        <button type="button" class="btn btn--quiet btn--xs mbuild-snap-btn" data-ms-snap aria-expanded="false" aria-label="展开全屏抽屉">
          <span class="btn__label" data-ms-snap-label>展开</span>
        </button>
        <button type="button" class="iconbtn mobile-sheet__close" data-ms-close aria-label="关闭建造面板">
          ${icon('close', '', 18)}
        </button>
      </div>
    </div>
    <div class="mbuild-preview" data-ms-preview data-build-preview="1"></div>
    <div class="mbuild-tabs" role="tablist" aria-label="建造细分分类">
      ${MOBILE_DOCK_TABS.map((tab, idx) => `
        <button type="button" class="mbuild-tab${idx === 0 ? ' is-active' : ''}"
          data-ms-tab="${esc(tab.id)}" data-build-tab="${esc(tab.id)}"
          role="tab" aria-selected="${idx === 0 ? 'true' : 'false'}">
          <span class="mbuild-tab__ico">${icon(tab.icon, '', 14)}</span>
          <span class="mbuild-tab__label">${esc(tab.label)}</span>
        </button>`).join('')}
    </div>
    <div class="mbuild-stages" data-ms-stages hidden></div>
    <div class="mbuild-grid" data-ms-grid></div>`;

  const headEl = el.querySelector('[data-ms-head]');
  const titleEl = el.querySelector('[data-ms-title]');
  const subEl = el.querySelector('[data-ms-sub]');
  const contBtn = el.querySelector('[data-ms-cont]');
  const snapBtn = el.querySelector('[data-ms-snap]');
  const snapLabelEl = el.querySelector('[data-ms-snap-label]');
  const previewEl = el.querySelector('[data-ms-preview]');
  const tabs = Array.from(el.querySelectorAll('[data-ms-tab]'));
  const stagesEl = el.querySelector('[data-ms-stages]');
  const gridEl = el.querySelector('[data-ms-grid]');

  let contractActive = true;
  let sheetSnap = 'half';
  let activeSub = 'tower';
  let activeSeries = 'acid';
  const selectedStageBySeries = { acid: null, oxid: null, chelate: null, alkali: null };
  let armOpen = false;
  let state = null;
  let lastRunKey = '';
  let builtGridSub = '';
  let cardRefs = [];
  let stageRefs = [];
  let seriesBtnRefs = [];
  let lastStagesStructKey = '';
  let lastPreviewStructKey = '';
  let lastHeaderKey = '';
  let dragStartY = null;

  function applyContractAttrs() {
    setAttrIf(el, 'data-build-dock', contractActive, '1');
    setAttrIf(previewEl, 'data-build-preview', contractActive, '1');
    tabs.forEach((tab) => {
      setAttrIf(tab, 'data-build-tab', contractActive, tab.getAttribute('data-ms-tab') || '');
    });
    for (const ref of cardRefs) {
      setAttrIf(ref.btn, 'data-build-item', contractActive, ref.item.type);
      setAttrIf(ref.costEl, 'data-build-cost', contractActive, '1');
      if (ref.stateEl) {
        const status = ref.stateEl.getAttribute('data-state-code') || 'ready';
        setAttrIf(ref.stateEl, 'data-build-state', contractActive, status);
      }
    }
  }

  function setContractActive(flag) {
    const next = Boolean(flag);
    if (next === contractActive) return;
    contractActive = next;
    applyContractAttrs();
  }

  function setSnap(next) {
    const resolved = next === 'full' ? 'full' : 'half';
    sheetSnap = resolved;
    el.dataset.sheetSnap = resolved;
    el.classList.toggle('is-half', resolved === 'half');
    el.classList.toggle('is-full', resolved === 'full');
    if (snapBtn) {
      snapBtn.setAttribute('aria-expanded', resolved === 'full' ? 'true' : 'false');
      snapBtn.setAttribute('aria-label', resolved === 'full' ? '收起为半开抽屉' : '展开全屏抽屉');
    }
    if (snapLabelEl) {
      snapLabelEl.textContent = resolved === 'full' ? '收半' : '展开';
    }
  }

  function scrollActiveTabIntoView() {
    const activeTab = tabs.find((tab) => tab.getAttribute('data-ms-tab') === activeSub);
    activeTab?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  function currentState() {
    return (typeof getState === 'function' ? getState() : state) || state;
  }

  function renderContent(s, pendingTile) {
    const isTileMode = Boolean(pendingTile);
    const unlockedActive = getSeriesUnlocked(s, activeSeries);
    const activeSeriesStageChoice = resolveSeriesStageChoice(s, activeSeries, selectedStageBySeries[activeSeries]);
    const continuous = Boolean(s?.ui?.continuousBuild);

    const headerKey = `${isTileMode ? `${pendingTile.x},${pendingTile.y}` : 'A'}|${continuous ? 1 : 0}`;
    if (headerKey !== lastHeaderKey) {
      lastHeaderKey = headerKey;
      if (titleEl) {
        titleEl.textContent = isTileMode ? `建造于 (${pendingTile.x}, ${pendingTile.y})` : '选择要放置的设施';
      }
      if (subEl) {
        subEl.textContent = isTileMode ? '点选以下装置，立即放置到已选空格' : '选好设施后点击房间内任意空格建造';
      }
      if (contBtn) {
        contBtn.hidden = isTileMode;
        contBtn.classList.toggle('is-on', continuous);
        contBtn.setAttribute('aria-pressed', continuous ? 'true' : 'false');
      }
    }

    tabs.forEach((tab) => {
      const on = tab.getAttribute('data-ms-tab') === activeSub;
      if (tab.classList.contains('is-active') !== on) {
        tab.classList.toggle('is-active', on);
        tab.setAttribute('aria-selected', on ? 'true' : 'false');
      }
    });

    if (previewEl) {
      const subItems = getCatalogBySubCategory(activeSub);
      const armedType = s?.ui?.buildMode?.type || null;
      const focusItem = (armedType && CATALOG.find((entry) => entry.type === armedType))
        || subItems[0]
        || null;
      const focusStage = focusItem && isSeriesTowerType(focusItem.type)
        ? resolveSeriesStageChoice(s, focusItem.type, selectedStageBySeries[focusItem.type])
        : null;
      const preview = getPlacementPreviewInfo(focusItem, s, focusStage, isTileMode ? pendingTile : null);
      const topSuggestions = preview.tileSuggestions.slice(0, 3);
      const rangeBadge = preview.range.value > 0
        ? `${preview.range.label} ${fmtNum(preview.range.value, 1)}格`
        : (preview.info?.typeMeta || '');
      const previewStructKey = [
        isTileMode ? `${pendingTile.x},${pendingTile.y}` : 'arm',
        focusItem ? focusItem.type : '',
        focusStage || 0,
        rangeBadge,
        topSuggestions.map((sug) => `${sug.buildType}:${sug.reactionName}`).join('|'),
      ].join('#');
      if (previewStructKey !== lastPreviewStructKey) {
        lastPreviewStructKey = previewStructKey;
        if (isTileMode && topSuggestions.length) {
          previewEl.innerHTML = `
            <div class="mbuild-preview__row">
              <span class="mbuild-rxn__label">${icon('spark', '', 13)} 邻格可触发</span>
              ${rangeBadge ? `<span class="mbuild-preview__range">${esc(rangeBadge)}</span>` : ''}
            </div>
            <div class="mbuild-preview__chips">${topSuggestions.map((sug) => `
              <button type="button" class="mbuild-rxn__chip" data-ms-suggest="${esc(sug.buildType)}" style="--rxn-accent:${esc(sug.accent)}">
                <b>${esc(sug.buildName)}</b><small>→ ${esc(sug.reactionName)}</small>
              </button>`).join('')}
            </div>`;
        } else {
          const rxnHint = preview.potentialReactions.length
            ? `可配：${preview.potentialReactions.slice(0, 2).map((r) => r.name).join(' · ')}`
            : (isTileMode ? `格 (${pendingTile.x}, ${pendingTile.y}) 暂无邻接反应` : '选中设施后点击房间空格放置');
          const focusName = preview.info
            ? (isSeriesTowerType(focusItem.type) ? preview.info.stageName : preview.info.name)
            : '放置预览';
          previewEl.innerHTML = `
            <div class="mbuild-preview__row">
              <span class="mbuild-preview__title">${icon('spark', '', 13)}<b>${esc(focusName)}</b></span>
              ${rangeBadge ? `<span class="mbuild-preview__range">${esc(rangeBadge)}</span>` : ''}
            </div>
            <p class="mbuild-preview__hint">${esc(rxnHint)}</p>`;
        }
      }
    }

    if (stagesEl) {
      const hasAnyMultiStage = TOWER_SERIES.some((series) => getSeriesUnlocked(s, series.type) >= 2);
      const stageStructKey = (activeSub === 'tower' && hasAnyMultiStage)
        ? `T|${activeSeries}|${unlockedActive}`
        : 'none';
      if (stageStructKey !== lastStagesStructKey) {
        lastStagesStructKey = stageStructKey;
        stageRefs = [];
        seriesBtnRefs = [];
        if (stageStructKey === 'none') {
          stagesEl.hidden = true;
          stagesEl.innerHTML = '';
        } else {
          stagesEl.hidden = false;
          const seriesRowHtml = TOWER_SERIES.map((series) => `
            <button type="button" class="mbuild-series-pill${series.type === activeSeries ? ' is-active' : ''}"
              data-ms-series="${esc(series.type)}">
              ${icon(series.icon, '', 13)}<span>${esc(series.label)}</span>
            </button>`).join('');
          const stagePillsHtml = getSeriesMeta(activeSeries).stages.slice(0, unlockedActive).map((st) => `
            <button type="button" class="mbuild-stage-pill"
              data-ms-stage="${st.stage}"${activeSeries === 'acid' ? ` data-ms-acid="${st.stage}"` : ''} style="--stage-accent:${esc(st.accent)}">
              <span>${roman(st.stage)} · ${esc(st.short)}</span>
              <b>${costText(st.buildCost).replace('梦能 ', '').replace(' · 试剂 ', '/')}</b>
            </button>`).join('');
          stagesEl.innerHTML = `
            <div class="mbuild-series-row" role="tablist" aria-label="切换炮台系列">${seriesRowHtml}</div>
            <div class="mbuild-stage-row">${stagePillsHtml}</div>`;
          seriesBtnRefs = Array.from(stagesEl.querySelectorAll('[data-ms-series]')).map((btn) => ({
            series: btn.getAttribute('data-ms-series'),
            btn,
          }));
          stageRefs = Array.from(stagesEl.querySelectorAll('[data-ms-stage]')).map((btn) => ({
            stage: Number(btn.getAttribute('data-ms-stage')) || 1,
            btn,
          }));
        }
      }
      for (const sref of seriesBtnRefs) {
        sref.btn.classList.toggle('is-active', sref.series === activeSeries);
      }
      if (stageRefs.length) {
        for (const ref of stageRefs) {
          const st = getSeriesStage(activeSeries, ref.stage);
          const on = ref.stage === activeSeriesStageChoice;
          const reason = disabledReasonForResource(s, st.buildCost);
          ref.btn.classList.toggle('is-current', on);
          ref.btn.classList.toggle('is-poor', Boolean(reason));
        }
      }
    }

    if (gridEl) {
      if (builtGridSub !== activeSub) {
        builtGridSub = activeSub;
        cardRefs = [];
        const items = getCatalogBySubCategory(activeSub);
        gridEl.innerHTML = items.map((item) => `
          <button type="button" class="mbuild-card" data-mbuild-type="${esc(item.type)}"${contractActive ? ` data-build-item="${esc(item.type)}"` : ''}
            data-reason="" aria-label="${esc(item.name)}">
            <span class="mbuild-card__top">
              <span class="mbuild-card__ico" data-mc-ico></span>
              <b class="mbuild-card__name" data-mc-name></b>
              <span class="mbuild-card__badge" data-mc-badge hidden></span>
            </span>
            <span class="mbuild-card__meta" data-mc-meta></span>
            <span class="mbuild-card__foot">
              <span class="mbuild-card__cost" data-mc-cost${contractActive ? ' data-build-cost="1"' : ''}></span>
              <span class="mbuild-card__state" data-mc-state data-state-code="ready"${contractActive ? ' data-build-state="ready"' : ''}></span>
            </span>
          </button>`).join('');
        const nodes = Array.from(gridEl.querySelectorAll('[data-mbuild-type]'));
        cardRefs = items.map((item, idx) => {
          const btn = nodes[idx];
          return {
            item,
            btn,
            icoEl: btn.querySelector('[data-mc-ico]'),
            nameEl: btn.querySelector('[data-mc-name]'),
            badgeEl: btn.querySelector('[data-mc-badge]'),
            metaEl: btn.querySelector('[data-mc-meta]'),
            costEl: btn.querySelector('[data-mc-cost]'),
            stateEl: btn.querySelector('[data-mc-state]'),
            lastIcon: '',
            lastCostHtml: '',
            lastAccent: '',
          };
        });
      }
      const armedType = s?.ui?.buildMode?.type || null;
      for (const ref of cardRefs) {
        const { item, btn, icoEl, nameEl, badgeEl, metaEl, costEl, stateEl } = ref;
        const isSeries = isSeriesTowerType(item.type);
        const stageChoice = isSeries
          ? resolveSeriesStageChoice(s, item.type, selectedStageBySeries[item.type])
          : null;
        const info = cardBuildInfo(item, s, stageChoice);
        const cardState = getBuildCardState(item, s, stageChoice);
        const reason = cardState.reason;
        const title = isSeries ? info.stageName : info.name;
        btn.classList.toggle('is-poor', Boolean(reason));
        btn.classList.toggle('is-arming', armedType === item.type);
        setAttrIf(btn, 'data-build-item', contractActive, item.type);
        const nextReason = reason || '';
        if (btn.getAttribute('data-reason') !== nextReason) {
          btn.setAttribute('data-reason', nextReason);
        }
        if (ref.lastAccent !== info.accent) {
          ref.lastAccent = info.accent;
          btn.style.setProperty('--card-accent', info.accent);
        }
        const nextAria = `${title}，${info.meta}，${cardState.label}`;
        if (btn.getAttribute('aria-label') !== nextAria) btn.setAttribute('aria-label', nextAria);
        if (icoEl && ref.lastIcon !== info.icon) {
          ref.lastIcon = info.icon;
          icoEl.innerHTML = icon(info.icon, '', 18);
        }
        if (nameEl && nameEl.textContent !== title) nameEl.textContent = title;
        if (badgeEl) {
          const badgeText = info.badge || '';
          badgeEl.hidden = !badgeText;
          if (badgeText && badgeEl.textContent !== badgeText) badgeEl.textContent = badgeText;
        }
        if (metaEl && metaEl.textContent !== info.meta) metaEl.textContent = info.meta;
        if (costEl) {
          setAttrIf(costEl, 'data-build-cost', contractActive, '1');
          const nextCostHtml = info.cost && (info.cost.dream || info.cost.reagent)
            ? costHtml(info.cost)
            : `<span class="cost cost--free">${item.type === 'blind_box' ? '免费开启' : '—'}</span>`;
          if (ref.lastCostHtml !== nextCostHtml) {
            ref.lastCostHtml = nextCostHtml;
            costEl.innerHTML = nextCostHtml;
          }
        }
        if (stateEl) {
          if (stateEl.textContent !== cardState.label) stateEl.textContent = cardState.label;
          if (stateEl.getAttribute('data-state-code') !== cardState.status) {
            stateEl.setAttribute('data-state-code', cardState.status);
          }
          setAttrIf(stateEl, 'data-build-state', contractActive, cardState.status);
          stateEl.classList.toggle('is-ready', cardState.status === 'ready');
          stateEl.classList.toggle('is-poor', cardState.status === 'poor');
          stateEl.classList.toggle('is-cooldown', cardState.status === 'cooldown');
          stateEl.classList.toggle('is-limit', cardState.status === 'limit');
        }
      }
    }
  }

  if (headEl) {
    headEl.addEventListener('pointerdown', (event) => {
      if (event.target.closest('button')) return;
      dragStartY = event.clientY;
    });
    headEl.addEventListener('pointerup', (event) => {
      if (dragStartY === null) return;
      const dy = event.clientY - dragStartY;
      dragStartY = null;
      if (dy < -28) setSnap('full');
      else if (dy > 28) setSnap('half');
    });
    headEl.addEventListener('pointercancel', () => {
      dragStartY = null;
    });
  }

  el.addEventListener('click', (event) => {
    const s = currentState();
    if (event.target.closest('[data-ms-snap]')) {
      setSnap(sheetSnap === 'half' ? 'full' : 'half');
      return;
    }
    if (event.target.closest('[data-ms-close]')) {
      armOpen = false;
      if (typeof onClose === 'function') onClose();
      return;
    }
    if (event.target.closest('[data-ms-cont]')) {
      if (typeof onToggleContinuous === 'function') {
        onToggleContinuous(!Boolean(s?.ui?.continuousBuild));
      }
      return;
    }
    const tab = event.target.closest('[data-ms-tab]');
    if (tab) {
      const nextSub = tab.getAttribute('data-ms-tab');
      if (nextSub && nextSub !== activeSub) {
        activeSub = nextSub;
        renderContent(s, s?.ui?.pendingTile || null);
        scrollActiveTabIntoView();
      }
      return;
    }
    const suggest = event.target.closest('[data-ms-suggest]');
    if (suggest) {
      const suggestType = suggest.getAttribute('data-ms-suggest');
      const item = CATALOG.find((entry) => entry.type === suggestType);
      if (item && item.subCategory) {
        activeSub = item.subCategory;
        if (isSeriesTowerType(suggestType)) activeSeries = suggestType;
        renderContent(s, s?.ui?.pendingTile || null);
        scrollActiveTabIntoView();
      }
      return;
    }
    const seriesPill = event.target.closest('[data-ms-series]');
    if (seriesPill) {
      const nextSeries = seriesPill.getAttribute('data-ms-series');
      if (isSeriesTowerType(nextSeries) && nextSeries !== activeSeries) {
        activeSeries = nextSeries;
        renderContent(s, s?.ui?.pendingTile || null);
      }
      return;
    }
    const stagePill = event.target.closest('[data-ms-stage], [data-ms-acid]');
    if (stagePill) {
      const st = Number(stagePill.getAttribute('data-ms-stage') || stagePill.getAttribute('data-ms-acid')) || 1;
      selectedStageBySeries[activeSeries] = st;
      renderContent(s, s?.ui?.pendingTile || null);
      return;
    }
    const card = event.target.closest('[data-mbuild-type]');
    if (card) {
      const type = card.getAttribute('data-mbuild-type');
      const reason = card.getAttribute('data-reason');
      if (reason) {
        if (/缺(?:梦能|试剂)/.test(reason) && typeof onBuildBlocked === 'function') {
          const stage = isSeriesTowerType(type)
            ? resolveSeriesStageChoice(s, type, selectedStageBySeries[type])
            : null;
          const cost = type === 'blind_box'
            ? getBlindBoxUiInfo(s).cost
            : (isSeriesTowerType(type) ? getSeriesBuildCost(type, stage) : getBuildCost(type));
          onBuildBlocked({ type, stage, cost, reason });
        }
        if (typeof notify === 'function') notify(reason, 'warn');
        return;
      }
      if (isSeriesTowerType(type)) activeSeries = type;
      const pending = s?.ui?.pendingTile || null;
      const options = isSeriesTowerType(type)
        ? { stage: resolveSeriesStageChoice(s, type, selectedStageBySeries[type]) }
        : {};
      if (pending && typeof onBuildAt === 'function') {
        armOpen = false;
        onBuildAt(type, options, pending);
      } else if (typeof onBuild === 'function') {
        armOpen = false;
        onBuild(type, options);
      }
    }
  });

  function openArm(preferredSub) {
    const s = currentState();
    const runKey = s ? `${s.seed}|${s.roomId || ''}|${s.mode || ''}` : '';
    if (runKey) lastRunKey = runKey;
    if (preferredSub && MOBILE_DOCK_TABS.some((t) => t.id === preferredSub)) {
      activeSub = preferredSub;
    }
    armOpen = true;
    setSnap('half');
    update(s);
    scrollActiveTabIntoView();
  }

  function closeArm() {
    if (!armOpen) return false;
    armOpen = false;
    update(currentState());
    return true;
  }

  function update(nextState, opts = null) {
    if (opts && typeof opts.contractActive === 'boolean') {
      setContractActive(opts.contractActive);
    }
    state = nextState || state;
    const s = currentState();
    const runKey = s ? `${s.seed}|${s.roomId || ''}|${s.mode || ''}` : '';
    if (runKey && runKey !== lastRunKey) {
      lastRunKey = runKey;
      activeSub = 'tower';
      activeSeries = 'acid';
      selectedStageBySeries.acid = null;
      selectedStageBySeries.oxid = null;
      selectedStageBySeries.chelate = null;
      selectedStageBySeries.alkali = null;
      armOpen = false;
      setSnap('half');
    }
    const pending = s?.ui?.pendingTile || null;
    if (pending) armOpen = false;
    const wasShown = !el.hidden;
    const shouldShow = Boolean(s?.player?.inBed && (pending || armOpen) && !s?.ui?.selectedBuildingId && !s?.ui?.quickTarget);
    el.hidden = !shouldShow;
    if (!wasShown && shouldShow) {
      setSnap('half');
    }
    if (shouldShow) {
      renderContent(s, pending);
    }
  }

  return {
    el,
    openArm,
    closeArm,
    setContractActive,
    setSnap,
    getSnap: () => sheetSnap,
    isArmOpen: () => armOpen,
    isOpen: () => !el.hidden,
    update,
  };
}

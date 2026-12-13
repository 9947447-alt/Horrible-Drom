// 实验台建造抽屉：分栏式炮台/设备抽屉、多系列炮台阶段切换、就地更新不吞点击、实时档案预览与费用校验。
// 所有名称与数值均从 src/content/ 读取，不在 UI 中硬编码。

import {
  CONFIG, TOWER_SERIES, ACID_STAGES, SPECIAL_TOWERS, DEVICES, BLIND_BOX_DEF, REACTIONS,
  isSeriesTowerType, getSeriesMeta, getSeriesStages, getSeriesStage, getSeriesBuildCost, getSeriesUnlocked,
  getBuildDef, getSpecialDef, getSpecialStats, getSpecialUpgradeCost,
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
          suggestions.push({
            reactionId: def.id,
            reactionName: def.name,
            accent: def.accent || '#c7e8a8',
            buildType: 'neutralizer',
            buildName: '中和池',
          });
        }
      }
      continue;
    }
    const [aType, bType] = def.requires;
    for (const b of buildings) {
      const distTiles = Math.hypot(tile.x - b.tile.x, tile.y - b.tile.y);
      const isCardinal = distTiles <= 1.05;
      if (!isCardinal) continue;
      const partner = b.type === aType ? bType : (b.type === bType ? aType : null);
      if (!partner) continue;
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

export function unavailableReason(item, state, preferredStage = null) {
  if (isSeriesTowerType(item.type)) {
    const stage = resolveSeriesStageChoice(state, item.type, preferredStage);
    const targetCost = getSeriesBuildCost(item.type, stage);
    const targetReason = disabledReasonForResource(state, targetCost);
    if (!targetReason) return '';
    const cheapest = getSeriesBuildCost(item.type, 1);
    const cheapestReason = disabledReasonForResource(state, cheapest);
    if (cheapestReason) return `最低阶段也造不起：${cheapestReason}`;
    return targetReason;
  }
  if (item.type === 'blind_box') {
    const info = getBlindBoxUiInfo(state);
    if (info.freeCharges > 0) return '';
    if (info.cooldown > 0.05) return `盲盒冷却中（还剩 ${Math.ceil(info.cooldown)}s）`;
    return disabledReasonForResource(state, info.cost);
  }
  const def = getBuildDef(item.type);
  if (!def) return '未知装置';
  const count = countBuildings(state, item.type);
  if (def.maxCount && count >= def.maxCount) return `已达数量上限（${count}/${def.maxCount}）`;
  return disabledReasonForResource(state, def.buildCost);
}

function buildCardHtml(item, state, hotkeyEnabled, selectedStage) {
  const info = cardBuildInfo(item, state, selectedStage);
  const reason = unavailableReason(item, state, selectedStage);
  const tip = reason ? `${reason}｜${info.tip}` : info.tip;
  const isSeries = isSeriesTowerType(item.type);
  const badgeHtml = isSeries
    ? `<span class="build-card__stage-btn" data-dock-series-badge="${esc(item.type)}"${item.type === 'acid' ? ' data-dock-acid-badge="1"' : ''} title="点击切换${esc(item.name)}阶段">阶段 ${roman(info.activeStage)}${icon('chevronDown', '', 11)}</span>`
    : `<span class="build-card__limit"${info.badge ? '' : ' hidden'}>${esc(info.badge || '')}</span>`;
  const keyHtml = hotkeyEnabled && item.hotkey
    ? `<span class="build-card__key">${esc(item.hotkey)}</span>`
    : '<span class="build-card__key" hidden></span>';
  return `
    <button type="button" class="build-card${reason ? ' is-poor' : ''}${hotkeyEnabled ? '' : ' no-hotkey'}"
      data-dock-build="${esc(item.type)}" data-tip="${esc(tip)}" title="${esc(tip)}"
      style="--card-accent:${esc(info.accent)}" aria-label="${esc(info.name)}，${esc(info.meta)}">
      <span class="build-card__top">
        <span class="build-card__icon">${icon(info.icon, '', 18)}</span>
        ${badgeHtml}
        ${keyHtml}
      </span>
      <span class="build-card__name">${esc(info.name)}</span>
      <span class="build-card__meta">${esc(info.meta)}</span>
      <span class="build-card__cost">${info.cost && (info.cost.dream || info.cost.reagent) ? costHtml(info.cost) : `<span class="cost cost--free">${item.type === 'blind_box' ? '免费' : '—'}</span>`}</span>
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

function previewHtml(item, state, selectedStage) {
  if (!item) {
    const acidLv = getSeriesUnlocked(state, 'acid');
    const oxidLv = getSeriesUnlocked(state, 'oxid');
    const chelateLv = getSeriesUnlocked(state, 'chelate');
    const count = ((state && state.buildings) || []).length;
    const reactions = ((state && state.reactions) || []).length;
    return `
      <div class="dock__preview-head">
        <span class="dock__preview-kicker">实验台 · 建造抽屉</span>
        <span class="dock__preview-badge">反应 ${reactions}/${REACTIONS.length}</span>
      </div>
      <p class="dock__preview-stats">酸 ${roman(acidLv)} / 氧 ${roman(oxidLv)} / 络 ${roman(chelateLv)} · 已部署 ${count} 座</p>
      <p class="dock__preview-react">点主卡直接建塔 · 点角标切换系列阶段</p>`;
  }
  const info = cardBuildInfo(item, state, selectedStage);
  const reactions = reactionsForBuildingType(item.type);
  const reactionText = reactions.length
    ? reactions.slice(0, 2).map((r) => `${r.name}（${reactionRequiresText(r)}）`).join(' · ')
    : (isSeriesTowerType(item.type) ? getSeriesMeta(item.type).positioning : '独立运作 · 可受辅助装置光环增幅');
  return `
    <div class="dock__preview-head" style="--preview-accent:${esc(info.accent)}">
      <span class="dock__preview-title">${icon(info.icon, '', 14)}<b>${esc(isSeriesTowerType(item.type) ? info.stageName : info.name)}</b></span>
      <span class="dock__preview-badge">${esc(info.typeMeta)}</span>
    </div>
    <p class="dock__preview-stats">${esc(info.statsLine || info.tip)}</p>
    <p class="dock__preview-react">${icon('spark', '', 12)}<span>${esc(reactionText)}</span></p>`;
}

export function createDock({ onBuild, onCancel, notify, getState }) {
  const el = document.createElement('footer');
  el.className = 'dock';
  el.setAttribute('aria-label', '实验台建造抽屉');
  const towerCount = CATALOG.filter((item) => item.category === 'tower').length;
  const deviceCount = CATALOG.filter((item) => item.category === 'device').length;
  el.innerHTML = `
    <div class="dock__tabs" role="tablist" aria-label="建造分类">
      <button type="button" class="dock-tab is-active" data-dock-tab="tower" role="tab" aria-selected="true">
        <span class="dock-tab__ico">${icon('burst', '', 15)}</span>
        <span class="dock-tab__label">炮台</span>
        <span class="dock-tab__count">${towerCount}</span>
      </button>
      <button type="button" class="dock-tab" data-dock-tab="device" role="tab" aria-selected="false">
        <span class="dock-tab__ico">${icon('flask', '', 15)}</span>
        <span class="dock-tab__label">设备</span>
        <span class="dock-tab__count">${deviceCount}</span>
      </button>
      <button type="button" class="dock-tab" data-dock-tab="blindbox" role="tab" aria-selected="false">
        <span class="dock-tab__ico">${icon('blind_box', '', 15)}</span>
        <span class="dock-tab__label">盲盒</span>
        <span class="dock-tab__count">B</span>
      </button>
      <div class="dock__mode" hidden data-dock-mode>
        <span class="dock__mode-dot" aria-hidden="true"></span>
        <span data-dock-mode-label>建造中</span>
        <button type="button" class="dock__mode-x" data-dock-cancel aria-label="取消建造" title="取消建造（Esc）">${icon('close', '', 12)}</button>
      </div>
    </div>
    <div class="dock__cards" data-dock-cards></div>
    <div class="dock__preview" data-dock-preview></div>
    <div class="dock-pop paper" data-dock-pop hidden role="dialog" aria-label="选择炮台系列与阶段"></div>`;

  const cardsEl = el.querySelector('[data-dock-cards]');
  const tabs = Array.from(el.querySelectorAll('[data-dock-tab]'));
  const modeEl = el.querySelector('[data-dock-mode]');
  const modeLabel = el.querySelector('[data-dock-mode-label]');
  const popEl = el.querySelector('[data-dock-pop]');
  const previewEl = el.querySelector('[data-dock-preview]');

  let category = 'tower';
  let state = null;
  let popOpen = false;
  let popSeries = 'acid';
  const selectedStageBySeries = { acid: null, oxid: null, chelate: null };
  const lastShownStageBySeries = { acid: 1, oxid: 1, chelate: 1 };
  let hoveredType = null;
  let builtCategory = '';
  let lastPopStructKey = '';
  let lastPreviewKey = '';
  let lastRunKey = '';
  let outsideHandler = null;
  const cardRefs = new Map();
  let popRowRefs = [];
  let popSeriesTabRefs = [];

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
    wrap.innerHTML = buildCardHtml(item, s, hotkeyEnabled, stageChoice).trim();
    return wrap.firstElementChild;
  }

  function renderCards(force = false) {
    const s = currentState();
    if (!force && category === builtCategory && cardRefs.size > 0) return;
    builtCategory = category;
    cardsEl.innerHTML = '';
    cardRefs.clear();
    CATALOG.filter((item) => item.category === category).forEach((item) => {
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
    const key = [
      item ? item.type : 'summary',
      stageChoice || 0,
      getSeriesUnlocked(s, 'acid'),
      getSeriesUnlocked(s, 'oxid'),
      getSeriesUnlocked(s, 'chelate'),
      ((s && s.buildings) || []).length,
      ((s && s.reactions) || []).length,
      item ? countBuildings(s, item.type) : 0,
      item && item.type === 'blind_box' ? `${Number(s?.player?.bedLevel) || 1}:${Number(s?.player?.freeBlindBoxes) || 0}:${Math.ceil(Math.max(0, (Number(s?.player?.blindBoxReadyAt) || 0) - (Number(s?.now) || 0)))}` : '',
    ].join('|');
    if (key === lastPreviewKey) return;
    lastPreviewKey = key;
    previewEl.innerHTML = previewHtml(item, s, stageChoice);
  }

  function refreshCards() {
    const s = currentState();
    const armedType = s && s.ui && s.ui.buildMode ? s.ui.buildMode.type : null;
    CATALOG.forEach((item) => {
      const card = cardRefs.get(item.type);
      if (!card) return;
      const stageChoice = effectiveStageFor(s, item.type);
      const reason = unavailableReason(item, s, stageChoice);
      const info = cardBuildInfo(item, s, stageChoice);
      card.classList.toggle('is-poor', Boolean(reason));
      const tip = reason ? `${reason}｜${info.tip}` : info.tip;
      if (card.getAttribute('data-tip') !== tip) card.setAttribute('data-tip', tip);
      if (card.getAttribute('title') !== tip) card.setAttribute('title', tip);
      card.classList.toggle('is-arming', armedType === item.type);
      card.style.setProperty('--card-accent', info.accent);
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
        const next = info.cost && (info.cost.dream || info.cost.reagent)
          ? costHtml(info.cost)
          : (item.type === 'blind_box' ? '<span class="cost cost--free">免费</span>' : '');
        if (costEl.innerHTML !== next) costEl.innerHTML = next;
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
    if (next !== 'tower' && next !== 'device' && next !== 'blindbox') return;
    if (next === category) return;
    category = next;
    if (popOpen) closePopover();
    renderCards(true);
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
        if (typeof notify === 'function') notify(`${getSeriesStage(item.type, stage).name}：${reason}`, 'warn');
        return;
      }
      if (typeof onBuild === 'function') onBuild(item.type, { stage });
      return;
    }
    const reason = unavailableReason(item, s, null);
    if (reason) {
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
      if (item.category !== category) setCategory(item.category);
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

  function update(nextState) {
    state = nextState || state;
    const runKey = state ? `${state.seed}|${state.roomId || ''}|${state.mode || ''}` : '';
    if (runKey && runKey !== lastRunKey) {
      lastRunKey = runKey;
      selectedStageBySeries.acid = null;
      selectedStageBySeries.oxid = null;
      selectedStageBySeries.chelate = null;
      lastShownStageBySeries.acid = 1;
      lastShownStageBySeries.oxid = 1;
      lastShownStageBySeries.chelate = 1;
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
    if (item.category !== category) setCategory(item.category);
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

export function createMobileBuildSheet({ onBuild, onBuildAt, onToggleContinuous, onClose, notify, getState }) {
  const el = document.createElement('section');
  el.className = 'mobile-sheet mbuild-sheet';
  el.hidden = true;
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', '手机建造面板');
  el.innerHTML = `
    <div class="mobile-sheet__head mbuild-sheet__head">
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
        <button type="button" class="iconbtn mobile-sheet__close" data-ms-close aria-label="关闭建造面板">
          ${icon('close', '', 18)}
        </button>
      </div>
    </div>
    <div class="mbuild-rxn" data-ms-rxn hidden></div>
    <div class="mbuild-tabs" role="tablist" aria-label="建造细分分类">
      ${MOBILE_DOCK_TABS.map((tab, idx) => `
        <button type="button" class="mbuild-tab${idx === 0 ? ' is-active' : ''}" data-ms-tab="${esc(tab.id)}" role="tab" aria-selected="${idx === 0 ? 'true' : 'false'}">
          <span class="mbuild-tab__ico">${icon(tab.icon, '', 14)}</span>
          <span class="mbuild-tab__label">${esc(tab.label)}</span>
        </button>`).join('')}
    </div>
    <div class="mbuild-stages" data-ms-stages hidden></div>
    <div class="mbuild-grid" data-ms-grid></div>`;

  const titleEl = el.querySelector('[data-ms-title]');
  const subEl = el.querySelector('[data-ms-sub]');
  const contBtn = el.querySelector('[data-ms-cont]');
  const rxnEl = el.querySelector('[data-ms-rxn]');
  const tabs = Array.from(el.querySelectorAll('[data-ms-tab]'));
  const stagesEl = el.querySelector('[data-ms-stages]');
  const gridEl = el.querySelector('[data-ms-grid]');

  let activeSub = 'tower';
  let activeSeries = 'acid';
  const selectedStageBySeries = { acid: null, oxid: null, chelate: null };
  let armOpen = false;
  let state = null;
  let lastRunKey = '';
  let builtGridSub = '';
  let cardRefs = [];
  let stageRefs = [];
  let seriesBtnRefs = [];
  let lastStagesStructKey = '';
  let lastRxnStructKey = '';
  let lastHeaderKey = '';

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

    if (rxnEl) {
      const suggestions = isTileMode ? getNeighborReactionSuggestions(s, pendingTile) : [];
      const topSuggestions = suggestions.slice(0, 3);
      const rxnStructKey = topSuggestions.map((sug) => `${sug.buildType}:${sug.reactionName}`).join('|');
      if (rxnStructKey !== lastRxnStructKey) {
        lastRxnStructKey = rxnStructKey;
        if (topSuggestions.length) {
          rxnEl.hidden = false;
          rxnEl.innerHTML = `<span class="mbuild-rxn__label">${icon('spark', '', 13)} 邻格可触发</span>` + topSuggestions.map((sug) => `
            <button type="button" class="mbuild-rxn__chip" data-ms-suggest="${esc(sug.buildType)}" style="--rxn-accent:${esc(sug.accent)}">
              <b>${esc(sug.buildName)}</b><small>→ ${esc(sug.reactionName)}</small>
            </button>`).join('');
        } else {
          rxnEl.hidden = true;
          rxnEl.innerHTML = '';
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
          <button type="button" class="mbuild-card" data-mbuild-type="${esc(item.type)}"
            data-reason="" aria-label="${esc(item.name)}">
            <span class="mbuild-card__top">
              <span class="mbuild-card__ico" data-mc-ico></span>
              <b class="mbuild-card__name" data-mc-name></b>
              <span class="mbuild-card__badge" data-mc-badge hidden></span>
            </span>
            <span class="mbuild-card__meta" data-mc-meta></span>
            <span class="mbuild-card__foot">
              <span class="mbuild-card__cost" data-mc-cost></span>
              <span class="mbuild-card__reason" data-mc-reason hidden></span>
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
            reasonEl: btn.querySelector('[data-mc-reason]'),
            lastIcon: '',
            lastCostHtml: '',
            lastAccent: '',
          };
        });
      }
      const armedType = s?.ui?.buildMode?.type || null;
      for (const ref of cardRefs) {
        const { item, btn, icoEl, nameEl, badgeEl, metaEl, costEl, reasonEl } = ref;
        const isSeries = isSeriesTowerType(item.type);
        const stageChoice = isSeries
          ? resolveSeriesStageChoice(s, item.type, selectedStageBySeries[item.type])
          : null;
        const info = cardBuildInfo(item, s, stageChoice);
        const reason = unavailableReason(item, s, stageChoice);
        const title = isSeries ? info.stageName : info.name;
        btn.classList.toggle('is-poor', Boolean(reason));
        btn.classList.toggle('is-arming', armedType === item.type);
        const nextReason = reason || '';
        if (btn.getAttribute('data-reason') !== nextReason) {
          btn.setAttribute('data-reason', nextReason);
        }
        if (ref.lastAccent !== info.accent) {
          ref.lastAccent = info.accent;
          btn.style.setProperty('--card-accent', info.accent);
        }
        const nextAria = `${title}，${info.meta}`;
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
          const nextCostHtml = info.cost && (info.cost.dream || info.cost.reagent)
            ? costHtml(info.cost)
            : `<span class="cost cost--free">${item.type === 'blind_box' ? '免费开启' : '—'}</span>`;
          if (ref.lastCostHtml !== nextCostHtml) {
            ref.lastCostHtml = nextCostHtml;
            costEl.innerHTML = nextCostHtml;
          }
        }
        if (reasonEl) {
          reasonEl.hidden = !nextReason;
          if (nextReason && reasonEl.textContent !== nextReason) reasonEl.textContent = nextReason;
        }
      }
    }
  }

  el.addEventListener('click', (event) => {
    const s = currentState();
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
    if (preferredSub && MOBILE_DOCK_TABS.some((t) => t.id === preferredSub)) {
      activeSub = preferredSub;
    }
    armOpen = true;
    update(currentState());
  }

  function closeArm() {
    if (!armOpen) return false;
    armOpen = false;
    update(currentState());
    return true;
  }

  function update(nextState) {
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
      armOpen = false;
    }
    const pending = s?.ui?.pendingTile || null;
    if (pending) armOpen = false;
    const shouldShow = Boolean(s?.player?.inBed && (pending || armOpen) && !s?.ui?.selectedBuildingId && !s?.ui?.quickTarget);
    el.hidden = !shouldShow;
    if (shouldShow) {
      renderContent(s, pending);
    }
  }

  return {
    el,
    openArm,
    closeArm,
    isArmOpen: () => armOpen,
    isOpen: () => !el.hidden,
    update,
  };
}

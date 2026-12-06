// 实验台建造抽屉：分栏式炮台/设备抽屉、酸系阶段切换、实时档案预览与费用校验。
// 所有名称与数值均从 src/content/ 读取，不在 UI 中硬编码。

import {
  CONFIG, ACID_STAGES, SPECIAL_TOWERS, DEVICES, BLIND_BOX_DEF, REACTIONS,
  getBuildDef, getAcidStage, getAcidBuildCost, getAcidStats,
  getSpecialDef, getSpecialStats, getSpecialUpgradeCost,
  getDeviceDef, getDeviceStats, getDeviceUpgradeCost, getBlindBoxCost, roman,
} from '../content/index.js';
import { icon } from './icons.js';
import {
  esc, fmtNum, fmtPct, costHtml, costText, disabledReasonForResource,
  damageTypeMeta, deviceEffectLine, reactionsForBuildingType, reactionRequiresText,
} from './kit.js';

const HOTKEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

export function getDockCatalog() {
  const towers = [
    {
      type: 'acid',
      category: 'tower',
      name: '酸系主炮',
      short: '酸系',
      icon: 'acid',
      accent: (ACID_STAGES[0] && ACID_STAGES[0].accent) || '#b8e37a',
      meta: '六阶段 · I–III',
      hotkey: HOTKEYS[0],
    },
    ...SPECIAL_TOWERS.map((def, idx) => ({
      type: def.type,
      category: 'tower',
      name: def.name,
      short: def.short || def.name,
      icon: def.icon || 'burst',
      accent: def.accent,
      meta: `Lv I–${roman(def.maxLevel || 10)}`,
      hotkey: HOTKEYS[1 + idx] || '',
    })),
  ];
  const deviceHotkeyOffset = 1 + SPECIAL_TOWERS.length;
  const devices = DEVICES.filter((def) => def.buyable !== false).map((def, idx) => ({
    type: def.type,
    category: 'device',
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
    name: BLIND_BOX_DEF.name,
    short: BLIND_BOX_DEF.short || '盲盒',
    icon: BLIND_BOX_DEF.icon || 'blind_box',
    accent: BLIND_BOX_DEF.accent || '#ff9af2',
    meta: `全池抽奖 · 冷却 ${CONFIG.blindBox?.cooldown || 12}s`,
    hotkey: 'B',
  };
  return towers.concat(devices, [blindBox]);
}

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

export function resolveAcidStageChoice(state, preferredStage) {
  const unlocked = Math.max(1, Math.min(ACID_STAGES.length, Number(state && state.acidUnlocked) || 1));
  if (preferredStage != null) {
    const clamped = Math.max(1, Math.min(unlocked, Number(preferredStage) || 1));
    return clamped;
  }
  let stage = unlocked;
  while (stage > 1 && disabledReasonForResource(state, getAcidBuildCost(stage))) {
    stage -= 1;
  }
  return stage;
}

function compactEffectLine(item, stageOrStats) {
  if (!stageOrStats) return '';
  if (item.type === 'acid') {
    const mech = String(stageOrStats.mechanic || '').split('·')[0].trim();
    return `伤害 ${fmtNum(stageOrStats.baseDamage, 0)}${mech ? ` · ${mech}` : ''}`;
  }
  if (item.category === 'tower') {
    switch (item.type) {
      case 'chlorate': return `热伤 ${fmtNum(stageOrStats.damage, 0)} · 连发爆裂`;
      case 'benzene': return `风伤 ${fmtNum(stageOrStats.damage, 0)} · 群体环攻`;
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

export function cardBuildInfo(item, state, selectedAcidStage = null) {
  if (item.type === 'acid') {
    const unlocked = Math.max(1, Math.min(ACID_STAGES.length, Number(state && state.acidUnlocked) || 1));
    const activeStage = resolveAcidStageChoice(state, selectedAcidStage);
    const stage = getAcidStage(activeStage);
    const cost = getAcidBuildCost(activeStage);
    return {
      name: item.name,
      activeStage,
      stageName: stage.name,
      badge: `阶段 ${roman(activeStage)}/${roman(unlocked)}`,
      meta: compactEffectLine(item, stage),
      cost,
      accent: stage.accent,
      icon: stage.icon || 'acid',
      typeMeta: damageTypeMeta(stage.damageType).name,
      statsLine: `伤害 ${fmtNum(stage.baseDamage, 1)} · 间隔 ${fmtNum(stage.baseInterval, 2)}s · 范围 ${fmtNum(stage.baseRange, 1)}`,
      mechanic: stage.mechanic,
      tip: `${stage.name}（阶段 ${activeStage}）：${stage.desc}`,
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
      statsLine: 'SSR 5% · SR 13% · R 7% · N 15% · 常规炮台/设备 42% · 梦能/试剂/超频 18%',
      mechanic: BLIND_BOX_DEF.mechanic || '随床位翻倍，全池随机开出（含特殊设施）',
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

export function unavailableReason(item, state, selectedAcidStage = null) {
  if (item.type === 'acid') {
    const stage = resolveAcidStageChoice(state, selectedAcidStage);
    const targetCost = getAcidBuildCost(stage);
    const targetReason = disabledReasonForResource(state, targetCost);
    if (!targetReason) return '';
    const cheapest = getAcidBuildCost(1);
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

function buildCardHtml(item, state, hotkeyEnabled, selectedAcidStage) {
  const info = cardBuildInfo(item, state, selectedAcidStage);
  const reason = unavailableReason(item, state, selectedAcidStage);
  const tip = reason ? `${reason}｜${info.tip}` : info.tip;
  const badgeHtml = item.type === 'acid'
    ? `<span class="build-card__stage-btn" data-dock-acid-badge="1">阶段 ${roman(info.activeStage)}${icon('chevronDown', '', 11)}</span>`
    : `<span class="build-card__limit"${info.badge ? '' : ' hidden'}>${esc(info.badge || '')}</span>`;
  return `
    <button type="button" class="build-card${reason ? ' is-poor' : ''}${hotkeyEnabled ? '' : ' no-hotkey'}"
      data-dock-build="${esc(item.type)}" data-tip="${esc(tip)}" title="${esc(tip)}"
      style="--card-accent:${esc(info.accent)}" aria-label="${esc(info.name)}，${esc(info.meta)}">
      <span class="build-card__top">
        <span class="build-card__icon">${icon(info.icon, '', 18)}</span>
        ${badgeHtml}
        <span class="build-card__key">${hotkeyEnabled ? esc(item.hotkey) : '·'}</span>
      </span>
      <span class="build-card__name">${esc(info.name)}</span>
      <span class="build-card__meta">${esc(info.meta)}</span>
      <span class="build-card__cost">${info.cost && (info.cost.dream || info.cost.reagent) ? costHtml(info.cost) : `<span class="cost cost--free">${item.type === 'blind_box' ? '免费' : '—'}</span>`}</span>
    </button>`;
}

function stageRowHtml(stage, unlocked, selectedStage, state) {
  const stageDef = getAcidStage(stage);
  const cost = getAcidBuildCost(stage);
  const isLocked = stage > unlocked;
  const isCurrent = !isLocked && stage === selectedStage;
  const reason = isLocked ? `未解锁 · 酸系研究到阶段 ${stage - 1} III 后可解锁` : disabledReasonForResource(state, cost);
  const tip = reason ? `${stageDef.name}：${reason}` : `${stageDef.name}：${stageDef.desc}`;
  return `
    <button type="button" class="stage-row${isLocked ? ' is-locked' : ''}${isCurrent ? ' is-current' : ''}${reason ? ' is-poor' : ''}"
      data-dock-acid="${stage}" data-tip="${esc(tip)}" title="${esc(tip)}"
      style="--stage-accent:${esc(stageDef.accent)}" aria-label="${esc(stageDef.name)} 阶段 ${stage}">
      <span class="stage-row__badge">${isLocked ? icon('lock', '', 13) : roman(stage)}</span>
      <span class="stage-row__main">
        <b>${esc(stageDef.name)}${isCurrent ? ' <em>当前</em>' : ''}</b>
        <small>${esc(stageDef.mechanic)} · ${esc(stageDef.desc)}</small>
      </span>
      <span class="stage-row__side">
        <span class="stage-row__dmg">${icon(stageDef.icon || 'acid', '', 13)}${esc(damageTypeMeta(stageDef.damageType).name)} ${fmtNum(stageDef.baseDamage, 1)}</span>
        ${isLocked ? '<span class="stage-row__lock">阶段未解锁</span>' : costHtml(cost)}
      </span>
    </button>`;
}

function previewHtml(item, state, selectedAcidStage) {
  if (!item) {
    const unlocked = Math.max(1, Math.min(ACID_STAGES.length, Number(state && state.acidUnlocked) || 1));
    const count = ((state && state.buildings) || []).length;
    const reactions = ((state && state.reactions) || []).length;
    return `
      <div class="dock__preview-head">
        <span class="dock__preview-kicker">实验台 · 建造抽屉</span>
        <span class="dock__preview-badge">反应 ${reactions}/${REACTIONS.length}</span>
      </div>
      <p class="dock__preview-stats">酸系已解锁 I–${roman(unlocked)} · 已部署 ${count} 座装置</p>
      <p class="dock__preview-react">相邻装置自动触发反应链 · 悬停或按 1–0 预览参数</p>`;
  }
  const info = cardBuildInfo(item, state, selectedAcidStage);
  const reactions = reactionsForBuildingType(item.type);
  const reactionText = reactions.length
    ? reactions.slice(0, 2).map((r) => `${r.name}（${reactionRequiresText(r)}）`).join(' · ')
    : '无直接反应链，提供基础辅助收益';
  return `
    <div class="dock__preview-head" style="--preview-accent:${esc(info.accent)}">
      <span class="dock__preview-title">${icon(info.icon, '', 14)}<b>${esc(item.type === 'acid' ? info.stageName : info.name)}</b></span>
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
    <div class="dock-pop paper" data-dock-pop hidden role="dialog" aria-label="选择酸系阶段"></div>`;

  const cardsEl = el.querySelector('[data-dock-cards]');
  const tabs = Array.from(el.querySelectorAll('[data-dock-tab]'));
  const modeEl = el.querySelector('[data-dock-mode]');
  const modeLabel = el.querySelector('[data-dock-mode-label]');
  const popEl = el.querySelector('[data-dock-pop]');
  const previewEl = el.querySelector('[data-dock-preview]');

  let category = 'tower';
  let state = null;
  let acidOpen = false;
  let selectedAcidStage = null;
  let hoveredType = null;
  let builtForUnlock = -1;
  let builtForStage = -1;
  let builtCategory = '';
  let lastPopKey = '';
  let lastPreviewKey = '';
  let lastRunKey = '';
  let outsideHandler = null;
  const cardRefs = new Map();

  function currentState() {
    const s = typeof getState === 'function' ? getState() : state;
    return s || state;
  }

  function makeCard(item, hotkeyEnabled, stageChoice) {
    const wrap = document.createElement('div');
    wrap.innerHTML = buildCardHtml(item, currentState(), hotkeyEnabled, stageChoice).trim();
    return wrap.firstElementChild;
  }

  function renderCards(force = false) {
    const s = currentState();
    const unlocked = Math.max(1, Number(s && s.acidUnlocked) || 1);
    const stageChoice = resolveAcidStageChoice(s, selectedAcidStage);
    if (!force && category === builtCategory && unlocked === builtForUnlock && stageChoice === builtForStage) return;
    builtCategory = category;
    builtForUnlock = unlocked;
    builtForStage = stageChoice;
    cardsEl.innerHTML = '';
    cardRefs.clear();
    CATALOG.filter((item) => item.category === category).forEach((item) => {
      const card = makeCard(item, true, stageChoice);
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
    const stageChoice = resolveAcidStageChoice(s, selectedAcidStage);
    const key = [
      item ? item.type : 'summary',
      stageChoice,
      Number(s && s.acidUnlocked) || 1,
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
    const stageChoice = resolveAcidStageChoice(s, selectedAcidStage);
    CATALOG.forEach((item) => {
      const card = cardRefs.get(item.type);
      if (!card) return;
      const reason = unavailableReason(item, s, stageChoice);
      const info = cardBuildInfo(item, s, stageChoice);
      card.classList.toggle('is-poor', Boolean(reason));
      const tip = reason ? `${reason}｜${info.tip}` : info.tip;
      card.setAttribute('data-tip', tip);
      card.setAttribute('title', tip);
      card.classList.toggle('is-arming', Boolean(s && s.ui && s.ui.buildMode && s.ui.buildMode.type === item.type));
      card.style.setProperty('--card-accent', info.accent);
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
      if (item.type === 'acid') {
        const stageBtn = card.querySelector('[data-dock-acid-badge]');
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
    if (acidOpen) closePopover();
    renderCards(true);
  }

  function popoverPosition() {
    if (!acidOpen) return;
    const card = cardRefs.get('acid');
    if (!card || !popEl.parentElement) return;
    const dockRect = el.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    const left = Math.max(8, Math.min(cardRect.left - dockRect.left, el.clientWidth - popEl.offsetWidth - 8));
    popEl.style.left = `${left}px`;
  }

  function renderPopover(force = false) {
    const s = currentState();
    const unlocked = Math.max(1, Math.min(ACID_STAGES.length, Number(s && s.acidUnlocked) || 1));
    const stageChoice = resolveAcidStageChoice(s, selectedAcidStage);
    const dream = Math.floor(Number(s && s.player && s.player.dream) || 0);
    const reagent = Math.floor(Number(s && s.player && s.player.reagent) || 0);
    const popKey = `${unlocked}|${stageChoice}|${dream}|${reagent}`;
    if (!force && acidOpen && popKey === lastPopKey) return;
    lastPopKey = popKey;
    popEl.innerHTML = `
      <div class="dock-pop__head">
        <span class="dock-pop__title">${icon('acid', '', 15)}酸系主炮 · 选择起始阶段</span>
        <span class="dock-pop__unlock">已解锁 I–${roman(unlocked)}</span>
        <button type="button" class="dock-pop__close iconbtn iconbtn--xs" data-dock-pop-close aria-label="关闭阶段选择">${icon('close', '', 14)}</button>
      </div>
      <div class="dock-pop__list">
        ${ACID_STAGES.map((st) => stageRowHtml(st.stage, unlocked, stageChoice, s)).join('')}
      </div>
      <div class="dock-pop__foot">
        <span>点卡片直接建造当前阶段；点击行项可切换阶段。塔到 III 级后可研究解锁下一阶段。</span>
        <span class="dock-pop__tip">${icon('info', '', 13)} 未解锁阶段需先研究</span>
      </div>`;
    popEl.hidden = false;
    acidOpen = true;
    popoverPosition();
    if (!outsideHandler) {
      outsideHandler = (event) => {
        if (!el.contains(event.target)) closePopover();
      };
      document.addEventListener('pointerdown', outsideHandler, true);
    }
    el.classList.add('dock--pop-open');
  }

  function closePopover() {
    if (!acidOpen) return;
    acidOpen = false;
    lastPopKey = '';
    popEl.hidden = true;
    popEl.innerHTML = '';
    el.classList.remove('dock--pop-open');
    if (outsideHandler) {
      document.removeEventListener('pointerdown', outsideHandler, true);
      outsideHandler = null;
    }
    const acidCard = cardRefs.get('acid');
    if (acidCard && typeof acidCard.focus === 'function') acidCard.focus();
  }

  function openPopover() {
    renderPopover(true);
  }

  function activate(item, { openAcidPop = true } = {}) {
    if (!item) return;
    const s = currentState();
    if (item.type === 'acid') {
      const stage = resolveAcidStageChoice(s, selectedAcidStage);
      if (openAcidPop) {
        if (acidOpen) closePopover();
        else openPopover();
      }
      if (!disabledReasonForResource(s, getAcidBuildCost(stage)) && typeof onBuild === 'function') {
        onBuild('acid', { stage });
      }
      return;
    }
    closePopover();
    if (typeof onBuild === 'function') onBuild(item.type, {});
  }

  function handleAction(kind, value) {
    const s = currentState();
    if (kind === 'tab') { setCategory(value); return; }
    if (kind === 'build') {
      const item = CATALOG.find((entry) => entry.type === value);
      if (!item) return;
      if (item.category !== category) setCategory(item.category);
      activate(item);
      return;
    }
    if (kind === 'acid-stage') {
      const stage = Number(value);
      const unlocked = Math.max(1, Math.min(ACID_STAGES.length, Number(s && s.acidUnlocked) || 1));
      if (stage > unlocked) {
        if (typeof notify === 'function') notify(`阶段 ${stage} 尚未解锁：先研究到阶段 ${stage - 1} 的 III 级`, 'warn');
        return;
      }
      selectedAcidStage = stage;
      const cost = getAcidBuildCost(stage);
      const reason = disabledReasonForResource(s, cost);
      if (reason) {
        if (typeof notify === 'function') notify(`${getAcidStage(stage).name}：${reason}`, 'warn');
        renderCards(true);
        return;
      }
      closePopover();
      renderCards(true);
      if (typeof onBuild === 'function') onBuild('acid', { stage });
      return;
    }
    if (kind === 'cancel') {
      closePopover();
      if (typeof onCancel === 'function') onCancel();
      return;
    }
    if (kind === 'pop-close') { closePopover(); }
  }

  el.addEventListener('click', (event) => {
    const tab = event.target.closest('[data-dock-tab]');
    if (tab) { handleAction('tab', tab.getAttribute('data-dock-tab')); return; }
    const build = event.target.closest('[data-dock-build]');
    if (build) { handleAction('build', build.getAttribute('data-dock-build')); return; }
    const stage = event.target.closest('[data-dock-acid]');
    if (stage) { handleAction('acid-stage', stage.getAttribute('data-dock-acid')); return; }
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
      selectedAcidStage = null;
      if (acidOpen) closePopover();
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
      if (type === 'acid') label = `建造 · ${getAcidStage(buildMode.stage || 1).short}`;
      else {
        const item = CATALOG.find((entry) => entry.type === type);
        label = `建造 · ${item ? item.short : type}`;
      }
      if (modeLabel.textContent !== label) modeLabel.textContent = label;
    }
    if (acidOpen) renderPopover(false);
  }

  function handleHotkey(key) {
    const upper = String(key || '').toUpperCase();
    if (!HOTKEYS.includes(upper) && upper !== 'B') return false;
    if (acidOpen) closePopover();
    const item = CATALOG.find((entry) => entry.hotkey === upper);
    if (!item) return false;
    if (item.category !== category) setCategory(item.category);
    activate(item, { openAcidPop: false });
    return true;
  }

  function handleEscape() {
    if (acidOpen) { closePopover(); return true; }
    return false;
  }

  renderCards(true);

  return {
    el,
    update,
    handleHotkey,
    handleEscape,
    closePopover,
    isPopoverOpen: () => acidOpen,
    destroy() {
      if (outsideHandler) document.removeEventListener('pointerdown', outsideHandler, true);
      outsideHandler = null;
    },
  };
}

// 实验装置档案卡（建筑检查面板）：展示选中装置的属性、反应链激活状态、升级/研究费用与拆除返还。
// 悬浮于建造抽屉上方，高度受控，不遮住屏幕中央 25%–75% × 30%–70%。

import { CONFIG, getBuildDef, getSpecialFacilityDef, getUpgradeCost, isSeriesTowerType } from '../content/index.js';
import { icon } from './icons.js';
import {
  esc, num, fmtPct, costText, buildingName, buildingLevelLabel, buildingIconName, buildingAccent,
  buildingStatParts, upgradeSummary, refundEstimate, refundEstimateDetails, disabledReasonForResource,
  pips, roman, activeReactionsForBuilding, reactionsForBuildingType, reactionRequiresText,
} from './kit.js';

export function buildInspectorViewModel(building, state) {
  if (!building) return null;
  const now = num(state && state.now, 0);
  const disruptedLeft = Math.max(0, num(building.disabledUntil, 0) - now);
  const disrupted = disruptedLeft > 0;
  const cost = getUpgradeCost(building);
  const def = getBuildDef(building.type);
  const spec = getSpecialFacilityDef(building.type);
  const isMax = !cost;
  const unupgradable = building.type === 'blind_box' || (def && (def.maxLevel || 1) <= 1);
  const isEvolve = Boolean(cost && cost.kind === 'evolve');
  const activeReactions = activeReactionsForBuilding(state, building);
  const activeIds = new Set(activeReactions.map((r) => r.id));
  const potentialReactions = reactionsForBuildingType(building.type).filter((r) => !activeIds.has(r.id));
  return {
    name: buildingName(building),
    levelLabel: buildingLevelLabel(building),
    iconName: buildingIconName(building),
    accent: buildingAccent(building),
    rarity: spec?.rarity || '',
    rarityLabel: spec?.rarityLabel || '',
    isSpecialFacility: Boolean(spec),
    unupgradable,
    stats: buildingStatParts(building),
    next: upgradeSummary(building),
    cost,
    isMax,
    isEvolve,
    refund: refundEstimate(building),
    refundDetails: refundEstimateDetails(building),
    disrupted,
    disruptedLeft,
    overheat: Boolean(building.overheat),
    isStarter: Boolean(building.isStarter),
    activeReactions,
    potentialReactions,
  };
}

export function createInspector({ onUpgrade, onEvolve, onSell, onDeselect, onBuildBlocked, notify }) {
  const el = document.createElement('div');
  el.className = 'inspector';
  el.hidden = true;
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', '实验装置档案卡');
  let currentKey = '';
  let state = null;
  let refs = {};
  let building = null;

  function costChip(cost) {
    const parts = [];
    if (cost.dream) parts.push(`<span class="cost cost--dream">${icon('dream', 'cost__ico', 12)}${cost.dream}</span>`);
    if (cost.reagent) parts.push(`<span class="cost cost--reagent">${icon('reagent', 'cost__ico', 12)}${cost.reagent}</span>`);
    return parts.join('');
  }

  function paintButtons() {
    if (!building) return;
    const vm = buildInspectorViewModel(building, state);
    if (!vm) return;
    const { cost, isMax, isEvolve, unupgradable, disrupted, refund, refundDetails } = vm;

    if (refs.upBtn) {
      refs.upBtn.hidden = isEvolve || unupgradable;
      if (!isEvolve && !unupgradable) {
        let reason = '';
        if (isMax) reason = '已达最高等级';
        else if (disrupted) reason = '装置被干扰，暂时无法升级';
        else reason = disabledReasonForResource(state, cost);
        refs.upBtn.classList.toggle('is-disabled', Boolean(reason));
        refs.upBtn.setAttribute('aria-disabled', reason ? 'true' : 'false');
        const tip = reason || `升级到 ${cost ? roman(cost.nextLevel) : ''}：${cost ? costText(cost) : '已满级'}`;
        refs.upBtn.setAttribute('data-tip', tip);
        refs.upBtn.setAttribute('title', tip);
        if (reason) refs.upBtn.setAttribute('data-reason', reason);
        else refs.upBtn.removeAttribute('data-reason');
        const label = refs.upBtn.querySelector('[data-label]');
        if (label) {
          const nextLabel = isMax ? '已满级' : `升级 ${cost && cost.nextLevel ? roman(cost.nextLevel) : ''}`;
          if (label.textContent !== nextLabel) label.textContent = nextLabel;
        }
        const costEl = refs.upBtn.querySelector('[data-cost]');
        if (costEl) {
          const nextCostHtml = isMax ? '' : costChip(cost);
          if (refs.upCostHtml !== nextCostHtml) {
            refs.upCostHtml = nextCostHtml;
            costEl.innerHTML = nextCostHtml;
          }
        }
      }
    }

    if (refs.evoBtn) {
      refs.evoBtn.hidden = !isEvolve;
      if (isEvolve) {
        const reason = disrupted ? '装置被干扰，暂时无法研究' : disabledReasonForResource(state, cost);
        refs.evoBtn.classList.toggle('is-disabled', Boolean(reason));
        refs.evoBtn.setAttribute('aria-disabled', reason ? 'true' : 'false');
        const tip = reason || `研究进入 ${cost.nextName}（阶段 ${building.stage + 1}）`;
        refs.evoBtn.setAttribute('data-tip', tip);
        refs.evoBtn.setAttribute('title', tip);
        if (reason) refs.evoBtn.setAttribute('data-reason', reason);
        else refs.evoBtn.removeAttribute('data-reason');
        const costEl = refs.evoBtn.querySelector('[data-cost]');
        if (costEl) {
          const nextCostHtml = costChip(cost);
          if (refs.evoCostHtml !== nextCostHtml) {
            refs.evoCostHtml = nextCostHtml;
            costEl.innerHTML = nextCostHtml;
          }
        }
      }
    }

    if (refs.disruptSecEl) {
      const secText = `${vm.disruptedLeft.toFixed(1)}s`;
      if (refs.disruptSecEl.textContent !== secText) refs.disruptSecEl.textContent = secText;
    }

    if (refs.sellBtn) {
      const reagent = refundDetails?.reagent || 0;
      const ratioText = fmtPct(CONFIG.sellRefund);
      const ratioSuffix = vm.isSpecialFacility || building.type === 'blind_box' ? '' : `（${ratioText}）`;
      const tipParts = [];
      if (refund > 0) tipParts.push(`${refund} 梦能`);
      if (reagent > 0) tipParts.push(`${reagent} 试剂`);
      const tip = `拆除返还 ${tipParts.join(' · ') || '0 梦能'}${ratioSuffix}`;
      refs.sellBtn.setAttribute('data-tip', tip);
      refs.sellBtn.setAttribute('title', tip);
      refs.sellBtn.setAttribute('aria-label', tip);
      const refundEl = refs.sellBtn.querySelector('[data-refund]');
      if (refundEl) {
        const shortParts = [];
        if (refund > 0) shortParts.push(`+${refund}梦`);
        if (reagent > 0) shortParts.push(`+${reagent}试`);
        const nextRefundText = `返 ${shortParts.join(' ') || '+0梦'}`;
        if (refundEl.textContent !== nextRefundText) refundEl.textContent = nextRefundText;
      }
    }
  }

  function rebuild() {
    const b = building;
    const vm = buildInspectorViewModel(b, state);
    if (!vm) return;
    el.hidden = false;
    el.style.setProperty('--insp-accent', vm.accent);
    const isEvolved = isSeriesTowerType(b.type) && b.level >= 3 && b.stage < 6;

    const statusChips = [
      vm.rarityLabel ? `<span class="mini-chip mini-chip--rarity" style="--rarity-accent:${esc(vm.accent)}" data-tip="特殊设施 · 不可直接购买，仅随机起始或盲盒开出">${esc(vm.rarityLabel)}</span>` : '',
      vm.disrupted ? `<span class="mini-chip mini-chip--warn" data-tip="被梦魇技能干扰">${icon('alert', '', 12)} 干扰 <span data-insp-disrupt-sec>${vm.disruptedLeft.toFixed(1)}s</span></span>` : '',
      vm.isStarter ? '<span class="mini-chip" data-tip="房间自带装置">起始</span>' : '',
      vm.overheat ? '<span class="mini-chip mini-chip--warn" data-tip="连续射击过热">过热</span>' : '',
    ].join('');

    const tileBadge = b.tile && Number.isInteger(b.tile.x) && Number.isInteger(b.tile.y)
      ? `<span class="inspector__coord">(${b.tile.x},${b.tile.y})</span>`
      : '';

    const activeHtml = vm.activeReactions.map((r) => `
      <span class="insp-rxn is-on" style="--rxn-accent:${esc(r.accent || '#5ef2d6')}" data-tip="${esc(r.desc)}">
        ${icon(r.icon || 'spark', '', 12)}<b>${esc(r.name)}</b><em>生效</em>
      </span>`).join('');
    const potentialHtml = !vm.activeReactions.length && vm.potentialReactions.length
      ? vm.potentialReactions.slice(0, 2).map((r) => `
        <span class="insp-rxn" style="--rxn-accent:${esc(r.accent || '#b8ad96')}" data-tip="${esc(r.desc)}">
          ${icon('bond', '', 12)}<span>可配 ${esc(r.name)}（${esc(reactionRequiresText(r))}）</span>
        </span>`).join('')
      : '';
    const reactionBar = (activeHtml || potentialHtml)
      ? `<div class="inspector__reactions">${activeHtml}${potentialHtml}</div>`
      : '';

    el.innerHTML = `
      <span class="inspector__accent" aria-hidden="true"></span>
      <div class="inspector__main">
        <div class="inspector__titleline">
          <span class="inspector__icon">${icon(vm.iconName, '', 19)}</span>
          <b class="inspector__name">${esc(vm.name)}</b>
          <span class="inspector__level">${esc(vm.levelLabel)}</span>
          ${isSeriesTowerType(b.type) ? pips(b.level, 3, 'pips--sm') : ''}
          ${tileBadge}
          ${statusChips}
        </div>
        ${reactionBar}
        <div class="inspector__stats">${vm.stats.map((part) => `<span>${esc(part)}</span>`).join('')}</div>
        <div class="inspector__next">
          ${vm.next.detail ? `${icon('upgrade', '', 12)}<span>${esc(vm.next.detail)}</span>` : ''}
          ${isEvolved ? `<span class="inspector__hint">${icon('spark', '', 12)}研究后本塔进入下一阶段 I 级</span>` : ''}
        </div>
      </div>
      <div class="inspector__actions">
        <button type="button" class="btn btn--primary btn--sm" data-insp="upgrade">
          ${icon('upgrade', 'btn__ico', 14)}<span class="btn__label" data-label></span><span class="btn__cost" data-cost></span>
        </button>
        <button type="button" class="btn btn--study btn--sm" data-insp="evolve" hidden>
          ${icon('spark', 'btn__ico', 14)}<span class="btn__label" data-label>研究下一阶段</span><span class="btn__cost" data-cost></span>
        </button>
        <button type="button" class="btn btn--coral btn--sm" data-insp="sell" data-build-demolish="1">
          ${icon('trash', 'btn__ico', 14)}<span class="btn__label">拆除</span><span class="btn__cost inspector__refund" data-refund>返 ${vm.refund > 0 ? `+${vm.refund}梦` : ''}${vm.refund > 0 && vm.refundDetails?.reagent ? ' ' : ''}${vm.refundDetails?.reagent ? `+${vm.refundDetails.reagent}试` : (!vm.refund ? '+0梦' : '')}</span>
        </button>
        <button type="button" class="iconbtn iconbtn--xs inspector__close" data-insp="deselect" aria-label="关闭档案卡" data-tip="关闭（Esc）">
          ${icon('close', '', 14)}
        </button>
      </div>`;
    refs = {
      upBtn: el.querySelector('[data-insp="upgrade"]'),
      evoBtn: el.querySelector('[data-insp="evolve"]'),
      sellBtn: el.querySelector('[data-insp="sell"]'),
      closeBtn: el.querySelector('[data-insp="deselect"]'),
      disruptSecEl: el.querySelector('[data-insp-disrupt-sec]'),
      upCostHtml: '',
      evoCostHtml: '',
    };
    paintButtons();
  }

  el.addEventListener('click', (event) => {
    const upgrade = event.target.closest('[data-insp="upgrade"]');
    if (upgrade) {
      if (upgrade.getAttribute('aria-disabled') === 'true') {
        const reason = upgrade.getAttribute('data-reason') || '当前无法升级';
        if (/缺(?:梦能|试剂)/.test(reason) && typeof onBuildBlocked === 'function' && building) {
          onBuildBlocked({
            type: building.type,
            stage: building.stage || null,
            cost: getUpgradeCost(building),
            reason,
          });
        }
        if (typeof notify === 'function') notify(reason, 'warn');
        return;
      }
      if (typeof onUpgrade === 'function') onUpgrade();
      return;
    }
    const evolve = event.target.closest('[data-insp="evolve"]');
    if (evolve) {
      if (evolve.getAttribute('aria-disabled') === 'true') {
        const reason = evolve.getAttribute('data-reason') || '当前无法研究';
        if (/缺(?:梦能|试剂)/.test(reason) && typeof onBuildBlocked === 'function' && building) {
          onBuildBlocked({
            type: building.type,
            stage: building.stage ? building.stage + 1 : null,
            cost: getUpgradeCost(building),
            reason,
          });
        }
        if (typeof notify === 'function') notify(reason, 'warn');
        return;
      }
      if (typeof onEvolve === 'function') onEvolve();
      return;
    }
    const sell = event.target.closest('[data-insp="sell"]');
    if (sell) {
      if (typeof onSell === 'function') onSell();
      return;
    }
    if (event.target.closest('[data-insp="deselect"]')) {
      if (typeof onDeselect === 'function') onDeselect();
    }
  });

  function update(nextState) {
    state = nextState || state;
    const list = (state && state.buildings) || [];
    const id = state && state.ui && state.ui.selectedBuildingId;
    building = id ? list.find((b) => b && b.id === id) || null : null;
    if (!building) {
      el.hidden = true;
      currentKey = '';
      return;
    }
    const now = num(state && state.now, 0);
    const isDisrupted = num(building.disabledUntil, 0) > now ? 1 : 0;
    const activeIds = activeReactionsForBuilding(state, building).map((r) => r.id).join(',');
    const key = `${building.id}|${building.type}|${building.level}|${building.stage}|${activeIds}|${isDisrupted}|${building.overheat ? 1 : 0}`;
    if (key !== currentKey) {
      currentKey = key;
      rebuild();
    }
    paintButtons();
  }

  return { el, update, getBuilding: () => building };
}

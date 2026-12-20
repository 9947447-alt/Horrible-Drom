// UI 工具层：格式化、静态组件片段、内容数据派生。
// 只读 content/state；不修改任何游戏状态。

import {
  CONFIG, DIFFICULTIES, getRunDifficultyProfile, DAMAGE_TYPES, NIGHTMARES, REACTIONS,
  ACID_STAGES, OXID_STAGES, CHELATE_STAGES, TOWER_SERIES,
  SPECIAL_TOWERS, DEVICES, SPECIAL_FACILITIES, SPECIAL_FACILITY_LOOKUP,
  BLIND_BOX_DEF, ROOMS,
  getBuildDef, getAcidStage, getAcidStats, getAcidUpgradeCost, getAcidBuildCost,
  isSeriesTowerType, getSeriesMeta, getSeriesStage, getSeriesStats,
  getSpecialStats, getSpecialUpgradeCost, getDeviceStats, getDeviceUpgradeCost,
  getSpecialFacilityDef, getSpecialFacilityStats, getSpecialFacilityUpgradeCost,
  isSpecialFacilityType, getBlindBoxCost, getDoorRepairCost, getDoorRegenPct, getBuildingSellRefund,
  getBuildingStats, getBuildingLabel, getUpgradeCost, getRoom, isBuildableTile, roman,
} from '../content/index.js';
import { icon } from './icons.js';

export {
  CONFIG, DIFFICULTIES, DAMAGE_TYPES, NIGHTMARES, REACTIONS,
  ACID_STAGES, OXID_STAGES, CHELATE_STAGES, TOWER_SERIES,
  SPECIAL_TOWERS, DEVICES, SPECIAL_FACILITIES, BLIND_BOX_DEF, ROOMS,
};
export {
  getBuildDef, getAcidStage, getAcidStats, getAcidUpgradeCost, getAcidBuildCost,
  isSeriesTowerType, getSeriesMeta, getSeriesStage, getSeriesStats,
  getSpecialStats, getSpecialUpgradeCost, getDeviceStats, getDeviceUpgradeCost,
  getSpecialFacilityDef, getSpecialFacilityStats, getSpecialFacilityUpgradeCost,
  isSpecialFacilityType, getBlindBoxCost, getDoorRepairCost, getDoorRegenPct, getBuildingSellRefund,
  getBuildingStats, getBuildingLabel, getUpgradeCost, getRoom, isBuildableTile, roman,
};

// ---------- 基础 ----------

export function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

export function clamp(value, min = 0, max = 1) {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

export function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function fmtInt(value, fallback = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return String(fallback);
  return Math.round(n).toLocaleString('zh-CN');
}

export function fmtNum(value, digits = 1) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  if (abs >= 10000) return `${(n / 1000).toFixed(1)}k`;
  if (abs >= 100) return String(Math.round(n));
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(digits);
}

export function fmtRate(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return '+0';
  return `+${n >= 10 ? n.toFixed(0) : n.toFixed(1)}`;
}

// 明确的人类可读时长："6 分 57 秒"，避免和夜钟 HH:MM 混淆。
export function fmtSpan(seconds) {
  const n = Number(seconds);
  if (!Number.isFinite(n)) return '—';
  const total = Math.max(0, Math.ceil(n));
  const m = Math.floor(total / 60);
  const sec = total % 60;
  if (m <= 0) return `${sec} 秒`;
  if (sec <= 0) return `${m} 分`;
  return `${m} 分 ${sec} 秒`;
}

export function fmtDuration(seconds) {
  const n = Number(seconds);
  if (!Number.isFinite(n)) return '--:--';
  const total = Math.max(0, Math.ceil(n));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// state.clock 为本夜累计秒数（MM:SS），无天亮上限。
// 值班记录里的“最佳夜钟”：04:20 / 1:02:30（数值来自 nightElapsed 秒）。
export function fmtNight(seconds) {
  const n = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(n / 3600);
  const m = Math.floor((n % 3600) / 60);
  const s = n % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function fmtDateStamp(ts) {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return '';
  const d = new Date(n);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function fmtClock(clock) {
  const total = Math.max(0, Math.round(Number(clock) || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function fmtPct(value, digits = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0%';
  return `${(n * 100).toFixed(digits)}%`;
}

export function difficultyOf(idOrState) {
  if (idOrState && typeof idOrState === 'object') {
    return getRunDifficultyProfile(idOrState);
  }
  return DIFFICULTIES[idOrState] || DIFFICULTIES.normal;
}

export function phaseLabel(state) {
  const phase = state && state.phase;
  const outcome = phase === 'result' ? state?.result?.outcome : phase;
  if (phase === 'prep') return '准备阶段';
  if (outcome === 'victory') {
    return '梦魇已清';
  }
  if (outcome === 'defeat') {
    return /捕获|闯入/.test(state?.result?.reason || '') ? '已被捕获' : '门已破';
  }
  return '守夜中';
}

// ---------- 图标 / 组件片段 ----------

export function keycap(label) {
  return `<kbd class="keycap">${esc(label)}</kbd>`;
}

export function costHtml(cost) {
  const dream = num(cost && cost.dream);
  const reagent = num(cost && cost.reagent);
  const parts = [];
  if (dream > 0) parts.push(`<span class="cost cost--dream" title="梦能">${icon('dream', 'cost__ico', 13)}<b>${fmtInt(dream)}</b></span>`);
  if (reagent > 0) parts.push(`<span class="cost cost--reagent" title="试剂">${icon('reagent', 'cost__ico', 13)}<b>${fmtInt(reagent)}</b></span>`);
  if (!parts.length) parts.push('<span class="cost cost--free">免费</span>');
  return `<span class="costs">${parts.join('')}</span>`;
}

export function costText(cost) {
  const parts = [];
  if (cost && cost.dream) parts.push(`梦能 ${fmtInt(cost.dream)}`);
  if (cost && cost.reagent) parts.push(`试剂 ${fmtInt(cost.reagent)}`);
  return parts.join(' · ') || '免费';
}

export function btn(opts = {}) {
  const {
    act = '', id = '', value = '', label = '', iconName = '', cls = 'btn',
    tip = '', pressed = null, reason = '', extra = '', type = 'button', ariaLabel = '',
  } = opts;
  const attrs = [`type="${type}"`, `class="${cls}${reason ? ' is-disabled' : ''}"`];
  if (act) attrs.push(`data-act="${esc(act)}"`);
  if (id) attrs.push(`data-id="${esc(id)}"`);
  if (value !== '' && value != null) attrs.push(`data-value="${esc(value)}"`);
  if (tip) attrs.push(`data-tip="${esc(tip)}"`, `title="${esc(tip)}"`);
  if (reason) attrs.push(`aria-disabled="true"`, `data-reason="${esc(reason)}"`, `data-tip="${esc(reason)}"`, `title="${esc(reason)}"`);
  if (pressed === true) attrs.push('aria-pressed="true"');
  if (pressed === false) attrs.push('aria-pressed="false"');
  if (ariaLabel) attrs.push(`aria-label="${esc(ariaLabel)}"`);
  if (extra) attrs.push(extra);
  const ic = iconName ? icon(iconName, 'btn__ico', 16) : '';
  return `<button ${attrs.join(' ')}>${ic}${label ? `<span class="btn__label">${label}</span>` : ''}</button>`;
}

export function iconBtn(opts = {}) {
  return btn({ cls: 'iconbtn', ...opts });
}

// 血条 / 进度条。scale 写入 CSS 自定义属性，避免数字抖动。
export function bar(cls, pctValue, opts = {}) {
  const pct = Math.round(clamp(pctValue) * 1000) / 10;
  const tone = opts.tone ? ` bar--${opts.tone}` : '';
  const label = opts.label ? ` aria-label="${esc(opts.label)}"` : '';
  const role = opts.decorative ? 'aria-hidden="true"' : 'role="progressbar"';
  const extra = opts.decorative ? '' : ` aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"`;
  return `<span class="bar ${cls || ''}${tone}" ${role}${label}${extra}><i class="bar__fill" style="--v:${pct}%"></i></span>`;
}

export function pips(count, max, cls = '') {
  let out = '';
  for (let i = 1; i <= max; i += 1) {
    out += `<i class="pip${i <= count ? ' is-on' : ''}"></i>`;
  }
  return `<span class="pips ${cls}" aria-hidden="true">${out}</span>`;
}

// ---------- 设置 ----------

export function mergeSettings(state, getSettings) {
  let base = {};
  try {
    const fromFn = typeof getSettings === 'function' ? getSettings() : null;
    if (fromFn && typeof fromFn === 'object') base = { ...fromFn };
  } catch (err) {
    base = {};
  }
  if (state && state.settings && typeof state.settings === 'object') {
    base = { ...base, ...state.settings };
  }
  return {
    volume: clamp(base.volume == null ? 0.6 : base.volume),
    muted: Boolean(base.muted),
    reducedMotion: Boolean(base.reducedMotion),
    shake: base.shake !== false,
  };
}

// ---------- 音效 / 状态提示 ----------

export function damageTypeMeta(type) {
  return DAMAGE_TYPES[type] || { name: type || '未知', color: '#d9c9ad', icon: 'impact' };
}

export function weaknessTags(nightmareDef) {
  if (!nightmareDef) return '';
  const weak = (nightmareDef.weaknesses || []).map((t) => {
    const meta = damageTypeMeta(t);
    return `<span class="dtag dtag--weak" style="--dtag:${meta.color}" data-tip="${esc(meta.name)} 弱点 · 伤害 ×1.5" title="${esc(meta.name)} 弱点 · 伤害 ×1.5">${icon(meta.icon, '', 13)}<span>${esc(meta.name)}</span></span>`;
  });
  const resist = (nightmareDef.resistances || []).map((t) => {
    const meta = damageTypeMeta(t);
    return `<span class="dtag dtag--resist" style="--dtag:${meta.color}" data-tip="${esc(meta.name)} 抗性 · 伤害 ×0.5" title="${esc(meta.name)} 抗性 · 伤害 ×0.5">${icon(meta.icon, '', 13)}<span>${esc(meta.name)}</span></span>`;
  });
  return `<span class="dtags">${weak.join('')}${resist.join('')}</span>`;
}

// ---------- 建筑派生 ----------

export function buildingIconName(building) {
  if (!building) return 'spark';
  if (isSeriesTowerType(building.type)) return getSeriesStage(building.type, building.stage).icon || building.type;
  const def = getBuildDef(building.type);
  return (def && def.icon) || 'spark';
}

export function buildingAccent(building) {
  if (!building) return '#ffc75a';
  if (isSeriesTowerType(building.type)) return getSeriesStage(building.type, building.stage).accent || '#b8e37a';
  const def = getBuildDef(building.type);
  return (def && def.accent) || '#ffc75a';
}

export function buildingName(building) {
  if (!building) return '未知装置';
  if (isSeriesTowerType(building.type)) return getSeriesStage(building.type, building.stage).name;
  const def = getBuildDef(building.type);
  return def ? def.name : building.type;
}

export function buildingLevelLabel(building) {
  if (!building) return '';
  if (isSeriesTowerType(building.type)) return `${roman(building.level)} 级 · 阶段 ${building.stage}/6`;
  if (building.type === 'blind_box') return '开启中';
  const def = getBuildDef(building.type);
  if (def && (def.maxLevel || 1) <= 1) return def.rarityLabel || '特殊';
  return roman(building.level || 1);
}

export function deviceEffectLine(type, stats) {
  if (!stats) return '';
  switch (type) {
    case 'dream_mine': return `采梦 +${fmtNum(stats.dreamPerSec || 0, 1)}/s`;
    case 'analyzer': return `试剂 +${fmtNum(stats.reagentPerSec || 0, 1)}/s`;
    case 'condenser': return `减速 ${fmtPct(stats.slowPct)} · 冷伤 ${fmtNum(stats.coldDps || 0, 1)}/s · 范围 ${fmtNum(stats.range, 1)}`;
    case 'vent': return `反隐 ${fmtNum(stats.revealRange, 1)} · 风伤 ${fmtNum(stats.windDps || 0, 1)}/s · 威胁 -${fmtPct(stats.threatReduction)}`;
    case 'catalyst': return `反应效率 +${fmtPct(stats.reactionBoost)} · 范围 ${fmtNum(stats.range, 1)}`;
    case 'neutralizer': return `修门 ${fmtNum(stats.repairPerSec || 0, 0)}+${fmtPct(stats.repairPctPerSec || 0)}/s · 减伤 ${fmtPct(stats.doorDamageReduction)}`;
    case 'accelerator': return `相邻攻速 +${fmtPct(stats.attackSpeedBonus)} · 范围 ${fmtNum(stats.range, 1)}${stats.electric ? ' · 附电' : ''}`;
    case 'atm': return `伤害→梦能 ${fmtPct(stats.conversion)} · 上限 ${fmtNum(stats.capPerSec, 0)}/s · 范围 ${fmtNum(stats.range, 1)}`;
    case 'repair_bot': return `焊修 ${fmtPct(stats.repairPctPerSec || 0.012)}/s（无视锁修）· 范围 ${fmtNum(stats.range, 1)}`;
    case 'thorns_grid': return `门受击反伤 ${fmtPct(stats.reflectPct || 0)} + ${fmtNum(stats.flatReflect || 0, 0)} 电伤`;
    case 'emp_beacon': return `脉冲电伤 ${fmtNum(stats.pulseDamage || 0, 0)} · 晕 ${fmtNum(stats.stunDuration || 0, 1)}s / ${fmtNum(stats.pulseInterval || 8, 1)}s`;
    case 'prism_relay': return `邻炮射程 +${fmtNum(stats.rangeBonus || 0, 1)} · 伤害 +${fmtPct(stats.damageBonus || 0)}`;
    case 'nmr_reactor': return `床与矿机产能 ×${fmtNum(stats.incomeMult || 1.6, 2)} · 每 25s 产脉冲梦能`;
    case 'aqua_regia_cannon': return `无视抗盾 1.35× · +1.2%当前血真伤 · 破甲 · 灼烧减疗`;
    case 'absolute_zero_spire': return `5.5格减速 ${fmtPct(stats.slowPct || 0.4)} · 6s 冰封 · ≤22%脆断+${fmtPct(stats.brittleBonus || 0.35)}`;
    case 'kekule_prism': return `邻炮伤+${fmtPct(stats.damageBonus)}/速+${fmtPct(stats.attackSpeedBonus)}/程+${fmtNum(stats.rangeBonus, 1)} · 免停机护罩`;
    case 'titanium_seal_pump': return `门上限+${fmtPct(stats.doorHpBonus)} · 自愈${fmtPct(stats.repairPctPerSec)}/s · 30%反震`;
    case 'soxhlet_extractor': return `床产35%梦能 + ${fmtNum(stats.reagentPerSec, 1)} 试剂/s · 攻击抽试剂`;
    case 'blindbox_vending': return `盲盒永久 7 折 · 每 65s 存 1 次免费迷你盲盒（限存 2）`;
    case 'unstable_nitro_flask': return `范围高热灼烧减疗 · 每次开火 12% 回火伤自家门 2.5%`;
    case 'dream_loan_terminal': return `额外 +100% 床产梦能 · 仇恨+1.8 · 门承伤+15%（可拆止损）`;
    case 'leaky_thermos': return `固定 3 点温水伤（不成长）· 相邻炮台攻速 -5%（建议拆）`;
    case 'leaking_batteries': return `每 8s 漏失 2% 梦能 · 相邻炮台攻速 -10%（建议拆）`;
    case 'expired_litmus_box': return `仅产 0.08 试剂/s · 梦魇路过变色播报梗（建议拆）`;
    case 'blind_box': return `正在开启未知试剂盲盒……`;
    default: return '';
  }
}

export function buildingStatParts(building) {
  if (!building) return [];
  const stats = getBuildingStats(building);
  if (!stats) return [];
  if (isSeriesTowerType(building.type) || SPECIAL_TOWERS.some((s) => s.type === building.type) || stats.isTower) {
    const type = damageTypeMeta(stats.damageType);
    const parts = [
      `伤害 ${fmtNum(stats.damage, 1)}`,
      `间隔 ${fmtNum(stats.interval, 2)}s`,
      `范围 ${fmtNum(stats.range, 1)}`,
      `类型 ${type.name}`,
    ];
    if (building.type === 'alkali' && stats.aoe > 0) {
      parts.push(`爆径 ${fmtNum(stats.aoe, 1)} 格`);
    }
    if (stats.mechanic) parts.push(stats.mechanic);
    return parts;
  }
  return [deviceEffectLine(building.type, stats)];
}

export function upgradeSummary(building) {
  if (!building) return { text: '', reason: '无可升级目标' };
  const cost = getUpgradeCost(building);
  if (!cost) {
    const def = getBuildDef(building.type);
    const msg = def && (def.maxLevel || 1) <= 1 ? '不可升级' : '已达最高等级';
    return { text: msg, reason: msg };
  }
  const stats = getBuildingStats(building);
  if (cost.kind === 'evolve') {
    return {
      text: `研究进入 ${cost.nextName}`,
      detail: `研究后本塔进入 ${cost.nextName} I，并解锁新阶段`,
      cost,
      kind: 'evolve',
    };
  }
  let detail = '';
  if (isSeriesTowerType(building.type)) {
    const next = getSeriesStats(building.type, building.stage, building.level + 1);
    detail = `伤害 ${fmtNum(stats.damage, 1)} → ${fmtNum(next.damage, 1)} · 间隔 ${fmtNum(stats.interval, 2)} → ${fmtNum(next.interval, 2)}s`;
  } else if (SPECIAL_TOWERS.some((s) => s.type === building.type)) {
    const next = getSpecialStats(building.type, building.level + 1);
    detail = `伤害 ${fmtNum(stats.damage, 1)} → ${fmtNum(next.damage, 1)} · 间隔 ${fmtNum(stats.interval, 2)} → ${fmtNum(next.interval, 2)}s`;
  } else if (isSpecialFacilityType(building.type)) {
    const next = getSpecialFacilityStats(building.type, building.level + 1);
    if (next?.isTower) {
      detail = `伤害 ${fmtNum(stats.damage, 1)} → ${fmtNum(next.damage, 1)} · 间隔 ${fmtNum(stats.interval, 2)} → ${fmtNum(next.interval, 2)}s`;
    } else {
      detail = `升级后：${deviceEffectLine(building.type, next)}`;
    }
  } else {
    const next = getDeviceStats(building.type, building.level + 1);
    detail = `升级后：${deviceEffectLine(building.type, next)}`;
  }
  return { text: `升至 ${roman(cost.nextLevel)}`, detail, cost, kind: 'level' };
}

export function refundEstimateDetails(building) {
  return getBuildingSellRefund(building);
}

export function refundEstimate(building) {
  return getBuildingSellRefund(building).dream || 0;
}

// ---------- 玩家经济派生 ----------

export function bedIncome(state) {
  const level = num(state && state.player && state.player.bedLevel, 1);
  const diff = difficultyOf(state && state.difficulty);
  const base = (CONFIG.bed.income && CONFIG.bed.income[level]) || 0;
  let nmrMult = 1;
  for (const b of (state && state.buildings) || []) {
    if (b && b.type === 'nmr_reactor') {
      nmrMult += Math.max(0, (getSpecialFacilityStats('nmr_reactor', b.level || 1)?.incomeMult || 1) - 1);
    }
  }
  return base * nmrMult * (diff.economyMult || 1);
}

export function dreamMineIncome(state) {
  const diff = difficultyOf(state && state.difficulty);
  const buildings = (state && state.buildings) || [];
  const activeReactions = Array.isArray(state && state.reactions) ? state.reactions : [];
  let nmrMult = 1;
  let extra = 0;
  const rawBed = (CONFIG.bed.income && CONFIG.bed.income[num(state?.player?.bedLevel, 1)]) || 0;
  for (const b of buildings) {
    if (!b) continue;
    if (b.type === 'nmr_reactor') {
      nmrMult += Math.max(0, (getSpecialFacilityStats('nmr_reactor', b.level || 1)?.incomeMult || 1) - 1);
    } else if (b.type === 'soxhlet_extractor') {
      extra += rawBed * (getSpecialFacilityStats('soxhlet_extractor', b.level || 1)?.bedDreamShare || 0);
    } else if (b.type === 'dream_loan_terminal') {
      extra += rawBed * (getSpecialFacilityStats('dream_loan_terminal', b.level || 1)?.bedDreamShare || 0);
    }
  }
  let total = 0;
  for (const b of buildings) {
    if (!b || b.type !== 'dream_mine') continue;
    const stats = getDeviceStats('dream_mine', b.level || 1);
    let rate = (stats.dreamPerSec || 0) * nmrMult * (diff.economyMult || 1);
    if (activeReactions.some((r) => r && r.id === 'piezo_mining' && (r.aId === b.id || r.bId === b.id))) {
      rate *= 1.35;
    }
    total += rate;
  }
  return total + extra * (diff.economyMult || 1);
}

export function totalDreamIncome(state) {
  return bedIncome(state) + dreamMineIncome(state);
}

export function reagentIncome(state) {
  const buildings = (state && state.buildings) || [];
  const diff = difficultyOf(state && state.difficulty);
  return buildings.reduce((sum, b) => {
    if (!b) return sum;
    if (b.type === 'analyzer') {
      return sum + (getDeviceStats('analyzer', b.level).reagentPerSec || 0);
    }
    if (b.type === 'soxhlet_extractor' || b.type === 'expired_litmus_box') {
      return sum + (getSpecialFacilityStats(b.type, b.level || 1)?.reagentPerSec || 0);
    }
    return sum;
  }, 0) * (diff.economyMult || 1);
}

export function doorRepairCost(state) {
  const player = (state && state.player) || {};
  const missing = Math.max(0, num(player.doorMaxHp, 200) - num(player.doorHp, 200));
  if (missing <= 0) return 0;
  return getDoorRepairCost(num(player.doorLevel, 1), missing, num(player.doorMaxHp, 200));
}

export function showerCooldownLeft(state) {
  const now = num(state && state.now, 0);
  const ready = num(state && state.player && state.player.showerReadyAt, 0);
  return Math.max(0, ready - now);
}

export function dawnRemaining() {
  return 0;
}

export function bedUpgradeGate(state) {
  const level = num(state && state.player && state.player.bedLevel, 1);
  const nextLevel = level + 1;
  const need = CONFIG.bed.doorGate && CONFIG.bed.doorGate[nextLevel];
  return need ? { bedLevel: nextLevel, doorLevel: need } : null;
}

// ---------- 房间 / 梦魇预览 ----------

export function roomStarterLabel(room) {
  void room;
  return '纯随机（进房揭晓）';
}

export function isPlayerBoarded(state) {
  return Boolean(!state || !state.player || state.player.inBed !== false);
}

export function buildingTypeLabel(type) {
  if (isSeriesTowerType(type)) return getSeriesMeta(type).name;
  if (type === 'door') return '气密门';
  const def = getBuildDef(type);
  return def ? def.name : String(type || '装置');
}

export function reactionRequiresText(reaction) {
  return ((reaction && reaction.requires) || []).map((key) => buildingTypeLabel(key)).join(' + ');
}

export function reactionsForBuildingType(type) {
  if (!type) return [];
  return REACTIONS.filter((reaction) => Array.isArray(reaction.requires) && reaction.requires.includes(type));
}

export function activeReactionsForBuilding(state, building) {
  if (!building) return [];
  const activeList = (state && Array.isArray(state.reactions) ? state.reactions : []).filter(Boolean);
  if (!activeList.length) return [];
  const matchedIds = new Set();
  for (const entry of activeList) {
    if (entry.aId === building.id || entry.bId === building.id) {
      if (entry.id) matchedIds.add(entry.id);
      if (entry.name) matchedIds.add(entry.name);
    }
  }
  return REACTIONS.filter((def) => matchedIds.has(def.id) || matchedIds.has(def.name));
}

export function roomLayoutSummary(room) {
  if (!room) {
    return {
      buildableCount: 0,
      doorSideLabel: '南门',
      partitionCount: 0,
      cutoutCount: 0,
      blockedCount: 0,
      featureLabel: '标准格局',
    };
  }
  let buildableCount = 0;
  for (let y = 0; y < room.h; y += 1) {
    for (let x = 0; x < room.w; x += 1) {
      if (isBuildableTile(room, { x, y })) buildableCount += 1;
    }
  }
  const partitionCount = Array.isArray(room.partitions) ? room.partitions.length : 0;
  const cutoutCount = Array.isArray(room.cutouts) ? room.cutouts.length : 0;
  const blockedCount = Array.isArray(room.blocked) ? room.blocked.length : 0;
  const doorSideMap = { north: '北门', south: '南门', east: '东门', west: '西门' };
  const doorSideLabel = doorSideMap[room.doorSide] || '南门';
  const nestedLabels = {
    alcove_outer: '包夹外房',
    alcove_inner: '夹道内房',
    door_outer: '门中门外房',
    door_inner: '门中门内房',
  };
  const traits = [];
  if (room.nestedKind && nestedLabels[room.nestedKind]) traits.push(nestedLabels[room.nestedKind]);
  if (cutoutCount > 0) traits.push('异形缺角');
  if (partitionCount > 0) traits.push(`内隔断×${partitionCount}`);
  if (!traits.length) traits.push('方正通透');
  return {
    buildableCount,
    doorSideLabel,
    partitionCount,
    cutoutCount,
    blockedCount,
    featureLabel: `${doorSideLabel} · ${traits.join(' · ')}`,
  };
}

// 选房界面“今晚主魇”：优先 state.nightmarePreview.mainId / id，其次由房间序号稳定映射。
export function roomNightmarePreview(state, room) {
  const preview = state && state.nightmarePreview;
  if (typeof preview === 'string') {
    const found = NIGHTMARES.find((n) => n.id === preview || n.name === preview);
    if (found) return found;
  }
  if (preview && typeof preview === 'object') {
    const targetId = preview.mainId || preview.id;
    if (targetId) {
      const found = NIGHTMARES.find((n) => n.id === targetId);
      if (found) return found;
    }
  }
  const index = Math.max(0, ROOMS.findIndex((r) => r.id === (room && room.id)));
  return NIGHTMARES[index % NIGHTMARES.length];
}

export function roomSecondaryNightmarePreview(state) {
  const preview = state && state.nightmarePreview;
  const diff = difficultyOf(state && state.difficulty);
  if (!preview || typeof preview !== 'object' || !preview.secondaryId) return null;
  if (!diff.secondary) return null;
  return NIGHTMARES.find((n) => n.id === preview.secondaryId) || null;
}

// ---------- 事件 ----------

const EVENT_ICON = {
  radio: 'radio',
  relic: 'archive',
  support: 'bond',
  daily: 'calendar',
  achievement: 'star',
  build: 'hammer',
  upgrade: 'upgrade',
  reaction: 'spark',
  nightmare: 'skull',
  skill: 'burst',
  damage: 'impact',
  kill: 'skull',
  repair: 'wrench',
  resource: 'dream',
  roommate: 'users',
  door: 'door',
  dawn: 'sun',
  warn: 'warning',
  info: 'info',
};

export function eventIcon(kind) {
  return EVENT_ICON[kind] || EVENT_ICON.info;
}

// ---------- 各类按钮状态 ----------

export function disabledReasonForResource(state, cost) {
  if (!cost) return '';
  const player = (state && state.player) || {};
  const dream = num(player.dream);
  const reagent = num(player.reagent);
  const needDream = num(cost.dream);
  const needReagent = num(cost.reagent);
  const missDream = needDream > 0 && dream < needDream ? Math.max(1, Math.ceil(needDream - dream)) : 0;
  const missReagent = needReagent > 0 && reagent < needReagent ? Math.max(1, Math.ceil(needReagent - reagent)) : 0;
  if (missDream > 0 && missReagent > 0) {
    return `缺梦能 ${fmtInt(missDream)} · 缺试剂 ${fmtInt(missReagent)}`;
  }
  if (missDream > 0) return `缺梦能 ${fmtInt(missDream)}`;
  if (missReagent > 0) return `缺试剂 ${fmtInt(missReagent)}`;
  return '';
}

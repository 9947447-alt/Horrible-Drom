// 模态层：难度 / 暂停 / 帮助与图鉴 / 设置 / 结算 / 首次教程 / 制作说明。
// 所有按钮通过 ctx.call(actions) 或 ctx.openOverlay / ctx.closeOverlay 走控制器。

import {
  CONFIG, DIFFICULTIES, NIGHTMARES, REACTIONS, TOWER_SERIES, ACID_STAGES, SPECIAL_TOWERS, DEVICES,
  SPECIAL_FACILITIES, BLIND_BOX_DEF, ROOMS,
  ACHIEVEMENTS, ACHIEVEMENT_LOOKUP, DAILY_LOOKUP, getDailyPlan,
  getRoom, getDeviceStats, getSpecialFacilityStats, roman,
} from '../content/index.js';
import { icon, nightmarePortrait } from './icons.js';
import {
  esc, fmtInt, fmtNum, fmtDuration, fmtSpan, fmtClock, fmtNight, fmtDateStamp, clamp, num, difficultyOf,
  btn, keycap, costHtml, weaknessTags, damageTypeMeta, reactionRequiresText,
  deviceEffectLine, fmtRate, totalDreamIncome, reagentIncome,
} from './kit.js';
import { difficultyStats } from './screens.js';
import { getTutorialChapters, mountTutorialChaptersPanel } from './tutorial.js';

const HELP_TABS = [
  { id: 'nightmares', label: '梦魇图鉴', icon: 'skull' },
  { id: 'builds', label: '建造目录', icon: 'grid' },
  { id: 'reactions', label: '反应链', icon: 'spark' },
  { id: 'operations', label: '操作与规则', icon: 'keyboard' },
];

function shell(opts) {
  const root = document.createElement('div');
  root.className = `overlay overlay--${opts.kind || 'default'}${opts.rootClass ? ` ${opts.rootClass}` : ''}`;
  const panelClass = `overlay__panel${opts.panelClass ? ` ${opts.panelClass}` : ''}`;
  root.innerHTML = `
    <div class="overlay__backdrop"${opts.dismissible ? ' data-overlay-dismiss="1"' : ''}></div>
    <div class="${panelClass}" role="dialog" aria-modal="true" aria-label="${esc(opts.title || '对话')}">
      ${opts.head || ''}
      <div class="overlay__body">${opts.body || ''}</div>
      ${opts.foot || ''}
    </div>`;
  if (opts.dismissible) {
    const backdrop = root.querySelector('[data-overlay-dismiss]');
    if (backdrop && typeof opts.onDismiss === 'function') backdrop.addEventListener('click', opts.onDismiss);
  }
  return root;
}

function headHtml({ kicker = '', title = '', sub = '', close = true, closeLabel = '关闭' }) {
  return `
    <header class="overlay__head">
      <div class="overlay__heading">
        ${kicker ? `<p class="kicker kicker--sm">${esc(kicker)}</p>` : ''}
        <h2 class="overlay__title">${esc(title)}</h2>
        ${sub ? `<p class="overlay__sub">${esc(sub)}</p>` : ''}
      </div>
      ${close ? `<button type="button" class="iconbtn overlay__close" data-overlay-close="${esc(closeLabel)}" aria-label="${esc(closeLabel)}" data-tip="${esc(closeLabel)}（Esc）">${icon('close', '', 18)}</button>` : ''}
    </header>`;
}

function bindClose(root, ctx) {
  root.querySelectorAll('[data-overlay-close]').forEach((node) => {
    node.addEventListener('click', () => ctx.closeOverlay());
  });
}

// ---------- 难度 ----------
function renderDifficulty(ctx) {
  const state = ctx.state || {};
  const preferred = state.mode === 'tutorial'
    ? (ctx.preferredDifficulty || 'normal')
    : (state.difficulty || ctx.preferredDifficulty || 'normal');
  const current = difficultyOf(preferred);
  let selected = current.id;
  const cards = Object.values(DIFFICULTIES).map((def) => `
    <button type="button" class="diff-card${def.id === selected ? ' is-selected' : ''}" data-diff="${esc(def.id)}"
      style="--diff-accent:${esc(def.accent)}" aria-pressed="${def.id === selected ? 'true' : 'false'}">
      <span class="diff-card__stripe" aria-hidden="true"></span>
      <span class="diff-card__head">
        <span class="diff-card__name">${esc(def.name)}</span>
        <span class="diff-card__sub">${esc(def.sub)}</span>
        <span class="diff-card__check">${icon('check', '', 14)}</span>
      </span>
      <span class="diff-card__desc">${esc(def.desc)}</span>
      <span class="diff-card__stats">
        ${difficultyStats(def).map((row) => `<span class="diff-stat"><span>${esc(row.k)}</span><b>${esc(row.v)}</b></span>`).join('')}
      </span>
    </button>`).join('');

  const body = `
    <p class="overlay__lead">夜魇愈强，清魇愈险。难度决定梦魇成长与资源效率，唯有击退全部梦魇才能获胜。</p>
    <div class="diff-grid">${cards}</div>
    <p class="overlay__note">${icon('info', '', 14)} 可随时返回主菜单重选；对局中不会切换难度。</p>`;
  const inRoomSelect = state.screen === 'roomSelect';
  const foot = `
    <div class="overlay__foot-inner">
      ${btn({ label: '返回', iconName: 'arrowLeft', cls: 'btn btn--quiet', extra: 'data-overlay-close="返回"' })}
      <div class="overlay__foot-right">
        ${inRoomSelect ? '' : btn({ label: '查看宿舍档案', iconName: 'door', cls: 'btn btn--quiet', extra: 'data-diff-rooms="1"' })}
        <span class="overlay__foot-hint">${inRoomSelect ? '确认后返回宿舍档案' : '熄灯前 30 秒在走廊与舍友竞速抢房'}</span>
        ${btn({ label: inRoomSelect ? '确认难度' : '进入楼层 · 抢宿舍', iconName: 'play', cls: 'btn btn--primary', extra: 'data-diff-confirm="1"' })}
      </div>
    </div>`;
  const root = shell({
    kind: 'difficulty', title: '选择难度', dismissible: true, onDismiss: () => ctx.closeOverlay(),
    panelClass: 'panel--paper panel--wide', body, foot,
    head: headHtml({ kicker: '熄灯之前 · 今晚的值班安排', title: '今晚准备怎么清魇？', sub: '无天亮倒计时，必须击退所有梦魇；噩梦以上会有第二只梦魇增援。' }),
  });
  bindClose(root, ctx);

  function paint() {
    root.querySelectorAll('[data-diff]').forEach((card) => {
      const on = card.getAttribute('data-diff') === selected;
      card.classList.toggle('is-selected', on);
      card.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  root.querySelectorAll('[data-diff]').forEach((card) => {
    card.addEventListener('click', () => {
      selected = card.getAttribute('data-diff');
      paint();
      ctx.call('setDifficulty', [selected]);
    });
  });
  const roomsBtn = root.querySelector('[data-diff-rooms]');
  if (roomsBtn) {
    roomsBtn.addEventListener('click', () => {
      ctx.pickDifficulty(selected, { browseRooms: true });
    });
  }
  const confirm = root.querySelector('[data-diff-confirm]');
  if (confirm) {
    confirm.addEventListener('click', () => {
      ctx.pickDifficulty(selected);
    });
  }
  return root;
}

// ---------- 暂停 ----------
function renderPause(ctx) {
  const state = ctx.state || {};
  const room = getRoom(state.roomId);
  const diff = difficultyOf(state);
  const player = state.player || {};
  const isTutorialRun = state.mode === 'tutorial';
  const totalNm = diff.secondary ? 2 : 1;
  const remNm = Math.max(0, totalNm - num(state.stats?.kills, 0));
  const body = `
    <div class="pause-summary">
      <div class="pause-summary__line">
        <span><small>房间</small><b>${esc(room.number)} ${esc(room.name)}</b></span>
        <span><small>难度</small><b>${esc(diff.name)}${diff.secondary ? ' · 双魇' : ''}</b></span>
        <span><small>已守夜</small><b class="mono">${fmtClock(state.clock || 0)}</b></span>
        <span><small>剩余梦魇</small><b class="mono">${remNm} / ${totalNm} 只</b></span>
      </div>
      <div class="pause-summary__line pause-summary__line--sub">
        <span><small>梦能</small><b>${fmtInt(player.dream)} <em>${fmtRate(totalDreamIncome(state))}/s</em></b></span>
        <span><small>试剂</small><b>${fmtInt(player.reagent)} <em>${fmtRate(reagentIncome(state))}/s</em></b></span>
        <span><small>气密门</small><b>${fmtInt(player.doorHp)} / ${fmtInt(player.doorMaxHp)}</b></span>
        <span><small>梦魇</small><b>${(state.activeNightmares || []).length} 只</b></span>
      </div>
    </div>
    <div class="pause-actions">
      ${btn({ label: '继续守夜', iconName: 'play', cls: 'btn btn--primary btn--lg', extra: 'data-pause="resume"' })}
      ${isTutorialRun ? btn({ label: '跳过引导', iconName: 'arrowRight', cls: 'btn btn--quiet', extra: 'data-pause="skip-tutorial"' }) : ''}
      ${isTutorialRun ? btn({ label: '重玩引导', iconName: 'restart', cls: 'btn btn--quiet', extra: 'data-pause="replay-tutorial"' }) : ''}
      ${btn({ label: '帮助与图鉴', iconName: 'book', extra: 'data-pause="help"' })}
      ${btn({ label: '设置', iconName: 'settings', extra: 'data-pause="settings"' })}
      ${btn({ label: '重新开始', iconName: 'restart', cls: 'btn btn--quiet', extra: 'data-pause="restart"' })}
      ${btn({ label: '返回主菜单', iconName: 'home', cls: 'btn btn--quiet', extra: 'data-pause="menu"' })}
    </div>
    <div class="pause-hints">
      <span>${keycap('Space')} 继续</span>
      <span>${keycap('Esc')} 返回游戏</span>
      <span>${keycap('1–0')} 建造</span>
      <span>${keycap('R')} 维修</span>
      <span>${keycap('Q')} 喷淋</span>
    </div>`;
  const foot = `<div class="overlay__foot-inner overlay__foot-inner--center">
      <span class="overlay__stamp overlay__stamp--dim">暂停 · 记录中断</span>
    </div>`;
  const root = shell({
    kind: 'pause', title: '暂停', dismissible: true, onDismiss: () => ctx.closeOverlay(),
    panelClass: 'panel--paper panel--pause', body, foot,
    head: headHtml({ kicker: '夜间记录 · 中断', title: '暂停守夜', sub: '梦魇不会体谅实验记录的中断。' }),
  });
  bindClose(root, ctx);
  root.querySelectorAll('[data-pause]').forEach((node) => {
    node.addEventListener('click', () => {
      const action = node.getAttribute('data-pause');
      if (action === 'resume') ctx.closeOverlay();
      else if (action === 'help') ctx.openOverlay('help', 'operations');
      else if (action === 'settings') ctx.openOverlay('settings');
      else if (action === 'skip-tutorial') {
        ctx.call('skipTutorial');
        ctx.closeOverlay({ skipResume: true });
      } else if (action === 'replay-tutorial') {
        ctx.call('replayTutorial');
        ctx.closeOverlay({ skipResume: true });
      } else if (action === 'restart') {
        ctx.call('restart');
        ctx.closeOverlay({ skipResume: true });
      } else if (action === 'menu') {
        ctx.call('goMenu');
        ctx.closeOverlay({ skipResume: true });
      }
    });
  });
  return root;
}

// ---------- 帮助与图鉴 ----------
function nightmareCard(def) {
  const skills = (def.skills || []).map((sk) => `
    <li class="skill-row">
      <span class="skill-row__lv">Lv.${sk.level}</span>
      <span class="skill-row__name">${esc(sk.name)}</span>
      <span class="skill-row__desc">${esc(sk.desc)}</span>
    </li>`).join('');
  return `
    <article class="codex-card" style="--codex-accent:${esc(def.accent)}">
      <div class="codex-card__head">
        <span class="codex-card__icon">${nightmarePortrait(def.id, 'codex-card__portrait', 28)}</span>
        <div class="codex-card__title">
          <b>${esc(def.name)}</b>
          <small>${esc(def.title)}</small>
        </div>
        <span class="codex-card__tag">${esc(def.mechanic)}</span>
      </div>
      <p class="codex-card__desc">${esc(def.desc)}</p>
      <div class="codex-card__tags">${weaknessTags(def)}</div>
      <ul class="skill-list">${skills}</ul>
      <div class="codex-card__stats">
        <span>生命 ×${def.hpMult}</span>
        <span>伤害 ×${def.dmgMult}</span>
        <span>终焉 · ${esc(def.finalForm || '—')}</span>
      </div>
    </article>`;
}

function buildCatalogPanel() {
  const seriesSections = TOWER_SERIES.map((series) => {
    const rows = series.stages.map((stage) => `
      <li class="catalog-row" style="--catalog-accent:${esc(stage.accent)}">
        <span class="catalog-row__icon">${icon(stage.icon || series.icon, '', 17)}</span>
        <span class="catalog-row__main">
          <b>阶段 ${roman(stage.stage)} · ${esc(stage.name)}</b>
          <small>${esc(stage.mechanic)} · ${esc(stage.desc)}</small>
        </span>
        <span class="catalog-row__meta">
          <span class="catalog-row__type">${damageTypeMeta(stage.damageType).name} ${fmtNum(stage.baseDamage, 1)}</span>
          <span class="catalog-row__cost">${costHtml(stage.buildCost)}</span>
        </span>
      </li>`).join('');
    return `
    <section class="codex-section">
      <h3 class="codex-section__title">${icon(series.icon, '', 16)} ${esc(series.name)}（${esc(series.label)}） · 六阶段进化</h3>
      <p class="codex-section__note">${esc(series.positioning)}。已解锁的阶段可直接起建；每座塔升至 III 级后可研究进入下一阶段。</p>
      <ul class="catalog-list">${rows}</ul>
    </section>`;
  }).join('');
  const specialRows = SPECIAL_TOWERS.map((def) => `
    <li class="catalog-row" style="--catalog-accent:${esc(def.accent)}">
      <span class="catalog-row__icon">${icon(def.icon, '', 17)}</span>
      <span class="catalog-row__main"><b>${esc(def.name)}</b><small>${esc(def.mechanic)} · ${esc(def.desc)}</small></span>
      <span class="catalog-row__meta">
        <span class="catalog-row__type">${damageTypeMeta(def.damageType).name} · Lv I–${roman(def.maxLevel)}</span>
        <span class="catalog-row__cost">${costHtml(def.buildCost)}</span>
      </span>
    </li>`).join('');
  const deviceRows = DEVICES.map((def) => {
    const stats = getDeviceStats(def.type, 1);
    return `
      <li class="catalog-row" style="--catalog-accent:${esc(def.accent)}">
        <span class="catalog-row__icon">${icon(def.icon, '', 17)}</span>
        <span class="catalog-row__main"><b>${esc(def.name)}</b></span>
        <span class="catalog-row__meta">
          <span class="catalog-row__type">${esc(deviceEffectLine(def.type, stats))}${def.maxCount ? ` · 限 ${def.maxCount}` : ''}</span>
          <span class="catalog-row__cost">${costHtml(def.buildCost)}</span>
        </span>
      </li>`;
  }).join('');
  const blindBoxCost = BLIND_BOX_DEF.buildCost || { dream: CONFIG.blindBox?.baseCost || 80 };
  const specialFacRows = SPECIAL_FACILITIES.map((def) => {
    const stats = getSpecialFacilityStats(def.type, 1);
    const effect = deviceEffectLine(def.type, stats);
    return `
      <li class="catalog-row" style="--catalog-accent:${esc(def.accent)}">
        <span class="catalog-row__icon">${icon(def.icon || 'spark', '', 17)}</span>
        <span class="catalog-row__main">
          <b><span class="catalog-row__rarity" style="--rarity-accent:${esc(def.accent)}">${esc(def.rarity)}</span> ${esc(def.name)}</b>
          <small>${esc(def.mechanic)} · ${esc(def.desc)}</small>
        </span>
        <span class="catalog-row__meta">
          <span class="catalog-row__type">${esc(effect || def.rarityLabel)}</span>
          <span class="catalog-row__cost"><span class="cost cost--free">仅随机起始 / 盲盒</span></span>
        </span>
      </li>`;
  }).join('');
  return `
    <section class="codex-section">
      <h3 class="codex-section__title">${icon('blind_box', '', 16)} 未知试剂盲盒（快捷键 B）</h3>
      <p class="codex-section__note">消耗 ${CONFIG.blindBox.baseCost}×2^(床级-1) 梦能（${CONFIG.blindBox.cooldown} 秒冷却），全物品池随机开出 SSR/SR/R/N 特殊设施、随床位缩放的常规炮台/设备，或即时梦能/试剂/门维修/超频补给。</p>
      <ul class="catalog-list">
        <li class="catalog-row" style="--catalog-accent:${esc(BLIND_BOX_DEF.accent)}">
          <span class="catalog-row__icon">${icon('blind_box', '', 17)}</span>
          <span class="catalog-row__main"><b>${esc(BLIND_BOX_DEF.name)}</b><small>${esc(BLIND_BOX_DEF.desc)}</small></span>
          <span class="catalog-row__meta">
            <span class="catalog-row__type">SSR 5% · SR 13% · R 7% · N 15% · 常规 42% · 补给 18%</span>
            <span class="catalog-row__cost">${costHtml(blindBoxCost)} 起</span>
          </span>
        </li>
      </ul>
    </section>
    <section class="codex-section">
      <h3 class="codex-section__title">${icon('spark', '', 16)} 特殊设施 · 12 种（不可购买 · 可拆除）</h3>
      <p class="codex-section__note">进房上床时随机揭晓房内起始设施，或由盲盒开出；无法直接购买，均支持按稀有度估算价值拆除。</p>
      <ul class="catalog-list">${specialFacRows}</ul>
    </section>
    ${seriesSections}
    <section class="codex-section">
      <h3 class="codex-section__title">${icon('burst', '', 16)} 特化炮台</h3>
      <ul class="catalog-list">${specialRows}</ul>
    </section>
    <section class="codex-section">
      <h3 class="codex-section__title">${icon('flask', '', 16)} 功能设备</h3>
      <ul class="catalog-list">${deviceRows}</ul>
    </section>`;
}

function reactionsPanel() {
  const cards = REACTIONS.map((reaction) => `
    <article class="reaction-card" style="--reaction-accent:${esc(reaction.accent)}">
      <div class="reaction-card__head">
        <span class="reaction-card__icon">${icon(reaction.icon || 'spark', '', 17)}</span>
        <b>${esc(reaction.name)}</b>
        <span class="reaction-card__req">${esc(reactionRequiresText(reaction))}</span>
      </div>
      <p>${esc(reaction.desc)}</p>
    </article>`).join('');
  return `
    <p class="overlay__lead">相邻满足条件的装置会自动构成反应链，不消耗点击。房间格子与摆放顺序决定能拿到哪几条反应。</p>
    <div class="reaction-card-grid">${cards}</div>
    <div class="help-note">${icon('info', '', 15)}<span>“相邻”指上下左右四格；斜角不计。已激活的反应链会实时显示在对局右侧面板及装置档案卡内。</span></div>`;
}

function operationsPanel(ctx) {
  return `
    <div class="ops-grid">
      <section class="ops-card">
        <h3>${icon('keyboard', '', 16)} 键盘与镜头</h3>
        <ul class="ops-list">
          <li><span>${keycap('WASD')}</span><b>走廊移动 / 点击地面自动寻路</b></li>
          <li><span>${keycap('E')}</span><b>靠近空宿舍冷凝床上床锁门</b></li>
          <li><span>${keycap('1')}–${keycap('0')} / ${keycap('B')}</span><b>选择炮台、设备或开启试剂盲盒</b></li>
          <li><span>${keycap('Q')} / ${keycap('R')}</span><b>应急喷淋 / 维修气密门</b></li>
          <li><span>${keycap('H')} / ${keycap('Space')}</span><b>镜头回本房 / 暂停继续</b></li>
          <li><span>${keycap('Esc')}</span><b>取消建造 / 关闭档案卡 / 暂停</b></li>
        </ul>
        <p class="ops-note">拖拽画布或滚轮缩放观察三楼全貌；点击左上角小地图可快速跳转视角。</p>
      </section>
      <section class="ops-card">
        <h3>${icon('target', '', 16)} 手机竖屏手势</h3>
        <ul class="ops-list ops-list--rules">
          <li><span>走位</span><b>走廊期用左下虚拟摇杆，或点地面自动寻路并靠床一键上床</b></li>
          <li><span>建造</span><b>点房内空格直接打开 6 分类建造网格；点底部「建造」支持连续放置</b></li>
          <li><span>床门</span><b>点自己的冷凝床或气密门直接弹出快捷升级/维修/喷淋菜单</b></li>
          <li><span>镜头</span><b>单指拖移、双指捏合缩放；轻点左上小地图可打开放大楼层雷达</b></li>
        </ul>
      </section>
      <section class="ops-card">
        <h3>${icon('target', '', 16)} 守夜规则</h3>
        <ul class="ops-list ops-list--rules">
          <li><span>目标</span><b>击退本局全部梦魇（无天亮倒计时）</b></li>
          <li><span>失败</span><b>气密门被破后在房内被梦魇撞上，或走廊滞留遇魇</b></li>
          <li><span>抢房</span><b>${CONFIG.roommates.count} 名 AI 舍友纯随机进房，共 ${ROOMS.length} 间（含中岛与嵌套套间）；起始设施进房揭晓</b></li>
          <li><span>资源</span><b>床产梦能、层析仪产试剂；矿机与所有增幅/辅助设备均纯试剂建造升级</b></li>
          <li><span>成长</span><b>梦魇残血会无限次退回东西南北回血点回血（灼烧可降 40% 治疗）</b></li>
          <li><span>噩梦</span><b>第 ${fmtSpan(DIFFICULTIES.nightmare.secondaryAt)} 追加第二只梦魇，深渊提前至 ${fmtSpan(DIFFICULTIES.abyss.secondaryAt)}</b></li>
        </ul>
      </section>
      <section class="ops-card">
        <h3>${icon('spark', '', 16)} 构筑提示</h3>
        <ul class="ops-list ops-list--rules">
          <li><span>床门</span><b>床共 10 级、门共 12 级；升床前门需达到 2/4/5/7/8/10/11 级</b></li>
          <li><span>酸系</span><b>塔到 III 级后“研究”可解锁下一阶段并提升全局阶段</b></li>
          <li><span>盲盒</span><b>按 B 或切换盲盒页签，可开出特殊设施、高阶炮台与补给</b></li>
          <li><span>门体</span><b>气密门按等级每秒自动回血（战时 2%–20%）；中和池/R 维修/Q 喷淋可应急保门</b></li>
        </ul>
        <div class="ops-card__actions">
          ${btn({ label: '阅读 12 章图鉴教程', iconName: 'mortarboard', cls: 'btn btn--primary btn--sm', extra: 'data-help-open-chapters="1"' })}
          ${ctx && typeof ctx.openTutorial === 'function' ? btn({ label: '重新查看首次教程', iconName: 'question', cls: 'btn btn--quiet btn--sm', extra: 'data-help-tutorial="1"' }) : ''}
        </div>
      </section>
    </div>
    <div class="help-note help-note--safety">
      ${icon('warning', '', 15)}
      <span><b>安全边界：</b>作品中的酸系、氯酸钾、苯环与反应链均为幻想要素，用于命名与玩法叙事，不包含任何现实实验配方，也不构成实验操作指导。请勿在现实中模仿任何加热、混合或爆炸行为。</span>
    </div>`;
}

function renderHelp(ctx) {
  const chapters = getTutorialChapters();
  const initialRead = typeof ctx.getTutorialChaptersRead === 'function' ? ctx.getTutorialChaptersRead() : [];
  const validReadCount = chapters.filter((c) => initialRead.includes(c.id)).length;
  const tabSpec = typeof ctx.tab === 'string' ? ctx.tab : '';
  let chaptersActive = tabSpec === 'chapters' || tabSpec.startsWith('chapters:');
  const initialChapterId = tabSpec.startsWith('chapters:') ? tabSpec.slice('chapters:'.length) : null;
  let activeTab = HELP_TABS.some((tab) => tab.id === tabSpec) ? tabSpec : 'nightmares';
  const panels = {
    nightmares: () => `
      <p class="overlay__lead">六种化学形态的梦魇。弱点伤害 ×1.5，抗性伤害 ×0.5；技能按压力等级依次苏醒。</p>
      <div class="codex-grid">${NIGHTMARES.map(nightmareCard).join('')}</div>`,
    builds: buildCatalogPanel,
    reactions: reactionsPanel,
    operations: () => operationsPanel(ctx),
  };
  const tabs = HELP_TABS.map((tab) => {
    const on = !chaptersActive && tab.id === activeTab;
    return `
      <button type="button" class="help-tab${on ? ' is-active' : ''}" role="tab"
        aria-selected="${on ? 'true' : 'false'}" data-help-tab="${tab.id}">
        ${icon(tab.icon, '', 15)}<span>${esc(tab.label)}</span>
      </button>`;
  }).join('');
  const body = `
    <div class="help-bar">
      <div class="help-tabs" role="tablist" aria-label="帮助分类">${tabs}</div>
      <button type="button" class="help-chapters-btn${chaptersActive ? ' is-active' : ''}"
        data-tutorial-chapters-open="1" aria-pressed="${chaptersActive ? 'true' : 'false'}">
        ${icon('mortarboard', '', 15)}<span>教程章节</span>
        <span class="help-chapters-btn__badge mono" data-tut-progress-badge>已读 ${validReadCount}/${chapters.length}</span>
      </button>
    </div>
    <div class="help-panels">
      ${HELP_TABS.map((tab) => `<div class="help-panel${!chaptersActive && tab.id === activeTab ? ' is-active' : ''}" data-help-panel="${tab.id}" role="tabpanel">${panels[tab.id]()}</div>`).join('')}
      <div class="help-panel help-panel--chapters${chaptersActive ? ' is-active' : ''}" data-tutorial-chapters-panel="1" role="region" aria-label="教程章节"></div>
    </div>`;
  const root = shell({
    kind: 'help', title: '帮助与图鉴', dismissible: true, onDismiss: () => ctx.closeOverlay(),
    panelClass: 'panel--paper panel--help', body,
    head: headHtml({ kicker: '夜间观察手册 · 非卖品', title: '帮助与图鉴', sub: '梦魇、装置、反应链、操作与十二章教程，一页存档。' }),
  });
  bindClose(root, ctx);

  const chaptersBtn = root.querySelector('[data-tutorial-chapters-open]');
  const chaptersPanel = root.querySelector('[data-tutorial-chapters-panel]');
  const progressBadge = root.querySelector('[data-tut-progress-badge]');

  const chaptersView = mountTutorialChaptersPanel(chaptersPanel, {
    chapters,
    initialChapterId,
    getChaptersRead: ctx.getTutorialChaptersRead,
    onMarkChapterRead: ctx.markTutorialChapterRead,
    markActiveOnMount: chaptersActive,
    onProgressChange: ({ readCount, totalCount }) => {
      if (progressBadge) progressBadge.textContent = `已读 ${readCount}/${totalCount}`;
    },
  });

  function activateTab(id) {
    chaptersActive = false;
    activeTab = id;
    root.querySelectorAll('[data-help-tab]').forEach((tab) => {
      const on = tab.getAttribute('data-help-tab') === id;
      tab.classList.toggle('is-active', on);
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    root.querySelectorAll('[data-help-panel]').forEach((panel) => {
      panel.classList.toggle('is-active', panel.getAttribute('data-help-panel') === id);
    });
    if (chaptersBtn) {
      chaptersBtn.classList.remove('is-active');
      chaptersBtn.setAttribute('aria-pressed', 'false');
    }
    if (chaptersPanel) chaptersPanel.classList.remove('is-active');
  }

  function activateChapters() {
    chaptersActive = true;
    root.querySelectorAll('[data-help-tab]').forEach((tab) => {
      tab.classList.remove('is-active');
      tab.setAttribute('aria-selected', 'false');
    });
    root.querySelectorAll('[data-help-panel]').forEach((panel) => {
      panel.classList.remove('is-active');
    });
    if (chaptersBtn) {
      chaptersBtn.classList.add('is-active');
      chaptersBtn.setAttribute('aria-pressed', 'true');
    }
    if (chaptersPanel) chaptersPanel.classList.add('is-active');
    chaptersView.activate();
  }

  root.querySelectorAll('[data-help-tab]').forEach((tab) => {
    tab.addEventListener('click', () => activateTab(tab.getAttribute('data-help-tab')));
  });
  if (chaptersBtn) {
    chaptersBtn.addEventListener('click', () => activateChapters());
  }
  root.querySelectorAll('[data-help-open-chapters]').forEach((node) => {
    node.addEventListener('click', () => activateChapters());
  });
  const tutorialBtn = root.querySelector('[data-help-tutorial]');
  if (tutorialBtn && typeof ctx.openTutorial === 'function') {
    tutorialBtn.addEventListener('click', () => ctx.openTutorial());
  }
  return root;
}

// ---------- 设置 ----------
function renderSettings(ctx) {
  const current = ctx.settings || {};
  const volumePct = Math.round(clamp(current.volume) * 100);
  const tutorialState = typeof ctx.getTutorial === 'function' ? ctx.getTutorial() : ctx.state?.tutorial;
  const guideStatus = tutorialState?.guide?.status || 'not-started';
  const guideStatusLabel = guideStatus === 'completed'
    ? '已完成'
    : (guideStatus === 'skipped' ? '已跳过' : (guideStatus === 'in-progress' ? '进行中' : '未开始'));
  const body = `
    <div class="settings-list">
      <div class="setting-row">
        <div class="setting-row__label">
          <span class="setting-row__ico">${icon('volume', '', 17)}</span>
          <div><b>主音量</b><small>梦呓与装置的合成音效</small></div>
        </div>
        <div class="setting-row__control setting-row__control--slider">
          <input type="range" min="0" max="100" step="1" value="${volumePct}" data-setting-range="volume" aria-label="主音量" />
          <output data-setting-output="volume">${volumePct}%</output>
        </div>
      </div>
      <div class="setting-row">
        <div class="setting-row__label">
          <span class="setting-row__ico">${icon(current.muted ? 'mute' : 'volume', '', 17)}</span>
          <div><b>静音</b><small>保留画面，关闭全部声音</small></div>
        </div>
        <div class="setting-row__control">
          ${btn({ label: current.muted ? '已静音' : '未静音', cls: `btn btn--toggle${current.muted ? ' is-on' : ''}`, extra: `data-setting-toggle="muted" aria-pressed="${current.muted ? 'true' : 'false'}"` })}
        </div>
      </div>
      <div class="setting-row">
        <div class="setting-row__label">
          <span class="setting-row__ico">${icon('motion', '', 17)}</span>
          <div><b>减少动效</b><small>关闭面板入场、事件滚动与脉冲动画</small></div>
        </div>
        <div class="setting-row__control">
          ${btn({ label: current.reducedMotion ? '已开启' : '未开启', cls: `btn btn--toggle${current.reducedMotion ? ' is-on' : ''}`, extra: `data-setting-toggle="reducedMotion" aria-pressed="${current.reducedMotion ? 'true' : 'false'}"` })}
        </div>
      </div>
      <div class="setting-row">
        <div class="setting-row__label">
          <span class="setting-row__ico">${icon('shake', '', 17)}</span>
          <div><b>屏幕震动</b><small>梦魇攻击与爆炸时的镜头反馈</small></div>
        </div>
        <div class="setting-row__control">
          ${btn({ label: current.shake ? '已开启' : '已关闭', cls: `btn btn--toggle${current.shake ? ' is-on' : ''}`, extra: `data-setting-toggle="shake" aria-pressed="${current.shake ? 'true' : 'false'}"` })}
        </div>
      </div>
      <div class="setting-row">
        <div class="setting-row__label">
          <span class="setting-row__ico">${icon('mortarboard', '', 17)}</span>
          <div><b>交互式新手引导</b><small>当前状态：${esc(guideStatusLabel)} · 固定种子实战教学</small></div>
        </div>
        <div class="setting-row__control">
          ${btn({ label: '重玩新手引导', iconName: 'restart', cls: 'btn btn--quiet btn--sm', extra: 'data-tutorial-replay="1"' })}
        </div>
      </div>
    </div>
    <p class="overlay__note">${icon('info', '', 14)} 设置会立即写入；若控制器尚未接入音频，音量与静音会先保存在状态里。</p>`;
  const foot = `<div class="overlay__foot-inner overlay__foot-inner--end">
      ${btn({ label: '完成', iconName: 'check', cls: 'btn btn--primary', extra: 'data-overlay-close="完成"' })}
    </div>`;
  const root = shell({
    kind: 'settings', title: '设置', dismissible: true, onDismiss: () => ctx.closeOverlay(),
    panelClass: 'panel--paper panel--settings', body, foot,
    head: headHtml({ kicker: '值班室设备 · 调校', title: '设置', sub: '所有调整即时生效。' }),
  });
  bindClose(root, ctx);

  const volumeInput = root.querySelector('[data-setting-range="volume"]');
  if (volumeInput) {
    volumeInput.addEventListener('input', () => {
      const value = clamp(Number(volumeInput.value) / 100);
      const output = root.querySelector('[data-setting-output="volume"]');
      if (output) output.textContent = `${Math.round(value * 100)}%`;
      ctx.call('setSetting', ['volume', value]);
    });
  }
  root.querySelectorAll('[data-setting-toggle]').forEach((toggle) => {
    toggle.addEventListener('click', () => {
      const key = toggle.getAttribute('data-setting-toggle');
      const isOn = toggle.getAttribute('aria-pressed') === 'true';
      const next = !isOn;
      toggle.setAttribute('aria-pressed', next ? 'true' : 'false');
      toggle.classList.toggle('is-on', next);
      const label = toggle.querySelector('.btn__label');
      if (label) label.textContent = next ? '已开启' : '未开启';
      if (key === 'muted' && label) label.textContent = next ? '已静音' : '未静音';
      ctx.call('setSetting', [key, next]);
    });
  });
  const replayGuideBtn = root.querySelector('[data-tutorial-replay]');
  if (replayGuideBtn) {
    replayGuideBtn.addEventListener('click', () => {
      ctx.call('replayTutorial');
      ctx.closeOverlay({ skipResume: true });
    });
  }
  return root;
}

// ---------- 制作说明 ----------
function renderAbout(ctx) {
  const body = `
    <div class="about-grid">
      <section class="about-card">
        <h3>${icon('lamp', '', 16)} 设计方向</h3>
        <p>惊悚手绘线稿 × 化学实验手札档案。焦墨炭底之上，陈旧实验纸、涂鸦边框、荧光试剂点缀与手绘梦魇肖像构成全部视觉语言。</p>
        <p>所有图形均由 Canvas 2D、CSS 与内联 SVG 程序化绘制，没有任何外部图片、字体或 CDN。</p>
      </section>
      <section class="about-card">
        <h3>${icon('flask', '', 16)} 技术实现</h3>
        <ul class="about-list">
          <li>原生 ES Modules，无运行时依赖、无构建步骤</li>
          <li>2D 俯视连通楼层图 + 手绘线稿粒子与 DOM 档案双层 HUD</li>
          <li>WebAudio 合成音效</li>
          <li>支持 prefers-reduced-motion 与键盘快捷操作</li>
        </ul>
      </section>
      <section class="about-card about-card--warn">
        <h3>${icon('warning', '', 16)} 内容边界</h3>
        <p>作品中的化学名词、酸系进化与反应链均为幻想要素，用于命名与玩法叙事，<b>不包含任何现实实验配方，也不构成实验操作指导</b>。</p>
        <p>请勿在现实中模仿任何装置、加热、混合或爆炸行为。</p>
      </section>
      <section class="about-card">
        <h3>${icon('users', '', 16)} 制作</h3>
        <p>个人原创项目 · v8.0</p>
        <p>玩法骨架致敬经典“守门发育”类型，名称、美术、文案、数值与系统均为原创实现。</p>
      </section>
    </div>`;
  const foot = `<div class="overlay__foot-inner overlay__foot-inner--end">
      ${btn({ label: '合上记录', iconName: 'book', cls: 'btn btn--primary', extra: 'data-overlay-close="合上记录"' })}
    </div>`;
  const root = shell({
    kind: 'about', title: '制作说明', dismissible: true, onDismiss: () => ctx.closeOverlay(),
    panelClass: 'panel--paper panel--about', body, foot,
    head: headHtml({ kicker: '记录本末页 · 制作者留', title: '制作说明', sub: '关于玩法、实现与安全边界。' }),
  });
  bindClose(root, ctx);
  return root;
}

// ---------- 值班记录 / 成就 ----------
const DIFF_ORDER = Object.keys(DIFFICULTIES);
const DAILY_MOD_ICONS = { thin_air: 'wind', brittle: 'door', long_night: 'moon', high_pressure: 'pressure' };

function achievementCard(def, unlockedAt) {
  const unlocked = Boolean(unlockedAt);
  return `
    <article class="ach-card${unlocked ? ' is-unlocked' : ' is-locked'}" style="--ach-accent:${unlocked ? '#E3FF1F' : '#6C6C73'}">
      <span class="ach-card__icon">${icon(def.icon || 'star', '', 20)}</span>
      <div class="ach-card__body">
        <div class="ach-card__head">
          <b>${esc(def.name)}</b>
          <span class="ach-card__state">${unlocked ? '已解锁' : '未解锁'}</span>
        </div>
        <p>${esc(def.desc)}</p>
        ${unlocked ? `<span class="ach-card__date">${esc(fmtDateStamp(unlockedAt))}</span>` : ''}
      </div>
      <span class="ach-card__stamp" aria-hidden="true">${unlocked ? 'DONE' : '—'}</span>
    </article>`;
}

function dailyModChips(plan) {
  if (!plan || !Array.isArray(plan.modifierIds)) return '';
  return plan.modifierIds.map((id) => {
    const mod = DAILY_LOOKUP[id];
    if (!mod) return '';
    return `<span class="daily-mod-mini" style="--mod-accent:${esc(mod.accent)}" data-tip="${esc(mod.desc)}">${icon(DAILY_MOD_ICONS[id] || 'flask', '', 12)}<span>${esc(mod.name)}</span></span>`;
  }).join('');
}

function planForKey(key) {
  if (!key) return null;
  const date = new Date(`${key}T12:00:00`);
  if (Number.isNaN(date.getTime())) return null;
  return getDailyPlan(date);
}

function renderRecords(ctx) {
  const state = ctx.state || {};
  const fallback = state.records || ctx.records || (typeof ctx.getRecords === 'function' ? ctx.getRecords() : null) || {};
  const records = {
    runs: num(fallback.runs, 0),
    wins: num(fallback.wins, 0),
    bestNight: num(fallback.bestNight, 0),
    bestGrade: fallback.bestGrade || '',
    byDifficulty: fallback.byDifficulty || {},
    achievements: fallback.achievements || {},
    daily: fallback.daily || {},
  };
  const unlockedIds = Object.keys(records.achievements);
  const winRate = records.runs > 0 ? Math.round((records.wins / records.runs) * 100) : 0;
  const todayPlan = (state.daily && state.daily.key) ? state.daily : getDailyPlan();
  const todayKey = todayPlan && todayPlan.key;
  const dailyKeys = Object.keys(records.daily).sort().reverse();
  const totalAch = ACHIEVEMENTS.length;
  const unlockedCount = ACHIEVEMENTS.filter((def) => records.achievements[def.id]).length;

  const diffCards = DIFF_ORDER.map((id) => {
    const def = DIFFICULTIES[id];
    const bucket = records.byDifficulty[id] || {};
    const runs = num(bucket.runs, 0);
    const wins = num(bucket.wins, 0);
    const rate = runs > 0 ? Math.round((wins / runs) * 100) : 0;
    return `
      <article class="rec-diff" style="--diff-accent:${esc(def.accent)}">
        <header class="rec-diff__head">
          <b>${esc(def.name)}</b>
          <span>${runs} 场 · ${wins} 胜</span>
        </header>
        <span class="bar bar--rec"><i style="--v:${rate}%;--bar-color:${esc(def.accent)}"></i></span>
        <div class="rec-diff__meta">
          <span>胜率 <b>${rate}%</b></span>
          <span>最佳夜钟 <b>${fmtNight(bucket.bestNight || 0)}</b></span>
        </div>
      </article>`;
  }).join('');

  const dailyRows = dailyKeys.slice(0, 6).map((key) => {
    const bucket = records.daily[key] || {};
    const plan = planForKey(key);
    const isToday = key === todayKey;
    return `
      <li class="rec-daily-row${isToday ? ' is-today' : ''}">
        <span class="rec-daily-row__date">${isToday ? '今日 · ' : ''}${esc(key)}</span>
        <span class="rec-daily-row__mods">${dailyModChips(plan)}</span>
        <span class="rec-daily-row__stat">${num(bucket.wins, 0)} 胜 / ${num(bucket.runs, 0)} 场</span>
        <span class="rec-daily-row__best">${fmtNight(bucket.bestNight || 0)}</span>
      </li>`;
  }).join('');

  const todayBucket = todayKey ? records.daily[todayKey] : null;
  const dailySection = `
    <section class="records-section records-section--daily">
      <h3 class="records-section__title">${icon('calendar', '', 15)} 每日守夜</h3>
      <div class="rec-today">
        <div class="rec-today__head">
          <b>${esc(todayPlan ? (todayPlan.label || `每日守夜 · ${todayKey}`) : '每日守夜')}</b>
          <span>${todayBucket ? `${num(todayBucket.wins, 0)} 胜 / ${num(todayBucket.runs, 0)} 场` : '今天还没守夜'}</span>
        </div>
        <div class="rec-today__mods">${dailyModChips(todayPlan)}</div>
        <div class="rec-today__meta">固定普通难度 · 独立记录 · ${records.daily[todayKey] ? `最佳夜钟 ${fmtNight(records.daily[todayKey].bestNight || 0)}` : '完成后记录在此'}</div>
      </div>
      ${dailyRows
        ? `<ul class="rec-daily-list">${dailyRows}</ul>`
        : `<p class="records-empty">${icon('info', '', 13)} 还没有每日挑战记录。每日守夜每天 0 点更新，两个修饰词与本机记录独立保存。</p>`}
    </section>`;

  const body = `
    <div class="records-summary">
      <div class="rec-tile"><span class="rec-tile__k">总场次</span><b class="rec-tile__v">${fmtInt(records.runs)}</b><small>全部难度</small></div>
      <div class="rec-tile"><span class="rec-tile__k">胜场</span><b class="rec-tile__v">${fmtInt(records.wins)}</b><small>胜率 ${winRate}%</small></div>
      <div class="rec-tile"><span class="rec-tile__k">最佳夜钟</span><b class="rec-tile__v mono">${fmtNight(records.bestNight)}</b><small>最长守夜</small></div>
      <div class="rec-tile"><span class="rec-tile__k">最佳评级</span><b class="rec-tile__v">${esc(records.bestGrade || '—')}</b><small>历史最优</small></div>
    </div>
    <div class="records-grid">
      <section class="records-section records-section--diff">
        <h3 class="records-section__title">${icon('shield', '', 15)} 全部难度</h3>
        <div class="rec-diff-list">${diffCards}</div>
      </section>
      ${dailySection}
    </div>
    <section class="records-section records-section--ach">
      <div class="records-section__head">
        <h3 class="records-section__title">${icon('trophy', '', 15)} 成就</h3>
        <span class="records-ach-count"><b>${unlockedCount}</b> / ${totalAch}</span>
      </div>
      <div class="ach-grid">${ACHIEVEMENTS.map((def) => achievementCard(def, records.achievements[def.id])).join('')}</div>
    </section>
    <p class="overlay__note">${icon('info', '', 14)} 值班记录保存在本机浏览器，不上传、不联网；换浏览器或清理站点数据会清空。成就与每日记录在结算时写入。</p>`;
  const foot = `<div class="overlay__foot-inner">
      <span class="overlay__foot-hint">本机存档 · ${esc(todayKey || '')}</span>
      <div class="overlay__foot-right">
        ${btn({ label: '合上记录', iconName: 'notebook', cls: 'btn btn--primary', extra: 'data-overlay-close="合上记录"' })}
      </div>
    </div>`;
  const root = shell({
    kind: 'records', title: '值班记录', dismissible: true, onDismiss: () => ctx.closeOverlay(),
    panelClass: 'panel--paper panel--records', body, foot,
    head: headHtml({ kicker: '本机存档 · 手写记录', title: '值班记录', sub: '每一夜的梦能、舍友与战绩，都留在这里。' }),
  });
  bindClose(root, ctx);
  return root;
}

// ---------- 结算 ----------
function renderResult(ctx) {
  const state = ctx.state || {};
  const result = state.result || {};
  const stats = state.stats || {};
  const victory = (result.outcome || state.phase) === 'victory';
  const victoryStamp = '滴定';
  const grade = result.grade || (victory ? 'A' : '—');
  const title = result.title || (victory ? '全部梦魇已击退' : '气密门被推开');
  const room = state.roomId ? getRoom(state.roomId) : null;
  const roomLabel = room ? `${room.number} 室` : '走廊';
  const diff = difficultyOf(state);
  const isTutorialRun = state.mode === 'tutorial';
  const isDaily = state.mode === 'daily' || Boolean(state.daily);
  const daily = isDaily ? (state.daily || getDailyPlan()) : null;
  const dailyMods = daily && Array.isArray(daily.modifierIds)
    ? daily.modifierIds.map((id) => DAILY_LOOKUP[id]).filter(Boolean)
    : [];
  const newAchievements = Array.isArray(state.newAchievements) ? state.newAchievements : [];
  const newAchDefs = newAchievements
    .map((id) => ACHIEVEMENT_LOOKUP[id] || { id, name: id, desc: '', icon: 'star' });
  const extraStats = [];
  if (num(stats.roommateSupports, 0) > 0) extraStats.push({ icon: 'radio', label: `无线电支援 ×${num(stats.roommateSupports, 0)}` });
  if (num(stats.relics, 0) > 0) extraStats.push({ icon: 'archive', label: `遗物回收 ×${num(stats.relics, 0)}` });
  const statRows = [
    { k: '击退梦魇', v: `${fmtInt(stats.kills)} 只`, icon: 'skull' },
    { k: '造成伤害', v: fmtInt(stats.damageDealt), icon: 'impact' },
    { k: '建造装置', v: `${fmtInt(stats.builds)} 座`, icon: 'grid' },
    { k: '激活反应', v: `${fmtInt(stats.reactions)} 条`, icon: 'spark' },
    { k: '门体维修', v: `${fmtInt(stats.repairs)} 次`, icon: 'wrench' },
    { k: '累计梦能', v: fmtInt(stats.dreamEarned), icon: 'dream' },
    { k: '累计试剂', v: fmtInt(stats.reagentEarned), icon: 'reagent' },
    { k: '压力等级', v: `Lv.${num(state.pressure && state.pressure.level, 1)}`, icon: 'pressure' },
  ];
  const body = `
    <div class="result-hero">
      <div class="result-stamp ${victory ? 'is-win' : 'is-loss'}" aria-hidden="true">
        <span>${victory ? victoryStamp : '门破'}</span>
      </div>
      <div class="result-title">
        <p class="kicker kicker--sm">${esc(roomLabel)} · ${esc(diff.name)} · 记录终止</p>
        ${daily ? `<div class="result-daily"><span class="result-daily__stamp">${icon('calendar', '', 12)} 每日</span><b>${esc(daily.label || `每日守夜 · ${daily.key || ''}`)}</b>${dailyMods.map((mod) => `<span class="daily-mod-mini" style="--mod-accent:${esc(mod.accent)}">${icon(DAILY_MOD_ICONS[mod.id] || 'flask', '', 11)}${esc(mod.name)}</span>`).join('')}</div>` : ''}
        <h2>${esc(title)}</h2>
        <p class="result-reason">${esc(result.reason || (victory ? '全部梦魇已被滴定干净，冷凝床的压力表缓缓归零。' : '走廊安静了下来，门板倒向房间内侧。'))}</p>
        ${(result.lines || []).length ? `<ul class="result-lines">${result.lines.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>` : ''}
        ${extraStats.length ? `<div class="result-extra">${extraStats.map((row) => `<span>${icon(row.icon, '', 12)}${esc(row.label)}</span>`).join('')}</div>` : ''}
      </div>
      <div class="result-grade ${victory ? 'is-win' : 'is-loss'}">
        <span class="result-grade__label">评级</span>
        <span class="result-grade__value">${esc(String(grade))}</span>
      </div>
    </div>
    ${newAchDefs.length ? `
    <div class="result-new">
      <span class="result-new__label">${icon('star', '', 14)} 新成就</span>
      <ul class="result-new__list">
        ${newAchDefs.map((def) => `<li><span class="result-new__ico">${icon(def.icon || 'star', '', 14)}</span><b>${esc(def.name)}</b></li>`).join('')}
      </ul>
    </div>` : ''}
    <div class="result-stats">
      ${statRows.map((row) => `<div class="result-stat"><span class="result-stat__k">${icon(row.icon, '', 14)}${esc(row.k)}</span><b class="result-stat__v">${esc(row.v)}</b></div>`).join('')}
    </div>
    <div class="result-actions">
      ${isTutorialRun ? `
        ${btn({ label: '开启正式守夜', iconName: 'play', cls: 'btn btn--primary btn--lg', extra: 'data-result="start-normal"' })}
        ${btn({ label: '去图鉴查细节', iconName: 'book', extra: 'data-result="tutorial-chapters"' })}
        ${btn({ label: '重玩引导', iconName: 'restart', cls: 'btn btn--quiet', extra: 'data-result="replay-tutorial"' })}
        ${btn({ label: '返回主菜单', iconName: 'home', cls: 'btn btn--quiet', extra: 'data-result="menu"' })}
      ` : `
        ${btn({ label: '再来一局', iconName: 'restart', cls: 'btn btn--primary btn--lg', extra: 'data-result="restart"' })}
        ${btn({ label: '查看图鉴', iconName: 'book', extra: 'data-result="codex"' })}
        ${btn({ label: '值班记录', iconName: 'notebook', cls: 'btn btn--quiet', extra: 'data-result="records"' })}
        ${btn({ label: '返回主菜单', iconName: 'home', cls: 'btn btn--quiet', extra: 'data-result="menu"' })}
      `}
    </div>
    <p class="result-foot">${icon('info', '', 13)} ${isTutorialRun ? '新手引导局不计入值班战绩与成就，可随时从设置页重玩引导。' : (daily ? '每日守夜记录与新成就已写入值班记录。' : '重新开始会沿用同一间宿舍与难度；返回主菜单可重新选择。')}</p>`;
  const root = shell({
    kind: 'result', title: '守夜结算', rootClass: victory ? 'overlay--win' : 'overlay--loss',
    panelClass: 'panel--paper panel--result', body,
    head: '',
  });
  const restart = root.querySelector('[data-result="restart"]');
  if (restart) restart.addEventListener('click', () => ctx.call('restart'));
  const startNormal = root.querySelector('[data-result="start-normal"]');
  if (startNormal) startNormal.addEventListener('click', () => {
    ctx.closeOverlay({ skipResume: true });
    ctx.openOverlay('difficulty');
  });
  const tutorialChapters = root.querySelector('[data-result="tutorial-chapters"]');
  if (tutorialChapters) tutorialChapters.addEventListener('click', () => ctx.openOverlay('help', 'chapters'));
  const replayTut = root.querySelector('[data-result="replay-tutorial"]');
  if (replayTut) replayTut.addEventListener('click', () => {
    ctx.call('replayTutorial');
    ctx.closeOverlay({ skipResume: true });
  });
  const menu = root.querySelector('[data-result="menu"]');
  if (menu) menu.addEventListener('click', () => ctx.call('goMenu'));
  const codex = root.querySelector('[data-result="codex"]');
  if (codex) codex.addEventListener('click', () => ctx.openOverlay('help', 'nightmares'));
  const recordsBtn = root.querySelector('[data-result="records"]');
  if (recordsBtn) recordsBtn.addEventListener('click', () => ctx.openOverlay('records'));
  return root;
}

// ---------- 首次教程 ----------
const TUTORIAL_STEPS = [
  {
    icon: 'target', title: '未知抢房',
    body: `熄灯前 30 秒与 ${CONFIG.roommates.count} 名 AI 舍友在 ${ROOMS.length} 间宿舍同场抢房（含中岛与嵌套房），用 WASD 或点击地面冲进空房，靠近床按 E 上床锁门。`,
    note: '进房前完全看不到内部起始设施，上床瞬间随机揭晓（含 12 种稀有特殊设施）；抽到 N 级废品可直接拆除。',
  },
  {
    icon: 'dream', title: '倍增发育',
    body: '冷凝床 Lv.1–10 产梦能，层析仪产试剂，矿机与各类增幅辅助均纯试剂建造升级；气密门 Lv.1–12 按等级每秒自动高额回血。',
    note: '床升级前气密门需先达 2 / 4 / 5 / 7 / 8 / 10 / 11 级；按 B 或用「盲盒」页签可全池抽奖。',
  },
  {
    icon: 'grid', title: '实验台建塔',
    body: '用底部建造抽屉（1–0 / B）选择装置并点击房间空格放置。选中已建装置可查看稀有度、升级、研究或拆除。',
    note: '每个房间均有缺角、内隔断或嵌套通道，提前规划好炮台与设备位置。',
  },
  {
    icon: 'spark', title: '邻接反应链',
    body: '上下左右相邻的装置会自动构成反应链：催化台配酸系、冷凝器配通风柜、加速器配苯炮台……',
    note: '酸塔升到 III 后可“研究”进入下一阶段，并解锁更高级的新塔。',
  },
  {
    icon: 'door', title: '防线与回血猎杀',
    body: '梦魇残血会无限次退回东西南北回血点回血，可用灼烧（-40% 治疗）或在撤退途中拦截击杀！R 修门、Q 喷淋、H 回房。',
    note: '按 Space 暂停，Esc 取消建造或关闭面板；本手册可在右上角随时重看。',
  },
];

const TUTORIAL_STEPS_MOBILE = [
  {
    icon: 'target', title: '未知抢房',
    body: `熄灯前 30 秒与 ${CONFIG.roommates.count} 名 AI 舍友在 ${ROOMS.length} 间宿舍抢房（含中岛与嵌套房），用左下虚拟摇杆或点地面冲进空房，靠近床点「上床」锁门。`,
    note: '进房前完全看不到内部起始设施，上床瞬间随机揭晓（含 12 种稀有特殊设施）；抽到 N 级废品可直接拆除。',
  },
  {
    icon: 'dream', title: '倍增发育',
    body: '冷凝床产梦能、层析仪产试剂，矿机与辅助设施纯试剂建造升级；气密门 Lv.1–12 战时亦可按等级自动高额回血。',
    note: '床升级前气密门需先达 2 / 4 / 5 / 7 / 8 / 10 / 11 级；点底栏「盲盒」可全池抽奖。',
  },
  {
    icon: 'grid', title: '点格直建',
    body: '直接点房间空格即可弹出 6 类建造面板，也可点底栏「建造」选购；点击已建装置可看稀有度、升级、研究或拆除。',
    note: '每个房间均有缺角、内隔断或嵌套通道，选空格时面板上方会自动提示邻格可触发的反应链。',
  },
  TUTORIAL_STEPS[3],
  {
    icon: 'door', title: '防线与回血猎杀',
    body: '梦魇残血会无限次退回东西南北回血点回血，可用灼烧（-40% 治疗）或在撤退途中拦截击杀！点床或门即可升级、维修与喷淋。',
    note: '点左上小地图可展开整层雷达，点顶部梦魇条可看技能弱点；右上随时暂停或重看本手册。',
  },
];

function isTouchTutorialContext(ctx) {
  if (ctx?.state?.ui?.inputMode === 'touch') return true;
  if (typeof window === 'undefined') return false;
  if (window.innerWidth <= 768 && window.innerHeight > window.innerWidth) return true;
  return Boolean(window.matchMedia?.('(hover: none), (pointer: coarse)')?.matches);
}

function renderTutorial(ctx) {
  const steps = isTouchTutorialContext(ctx) ? TUTORIAL_STEPS_MOBILE : TUTORIAL_STEPS;
  let step = 0;
  const body = `
    <div class="tutorial">
      <div class="tutorial__art" data-tut-art>${icon('target', '', 44)}</div>
      <div class="tutorial__content">
        <p class="tutorial__step" data-tut-step>第 1 / ${steps.length} 页</p>
        <h3 class="tutorial__title" data-tut-title></h3>
        <p class="tutorial__body" data-tut-body></p>
        <p class="tutorial__note" data-tut-note></p>
        <div class="tutorial__dots" data-tut-dots aria-hidden="true"></div>
      </div>
    </div>`;
  const foot = `<div class="overlay__foot-inner">
      <div class="overlay__foot-left">
        <button type="button" class="btn btn--quiet btn--sm" data-tut-skip>跳过教程</button>
        <button type="button" class="btn btn--quiet btn--sm" data-tut-start-guide>交互实战引导</button>
      </div>
      <div class="overlay__foot-right">
        <button type="button" class="btn btn--quiet btn--sm" data-tut-back>上一页</button>
        <button type="button" class="btn btn--primary" data-tut-next>下一页</button>
      </div>
    </div>`;
  const root = shell({
    kind: 'tutorial', title: '首次教程', panelClass: 'panel--paper panel--tutorial', body, foot,
    head: headHtml({ kicker: '值班须知 · 第一夜', title: '熄灯之后，先别慌', sub: '五页记录，读完就能守住整夜。', close: false }),
  });
  const art = root.querySelector('[data-tut-art]');
  const stepEl = root.querySelector('[data-tut-step]');
  const titleEl = root.querySelector('[data-tut-title]');
  const bodyEl = root.querySelector('[data-tut-body]');
  const noteEl = root.querySelector('[data-tut-note]');
  const dots = root.querySelector('[data-tut-dots]');
  const backBtn = root.querySelector('[data-tut-back]');
  const nextBtn = root.querySelector('[data-tut-next]');
  const skipBtn = root.querySelector('[data-tut-skip]');
  const startGuideBtn = root.querySelector('[data-tut-start-guide]');

  function paint() {
    const current = steps[step];
    if (art) art.innerHTML = icon(current.icon, '', 44);
    if (stepEl) stepEl.textContent = `第 ${step + 1} / ${steps.length} 页`;
    if (titleEl) titleEl.textContent = current.title;
    if (bodyEl) bodyEl.textContent = current.body;
    if (noteEl) noteEl.textContent = current.note;
    if (dots) {
      dots.innerHTML = steps.map((_, i) => `<i class="${i === step ? 'is-on' : ''}"></i>`).join('');
    }
    if (backBtn) backBtn.hidden = step === 0;
    if (nextBtn) {
      const label = nextBtn.querySelector('.btn__label') || nextBtn;
      label.textContent = step === steps.length - 1 ? '开始布防' : '下一页';
    }
  }
  backBtn.addEventListener('click', () => { if (step > 0) { step -= 1; paint(); } });
  nextBtn.addEventListener('click', () => {
    if (step < steps.length - 1) { step += 1; paint(); }
    else ctx.closeOverlay();
  });
  skipBtn.addEventListener('click', () => ctx.closeOverlay());
  if (startGuideBtn) {
    startGuideBtn.addEventListener('click', () => {
      ctx.call('startTutorial', [{ resume: false }]);
      ctx.closeOverlay({ skipResume: true });
    });
  }
  paint();
  return root;
}

// ---------- 导出 ----------
export function renderOverlay(spec, ctx) {
  const name = spec && spec.name;
  if (name === 'difficulty') return renderDifficulty(ctx);
  if (name === 'pause') return renderPause(ctx);
  if (name === 'help') return renderHelp(ctx);
  if (name === 'settings') return renderSettings(ctx);
  if (name === 'about') return renderAbout(ctx);
  if (name === 'records') return renderRecords(ctx);
  if (name === 'result') return renderResult(ctx);
  if (name === 'tutorial') return renderTutorial(ctx);
  return null;
}

export { HELP_TABS };
void CONFIG;
void buildCatalogPanel;

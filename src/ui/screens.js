// 主菜单与选房屏幕：手绘实验档案风格，展示 2D 复杂房间平面蓝图与主/副魇手绘肖像。
// DOM 只构建一次，数值/选中态通过 update 差量刷新。

import {
  ROOMS, getRoom, getDailyPlan, DAILY_LOOKUP,
} from '../content/index.js';
import { icon, nightmarePortrait } from './icons.js';
import {
  esc, btn, iconBtn, keycap, difficultyOf, fmtSpan,
  roomStarterLabel, roomNightmarePreview, roomSecondaryNightmarePreview,
  roomLayoutSummary, buildingIconName,
} from './kit.js';

const DAILY_ICONS = {
  thin_air: 'wind', brittle: 'door', long_night: 'moon', high_pressure: 'pressure',
};

function dailyPlanFor(state) {
  if (!state) return getDailyPlan();
  if (state.daily && Array.isArray(state.daily.modifierIds)) return state.daily;
  if (state.mode === 'daily') return getDailyPlan();
  return null;
}

function modifierOf(id) {
  return DAILY_LOOKUP[id] || null;
}

function modifierIcons(plan) {
  return (plan.modifierIds || []).map((id) => {
    const mod = modifierOf(id);
    if (!mod) return '';
    return `<span class="daily-mod-mini" style="--mod-accent:${esc(mod.accent)}" data-tip="${esc(mod.desc)}" title="${esc(mod.desc)}">${icon(DAILY_ICONS[id] || 'flask', '', 12)}<span>${esc(mod.name)}</span></span>`;
  }).join('');
}

const MENU_SKETCH = `
<svg class="record-sketch" viewBox="0 0 400 212" role="img" aria-label="手绘三楼宿舍平面图与实验台草图">
  <g fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">
    <!-- 外框与走廊轴线 -->
    <path d="M14 18h372v156H14Z" opacity=".42" stroke-dasharray="5 3"/>
    <path d="M14 88h372M14 106h372" opacity=".68"/>
    <path d="M172 88v18M228 88v18" opacity=".45"/>
    <!-- 中央楼梯间 -->
    <rect x="174" y="72" width="52" height="50" opacity=".75"/>
    <path d="M184 74v46M194 74v46M204 74v46M214 74v46" opacity=".45"/>
    <!-- 上排三间宿舍轮廓（含异形缺角与隔断） -->
    <path d="M24 26h72v62H24Z"/>
    <path d="M84 26h12v14H84Z" opacity=".4" stroke-dasharray="2 2"/>
    <path d="M56 38v16M30 32h22v22H30Z" opacity=".68"/>
    <path d="M132 26h64v62h-64Z"/>
    <path d="M138 32h20v20h-20Z" opacity=".68"/>
    <path d="M254 26h92v62h-92Z"/>
    <path d="M294 36v26" opacity=".75"/>
    <path d="M260 32h22v22h-22Z" opacity=".68"/>
    <!-- 下排三间宿舍轮廓 -->
    <path d="M24 106h74v56H24Z"/>
    <path d="M30 132h22v22H30Z" opacity=".68"/>
    <path d="M132 106h64v56h-64Z"/>
    <path d="M138 132h20v20h-20Z" opacity=".68"/>
    <path d="M254 106h82v62h-82Z"/>
    <path d="M282 128v24" opacity=".75"/>
    <path d="M260 138h22v22h-22Z" opacity=".68"/>
    <!-- 门标与烧瓶简笔 -->
    <path d="M62 88h12M160 88h10M294 88h14" stroke-width="2.2"/>
    <path d="M62 106h12M160 106h10M294 106h14" stroke-width="2.2"/>
    <path d="M358 34l8 18h-20l8-18M358 28v6" opacity=".82"/>
    <circle cx="358" cy="46" r="2.2" opacity=".75"/>
    <!-- 东西南北四向回血节点标记 -->
    <path d="M197 18h6M200 15v6M197 174h6M200 171v6M14 94h6M17 91v6M380 94h6M383 91v6" stroke-width="1.5" opacity=".82"/>
    <!-- 楼梯间阴影眼 -->
    <circle cx="194" cy="95" r="2.4" opacity=".85"/>
    <circle cx="206" cy="95" r="2.4" opacity=".85"/>
    <path d="M188 103c6 5 18 5 24 0" opacity=".65"/>
  </g>
  <g class="record-anno" fill="currentColor" font-size="9" font-family="ui-monospace, Menlo, monospace" opacity=".82">
    <text x="26" y="14">3F 立体测绘 · 20 间宿舍（含中岛与嵌套房）</text>
    <text x="252" y="14">样本：苯 / 甲醛 / 酸雾</text>
    <text x="28" y="79">301–304</text>
    <text x="136" y="79">309–312 中岛</text>
    <text x="258" y="79">313–316 夹道</text>
    <text x="28" y="122">305–308</text>
    <text x="136" y="122">四向回血点</text>
    <text x="258" y="122">317–320 套间</text>
    <text x="179" y="138">楼梯间</text>
    <text x="24" y="196">先抢宿舍上床锁门，再建层析仪、矿机与反应链</text>
    <text x="312" y="196">档案 FD-040</text>
  </g>
</svg>`;

function menuActions(label, iconName, menu, cls = 'btn', tip = '') {
  return btn({ label, iconName, cls, tip, extra: `data-menu="${menu}" aria-label="${esc(label)}"` });
}

export function createMenuScreen() {
  const el = document.createElement('div');
  el.className = 'screen screen--menu';
  el.innerHTML = `
    <div class="menu-wall" aria-hidden="true"></div>
    <div class="menu-wrap">
      <header class="menu-top">
        <div class="brand">
          <span class="brand__mark">${icon('lamp', 'brand__ico', 20)}</span>
          <span class="brand__text">
            <b>熄灯之后</b>
            <small>化学系旧宿舍 · 夜间实验档案</small>
          </span>
        </div>
        <nav class="menu-topnav" aria-label="菜单">
          <button type="button" class="btn btn--quiet btn--sm menu-nav-records" data-menu="records" data-tip="本机值班记录与成就">
            ${icon('notebook', 'btn__ico', 16)}<span class="btn__label">值班记录</span>
            <span class="menu-nav-badge" data-ref="recordsBadge" hidden></span>
          </button>
          ${menuActions('梦魇图鉴', 'book', 'codex', 'btn btn--quiet btn--sm')}
          ${menuActions('设置', 'settings', 'settings', 'btn btn--quiet btn--sm')}
          ${menuActions('制作说明', 'info', 'about', 'btn btn--quiet btn--sm')}
        </nav>
      </header>

      <main class="menu-main">
        <section class="menu-hero">
          <p class="kicker"><span class="kicker__rule"></span>实验手札 No.031 · 三楼熄灯倒计时 30 秒</p>
          <h1 class="menu-title">
            <span class="menu-title__main">熄灯之后</span>
            <span class="menu-title__tail">：反应</span>
          </h1>
          <p class="menu-en">HORRIBLE DORM <span>:</span> REACTION</p>
          <p class="menu-lead">
            化学系三楼旧宿舍，熄灯前只有 30 秒穿过走廊抢占空房。躺上冷凝床锁紧气密门，
            用酸系炮台与邻接反应链把上楼的梦魇彻底滴定干净。
          </p>
          <div class="menu-actions">
            ${btn({ label: '开始守夜', iconName: 'play', cls: 'btn btn--primary btn--lg', extra: 'data-menu="start"' })}
            ${btn({ label: '每日守夜', iconName: 'calendar', cls: 'btn btn--daily btn--lg', extra: 'data-menu="daily"' })}
            ${btn({ label: '新手引导', iconName: 'mortarboard', cls: 'btn', extra: 'data-menu="tutorial" data-ref="menuTutorialBtn" aria-label="新手引导"' })}
            ${menuActions('梦魇图鉴', 'book', 'codex')}
            ${menuActions('设置', 'settings', 'settings')}
            ${menuActions('制作说明', 'notebook', 'about', 'btn btn--quiet')}
          </div>
          <button type="button" class="menu-daily-note" data-menu="daily" data-tip="固定日期种子 + 两个修饰词，独立记录">
            <span class="menu-daily-note__stamp">${icon('calendar', '', 13)} 每日</span>
            <span class="menu-daily-note__body">
              <b data-ref="menuDailyLabel">每日守夜</b>
              <span class="menu-daily-note__mods" data-ref="menuDailyMods"></span>
            </span>
            <span class="menu-daily-note__go" aria-hidden="true">${icon('arrowRight', '', 14)}</span>
          </button>
          <p class="menu-meta">
            <span>${icon('clock', '', 14)} 无天亮倒计时 · 击退全部梦魇</span>
            <span>${icon('shield', '', 14)} 2D 连通楼层 · 纯手绘线稿</span>
            <span>${icon('flask', '', 14)} 无联网 · 全部程序化绘制</span>
          </p>
          <ul class="menu-hints" aria-label="操作提示">
            <li>${keycap('WASD')} 走廊跑路</li>
            <li>${keycap('E')} 上床锁门</li>
            <li>${keycap('1–0')} 建造</li>
            <li>${keycap('R')} 修门</li>
            <li>${keycap('Q')} 喷淋</li>
            <li>${keycap('H')} 回本房</li>
            <li>${keycap('Space')} 暂停</li>
          </ul>
        </section>

        <aside class="menu-record" aria-label="值班档案">
          <div class="record-card paper">
            <svg class="cadre-rings" viewBox="0 0 200 200" aria-hidden="true">
              <circle cx="100" cy="100" r="38" fill="none" stroke="currentColor" stroke-width="2.2" opacity=".55"/>
              <circle cx="100" cy="100" r="56" fill="none" stroke="currentColor" stroke-width="2.2" opacity=".36"/>
              <circle cx="100" cy="100" r="74" fill="none" stroke="currentColor" stroke-width="2.2" opacity=".22"/>
              <circle cx="100" cy="100" r="92" fill="none" stroke="currentColor" stroke-width="2.2" opacity=".12"/>
            </svg>
            <div class="record-card__head">
              <span class="record-card__form">FD-040 / 3F 立体宿舍楼层档案</span>
              <span class="record-card__stamp">待命</span>
            </div>
            ${MENU_SKETCH}
            <dl class="record-list">
              <div><dt>熄灯</dt><dd>23:00</dd></div>
              <div><dt>目标</dt><dd>清退全魇</dd></div>
              <div><dt>宿舍</dt><dd>301–320 室</dd></div>
              <div><dt>警报</dt><dd>30s 后上楼</dd></div>
            </dl>
            <p class="record-note">
              <span class="record-note__mark">!</span>
              本作化学元素均为幻想设定，不构成任何现实实验配方或操作指导。
            </p>
          </div>
          <div class="menu-log">
            <span class="menu-log__label">走廊观测</span>
            <ul>
              <li><span>22:59</span> 二十间宿舍钥匙尚未分发，门锁处于开启状态。</li>
              <li><span>23:00</span> 走廊照明切断，楼梯间传来玻璃器皿刮擦声。</li>
              <li><span>深更</span> 噩梦以上高危时段，断电空房内还会钻出第二只梦魇。</li>
            </ul>
          </div>
        </aside>
      </main>

      <footer class="menu-foot">
        <span>Horrible Dorm: Reaction · v8.0</span>
        <span class="menu-foot__sep">/</span>
        <span>幻想化学塔防 · 惊悚手绘线稿档案</span>
        <span class="menu-foot__right">熄灯后请勿滞留走廊</span>
      </footer>
    </div>`;

  el.addEventListener('click', (event) => {
    const target = event.target.closest('[data-menu]');
    if (!target) return;
    const kind = target.getAttribute('data-menu');
    el.dispatchEvent(new CustomEvent('menu', { detail: { kind }, bubbles: true }));
  });

  const dailyLabel = el.querySelector('[data-ref="menuDailyLabel"]');
  const dailyMods = el.querySelector('[data-ref="menuDailyMods"]');
  const recordsBadge = el.querySelector('[data-ref="recordsBadge"]');
  const tutorialBtn = el.querySelector('[data-ref="menuTutorialBtn"]');
  let lastDailyKey = '';
  let lastRecordsKey = '';
  let lastTutorialStatus = '';

  function paintDaily(state) {
    const plan = dailyPlanFor(state) || getDailyPlan();
    if (!plan) return;
    const key = `${plan.key}|${(plan.modifierIds || []).join(',')}`;
    if (key === lastDailyKey) return;
    lastDailyKey = key;
    if (dailyLabel) dailyLabel.textContent = `每日守夜 · ${plan.label ? plan.label.replace(/^每日守夜\s*·\s*/, '') : plan.key}`;
    if (dailyMods) dailyMods.innerHTML = modifierIcons(plan);
  }

  function paintRecords(state) {
    const records = state && state.records;
    if (!records || !recordsBadge) return;
    const key = `${records.runs || 0}|${records.wins || 0}`;
    if (key === lastRecordsKey) return;
    lastRecordsKey = key;
    const active = (records.runs || 0) > 0;
    recordsBadge.hidden = !active;
    recordsBadge.textContent = active ? `${records.wins || 0} 胜` : '';
  }

  function paintTutorialBtn(state) {
    if (!tutorialBtn) return;
    const status = state?.tutorial?.guide?.status || 'not-started';
    if (status === lastTutorialStatus) return;
    lastTutorialStatus = status;
    const labelText = status === 'in-progress'
      ? '继续引导'
      : ((status === 'completed' || status === 'skipped') ? '重玩引导' : '新手引导');
    const labelEl = tutorialBtn.querySelector('.btn__label');
    if (labelEl) labelEl.textContent = labelText;
    tutorialBtn.setAttribute('aria-label', labelText);
  }

  paintDaily(null);
  paintRecords(null);
  paintTutorialBtn(null);

  return {
    el,
    update(state) {
      paintDaily(state);
      paintRecords(state);
      paintTutorialBtn(state);
    },
    destroy() {},
  };
}

const PROP_LABELS = {
  fan: '老风扇', thermos: '暖水瓶', poster: '海报', pipes: '裸露管道', bookshelf: '旧书柜',
  plant: '绿植', balcony: '阳台门', laundry: '晾衣绳', slope: '斜屋顶', boxes: '纸箱',
  lamp: '台灯', desk: '书桌', mirror: '旧镜子',
  vats: '标本缸', freezer: '超低温柜', dynamo: '稳压机组', enlarger: '显影放大机', planter: '水培槽', cabinet: '档案铁柜',
};

function hasCoord(list, x, y) {
  return Array.isArray(list) && list.some((p) => p && p.x === x && p.y === y);
}

/**
 * 为选房档案卡生成 2D 俯视迷你户型蓝图 SVG：还原缺角、隔断、杂物、2×2 床位、门朝向与起始装置点。
 */
export function roomMiniBlueprint(room) {
  if (!room) return '';
  const cell = 13;
  const pad = 6;
  const w = room.w * cell + pad * 2;
  const h = room.h * cell + pad * 2;
  const cells = [];

  for (let y = 0; y < room.h; y += 1) {
    for (let x = 0; x < room.w; x += 1) {
      if (hasCoord(room.cutouts, x, y)) continue;
      const rx = pad + x * cell;
      const ry = pad + y * cell;
      const isPart = hasCoord(room.partitions, x, y);
      const isBlocked = hasCoord(room.blocked, x, y);
      const isNoBuild = hasCoord(room.noBuild, x, y);
      if (isPart) {
        cells.push(`<rect x="${rx + 0.8}" y="${ry + 0.8}" width="${cell - 1.6}" height="${cell - 1.6}" fill="currentColor" fill-opacity="0.28" stroke="currentColor" stroke-opacity="0.7" stroke-width="0.9"/>`);
        cells.push(`<path d="M${rx + 2} ${ry + 2}L${rx + cell - 2} ${ry + cell - 2}M${rx + cell - 2} ${ry + 2}L${rx + 2} ${ry + cell - 2}" stroke="currentColor" stroke-opacity="0.45" stroke-width="0.75"/>`);
      } else if (isBlocked) {
        cells.push(`<rect x="${rx + 1}" y="${ry + 1}" width="${cell - 2}" height="${cell - 2}" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-opacity="0.4" stroke-dasharray="2 1.5" stroke-width="0.8"/>`);
      } else if (isNoBuild) {
        cells.push(`<rect x="${rx + 0.8}" y="${ry + 0.8}" width="${cell - 1.6}" height="${cell - 1.6}" fill="#5ef2d6" fill-opacity="0.12" stroke="#5ef2d6" stroke-opacity="0.55" stroke-dasharray="2 1.5" stroke-width="0.75"/>`);
      } else {
        cells.push(`<rect x="${rx + 0.5}" y="${ry + 0.5}" width="${cell - 1}" height="${cell - 1}" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-opacity="0.24" stroke-width="0.7"/>`);
      }
    }
  }

  const bed = room.bed || { x: 0, y: 0, w: 2, h: 2 };
  const bx = pad + bed.x * cell + 1.5;
  const by = pad + bed.y * cell + 1.5;
  const bw = bed.w * cell - 3;
  const bh = bed.h * cell - 3;

  const door = room.doorLocal || { x: Math.floor(room.w / 2), y: room.doorSide === 'north' ? 0 : room.h - 1 };
  let doorRectHtml = '';
  if (room.doorSide === 'west') {
    doorRectHtml = `<rect x="${pad - 1.5}" y="${pad + door.y * cell + 1.5}" width="3" height="${cell - 3}" rx="1" fill="#5ef2d6"/>`;
  } else if (room.doorSide === 'east') {
    doorRectHtml = `<rect x="${pad + (door.x + 1) * cell - 1.5}" y="${pad + door.y * cell + 1.5}" width="3" height="${cell - 3}" rx="1" fill="#5ef2d6"/>`;
  } else if (room.doorSide === 'north') {
    doorRectHtml = `<rect x="${pad + door.x * cell + 1.5}" y="${pad - 1.5}" width="${cell - 3}" height="3" rx="1" fill="#5ef2d6"/>`;
  } else {
    doorRectHtml = `<rect x="${pad + door.x * cell + 1.5}" y="${pad + (door.y + 1) * cell - 1.5}" width="${cell - 3}" height="3" rx="1" fill="#5ef2d6"/>`;
  }

  return `
    <svg class="room-blueprint__svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(room.number)} 室平面结构图">
      ${cells.join('')}
      <rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="1.5" fill="var(--room-accent, #ffbe55)" fill-opacity="0.26" stroke="var(--room-accent, #ffbe55)" stroke-width="1.15"/>
      <path d="M${bx + 3} ${by + 4}h${Math.max(4, bw - 6)}" stroke="var(--room-accent, #ffbe55)" stroke-opacity="0.8" stroke-width="1"/>
      ${doorRectHtml}
    </svg>`;
}

function roomCard(room, sketchIndex) {
  const tags = (room.props || []).slice(0, 3)
    .map((p) => `<span class="room-tag">${esc(PROP_LABELS[p] || p)}</span>`).join('');
  const layout = roomLayoutSummary(room);
  const starterIcon = 'blind_box';
  return `
    <button type="button" class="room-card ${sketchIndex % 2 ? 'room-card--alt' : ''}"
      data-room-pick="${esc(room.id)}" aria-pressed="false" style="--room-accent:${esc(room.accent)}">
      <span class="room-card__accent" aria-hidden="true"></span>
      <span class="room-card__head">
        <span class="room-card__identity">
          <span class="room-card__top">
            <span class="room-card__num">${esc(room.number)}</span>
            <span class="room-card__name">${esc(room.name)}</span>
            <span class="room-card__check" aria-hidden="true">${icon('check', '', 14)}</span>
          </span>
          <span class="room-card__sub">${esc(room.subtitle)}</span>
          <span class="room-card__feature">${esc(layout.featureLabel)} · 可建 ${layout.buildableCount} 格</span>
        </span>
        <span class="room-blueprint" aria-hidden="true">${roomMiniBlueprint(room)}</span>
      </span>
      <span class="room-card__desc">${esc(room.desc)}</span>
      <span class="room-card__specs">
        <span class="room-spec"><span class="room-spec__k">格局</span><span class="room-spec__v">${room.w}×${room.h} · ${esc(layout.doorSideLabel)}</span></span>
        <span class="room-spec"><span class="room-spec__k">起始</span><span class="room-spec__v room-spec__starter">${icon(starterIcon, '', 13)}${esc(roomStarterLabel(room))}</span></span>
        <span class="room-spec room-spec--boss"><span class="room-spec__k">夜魇</span><span class="room-spec__v" data-room-boss="${esc(room.id)}">—</span></span>
      </span>
      <span class="room-card__tags">${tags}</span>
    </button>`;
}

export function createRoomScreen() {
  const el = document.createElement('div');
  el.className = 'screen screen--room';
  el.innerHTML = `
    <div class="room-bg" aria-hidden="true"></div>
    <div class="room-wrap">
      <header class="room-top">
        <div class="room-top__left">
          ${btn({ label: '返回', iconName: 'arrowLeft', cls: 'btn btn--quiet btn--sm', extra: 'data-room-back="1"' })}
          <div class="room-heading">
            <p class="kicker kicker--sm">三楼档案 · 平面格局与夜魇观测</p>
            <h2 class="room-title">今晚守哪一间？</h2>
          </div>
        </div>
        <div class="room-top__right">
          <span class="room-diff" data-room-diff-wrap>
            <span class="room-diff__label" data-room-diff-label-key>难度</span>
            <b data-room-diff-label>普通</b>
            ${btn({ label: '更改', cls: 'btn btn--ghost btn--xs', extra: 'data-room-diff="1"' })}
          </span>
          ${iconBtn({ iconName: 'book', ariaLabel: '梦魇图鉴', tip: '梦魇图鉴', extra: 'data-room-codex="1"', cls: 'iconbtn iconbtn--sm' })}
          ${iconBtn({ iconName: 'settings', ariaLabel: '设置', tip: '设置', extra: 'data-room-settings="1"', cls: 'iconbtn iconbtn--sm' })}
        </div>
      </header>

      <div class="daily-bar" data-room-daily hidden></div>

      <main class="room-grid" role="group" aria-label="${ROOMS.length} 间宿舍">
        ${ROOMS.map((room, i) => roomCard(room, i)).join('')}
      </main>

      <footer class="room-foot">
        <div class="room-foot__summary">
          <span class="room-foot__label">目标档案</span>
          <p data-room-selected>—</p>
        </div>
        <div class="room-foot__actions">
          <span class="room-foot__hint">${keycap('←')} ${keycap('→')} 切换 · ${keycap('Enter')} 冲往抢房</span>
          ${btn({ label: '进楼层抢房', iconName: 'play', cls: 'btn btn--primary btn--lg', extra: 'data-room-confirm="1"' })}
        </div>
      </footer>
    </div>`;

  let selectedId = ROOMS[0] ? ROOMS[0].id : null;
  let lastDifficulty = null;
  let lastBossKey = '';
  let firstPaint = true;
  let lastDailyKey = '';
  let isDaily = false;
  const bossSlots = Array.from(el.querySelectorAll('[data-room-boss]'));
  const cards = Array.from(el.querySelectorAll('[data-room-pick]'));
  const diffLabel = el.querySelector('[data-room-diff-label]');
  const diffLabelKey = el.querySelector('[data-room-diff-label-key]');
  const diffWrap = el.querySelector('[data-room-diff-wrap]');
  const diffBtn = el.querySelector('[data-room-diff]');
  const dailyBar = el.querySelector('[data-room-daily]');
  const selectedLine = el.querySelector('[data-room-selected]');
  const confirmBtn = el.querySelector('[data-room-confirm]');
  const summaryRoom = () => getRoom(selectedId);

  const DAILY_MOD_ICONS = {
    thin_air: 'wind', brittle: 'door', long_night: 'moon', high_pressure: 'pressure',
  };

  function paintDaily(state) {
    const plan = dailyPlanFor(state);
    isDaily = Boolean(plan);
    el.classList.toggle('screen--daily', isDaily);
    if (!dailyBar) return;
    dailyBar.hidden = !plan;
    if (!plan) {
      lastDailyKey = '';
      if (diffBtn) diffBtn.hidden = false;
      if (diffLabelKey) diffLabelKey.textContent = '难度';
      if (diffWrap) diffWrap.removeAttribute('data-tip');
      return;
    }
    const key = plan.key || 'daily';
    const record = (((state && state.records && state.records.daily) || {})[key]) || null;
    const recordKey = record ? `${record.runs || 0}|${record.wins || 0}|${record.bestNight || 0}` : 'none';
    const dailyKey = `${key}|${(plan.modifierIds || []).join(',')}|${recordKey}`;
    if (dailyKey === lastDailyKey) return;
    lastDailyKey = dailyKey;
    const mods = (plan.modifierIds || []).map((id) => {
      const mod = modifierOf(id) || { name: id, desc: '', accent: '#ffc75a' };
      return `
        <article class="daily-mod" style="--mod-accent:${esc(mod.accent)}" data-tip="${esc(mod.desc)}">
          <span class="daily-mod__icon">${icon(DAILY_MOD_ICONS[id] || 'flask', '', 16)}</span>
          <span class="daily-mod__body">
            <b>${esc(mod.name)}</b>
            <small>${esc(mod.desc)}</small>
          </span>
        </article>`;
    }).join('');
    dailyBar.innerHTML = `
      <div class="daily-bar__stamp">每日</div>
      <div class="daily-bar__meta">
        <span class="daily-bar__label">${icon('calendar', '', 13)} 每日守夜 · ${esc(key.length >= 10 ? key.slice(5) : key)}</span>
        <span class="daily-bar__sub">固定普通难度 · 两个修饰词 · 独立记录</span>
      </div>
      <div class="daily-bar__mods">${mods}</div>
      <div class="daily-bar__record">
        <span>今日记录</span>
        <b>${record ? `${record.wins || 0} 胜 / ${record.runs || 0} 场` : '尚未开始'}</b>
      </div>`;
    if (diffLabelKey) diffLabelKey.textContent = '模式';
    if (diffBtn) diffBtn.hidden = true;
    if (diffWrap) diffWrap.setAttribute('data-tip', '每日守夜固定普通难度；返回主菜单可开始普通守夜');
    paintSelection();
  }

  function paintSelection() {
    cards.forEach((card) => {
      const on = card.getAttribute('data-room-pick') === selectedId;
      card.classList.toggle('is-selected', on);
      card.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const room = summaryRoom();
    if (room && selectedLine) {
      const layout = roomLayoutSummary(room);
      selectedLine.innerHTML = `<b>${esc(room.number)} ${esc(room.name)}</b><span>${esc(room.subtitle)}</span><span class="room-foot__meta">${esc(layout.featureLabel)} · 可建 ${layout.buildableCount} 格 · ${esc(roomStarterLabel(room))}</span>`;
    }
    if (room && confirmBtn) {
      const label = confirmBtn.querySelector('.btn__label');
      if (label) label.textContent = isDaily ? `冲向 ${room.number} · 每日抢房` : `冲向 ${room.number} · 抢房`;
    }
  }

  function paintBosses(state) {
    const secondary = roomSecondaryNightmarePreview(state);
    bossSlots.forEach((slot) => {
      const room = getRoom(slot.getAttribute('data-room-boss'));
      const nightmare = roomNightmarePreview(state, room);
      if (!nightmare) { slot.textContent = '未知'; return; }
      const mainBadge = `<span class="room-boss" style="--boss-accent:${esc(nightmare.accent)}" title="主魇：${esc(nightmare.name)}（${esc(nightmare.mechanic)}）">${nightmarePortrait(nightmare.id, 'room-boss__ico', 16)}<span>${esc(nightmare.name)}</span></span>`;
      const secBadge = secondary
        ? `<span class="room-boss room-boss--sec" style="--boss-accent:${esc(secondary.accent)}" title="增援副魇：${esc(secondary.name)}">${nightmarePortrait(secondary.id, 'room-boss__ico', 14)}<span>+${esc(secondary.name)}</span></span>`
        : '';
      slot.innerHTML = `<span class="room-boss-pair">${mainBadge}${secBadge}</span>`;
    });
  }

  function paintDifficulty(state) {
    const diff = difficultyOf(state && state.difficulty);
    if (diffLabel) diffLabel.textContent = isDaily ? `每日 · ${diff.name}` : diff.name;
    lastDifficulty = diff.id;
  }

  el.addEventListener('click', (event) => {
    const pick = event.target.closest('[data-room-pick]');
    if (pick) {
      selectedId = pick.getAttribute('data-room-pick');
      paintSelection();
      return;
    }
    if (event.target.closest('[data-room-confirm]')) {
      if (selectedId) el.dispatchEvent(new CustomEvent('roomselect', { detail: { kind: 'confirm', roomId: selectedId }, bubbles: true }));
      return;
    }
    if (event.target.closest('[data-room-back]')) {
      el.dispatchEvent(new CustomEvent('roomselect', { detail: { kind: 'back' }, bubbles: true }));
      return;
    }
    if (event.target.closest('[data-room-diff]')) {
      el.dispatchEvent(new CustomEvent('roomselect', { detail: { kind: 'difficulty' }, bubbles: true }));
      return;
    }
    if (event.target.closest('[data-room-codex]')) {
      el.dispatchEvent(new CustomEvent('roomselect', { detail: { kind: 'codex' }, bubbles: true }));
      return;
    }
    if (event.target.closest('[data-room-settings]')) {
      el.dispatchEvent(new CustomEvent('roomselect', { detail: { kind: 'settings' }, bubbles: true }));
    }
  });

  function update(state) {
    const dailyBefore = isDaily;
    paintDaily(state);
    const diff = difficultyOf(state && state.difficulty);
    const bossKey = `${diff.id}|${state && state.nightmarePreview ? JSON.stringify(state.nightmarePreview) : ''}`;
    if (diff.id !== lastDifficulty || dailyBefore !== isDaily) paintDifficulty(state);
    if (firstPaint || bossKey !== lastBossKey) {
      lastBossKey = bossKey;
      firstPaint = false;
      paintBosses(state);
    }
    paintSelection();
  }

  paintDifficulty(null);
  paintSelection();

  return {
    el,
    update,
    getSelected: () => selectedId,
    setSelected(id) {
      if (getRoom(id)) { selectedId = id; paintSelection(); }
    },
    move(delta) {
      const ids = ROOMS.map((r) => r.id);
      const at = Math.max(0, ids.indexOf(selectedId));
      selectedId = ids[(at + delta + ids.length) % ids.length];
      paintSelection();
    },
    confirm() {
      if (selectedId) el.dispatchEvent(new CustomEvent('roomselect', { detail: { kind: 'confirm', roomId: selectedId }, bubbles: true }));
    },
    destroy() {},
  };
}

export function difficultyStats(def) {
  return [
    { k: '胜利条件', v: def.secondary ? '击退 2 只梦魇' : '击退全部梦魇' },
    { k: '梦魇数量', v: def.secondary ? `2 只 · ${fmtSpan(def.secondaryAt)}增援` : '1 只' },
    { k: '梦魇生命', v: `× ${def.hpMult}` },
    { k: '梦魇伤害', v: `× ${def.dmgMult}` },
    { k: '梦能效率', v: `× ${def.economyMult}` },
  ];
}

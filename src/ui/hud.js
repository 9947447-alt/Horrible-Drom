// 对局 HUD：支持双阶段切换（未上床走廊跑路 vs 已上床房内防守）、宿舍防线中控栏、
// 顶部夜钟/梦魇/回本房镜头复位、左侧舍友/事件、右侧反应链、底部建造抽屉与检查档案卡。
// 所有数值来自 state 与 content，只读 state，写操作一律走 call(actions)。

import {
  CONFIG, FLOORPLAN, REACTIONS, ROOMMATE_NAMES, ROOMMATE_TRAITS, DAILY_LOOKUP, ROOMS,
  getDailyPlan, getBedUpgradeCost, getDoorUpgradeCost, getDoorRegenPct, getAcidStage, getBuildDef,
  getNightmare, getRoom, getSeriesStage, isNearRoomBed, isSeriesTowerType,
} from '../content/index.js';
import { icon, nightmarePortrait } from './icons.js';
import {
  esc, fmtInt, fmtNum, fmtRate, fmtDuration, fmtSpan, fmtClock, fmtPct, clamp, num,
  difficultyOf, phaseLabel, costHtml, keycap, bedIncome, totalDreamIncome, reagentIncome,
  doorRepairCost, showerCooldownLeft, bedUpgradeGate,
  disabledReasonForResource, eventIcon, damageTypeMeta, weaknessTags,
  isPlayerBoarded, buildingTypeLabel, reactionRequiresText,
} from './kit.js';
import { createDock, createMobileBuildSheet, getBlindBoxUiInfo } from './dock.js';
import { createInspector } from './inspector.js';

const ACTIVE_STATUS = [
  { key: 'burnUntil', label: '灼烧', icon: 'flame', tone: 'warm' },
  { key: 'slowUntil', label: '减速', icon: 'snow', tone: 'cold' },
  { key: 'stunUntil', label: '眩晕', icon: 'bolt', tone: 'light' },
  { key: 'repairLockUntil', label: '锁修', icon: 'lock', tone: 'warn' },
];

function doorLocked(state) {
  const now = num(state && state.now, 0);
  const list = (state && state.activeNightmares) || [];
  return list.some((nm) => nm && nm.statuses && num(nm.statuses.repairLockUntil, 0) > now);
}

export function deriveHudStage(state) {
  const boarded = isPlayerBoarded(state);
  const totalPrep = Math.max(1, num(CONFIG.boarding && CONFIG.boarding.duration, CONFIG.prepDuration || 30));
  const prepRemain = state && state.phase === 'prep'
    ? Math.max(0, num(state.prepRemaining, Math.max(0, totalPrep - num(state.nightElapsed, 0))))
    : 0;
  const activeNightmares = (state && state.activeNightmares) || [];
  const urgent = !boarded && (
    (state && state.phase === 'night')
    || prepRemain <= 5
    || activeNightmares.some((nm) => nm && nm.state !== 'dead')
  );

  let nearBedRoomId = null;
  if (!boarded && state && state.player && state.player.pos) {
    const roomsMap = state.rooms || {};
    const curId = state.player.currentRoomId;
    const ordered = curId
      ? ROOMS.slice().sort((a, b) => (a.id === curId ? -1 : b.id === curId ? 1 : 0))
      : ROOMS;
    for (const room of ordered) {
      const entry = roomsMap[room.id];
      if (entry && (entry.locked || entry.breached)) continue;
      if (isNearRoomBed(room.id, state.player.pos, CONFIG.boarding.bedInteractRadius)) {
        nearBedRoomId = room.id;
        break;
      }
    }
  }

  return {
    boarded,
    stage: boarded ? 'defend' : 'corridor',
    showDock: boarded,
    showInspector: boarded,
    showFacilities: boarded,
    showCorridorBar: !boarded,
    nearBedRoomId,
    prepRemain,
    totalPrep,
    urgent,
  };
}

export function buildFacilityViewModel(state) {
  const player = (state && state.player) || {};
  const bedLevel = Math.max(1, Math.min(CONFIG.bed.maxLevel, num(player.bedLevel, 1)));
  const bedCost = getBedUpgradeCost(bedLevel);
  const nextBedLevel = bedLevel < CONFIG.bed.maxLevel ? bedLevel + 1 : bedLevel;
  const curBedIncome = bedIncome(state);
  const curBaseIncome = Math.max(1, CONFIG.bed.income[bedLevel] || 1);
  const bedNextIncome = bedLevel < CONFIG.bed.maxLevel
    ? (CONFIG.bed.income[nextBedLevel] || 0) * (curBedIncome / curBaseIncome)
    : curBedIncome;
  const gate = bedUpgradeGate(state);

  const doorLevel = Math.max(1, Math.min(CONFIG.door.maxLevel, num(player.doorLevel, 1)));
  const doorHp = Math.max(0, num(player.doorHp, 0));
  const doorMaxHp = Math.max(1, num(player.doorMaxHp, 1));
  const doorPct = clamp(doorHp / doorMaxHp);
  const locked = doorLocked(state);
  const doorUpCost = getDoorUpgradeCost(doorLevel);
  const repairCost = doorRepairCost(state);
  const showerCd = showerCooldownLeft(state);
  const showerMaxCd = Math.max(1, num(CONFIG.shower && CONFIG.shower.cooldown, 45));

  return {
    roomNumber: state && state.roomId ? getRoom(state.roomId).number : '—',
    bed: {
      level: bedLevel,
      maxLevel: CONFIG.bed.maxLevel,
      income: bedIncome(state),
      nextIncome: bedNextIncome,
      gate,
      cost: bedCost,
    },
    door: {
      level: doorLevel,
      maxLevel: CONFIG.door.maxLevel,
      hp: doorHp,
      maxHp: doorMaxHp,
      pct: doorPct,
      locked,
      upgradeCost: doorUpCost,
      repairCost,
    },
    shower: {
      cooldown: showerCd,
      maxCooldown: showerMaxCd,
      ready: showerCd <= 0,
      healPct: CONFIG.shower.healPct,
      purifySeconds: CONFIG.shower.purifySeconds,
    },
  };
}

function buildFacilities() {
  return `
  <section class="panel panel--fac fac-console" aria-label="宿舍防线中控栏">
    <div class="panel__head">
      <span class="panel__title">${icon('shield', '', 15)} 防线中控</span>
      <span class="panel__meta" data-ref="facMeta">—</span>
    </div>

    <div class="fac-console__grid">
      <div class="fac fac--bed" data-ref="bedCard">
        <div class="fac__row">
          <span class="fac__icon">${icon('bed', '', 17)}</span>
          <span class="fac__name">冷凝床 <small>Lv.<b data-ref="bedLevel">1</b></small></span>
          <span class="fac__rate" data-ref="bedRate">+3.0/s</span>
        </div>
        <div class="fac__note" data-ref="bedNote">下一级 +5.0/s</div>
        <button type="button" class="btn btn--primary btn--sm fac__btn" data-act="hud.bedUpgrade" data-ref="bedBtn">
          ${icon('upgrade', 'btn__ico', 14)}<span class="btn__label">升级床位</span>
          <span class="btn__cost" data-ref="bedCost"></span>
        </button>
      </div>

      <div class="fac fac--door" data-ref="doorCard">
        <div class="fac__row">
          <span class="fac__icon">${icon('door', '', 17)}</span>
          <span class="fac__name">气密门 <small>Lv.<b data-ref="doorLevel">1</b></small></span>
          <span class="fac__hpNum" data-ref="doorHpText">180 / 180</span>
        </div>
        <span class="bar bar--hp fac__bar" data-ref="doorBar" role="progressbar" aria-label="气密门耐久" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100"><i class="bar__fill" style="--v:100%"></i></span>
        <div class="fac__actions fac__actions--door">
          <button type="button" class="btn btn--ghost btn--xs" data-act="hud.doorUpgrade" data-ref="doorUpBtn">
            ${icon('upgrade', 'btn__ico', 13)}<span class="btn__label">升级</span><span class="btn__cost" data-ref="doorUpCost"></span>
          </button>
          <button type="button" class="btn btn--study btn--xs" data-act="hud.repair" data-ref="repairBtn">
            ${icon('wrench', 'btn__ico', 13)}<span class="btn__label">维修 ${keycap('R')}</span><span class="btn__cost" data-ref="repairCost"></span>
          </button>
        </div>
        <div class="fac__note" data-ref="doorNote"></div>
      </div>

      <div class="fac fac--shower" data-ref="showerCard">
        <div class="fac__row">
          <span class="fac__icon">${icon('shower', '', 17)}</span>
          <span class="fac__name">应急喷淋 <small>${keycap('Q')}</small></span>
          <span class="fac__cdBadge" data-ref="showerCd">就绪</span>
        </div>
        <span class="bar bar--cold fac__cdbar" data-ref="showerBar" aria-hidden="true"><i class="bar__fill" style="--v:100%"></i></span>
        <div class="fac__shower-foot">
          <span class="fac__note" data-ref="showerNote">恢复 ${fmtPct(CONFIG.shower.healPct)} 门耐久 · 净化 ${CONFIG.shower.purifySeconds}s</span>
          <button type="button" class="btn btn--cold btn--xs" data-act="hud.shower" data-ref="showerBtn">
            ${icon('shower', 'btn__ico', 13)}<span class="btn__label">启动</span>
          </button>
        </div>
      </div>
    </div>
  </section>`;
}

function buildCorridorBar() {
  return `
    <div class="hud-corridor" data-ref="corridorBar" hidden role="region" aria-label="走廊行动指引">
      <div class="hud-corridor__main">
        <div class="hud-corridor__head">
          <span class="hud-corridor__badge" data-ref="corridorBadge">${icon('clock', '', 14)}<b data-ref="corridorTimer">熄灯倒计时 30s</b></span>
          <span class="hud-corridor__guide" data-ref="corridorGuide">WASD / 点击地面前往空宿舍 · 靠近床位按 E 上床</span>
        </div>
        <span class="hud-corridor__bar" aria-hidden="true"><i data-ref="corridorProgress"></i></span>
        <p class="hud-corridor__alert" data-ref="corridorAlert">先抢一间空宿舍躺上冷凝床，才能产梦能并锁门布防。</p>
      </div>
      <div class="hud-corridor__actions">
        <button type="button" class="btn btn--primary btn--sm hud-corridor__board" data-act="hud.boardBed" data-ref="corridorBoardBtn">
          ${icon('bed', 'btn__ico', 14)}<span class="btn__label" data-ref="corridorBoardLabel">靠近床位上床 (E)</span>
        </button>
        <button type="button" class="btn btn--quiet btn--sm" data-act="hud.focusHome" data-tip="镜头回到角色位置（H）">
          ${icon('target', 'btn__ico', 14)}<span class="btn__label">回视角</span>
        </button>
      </div>
    </div>`;
}

function buildHudSkeleton() {
  return `
    <div class="hud-vignette" aria-hidden="true"></div>

    <header class="hud-top" aria-label="对局状态">
      <div class="hud-clock">
        <div class="hud-clock__row">
          <span class="hud-clock__ico" data-ref="phaseIcon">${icon('moon', '', 18)}</span>
          <span class="hud-clock__tag">夜钟</span>
          <span class="hud-clock__time" data-ref="clock">00:00</span>
          <span class="hud-phase" data-ref="phaseChip">准备阶段</span>
          <span class="hud-room-tag" data-ref="roomTag" hidden>301室</span>
        </div>
        <div class="hud-clock__sub">
          <span data-ref="dawnLabel">目标：击退全部梦魇</span>
          <span class="hud-dot">·</span>
          <span class="hud-diff" data-ref="diffLabel">普通</span>
        </div>
        <div class="hud-daily-row" data-ref="dailyRow" hidden>
          <span class="hud-daily-stamp">${icon('calendar', '', 12)} 每日</span>
          <span class="hud-daily-mods" data-ref="dailyMods"></span>
        </div>
      </div>

      <div class="hud-nightmares" data-ref="nightmareWrap" aria-live="off"></div>

      <div class="hud-res">
        <div class="res res--dream" data-ref="dreamChip" data-tip="梦能：冷凝床产出，用于建造与升级">
          <span class="res__ico">${icon('dream', '', 16)}</span>
          <span class="res__val" data-ref="dream">0</span>
          <span class="res__rate" data-ref="dreamRate">+0/s</span>
        </div>
        <div class="res res--reagent" data-ref="reagentChip" data-tip="试剂：层析仪产出，用于高阶装置与反应研究">
          <span class="res__ico">${icon('reagent', '', 16)}</span>
          <span class="res__val" data-ref="reagent">0</span>
          <span class="res__rate" data-ref="reagentRate">+0/s</span>
        </div>
        <div class="res res--pressure" data-ref="pressureChip" data-tip="压力等级：梦魇的成长刻度，等级越高技能越强">
          <span class="res__ico">${icon('pressure', '', 16)}</span>
          <span class="res__val">Lv.<b data-ref="pressureLevel">1</b></span>
          <span class="res__bar"><i data-ref="pressureFill"></i></span>
        </div>
        <div class="hud-btns">
          <button type="button" class="btn btn--quiet btn--xs hud-home-btn" data-act="hud.focusHome" data-ref="focusHomeBtn" data-tip="镜头回到本房（快捷键 H / Home）">
            ${icon('home', 'btn__ico', 14)}<span class="btn__label">回本房</span>
          </button>
          <button type="button" class="iconbtn" data-act="hud.codex" aria-label="帮助与图鉴" data-tip="帮助 / 图鉴">${icon('book', '', 18)}</button>
          <button type="button" class="iconbtn" data-act="hud.settings" aria-label="设置" data-tip="设置">${icon('settings', '', 18)}</button>
          <button type="button" class="iconbtn" data-act="hud.pause" aria-label="暂停" data-tip="暂停（Space）" data-ref="pauseBtn">${icon('pause', '', 18)}</button>
        </div>
        <div class="hud-drawers">
          <button type="button" class="iconbtn iconbtn--sm hud-drawer-btn" data-act="hud.toggleLeft" data-ref="leftDrawerBtn" aria-label="显示舍友与事件" data-tip="舍友 / 事件">${icon('users', '', 16)}</button>
          <button type="button" class="iconbtn iconbtn--sm" data-act="hud.toggleRight" data-ref="rightDrawerBtn" aria-label="显示防线中控与反应" data-tip="防线 / 反应">${icon('flask', '', 16)}</button>
        </div>
      </div>
    </header>

    <div class="hud-radio-strip" data-ref="radioStrip" hidden role="region" aria-label="舍友求援快报"></div>

    <div class="hud-prep" data-ref="prepRibbon" hidden>
      <span class="hud-prep__label" data-ref="prepLabel">布防中 · 00:30</span>
      <span class="hud-prep__bar"><i data-ref="prepBar"></i></span>
      <span class="hud-prep__hint" data-ref="prepHint">首魇将在 30 秒后苏醒</span>
      <span class="hud-prep__hint hud-prep__hint--keys">${keycap('1–0')} 建造</span>
    </div>

    <aside class="hud-left" aria-label="舍友与走廊事件">
      <section class="panel panel--mates">
        <div class="panel__head">
          <span class="panel__title">${icon('users', '', 15)} 舍友灯态</span>
          <span class="panel__meta" data-ref="mateCount">—</span>
        </div>
        <ul class="mate-list" data-ref="mateList"></ul>
        <div class="radio-slot" data-ref="radioSlot" hidden></div>
        <div class="panel__foot" data-ref="matesFoot"><span>熄灯后互相照应</span><span class="panel__foot-mark">NIGHT</span></div>
      </section>
      <section class="panel panel--events">
        <div class="panel__head">
          <span class="panel__title">${icon('activity', '', 15)} 走廊动静</span>
          <span class="panel__meta" data-ref="eventCount">0</span>
        </div>
        <ul class="event-list" data-ref="eventList"></ul>
        <div class="panel__foot"><span data-ref="eventFoot">对讲机 · 最近 14 条</span><span class="panel__foot-mark">LIVE</span></div>
      </section>
    </aside>

    <aside class="hud-right" aria-label="宿舍防线与反应链">
      ${buildFacilities()}
      <section class="panel panel--reactions">
        <div class="panel__head">
          <span class="panel__title">${icon('spark', '', 15)} 反应链</span>
          <span class="panel__meta" data-ref="reactionCount">0 / 6</span>
        </div>
        <ul class="reaction-list" data-ref="reactionList"></ul>
        <div class="panel__foot"><span>上下左右相邻 · 自动生效</span><span class="panel__foot-mark">AUTO</span></div>
      </section>
    </aside>

    <div class="hud-banner" data-ref="banner" hidden>
      <span class="hud-banner__ico" data-ref="bannerIcon">${icon('grid', '', 16)}</span>
      <span class="hud-banner__text" data-ref="bannerText"></span>
      <span class="hud-banner__hint">点击房间空格放置 · 右键 / Esc 取消</span>
      <button type="button" class="btn btn--coral btn--xs" data-act="hud.cancelBuild">${icon('close', 'btn__ico', 13)}<span class="btn__label">取消</span></button>
    </div>

    ${buildCorridorBar()}

    <div class="hud-joystick" data-ref="joystick" hidden aria-label="走廊移动摇杆">
      <div class="hud-joystick__zone" data-ref="joystickZone">
        <span class="hud-joystick__ring" aria-hidden="true"></span>
        <span class="hud-joystick__knob" data-ref="joystickKnob" aria-hidden="true"></span>
        <span class="hud-joystick__label">拖动走位</span>
      </div>
    </div>

    <div class="hud-mobile-bar" data-ref="mobileBar" hidden role="toolbar" aria-label="防线快捷操作">
      <button type="button" class="btn btn--primary mobile-bar__build" data-act="hud.openMobileBuild" data-ref="mobileBuildBtn">
        ${icon('grid', 'btn__ico', 16)}<span class="btn__label">建造</span>
      </button>
      <button type="button" class="btn btn--quiet mobile-bar__box" data-act="hud.quickBlindBox" data-ref="mobileBoxBtn">
        ${icon('blind_box', 'btn__ico', 16)}<span class="mobile-bar__stack"><b class="btn__label">盲盒</b><small data-ref="mobileBoxMeta">80</small></span>
      </button>
      <button type="button" class="btn btn--quiet mobile-bar__fac" data-act="hud.quickBed" data-ref="mobileBedBtn">
        ${icon('bed', 'btn__ico', 16)}<span class="mobile-bar__stack"><b class="btn__label" data-ref="mobileBedLabel">床 Lv.1</b><small data-ref="mobileBedMeta">可升</small></span>
      </button>
      <button type="button" class="btn btn--quiet mobile-bar__fac" data-act="hud.quickDoor" data-ref="mobileDoorBtn">
        ${icon('door', 'btn__ico', 16)}<span class="mobile-bar__stack"><b class="btn__label" data-ref="mobileDoorLabel">门 Lv.1</b><small data-ref="mobileDoorMeta">100%</small></span>
      </button>
    </div>

    <div class="hud-mobile-sheet-slot" data-ref="mobileSheetSlot">
      <section class="mobile-sheet mobile-sheet--facility" data-ref="quickSheet" hidden role="region" aria-label="床位与房门快捷操作"></section>
      <section class="mobile-sheet mobile-sheet--nm" data-ref="nmDetailSheet" hidden role="region" aria-label="梦魇详情"></section>
      <section class="mobile-sheet mobile-sheet--radar" data-ref="radarSheet" hidden role="region" aria-label="楼层平面雷达"></section>
    </div>

    <div class="hud-inspector-slot" data-ref="inspectorSlot"></div>
    <div class="hud-dock-slot" data-ref="dockSlot"></div>
    <div class="hud-drawer-scrim" data-act="hud.closeDrawers" aria-hidden="true"></div>

    <div class="hud-mobile-hint" data-ref="mobileHint">
      <span>${icon('expand', '', 14)} 小屏模式：侧栏可点右上角图标展开</span>
      <button type="button" class="iconbtn iconbtn--xs" data-act="hud.closeMobileHint" aria-label="关闭提示">${icon('close', '', 13)}</button>
    </div>`;
}

export function createHud({ call, notify, openOverlay, togglePause, onBuildBlocked }) {
  const el = document.createElement('div');
  el.className = 'hud';
  el.innerHTML = buildHudSkeleton();
  const refs = {};
  el.querySelectorAll('[data-ref]').forEach((node) => { refs[node.dataset.ref] = node; });

  let state = null;
  let lastMateKey = '';
  let lastEventKey = '';
  let lastReactionKey = '';
  let lastNightmareKey = '';
  let nightmareRefs = [];
  let mateRefs = [];
  let radioRefs = null;
  let radioKey = '';
  let lastDailyPlanKey = '';
  let lastPhase = '';
  let lastStage = '';
  let lastBuildModeKey = '';
  let mobileHintDismissed = false;
  let lastRadioStripKey = '';
  let lastQuickSheetKey = '';
  let lastNmDetailKey = '';
  let lastRadarKey = '';
  let radioStripRefs = null;
  let quickSheetRefs = null;
  let nmDetailRefs = null;
  let radarRefs = null;
  let lastBedCostHtml = '';
  let lastDoorUpCostHtml = '';
  let lastRepairCostHtml = '';
  let lastTapSeq = 0;
  let selectedNmId = null;
  let joyPointerId = null;

  const dock = createDock({
    getState: () => state,
    notify,
    onBuild: (type, options) => {
      if (typeof call === 'function') call('startBuild', [type, options]);
    },
    onCancel: () => {
      if (typeof call === 'function') call('cancelBuild');
    },
    onBuildBlocked,
  });
  const mobileBuildSheet = createMobileBuildSheet({
    getState: () => state,
    notify,
    onBuild: (type, options) => {
      if (typeof call === 'function') call('startBuild', [type, options]);
    },
    onBuildAt: (type, options, tile) => {
      if (typeof call === 'function') call('buildAt', [type, options, tile]);
    },
    onToggleContinuous: (flag) => {
      if (typeof call === 'function') call('setContinuousBuild', [flag]);
    },
    onClose: () => {
      if (state?.ui?.pendingTile) call('clearSelection');
      else update(state);
    },
    onBuildBlocked,
  });
  const inspector = createInspector({
    notify,
    onUpgrade: () => call('upgradeSelected'),
    onEvolve: () => call('evolveSelected'),
    onSell: () => call('sellSelected'),
    onDeselect: () => call('selectBuilding', [null]),
    onBuildBlocked,
  });
  if (refs.dockSlot) refs.dockSlot.appendChild(dock.el);
  if (refs.mobileSheetSlot) refs.mobileSheetSlot.prepend(mobileBuildSheet.el);
  if (refs.inspectorSlot) refs.inspectorSlot.appendChild(inspector.el);

  function isMobileUiMode(s) {
    if (s?.ui?.inputMode === 'touch') return true;
    if (typeof window === 'undefined') return false;
    if (window.innerWidth <= 768 && window.innerHeight > window.innerWidth) return true;
    return Boolean(window.matchMedia?.('(hover: none) and (pointer: coarse)')?.matches);
  }

  function syncBuildContract(s) {
    const mobile = isMobileUiMode(s);
    dock.setContractActive(!mobile);
    mobileBuildSheet.setContractActive(mobile);
    return mobile;
  }

  const onViewportResize = () => {
    syncBuildContract(state);
  };
  if (typeof window !== 'undefined') window.addEventListener('resize', onViewportResize);
  syncBuildContract(state);

  function resetJoystick() {
    joyPointerId = null;
    if (refs.joystickZone) refs.joystickZone.classList.remove('is-active');
    if (refs.joystickKnob) refs.joystickKnob.style.transform = 'translate3d(0px, 0px, 0px)';
    if (state && state.screen === 'game' && !state.player?.inBed && !state.paused && state.phase !== 'victory' && state.phase !== 'defeat' && state.phase !== 'result') {
      call('setMoveInput', [0, 0]);
    }
  }

  function updateJoystickFromPointer(clientX, clientY) {
    const zone = refs.joystickZone;
    if (!zone) return;
    const rect = zone.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    const maxR = Math.min(42, Math.max(28, rect.width * 0.32));
    const deadzone = 7;
    const clampedR = Math.min(maxR, dist);
    const kx = dist > 1e-4 ? (dx / dist) * clampedR : 0;
    const ky = dist > 1e-4 ? (dy / dist) * clampedR : 0;
    if (refs.joystickKnob) {
      refs.joystickKnob.style.transform = `translate3d(${kx.toFixed(1)}px, ${ky.toFixed(1)}px, 0px)`;
    }
    if (dist < deadzone) {
      call('setMoveInput', [0, 0]);
    } else {
      call('setMoveInput', [dx / dist, dy / dist]);
    }
  }

  const onJoyWindowBlur = () => {
    if (joyPointerId !== null) resetJoystick();
  };
  const onJoyVisChange = () => {
    if (typeof document !== 'undefined' && document.hidden && joyPointerId !== null) resetJoystick();
  };

  if (refs.joystickZone) {
    refs.joystickZone.addEventListener('pointerdown', (event) => {
      if (!state || state.screen !== 'game' || isPlayerBoarded(state) || state.paused) return;
      if (joyPointerId !== null && joyPointerId !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      joyPointerId = event.pointerId;
      refs.joystickZone.classList.add('is-active');
      try { refs.joystickZone.setPointerCapture?.(event.pointerId); } catch { /* noop */ }
      updateJoystickFromPointer(event.clientX, event.clientY);
    });
    refs.joystickZone.addEventListener('pointermove', (event) => {
      if (joyPointerId !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      updateJoystickFromPointer(event.clientX, event.clientY);
    });
    const endJoy = (event) => {
      if (joyPointerId !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      try {
        if (refs.joystickZone.hasPointerCapture?.(event.pointerId)) {
          refs.joystickZone.releasePointerCapture(event.pointerId);
        }
      } catch { /* noop */ }
      resetJoystick();
    };
    refs.joystickZone.addEventListener('pointerup', endJoy);
    refs.joystickZone.addEventListener('pointercancel', endJoy);
    refs.joystickZone.addEventListener('lostpointercapture', endJoy);
    if (typeof window !== 'undefined') window.addEventListener('blur', onJoyWindowBlur);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onJoyVisChange);
  }

  el.addEventListener('click', (event) => {
    const nmCard = event.target.closest('[data-nm-id]');
    if (nmCard) {
      const nmId = nmCard.getAttribute('data-nm-id');
      if (nmId && state) {
        const found = (state.activeNightmares || []).find((n) => n && n.id === nmId);
        if (found?.pos && isMobileUiMode(state)) {
          selectedNmId = selectedNmId === nmId ? null : nmId;
          if (selectedNmId) {
            mobileBuildSheet.closeArm();
            if (state.ui?.quickTarget || state.ui?.pendingTile || state.ui?.selectedBuildingId || state.ui?.radarOpen) {
              call('clearSelection');
            }
          }
          update(state);
          return;
        }
      }
    }
    const radarPick = event.target.closest('[data-radar-world]');
    if (radarPick) {
      const [wx, wy] = String(radarPick.getAttribute('data-radar-world') || '').split(',').map(Number);
      if (Number.isFinite(wx) && Number.isFinite(wy)) {
        call('focusMinimapWorld', [{ x: wx, y: wy }]);
      }
      return;
    }
    const node = event.target.closest('[data-act]');
    if (!node) return;
    const act = node.getAttribute('data-act');
    if (!act || !act.startsWith('hud.')) return;
    if (node.getAttribute('aria-disabled') === 'true') {
      if (act === 'hud.bedUpgrade') {
        call('upgradeBed');
        return;
      }
      const reason = node.getAttribute('data-reason') || '当前无法执行';
      if (act === 'hud.doorUpgrade' && /缺试剂/.test(reason) && typeof onBuildBlocked === 'function') {
        const doorLv = Math.max(1, Number(state?.player?.doorLevel) || 1);
        onBuildBlocked({
          type: 'door_upgrade',
          cost: getDoorUpgradeCost(doorLv),
          reason,
        });
      }
      if (typeof notify === 'function') notify(reason, 'warn');
      return;
    }
    switch (act) {
      case 'hud.pause': if (typeof togglePause === 'function') togglePause(); break;
      case 'hud.codex': if (typeof openOverlay === 'function') openOverlay('help', 'nightmares'); break;
      case 'hud.settings': if (typeof openOverlay === 'function') openOverlay('settings'); break;
      case 'hud.focusHome':
        call('focusHome');
        if (state?.ui?.radarOpen) call('toggleRadar', [false]);
        break;
      case 'hud.boardBed': call('boardNearbyBed'); break;
      case 'hud.supportRequest': call('answerRoommateRequest', [true]); break;
      case 'hud.ignoreRequest': call('answerRoommateRequest', [false]); break;
      case 'hud.collectRelic': call('collectRoommateRelic', [node.getAttribute('data-id')]); break;
      case 'hud.bedUpgrade': call('upgradeBed'); break;
      case 'hud.doorUpgrade': call('upgradeDoor'); break;
      case 'hud.repair': call('repairDoor'); break;
      case 'hud.shower': call('useShower'); break;
      case 'hud.cancelBuild': call('cancelBuild'); break;
      case 'hud.deselect': call('selectBuilding', [null]); break;
      case 'hud.openMobileBuild': {
        selectedNmId = null;
        if (state?.ui?.quickTarget || state?.ui?.pendingTile || state?.ui?.selectedBuildingId || state?.ui?.radarOpen) {
          call('clearSelection');
        }
        mobileBuildSheet.openArm();
        update(state);
        break;
      }
      case 'hud.quickBlindBox': {
        selectedNmId = null;
        mobileBuildSheet.closeArm();
        const info = getBlindBoxUiInfo(state);
        if (info.freeCharges <= 0 && info.cooldown > 0.05) {
          if (typeof notify === 'function') notify(`盲盒冷却中（还剩 ${Math.ceil(info.cooldown)} 秒）`, 'warn');
          break;
        }
        const reason = disabledReasonForResource(state, info.cost);
        if (reason) {
          if (typeof notify === 'function') notify(reason, 'warn');
          break;
        }
        call('startBuild', ['blind_box', {}]);
        break;
      }
      case 'hud.quickBed':
        selectedNmId = null;
        mobileBuildSheet.closeArm();
        call('inspectQuickTarget', [state?.ui?.quickTarget === 'bed' ? null : 'bed']);
        break;
      case 'hud.quickDoor':
        selectedNmId = null;
        mobileBuildSheet.closeArm();
        call('inspectQuickTarget', [state?.ui?.quickTarget === 'door' ? null : 'door']);
        break;
      case 'hud.closeQuickTarget':
        call('inspectQuickTarget', [null]);
        break;
      case 'hud.closeNmDetail':
        selectedNmId = null;
        update(state);
        break;
      case 'hud.focusNm': {
        const target = (state?.activeNightmares || []).find((n) => n && n.id === selectedNmId);
        if (target?.pos) call('focusMinimapWorld', [{ x: target.pos.x, y: target.pos.y }]);
        selectedNmId = null;
        update(state);
        break;
      }
      case 'hud.closeRadar':
        call('toggleRadar', [false]);
        break;
      case 'hud.radarOverview':
        call('focusMinimapWorld', [{ x: (FLOORPLAN.width - 1) * 0.5, y: (FLOORPLAN.height - 1) * 0.5 }]);
        break;
      case 'hud.toggleLeft': {
        const opened = el.classList.toggle('hud--left-open');
        if (opened) {
          el.classList.remove('hud--right-open');
          if (refs.leftDrawerBtn) refs.leftDrawerBtn.classList.remove('has-alert');
          if (refs.radioSlot && !refs.radioSlot.hidden) {
            requestAnimationFrame(() => {
              try { refs.radioSlot.scrollIntoView({ block: 'center' }); } catch (err) { /* noop */ }
            });
          }
        }
        break;
      }
      case 'hud.toggleRight': {
        const opened = el.classList.toggle('hud--right-open');
        if (opened) el.classList.remove('hud--left-open');
        break;
      }
      case 'hud.closeDrawers':
        el.classList.remove('hud--left-open', 'hud--right-open');
        break;
      case 'hud.closeMobileHint': {
        mobileHintDismissed = true;
        if (refs.mobileHint) refs.mobileHint.hidden = true;
        break;
      }
      default: break;
    }
  });

  function setText(node, value) {
    if (!node) return;
    if (node.textContent !== value) node.textContent = value;
  }

  function setDisabled(node, reason) {
    if (!node) return;
    const on = Boolean(reason);
    node.classList.toggle('is-disabled', on);
    node.setAttribute('aria-disabled', on ? 'true' : 'false');
    if (on) {
      node.setAttribute('data-reason', reason);
      node.setAttribute('data-tip', reason);
      node.setAttribute('title', reason);
    } else {
      node.removeAttribute('data-reason');
      const tip = node.getAttribute('data-clean-tip') || '';
      if (tip) node.setAttribute('data-tip', tip);
      else node.removeAttribute('data-tip');
      node.removeAttribute('title');
    }
  }

  function paintTop(s, stageInfo) {
    const clockValue = Number.isFinite(Number(s.clock))
      ? Number(s.clock)
      : num(s.nightElapsed, 0);
    if (refs.clock) setText(refs.clock, fmtClock(clockValue));
    if (refs.phaseChip) {
      const label = !stageInfo.boarded && s.phase === 'prep' ? '抢房倒计时' : phaseLabel(s);
      setText(refs.phaseChip, label);
      refs.phaseChip.dataset.phase = s.phase || 'night';
    }
    if (refs.roomTag) {
      if (stageInfo.boarded && s.roomId) {
        refs.roomTag.hidden = false;
        setText(refs.roomTag, `${getRoom(s.roomId).number}室`);
      } else {
        refs.roomTag.hidden = true;
      }
    }
    if (refs.focusHomeBtn) {
      refs.focusHomeBtn.hidden = !stageInfo.boarded;
    }
    const outcome = s.phase === 'result' ? s.result?.outcome : s.phase;
    if (refs.phaseIcon) {
      const name = s.phase === 'prep' ? 'lamp' : (outcome === 'victory' ? 'sun' : 'moon');
      const nextIcon = icon(name, '', 18);
      if (refs.phaseIcon.innerHTML !== nextIcon) refs.phaseIcon.innerHTML = nextIcon;
    }
    const diff = difficultyOf(s);
    if (refs.diffLabel) setText(refs.diffLabel, `${diff.name}${diff.secondary ? ' · 双魇' : ''}`);
    if (refs.dawnLabel) {
      if (outcome === 'victory') {
        setText(refs.dawnLabel, '全部梦魇已被击退');
      } else if (outcome === 'defeat') {
        setText(refs.dawnLabel, '防线失守');
      } else if (!stageInfo.boarded) {
        if (s.phase === 'prep') {
          setText(refs.dawnLabel, `走廊抢房 · ${fmtSpan(stageInfo.prepRemain)}后熄灯`);
        } else {
          setText(refs.dawnLabel, '梦魇已上楼 · 速进空宿舍');
        }
      } else if (s.phase === 'prep') {
        const spawnIn = Math.max(0, num(s.spawnAt, CONFIG.spawnDelay) - num(s.nightElapsed, 0));
        setText(refs.dawnLabel, `首魇 ${fmtSpan(spawnIn)}后苏醒 · 需全部击退`);
      } else {
        const totalNm = diff.secondary ? 2 : 1;
        const remNm = Math.max(0, totalNm - num(s.stats?.kills, 0));
        const secAt = diff.secondary
          ? Math.max(60, num(diff.secondaryAt, 320) + num(s.dailyEffects?.secondaryAtDelta, 0))
          : Infinity;
        const secIn = diff.secondary ? Math.max(0, secAt - num(s.nightElapsed, 0)) : 0;
        if (secIn > 0 && (s.activeNightmares || []).length < 2 && num(s.stats?.kills, 0) === 0) {
          setText(refs.dawnLabel, `剩余梦魇 ${remNm}/${totalNm} · 次魇 ${fmtSpan(secIn)}后`);
        } else {
          setText(refs.dawnLabel, `目标：击退全部梦魇 · 剩余 ${remNm}/${totalNm}`);
        }
      }
    }
    const player = s.player || {};
    if (refs.dream) setText(refs.dream, fmtInt(player.dream));
    if (refs.reagent) setText(refs.reagent, fmtInt(player.reagent));
    if (refs.dreamRate) setText(refs.dreamRate, stageInfo.boarded ? `${fmtRate(totalDreamIncome(s))}/s` : '未上床');
    if (refs.reagentRate) setText(refs.reagentRate, `${fmtRate(reagentIncome(s))}/s`);
    const pressure = s.pressure || {};
    if (refs.pressureLevel) setText(refs.pressureLevel, String(num(pressure.level, 1)));
    if (refs.pressureFill) {
      const next = num(pressure.nextLevelXp, 220);
      const pct = clamp(next > 0 ? num(pressure.xp, 0) / next : 0);
      refs.pressureFill.style.width = `${(pct * 100).toFixed(1)}%`;
    }
    if (refs.pauseBtn) {
      const paused = Boolean(s.paused);
      if (refs.pauseBtn.dataset.paused !== String(paused)) {
        refs.pauseBtn.dataset.paused = String(paused);
        refs.pauseBtn.innerHTML = icon(paused ? 'play' : 'pause', '', 18);
        refs.pauseBtn.setAttribute('aria-label', paused ? '继续' : '暂停');
        refs.pauseBtn.setAttribute('data-tip', paused ? '继续（Space）' : '暂停（Space）');
      }
    }
  }

  function paintCorridor(s, stageInfo) {
    const bar = refs.corridorBar;
    if (!bar) return;
    if (!stageInfo.showCorridorBar) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    bar.classList.toggle('is-urgent', stageInfo.urgent);
    const pct = s.phase === 'prep' ? clamp(stageInfo.prepRemain / stageInfo.totalPrep) : 0;
    if (refs.corridorProgress) refs.corridorProgress.style.width = `${(pct * 100).toFixed(1)}%`;
    if (refs.corridorTimer) {
      const text = s.phase === 'prep'
        ? `熄灯倒计时 ${Math.ceil(stageInfo.prepRemain)}s`
        : '熄灯警报 · 梦魇正在上楼';
      setText(refs.corridorTimer, text);
    }
    const emptyRooms = ROOMS.filter((r) => {
      const entry = s.rooms && s.rooms[r.id];
      return !entry || (!entry.locked && !entry.breached);
    }).length;
    const touchUi = isMobileUiMode(s);
    if (refs.corridorGuide) {
      setText(
        refs.corridorGuide,
        touchUi
          ? '左下摇杆 / 点地面跑向空宿舍 · 靠床点右侧「上床」'
          : 'WASD / 点击地面前往空宿舍 · 靠近床位按 E 上床',
      );
    }
    if (refs.corridorAlert) {
      let alertMsg = touchUi
        ? `拖动左下摇杆或点空宿舍跑向床位（余 ${emptyRooms}/${ROOMS.length} 间空房）。`
        : `点击空宿舍地面或使用 WASD 跑向空床位（余 ${emptyRooms}/${ROOMS.length} 间空房）。`;
      if (stageInfo.nearBedRoomId) {
        alertMsg = touchUi
          ? `已靠近 ${getRoom(stageInfo.nearBedRoomId).number} 室冷凝床，点右侧按钮立即上床锁门！`
          : `已靠近 ${getRoom(stageInfo.nearBedRoomId).number} 室冷凝床，按 E 或点击右侧按钮立即上床锁门！`;
      } else if (s.phase === 'night') {
        alertMsg = `梦魇已从楼梯间上楼！请立刻冲进空宿舍上床（余 ${emptyRooms} 间），避免被正面撞上。`;
      } else if (stageInfo.prepRemain <= 5) {
        alertMsg = `距离熄灯仅剩 ${Math.ceil(stageInfo.prepRemain)} 秒，尽快靠近床位（余 ${emptyRooms} 间）！`;
      }
      setText(refs.corridorAlert, alertMsg);
    }
    if (refs.corridorBoardBtn) {
      if (stageInfo.nearBedRoomId) {
        const numText = getRoom(stageInfo.nearBedRoomId).number;
        setText(refs.corridorBoardLabel, touchUi ? `上床锁 ${numText} 室` : `上床锁 ${numText} 室 (E)`);
        setDisabled(refs.corridorBoardBtn, '');
      } else if (s.player && s.player.currentRoomId) {
        const curNum = getRoom(s.player.currentRoomId).number;
        setText(refs.corridorBoardLabel, touchUi ? `前往 ${curNum} 床位` : `前往 ${curNum} 床位 (E)`);
        setDisabled(refs.corridorBoardBtn, '');
      } else {
        setText(refs.corridorBoardLabel, touchUi ? '靠床一键上床' : '靠近床位按 E 上床');
        setDisabled(refs.corridorBoardBtn, '请先走到任意空宿舍内靠近冷凝床');
      }
    }
  }

  function nightmareKey(s) {
    const list = (s.activeNightmares || []).filter(Boolean);
    return list.map((nm) => `${nm.id}:${nm.type}:${nm.level}:${Boolean(nm.secondary)}`).join('|') + `#${num(s.pressure && s.pressure.level, 1)}`;
  }

  function buildNightmareCard(nm) {
    const def = getNightmare(nm.type);
    const accent = def.accent || '#b49bff';
    const skills = (def.skills || []).map((sk) => {
      const lit = num(nm.level, 1) >= sk.level;
      return `<span class="skill-node${lit ? ' is-lit' : ''}" style="--sk:${accent}" data-tip="Lv.${sk.level} ${esc(sk.name)} · ${esc(sk.desc)}">${sk.level}</span>`;
    }).join('');
    const weaknesses = (def.weaknesses || []).map((type) => {
      const meta = damageTypeMeta(type);
      return `<span class="dtag dtag--icon dtag--weak" style="--dtag:${meta.color}" data-tip="弱点 · ${esc(meta.name)} 伤害 ×1.5">${icon(meta.icon, '', 12)}</span>`;
    }).join('');
    const resists = (def.resistances || []).map((type) => {
      const meta = damageTypeMeta(type);
      return `<span class="dtag dtag--icon dtag--resist" style="--dtag:${meta.color}" data-tip="抗性 · ${esc(meta.name)} 伤害 ×0.5">${icon(meta.icon, '', 12)}</span>`;
    }).join('');
    const weakNames = (def.weaknesses || []).map((type) => damageTypeMeta(type).name).join('、');
    const resistNames = (def.resistances || []).map((type) => damageTypeMeta(type).name).join('、');
    const weakScreenReaderText = `弱点：${weakNames}${resistNames ? `；抗性：${resistNames}` : ''}`;
    const card = document.createElement('div');
    card.className = `nm${nm.secondary ? ' nm--secondary' : ''}`;
    card.dataset.nmId = nm.id || '';
    card.style.setProperty('--nm-accent', accent);
    card.innerHTML = `
      <div class="nm__head">
        <span class="nm__icon">${nightmarePortrait(def.id, 'nm__portrait', 19)}</span>
        <span class="nm__name">${esc(def.name)}<small>${esc(def.title)}</small></span>
        ${nm.secondary ? '<span class="nm__tag">增援</span>' : ''}
        <span class="nm__lv">Lv.<b>${num(nm.level, 1)}</b></span>
        <span class="nm__status"></span>
      </div>
      <div class="nm__hprow">
        <span class="bar bar--nm"><i class="bar__fill"></i></span>
        <span class="nm__hpText">—</span>
      </div>
      <div class="nm__meta">
        <span class="nm__weak" aria-label="${esc(weakScreenReaderText)}">${weaknesses}${resists}<span class="sr-only">${esc(weakScreenReaderText)}</span></span>
        <span class="nm__skills" data-tip="技能节点 Lv.3 / 6 / 9 / 12 / 14">${skills}</span>
        <span class="nm__mechanic">${esc(def.mechanic)}</span>
      </div>`;
    return {
      el: card,
      fill: card.querySelector('.bar__fill'),
      bar: card.querySelector('.bar'),
      hpText: card.querySelector('.nm__hpText'),
      status: card.querySelector('.nm__status'),
      lv: card.querySelector('.nm__lv b'),
    };
  }

  function buildNightmareEmpty(s, stageInfo) {
    const spawnIn = Math.max(0, num(s.spawnAt, CONFIG.spawnDelay) - num(s.nightElapsed, 0));
    const wrap = document.createElement('div');
    wrap.className = 'nm nm--empty';
    const headline = !stageInfo.boarded ? '走廊静默 · 尽快进房' : '走廊深处还很安静';
    const subline = !stageInfo.boarded
      ? `熄灯倒计时 ${Math.ceil(stageInfo.prepRemain)} 秒 · 首魇即将从楼梯间上楼`
      : (s.phase === 'prep' ? `首魇预计 ${fmtSpan(spawnIn)}后苏醒 · 趁现在布防` : '梦魇暂时退去，切莫松懈');
    wrap.innerHTML = `
      <span class="nm__emptyIcon">${icon('ghost', '', 22)}</span>
      <span class="nm__emptyText">
        <b>${headline}</b>
        <small>${subline}</small>
      </span>
      <span class="nm__emptyBadge">${icon('clock', '', 13)} 夜钟 ${fmtClock(s.clock || 0)}</span>`;
    return wrap;
  }

  function paintNightmares(s, stageInfo) {
    const list = (s.activeNightmares || []).filter((nm) => nm && nm.state !== 'dead' && num(nm.hp, 1) > 0);
    const key = `${nightmareKey(s)}#${stageInfo.boarded ? '1' : '0'}`;
    if (key !== lastNightmareKey) {
      lastNightmareKey = key;
      const wrap = refs.nightmareWrap;
      if (!wrap) return;
      wrap.innerHTML = '';
      nightmareRefs = [];
      wrap.dataset.count = String(list.length);
      if (!list.length) {
        wrap.appendChild(buildNightmareEmpty(s, stageInfo));
      } else {
        list.forEach((nm) => {
          const cardRefs = buildNightmareCard(nm);
          wrap.appendChild(cardRefs.el);
          nightmareRefs.push(cardRefs);
        });
      }
    }
    if (!list.length && !stageInfo.boarded && refs.nightmareWrap) {
      const subEl = refs.nightmareWrap.querySelector('.nm__emptyText small');
      if (subEl) setText(subEl, `熄灯倒计时 ${Math.ceil(stageInfo.prepRemain)} 秒 · 首魇即将从楼梯间上楼`);
    }
    nightmareRefs.forEach((cardRefs, index) => {
      const nm = list[index];
      if (!nm) return;
      const max = Math.max(1, num(nm.maxHp, 1));
      const pct = clamp(num(nm.hp, 0) / max);
      if (cardRefs.fill) cardRefs.fill.style.width = `${(pct * 100).toFixed(2)}%`;
      if (cardRefs.bar) cardRefs.bar.setAttribute('aria-valuenow', String(Math.round(pct * 100)));
      if (cardRefs.hpText) setText(cardRefs.hpText, `${fmtInt(Math.max(0, num(nm.hp)))}/${fmtInt(max)}`);
      if (cardRefs.lv) setText(cardRefs.lv, String(num(nm.level, 1)));
      if (cardRefs.status) {
        const statuses = nm.statuses || {};
        const now = num(s.now, 0);
        const active = ACTIVE_STATUS.filter((st) => num(statuses[st.key], 0) > now);
        const extra = [];
        if (num(nm.revealUntil, 0) > now) extra.push({ label: '显形', icon: 'eye', tone: 'light' });
        if (nm.state === 'retreat') extra.push({ label: '回巢回血', icon: 'heart', tone: 'warn' });
        if (num(nm.disabledUntil, 0) > now && !active.some((a) => a.key === 'stunUntil')) {
          extra.push({ label: '受制', icon: 'bolt', tone: 'light' });
        }
        const all = active.concat(extra);
        const statusKey = all.map((st) => `${st.icon}:${st.tone}`).join('|');
        if (cardRefs.lastStatusKey !== statusKey) {
          cardRefs.lastStatusKey = statusKey;
          cardRefs.status.innerHTML = all.map((st) => `<span class="status status--${st.tone}" data-tip="状态 · ${esc(st.label)}">${icon(st.icon, '', 12)}</span>`).join('');
        }
      }
    });
  }

  const RADIO_WINDOW = 18;
  const TRAIT_DEFS = ROOMMATE_TRAITS || {};

  function bondPips(bond) {
    const n = Math.max(0, Math.min(3, Number(bond) || 0));
    let out = `<span class="mate__bond" data-tip="亲密度 ${n}/3">`;
    for (let i = 1; i <= 3; i += 1) out += `<i class="bond-pip${i <= n ? ' is-on' : ''}"></i>`;
    out += '</span>';
    return out;
  }

  function relicCost(mate) {
    const relic = mate && mate.relic;
    if (!relic) return 0;
    return Number(relic.cost && relic.cost.reagent) || 0;
  }

  function paintDailyPlan(s) {
    const row = refs.dailyRow;
    if (!row) return;
    let plan = s && (s.mode === 'daily' || s.daily) ? s.daily : null;
    if (!plan && s && s.mode === 'daily') {
      try { plan = getDailyPlan(); } catch (err) { plan = null; }
    }
    if (!plan || !Array.isArray(plan.modifierIds)) {
      row.hidden = true;
      if (lastDailyPlanKey) { lastDailyPlanKey = ''; if (refs.dailyMods) refs.dailyMods.innerHTML = ''; }
      return;
    }
    row.hidden = false;
    const key = `${plan.key || ''}|${plan.modifierIds.join(',')}`;
    if (key === lastDailyPlanKey) return;
    lastDailyPlanKey = key;
    if (!refs.dailyMods) return;
    refs.dailyMods.innerHTML = plan.modifierIds.map((id) => {
      const mod = DAILY_LOOKUP[id];
      if (!mod) return '';
      return `<span class="hud-daily-mod" style="--mod-accent:${esc(mod.accent)}" data-tip="${esc(mod.name)} · ${esc(mod.desc)}">${esc(mod.name)}</span>`;
    }).join('');
  }

  function buildRadioCard(owner, request) {
    const slot = refs.radioSlot;
    if (!slot) return null;
    const trait = TRAIT_DEFS[owner.trait];
    const ownerName = owner.name || '舍友';
    slot.innerHTML = `
      <div class="radio-card" style="--radio-accent:${esc(owner.color || '#ffc75a')}">
        <div class="radio-card__head">
          <span class="radio-card__ico">${icon('radio', '', 15)}</span>
          <span class="radio-card__title">
            <b>${esc(ownerName)} · 求援</b>
            <small>${esc(request.title || (trait && trait.request.title) || '无线电求援')}</small>
          </span>
          <span class="radio-card__time"><i data-ref="radioTimerFill"></i></span>
          <b class="radio-card__secs" data-ref="radioSecs">—</b>
        </div>
        <p class="radio-card__text" data-tip="${esc(request.text || '')}">${esc(request.text || '')}</p>
        <div class="radio-card__meta">
          <span class="radio-card__cost">${costHtml(request.cost || {})}</span>
          <span class="radio-card__reward">${icon('spark', '', 12)} ${esc(request.rewardLabel || '谢礼')}</span>
        </div>
        <div class="radio-card__actions">
          <button type="button" class="btn btn--primary btn--xs radio-card__support" data-act="hud.supportRequest">${icon('bond', 'btn__ico', 13)}<span class="btn__label">支援</span></button>
          <button type="button" class="btn btn--quiet btn--xs radio-card__ignore" data-act="hud.ignoreRequest">忽略</button>
        </div>
      </div>`;
    radioRefs = {
      card: slot.querySelector('.radio-card'),
      support: slot.querySelector('.radio-card__support'),
      secs: slot.querySelector('[data-ref="radioSecs"]'),
      fill: slot.querySelector('[data-ref="radioTimerFill"]'),
    };
    return radioRefs;
  }

  function paintRadio(s) {
    const slot = refs.radioSlot;
    if (!slot) return;
    const list = (s.roommates || []).filter(Boolean);
    const owner = list.find((mate) => mate.request && mate.alive !== false);
    const request = owner && owner.request;
    if (!request) {
      if (!slot.hidden) slot.hidden = true;
      if (radioRefs) { slot.innerHTML = ''; radioRefs = null; radioKey = ''; }
      if (refs.matesFoot) refs.matesFoot.hidden = false;
      if (refs.leftDrawerBtn) refs.leftDrawerBtn.classList.remove('has-alert');
      return;
    }
    const now = num(s.now, 0);
    const remain = Math.max(0, Math.ceil(num(request.expiresAt, 0) - now));
    if (remain <= 0) {
      if (!slot.hidden) slot.hidden = true;
      if (refs.matesFoot) refs.matesFoot.hidden = false;
      if (refs.leftDrawerBtn) refs.leftDrawerBtn.classList.remove('has-alert');
      return;
    }
    const key = `${owner.id || owner.roomId}|${request.id || request.title}`;
    if (!radioRefs || key !== radioKey) {
      radioKey = key;
      buildRadioCard(owner, request);
    }
    slot.hidden = false;
    if (refs.matesFoot) refs.matesFoot.hidden = true;
    if (refs.leftDrawerBtn) {
      refs.leftDrawerBtn.classList.add('has-alert');
      refs.leftDrawerBtn.setAttribute('data-tip', '舍友 / 事件 · 有求援');
    }
    if (!radioRefs) return;
    if (radioRefs.secs) setText(radioRefs.secs, `${remain}s`);
    if (radioRefs.fill) radioRefs.fill.style.width = `${clamp(remain / RADIO_WINDOW) * 100}%`;
    if (radioRefs.card) {
      radioRefs.card.classList.toggle('is-urgent', remain <= 5);
      radioRefs.card.style.setProperty('--radio-accent', owner.color || '#ffc75a');
    }
    const reason = disabledReasonForResource(s, request.cost || {});
    if (radioRefs.support) {
      radioRefs.support.setAttribute('data-clean-tip', '接受求援：扣除资源，提升亲密度并获得回报');
      setDisabled(radioRefs.support, reason);
    }
  }

  function paintRoommates(s) {
    const list = (s.roommates || []).filter(Boolean);
    const requestOwnerId = (list.find((mate) => mate.request) || {}).id || '';
    const key = list.length
      ? list.map((r) => [
        r.id || r.roomId, r.alive ? 1 : 0, r.trait || '', r.bond == null ? '' : r.bond,
        r.request ? (r.request.id || r.request.title) : '', r.relic ? (r.relic.id || r.relic.label) : '',
      ].join(':')).join('|')
      : 'empty';
    if (key !== lastMateKey) {
      lastMateKey = key;
      const ul = refs.mateList;
      if (!ul) return;
      ul.innerHTML = '';
      mateRefs = [];
      if (!list.length) {
        ROOMMATE_NAMES.slice(0, CONFIG.roommates.count || 5).forEach((meta) => {
          const li = document.createElement('li');
          li.className = 'mate mate--ghost';
          li.style.setProperty('--mate-color', meta.color);
          li.innerHTML = `
            <span class="mate__lamp" aria-hidden="true"></span>
            <span class="mate__body"><span class="mate__line"><b>${esc(meta.name)}</b><small>${esc(meta.note)}</small></span><span class="mate__hint">等待对讲机接通…</span></span>`;
          ul.appendChild(li);
        });
        if (refs.mateCount) refs.mateCount.textContent = '待同步';
      } else {
        list.forEach((mate) => {
          const li = document.createElement('li');
          li.className = 'mate';
          li.style.setProperty('--mate-color', mate.color || '#ffc75a');
          const alive = Boolean(mate.alive);
          const trait = TRAIT_DEFS[mate.trait];
          const traitName = trait ? trait.name : (mate.note || '');
          const relic = mate.relic;
          const relicLine = (!alive && relic) ? `
            <span class="mate__relic" style="--relic-color:${esc(relic.color || '#63e0c2')}">
              <span class="mate__relic-name" data-tip="${esc(relic.label || '遗物')} · 回收获得随机奖励">${icon('archive', '', 12)}${esc(relic.label || '遗物')}</span>
              <button type="button" class="btn btn--ghost btn--xs mate__relic-btn" data-act="hud.collectRelic" data-id="${esc(mate.id || '')}" data-clean-tip="回收遗物">
                ${icon('archive', 'btn__ico', 12)}<span class="btn__label">回收</span><span class="cost cost--reagent" data-ref="relicCost">${icon('reagent', 'cost__ico', 12)}${relicCost(mate)}</span>
              </button>
            </span>` : '';
          li.innerHTML = `
            <span class="mate__lamp" aria-hidden="true"></span>
            <span class="mate__body">
              <span class="mate__line">
                <b>${esc(mate.name || '舍友')}</b>
                ${traitName ? `<span class="mate__trait" data-tip="${esc(trait ? trait.desc : '舍友性格')}">${esc(traitName)}</span>` : ''}
                ${bondPips(mate.bond)}
                <span class="mate__state"></span>
              </span>
              ${alive ? '<span class="mate__door"><i></i></span>' : ''}
              ${relicLine}
            </span>`;
          li._bar = li.querySelector('.mate__door i');
          li._state = li.querySelector('.mate__state');
          li._lamp = li.querySelector('.mate__lamp');
          li._relicBtn = li.querySelector('.mate__relic-btn');
          ul.appendChild(li);
          mateRefs.push({ el: li, mate });
        });
      }
    }
    const targets = new Set(((s.activeNightmares || []).filter(Boolean)).map((nm) => nm.targetRoomId));
    mateRefs.forEach(({ el: row }, index) => {
      const fresh = list[index];
      const alive = fresh ? Boolean(fresh.alive) : false;
      const isCaller = Boolean(fresh && requestOwnerId && (fresh.id === requestOwnerId));
      row.classList.toggle('is-dead', !alive);
      row.classList.toggle('is-target', alive && targets.has(fresh && fresh.roomId));
      row.classList.toggle('is-caller', isCaller);
      const max = Math.max(1, num(fresh && fresh.maxDoorHp, 1));
      const hp = clamp(num(fresh && fresh.doorHp, 0) / max);
      if (row._bar) row._bar.style.width = `${(hp * 100).toFixed(1)}%`;
      if (row._state) {
        const bedLv = num(fresh && fresh.bedLevel, 1);
        const doorLv = num(fresh && fresh.doorLevel, 1);
        const acidLv = num(fresh && fresh.acidUnlocked, 1);
        const towerCount = Array.isArray(fresh?.buildings)
          ? fresh.buildings.filter((b) => b && getBuildDef(b.type)?.category === 'tower').length
          : 0;
        let label = alive
          ? (hp < 0.995 ? `门${doorLv}·${Math.round(hp * 100)}%` : `床${bedLv}·门${doorLv}`)
          : '已淘汰';
        if (alive && targets.has(fresh && fresh.roomId)) label = '被追击';
        if (isCaller) label = '求援中';
        setText(row._state, label);
        row._state.setAttribute(
          'data-tip',
          alive ? `冷凝床 Lv.${bedLv} · 气密门 Lv.${doorLv} · 酸系 Stage ${acidLv} · 炮台 ${towerCount}` : '宿舍已沦陷',
        );
      }
      if (row._lamp) row._lamp.classList.toggle('is-lit', alive);
      if (row._relicBtn) {
        const cost = { reagent: relicCost(fresh) };
        const reason = disabledReasonForResource(s, cost);
        row._relicBtn.setAttribute('data-clean-tip', '回收遗物：获得随机奖励');
        setDisabled(row._relicBtn, reason);
      }
    });
    if (list.length && refs.mateCount) {
      const aliveCount = list.filter((r) => r.alive).length;
      setText(refs.mateCount, `${aliveCount}/${list.length} 亮灯`);
    }
  }

  function paintEvents(s) {
    const events = (s.events || []).filter(Boolean);
    const key = events.map((evt) => evt.id).join('|');
    if (key === lastEventKey) return;
    lastEventKey = key;
    const ul = refs.eventList;
    if (!ul) return;
    ul.innerHTML = '';
    if (!events.length) {
      const li = document.createElement('li');
      li.className = 'event event--empty';
      li.innerHTML = '<span class="event__text">还没有值得记录的事。熄灯后，走廊会先发出声音。</span>';
      ul.appendChild(li);
    } else {
      events.slice(-12).reverse().forEach((evtToRender) => {
        const li = document.createElement('li');
        li.className = `event event--${esc(evtToRender.kind || 'info')}`;
        li.dataset.eventId = evtToRender.id;
        const at = Number.isFinite(Number(evtToRender.at)) ? Number(evtToRender.at) : 0;
        li.innerHTML = `
          <span class="event__time">${fmtDuration(at)}</span>
          <span class="event__ico">${icon(eventIcon(evtToRender.kind), '', 13)}</span>
          <span class="event__text">${esc(evtToRender.text || '')}</span>`;
        ul.appendChild(li);
      });
    }
    if (refs.eventCount) refs.eventCount.textContent = String(events.length);
  }

  function paintFacilities(s) {
    const vm = buildFacilityViewModel(s);
    const player = s.player || {};
    const { bed, door, shower } = vm;

    if (refs.bedLevel) setText(refs.bedLevel, String(bed.level));
    if (refs.bedRate) setText(refs.bedRate, `${fmtRate(bed.income)}/s`);
    const nextBedCostHtml = bed.cost ? costHtml(bed.cost) : '';
    if (refs.bedCost && nextBedCostHtml !== lastBedCostHtml) {
      lastBedCostHtml = nextBedCostHtml;
      refs.bedCost.innerHTML = nextBedCostHtml;
    }
    if (refs.bedNote) {
      if (bed.level >= bed.maxLevel) {
        setText(refs.bedNote, '已达最高等级');
      } else {
        setText(refs.bedNote, `下级 +${fmtNum(bed.nextIncome, 1)}/s${bed.gate ? ` · 需门 Lv.${bed.gate.doorLevel}` : ''}`);
      }
    }
    if (refs.bedBtn) {
      let reason = '';
      if (bed.level >= bed.maxLevel) reason = '冷凝床已达最高等级';
      else if (bed.gate && num(player.doorLevel, 1) < bed.gate.doorLevel) {
        reason = `冷凝床升级到 Lv.${bed.gate.bedLevel} 需要气密门先到 Lv.${bed.gate.doorLevel}`;
      } else {
        reason = disabledReasonForResource(s, bed.cost);
      }
      refs.bedBtn.setAttribute('data-clean-tip', '升级冷凝床：提高每秒梦能产出');
      setDisabled(refs.bedBtn, reason);
    }

    if (refs.doorLevel) setText(refs.doorLevel, String(door.level));
    if (refs.doorHpText) setText(refs.doorHpText, `${fmtInt(door.hp)} / ${fmtInt(door.maxHp)}`);
    if (refs.doorBar) {
      const fill = refs.doorBar.querySelector('.bar__fill');
      if (fill) fill.style.width = `${(door.pct * 100).toFixed(2)}%`;
      refs.doorBar.setAttribute('aria-valuenow', String(Math.round(door.pct * 100)));
      refs.doorBar.classList.toggle('is-low', door.pct <= 0.3);
    }

    const nextDoorUpCostHtml = door.upgradeCost ? costHtml(door.upgradeCost) : '';
    if (refs.doorUpCost && nextDoorUpCostHtml !== lastDoorUpCostHtml) {
      lastDoorUpCostHtml = nextDoorUpCostHtml;
      refs.doorUpCost.innerHTML = nextDoorUpCostHtml;
    }
    if (refs.doorUpBtn) {
      refs.doorUpBtn.setAttribute('data-clean-tip', '升级气密门：提高耐久上限');
      let reason = '';
      if (!door.upgradeCost) reason = '气密门已达最高等级';
      else if (door.locked) reason = '臭气锁修中：暂时无法升级或维修门';
      else reason = disabledReasonForResource(s, door.upgradeCost);
      setDisabled(refs.doorUpBtn, reason);
    }

    const nextRepairCostHtml = door.hp < door.maxHp ? costHtml({ dream: door.repairCost }) : '';
    if (refs.repairCost && nextRepairCostHtml !== lastRepairCostHtml) {
      lastRepairCostHtml = nextRepairCostHtml;
      refs.repairCost.innerHTML = nextRepairCostHtml;
    }
    if (refs.repairBtn) {
      refs.repairBtn.setAttribute('data-clean-tip', `维修气密门：按缺失耐久计费，至少 ${CONFIG.repair.minCost} 梦能`);
      let reason = '';
      if (door.hp >= door.maxHp) reason = '气密门耐久完好，无需维修';
      else if (door.locked) reason = '臭气锁修中：暂时无法维修';
      else reason = disabledReasonForResource(s, { dream: door.repairCost });
      setDisabled(refs.repairBtn, reason);
    }
    if (refs.doorNote) {
      const combatPct = fmtNum(getDoorRegenPct(door.level, false) * 100, 1);
      const idlePct = fmtNum(getDoorRegenPct(door.level, true) * 100, 1);
      const note = door.locked
        ? '臭气弥漫：门体与自动回血锁定'
        : (door.hp < door.maxHp
          ? `维修需 ${door.repairCost} 梦能 · 自愈 ${combatPct}%/s（脱战 ${idlePct}%/s）`
          : `密封完整 · 战时自愈 ${combatPct}%/s`);
      setText(refs.doorNote, note);
    }

    if (refs.showerCd) setText(refs.showerCd, shower.ready ? '就绪' : `${Math.ceil(shower.cooldown)}s`);
    if (refs.showerBar) {
      const readyPct = shower.ready ? 1 : clamp(1 - shower.cooldown / shower.maxCooldown);
      const fill = refs.showerBar.querySelector('.bar__fill');
      if (fill) fill.style.width = `${(readyPct * 100).toFixed(1)}%`;
    }
    if (refs.showerCard) refs.showerCard.classList.toggle('is-ready', shower.ready);
    if (refs.showerBtn) {
      refs.showerBtn.setAttribute('data-clean-tip', `应急喷淋：恢复 ${fmtPct(shower.healPct)} 门体耐久并净化 ${shower.purifySeconds}s`);
      let reason = '';
      if (!shower.ready) reason = `应急喷淋冷却中：还需 ${Math.ceil(shower.cooldown)} 秒`;
      else if (door.hp >= door.maxHp) reason = '气密门耐久完好，无需喷淋';
      setDisabled(refs.showerBtn, reason);
    }

    if (refs.facMeta) {
      setText(refs.facMeta, `${vm.roomNumber}室 · 梦${fmtRate(totalDreamIncome(s))} 剂${fmtRate(reagentIncome(s))}`);
    }
  }

  function paintRadioStrip(s, stageInfo) {
    const strip = refs.radioStrip;
    if (!strip) return;
    const list = (s.roommates || []).filter(Boolean);
    const owner = list.find((mate) => mate.request && mate.alive !== false);
    const request = owner && owner.request;
    const remain = request ? Math.max(0, Math.ceil(num(request.expiresAt, 0) - num(s.now, 0))) : 0;
    if (!stageInfo.boarded || !isMobileUiMode(s) || !request || remain <= 0) {
      if (!strip.hidden) strip.hidden = true;
      if (lastRadioStripKey) {
        lastRadioStripKey = '';
        radioStripRefs = null;
        strip.innerHTML = '';
      }
      return;
    }
    const key = `${owner.id}|${request.id || request.title}`;
    if (key !== lastRadioStripKey || !radioStripRefs) {
      lastRadioStripKey = key;
      strip.style.setProperty('--radio-accent', owner.color || '#ffc75a');
      strip.innerHTML = `
        <span class="hud-radio-strip__ico">${icon('radio', '', 15)}</span>
        <span class="hud-radio-strip__text"><b>${esc(owner.name || '舍友')} 求援</b><small><span data-rs-cost></span> · <span data-rs-secs></span></small></span>
        <div class="hud-radio-strip__actions">
          <button type="button" class="btn btn--primary btn--xs" data-act="hud.supportRequest">支援</button>
          <button type="button" class="btn btn--quiet btn--xs" data-act="hud.ignoreRequest">忽略</button>
        </div>`;
      radioStripRefs = {
        costEl: strip.querySelector('[data-rs-cost]'),
        secsEl: strip.querySelector('[data-rs-secs]'),
        supportBtn: strip.querySelector('[data-act="hud.supportRequest"]'),
        lastCostHtml: '',
      };
    }
    strip.hidden = false;
    const reason = disabledReasonForResource(s, request.cost || {});
    const nextCostHtml = costHtml(request.cost || {});
    if (radioStripRefs.costEl && radioStripRefs.lastCostHtml !== nextCostHtml) {
      radioStripRefs.lastCostHtml = nextCostHtml;
      radioStripRefs.costEl.innerHTML = nextCostHtml;
    }
    if (radioStripRefs.secsEl) setText(radioStripRefs.secsEl, `${remain}s`);
    if (radioStripRefs.supportBtn) setDisabled(radioStripRefs.supportBtn, reason);
  }

  function paintQuickSheet(s, stageInfo) {
    const sheet = refs.quickSheet;
    if (!sheet) return;
    const target = stageInfo.boarded && s?.ui ? s.ui.quickTarget : null;
    if (target !== 'bed' && target !== 'door') {
      if (!sheet.hidden) sheet.hidden = true;
      if (lastQuickSheetKey) {
        lastQuickSheetKey = '';
        quickSheetRefs = null;
        sheet.innerHTML = '';
      }
      return;
    }
    sheet.hidden = false;
    const vm = buildFacilityViewModel(s);
    const player = s.player || {};
    const { bed, door, shower } = vm;
    const blindInfo = getBlindBoxUiInfo(s);
    if (target === 'bed') {
      const gateBlocked = Boolean(bed.gate && num(player.doorLevel, 1) < bed.gate.doorLevel);
      const bedReason = bed.level >= bed.maxLevel
        ? '冷凝床已达最高等级'
        : (gateBlocked ? `需要先将气密门升至 Lv.${bed.gate.doorLevel}` : disabledReasonForResource(s, bed.cost));
      const doorReason = !door.upgradeCost
        ? '气密门已满级'
        : (door.locked ? '臭气锁修中' : disabledReasonForResource(s, door.upgradeCost));
      const structKey = `bed|${gateBlocked ? 1 : 0}`;
      if (structKey !== lastQuickSheetKey || !quickSheetRefs || quickSheetRefs.target !== 'bed') {
        lastQuickSheetKey = structKey;
        sheet.innerHTML = `
          <div class="mobile-sheet__head">
            <div class="mobile-sheet__heading">
              <span class="mobile-sheet__ico">${icon('bed', '', 17)}</span>
              <div class="mobile-sheet__titles">
                <b data-qs-title></b>
                <small data-qs-sub></small>
              </div>
            </div>
            <button type="button" class="iconbtn mobile-sheet__close" data-act="hud.closeQuickTarget" aria-label="关闭床位菜单">${icon('close', '', 18)}</button>
          </div>
          <div class="mobile-sheet__stats">
            <span>当前盲盒基准价 <b data-qs-box></b> 梦能</span>
            <span data-qs-gate hidden>下阶门槛 <b data-qs-gate-lv></b></span>
          </div>
          <div class="mobile-sheet__actions">
            ${gateBlocked ? `
              <button type="button" class="btn btn--ghost mobile-sheet__btn" data-act="hud.doorUpgrade">
                ${icon('door', 'btn__ico', 16)}<span class="btn__label" data-qs-door-label></span>
                <span class="btn__cost" data-qs-door-cost></span>
              </button>` : ''}
            <button type="button" class="btn btn--primary mobile-sheet__btn" data-act="hud.bedUpgrade">
              ${icon('upgrade', 'btn__ico', 16)}<span class="btn__label" data-qs-bed-label></span>
              <span class="btn__cost" data-qs-bed-cost></span>
            </button>
          </div>`;
        quickSheetRefs = {
          target: 'bed',
          titleEl: sheet.querySelector('[data-qs-title]'),
          subEl: sheet.querySelector('[data-qs-sub]'),
          boxEl: sheet.querySelector('[data-qs-box]'),
          gateEl: sheet.querySelector('[data-qs-gate]'),
          gateLvEl: sheet.querySelector('[data-qs-gate-lv]'),
          doorBtn: sheet.querySelector('[data-act="hud.doorUpgrade"]'),
          doorLabelEl: sheet.querySelector('[data-qs-door-label]'),
          doorCostEl: sheet.querySelector('[data-qs-door-cost]'),
          bedBtn: sheet.querySelector('[data-act="hud.bedUpgrade"]'),
          bedLabelEl: sheet.querySelector('[data-qs-bed-label]'),
          bedCostEl: sheet.querySelector('[data-qs-bed-cost]'),
          lastDoorCostHtml: '',
          lastBedCostHtml: '',
        };
      }
      setText(quickSheetRefs.titleEl, `冷凝床 · Lv.${bed.level} / ${bed.maxLevel}`);
      setText(quickSheetRefs.subEl, `当前产出 ${fmtRate(bed.income)}/s${bed.level < bed.maxLevel ? ` · 下级 ${fmtRate(bed.nextIncome)}/s` : ' · 已满级'}`);
      setText(quickSheetRefs.boxEl, fmtInt(blindInfo.regularCost.dream));
      if (quickSheetRefs.gateEl) {
        quickSheetRefs.gateEl.hidden = !bed.gate;
        if (bed.gate && quickSheetRefs.gateLvEl) {
          setText(quickSheetRefs.gateLvEl, `需气密门 Lv.${bed.gate.doorLevel}`);
        }
      }
      if (quickSheetRefs.doorBtn) {
        setText(quickSheetRefs.doorLabelEl, door.upgradeCost ? `先升气密门 Lv.${door.level + 1}` : '气密门已满级');
        const nextDoorCostHtml = door.upgradeCost ? costHtml(door.upgradeCost) : '';
        if (quickSheetRefs.doorCostEl && quickSheetRefs.lastDoorCostHtml !== nextDoorCostHtml) {
          quickSheetRefs.lastDoorCostHtml = nextDoorCostHtml;
          quickSheetRefs.doorCostEl.innerHTML = nextDoorCostHtml;
        }
        setDisabled(quickSheetRefs.doorBtn, doorReason);
      }
      if (quickSheetRefs.bedBtn) {
        setText(quickSheetRefs.bedLabelEl, bed.level >= bed.maxLevel ? '已达最高级' : `升级冷凝床 Lv.${bed.level + 1}`);
        const nextBedCostHtml = bed.cost ? costHtml(bed.cost) : '';
        if (quickSheetRefs.bedCostEl && quickSheetRefs.lastBedCostHtml !== nextBedCostHtml) {
          quickSheetRefs.lastBedCostHtml = nextBedCostHtml;
          quickSheetRefs.bedCostEl.innerHTML = nextBedCostHtml;
        }
        setDisabled(quickSheetRefs.bedBtn, bedReason);
      }
      return;
    }

    const upReason = !door.upgradeCost
      ? '气密门已达最高等级'
      : (door.locked ? '臭气锁修中：暂不可升级' : disabledReasonForResource(s, door.upgradeCost));
    const repReason = door.hp >= door.maxHp
      ? '气密门耐久已满'
      : (door.locked ? '臭气锁修中：暂不可维修' : disabledReasonForResource(s, { dream: door.repairCost }));
    const shwReason = !shower.ready
      ? `喷淋冷却中（还剩 ${Math.ceil(shower.cooldown)} 秒）`
      : (door.hp >= door.maxHp ? '气密门耐久完好，无需喷淋' : '');
    if (lastQuickSheetKey !== 'door' || !quickSheetRefs || quickSheetRefs.target !== 'door') {
      lastQuickSheetKey = 'door';
      sheet.innerHTML = `
        <div class="mobile-sheet__head">
          <div class="mobile-sheet__heading">
            <span class="mobile-sheet__ico">${icon('door', '', 17)}</span>
            <div class="mobile-sheet__titles">
              <b data-qs-title></b>
              <small data-qs-sub></small>
            </div>
          </div>
          <button type="button" class="iconbtn mobile-sheet__close" data-act="hud.closeQuickTarget" aria-label="关闭房门菜单">${icon('close', '', 18)}</button>
        </div>
        <div class="mobile-sheet__hp">
          <span class="bar bar--hp" data-qs-hp-bar><i class="bar__fill" data-qs-hp-fill style="--v:100%"></i></span>
          <b data-qs-hp-pct>100%</b>
        </div>
        <div class="mobile-sheet__actions mobile-sheet__actions--grid">
          <button type="button" class="btn btn--primary mobile-sheet__btn" data-act="hud.doorUpgrade">
            ${icon('upgrade', 'btn__ico', 15)}<span class="btn__label" data-qs-up-label></span>
            <span class="btn__cost" data-qs-up-cost></span>
          </button>
          <button type="button" class="btn btn--study mobile-sheet__btn" data-act="hud.repair">
            ${icon('wrench', 'btn__ico', 15)}<span class="btn__label">维修</span>
            <span class="btn__cost" data-qs-rep-cost></span>
          </button>
          <button type="button" class="btn btn--cold mobile-sheet__btn" data-act="hud.shower">
            ${icon('shower', 'btn__ico', 15)}<span class="btn__label" data-qs-shw-label></span>
          </button>
        </div>`;
      quickSheetRefs = {
        target: 'door',
        titleEl: sheet.querySelector('[data-qs-title]'),
        subEl: sheet.querySelector('[data-qs-sub]'),
        hpBarEl: sheet.querySelector('[data-qs-hp-bar]'),
        hpFillEl: sheet.querySelector('[data-qs-hp-fill]'),
        hpPctEl: sheet.querySelector('[data-qs-hp-pct]'),
        upBtn: sheet.querySelector('[data-act="hud.doorUpgrade"]'),
        upLabelEl: sheet.querySelector('[data-qs-up-label]'),
        upCostEl: sheet.querySelector('[data-qs-up-cost]'),
        repBtn: sheet.querySelector('[data-act="hud.repair"]'),
        repCostEl: sheet.querySelector('[data-qs-rep-cost]'),
        shwBtn: sheet.querySelector('[data-act="hud.shower"]'),
        shwLabelEl: sheet.querySelector('[data-qs-shw-label]'),
        lastUpCostHtml: '',
        lastRepCostHtml: '',
      };
    }
    const quickCombatPct = fmtNum(getDoorRegenPct(door.level, false) * 100, 1);
    setText(quickSheetRefs.titleEl, `气密门 · Lv.${door.level} / ${door.maxLevel}`);
    setText(quickSheetRefs.subEl, door.locked ? '臭气锁修中，暂无法升级/维修' : `耐久 ${fmtInt(door.hp)} / ${fmtInt(door.maxHp)} · 自愈 ${quickCombatPct}%/s`);
    if (quickSheetRefs.hpBarEl) quickSheetRefs.hpBarEl.classList.toggle('is-low', door.pct <= 0.3);
    if (quickSheetRefs.hpFillEl) quickSheetRefs.hpFillEl.style.setProperty('--v', `${(door.pct * 100).toFixed(1)}%`);
    setText(quickSheetRefs.hpPctEl, `${Math.round(door.pct * 100)}%`);
    if (quickSheetRefs.upBtn) {
      setText(quickSheetRefs.upLabelEl, door.upgradeCost ? `升级 Lv.${door.level + 1}` : '已满级');
      const nextUpCostHtml = door.upgradeCost ? costHtml(door.upgradeCost) : '';
      if (quickSheetRefs.upCostEl && quickSheetRefs.lastUpCostHtml !== nextUpCostHtml) {
        quickSheetRefs.lastUpCostHtml = nextUpCostHtml;
        quickSheetRefs.upCostEl.innerHTML = nextUpCostHtml;
      }
      setDisabled(quickSheetRefs.upBtn, upReason);
    }
    if (quickSheetRefs.repBtn) {
      const nextRepCostHtml = door.hp < door.maxHp ? costHtml({ dream: door.repairCost }) : '';
      if (quickSheetRefs.repCostEl && quickSheetRefs.lastRepCostHtml !== nextRepCostHtml) {
        quickSheetRefs.lastRepCostHtml = nextRepCostHtml;
        quickSheetRefs.repCostEl.innerHTML = nextRepCostHtml;
      }
      setDisabled(quickSheetRefs.repBtn, repReason);
    }
    if (quickSheetRefs.shwBtn) {
      setText(quickSheetRefs.shwLabelEl, shower.ready ? '应急喷淋' : `冷却 ${Math.ceil(shower.cooldown)}s`);
      setDisabled(quickSheetRefs.shwBtn, shwReason);
    }
  }

  function paintNmDetailSheet(s) {
    const sheet = refs.nmDetailSheet;
    if (!sheet) return;
    const nm = selectedNmId
      ? (s.activeNightmares || []).find((n) => n && n.id === selectedNmId && n.state !== 'dead' && num(n.hp, 1) > 0)
      : null;
    if (!nm) {
      selectedNmId = null;
      if (!sheet.hidden) sheet.hidden = true;
      if (lastNmDetailKey) {
        lastNmDetailKey = '';
        nmDetailRefs = null;
        sheet.innerHTML = '';
      }
      return;
    }
    sheet.hidden = false;
    const def = getNightmare(nm.type);
    const key = `${nm.id}|${nm.level}|${nm.secondary ? 1 : 0}`;
    if (key !== lastNmDetailKey || !nmDetailRefs) {
      lastNmDetailKey = key;
      const skillsHtml = (def.skills || []).map((sk) => {
        const lit = num(nm.level, 1) >= sk.level;
        return `<li class="nm-detail__sk${lit ? ' is-lit' : ''}"><span>Lv.${sk.level}</span><b>${esc(sk.name)}</b><small>${esc(sk.desc)}</small></li>`;
      }).join('');
      sheet.innerHTML = `
        <div class="mobile-sheet__head">
          <div class="mobile-sheet__heading">
            <span class="mobile-sheet__ico" style="color:${esc(def.accent)}">${nightmarePortrait(def.id, '', 20)}</span>
            <div class="mobile-sheet__titles">
              <b>${esc(def.name)} · Lv.${num(nm.level, 1)}${nm.secondary ? '（增援）' : ''}</b>
              <small data-nm-detail-sub></small>
            </div>
          </div>
          <div class="mbuild-sheet__head-actions">
            <button type="button" class="btn btn--quiet btn--xs" data-act="hud.focusNm">${icon('target', 'btn__ico', 13)}<span class="btn__label">追踪</span></button>
            <button type="button" class="iconbtn mobile-sheet__close" data-act="hud.closeNmDetail" aria-label="关闭梦魇详情">${icon('close', '', 18)}</button>
          </div>
        </div>
        <div class="nm-detail__tags">${weaknessTags(def)}</div>
        <ul class="nm-detail__skills">${skillsHtml}</ul>`;
      nmDetailRefs = { subEl: sheet.querySelector('[data-nm-detail-sub]') };
    }
    if (nmDetailRefs?.subEl) {
      setText(nmDetailRefs.subEl, `生命 ${fmtInt(Math.max(0, num(nm.hp)))} / ${fmtInt(Math.max(1, num(nm.maxHp, 1)))} · ${def.mechanic}`);
    }
  }

  function paintRadarSheet(s) {
    const sheet = refs.radarSheet;
    if (!sheet) return;
    const open = Boolean(s?.ui?.radarOpen);
    if (!open) {
      if (!sheet.hidden) sheet.hidden = true;
      if (lastRadarKey) {
        lastRadarKey = '';
        radarRefs = null;
        sheet.innerHTML = '';
      }
      return;
    }
    sheet.hidden = false;
    const rooms = s.rooms || {};
    const nmList = (s.activeNightmares || []).filter((n) => n && n.state !== 'dead' && num(n.hp, 1) > 0 && n.pos);
    const w = FLOORPLAN.width || 84;
    const h = FLOORPLAN.height || 58;
    if (lastRadarKey !== 'radar-v2' || !radarRefs) {
      lastRadarKey = 'radar-v2';
      const roomRects = ROOMS.map((room) => {
        const isOuterNested = room.nestedKind === 'alcove_outer' || room.nestedKind === 'door_outer';
        const isInnerNested = room.nestedKind === 'alcove_inner' || room.nestedKind === 'door_inner';
        const cx = isOuterNested && room.bed
          ? room.origin.x + room.bed.x + room.bed.w * 0.5
          : room.origin.x + room.w * 0.5 - 0.5;
        const cy = isOuterNested && room.bed
          ? room.origin.y + room.bed.y + room.bed.h * 0.5
          : room.origin.y + room.h * 0.5 - 0.5;
        const baseMask = isInnerNested
          ? `<rect x="${room.origin.x - 0.5}" y="${room.origin.y - 0.5}" width="${room.w}" height="${room.h}" rx="0.5" fill="rgba(16,17,22,0.92)" />`
          : '';
        return `
          <g class="radar-room" data-radar-world="${cx.toFixed(1)},${cy.toFixed(1)}">
            ${baseMask}
            <rect data-radar-room-rect="${esc(room.id)}" x="${room.origin.x - 0.5}" y="${room.origin.y - 0.5}" width="${room.w}" height="${room.h}" rx="0.6" fill="rgba(169,169,175,0.12)" stroke="#6C6C73" stroke-width="0.45" />
            <text x="${cx}" y="${cy + 0.7}" text-anchor="middle" font-size="2.1" fill="#E9E9EC" font-weight="700">${esc(room.number)}</text>
          </g>`;
      }).join('');
      const healNodesSvg = (FLOORPLAN.healNodes || []).map((node) => `
        <g class="radar-room" data-radar-world="${node.x},${node.y}">
          <circle cx="${node.x}" cy="${node.y}" r="1.5" fill="rgba(220,56,64,0.28)" stroke="#ff5a52" stroke-width="0.4" />
          <path d="M${node.x - 0.7} ${node.y}h1.4M${node.x} ${node.y - 0.7}v1.4" stroke="#ffd4d0" stroke-width="0.38" />
        </g>`).join('');
      const stairs = FLOORPLAN.stairs;
      const stairsSvg = stairs ? `
        <g class="radar-room" data-radar-world="${(stairs.x + stairs.w * 0.5).toFixed(1)},${(stairs.y + stairs.h * 0.5).toFixed(1)}">
          <rect x="${stairs.x - 0.5}" y="${stairs.y - 0.5}" width="${stairs.w}" height="${stairs.h}" fill="rgba(27,27,29,0.92)" stroke="#A9A9AF" stroke-width="0.4" />
          <text x="${stairs.x + stairs.w * 0.5 - 0.5}" y="${stairs.y + stairs.h * 0.5 + 0.5}" text-anchor="middle" font-size="2.0" fill="#A9A9AF">楼梯</text>
        </g>` : '';
      sheet.innerHTML = `
        <div class="mobile-sheet__head">
          <div class="mobile-sheet__heading">
            <span class="mobile-sheet__ico">${icon('target', '', 17)}</span>
            <div class="mobile-sheet__titles">
              <b>楼层雷达 · 点击房间跳转视角</b>
              <small>红十字为四向回血点 · 红点为活跃梦魇 · 金色为本房</small>
            </div>
          </div>
          <button type="button" class="iconbtn mobile-sheet__close" data-act="hud.closeRadar" aria-label="关闭雷达">${icon('close', '', 18)}</button>
        </div>
        <div class="radar-svg-wrap">
          <svg class="radar-svg" viewBox="-0.5 -0.5 ${w} ${h}" role="img" aria-label="楼层平面雷达">${stairsSvg}${healNodesSvg}${roomRects}<g data-radar-dyn></g></svg>
        </div>
        <div class="radar-foot">
          <button type="button" class="btn btn--primary btn--sm" data-act="hud.focusHome">${icon('home', 'btn__ico', 14)}<span class="btn__label">回到本房</span></button>
          <button type="button" class="btn btn--quiet btn--sm" data-act="hud.radarOverview">${icon('expand', 'btn__ico', 14)}<span class="btn__label">全局视角</span></button>
        </div>`;
      const roomRectMap = new Map();
      ROOMS.forEach((room) => {
        const rectNode = sheet.querySelector(`[data-radar-room-rect="${room.id}"]`);
        if (rectNode) roomRectMap.set(room.id, rectNode);
      });
      radarRefs = {
        roomRectMap,
        dynEl: sheet.querySelector('[data-radar-dyn]'),
        lastRoomStyle: new Map(),
        lastDynSig: '',
        nmDots: new Map(),
        playerDot: null,
      };
    }

    ROOMS.forEach((room) => {
      const rectNode = radarRefs.roomRectMap.get(room.id);
      if (!rectNode) return;
      const rs = rooms[room.id];
      const isPlayer = rs?.ownerType === 'player' || (s.player?.inBed && s.player.roomId === room.id);
      const isBreached = Boolean(rs?.breached);
      const mate = !isPlayer && rs?.ownerType === 'roommate'
        ? (s.roommates || []).find((rm) => rm && rm.id === rs.ownerId)
        : null;
      const stroke = isBreached ? '#FF5A52' : (isPlayer ? '#E3FF1F' : (mate?.color || '#6C6C73'));
      const fill = isBreached ? 'rgba(255,90,82,0.22)' : (isPlayer ? 'rgba(227,255,31,0.22)' : (mate ? 'rgba(94,242,214,0.16)' : 'rgba(169,169,175,0.12)'));
      const styleSig = `${fill}|${stroke}`;
      if (radarRefs.lastRoomStyle.get(room.id) !== styleSig) {
        radarRefs.lastRoomStyle.set(room.id, styleSig);
        rectNode.setAttribute('fill', fill);
        rectNode.setAttribute('stroke', stroke);
      }
    });

    const dynEl = radarRefs.dynEl;
    if (dynEl) {
      const doc = sheet.ownerDocument;
      const dynSig = `${nmList.map((n) => n.id).join(',')}|${s.player?.pos ? 1 : 0}`;
      if (dynSig !== radarRefs.lastDynSig) {
        radarRefs.lastDynSig = dynSig;
        radarRefs.nmDots.clear();
        radarRefs.playerDot = null;
        dynEl.textContent = '';
        if (doc?.createElementNS) {
          nmList.forEach((n) => {
            const c = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
            c.setAttribute('r', '1.4');
            c.setAttribute('fill', '#ff5a52');
            c.setAttribute('stroke', '#140709');
            c.setAttribute('stroke-width', '0.35');
            dynEl.appendChild(c);
            radarRefs.nmDots.set(n.id, c);
          });
          if (s.player?.pos) {
            const p = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
            p.setAttribute('r', '1.3');
            p.setAttribute('fill', '#E3FF1F');
            p.setAttribute('stroke', '#0C0C0D');
            p.setAttribute('stroke-width', '0.35');
            dynEl.appendChild(p);
            radarRefs.playerDot = p;
          }
        }
      }
      nmList.forEach((n) => {
        const c = radarRefs.nmDots.get(n.id);
        if (!c) return;
        c.setAttribute('cx', n.pos.x.toFixed(2));
        c.setAttribute('cy', n.pos.y.toFixed(2));
        c.setAttribute('data-radar-world', `${n.pos.x.toFixed(1)},${n.pos.y.toFixed(1)}`);
      });
      if (radarRefs.playerDot && s.player?.pos) {
        radarRefs.playerDot.setAttribute('cx', s.player.pos.x.toFixed(2));
        radarRefs.playerDot.setAttribute('cy', s.player.pos.y.toFixed(2));
      }
    }
  }

  function paintMobileBar(s, stageInfo) {
    const bar = refs.mobileBar;
    if (!bar) return;
    const sheetActive = mobileBuildSheet.isOpen()
      || Boolean(s?.ui?.pendingTile)
      || Boolean(s?.ui?.quickTarget)
      || Boolean(s?.ui?.selectedBuildingId)
      || Boolean(s?.ui?.radarOpen)
      || Boolean(selectedNmId);
    const show = Boolean(stageInfo.boarded && isMobileUiMode(s) && !sheetActive);
    bar.hidden = !show;
    if (!show) return;

    const vm = buildFacilityViewModel(s);
    const { bed, door } = vm;
    const box = getBlindBoxUiInfo(s);
    if (refs.mobileBuildBtn) {
      refs.mobileBuildBtn.classList.toggle('is-arming', Boolean(s?.ui?.buildMode));
    }
    if (refs.mobileBoxMeta) {
      const text = box.freeCharges > 0
        ? `免费×${box.freeCharges}`
        : (box.cooldown > 0.05 ? `${Math.ceil(box.cooldown)}s` : `${fmtInt(box.cost.dream)}`);
      setText(refs.mobileBoxMeta, text);
    }
    if (refs.mobileBoxBtn) {
      refs.mobileBoxBtn.classList.toggle('is-free', box.freeCharges > 0);
    }
    if (refs.mobileBedLabel) setText(refs.mobileBedLabel, `床 Lv.${bed.level}`);
    if (refs.mobileBedMeta) {
      const gateBlocked = Boolean(bed.gate && num(s.player?.doorLevel, 1) < bed.gate.doorLevel);
      const canUp = bed.cost && !gateBlocked && !disabledReasonForResource(s, bed.cost);
      setText(refs.mobileBedMeta, bed.level >= bed.maxLevel ? '满级' : (gateBlocked ? `需门${bed.gate.doorLevel}` : (canUp ? '可升级' : `${fmtInt(bed.cost.dream)}`)));
      if (refs.mobileBedBtn) refs.mobileBedBtn.classList.toggle('is-ready', Boolean(canUp));
    }
    if (refs.mobileDoorLabel) setText(refs.mobileDoorLabel, `门 Lv.${door.level}`);
    if (refs.mobileDoorMeta) {
      setText(refs.mobileDoorMeta, `${Math.round(door.pct * 100)}%`);
      if (refs.mobileDoorBtn) refs.mobileDoorBtn.classList.toggle('is-danger', door.pct < 0.65 || door.locked);
    }
  }

  function paintReactions(s) {
    const active = (s.reactions || []).filter(Boolean);
    const activeIds = active.map((r) => r.id || r.name);
    const key = activeIds.join('|');
    if (key === lastReactionKey) return;
    lastReactionKey = key;
    const ul = refs.reactionList;
    if (!ul) return;
    const activeSet = new Set(activeIds);
    ul.innerHTML = REACTIONS.map((reaction) => {
      const on = activeSet.has(reaction.id) || activeSet.has(reaction.name);
      return `
        <li class="reaction${on ? ' is-active' : ''}" style="--reaction-accent:${esc(reaction.accent || '#ffc75a')}" data-tip="${esc(reaction.desc)}">
          <span class="reaction__ico">${icon(reaction.icon || 'spark', '', 14)}</span>
          <span class="reaction__main">
            <b>${esc(reaction.name)}</b>
            <small>${esc(reactionRequiresText(reaction))}</small>
          </span>
          <span class="reaction__state">${on ? icon('check', '', 12) + '激活' : '未构成'}</span>
        </li>`;
    }).join('');
    if (refs.reactionCount) setText(refs.reactionCount, `${activeIds.length} / ${REACTIONS.length}`);
  }

  function paintBanner(s, stageInfo) {
    const buildMode = stageInfo.boarded && s.ui ? s.ui.buildMode : null;
    const key = buildMode ? `${buildMode.type}:${buildMode.stage || ''}` : '';
    if (key !== lastBuildModeKey) {
      lastBuildModeKey = key;
      if (refs.banner) {
        if (!buildMode) {
          refs.banner.hidden = true;
        } else {
          refs.banner.hidden = false;
          let name = '装置';
          let iconName = 'grid';
          let accent = '#ffc75a';
          if (isSeriesTowerType(buildMode.type)) {
            const stage = getSeriesStage(buildMode.type, buildMode.stage || 1);
            name = stage.name;
            iconName = stage.icon || buildMode.type;
            accent = stage.accent;
          } else {
            const def = getBuildDef(buildMode.type);
            name = def ? def.name : buildMode.type;
            iconName = def ? def.icon : 'grid';
            accent = def ? def.accent : '#ffc75a';
          }
          refs.banner.style.setProperty('--banner-accent', accent);
          if (refs.bannerIcon) refs.bannerIcon.innerHTML = icon(iconName, '', 16);
          if (refs.bannerText) refs.bannerText.textContent = `建造模式 · ${name}`;
        }
      }
    } else if (refs.banner && refs.banner.hidden && buildMode) {
      refs.banner.hidden = false;
    } else if (refs.banner && !stageInfo.boarded) {
      refs.banner.hidden = true;
    }
  }

  function paintPrep(s, stageInfo) {
    const prep = stageInfo.boarded && s.phase === 'prep';
    const ribbon = refs.prepRibbon;
    if (!ribbon) return;
    if (!prep) { ribbon.hidden = true; return; }
    ribbon.hidden = false;
    const remain = num(s.prepRemaining, Math.max(0, CONFIG.prepDuration - num(s.nightElapsed, 0)));
    const total = Math.max(1, num(CONFIG.prepDuration, 30));
    const pct = clamp(remain / total);
    if (refs.prepBar) refs.prepBar.style.width = `${(pct * 100).toFixed(1)}%`;
    if (refs.prepLabel) setText(refs.prepLabel, `布防中 · 还剩 ${fmtSpan(remain)}`);
    if (refs.prepHint) {
      const spawnIn = Math.max(0, num(s.spawnAt, CONFIG.spawnDelay) - num(s.nightElapsed, 0));
      setText(refs.prepHint, `首魇将在 ${fmtSpan(spawnIn)}后苏醒`);
    }
  }

  function applyStageVisibility(stageInfo) {
    if (lastStage !== stageInfo.stage) {
      lastStage = stageInfo.stage;
      el.dataset.stage = stageInfo.stage;
      el.classList.toggle('hud--corridor', !stageInfo.boarded);
      el.classList.toggle('hud--defend', stageInfo.boarded);
      if (!stageInfo.boarded) {
        el.classList.remove('hud--left-open', 'hud--right-open');
        dock.closePopover();
      }
    }
    if (refs.dockSlot) refs.dockSlot.hidden = !stageInfo.showDock;
    if (refs.inspectorSlot) refs.inspectorSlot.hidden = !stageInfo.showInspector;
    if (refs.rightDrawerBtn) refs.rightDrawerBtn.hidden = !stageInfo.showFacilities;
    if (refs.leftDrawerBtn) refs.leftDrawerBtn.hidden = !stageInfo.boarded;
  }

  function update(nextState) {
    if (!nextState || typeof nextState !== 'object') return;
    state = nextState;
    const tapSeq = Number(state?.ui?.canvasTapSeq) || 0;
    if (tapSeq !== lastTapSeq) {
      lastTapSeq = tapSeq;
      mobileBuildSheet.closeArm();
      selectedNmId = null;
    }
    const stageInfo = deriveHudStage(state);
    applyStageVisibility(stageInfo);
    paintTop(state, stageInfo);
    paintDailyPlan(state);
    paintNightmares(state, stageInfo);
    paintCorridor(state, stageInfo);
    paintBanner(state, stageInfo);
    paintPrep(state, stageInfo);
    paintRadioStrip(state, stageInfo);

    const showJoy = Boolean(
      !stageInfo.boarded
      && !state.paused
      && state.phase !== 'victory'
      && state.phase !== 'defeat'
      && state.phase !== 'result'
      && isMobileUiMode(state),
    );
    if (refs.joystick) refs.joystick.hidden = !showJoy;
    if (!showJoy && joyPointerId !== null) resetJoystick();

    const mobileMode = syncBuildContract(state);
    if (stageInfo.boarded) {
      paintRoommates(state);
      paintRadio(state);
      paintEvents(state);
      paintFacilities(state);
      paintReactions(state);
      dock.update(state, { contractActive: !mobileMode });
      mobileBuildSheet.update(state, { contractActive: mobileMode });
      paintQuickSheet(state, stageInfo);
      paintNmDetailSheet(state);
      paintRadarSheet(state);
      paintMobileBar(state, stageInfo);
      inspector.update(state);
    } else {
      mobileBuildSheet.closeArm();
      selectedNmId = null;
      if (refs.quickSheet) refs.quickSheet.hidden = true;
      if (refs.nmDetailSheet) refs.nmDetailSheet.hidden = true;
      if (refs.radarSheet) refs.radarSheet.hidden = true;
      if (refs.mobileBar) refs.mobileBar.hidden = true;
    }

    if (lastPhase !== state.phase) {
      lastPhase = state.phase;
      el.dataset.phase = state.phase || '';
    }
    if (mobileHintDismissed && refs.mobileHint) {
      refs.mobileHint.hidden = true;
    }
  }

  function handleEscape() {
    if (!isPlayerBoarded(state)) {
      if (el.classList.contains('hud--left-open') || el.classList.contains('hud--right-open')) {
        el.classList.remove('hud--left-open', 'hud--right-open');
        return true;
      }
      return false;
    }
    if (state?.ui?.radarOpen) {
      call('toggleRadar', [false]);
      return true;
    }
    if (selectedNmId) {
      selectedNmId = null;
      update(state);
      return true;
    }
    if (state?.ui?.quickTarget) {
      call('inspectQuickTarget', [null]);
      return true;
    }
    if (state?.ui?.pendingTile) {
      call('clearSelection');
      return true;
    }
    if (mobileBuildSheet.closeArm()) return true;
    if (dock.handleEscape()) return true;
    if (dock.isPopoverOpen()) return true;
    if (state && state.ui && state.ui.buildMode) {
      call('cancelBuild');
      return true;
    }
    if (state && state.ui && state.ui.selectedBuildingId) {
      call('selectBuilding', [null]);
      return true;
    }
    if (el.classList.contains('hud--left-open') || el.classList.contains('hud--right-open')) {
      el.classList.remove('hud--left-open', 'hud--right-open');
      return true;
    }
    return false;
  }

  function handleHotkey(key) {
    if (!isPlayerBoarded(state)) return false;
    return dock.handleHotkey(key);
  }

  function destroy() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('blur', onJoyWindowBlur);
      window.removeEventListener('resize', onViewportResize);
    }
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onJoyVisChange);
    dock.destroy();
  }

  return { el, update, handleEscape, handleHotkey, destroy };
}

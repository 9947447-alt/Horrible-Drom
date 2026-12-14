import * as engine from '../game/index.js';
import { createRenderer } from '../render/index.js';
import { createUI } from '../ui/index.js';
import { createAudio } from '../core/audio.js';
import {
  loadSave, saveSave, recordRun, mergeAchievements, recordDaily,
} from '../core/storage.js';
import {
  NIGHTMARES, DIFFICULTIES, CONFIG, TUTORIAL_RUN_CONFIG, ROOMS, FLOORPLAN,
  getRoom, getRoomFloorMeta, isBuildableTile, isNearRoomBed, getDailyPlan,
  getBuildCost, getBedUpgradeCost, getDoorUpgradeCost, getUpgradeCost,
} from '../content/index.js';
import { disabledReasonForResource } from '../ui/kit.js';
import { createTutorialMachine, TUTORIAL_STATUS } from '../tutorial/state.js';
import { GUIDED_TUTORIAL_STEPS } from '../tutorial/steps.js';
import { createTutorialTriggerBridge } from '../tutorial/triggers.js';

const DRAG_THRESHOLD_MOUSE = 6;
const DRAG_THRESHOLD_TOUCH = 16;
const PINCH_COOLDOWN_MS = 120;
const STALE_POINTER_MS = 15000;
const GHOST_CLICK_WINDOW_MS = 450;
const GHOST_CLICK_RADIUS_PX = 36;

function nowMs() {
  return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
}

function isEndedPhase(phase) {
  return phase === 'victory' || phase === 'defeat' || phase === 'result';
}

function isTypingTarget(target) {
  if (!target) return false;
  const tag = target.tagName ? target.tagName.toUpperCase() : '';
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target.isContentEditable);
}

function directionForKeyEvent(event) {
  const code = event.code;
  const key = event.key;
  if (code === 'KeyW' || key === 'w' || key === 'W' || code === 'ArrowUp' || key === 'ArrowUp') return 'up';
  if (code === 'KeyS' || key === 's' || key === 'S' || code === 'ArrowDown' || key === 'ArrowDown') return 'down';
  if (code === 'KeyA' || key === 'a' || key === 'A' || code === 'ArrowLeft' || key === 'ArrowLeft') return 'left';
  if (code === 'KeyD' || key === 'd' || key === 'D' || code === 'ArrowRight' || key === 'ArrowRight') return 'right';
  return null;
}

function randomIndex(length) {
  if (length <= 1) return 0;
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    const limit = Math.floor(0x100000000 / length) * length;
    let value = 0;
    do {
      cryptoObj.getRandomValues(buf);
      value = buf[0];
    } while (value >= limit);
    return value % length;
  }
  return Math.floor(Math.random() * length);
}

export function pickNightmarePreview(difficulty) {
  const pool = NIGHTMARES.slice();
  const main = pool.splice(randomIndex(pool.length), 1)[0];
  let secondary = null;
  if (DIFFICULTIES[difficulty]?.secondary && pool.length) {
    secondary = pool[randomIndex(pool.length)];
  }
  return { mainId: main.id, secondaryId: secondary?.id || null };
}

export function resolveRunPreview(currentPreview, difficulty, options = {}) {
  if (options.keepPreview && currentPreview?.mainId) {
    return currentPreview;
  }
  return pickNightmarePreview(difficulty);
}

function makeMetaState(screen, difficulty, settings, records, preview, tutorial = null) {
  return {
    version: 1,
    screen,
    phase: 'prep',
    paused: false,
    difficulty,
    seed: 0,
    roomId: null,
    now: 0,
    prepRemaining: 0,
    nightElapsed: 0,
    clock: 0,
    dawnAt: null,
    spawnAt: 0,
    player: {
      roomId: null,
      dream: 0,
      reagent: 0,
      bedLevel: 1,
      doorLevel: 1,
      doorHp: 0,
      doorMaxHp: 0,
      showerReadyAt: 0,
      threat: 0,
    },
    acidUnlocked: 1,
    oxidUnlocked: 1,
    chelateUnlocked: 1,
    alkaliUnlocked: 1,
    buildings: [],
    reactions: [],
    activeNightmares: [],
    minions: [],
    roommates: [],
    pressure: { level: 1, xp: 0, nextLevelXp: 0 },
    events: [],
    fx: [],
    ui: { buildMode: null, selectedBuildingId: null, hoverTile: null },
    stats: {
      dreamEarned: 0, reagentEarned: 0, damageDealt: 0, kills: 0,
      builds: 0, reactions: 0, repairs: 0, roommateSupports: 0, relics: 0,
    },
    result: null,
    mode: 'classic',
    daily: null,
    newAchievements: [],
    settings,
    records,
    tutorial,
    nightmarePreview: preview,
  };
}

function evaluateAchievements(state) {
  const ids = [];
  const result = state.result || {};
  const win = result.outcome === 'victory';
  if (win) ids.push('first_dawn');
  if (win && state.difficulty === 'nightmare') ids.push('nightmare_clear');
  if (win && state.difficulty === 'abyss') ids.push('abyss_clear');
  if (win) ids.push('night_banisher');
  if (win && Number(state.stats?.repairs) === 0) ids.push('no_repair');
  if (win && Number(state.stats?.reactions) >= 6) ids.push('reaction_six');
  if (Number(state.stats?.roommateSupports) >= 3) ids.push('roommate_savior');
  if (Number(state.stats?.relics) >= 2) ids.push('relic_hunter');
  if (win && Number(state.pressure?.level) >= 14) ids.push('pressure_14');
  if (win && state.mode === 'daily') ids.push('daily_clear');
  return ids;
}

function makeSeed() {
  try {
    const data = new Uint32Array(1);
    crypto.getRandomValues(data);
    return data[0] || Date.now() % 2147483647;
  } catch {
    return (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0;
  }
}

export function createController(canvas, uiRoot) {
  const save = loadSave();
  const settings = save.settings;
  let records = save.records;
  let tutorial = save.tutorial;
  let difficulty = 'normal';
  let preview = pickNightmarePreview(difficulty);
  let dailyPlan = null;
  let state = makeMetaState('menu', difficulty, settings, records, preview, tutorial);
  let pausedByUI = false;
  let lastFrame = nowMs();
  let rafId = 0;
  let lastUiError = '';
  let lastRenderError = '';
  let lastEventSeen = new Set();
  let resultHandled = false;
  let lastDangerUpdate = 0;

  const heldKeys = new Set();
  const activePointers = new Map();
  let dragState = null;
  let pinchState = null;
  let gestureZoomed = false;
  let lastPinchEndAt = 0;
  let lastCanvasTouchTap = null;

  const audio = createAudio(settings);
  const renderer = createRenderer(canvas);
  const guideMachine = createTutorialMachine({ steps: GUIDED_TUTORIAL_STEPS, initial: tutorial });
  const guideBridge = createTutorialTriggerBridge({
    machine: guideMachine,
    resolveResourceReason: disabledReasonForResource,
  });

  function persistTutorialGuide() {
    const snapData = guideMachine.toSaveData();
    const latest = loadSave();
    const base = latest.tutorial || tutorial || {};
    const mergedChapters = Array.from(new Set([
      ...(Array.isArray(base.chaptersRead) ? base.chaptersRead : []),
      ...(Array.isArray(snapData.chaptersRead) ? snapData.chaptersRead : []),
    ]));
    tutorial = {
      guide: { ...snapData.guide },
      hints: { ...(base.hints || {}), ...(snapData.hints || {}) },
      chaptersRead: mergedChapters,
    };
    if (state) state.tutorial = tutorial;
    saveSave({ settings, records, tutorial });
  }

  function notifyGuideAction(action) {
    if (!state) return;
    const res = guideBridge.onAction(action, state);
    if (res?.advanced || res?.persisted || res?.hintTriggered) persistTutorialGuide();
  }

  function syncGuideObservation(dtSec = 0) {
    if (!state) return;
    let needPersist = false;
    if (state.mode !== 'tutorial' && dtSec > 0) {
      const tickRes = guideBridge.tickHints(dtSec, { paused: Boolean(state.paused) });
      if (tickRes?.persisted) needPersist = true;
    }
    const res = guideBridge.observeState(state);
    if (res?.advanced || res?.persisted) needPersist = true;
    if (needPersist) persistTutorialGuide();
  }

  function resolveCanvasHighlightRect(regionId, curState) {
    if (!curState || curState.screen !== 'game') return null;
    const layout = renderer.getLayout?.(curState);
    if (!layout) return null;
    const cssW = layout.canvas?.cssW || 1280;
    const cssH = layout.canvas?.cssH || 720;

    const makeBoxFromWorld = (wx, wy, size = 76) => {
      const pt = layout.worldToScreen?.(wx, wy);
      if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return null;
      if (pt.x < -size || pt.y < -size || pt.x > cssW + size || pt.y > cssH + size) return null;
      const half = size * 0.5;
      const left = Math.max(8, Math.min(cssW - size - 8, pt.x - half));
      const top = Math.max(8, Math.min(cssH - size - 8, pt.y - half));
      return { left, top, width: size, height: size };
    };

    if (regionId === 'canvas:dorm-room') {
      if (curState.player?.inBed && curState.player.roomId) {
        const meta = getRoomFloorMeta(curState.player.roomId);
        if (meta?.bedCenterWorld) return makeBoxFromWorld(meta.bedCenterWorld.x, meta.bedCenterWorld.y, 96);
      }
      const px = curState.player?.pos?.x ?? FLOORPLAN.playerSpawn.x;
      const py = curState.player?.pos?.y ?? FLOORPLAN.playerSpawn.y;
      let best = null;
      let bestDist = Infinity;
      for (const r of ROOMS) {
        const entry = curState.rooms?.[r.id];
        if (entry && (entry.locked || entry.breached)) continue;
        const meta = getRoomFloorMeta(r.id);
        if (!meta?.bedCenterWorld) continue;
        const dist = Math.hypot(meta.bedCenterWorld.x - px, meta.bedCenterWorld.y - py);
        if (dist < bestDist) {
          bestDist = dist;
          best = meta;
        }
      }
      if (best?.bedCenterWorld) {
        return makeBoxFromWorld(best.bedCenterWorld.x, best.bedCenterWorld.y, 108);
      }
      return null;
    }

    if (regionId === 'canvas:build-tile') {
      const room = curState.player?.roomId ? getRoom(curState.player.roomId) : null;
      if (!room) return null;
      const occupied = new Set((curState.buildings || []).filter((b) => b?.tile).map((b) => `${b.tile.x},${b.tile.y}`));
      const existingCoords = (curState.buildings || []).filter((b) => b?.tile && !b.isStarter).map((b) => b.tile);
      let candidate = null;
      for (const anchor of existingCoords) {
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        for (const [dx, dy] of dirs) {
          const t = { x: anchor.x + dx, y: anchor.y + dy };
          if (isBuildableTile(room, t) && !occupied.has(`${t.x},${t.y}`)) {
            candidate = t;
            break;
          }
        }
        if (candidate) break;
      }
      if (!candidate) {
        for (let y = 0; y < room.h && !candidate; y += 1) {
          for (let x = 0; x < room.w && !candidate; x += 1) {
            if (isBuildableTile(room, { x, y }) && !occupied.has(`${x},${y}`)) {
              candidate = { x, y };
            }
          }
        }
      }
      if (!candidate) return null;
      const p = layout.projectTile?.(candidate.x, candidate.y);
      if (!p) return null;
      return {
        left: Math.max(8, Math.min(cssW - 60, p.x - 26)),
        top: Math.max(8, Math.min(cssH - 60, p.y - 26)),
        width: 52,
        height: 52,
      };
    }

    if (regionId === 'canvas:building-select') {
      const list = (curState.buildings || []).filter((b) => b && b.tile && b.type !== 'blind_box');
      const target = list.find((b) => b.fromBlindBox) || list[list.length - 1] || list[0];
      if (!target) return null;
      const p = layout.projectTile?.(target.tile.x, target.tile.y);
      if (!p) return null;
      return {
        left: Math.max(8, Math.min(cssW - 60, p.x - 26)),
        top: Math.max(8, Math.min(cssH - 60, p.y - 26)),
        width: 52,
        height: 52,
      };
    }

    if (regionId === 'canvas:nightmare-retreat') {
      const nms = (curState.activeNightmares || []).filter((n) => n && n.state !== 'dead');
      const target = nms.find((n) => n.state === 'retreat') || nms[0];
      if (target?.pos) {
        return makeBoxFromWorld(target.pos.x, target.pos.y, 76);
      }
      return makeBoxFromWorld(FLOORPLAN.stairs.spawn.x, FLOORPLAN.stairs.spawn.y, 88);
    }

    return null;
  }

  function isTouchMode() {
    if (state?.ui?.inputMode === 'touch') return true;
    return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(hover: none) and (pointer: coarse)')?.matches);
  }

  function isPortraitMobileViewport() {
    return typeof window !== 'undefined' && window.innerHeight > window.innerWidth && window.innerWidth <= 768;
  }

  function ensureUiState() {
    if (!state.ui || typeof state.ui !== 'object') {
      state.ui = { buildMode: null, selectedBuildingId: null, hoverTile: null };
    }
    return state.ui;
  }

  function clearInteractiveOverlays({ clearHover = false, clearRadar = true, keepBuildMode = false } = {}) {
    const uiState = ensureUiState();
    if (!keepBuildMode) uiState.buildMode = null;
    uiState.pendingTile = null;
    uiState.quickTarget = null;
    uiState.selectedBuildingId = null;
    if (clearHover) uiState.hoverTile = null;
    if (clearRadar) uiState.radarOpen = false;
  }

  function canPlayerMove() {
    return (
      state.screen === 'game' &&
      !state.paused &&
      !isEndedPhase(state.phase) &&
      !state.player?.inBed
    );
  }

  function clearMoveKeys(zeroEngineInput = true) {
    heldKeys.clear();
    if (zeroEngineInput && state.screen === 'game' && state.player && !state.player.inBed && !state.paused && !isEndedPhase(state.phase)) {
      engine.setPlayerMoveInput?.(state, 0, 0);
    }
  }

  function syncMoveInput() {
    if (!canPlayerMove()) {
      clearMoveKeys(true);
      return;
    }
    let dx = (heldKeys.has('right') ? 1 : 0) - (heldKeys.has('left') ? 1 : 0);
    let dy = (heldKeys.has('down') ? 1 : 0) - (heldKeys.has('up') ? 1 : 0);
    if (dx !== 0 && dy !== 0) {
      const inv = Math.SQRT1_2;
      dx *= inv;
      dy *= inv;
    }
    if ((dx !== 0 || dy !== 0) && !state.player?.inBed) {
      renderer.resumeFollow?.();
    }
    engine.setPlayerMoveInput?.(state, dx, dy);
  }

  function clearPointerInteractions() {
    activePointers.clear();
    dragState = null;
    pinchState = null;
    gestureZoomed = false;
    lastPinchEndAt = 0;
    lastCanvasTouchTap = null;
    canvas.style.cursor = 'default';
  }

  const actions = {
    goRoomSelect() {
      clearMoveKeys(false);
      clearPointerInteractions();
      dailyPlan = null;
      preview = pickNightmarePreview(difficulty);
      state = makeMetaState('roomSelect', difficulty, settings, records, preview, tutorial);
      audio.stopNight();
      audio.play('click');
      ui?.update(state, 0);
    },
    goMenu() {
      clearMoveKeys(false);
      clearPointerInteractions();
      dailyPlan = null;
      preview = pickNightmarePreview(difficulty);
      state = makeMetaState('menu', difficulty, settings, records, preview, tutorial);
      audio.stopNight();
      audio.play('click');
      ui?.update(state, 0);
    },
    startDaily() {
      clearMoveKeys(false);
      clearPointerInteractions();
      dailyPlan = getDailyPlan(new Date());
      difficulty = 'normal';
      startRun(null, 'normal', { mode: 'daily', daily: dailyPlan, autoBed: false });
    },
    startCorridorRun(diff) {
      const runDifficulty = DIFFICULTIES[diff] ? diff : difficulty;
      difficulty = runDifficulty;
      dailyPlan = null;
      startRun(null, runDifficulty, { mode: 'classic', daily: null, autoBed: false });
    },
    setDifficulty(id) {
      if (!DIFFICULTIES[id]) return;
      difficulty = id;
      state.difficulty = id;
      preview = pickNightmarePreview(difficulty);
      state.nightmarePreview = preview;
      audio.play('click');
      ui?.update(state, 0);
    },
    selectRoom(roomId) {
      startRun(roomId, difficulty, { autoBed: false });
      if (roomId && state?.player && !state.player.inBed) {
        const meta = getRoomFloorMeta(roomId);
        if (meta?.bedAccessWorld) {
          engine.setPlayerMoveTarget?.(state, meta.bedAccessWorld);
          ui?.update(state, 0);
        }
      }
    },
    pause() {
      if (state.screen !== 'game') return;
      if (state.phase !== 'prep' && state.phase !== 'night') return;
      clearMoveKeys(true);
      clearPointerInteractions();
      pausedByUI = true;
      state.paused = true;
      audio.setPaused(true);
      audio.play('click');
    },
    resume() {
      pausedByUI = false;
      state.paused = false;
      clearMoveKeys(true);
      clearPointerInteractions();
      audio.setPaused(false);
      audio.play('click');
    },
    togglePause() {
      if (state.paused) actions.resume();
      else actions.pause();
    },
    restart() {
      if (state.mode === 'tutorial') {
        actions.replayTutorial();
        return;
      }
      const keepAutoBed = Boolean(state.autoBed);
      if (!state.roomId && keepAutoBed) {
        actions.goRoomSelect();
        return;
      }
      startRun(keepAutoBed ? state.roomId : null, state.difficulty || difficulty, {
        mode: state.mode,
        daily: state.daily,
        autoBed: keepAutoBed,
      });
    },
    startTutorial(opts = {}) {
      const resume = opts.resume !== false;
      const before = guideMachine.getSnapshot();
      if (before.status === TUTORIAL_STATUS.NOT_STARTED) {
        guideMachine.start();
      } else if (!resume || before.status === TUTORIAL_STATUS.COMPLETED || before.status === TUTORIAL_STATUS.SKIPPED) {
        guideMachine.replay();
      }
      persistTutorialGuide();
      guideBridge.reset();
      const snap = guideMachine.getSnapshot();
      const resumeInRoom = snap.stepIndex >= 1;
      startRun(resumeInRoom ? 'room-301' : null, TUTORIAL_RUN_CONFIG.difficulty, {
        mode: 'tutorial',
        seed: TUTORIAL_RUN_CONFIG.seed,
        autoBed: resumeInRoom,
        nightmareId: TUTORIAL_RUN_CONFIG.mainNightmareId,
        secondaryNightmareId: TUTORIAL_RUN_CONFIG.secondaryNightmareId,
      });
      syncGuideObservation();
      ui?.update(state, 0);
    },
    replayTutorial() {
      guideMachine.replay();
      persistTutorialGuide();
      guideBridge.reset();
      startRun(null, TUTORIAL_RUN_CONFIG.difficulty, {
        mode: 'tutorial',
        seed: TUTORIAL_RUN_CONFIG.seed,
        autoBed: false,
        nightmareId: TUTORIAL_RUN_CONFIG.mainNightmareId,
        secondaryNightmareId: TUTORIAL_RUN_CONFIG.secondaryNightmareId,
      });
      ui?.update(state, 0);
    },
    skipTutorial() {
      guideMachine.skip();
      persistTutorialGuide();
      guideBridge.reset();
      actions.startCorridorRun('normal');
      ui?.notify('已跳过新手引导，已切换为普通难度正式对局。', 'info');
    },
    skipTutorialStep() {
      const res = guideMachine.skipStep();
      if (res?.skipped) persistTutorialGuide();
      ui?.update(state, 0);
    },
    confirmTutorialStep() {
      const res = guideBridge.onAction({ type: 'confirmManual' }, state);
      if (res?.advanced) {
        persistTutorialGuide();
        if (guideMachine.getSnapshot().status === TUTORIAL_STATUS.COMPLETED) {
          ui?.notify('新手引导已完成！可随时去帮助图鉴查阅细节或开正式局。', 'success');
        }
      }
      ui?.update(state, 0);
    },
    dismissTutorialHint(hintId = null) {
      const res = guideBridge.dismissHint(hintId);
      if (res?.persisted) persistTutorialGuide();
      ui?.update(state, 0);
      return res;
    },
    reportBuildBlocked(detail = {}) {
      if (!detail || typeof detail !== 'object') return;
      notifyGuideAction({
        type: 'buildBlocked',
        buildType: detail.type || null,
        stage: detail.stage || null,
        cost: detail.cost || null,
        reason: detail.reason || '',
      });
      ui?.update(state, 0);
    },
    focusHome(opts) {
      if (state.screen !== 'game') return;
      renderer.focusHome?.(state, opts);
    },
    resetCamera() {
      if (state.screen !== 'game') return;
      renderer.focusHome?.(state, { immediate: false });
    },
    setMoveInput(dx, dy) {
      if (Math.hypot(Number(dx) || 0, Number(dy) || 0) > 1e-4 && !state.player?.inBed) {
        renderer.resumeFollow?.();
      }
      return engine.setPlayerMoveInput?.(state, dx, dy);
    },
    moveToWorld(worldPos) {
      const result = engine.setPlayerMoveTarget?.(state, worldPos);
      if (result && result.ok === false) {
        audio.play('error');
        ui?.notify(result.error || '无法前往该位置。', 'error');
      } else if (!state.player?.inBed) {
        renderer.resumeFollow?.();
      }
      return result;
    },
    boardBed(roomId) {
      const result = engine.boardBed?.(state, roomId);
      if (!result || result.ok === false) {
        audio.play('error');
        ui?.notify(result?.error || '暂时无法上床。', 'error');
        return result;
      }
      clearMoveKeys(false);
      clearInteractiveOverlays({ clearHover: true, clearRadar: true });
      audio.play('build');
      notifyGuideAction({ type: 'boardBed', ok: true, roomId });
      ui?.update(state, 0);
      return result;
    },
    boardNearbyBed() {
      return tryBoardNearbyBed();
    },
    startBuild(type, options = {}) {
      if (state.screen !== 'game' || isEndedPhase(state.phase)) return;
      if (!type) return;
      clearInteractiveOverlays({ clearHover: false, clearRadar: true });
      state.ui.buildMode = { type, ...options };
      audio.play('click');
      ui?.update(state, 0);
    },
    cancelBuild() {
      clearInteractiveOverlays({ clearHover: true, clearRadar: false });
      ui?.update(state, 0);
    },
    selectBuildTile(tile) {
      if (state.screen !== 'game' || isEndedPhase(state.phase) || !state.player?.inBed || !tile) return;
      const room = getRoom(state.player.roomId);
      if (!room || !isBuildableTile(room, tile)) return;
      const occupied = (state.buildings || []).some((b) => b && b.tile && b.tile.x === tile.x && b.tile.y === tile.y);
      if (occupied) return;
      clearInteractiveOverlays({ clearHover: false, clearRadar: true });
      state.ui.pendingTile = { x: tile.x, y: tile.y };
      state.ui.hoverTile = { x: tile.x, y: tile.y };
      audio.play('click');
      ui?.update(state, 0);
    },
    buildAt(type, options = {}, tile = null) {
      const targetTile = tile || state.ui?.pendingTile;
      if (!type || !targetTile) return { ok: false, error: '请先选择房间空格' };
      const result = engine.build(state, type, options, targetTile);
      if (!result || result.ok === false) {
        audio.play('error');
        ui?.notify(result?.error || '这里不能建造。', 'error');
        const cost = getBuildCost(type, options);
        const reason = disabledReasonForResource(state, cost);
        if (reason && /缺|不足/.test(String(result?.error || ''))) {
          notifyGuideAction({ type: 'build', ok: false, buildType: type, stage: options?.stage, cost, reason });
        }
        ui?.update(state, 0);
        return result;
      }
      audio.play('build');
      clearInteractiveOverlays({ clearHover: true, clearRadar: true });
      notifyGuideAction({ type: 'build', ok: true, buildType: type, id: result.id });
      ui?.update(state, 0);
      return result;
    },
    placeAt(tile) {
      if (!state.ui?.buildMode || !tile) return;
      const mode = state.ui.buildMode;
      const result = engine.build(state, mode.type, mode, tile);
      if (!result || result.ok === false) {
        audio.play('error');
        ui?.notify(result?.error || '这里不能建造。', 'error');
        const cost = getBuildCost(mode.type, mode);
        const reason = disabledReasonForResource(state, cost);
        if (reason && /缺|不足/.test(String(result?.error || ''))) {
          notifyGuideAction({ type: 'build', ok: false, buildType: mode.type, stage: mode.stage, cost, reason });
        }
        ui?.update(state, 0);
        return;
      }
      audio.play('build');
      const id = result.id;
      if (state.ui.continuousBuild) {
        const limit = engine.getBuildLimit?.(state, mode.type);
        const reachedCap = limit && limit.max != null && limit.current >= limit.max;
        if (reachedCap) {
          clearInteractiveOverlays({ clearHover: true, clearRadar: false });
          ui?.notify(`已达建造上限（${limit.current}/${limit.max}），已退出连续放置`, 'info');
        } else {
          state.ui.selectedBuildingId = null;
          state.ui.hoverTile = null;
        }
      } else if (isPortraitMobileViewport() || isTouchMode()) {
        clearInteractiveOverlays({ clearHover: true, clearRadar: true });
      } else {
        clearInteractiveOverlays({ clearHover: false, clearRadar: true });
        if (id) state.ui.selectedBuildingId = id;
      }
      notifyGuideAction({ type: 'build', ok: true, buildType: mode.type, id });
      ui?.update(state, 0);
    },
    selectBuilding(id) {
      clearInteractiveOverlays({ clearHover: false, clearRadar: true });
      if (!id) {
        ui?.update(state, 0);
        return;
      }
      state.ui.selectedBuildingId = id;
      audio.play('click');
      ui?.update(state, 0);
    },
    clearSelection() {
      clearInteractiveOverlays({ clearHover: true, clearRadar: true, keepBuildMode: true });
      ui?.update(state, 0);
    },
    inspectQuickTarget(target) {
      if (state.screen !== 'game' || isEndedPhase(state.phase) || !state.player?.inBed) return;
      if (!target) {
        if (state.ui) state.ui.quickTarget = null;
        ui?.update(state, 0);
        return;
      }
      clearInteractiveOverlays({ clearHover: true, clearRadar: true });
      state.ui.quickTarget = target === 'bed' ? 'bed' : 'door';
      audio.play('click');
      ui?.update(state, 0);
    },
    setContinuousBuild(flag) {
      ensureUiState().continuousBuild = Boolean(flag);
      ui?.update(state, 0);
    },
    toggleRadar(open) {
      if (state.screen !== 'game' || isEndedPhase(state.phase)) return;
      const uiState = ensureUiState();
      const next = typeof open === 'boolean' ? open : !uiState.radarOpen;
      if (next) clearInteractiveOverlays({ clearHover: true, clearRadar: false, keepBuildMode: true });
      uiState.radarOpen = next;
      audio.play('click');
      ui?.update(state, 0);
    },
    focusMinimapWorld(worldPos) {
      if (state.screen !== 'game') return;
      if (worldPos) renderer.focusWorld?.(worldPos);
      ensureUiState().radarOpen = false;
      audio.play('click');
      ui?.update(state, 0);
    },
    upgradeSelected() {
      const id = state.ui.selectedBuildingId;
      if (!id) return;
      const target = (state.buildings || []).find((b) => b && b.id === id) || null;
      const result = engine.upgradeBuilding(state, id);
      if (!result || result.ok === false) {
        audio.play('error');
        ui?.notify(result?.error || '无法升级。', 'error');
        const cost = target ? getUpgradeCost(target) : null;
        const reason = cost ? disabledReasonForResource(state, cost) : '';
        if (reason && /缺|不足/.test(String(result?.error || ''))) {
          notifyGuideAction({ type: 'upgradeBuilding', ok: false, cost, reason });
        }
        ui?.update(state, 0);
        return;
      }
      audio.play('upgrade');
      ui?.update(state, 0);
    },
    evolveSelected() {
      const id = state.ui.selectedBuildingId;
      if (!id) return;
      const target = (state.buildings || []).find((b) => b && b.id === id) || null;
      const result = engine.evolveAcid(state, id);
      if (!result || result.ok === false) {
        audio.play('error');
        ui?.notify(result?.error || '无法进阶。', 'error');
        const cost = target ? getUpgradeCost(target) : null;
        const reason = cost ? disabledReasonForResource(state, cost) : '';
        if (reason && /缺|不足/.test(String(result?.error || ''))) {
          notifyGuideAction({ type: 'evolveAcid', ok: false, cost, reason });
        }
        ui?.update(state, 0);
        return;
      }
      audio.play('upgrade');
      ui?.update(state, 0);
    },
    sellSelected() {
      const id = state.ui.selectedBuildingId;
      if (!id) return;
      const result = engine.sellBuilding(state, id);
      if (!result || result.ok === false) {
        audio.play('error');
        ui?.notify(result?.error || '无法拆除。', 'error');
        return;
      }
      audio.play('sell');
      state.ui.selectedBuildingId = null;
      notifyGuideAction({ type: 'sell', ok: true, id });
      ui?.update(state, 0);
    },
    upgradeBed() {
      const result = engine.upgradeBed(state);
      if (!result || result.ok === false) {
        audio.play('error');
        const errMsg = result?.error || '冷凝床暂时无法升级。';
        ui?.notify(errMsg, 'error');
        const reason = /气密门/.test(errMsg) ? 'doorGate' : (/缺|不足/.test(errMsg) ? 'resource' : 'other');
        const cost = getBedUpgradeCost(state.player?.bedLevel || 1);
        const resReason = reason === 'resource' && cost ? disabledReasonForResource(state, cost) : reason;
        notifyGuideAction({ type: 'upgradeBed', ok: false, reason: resReason, cost, error: errMsg });
        ui?.update(state, 0);
        return;
      }
      audio.play('upgrade');
      notifyGuideAction({ type: 'upgradeBed', ok: true, level: result.level });
      ui?.update(state, 0);
    },
    upgradeDoor() {
      const result = engine.upgradeDoor(state);
      if (!result || result.ok === false) {
        audio.play('error');
        const errMsg = result?.error || '气密门暂时无法升级。';
        ui?.notify(errMsg, 'error');
        const cost = getDoorUpgradeCost(state.player?.doorLevel || 1);
        const reason = cost ? disabledReasonForResource(state, cost) : '';
        if (reason && /缺|不足/.test(errMsg)) {
          notifyGuideAction({ type: 'upgradeDoor', ok: false, cost, reason, error: errMsg });
        }
        ui?.update(state, 0);
        return;
      }
      audio.play('upgrade');
      notifyGuideAction({ type: 'upgradeDoor', ok: true, level: result.level });
      ui?.update(state, 0);
    },
    repairDoor() {
      const result = engine.repairDoor(state);
      if (!result || result.ok === false) {
        audio.play('error');
        ui?.notify(result?.error || '不需要维修。', 'error');
        return;
      }
      audio.play('repair');
      ui?.update(state, 0);
    },
    useShower() {
      const result = engine.useShower(state);
      if (!result || result.ok === false) {
        audio.play('error');
        ui?.notify(result?.error || '应急喷淋还未就绪。', 'error');
        return;
      }
      audio.play('shower');
      ui?.update(state, 0);
    },
    answerRoommateRequest(accept) {
      if (typeof engine.answerRoommateRequest !== 'function') return;
      const result = engine.answerRoommateRequest(state, Boolean(accept));
      if (!result || result.ok === false) {
        audio.play('error');
        ui?.notify(result?.error || '无线电暂时没有回应。', 'error');
        return;
      }
      audio.play(accept ? 'radio' : 'click');
      ui?.update(state, 0);
    },
    collectRoommateRelic(roommateId) {
      if (typeof engine.collectRoommateRelic !== 'function') return;
      const result = engine.collectRoommateRelic(state, roommateId);
      if (!result || result.ok === false) {
        audio.play('error');
        ui?.notify(result?.error || '暂时无法回收遗物。', 'error');
        return;
      }
      audio.play('relic');
      ui?.update(state, 0);
    },
    setSetting(key, value) {
      if (!(key in settings)) return;
      settings[key] = value;
      state.settings = settings;
      if (key === 'volume') audio.setVolume(value);
      if (key === 'muted') audio.setMuted(value);
      saveSave({ settings, records });
      document.documentElement.dataset.reducedMotion = settings.reducedMotion ? 'true' : 'false';
      ui?.update(state, 0);
    },
    toggleFullscreen() {
      try {
        if (document.fullscreenElement) document.exitFullscreen();
        else document.documentElement.requestFullscreen?.();
      } catch {
        /* ignore */
      }
    },
    openHelp() { /* UI 本地管理 */ },
    closeHelp() { /* UI 本地管理 */ },
    notify(message, kind = 'info') {
      ui?.notify(message, kind);
    },
    getRecords() {
      return records;
    },
    getTutorial() {
      return tutorial;
    },
    markTutorialChapterRead(chapterId) {
      if (typeof chapterId !== 'string' || !chapterId) return tutorial;
      const latest = loadSave();
      const base = latest.tutorial || tutorial || {};
      const list = Array.isArray(base.chaptersRead) ? base.chaptersRead.slice() : [];
      if (!list.includes(chapterId)) list.push(chapterId);
      tutorial = {
        guide: base.guide ? { ...base.guide } : { status: 'not-started', stepId: null, updatedAt: 0 },
        hints: base.hints ? { ...base.hints } : {},
        chaptersRead: list,
      };
      state.tutorial = tutorial;
      saveSave({ settings, records, tutorial });
      return tutorial;
    },
  };

  const ui = createUI({
    root: uiRoot,
    actions,
    getSettings: () => settings,
    getRecords: () => records,
    getTutorial: () => tutorial,
    getPreferredDifficulty: () => difficulty,
    getGuideSnapshot: () => guideMachine.getSnapshot(),
    getGuideSubPhase: () => guideBridge.getSubPhase(),
    getActiveHint: () => guideBridge.getActiveHint(),
    resolveCanvasRect: resolveCanvasHighlightRect,
  });

  function startRun(roomId, diff, options = {}) {
    clearMoveKeys(false);
    clearPointerInteractions();
    const runDifficulty = DIFFICULTIES[diff] ? diff : difficulty;
    const mode = options.mode || (state.mode === 'daily' ? 'daily' : 'classic');
    const daily = options.daily || (mode === 'daily' ? state.daily || dailyPlan : null);
    if (mode !== 'tutorial') {
      preview = resolveRunPreview(preview, runDifficulty, options);
    }
    const seed = mode === 'tutorial'
      ? (options.seed || TUTORIAL_RUN_CONFIG.seed)
      : (daily?.seed || options.seed || makeSeed());
    const autoBed = options.autoBed !== undefined ? Boolean(options.autoBed) : Boolean(roomId);
    let run;
    try {
      run = engine.createRun({
        roomId,
        difficulty: runDifficulty,
        seed,
        settings,
        nightmareId: mode === 'tutorial' ? (options.nightmareId || TUTORIAL_RUN_CONFIG.mainNightmareId) : preview?.mainId,
        secondaryNightmareId: mode === 'tutorial' ? (options.secondaryNightmareId || TUTORIAL_RUN_CONFIG.secondaryNightmareId) : preview?.secondaryId,
        mode,
        daily,
        autoBed,
      });
    } catch (error) {
      console.error('创建对局失败', error);
      ui?.notify('熄灯失败：模拟层未能启动。', 'error');
      return;
    }
    if (!run) return;
    run.screen = 'game';
    run.settings = settings;
    run.records = records;
    run.tutorial = tutorial;
    run.mode = mode;
    run.daily = daily;
    run.newAchievements = [];
    if (!run.ui) run.ui = { buildMode: null, selectedBuildingId: null, hoverTile: null };
    if (mode !== 'tutorial') {
      if (run.activeNightmares?.[0]) {
        preview = {
          mainId: run.activeNightmares[0].type,
          secondaryId: run.activeNightmares.find((n) => n.secondary)?.type || preview?.secondaryId || null,
        };
      }
      run.nightmarePreview = preview;
      difficulty = runDifficulty;
    }
    state = run;
    pausedByUI = false;
    resultHandled = false;
    lastEventSeen = new Set();
    guideBridge.reset();
    audio.startNight();
    audio.setPaused(false);
    ui?.update(state, 0);
  }

  function processEvents() {
    if (!Array.isArray(state.events)) return;
    for (const event of state.events) {
      if (!event || event.id == null) continue;
      if (lastEventSeen.has(event.id)) continue;
      lastEventSeen.add(event.id);
      const kind = event.kind;
      const throttle = kind === 'attack' ? 90 : kind === 'ghost_hit' ? 110 : kind === 'door_hit' ? 110 : 0;
      if (kind && kind !== 'coin') audio.play(kind, throttle);
      else audio.play('coin', 120);
    }
    if (lastEventSeen.size > 200) {
      lastEventSeen = new Set(Array.from(lastEventSeen).slice(-80));
    }
  }

  function detectPhaseEnd() {
    if (state.screen !== 'game' || resultHandled) return;
    if (!isEndedPhase(state.phase)) return;
    resultHandled = true;
    clearMoveKeys(false);
    clearPointerInteractions();
    const outcome = state.result?.outcome || (state.phase === 'victory' ? 'victory' : 'defeat');
    if (state.mode === 'tutorial') {
      syncGuideObservation();
      state.newAchievements = [];
      state.records = records;
      audio.setPaused(false);
      audio.play(outcome === 'victory' ? 'victory' : 'defeat');
      return;
    }
    const grade = state.result?.grade || '';
    records = recordRun(records, {
      difficulty: state.difficulty,
      result: state.result,
      nightElapsed: state.nightElapsed,
      grade,
    });
    const newAchievements = mergeAchievements(records, evaluateAchievements(state));
    state.newAchievements = newAchievements;
    if (state.mode === 'daily' && state.daily?.key) {
      recordDaily(records, state.daily.key, {
        result: state.result,
        nightElapsed: state.nightElapsed,
        grade,
      });
    }
    state.records = records;
    saveSave({ settings, records });
    audio.setPaused(false);
    audio.play(outcome === 'victory' ? 'victory' : 'defeat');
  }

  function updateDanger() {
    const t = nowMs();
    if (t - lastDangerUpdate < 600) return;
    lastDangerUpdate = t;
    if (state.screen !== 'game') {
      audio.setDanger(0);
      return;
    }
    const doorRatio = state.player?.doorMaxHp ? state.player.doorHp / state.player.doorMaxHp : 1;
    const engaged = (state.activeNightmares || []).some((n) => n.targetRoomId === state.player?.roomId && n.state !== 'dead');
    const pressure = Math.min(1, ((state.pressure?.level || 1) - 1) / 13);
    audio.setDanger(Math.max((1 - doorRatio) * 0.9, pressure * 0.55, engaged ? 0.35 : 0));
  }

  function frame(now) {
    rafId = requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
    lastFrame = now;

    if (state.screen === 'game' && !state.paused && !isEndedPhase(state.phase)) {
      try {
        engine.step(state, dt);
      } catch (error) {
        console.error('模拟步进失败', error);
        if (!lastUiError) {
          lastUiError = String(error?.message || error);
          ui?.notify('模拟出现异常，本局已暂停。', 'error');
        }
      }
      processEvents();
      detectPhaseEnd();
      syncGuideObservation(dt);
      if (heldKeys.size > 0 && !canPlayerMove()) {
        clearMoveKeys(false);
      }
    } else if (heldKeys.size > 0) {
      clearMoveKeys(false);
    }

    try {
      renderer.render(state, now / 1000, dt);
    } catch (error) {
      if (!lastRenderError) {
        lastRenderError = String(error?.message || error);
        console.error('渲染失败', error);
      }
    }

    try {
      ui.update(state, dt);
    } catch (error) {
      if (!lastUiError) {
        lastUiError = String(error?.message || error);
        console.error('界面失败', error);
      }
    }

    updateDanger();
  }

  function onResize() {
    try {
      renderer.resize();
    } catch (error) {
      console.error('resize 失败', error);
    }
  }

  function tryBoardNearbyBed() {
    if (!canPlayerMove() || !state.player?.pos) return;
    const currentId = state.player.currentRoomId;
    const orderedRooms = currentId
      ? ROOMS.slice().sort((a, b) => (a.id === currentId ? -1 : b.id === currentId ? 1 : 0))
      : ROOMS;

    for (const room of orderedRooms) {
      const entry = state.rooms?.[room.id];
      if (!entry || entry.locked || entry.breached) continue;
      if (isNearRoomBed(room.id, state.player.pos, CONFIG.boarding.bedInteractRadius)) {
        actions.boardBed(room.id);
        return;
      }
    }

    if (currentId) {
      const entry = state.rooms?.[currentId];
      const meta = getRoomFloorMeta(currentId);
      if (entry && !entry.locked && !entry.breached && meta?.bedAccessWorld) {
        actions.moveToWorld(meta.bedAccessWorld);
        return;
      }
    }
    ui?.notify('请走进一间空宿舍并靠近冷凝床再按 E 上床。', 'info');
  }

  function onKeyDown(event) {
    if (!event) return;
    if (isTypingTarget(event.target)) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;

    const isHomeKey =
      event.code === 'Home' ||
      event.key === 'Home' ||
      event.code === 'KeyH' ||
      event.key === 'h' ||
      event.key === 'H';
    if (isHomeKey && state.screen === 'game') {
      event.preventDefault();
      actions.focusHome();
      return;
    }

    if (event.code === 'KeyE' || event.key === 'e' || event.key === 'E') {
      if (canPlayerMove()) {
        event.preventDefault();
        tryBoardNearbyBed();
      }
      return;
    }

    const dir = directionForKeyEvent(event);
    if (dir && canPlayerMove()) {
      event.preventDefault();
      if (!heldKeys.has(dir)) {
        heldKeys.add(dir);
        syncMoveInput();
      }
    }
  }

  function onKeyUp(event) {
    if (!event) return;
    const dir = directionForKeyEvent(event);
    if (!dir) return;
    if (heldKeys.delete(dir)) {
      syncMoveInput();
    }
  }

  function onBlur() {
    clearMoveKeys(true);
    clearPointerInteractions();
  }

  function handleMapClick(clientX, clientY) {
    try {
      const uiState = ensureUiState();
      uiState.canvasTapSeq = (uiState.canvasTapSeq || 0) + 1;
      if (state.player?.inBed) {
        const indicator = renderer.pickOffscreenIndicator?.(clientX, clientY);
        if (indicator?.worldPos) {
          renderer.focusWorld?.(indicator.worldPos);
          audio.play('click');
          return;
        }
      }
      const hit = renderer.pickTile(clientX, clientY, state);
      if (!hit || hit.inMinimap) return;

      if (!state.player?.inBed) {
        if (hit.isBed && hit.roomId) {
          const entry = state.rooms?.[hit.roomId];
          if (entry && !entry.locked && !entry.breached) {
            if (isNearRoomBed(hit.roomId, state.player.pos, CONFIG.boarding.bedInteractRadius)) {
              actions.boardBed(hit.roomId);
              return;
            }
            const meta = getRoomFloorMeta(hit.roomId);
            if (meta?.bedAccessWorld) {
              actions.moveToWorld(meta.bedAccessWorld);
              return;
            }
          }
        }
        if (hit.worldTile) {
          actions.moveToWorld(hit.worldTile);
        }
        return;
      }

      if (state.ui.buildMode) {
        if (hit.isBed && hit.roomId === state.player.roomId) {
          actions.inspectQuickTarget('bed');
          return;
        }
        if (hit.isDoor && hit.roomId === state.player.roomId) {
          actions.inspectQuickTarget('door');
          return;
        }
        if (hit.tile) {
          actions.placeAt(hit.tile);
          return;
        }
        actions.cancelBuild();
        return;
      }
      const mobileInput = isPortraitMobileViewport() || isTouchMode();
      if (hit.buildingId) {
        actions.selectBuilding(hit.buildingId);
        return;
      }
      if (hit.isBed && hit.roomId === state.player.roomId) {
        if (mobileInput) {
          actions.inspectQuickTarget('bed');
          return;
        }
      }
      if (hit.isDoor && hit.roomId === state.player.roomId) {
        if (mobileInput) {
          actions.inspectQuickTarget('door');
          return;
        }
      }
      if (hit.tile) {
        const room = getRoom(state.player.roomId);
        if (mobileInput && room && isBuildableTile(room, hit.tile)) {
          actions.selectBuildTile(hit.tile);
          return;
        }
      }
      clearInteractiveOverlays({ clearHover: true, clearRadar: true, keepBuildMode: false });
      ui?.update(state, 0);
    } catch {
      /* ignore click mapping errors */
    }
  }

  function onPointerDown(event) {
    if (state.screen !== 'game') return;
    if (event.button === 2) return;
    if (event.pointerType === 'mouse' && event.button !== 0 && event.button !== 1) return;

    if (event.pointerType === 'touch') {
      event.preventDefault();
      ensureUiState().inputMode = 'touch';
    } else if (event.pointerType === 'mouse' && state.ui?.inputMode === 'touch') {
      ensureUiState().inputMode = 'pointer';
    }

    const now = nowMs();
    for (const [id, info] of activePointers.entries()) {
      if (now - (info.updatedAt || 0) > STALE_POINTER_MS) {
        activePointers.delete(id);
        if (dragState && dragState.pointerId === id) dragState = null;
      }
    }
    if (activePointers.size < 2) pinchState = null;
    if (activePointers.size === 0) gestureZoomed = false;

    activePointers.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
      startX: event.clientX,
      startY: event.clientY,
      updatedAt: now,
      button: event.button,
      pointerType: event.pointerType,
    });
    try {
      canvas.setPointerCapture?.(event.pointerId);
    } catch {
      /* ignore capture errors */
    }

    if (activePointers.size >= 2) {
      const [p1, p2] = Array.from(activePointers.values());
      pinchState = {
        lastMidX: (p1.x + p2.x) * 0.5,
        lastMidY: (p1.y + p2.y) * 0.5,
        lastDist: Math.max(1, Math.hypot(p2.x - p1.x, p2.y - p1.y)),
      };
      gestureZoomed = true;
      dragState = null;
      return;
    }

    gestureZoomed = false;

    if (event.button === 0 || event.pointerType !== 'mouse') {
      const mm = renderer.pickMinimap?.(event.clientX, event.clientY);
      if (mm) {
        const useRadarOverlay = mm.rect && mm.rect.w < 120 && (event.pointerType === 'touch' || isPortraitMobileViewport());
        if (useRadarOverlay) {
          dragState = {
            type: 'minimap-tap',
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            lastX: event.clientX,
            lastY: event.clientY,
            maxDisp: 0,
            isMiddle: false,
            pointerType: event.pointerType,
          };
          return;
        }
        dragState = {
          type: 'minimap',
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          lastX: event.clientX,
          lastY: event.clientY,
          maxDisp: 0,
          isMiddle: false,
          pointerType: event.pointerType,
        };
        renderer.focusWorld?.(mm.worldPos);
        return;
      }
    }

    const isMiddle = event.button === 1;
    if (isMiddle) event.preventDefault();
    dragState = {
      type: isMiddle ? 'pan' : 'pending',
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      maxDisp: 0,
      isMiddle,
      pointerType: event.pointerType,
    };
    if (isMiddle) canvas.style.cursor = 'grabbing';
  }

  function onPointerMove(event) {
    const tracked = activePointers.get(event.pointerId);
    if (tracked) {
      tracked.x = event.clientX;
      tracked.y = event.clientY;
      tracked.updatedAt = nowMs();
    }

    if (state.screen !== 'game') return;

    if (activePointers.size >= 2 && pinchState) {
      const [p1, p2] = Array.from(activePointers.values());
      const midX = (p1.x + p2.x) * 0.5;
      const midY = (p1.y + p2.y) * 0.5;
      const dist = Math.max(1, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      const dxMid = midX - pinchState.lastMidX;
      const dyMid = midY - pinchState.lastMidY;
      if (Math.abs(dxMid) > 0.01 || Math.abs(dyMid) > 0.01) {
        renderer.panBy?.(dxMid, dyMid);
      }
      const ratio = dist / pinchState.lastDist;
      if (Math.abs(ratio - 1) > 0.002) {
        renderer.zoomAt?.(midX, midY, ratio);
      }
      pinchState.lastMidX = midX;
      pinchState.lastMidY = midY;
      pinchState.lastDist = dist;
      gestureZoomed = true;
      return;
    }

    if (dragState && dragState.pointerId === event.pointerId) {
      const dx = event.clientX - dragState.lastX;
      const dy = event.clientY - dragState.lastY;
      dragState.lastX = event.clientX;
      dragState.lastY = event.clientY;
      const disp = Math.hypot(event.clientX - dragState.startX, event.clientY - dragState.startY);
      dragState.maxDisp = Math.max(dragState.maxDisp || 0, disp);
      const threshold = (dragState.pointerType || event.pointerType) === 'touch'
        ? DRAG_THRESHOLD_TOUCH
        : DRAG_THRESHOLD_MOUSE;

      if (dragState.type === 'minimap-tap') {
        if (dragState.maxDisp > threshold) {
          dragState.type = 'pan';
          renderer.panBy?.(event.clientX - dragState.startX, event.clientY - dragState.startY);
        }
        return;
      }

      if (dragState.type === 'minimap') {
        const mm = renderer.pickMinimap?.(event.clientX, event.clientY);
        if (mm) renderer.focusWorld?.(mm.worldPos);
        return;
      }

      if (dragState.type === 'pending' && dragState.maxDisp > threshold) {
        dragState.type = 'pan';
        canvas.style.cursor = 'grabbing';
        renderer.panBy?.(event.clientX - dragState.startX, event.clientY - dragState.startY);
        return;
      }

      if (dragState.type === 'pan') {
        renderer.panBy?.(dx, dy);
        return;
      }
    }

    if (state.paused) return;
    if (event.pointerType === 'touch') return;
    try {
      const hit = renderer.pickTile(event.clientX, event.clientY, state);
      state.ui.hoverTile = state.ui.pendingTile || hit?.tile || null;
      if (hit?.inMinimap) {
        canvas.style.cursor = 'pointer';
      } else if (!state.player?.inBed) {
        canvas.style.cursor = hit?.isBed ? 'pointer' : hit?.worldTile ? 'crosshair' : 'default';
      } else {
        canvas.style.cursor = state.ui.buildMode
          ? (hit?.tile ? 'crosshair' : 'default')
          : ((hit?.buildingId || hit?.isBed || hit?.isDoor || hit?.tile) ? 'pointer' : 'default');
      }
    } catch {
      /* ignore pointer mapping errors */
    }
  }

  function finishPointer(event, isCancel) {
    const tracked = activePointers.get(event.pointerId);
    const drag = (dragState && dragState.pointerId === event.pointerId) ? dragState : null;
    if (drag) dragState = null;

    const wasPinch = gestureZoomed;
    activePointers.delete(event.pointerId);
    if (activePointers.size < 2) pinchState = null;
    if (activePointers.size === 0 && wasPinch) {
      lastPinchEndAt = nowMs();
      gestureZoomed = false;
    }

    try {
      if (canvas.hasPointerCapture?.(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId);
      }
    } catch {
      /* ignore capture release errors */
    }

    if (drag) {
      const pointerType = drag.pointerType || tracked?.pointerType || event.pointerType;
      const threshold = pointerType === 'touch'
        ? DRAG_THRESHOLD_TOUCH
        : DRAG_THRESHOLD_MOUSE;
      const maxDisp = Number(drag.maxDisp) || 0;
      const tapMinimap = drag.type === 'minimap-tap' && !isCancel && maxDisp <= threshold;
      const shouldClick =
        !isCancel &&
        !drag.isMiddle &&
        drag.type === 'pending' &&
        !wasPinch &&
        (nowMs() - lastPinchEndAt >= PINCH_COOLDOWN_MS) &&
        maxDisp <= threshold &&
        (event.button === 0 || pointerType !== 'mouse');
      canvas.style.cursor = 'default';
      if (activePointers.size === 0) gestureZoomed = false;

      if ((tapMinimap || shouldClick) && pointerType === 'touch') {
        lastCanvasTouchTap = { x: event.clientX, y: event.clientY, at: nowMs() };
      }
      if (tapMinimap && state.screen === 'game' && !state.paused && !isEndedPhase(state.phase)) {
        actions.toggleRadar();
        return;
      }
      if (shouldClick && state.screen === 'game' && !state.paused && !isEndedPhase(state.phase)) {
        handleMapClick(event.clientX, event.clientY);
      }
      return;
    }

    if (activePointers.size === 0) {
      gestureZoomed = false;
      canvas.style.cursor = 'default';
    }
  }

  function onPointerUp(event) {
    finishPointer(event, false);
  }

  function onPointerCancel(event) {
    finishPointer(event, true);
  }

  function onCanvasLostPointerCapture(event) {
    if (!event) return;
    if (activePointers.has(event.pointerId) || dragState?.pointerId === event.pointerId) {
      finishPointer(event, true);
    }
  }

  function onCanvasTouchEnd(event) {
    if (state.screen === 'game' && !state.paused && !isEndedPhase(state.phase)) {
      event.preventDefault();
    }
  }

  function onWindowPointerEnd(event) {
    if (!event) return;
    if (activePointers.has(event.pointerId) || dragState?.pointerId === event.pointerId) {
      finishPointer(event, true);
    }
  }

  function onWindowClickCapture(event) {
    if (!lastCanvasTouchTap) return;
    const dt = nowMs() - lastCanvasTouchTap.at;
    if (dt > GHOST_CLICK_WINDOW_MS) {
      lastCanvasTouchTap = null;
      return;
    }
    if (event.clientX === 0 && event.clientY === 0) return;
    if (event.target === canvas) return;
    if (Math.hypot(event.clientX - lastCanvasTouchTap.x, event.clientY - lastCanvasTouchTap.y) <= GHOST_CLICK_RADIUS_PX) {
      event.preventDefault();
      event.stopImmediatePropagation();
      lastCanvasTouchTap = null;
    }
  }

  function onPointerLeave() {
    state.ui.hoverTile = null;
  }

  function onWheel(event) {
    if (state.screen !== 'game') return;
    event.preventDefault();
    let dy = Number(event.deltaY) || 0;
    if (event.deltaMode === 1) dy *= 16;
    else if (event.deltaMode === 2) dy *= 400;
    dy = Math.max(-240, Math.min(240, dy));
    const factor = Math.exp(-dy * 0.0014);
    renderer.zoomAt?.(event.clientX, event.clientY, factor);
  }

  function onContextMenu(event) {
    if (state.screen === 'game') {
      event.preventDefault();
      if (state.ui.buildMode) actions.cancelBuild();
      else actions.clearSelection();
    }
  }

  function unlockAudio() {
    audio.unlock();
  }

  function onVisibilityChange() {
    if (typeof document !== 'undefined' && document.hidden) {
      clearMoveKeys(true);
      clearPointerInteractions();
    }
  }

  function onWindowPointerDown(event) {
    if (!event || !state) return;
    lastCanvasTouchTap = null;
    const uiState = ensureUiState();
    if (event.pointerType === 'touch') uiState.inputMode = 'touch';
    else if (event.pointerType === 'mouse' && uiState.inputMode === 'touch') uiState.inputMode = 'pointer';
  }

  function start() {
    renderer.resize();
    document.documentElement.dataset.reducedMotion = settings.reducedMotion ? 'true' : 'false';
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerCancel);
    canvas.addEventListener('lostpointercapture', onCanvasLostPointerCapture);
    canvas.addEventListener('touchend', onCanvasTouchEnd, { passive: false });
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('pointerdown', onWindowPointerDown, true);
    window.addEventListener('click', onWindowClickCapture, true);
    window.addEventListener('pointerup', onWindowPointerEnd);
    window.addEventListener('pointercancel', onWindowPointerEnd);
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pointerdown', unlockAudio, { once: true });
    window.addEventListener('touchend', unlockAudio, { once: true });
    window.addEventListener('keydown', unlockAudio, { once: true });
    lastFrame = nowMs();
    rafId = requestAnimationFrame(frame);
    ui.update(state, 0);
  }

  function destroy() {
    cancelAnimationFrame(rafId);
    clearMoveKeys(false);
    clearPointerInteractions();
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerCancel);
    canvas.removeEventListener('lostpointercapture', onCanvasLostPointerCapture);
    canvas.removeEventListener('touchend', onCanvasTouchEnd);
    canvas.removeEventListener('pointerleave', onPointerLeave);
    canvas.removeEventListener('wheel', onWheel);
    canvas.removeEventListener('contextmenu', onContextMenu);
    window.removeEventListener('pointerdown', onWindowPointerDown, true);
    window.removeEventListener('click', onWindowClickCapture, true);
    window.removeEventListener('pointerup', onWindowPointerEnd);
    window.removeEventListener('pointercancel', onWindowPointerEnd);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('pointerdown', unlockAudio);
    window.removeEventListener('touchend', unlockAudio);
    window.removeEventListener('keydown', unlockAudio);
    ui.destroy?.();
    renderer.destroy?.();
    audio.destroy();
  }

  // 调试钩子：只在 window 上，UI 无法访问；用于截图/验收。
  const debug = {
    get state() { return state; },
    actions,
    engine,
    renderer,
    audio,
    goRoomSelect: actions.goRoomSelect,
    goMenu: actions.goMenu,
    setDifficulty: actions.setDifficulty,
    startRun,
    startDaily: actions.startDaily,
    answerRoommateRequest: actions.answerRoommateRequest,
    collectRoommateRelic: actions.collectRoommateRelic,
    setMoveInput: actions.setMoveInput,
    moveToWorld: actions.moveToWorld,
    boardBed: actions.boardBed,
    focusHome: actions.focusHome,
    resetCamera: actions.resetCamera,
    startRunWith(roomId, diff, mainId, secondaryId) {
      preview = {
        mainId: mainId || preview?.mainId || NIGHTMARES[0].id,
        secondaryId: secondaryId || null,
      };
      startRun(roomId, diff, { keepPreview: true });
    },
    selectRoom: actions.selectRoom,
    build(type, options, tile) {
      const result = engine.build(state, type, options, tile);
      return result;
    },
    advance(seconds = 1) {
      const steps = Math.max(1, Math.round(seconds * 60));
      for (let i = 0; i < steps; i += 1) engine.step(state, 1 / 60);
      processEvents();
      detectPhaseEnd();
      syncGuideObservation(seconds);
      ui.update(state, 0);
      return state.nightElapsed;
    },
    startTutorial: actions.startTutorial,
    replayTutorial: actions.replayTutorial,
    skipTutorial: actions.skipTutorial,
    skipTutorialStep: actions.skipTutorialStep,
    confirmTutorialStep: actions.confirmTutorialStep,
    dismissTutorialHint: actions.dismissTutorialHint,
    getTutorialSnapshot: () => guideMachine.getSnapshot(),
    getActiveHint: () => guideBridge.getActiveHint(),
    getHintQueue: () => guideBridge.getHintQueue(),
    tickHints: (dtSec = 0) => {
      const res = guideBridge.tickHints(dtSec, { paused: Boolean(state?.paused) });
      if (res?.persisted) persistTutorialGuide();
      ui?.update(state, 0);
      return res;
    },
    setDream(value) {
      state.player.dream = Number(value) || 0;
    },
    setReagent(value) {
      state.player.reagent = Number(value) || 0;
    },
    getSettings() { return settings; },
  };
  if (typeof window !== 'undefined') window.__HORRIBLE_DORM = debug;

  return { start, destroy, actions, debug, get state() { return state; } };
}

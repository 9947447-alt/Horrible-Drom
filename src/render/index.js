// Canvas 渲染器门面：v3.0 2D 俯视相机、楼层离屏缓存、分层绘制与拾取换算。
//
//   const renderer = createRenderer(canvas);
//   renderer.resize();
//   renderer.render(state, nowSeconds, deltaSeconds);
//   renderer.pickTile(clientX, clientY, state);
//   renderer.pickMinimap(clientX, clientY);
//   renderer.destroy();

import { clamp } from './util.js';
import {
  TILE,
  FLOOR_BOUNDS,
  createCameraState,
  stepCamera,
  panCamera,
  zoomCameraAt,
  focusWorldCamera,
  focusHomeCamera,
  createView,
  worldToScreen,
  screenToWorld,
  screenToWorldTile,
  project,
  unproject,
  layoutSummary,
  isPointInMinimap,
  minimapPointToWorld,
} from './layout.js';
import { FLOORPLAN, TILE_TYPES, getRoom, getRoomFloorMeta, getTargetWorldPos } from '../content/index.js';
import { buildStaticFloorplanCanvas, drawRoomsDynamic } from './room.js';
import {
  drawPlacementHints,
  drawReactionLinks,
  drawBuildings,
  drawReactionEmblems,
} from './buildings.js';
import { drawCharacters } from './characters.js';
import { computeNightmareVisuals, nightmareBodyCenter, drawNightmares } from './nightmares.js';
import { createFxSystem } from './fx.js';
import { buildOverlayCanvas } from './overlay.js';
import { drawMinimap } from './minimap.js';

const QUALITY_DPR = [2, 1.5, 1.25, 1];
const BG_PAPER_DARK = '#0b0c10';

export function createRenderer(canvas, options = {}) {
  if (!canvas || typeof canvas.getContext !== 'function') {
    throw new Error('createRenderer(canvas): 需要有效的 <canvas> 元素');
  }
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) throw new Error('createRenderer: 无法获取 2D 上下文');

  const fx = createFxSystem();
  let camera = createCameraState(options.camera);
  let view = null;
  let staticFloorplan = null;
  let staticDpr = 0;
  let overlayCanvas = null;
  let overlayKey = '';
  let offscreenIndicators = [];

  let lastState = null;
  let lastScreen = null;
  let lastSeed = null;
  let lastSimNow = 0;
  let lastWasInBed = false;
  let destroyed = false;
  let errorCount = 0;
  let lastFrameTime = 0;
  let resizeObserver = null;
  let needsResize = true;
  let qualityLevel = 0;
  let frameAvg = 1 / 60;
  let frameSamples = 0;
  let lastDeviceDpr = 1;

  // ---------------- 尺寸 / DPR ----------------

  function effectiveDpr() {
    const device = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    return Math.max(1, Math.min(device, QUALITY_DPR[qualityLevel], 2));
  }

  function measureCanvas() {
    const rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : { width: 0, height: 0 };
    let cssW = canvas.clientWidth || rect.width;
    let cssH = canvas.clientHeight || rect.height;
    if (!cssW || !cssH) {
      cssW = typeof window !== 'undefined' ? window.innerWidth : 1280;
      cssH = typeof window !== 'undefined' ? window.innerHeight : 720;
    }
    return { cssW, cssH };
  }

  function resizeBackingStore(cssW, cssH, dpr) {
    const w = Math.max(1, Math.round(cssW * dpr));
    const h = Math.max(1, Math.round(cssH * dpr));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
  }

  function resolveRoom(state) {
    const id = state?.player?.roomId || state?.roomId || 'room-301';
    return getRoom(id);
  }

  function ensureResources(state, force = false) {
    const { cssW, cssH } = measureCanvas();
    const dpr = effectiveDpr();
    resizeBackingStore(cssW, cssH, dpr);

    if (force || !staticFloorplan || staticDpr !== dpr) {
      staticFloorplan = buildStaticFloorplanCanvas(FLOORPLAN, { tilePx: TILE.PX, dpr });
      staticDpr = dpr;
    }

    const nextOverlayKey = `${cssW.toFixed(1)}x${cssH.toFixed(1)}|${dpr}`;
    if (force || !overlayCanvas || overlayKey !== nextOverlayKey) {
      overlayCanvas = buildOverlayCanvas(cssW, cssH, dpr);
      overlayKey = nextOverlayKey;
    }

    const roomDef = resolveRoom(state);
    view = createView({ cssW, cssH, dpr, camera, room: roomDef });
    lastDeviceDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    needsResize = false;
    return { cssW, cssH, dpr, roomDef };
  }

  function refreshView(state) {
    const { cssW, cssH } = measureCanvas();
    const dpr = view?.dpr || effectiveDpr();
    const roomDef = resolveRoom(state || lastState);
    view = createView({ cssW, cssH, dpr, camera, room: roomDef });
    return view;
  }

  function invalidate(rebuildStatic = false) {
    if (rebuildStatic) {
      staticFloorplan = null;
      staticDpr = 0;
    }
    overlayCanvas = null;
    overlayKey = '';
    view = null;
    needsResize = true;
  }

  function handleResize() {
    needsResize = true;
    if (lastState && lastState.screen === 'game') {
      ensureResources(lastState, false);
    }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('resize', handleResize);
    if (typeof ResizeObserver !== 'undefined') {
      try {
        resizeObserver = new ResizeObserver(() => {
          needsResize = true;
        });
        resizeObserver.observe(canvas);
      } catch {
        resizeObserver = null;
      }
    }
  }

  // ---------------- 质量自适应 ----------------

  function updateQuality(dt) {
    if (!Number.isFinite(dt) || dt <= 0 || dt > 0.2) return;
    frameAvg += (dt - frameAvg) * 0.06;
    frameSamples++;
    if (frameSamples > 120 && frameAvg > 0.021 && qualityLevel < QUALITY_DPR.length - 1) {
      qualityLevel++;
      frameSamples = 0;
      frameAvg = 1 / 60;
      invalidate(true);
    }
  }

  // ---------------- 安全绘制辅助 ----------------

  function safeCall(fn, fallback = null) {
    try {
      return fn();
    } catch (err) {
      errorCount++;
      if (errorCount <= 5 && typeof console !== 'undefined') {
        console.error('[render] 图层绘制异常：', err);
      }
      return fallback;
    }
  }

  function buildEnv(state, nowSeconds, dt) {
    let simNow = Number.isFinite(state.now) ? state.now : nowSeconds;
    let now = Number(nowSeconds);
    if (!Number.isFinite(now)) now = Number.isFinite(simNow) ? simNow : 0;
    if (now > 1e6) now = now / 1000;
    if (!Number.isFinite(simNow)) simNow = now;
    else if (simNow > 1e6) simNow = simNow / 1000;

    const reducedMotion = Boolean(state.settings && state.settings.reducedMotion);
    const env = {
      view,
      layout: view,
      room: resolveRoom(state),
      state,
      now,
      simNow,
      dt,
      dpr: view.dpr,
      reducedMotion,
      nightmareVisuals: [],
      targets: [],
      offscreenTargets: [],
      pulses: null,
      repairLockUntil: 0,
    };

    env.nightmareVisuals = safeCall(() => computeNightmareVisuals(env), []) || [];
    env.targets = env.nightmareVisuals.map((v) => {
      const c = nightmareBodyCenter(v);
      return {
        x: c.x,
        y: c.y,
        hidden: v.hidden,
        dead: false,
        id: v.n && v.n.id,
        worldPos: getTargetWorldPos(v.n),
        state: v.n && v.n.state,
        targetRoomId: v.n && v.n.targetRoomId,
      };
    });

    let lock = 0;
    for (const n of state.activeNightmares || []) {
      if (n && n.statuses && Number.isFinite(n.statuses.repairLockUntil)) {
        lock = Math.max(lock, n.statuses.repairLockUntil);
      }
    }
    env.repairLockUntil = lock;
    return env;
  }

  function drawWorld(env) {
    const dpr = view.dpr;
    const shakeRaw = safeCall(() => fx.getShake(env.reducedMotion), null);
    const shakeAmp = shakeRaw && Number.isFinite(shakeRaw.amp) ? shakeRaw.amp : 1;
    const shakeX = !env.reducedMotion && shakeRaw && shakeAmp > 0.02 ? (Number(shakeRaw.x) || 0) : 0;
    const shakeY = !env.reducedMotion && shakeRaw && shakeAmp > 0.02 ? (Number(shakeRaw.y) || 0) : 0;

    // 1. 清空并填充暗纸底色
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = BG_PAPER_DARK;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // 进入世界相机空间（叠加轻微镜头震动）
    ctx.setTransform(dpr, 0, 0, dpr, shakeX * dpr, shakeY * dpr);

    // 2. 36×24 楼层静态画布映射 [-0.5, 35.5] × [-0.5, 23.5]
    safeCall(() => {
      if (!staticFloorplan || !staticFloorplan.canvas) return;
      const topLeft = worldToScreen(view, FLOOR_BOUNDS.minX, FLOOR_BOUNDS.minY);
      const drawW = FLOOR_BOUNDS.width * view.tilePx;
      const drawH = FLOOR_BOUNDS.height * view.tilePx;
      ctx.drawImage(staticFloorplan.canvas, topLeft.x, topLeft.y, drawW, drawH);
    });

    // 3. 动态房间（6 间冷凝床、气密门、应急灯、楼梯雾气）
    safeCall(() => drawRoomsDynamic(ctx, env));
    // 4. 建造/选中提示
    safeCall(() => drawPlacementHints(ctx, env));
    // 5. 化学反应连线
    safeCall(() => drawReactionLinks(ctx, env));
    // 6. 已建塔防与实验室器具
    safeCall(() => drawBuildings(ctx, env));
    // 7. 玩家与 AI 室友角色、寻路轨迹、上床提示
    safeCall(() => drawCharacters(ctx, env));
    // 8. 梦魇与爪牙
    safeCall(() => drawNightmares(ctx, env));
    offscreenIndicators = Array.isArray(env.offscreenTargets) ? env.offscreenTargets : [];
    // 9. 反应徽标与世界空间特效
    safeCall(() => drawReactionEmblems(ctx, env));
    safeCall(() => fx.drawWorld(ctx, env));

    // 10. 屏幕暗角叠加层与全屏特效（不受镜头 shake 影响）
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    safeCall(() => {
      if (overlayCanvas) ctx.drawImage(overlayCanvas, 0, 0);
    });
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    safeCall(() => fx.drawScreen(ctx, env));

    // 11. 顶层左上角交互小地图（不受镜头 shake 影响）
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    safeCall(() => drawMinimap(ctx, env));
  }

  // ---------------- 公开 API ----------------

  function render(state, nowSeconds, deltaSeconds) {
    if (destroyed) return;
    try {
      if (!state || state.screen !== 'game') {
        lastState = state || lastState;
        if (lastScreen !== 'blank') {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          lastScreen = 'blank';
        }
        return;
      }

      if (typeof window !== 'undefined' && Math.abs((window.devicePixelRatio || 1) - lastDeviceDpr) > 0.01) {
        invalidate(true);
      }

      let dt = Number(deltaSeconds);
      if (!Number.isFinite(dt) || dt < 0) dt = 0;
      if (dt > 10) dt /= 1000;
      dt = clamp(dt, 0, 0.1);
      updateQuality(dt);

      const { cssW, cssH, dpr } = ensureResources(state, needsResize);
      const rawSimNow = Number.isFinite(state.now) ? state.now : 0;
      const isNewRun =
        state.seed !== lastSeed ||
        lastScreen !== 'game' ||
        rawSimNow < lastSimNow - 1e-6;

      const inBed = Boolean(state.player && state.player.inBed);

      if (isNewRun) {
        camera = createCameraState(options.camera);
        camera = focusHomeCamera(camera, state, cssW, cssH, { immediate: true }) || camera;
        fx.reset();
        lastWasInBed = inBed;
      } else if (!lastWasInBed && inBed) {
        camera = focusHomeCamera(camera, state, cssW, cssH) || camera;
        lastWasInBed = true;
      } else {
        lastWasInBed = inBed;
      }

      lastScreen = 'game';
      lastSeed = state.seed;
      lastSimNow = rawSimNow;
      lastState = state;

      const reducedMotion = Boolean(state.settings && state.settings.reducedMotion);
      camera = stepCamera(camera, state, cssW, cssH, dt, reducedMotion) || camera;
      view = createView({ cssW, cssH, dpr, camera, room: resolveRoom(state) });

      const env = buildEnv(state, nowSeconds, dt);
      safeCall(() => {
        if (typeof fx.sync === 'function') fx.sync(env);
        fx.update(dt, env);
        if (typeof fx.getPulses === 'function') env.pulses = fx.getPulses();
      });

      drawWorld(env);
      lastFrameTime = env.now;
    } catch (err) {
      errorCount++;
      if (errorCount <= 3 && typeof console !== 'undefined') {
        console.error('[render] 渲染出现异常，已跳过本帧：', err);
      }
      try {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = BG_PAPER_DARK;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      } catch {
        /* 忽略 */
      }
    }
  }

  function resize() {
    if (destroyed) return;
    const state = lastState;
    if (state && state.screen === 'game') {
      ensureResources(state, true);
    } else {
      invalidate(false);
    }
  }

  function clientToCss(clientX, clientY) {
    const rect = canvas.getBoundingClientRect
      ? canvas.getBoundingClientRect()
      : { left: 0, top: 0, width: 0, height: 0 };
    const layoutW = canvas.clientWidth || rect.width || 1;
    const layoutH = canvas.clientHeight || rect.height || 1;
    const fxScale = rect.width ? layoutW / rect.width : 1;
    const fyScale = rect.height ? layoutH / rect.height : 1;
    return {
      x: (clientX - rect.left) * fxScale,
      y: (clientY - rect.top) * fyScale,
    };
  }

  function ensureViewForQuery(state) {
    const s = state || lastState;
    if (view) return view;
    const { cssW, cssH } = measureCanvas();
    const dpr = effectiveDpr();
    view = createView({ cssW, cssH, dpr, camera, room: resolveRoom(s) });
    return view;
  }

  function pickTile(clientX, clientY, state) {
    if (destroyed) return null;
    const s = state || lastState;
    if (!s || s.screen !== 'game') return null;
    try {
      const currentView = ensureViewForQuery(s);
      const css = clientToCss(clientX, clientY);
      if (currentView.minimapRect && isPointInMinimap(currentView.minimapRect, css.x, css.y)) {
        return {
          inMinimap: true,
          minimapWorld: minimapPointToWorld(currentView.minimapRect, css.x, css.y),
          world: null,
          worldTile: null,
          tileType: null,
          roomId: null,
          localTile: null,
          tile: null,
          buildingId: null,
          isBed: false,
          isDoor: false,
        };
      }

      const hit = screenToWorldTile(currentView, css.x, css.y);
      if (!hit) return null;

      const inOwnRoomInBed = Boolean(
        s.player &&
          s.player.inBed &&
          hit.roomId &&
          hit.roomId === s.player.roomId &&
          hit.localTile,
      );
      const tile = inOwnRoomInBed ? { x: hit.localTile.x, y: hit.localTile.y } : null;
      const building = tile
        ? (s.buildings || []).find((b) => b && b.tile && b.tile.x === tile.x && b.tile.y === tile.y)
        : null;

      let isDoor = Boolean(hit.isDoor);
      let resolvedRoomId = hit.roomId || null;
      if (
        !isDoor &&
        !tile &&
        !building &&
        s.player?.inBed &&
        s.player?.roomId &&
        hit.tileType !== TILE_TYPES.FLOOR
      ) {
        const meta = getRoomFloorMeta(s.player.roomId);
        if (meta?.doorWallWorld && hit.world) {
          const distToDoor = Math.hypot(hit.world.x - meta.doorWallWorld.x, hit.world.y - meta.doorWallWorld.y);
          if (distToDoor <= 0.88) {
            isDoor = true;
            resolvedRoomId = s.player.roomId;
          }
        }
      }

      return {
        world: hit.world,
        worldTile: hit.worldTile,
        tileType: hit.tileType,
        roomId: resolvedRoomId,
        localTile: hit.localTile ? { x: hit.localTile.x, y: hit.localTile.y } : null,
        tile,
        buildingId: building ? building.id : null,
        isBed: Boolean(hit.isBed),
        isDoor,
        inMinimap: false,
      };
    } catch {
      return null;
    }
  }

  function pickOffscreenIndicator(clientX, clientY) {
    if (destroyed || !offscreenIndicators.length) return null;
    try {
      const css = clientToCss(clientX, clientY);
      for (const item of offscreenIndicators) {
        if (!item) continue;
        if (Math.hypot(css.x - item.x, css.y - item.y) <= (item.r || 26)) {
          return { id: item.id, worldPos: item.worldPos };
        }
      }
      return null;
    } catch {
      return null;
    }
  }

  function pickMinimap(clientX, clientY) {
    if (destroyed) return null;
    try {
      const currentView = ensureViewForQuery(lastState);
      if (!currentView.minimapRect) return null;
      const css = clientToCss(clientX, clientY);
      if (!isPointInMinimap(currentView.minimapRect, css.x, css.y)) return null;
      return {
        worldPos: minimapPointToWorld(currentView.minimapRect, css.x, css.y),
        rect: currentView.minimapRect,
      };
    } catch {
      return null;
    }
  }

  function panBy(dxCss, dyCss) {
    if (destroyed) return getCamera();
    const { cssW, cssH } = measureCanvas();
    camera = panCamera(camera, dxCss, dyCss, cssW, cssH) || camera;
    refreshView(lastState);
    return getCamera();
  }

  function zoomAt(clientX, clientY, factor) {
    if (destroyed) return getCamera();
    const { cssW, cssH } = measureCanvas();
    const css = clientToCss(clientX, clientY);
    camera = zoomCameraAt(camera, css.x, css.y, factor, cssW, cssH) || camera;
    refreshView(lastState);
    return getCamera();
  }

  function focusWorld(worldPos, opts) {
    if (destroyed) return getCamera();
    const { cssW, cssH } = measureCanvas();
    camera = focusWorldCamera(camera, worldPos, cssW, cssH, opts) || camera;
    refreshView(lastState);
    return getCamera();
  }

  function focusHome(state, opts) {
    if (destroyed) return getCamera();
    const s = state || lastState;
    const { cssW, cssH } = measureCanvas();
    camera = focusHomeCamera(camera, s, cssW, cssH, opts) || camera;
    refreshView(s);
    return getCamera();
  }

  function resumeFollow() {
    if (destroyed || !camera) return getCamera();
    if (camera.manualPan && !lastState?.player?.inBed) {
      camera = { ...camera, manualPan: false, mode: 'follow' };
      refreshView(lastState);
    }
    return getCamera();
  }

  function getCamera() {
    return { ...camera };
  }

  function getLayout(state) {
    const s = state || lastState;
    if (!view) {
      if (s && s.screen === 'game') {
        try {
          ensureResources(s, false);
        } catch {
          return null;
        }
      } else {
        return null;
      }
    }
    const summary = layoutSummary(view);
    summary.canvas = {
      cssW: view.cssW,
      cssH: view.cssH,
      dpr: view.dpr,
      backingW: canvas.width,
      backingH: canvas.height,
    };
    summary.pointer = clientToCss;
    summary.projectTile = (x, y) => project(view, x, y);
    summary.unproject = (screenX, screenY) => unproject(view, screenX, screenY);
    summary.worldToScreen = (wx, wy) => worldToScreen(view, wx, wy);
    summary.screenToWorld = (sx, sy) => screenToWorld(view, sx, sy);
    summary.camera = getCamera();
    summary.quality = { level: qualityLevel, frameAvg };
    return summary;
  }

  function getPerformance() {
    return {
      fps: frameAvg > 0 ? 1 / frameAvg : 0,
      dpr: view ? view.dpr : effectiveDpr(),
      qualityLevel,
      canvas: { width: canvas.width, height: canvas.height },
      lastFrameTime,
    };
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (typeof window !== 'undefined') window.removeEventListener('resize', handleResize);
    if (resizeObserver) {
      try {
        resizeObserver.disconnect();
      } catch {
        /* 忽略 */
      }
      resizeObserver = null;
    }
    fx.reset();
    staticFloorplan = null;
    overlayCanvas = null;
    view = null;
    lastState = null;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    try {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    } catch {
      /* 忽略 */
    }
  }

  if (typeof window !== 'undefined') {
    try {
      const initial = measureCanvas();
      if (initial.cssW > 0 && initial.cssH > 0) {
        lastDeviceDpr = window.devicePixelRatio || 1;
      }
    } catch {
      /* 忽略 */
    }
  }

  return {
    resize,
    render,
    pickTile,
    pickMinimap,
    pickOffscreenIndicator,
    panBy,
    zoomAt,
    focusWorld,
    focusHome,
    resumeFollow,
    getCamera,
    getLayout,
    destroy,
    getPerformance,
  };
}

export { TILE };

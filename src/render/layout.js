// 2D 俯视投影、相机状态机与小地图几何（纯函数，零 DOM 依赖）。
//
// 坐标系契约（与 src/content/floorplan.js 严格对齐）：
//   - FLOORPLAN 为 36×24 网格，整数格 (gx, gy) 的格中心即世界坐标 { x: gx, y: gy }，
//     占据世界矩形 [gx - 0.5, gx + 0.5] × [gy - 0.5, gy + 0.5]。
//   - 楼层世界包围盒：[-0.5, 35.5] × [-0.5, 23.5]。
//   - 房间局部格 (lx, ly) 对应世界中心 { x: room.origin.x + lx, y: room.origin.y + ly }。
//   - 屏幕坐标单位为 CSS px，与 DPR 无关；tilePx = TILE.PX * zoom。

import {
  FLOORPLAN,
  ROOM_LOOKUP,
  TILE_TYPES,
  getRoom,
} from '../content/index.js';
import { clamp, damp } from './util.js';

export const TILE = Object.freeze({
  PX: 48,
  SIZE: 48,
  MIN_ZOOM: 0.22,
  MAX_ZOOM: 2.4,
});

export const FLOOR_BOUNDS = Object.freeze({
  minX: -0.5,
  maxX: FLOORPLAN.width - 0.5,
  minY: -0.5,
  maxY: FLOORPLAN.height - 0.5,
  width: FLOORPLAN.width,
  height: FLOORPLAN.height,
});

function finite(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function resolveRoomDef(roomOrId) {
  if (!roomOrId) return null;
  if (typeof roomOrId === 'string') return ROOM_LOOKUP[roomOrId] || getRoom(roomOrId);
  if (typeof roomOrId === 'object') {
    const base = roomOrId.id ? ROOM_LOOKUP[roomOrId.id] : null;
    if (base) {
      return {
        ...base,
        ...roomOrId,
        origin: roomOrId.origin || base.origin,
      };
    }
    return {
      ...roomOrId,
      origin: roomOrId.origin || { x: 0, y: 0 },
      w: Math.max(1, Math.round(finite(roomOrId.w, 6))),
      h: Math.max(1, Math.round(finite(roomOrId.h, 5))),
      doorSide: roomOrId.doorSide || 'south',
    };
  }
  return null;
}

function isPortraitMobile(cssW, cssH) {
  const viewW = Math.max(1, finite(cssW, 1280));
  const viewH = Math.max(1, finite(cssH, 720));
  return viewH > viewW && viewW <= 768;
}

function computeSafeInsets(cssW, cssH) {
  const viewW = Math.max(1, finite(cssW, 1280));
  const viewH = Math.max(1, finite(cssH, 720));
  if (isPortraitMobile(viewW, viewH)) {
    const top = Math.min(112, Math.max(90, viewH * 0.13));
    const bottom = Math.min(92, Math.max(72, viewH * 0.10));
    return { top, bottom, left: 10, right: 10, viewW, viewH, portrait: true };
  }
  const top = viewH < 520 ? Math.min(60, viewH * 0.14) : Math.min(84, viewH * 0.13);
  const bottom = viewH < 520 ? Math.min(92, viewH * 0.23) : Math.min(140, viewH * 0.21);
  const left = viewW >= 1000 ? 240 : Math.max(14, viewW * 0.04);
  const right = viewW >= 1000 ? 260 : Math.max(14, viewW * 0.04);
  return { top, bottom, left, right, viewW, viewH, portrait: false };
}

// ---------------- 相机纯函数 ----------------

export function createCameraState(opts = {}) {
  const minZoom = Math.max(0.1, finite(opts?.minZoom, TILE.MIN_ZOOM));
  const maxZoom = Math.max(minZoom, finite(opts?.maxZoom, TILE.MAX_ZOOM));
  const x = clamp(
    finite(opts?.x, FLOORPLAN.playerSpawn.x),
    FLOOR_BOUNDS.minX,
    FLOOR_BOUNDS.maxX,
  );
  const y = clamp(
    finite(opts?.y, FLOORPLAN.playerSpawn.y),
    FLOOR_BOUNDS.minY,
    FLOOR_BOUNDS.maxY,
  );
  const zoom = clamp(finite(opts?.zoom, 1), minZoom, maxZoom);
  const targetX = clamp(finite(opts?.targetX, x), FLOOR_BOUNDS.minX, FLOOR_BOUNDS.maxX);
  const targetY = clamp(finite(opts?.targetY, y), FLOOR_BOUNDS.minY, FLOOR_BOUNDS.maxY);
  const targetZoom = clamp(finite(opts?.targetZoom, zoom), minZoom, maxZoom);

  return {
    x,
    y,
    zoom,
    targetX,
    targetY,
    targetZoom,
    mode: opts?.mode || 'follow',
    manualPan: Boolean(opts?.manualPan),
    followRoomId: opts?.followRoomId ?? null,
    minZoom,
    maxZoom,
  };
}

export function clampCamera(cam, _cssW = 1280, _cssH = 720) {
  const target = cam || createCameraState();
  const minZoom = Math.max(0.1, finite(target.minZoom, TILE.MIN_ZOOM));
  const maxZoom = Math.max(minZoom, finite(target.maxZoom, TILE.MAX_ZOOM));
  target.minZoom = minZoom;
  target.maxZoom = maxZoom;
  target.zoom = clamp(finite(target.zoom, 1), minZoom, maxZoom);
  target.targetZoom = clamp(finite(target.targetZoom, target.zoom), minZoom, maxZoom);
  target.x = clamp(finite(target.x, FLOORPLAN.playerSpawn.x), FLOOR_BOUNDS.minX, FLOOR_BOUNDS.maxX);
  target.y = clamp(finite(target.y, FLOORPLAN.playerSpawn.y), FLOOR_BOUNDS.minY, FLOOR_BOUNDS.maxY);
  target.targetX = clamp(finite(target.targetX, target.x), FLOOR_BOUNDS.minX, FLOOR_BOUNDS.maxX);
  target.targetY = clamp(finite(target.targetY, target.y), FLOOR_BOUNDS.minY, FLOOR_BOUNDS.maxY);
  return target;
}

/**
 * 计算单间宿舍（房间 + 门 + 相邻走廊）的居中适配相机参数，避开顶部 HUD 与底部建造栏。
 */
export function computeRoomFitCamera(roomOrId, cssW = 1280, cssH = 720) {
  const room = resolveRoomDef(roomOrId) || getRoom('room-301');
  const { top, bottom, left, right, viewW, viewH, portrait } = computeSafeInsets(cssW, cssH);
  const minimap = computeMinimapRect(viewW, viewH);
  const effectiveLeft = portrait ? left : Math.max(left, minimap.x + minimap.w + 8);
  const safeW = Math.max(120, viewW - effectiveLeft - right);
  const safeH = Math.max(120, viewH - top - bottom);

  const spanW = portrait ? room.w + 1.15 : room.w + 2;
  const spanH = portrait ? room.h + 2.4 : room.h + 3.2;
  const maxAutoZoom = Math.min(TILE.MAX_ZOOM, 1.75);
  const zoom = clamp(
    Math.min(safeW / (spanW * TILE.PX), safeH / (spanH * TILE.PX)),
    TILE.MIN_ZOOM,
    maxAutoZoom,
  );
  const tilePx = TILE.PX * zoom;

  const focusX = room.origin.x + (room.w - 1) * 0.5 + (room.doorSide === 'west' ? -0.95 : room.doorSide === 'east' ? 0.95 : 0);
  const doorShift = room.doorSide === 'north' ? -0.95 : room.doorSide === 'south' ? 0.95 : 0;
  const focusY = room.origin.y + (room.h - 1) * 0.5 + doorShift;

  const safeCenterX = (effectiveLeft + (viewW - right)) * 0.5;
  const safeCenterY = (top + (viewH - bottom)) * 0.5;
  const x = clamp(focusX - (safeCenterX - viewW * 0.5) / tilePx, FLOOR_BOUNDS.minX, FLOOR_BOUNDS.maxX);
  const y = clamp(focusY - (safeCenterY - viewH * 0.5) / tilePx, FLOOR_BOUNDS.minY, FLOOR_BOUNDS.maxY);

  return { x, y, zoom };
}

/**
 * 计算 68×46 全楼层总览相机参数。
 */
export function computeOverviewCamera(cssW = 1280, cssH = 720) {
  const { top, bottom, viewW, viewH } = computeSafeInsets(cssW, cssH);
  const sidePad = viewW >= 1000 ? 120 : 20;
  const safeW = Math.max(120, viewW - sidePad * 2);
  const safeH = Math.max(120, viewH - top - bottom);
  const zoom = clamp(
    Math.min(safeW / (FLOOR_BOUNDS.width * TILE.PX), safeH / (FLOOR_BOUNDS.height * TILE.PX)),
    TILE.MIN_ZOOM,
    TILE.MAX_ZOOM,
  );
  const tilePx = TILE.PX * zoom;
  const centerWorldX = (FLOOR_BOUNDS.minX + FLOOR_BOUNDS.maxX) * 0.5;
  const centerWorldY = (FLOOR_BOUNDS.minY + FLOOR_BOUNDS.maxY) * 0.5;
  const safeCenterY = (top + (viewH - bottom)) * 0.5;
  const y = clamp(centerWorldY - (safeCenterY - viewH * 0.5) / tilePx, FLOOR_BOUNDS.minY, FLOOR_BOUNDS.maxY);
  return { x: centerWorldX, y, zoom };
}

export function stepCamera(cam, state, cssW = 1280, cssH = 720, dt = 1 / 60, reducedMotion = false) {
  const next = cam || createCameraState();
  const inBed = Boolean(state?.player?.inBed && state?.player?.roomId);

  if (!next.manualPan) {
    if (inBed) {
      const fit = computeRoomFitCamera(state.player.roomId, cssW, cssH);
      next.targetX = fit.x;
      next.targetY = fit.y;
      next.targetZoom = fit.zoom;
      next.mode = 'room';
      next.followRoomId = state.player.roomId;
    } else {
      const pos = state?.player?.pos || FLOORPLAN.playerSpawn;
      next.targetX = finite(pos.x, FLOORPLAN.playerSpawn.x);
      next.targetY = finite(pos.y, FLOORPLAN.playerSpawn.y);
      const roamZoom = isPortraitMobile(cssW, cssH) ? 0.80 : 1.05;
      next.targetZoom = clamp(roamZoom, next.minZoom ?? TILE.MIN_ZOOM, next.maxZoom ?? TILE.MAX_ZOOM);
      next.mode = 'follow';
      next.followRoomId = null;
    }
  } else {
    next.mode = 'manual';
  }

  clampCamera(next, cssW, cssH);

  const stepDt = clamp(finite(dt, 1 / 60), 0, 0.25);
  if (stepDt > 0) {
    const posLambda = reducedMotion ? 28 : 9.5;
    const zoomLambda = reducedMotion ? 28 : 8.5;
    next.x = damp(next.x, next.targetX, posLambda, stepDt);
    next.y = damp(next.y, next.targetY, posLambda, stepDt);
    next.zoom = damp(next.zoom, next.targetZoom, zoomLambda, stepDt);
    if (Math.abs(next.targetX - next.x) < 1e-4) next.x = next.targetX;
    if (Math.abs(next.targetY - next.y) < 1e-4) next.y = next.targetY;
    if (Math.abs(next.targetZoom - next.zoom) < 1e-4) next.zoom = next.targetZoom;
  }

  return clampCamera(next, cssW, cssH);
}

export function panCamera(cam, dxCss, dyCss, cssW = 1280, cssH = 720) {
  const next = clampCamera(cam || createCameraState(), cssW, cssH);
  const dx = finite(dxCss, 0);
  const dy = finite(dyCss, 0);
  const tilePx = TILE.PX * next.zoom;
  if (tilePx > 0) {
    next.x -= dx / tilePx;
    next.y -= dy / tilePx;
    next.targetX = next.x;
    next.targetY = next.y;
  }
  next.manualPan = true;
  next.mode = 'manual';
  return clampCamera(next, cssW, cssH);
}

export function zoomCameraAt(cam, screenX, screenY, factor, cssW = 1280, cssH = 720) {
  const next = clampCamera(cam || createCameraState(), cssW, cssH);
  const viewW = Math.max(1, finite(cssW, 1280));
  const viewH = Math.max(1, finite(cssH, 720));
  const sx = finite(screenX, viewW * 0.5);
  const sy = finite(screenY, viewH * 0.5);
  const mult = finite(factor, 1);
  if (mult <= 0) return next;

  const oldTilePx = TILE.PX * next.zoom;
  const anchorWorldX = next.x + (sx - viewW * 0.5) / oldTilePx;
  const anchorWorldY = next.y + (sy - viewH * 0.5) / oldTilePx;

  const nextZoom = clamp(next.zoom * mult, next.minZoom, next.maxZoom);
  const nextTilePx = TILE.PX * nextZoom;

  next.zoom = nextZoom;
  next.targetZoom = nextZoom;
  next.x = anchorWorldX - (sx - viewW * 0.5) / nextTilePx;
  next.y = anchorWorldY - (sy - viewH * 0.5) / nextTilePx;
  next.targetX = next.x;
  next.targetY = next.y;
  next.manualPan = true;
  next.mode = 'manual';

  return clampCamera(next, viewW, viewH);
}

export function focusWorldCamera(cam, worldPos, cssW = 1280, cssH = 720, opts = {}) {
  const next = clampCamera(cam || createCameraState(), cssW, cssH);
  next.targetX = finite(worldPos?.x, next.x);
  next.targetY = finite(worldPos?.y, next.y);
  if (Number.isFinite(opts?.zoom)) {
    next.targetZoom = clamp(opts.zoom, next.minZoom, next.maxZoom);
  }
  next.manualPan = opts?.manualPan ?? true;
  next.mode = next.manualPan ? 'manual' : 'focus';
  if (opts?.immediate) {
    next.x = next.targetX;
    next.y = next.targetY;
    next.zoom = next.targetZoom;
  }
  return clampCamera(next, cssW, cssH);
}

export function focusHomeCamera(cam, state, cssW = 1280, cssH = 720, opts = {}) {
  const next = clampCamera(cam || createCameraState(), cssW, cssH);
  next.manualPan = false;
  const inBed = Boolean(state?.player?.inBed && state?.player?.roomId);
  if (inBed) {
    const fit = computeRoomFitCamera(state.player.roomId, cssW, cssH);
    next.targetX = fit.x;
    next.targetY = fit.y;
    next.targetZoom = fit.zoom;
    next.mode = 'room';
    next.followRoomId = state.player.roomId;
  } else {
    const pos = state?.player?.pos || FLOORPLAN.playerSpawn;
    next.targetX = finite(pos.x, FLOORPLAN.playerSpawn.x);
    next.targetY = finite(pos.y, FLOORPLAN.playerSpawn.y);
    const roamZoom = isPortraitMobile(cssW, cssH) ? 0.80 : 1.05;
    next.targetZoom = clamp(roamZoom, next.minZoom, next.maxZoom);
    next.mode = 'follow';
    next.followRoomId = null;
  }
  if (opts?.immediate) {
    next.x = next.targetX;
    next.y = next.targetY;
    next.zoom = next.targetZoom;
  }
  return clampCamera(next, cssW, cssH);
}

// ---------------- 小地图几何纯函数 ----------------

/**
 * 计算小地图在左上角（顶部 HUD 下方）的矩形区域。
 * 严格保证 x + w <= cssW * 0.245，在所有视口下完全避开屏幕中央 25%–75% × 30%–70% 区域。
 */
export function computeMinimapRect(cssW = 1280, cssH = 720) {
  const viewW = Math.max(1, finite(cssW, 1280));
  const viewH = Math.max(1, finite(cssH, 720));
  const pad = Math.round(clamp(Math.min(viewW, viewH) * 0.014, 5, 11));
  const x = Math.round(clamp(viewW * 0.011, 4, 14));
  const y = isPortraitMobile(viewW, viewH) && viewH >= 640
    ? 102
    : (viewH < 480 ? 54 : 84);
  const headerH = viewH < 480 ? 14 : 18;
  const maxRight = viewW * 0.245;
  const maxW = Math.max(24, Math.floor(maxRight - x));
  const desiredW = Math.round(clamp(viewW * 0.165, 112, 234));
  let w = Math.min(desiredW, maxW);

  let mapW = Math.max(12, w - pad * 2);
  let mapH = Math.max(8, Math.round(mapW * (FLOOR_BOUNDS.height / FLOOR_BOUNDS.width)));
  let h = pad * 2 + headerH + mapH;

  const maxH = Math.max(36, Math.floor(viewH * 0.28));
  if (h > maxH) {
    mapH = Math.max(8, maxH - pad * 2 - headerH);
    mapW = Math.max(12, Math.round(mapH * (FLOOR_BOUNDS.width / FLOOR_BOUNDS.height)));
    w = Math.min(maxW, mapW + pad * 2);
    mapW = Math.max(12, w - pad * 2);
    mapH = Math.max(8, Math.round(mapW * (FLOOR_BOUNDS.height / FLOOR_BOUNDS.width)));
    h = pad * 2 + headerH + mapH;
  }

  return {
    x,
    y,
    w,
    h,
    pad,
    headerH,
    mapX: x + pad,
    mapY: y + pad + headerH,
    mapW,
    mapH,
  };
}

function getMinimapInnerBox(rect) {
  const pad = finite(rect?.pad, 8);
  const headerH = finite(rect?.headerH, 0);
  const bx = finite(rect?.mapX, rect.x + pad);
  const by = finite(rect?.mapY, rect.y + pad + headerH);
  const bw = Math.max(1, finite(rect?.mapW, rect.w - pad * 2));
  const bh = Math.max(1, finite(rect?.mapH, rect.h - pad * 2 - headerH));
  return { bx, by, bw, bh };
}

export function isPointInMinimap(rect, sx, sy) {
  if (!rect || !Number.isFinite(sx) || !Number.isFinite(sy)) return false;
  return sx >= rect.x && sx <= rect.x + rect.w && sy >= rect.y && sy <= rect.y + rect.h;
}

export function worldToMinimapPoint(rect, wx, wy) {
  if (!rect) return { x: 0, y: 0 };
  const { bx, by, bw, bh } = getMinimapInnerBox(rect);
  const u = (finite(wx, 0) - FLOOR_BOUNDS.minX) / FLOOR_BOUNDS.width;
  const v = (finite(wy, 0) - FLOOR_BOUNDS.minY) / FLOOR_BOUNDS.height;
  return {
    x: bx + u * bw,
    y: by + v * bh,
  };
}

export function minimapPointToWorld(rect, sx, sy) {
  if (!rect) return { x: FLOORPLAN.playerSpawn.x, y: FLOORPLAN.playerSpawn.y };
  const { bx, by, bw, bh } = getMinimapInnerBox(rect);
  const u = clamp((finite(sx, bx) - bx) / bw, 0, 1);
  const v = clamp((finite(sy, by) - by) / bh, 0, 1);
  return {
    x: FLOOR_BOUNDS.minX + u * FLOOR_BOUNDS.width,
    y: FLOOR_BOUNDS.minY + v * FLOOR_BOUNDS.height,
  };
}

// ---------------- 视图快照与 2D 投影 ----------------

export function createView({ cssW = 1280, cssH = 720, dpr = 1, camera = null, room = null } = {}) {
  const viewW = Math.max(1, finite(cssW, 1280));
  const viewH = Math.max(1, finite(cssH, 720));
  const viewDpr = Math.max(1, finite(dpr, 1));
  const resolvedRoom = resolveRoomDef(room);

  let camX;
  let camY;
  let zoom;
  if (camera) {
    zoom = clamp(finite(camera.zoom, 1), TILE.MIN_ZOOM, TILE.MAX_ZOOM);
    camX = clamp(finite(camera.x, FLOORPLAN.playerSpawn.x), FLOOR_BOUNDS.minX, FLOOR_BOUNDS.maxX);
    camY = clamp(finite(camera.y, FLOORPLAN.playerSpawn.y), FLOOR_BOUNDS.minY, FLOOR_BOUNDS.maxY);
  } else if (resolvedRoom) {
    const fit = computeRoomFitCamera(resolvedRoom, viewW, viewH);
    camX = fit.x;
    camY = fit.y;
    zoom = fit.zoom;
  } else {
    camX = FLOORPLAN.playerSpawn.x;
    camY = FLOORPLAN.playerSpawn.y;
    zoom = 1;
  }

  const tilePx = TILE.PX * zoom;
  const halfWWorld = (viewW * 0.5) / tilePx;
  const halfHWorld = (viewH * 0.5) / tilePx;
  const viewportWorld = Object.freeze({
    minX: camX - halfWWorld,
    maxX: camX + halfWWorld,
    minY: camY - halfHWorld,
    maxY: camY + halfHWorld,
  });

  const minimapRect = Object.freeze(computeMinimapRect(viewW, viewH));
  const insets = computeSafeInsets(viewW, viewH);
  const safeLeft = insets.portrait ? insets.left : Math.max(insets.left, minimapRect.x + minimapRect.w + 8);
  const safeRight = Math.max(safeLeft + 1, viewW - insets.right);
  const safeTop = insets.top;
  const safeBottom = Math.max(safeTop + 1, viewH - insets.bottom);
  const safe = Object.freeze({
    x: safeLeft,
    y: safeTop,
    w: safeRight - safeLeft,
    h: safeBottom - safeTop,
  });

  const roomOrigin = resolvedRoom
    ? Object.freeze({ x: resolvedRoom.origin.x, y: resolvedRoom.origin.y })
    : null;

  return Object.freeze({
    version: 2,
    mode: '2d-topdown',
    cssW: viewW,
    cssH: viewH,
    dpr: viewDpr,
    camX,
    camY,
    zoom,
    tilePx,
    worldW: FLOOR_BOUNDS.width,
    worldH: FLOOR_BOUNDS.height,
    roomId: resolvedRoom ? resolvedRoom.id : null,
    roomW: resolvedRoom ? resolvedRoom.w : 0,
    roomH: resolvedRoom ? resolvedRoom.h : 0,
    roomOrigin,
    viewportWorld,
    minimapRect,
    safe,
  });
}

export const createLayout = createView;

export function worldToScreen(view, wx, wy) {
  if (!view) return { x: 0, y: 0 };
  return {
    x: view.cssW * 0.5 + (wx - view.camX) * view.tilePx,
    y: view.cssH * 0.5 + (wy - view.camY) * view.tilePx,
  };
}

export function screenToWorld(view, sx, sy) {
  if (!view) return { x: 0, y: 0 };
  return {
    x: view.camX + (sx - view.cssW * 0.5) / view.tilePx,
    y: view.camY + (sy - view.cssH * 0.5) / view.tilePx,
  };
}

export function screenToWorldTile(view, sx, sy) {
  if (!view || !Number.isFinite(sx) || !Number.isFinite(sy)) return null;
  const world = screenToWorld(view, sx, sy);
  if (
    world.x < FLOOR_BOUNDS.minX ||
    world.x >= FLOOR_BOUNDS.maxX ||
    world.y < FLOOR_BOUNDS.minY ||
    world.y >= FLOOR_BOUNDS.maxY
  ) {
    return null;
  }
  const gx = Math.floor(world.x + 0.5);
  const gy = Math.floor(world.y + 0.5);
  if (gx < 0 || gx >= FLOORPLAN.width || gy < 0 || gy >= FLOORPLAN.height) {
    return null;
  }
  const cell = FLOORPLAN.grid[gy][gx];
  const tileType = cell ? cell.type : TILE_TYPES.VOID;
  const roomId = cell ? cell.roomId : null;
  const room = roomId ? ROOM_LOOKUP[roomId] : null;
  const localTile = room ? { x: gx - room.origin.x, y: gy - room.origin.y } : null;
  return {
    world,
    worldTile: { x: gx, y: gy },
    tileType,
    roomId,
    localTile,
    isBed: tileType === TILE_TYPES.BED,
    isDoor: tileType === TILE_TYPES.DOOR,
  };
}

export function screenToRoomTile(view, sx, sy, roomOrId) {
  if (!view || !Number.isFinite(sx) || !Number.isFinite(sy)) return null;
  const room = resolveRoomDef(roomOrId || view.roomId) || (view.roomOrigin
    ? { w: view.roomW, h: view.roomH, origin: view.roomOrigin }
    : null);
  if (!room || !room.origin || room.w <= 0 || room.h <= 0) return null;

  const world = screenToWorld(view, sx, sy);
  const fx = world.x - room.origin.x;
  const fy = world.y - room.origin.y;
  if (fx < -0.5 || fx >= room.w - 0.5 || fy < -0.5 || fy >= room.h - 0.5) {
    return null;
  }
  const lx = Math.floor(fx + 0.5);
  const ly = Math.floor(fy + 0.5);
  if (lx < 0 || lx >= room.w || ly < 0 || ly >= room.h) return null;
  return {
    tile: { x: lx, y: ly },
    fx,
    fy,
    worldTile: { x: room.origin.x + lx, y: room.origin.y + ly },
  };
}

export function screenToTile(view, sx, sy, roomOrId = null) {
  if (!view || !Number.isFinite(sx) || !Number.isFinite(sy)) return null;
  if (roomOrId || view.roomId) {
    return screenToRoomTile(view, sx, sy, roomOrId || view.roomId);
  }
  const hit = screenToWorldTile(view, sx, sy);
  if (!hit) return null;
  return {
    tile: hit.localTile || hit.worldTile,
    fx: hit.world.x,
    fy: hit.world.y,
    worldTile: hit.worldTile,
  };
}

export function project(view, lx, ly) {
  const ox = view?.roomOrigin?.x ?? 0;
  const oy = view?.roomOrigin?.y ?? 0;
  return worldToScreen(view, ox + lx, oy + ly);
}

export function unproject(view, sx, sy) {
  const ox = view?.roomOrigin?.x ?? 0;
  const oy = view?.roomOrigin?.y ?? 0;
  const world = screenToWorld(view, sx, sy);
  return { x: world.x - ox, y: world.y - oy };
}

export function worldTileToScreenRect(view, gx, gy) {
  const tl = worldToScreen(view, gx - 0.5, gy - 0.5);
  const w = view ? view.tilePx : TILE.PX;
  return {
    x: tl.x,
    y: tl.y,
    w,
    h: w,
    cx: tl.x + w * 0.5,
    cy: tl.y + w * 0.5,
  };
}

export function localTileToScreenRect(view, roomOrId, lx, ly) {
  const room = resolveRoomDef(roomOrId || view?.roomId);
  const ox = room?.origin?.x ?? view?.roomOrigin?.x ?? 0;
  const oy = room?.origin?.y ?? view?.roomOrigin?.y ?? 0;
  return worldTileToScreenRect(view, ox + lx, oy + ly);
}

export function worldTileCenter(view, gx, gy) {
  return worldToScreen(view, gx, gy);
}

export function tileCenter(view, lx, ly) {
  return project(view, lx, ly);
}

export function tilePolygon(view, lx, ly, inset = 0) {
  return [
    project(view, lx - 0.5 + inset, ly - 0.5 + inset),
    project(view, lx + 0.5 - inset, ly - 0.5 + inset),
    project(view, lx + 0.5 - inset, ly + 0.5 - inset),
    project(view, lx - 0.5 + inset, ly + 0.5 - inset),
  ];
}

export function rangeCircle(view, wx, wy, radiusTiles) {
  const c = worldToScreen(view, wx, wy);
  return {
    x: c.x,
    y: c.y,
    r: Math.max(0, finite(radiusTiles, 0)) * (view ? view.tilePx : TILE.PX),
  };
}

export function tracePolygon(ctx, points, close = true) {
  if (!ctx || !points || !points.length) return;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i += 1) {
    ctx.lineTo(points[i].x, points[i].y);
  }
  if (close) ctx.closePath();
}

export function layoutSummary(view) {
  if (!view) return null;
  return {
    version: view.version,
    mode: view.mode,
    canvas: { cssW: view.cssW, cssH: view.cssH, dpr: view.dpr },
    camera: { x: view.camX, y: view.camY, zoom: view.zoom, tilePx: view.tilePx },
    world: { width: view.worldW, height: view.worldH },
    room: view.roomId
      ? { id: view.roomId, w: view.roomW, h: view.roomH, origin: view.roomOrigin }
      : null,
    viewportWorld: view.viewportWorld,
    minimapRect: view.minimapRect,
    safe: view.safe,
  };
}

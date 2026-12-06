// 2D 俯视渲染坐标与双向投影自检（无需 DOM）：
//   node src/render/selfcheck.mjs
// 覆盖：worldToScreen/screenToWorld 往返、68×46 全格与 12 间房 pickTile 双向反算、
//       越界判空、DPR 无关性、锚点缩放不变性、平移动作、小地图安全区与坐标映射。

import assert from 'node:assert/strict';
import { FLOORPLAN, ROOMS, localToWorld } from '../content/index.js';
import {
  TILE,
  FLOOR_BOUNDS,
  createCameraState,
  createView,
  createLayout,
  computeRoomFitCamera,
  computeOverviewCamera,
  panCamera,
  zoomCameraAt,
  worldToScreen,
  screenToWorld,
  screenToWorldTile,
  screenToRoomTile,
  screenToTile,
  project,
  unproject,
  worldTileToScreenRect,
  localTileToScreenRect,
  worldTileCenter,
  tileCenter,
  tilePolygon,
  rangeCircle,
  computeMinimapRect,
  isPointInMinimap,
  worldToMinimapPoint,
  minimapPointToWorld,
  layoutSummary,
} from './layout.js';

const VIEWPORTS = [
  { cssW: 320, cssH: 568 },
  { cssW: 360, cssH: 740 },
  { cssW: 390, cssH: 844 },
  { cssW: 430, cssH: 932 },
  { cssW: 844, cssH: 390 },
  { cssW: 1280, cssH: 720 },
  { cssW: 1920, cssH: 1080 },
  { cssW: 2560, cssH: 1440 },
];

let checks = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  checks += 1;
}

function close(a, b, eps, msg) {
  assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} vs ${b}`);
  checks += 1;
}

// 1) 36×24 全楼层格：worldToScreen <-> screenToWorld 与 screenToWorldTile 双向精确反算
for (const vp of VIEWPORTS) {
  const ov = computeOverviewCamera(vp.cssW, vp.cssH);
  const cam = createCameraState(ov);
  const view = createView({ cssW: vp.cssW, cssH: vp.cssH, dpr: 2, camera: cam });
  ok(view.version === 2 && view.mode === '2d-topdown', '视图版本与模式');
  ok(Object.isFrozen(view), '视图快照应不可变');

  for (let gy = 0; gy < FLOORPLAN.height; gy += 1) {
    for (let gx = 0; gx < FLOORPLAN.width; gx += 1) {
      const sc = worldTileCenter(view, gx, gy);
      const backWorld = screenToWorld(view, sc.x, sc.y);
      close(backWorld.x, gx, 1e-9, `screenToWorld x @${vp.cssW}`);
      close(backWorld.y, gy, 1e-9, `screenToWorld y @${vp.cssW}`);

      const hit = screenToWorldTile(view, sc.x, sc.y);
      ok(hit && hit.worldTile.x === gx && hit.worldTile.y === gy, `pick worldTile ${gx},${gy}`);
      ok(hit.tileType === FLOORPLAN.grid[gy][gx].type, `tileType 对齐 ${gx},${gy}`);

      const rect = worldTileToScreenRect(view, gx, gy);
      close(rect.cx, sc.x, 1e-9, 'worldTileToScreenRect cx');
      close(rect.cy, sc.y, 1e-9, 'worldTileToScreenRect cy');
      close(rect.w, view.tilePx, 1e-9, 'worldTileToScreenRect w');
    }
  }
}

// 2) 6 间宿舍：createLayout / screenToRoomTile / project / unproject / localTileToScreenRect
for (const room of ROOMS) {
  const view = createLayout({ cssW: 1280, cssH: 720, room, dpr: 2 });
  for (let ly = 0; ly < room.h; ly += 1) {
    for (let lx = 0; lx < room.w; lx += 1) {
      const c = tileCenter(view, lx, ly);
      const localBack = unproject(view, c.x, c.y);
      close(localBack.x, lx, 1e-9, `${room.id} unproject x`);
      close(localBack.y, ly, 1e-9, `${room.id} unproject y`);

      const hit = screenToRoomTile(view, c.x, c.y, room);
      ok(hit && hit.tile.x === lx && hit.tile.y === ly, `${room.id} screenToRoomTile ${lx},${ly}`);

      const hitAlias = screenToTile(view, c.x, c.y);
      ok(hitAlias && hitAlias.tile.x === lx && hitAlias.tile.y === ly, `${room.id} screenToTile`);

      const worldExpected = localToWorld(room, { x: lx, y: ly });
      const worldHit = screenToWorldTile(view, c.x, c.y);
      ok(
        worldHit &&
          worldHit.worldTile.x === worldExpected.x &&
          worldHit.worldTile.y === worldExpected.y,
        `${room.id} 局部与世界格一致`,
      );

      const lRect = localTileToScreenRect(view, room, lx, ly);
      close(lRect.cx, c.x, 1e-9, 'localTileToScreenRect cx');
      close(lRect.cy, c.y, 1e-9, 'localTileToScreenRect cy');
    }
  }
}

// 3) 越界返回 null；边界内侧贴边点命中
{
  const view = createView({ cssW: 1280, cssH: 720, room: ROOMS[0], dpr: 1 });
  const maxXEdge = FLOORPLAN.width - 0.49;
  const maxYEdge = FLOORPLAN.height - 0.49;
  const outsideWorld = [
    worldToScreen(view, -0.51, 5),
    worldToScreen(view, maxXEdge, 5),
    worldToScreen(view, 5, -0.51),
    worldToScreen(view, 5, maxYEdge),
  ];
  for (const p of outsideWorld) {
    ok(screenToWorldTile(view, p.x, p.y) === null, `世界越界应返回 null: ${p.x},${p.y}`);
  }

  for (const [gx, gy] of [
    [0, 0],
    [FLOORPLAN.width - 1, 0],
    [0, FLOORPLAN.height - 1],
    [FLOORPLAN.width - 1, FLOORPLAN.height - 1],
  ]) {
    const insideCorner = worldToScreen(view, gx + (gx === 0 ? -0.49 : 0.49), gy + (gy === 0 ? -0.49 : 0.49));
    const hit = screenToWorldTile(view, insideCorner.x, insideCorner.y);
    ok(hit && hit.worldTile.x === gx && hit.worldTile.y === gy, `角格边界命中 ${gx},${gy}`);
  }

  const outsideRoom = [
    project(view, -0.51, 2),
    project(view, ROOMS[0].w - 0.5, 2),
    project(view, 2, -0.51),
    project(view, 2, ROOMS[0].h - 0.5),
  ];
  for (const p of outsideRoom) {
    ok(screenToRoomTile(view, p.x, p.y, ROOMS[0]) === null, '房间越界应返回 null');
  }
}

// 4) DPR 无关性与 clientToCss 坐标转换验证
{
  const v1 = createView({ cssW: 1280, cssH: 720, room: ROOMS[0], dpr: 1 });
  const v2 = createView({ cssW: 1280, cssH: 720, room: ROOMS[0], dpr: 2 });
  close(v1.tilePx, v2.tilePx, 1e-12, 'DPR 不影响 tilePx');
  const p1 = worldTileCenter(v1, 17, 11);
  const p2 = worldTileCenter(v2, 17, 11);
  close(p1.x, p2.x, 1e-12, 'DPR 不影响屏幕 x');
  close(p1.y, p2.y, 1e-12, 'DPR 不影响屏幕 y');

  const rect = { left: 34, top: 18, width: 1280 * 1.25, height: 720 * 1.25 };
  const target = worldTileCenter(v1, 17, 9);
  const clientX = rect.left + target.x * 1.25;
  const clientY = rect.top + target.y * 1.25;
  const cssX = (clientX - rect.left) * (1280 / rect.width);
  const cssY = (clientY - rect.top) * (720 / rect.height);
  const hit = screenToWorldTile(v1, cssX, cssY);
  ok(hit && hit.worldTile.x === 17 && hit.worldTile.y === 9, 'CSS transform 缩放后 pickTile 命中');
}

// 5) 缩放锚点不变性与平移动作
{
  const cam = createCameraState({ x: 17, y: 11, zoom: 1 });
  const anchorSx = 420;
  const anchorSy = 290;
  const vBefore = createView({ cssW: 1280, cssH: 720, camera: cam });
  const wBefore = screenToWorld(vBefore, anchorSx, anchorSy);

  zoomCameraAt(cam, anchorSx, anchorSy, 1.5, 1280, 720);
  const vAfter = createView({ cssW: 1280, cssH: 720, camera: cam });
  const wAfter = screenToWorld(vAfter, anchorSx, anchorSy);
  close(wAfter.x, wBefore.x, 1e-9, 'zoomCameraAt 保持光标世界 x 不变');
  close(wAfter.y, wBefore.y, 1e-9, 'zoomCameraAt 保持光标世界 y 不变');

  const ptBefore = worldToScreen(vAfter, 17, 11);
  panCamera(cam, 80, -45, 1280, 720);
  const vPanned = createView({ cssW: 1280, cssH: 720, camera: cam });
  const ptAfter = worldToScreen(vPanned, 17, 11);
  close(ptAfter.x - ptBefore.x, 80, 1e-9, 'panCamera dx 精确匹配');
  close(ptAfter.y - ptBefore.y, -45, 1e-9, 'panCamera dy 精确匹配');
}

// 6) 小地图安全区与坐标双向映射
for (const vp of VIEWPORTS) {
  const mm = computeMinimapRect(vp.cssW, vp.cssH);
  ok(mm.x + mm.w <= vp.cssW * 0.245 + 1e-9, `小地图右边界避开中央区 @${vp.cssW}x${vp.cssH}`);
  ok(mm.w > 0 && mm.h > 0, '小地图尺寸有效');
  ok(isPointInMinimap(mm, mm.x + mm.w * 0.5, mm.y + mm.h * 0.5), '小地图中心命中');
  ok(!isPointInMinimap(mm, vp.cssW * 0.5, vp.cssH * 0.5), '屏幕中央不命中 minimap');

  for (const [wx, wy] of [
    [FLOOR_BOUNDS.minX, FLOOR_BOUNDS.minY],
    [17, 11],
    [FLOOR_BOUNDS.maxX, FLOOR_BOUNDS.maxY],
  ]) {
    const mp = worldToMinimapPoint(mm, wx, wy);
    const back = minimapPointToWorld(mm, mp.x, mp.y);
    close(back.x, wx, 1e-9, `minimap roundtrip x @${vp.cssW}`);
    close(back.y, wy, 1e-9, `minimap roundtrip y @${vp.cssW}`);
  }
}

// 7) 射程圆、多边形与布局摘要
{
  const fit = computeRoomFitCamera(ROOMS[2], 1280, 720);
  const view = createView({ cssW: 1280, cssH: 720, camera: createCameraState(fit), room: ROOMS[2] });
  const poly = tilePolygon(view, 2, 2, 0.05);
  const center = tileCenter(view, 2, 2);
  ok(
    center.x > poly[0].x && center.x < poly[1].x && center.y > poly[0].y && center.y < poly[2].y,
    '格中心位于格子多边形内部',
  );
  const rc = rangeCircle(view, 17, 11, 3);
  close(rc.r, 3 * TILE.PX * view.zoom, 1e-9, 'rangeCircle 半径');
  const sum = layoutSummary(view);
  ok(sum && sum.version === 2 && sum.minimapRect && sum.viewportWorld, 'layoutSummary 字段完整');
}

console.log(`render selfcheck: ${checks} 项 2D 投影与坐标反算断言全部通过`);

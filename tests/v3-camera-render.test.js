// v3.0 Phase 2：2D 俯视相机跟随/聚焦/缩放平移、小地图坐标映射、安全区与绘制单测。
// 运行：node --test tests/v3-camera-render.test.js

import test from 'node:test';
import assert from 'node:assert/strict';

import { FLOORPLAN, ROOMS, TILE_TYPES, getRoomFloorMeta, localToWorld } from '../src/content/index.js';
import { createRun } from '../src/game/index.js';
import {
  TILE,
  FLOOR_BOUNDS,
  createCameraState,
  clampCamera,
  computeRoomFitCamera,
  computeOverviewCamera,
  stepCamera,
  panCamera,
  zoomCameraAt,
  focusWorldCamera,
  focusHomeCamera,
  createView,
  worldToScreen,
  screenToWorld,
  screenToWorldTile,
  screenToRoomTile,
  worldTileToScreenRect,
  localTileToScreenRect,
  rangeCircle,
  computeMinimapRect,
  isPointInMinimap,
  worldToMinimapPoint,
  minimapPointToWorld,
} from '../src/render/layout.js';
import { drawMinimap } from '../src/render/minimap.js';

function createMockCtx() {
  const texts = [];
  const calls = [];
  return {
    texts,
    calls,
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save() { calls.push('save'); },
    restore() { calls.push('restore'); },
    beginPath() { calls.push('beginPath'); },
    closePath() { calls.push('closePath'); },
    moveTo() {},
    lineTo() {},
    rect() {},
    arc() { calls.push('arc'); },
    clip() { calls.push('clip'); },
    fill() { calls.push('fill'); },
    stroke() { calls.push('stroke'); },
    fillRect() { calls.push('fillRect'); },
    strokeRect() { calls.push('strokeRect'); },
    fillText(text, x, y) { texts.push({ text: String(text), x, y }); },
  };
}

test('2D 俯视投影公式与 world/room 双向反算严格一致', () => {
  const stairsPos = FLOORPLAN.stairs.spawn;
  const view = createView({
    cssW: 1280,
    cssH: 720,
    dpr: 2,
    camera: createCameraState({ x: stairsPos.x, y: stairsPos.y, zoom: 1.25 }),
    room: ROOMS[0],
  });

  assert.equal(view.version, 2);
  assert.equal(view.mode, '2d-topdown');
  assert.equal(view.tilePx, TILE.PX * 1.25);

  const p = worldToScreen(view, stairsPos.x, stairsPos.y);
  assert.ok(Math.abs(p.x - 640) < 1e-9);
  assert.ok(Math.abs(p.y - 360) < 1e-9);

  const back = screenToWorld(view, p.x, p.y);
  assert.ok(Math.abs(back.x - stairsPos.x) < 1e-9);
  assert.ok(Math.abs(back.y - stairsPos.y) < 1e-9);

  const worldHit = screenToWorldTile(view, p.x, p.y);
  assert.deepEqual(worldHit.worldTile, { x: stairsPos.x, y: stairsPos.y });
  assert.equal(worldHit.tileType, TILE_TYPES.STAIRS);

  const meta = getRoomFloorMeta('room-301');
  const bedScreen = worldToScreen(view, meta.bedTilesWorld[0].x, meta.bedTilesWorld[0].y);
  const bedHit = screenToWorldTile(view, bedScreen.x, bedScreen.y);
  assert.equal(bedHit.isBed, true);
  assert.equal(bedHit.roomId, 'room-301');
  assert.deepEqual(bedHit.localTile, { x: 0, y: 0 });

  const doorScreen = worldToScreen(view, meta.doorWallWorld.x, meta.doorWallWorld.y);
  const doorHit = screenToWorldTile(view, doorScreen.x, doorScreen.y);
  assert.equal(doorHit.isDoor, true);
  assert.equal(doorHit.roomId, 'room-301');

  const localPos = { x: 4, y: 2 };
  const worldPos = localToWorld('room-301', localPos);
  const localScreen = worldToScreen(view, worldPos.x, worldPos.y);
  const roomHit = screenToRoomTile(view, localScreen.x, localScreen.y, 'room-301');
  assert.deepEqual(roomHit.tile, localPos);
  assert.deepEqual(roomHit.worldTile, worldPos);

  const wRect = worldTileToScreenRect(view, worldPos.x, worldPos.y);
  const lRect = localTileToScreenRect(view, 'room-301', localPos.x, localPos.y);
  assert.ok(Math.abs(wRect.x - lRect.x) < 1e-9);
  assert.ok(Math.abs(wRect.y - lRect.y) < 1e-9);

  const rc = rangeCircle(view, 17, 11, 2.5);
  assert.ok(Math.abs(rc.r - 2.5 * view.tilePx) < 1e-9);

  const outLeft = worldToScreen(view, -0.51, 10);
  const outRight = worldToScreen(view, FLOORPLAN.width - 0.5, 10);
  assert.equal(screenToWorldTile(view, outLeft.x, outLeft.y), null);
  assert.equal(screenToWorldTile(view, outRight.x, outRight.y), null);
});

test('相机跟随、上床聚焦、手动拖拽与 reducedMotion 收敛行为', () => {
  const state = createRun({ seed: 11, autoBed: false });
  const cam = createCameraState();

  // 未上床时跟随 player.pos 且 targetZoom ~ 1.05
  state.player.pos = { x: 10.5, y: 9.0 };
  for (let i = 0; i < 40; i += 1) {
    stepCamera(cam, state, 1280, 720, 0.05, false);
  }
  assert.equal(cam.mode, 'follow');
  assert.ok(Math.abs(cam.x - 10.5) < 0.05);
  assert.ok(Math.abs(cam.y - 9.0) < 0.05);
  assert.ok(Math.abs(cam.zoom - 1.05) < 0.02);

  // reducedMotion 开启时单步更快收敛到目标
  const camSlow = createCameraState({ x: 5, y: 5, zoom: 0.7 });
  const camFast = createCameraState({ x: 5, y: 5, zoom: 0.7 });
  stepCamera(camSlow, state, 1280, 720, 0.05, false);
  stepCamera(camFast, state, 1280, 720, 0.05, true);
  assert.ok(Math.abs(camFast.x - 10.5) < Math.abs(camSlow.x - 10.5));
  assert.ok(Math.abs(camFast.zoom - 1.05) < Math.abs(camSlow.zoom - 1.05));

  // 上床后自动聚焦对应房间
  state.player.inBed = true;
  state.player.roomId = 'room-303';
  const expectedFit = computeRoomFitCamera('room-303', 1280, 720);
  for (let i = 0; i < 60; i += 1) {
    stepCamera(cam, state, 1280, 720, 0.05, false);
  }
  assert.equal(cam.mode, 'room');
  assert.equal(cam.followRoomId, 'room-303');
  assert.ok(Math.abs(cam.x - expectedFit.x) < 0.05);
  assert.ok(Math.abs(cam.y - expectedFit.y) < 0.05);
  assert.ok(Math.abs(cam.zoom - expectedFit.zoom) < 0.02);

  // 手动平移后 manualPan = true，stepCamera 不应拉回
  panCamera(cam, 120, 60, 1280, 720);
  assert.equal(cam.manualPan, true);
  const pannedX = cam.x;
  const pannedY = cam.y;
  stepCamera(cam, state, 1280, 720, 0.05, false);
  assert.ok(Math.abs(cam.x - pannedX) < 1e-6);
  assert.ok(Math.abs(cam.y - pannedY) < 1e-6);

  // focusWorldCamera 支持平滑与瞬切
  focusWorldCamera(cam, { x: 20, y: 14 }, 1280, 720, { immediate: true });
  assert.equal(cam.manualPan, true);
  assert.ok(Math.abs(cam.x - 20) < 1e-9);
  assert.ok(Math.abs(cam.y - 14) < 1e-9);

  // focusHomeCamera 清除 manualPan 并回到本房
  focusHomeCamera(cam, state, 1280, 720, { immediate: true });
  assert.equal(cam.manualPan, false);
  assert.ok(Math.abs(cam.x - expectedFit.x) < 1e-9);
  assert.ok(Math.abs(cam.y - expectedFit.y) < 1e-9);
});

test('以光标为锚点缩放与相机边界钳制', () => {
  const cam = createCameraState({ x: 18, y: 12, zoom: 1.0 });
  const sx = 920;
  const sy = 240;
  const before = screenToWorld(createView({ cssW: 1280, cssH: 720, camera: cam }), sx, sy);

  zoomCameraAt(cam, sx, sy, 1.4, 1280, 720);
  const after = screenToWorld(createView({ cssW: 1280, cssH: 720, camera: cam }), sx, sy);
  assert.ok(Math.abs(after.x - before.x) < 1e-9);
  assert.ok(Math.abs(after.y - before.y) < 1e-9);
  assert.ok(Math.abs(cam.zoom - cam.targetZoom) < 1e-9);
  assert.ok(Math.abs(cam.x - cam.targetX) < 1e-9);
  assert.ok(Math.abs(cam.y - cam.targetY) < 1e-9);

  // 极端缩放与极端平移应被严格钳制
  zoomCameraAt(cam, sx, sy, 99, 1280, 720);
  assert.equal(cam.zoom, TILE.MAX_ZOOM);
  zoomCameraAt(cam, sx, sy, 0.01, 1280, 720);
  assert.equal(cam.zoom, TILE.MIN_ZOOM);

  panCamera(cam, 999999, -999999, 1280, 720);
  clampCamera(cam, 1280, 720);
  assert.ok(cam.x >= FLOOR_BOUNDS.minX && cam.x <= FLOOR_BOUNDS.maxX);
  assert.ok(cam.y >= FLOOR_BOUNDS.minY && cam.y <= FLOOR_BOUNDS.maxY);
});

test('所有房间适配与总览相机在各视口下均保证安全区不被 HUD 遮挡', () => {
  const viewports = [
    { cssW: 844, cssH: 390 },
    { cssW: 1280, cssH: 720 },
    { cssW: 1920, cssH: 1080 },
  ];

  for (const vp of viewports) {
    const ov = computeOverviewCamera(vp.cssW, vp.cssH);
    assert.ok(ov.zoom >= TILE.MIN_ZOOM && ov.zoom <= TILE.MAX_ZOOM);

    for (const room of ROOMS) {
      const fit = computeRoomFitCamera(room, vp.cssW, vp.cssH);
      const view = createView({
        cssW: vp.cssW,
        cssH: vp.cssH,
        camera: createCameraState(fit),
        room,
      });
      const meta = getRoomFloorMeta(room.id);
      const bedPt = worldToScreen(view, meta.bedCenterWorld.x, meta.bedCenterWorld.y);
      const doorPt = worldToScreen(view, meta.doorPointWorld.x, meta.doorPointWorld.y);

      assert.ok(
        bedPt.x >= view.safe.x - 1 && bedPt.x <= view.safe.x + view.safe.w + 1,
        `${room.id} 床位 x 应在安全区内 @${vp.cssW}`,
      );
      assert.ok(
        bedPt.y >= view.safe.y - 1 && bedPt.y <= view.safe.y + view.safe.h + 1,
        `${room.id} 床位 y 应在安全区内 @${vp.cssH}`,
      );
      assert.ok(
        doorPt.y >= view.safe.y - 1 && doorPt.y <= view.safe.y + view.safe.h + 1,
        `${room.id} 房门 y 应在安全区内 @${vp.cssH}`,
      );
    }
  }
});

test('小地图矩形避开屏幕中央 25%–75% × 30%–70% 且坐标双向精确', () => {
  const viewports = [
    { cssW: 320, cssH: 568 },
    { cssW: 844, cssH: 390 },
    { cssW: 1280, cssH: 720 },
    { cssW: 1920, cssH: 1080 },
    { cssW: 2560, cssH: 1440 },
  ];

  for (const vp of viewports) {
    const rect = computeMinimapRect(vp.cssW, vp.cssH);
    assert.ok(rect.x >= 0 && rect.y >= 40, `小地图应位于左上角 HUD 下方 @${vp.cssW}x${vp.cssH}`);
    assert.ok(
      rect.x + rect.w <= vp.cssW * 0.245 + 1e-9,
      `小地图右边界 ${rect.x + rect.w} 必须 <= ${vp.cssW * 0.245}`,
    );

    const centerRect = {
      x: vp.cssW * 0.25,
      y: vp.cssH * 0.30,
      w: vp.cssW * 0.50,
      h: vp.cssH * 0.40,
    };
    const overlapsHoriz = rect.x < centerRect.x + centerRect.w && rect.x + rect.w > centerRect.x;
    const overlapsVert = rect.y < centerRect.y + centerRect.h && rect.y + rect.h > centerRect.y;
    assert.equal(overlapsHoriz && overlapsVert, false, '小地图绝对不能与屏幕中央区重叠');

    assert.equal(isPointInMinimap(rect, rect.x + 2, rect.y + 2), true);
    assert.equal(isPointInMinimap(rect, vp.cssW * 0.5, vp.cssH * 0.5), false);

    for (const pt of [
      { x: 0, y: 0 },
      { x: 17, y: 11 },
      { x: 35, y: 23 },
    ]) {
      const m = worldToMinimapPoint(rect, pt.x, pt.y);
      const back = minimapPointToWorld(rect, m.x, m.y);
      assert.ok(Math.abs(back.x - pt.x) < 1e-9);
      assert.ok(Math.abs(back.y - pt.y) < 1e-9);
    }
  }
});

test('drawMinimap 只读 state 绘制 301–306 与“楼层平面”，且遵循 reducedMotion', () => {
  const state = createRun({ seed: 99, autoBed: false });
  state.rooms['room-302'].breached = true;
  state.rooms['room-303'].locked = true;
  state.rooms['room-303'].ownerType = 'roommate';
  state.rooms['room-303'].ownerId = 'r-1';
  state.activeNightmares.push({
    id: 'nm-1',
    type: 'formaldehyde',
    hp: 1200,
    maxHp: 2200,
    state: 'chase',
    pos: { x: 17, y: 12 },
  });

  const snapshotBefore = JSON.stringify(state);
  const view = createView({ cssW: 1280, cssH: 720, camera: createCameraState() });
  const ctx = createMockCtx();

  drawMinimap(ctx, { view, state, now: 1.25, reducedMotion: true });

  assert.equal(JSON.stringify(state), snapshotBefore, 'drawMinimap 绝不能修改 state');
  const drawnLabels = ctx.texts.map((t) => t.text);
  assert.ok(drawnLabels.includes('楼层平面'), '应绘制“楼层平面”标题');
  for (const room of ROOMS) {
    assert.ok(drawnLabels.includes(room.number), `应绘制房号 ${room.number}`);
  }
});

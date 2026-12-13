// v6.0 手机竖屏兼容与特化交互单测（相机安全区、6 类建造菜单、邻格反应建议、梦魇头顶与边缘指示器）。
// 运行：node --test tests/v6-mobile-portrait.test.js

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  NIGHTMARES,
  TOWER_SERIES,
  SPECIAL_TOWERS,
  DEVICES,
  getRoomFloorMeta,
} from '../src/content/index.js';
import {
  createRun,
  build,
  checkBuild,
} from '../src/game/index.js';
import {
  createView,
  createCameraState,
  computeRoomFitCamera,
  computeMinimapRect,
  stepCamera,
  focusHomeCamera,
} from '../src/render/layout.js';
import { drawNightmares, computeNightmareVisuals } from '../src/render/nightmares.js';
import {
  MOBILE_DOCK_TABS,
  getDockCatalog,
  getCatalogBySubCategory,
  getNeighborReactionSuggestions,
} from '../src/ui/dock.js';

function createFullMockCtx() {
  const ops = [];
  const texts = [];
  const noop = () => {};
  return {
    ops,
    texts,
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    lineDashOffset: 0,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save() { ops.push('save'); },
    restore() { ops.push('restore'); },
    translate() { ops.push('translate'); },
    rotate() { ops.push('rotate'); },
    scale() { ops.push('scale'); },
    setTransform: noop,
    clearRect: noop,
    beginPath() { ops.push('beginPath'); },
    closePath() { ops.push('closePath'); },
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    bezierCurveTo: noop,
    arcTo: noop,
    rect: noop,
    roundRect: noop,
    arc: noop,
    ellipse: noop,
    clip: noop,
    setLineDash: noop,
    fill() { ops.push('fill'); },
    stroke() { ops.push('stroke'); },
    fillRect() { ops.push('fillRect'); },
    strokeRect() { ops.push('strokeRect'); },
    drawImage() { ops.push('drawImage'); },
    fillText(text) {
      const str = String(text);
      ops.push(`text:${str}`);
      texts.push(str);
    },
    strokeText: noop,
    measureText(text) { return { width: String(text || '').length * 8 }; },
    createRadialGradient() { return { addColorStop: noop }; },
    createLinearGradient() { return { addColorStop: noop }; },
  };
}

test('竖屏相机安全区、聚焦缩放与小地图避让满足几何约束', () => {
  const portraitSizes = [
    [360, 740],
    [390, 844],
    [430, 932],
  ];

  const desktopView = createView({ cssW: 1280, cssH: 720, room: 'room-301' });
  const desktopCam = computeRoomFitCamera('room-301', 1280, 720);
  assert.ok(desktopView.safe.x >= 200, '桌面安全区应避开左侧面板');

  for (const [w, h] of portraitSizes) {
    const view = createView({ cssW: w, cssH: h, dpr: 2, room: 'room-301' });
    assert.equal(view.safe.x, 10, `${w}x${h} 竖屏左侧边距应为 10`);
    assert.ok(view.safe.y >= 90 && view.safe.y <= 112, `${w}x${h} 竖屏顶部安全区应在 90-112px`);
    assert.ok(view.safe.y + view.safe.h <= h - 72, `${w}x${h} 竖屏底部安全区应为快捷栏留空`);

    const fit = computeRoomFitCamera('room-301', w, h);
    assert.ok(Number.isFinite(fit.zoom) && fit.zoom > 0.4, `${w}x${h} 缩放值有效: ${fit.zoom}`);
    assert.ok(fit.zoom < desktopCam.zoom, `${w}x${h} 竖屏缩放应低于宽屏桌面`);

    const mm = computeMinimapRect(w, h);
    assert.equal(mm.y, 102, `${w}x${h} 竖屏小地图应位于 2 行顶栏下方 y=102`);
    assert.ok(mm.x >= 0 && mm.x + mm.w <= w * 0.245, `${w}x${h} 小地图右边界不超 24.5%`);
    const cx0 = w * 0.25;
    const cy0 = h * 0.30;
    const cx1 = w * 0.75;
    const cy1 = h * 0.70;
    const overlapsCenter = mm.x < cx1 && mm.x + mm.w > cx0 && mm.y < cy1 && mm.y + mm.h > cy0;
    assert.equal(overlapsCenter, false, `${w}x${h} 小地图不得遮挡中央区域`);
  }

  const corridorState = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 9, autoBed: false });
  const pCam = createCameraState();
  focusHomeCamera(pCam, corridorState, 390, 844, { immediate: true });
  assert.ok(Math.abs(pCam.zoom - 0.80) < 0.05, `竖屏走廊聚焦缩放应约 0.80，实际 ${pCam.zoom}`);

  const dCam = createCameraState();
  focusHomeCamera(dCam, corridorState, 1280, 720, { immediate: true });
  assert.ok(Math.abs(dCam.zoom - 1.05) < 0.05, `桌面走廊聚焦缩放应约 1.05，实际 ${dCam.zoom}`);

  stepCamera(pCam, corridorState, 390, 844, 0.016, false);
  assert.ok(Number.isFinite(pCam.x) && Number.isFinite(pCam.y));
});

test('移动端 6 类建造目录保持兼容并按邻格与门口距离给出反应建议', () => {
  const catalog = getDockCatalog();
  assert.equal(MOBILE_DOCK_TABS.length, 6, '手机端建造菜单应细分为 6 个大类');
  assert.equal(catalog.filter((i) => i.category === 'tower').length, TOWER_SERIES.length + SPECIAL_TOWERS.length);
  assert.equal(catalog.filter((i) => i.category === 'device').length, DEVICES.length);
  assert.equal(catalog.filter((i) => i.category === 'blindbox').length, 1);

  const covered = new Set();
  for (const tab of MOBILE_DOCK_TABS) {
    const items = getCatalogBySubCategory(tab.id);
    assert.ok(items.length > 0, `子分类 ${tab.id} 不应为空`);
    for (const item of items) {
      assert.equal(covered.has(item.type), false, `设施 ${item.type} 不应重复归类`);
      covered.add(item.type);
    }
  }
  assert.equal(covered.size, catalog.length, '6 个子分类应完整覆盖全部建造目录设施');

  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 11, autoBed: true });
  state.dream = 999;
  state.reagent = 999;

  // 查找 room-301 内两枚正交相邻的可建造格，放置酸塔后验证邻格建议
  const buildable = [];
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      if (checkBuild(state, 'acid', {}, { x, y }).ok) {
        buildable.push({ x, y });
      }
    }
  }
  let tileA = null;
  let tileB = null;
  for (const a of buildable) {
    const neighbor = buildable.find((b) => Math.abs(b.x - a.x) + Math.abs(b.y - a.y) === 1);
    if (neighbor) {
      tileA = a;
      tileB = neighbor;
      break;
    }
  }
  assert.ok(tileA && tileB, 'room-301 应存在一对正交相邻的可建空格');

  const placed = build(state, 'acid', {}, tileA);
  assert.equal(placed.ok, true, '应在选定空格成功建造酸塔');

  const suggestions = getNeighborReactionSuggestions(state, tileB);
  assert.ok(suggestions.length > 0, '邻近已建酸塔的空格应给出反应搭配建议');
  assert.ok(
    suggestions.every((s) => s.reactionName && s.buildType && s.buildName),
    '每条反应建议应包含反应名与推荐设施信息',
  );

  // 紧邻房门处应建议中和池
  const meta = getRoomFloorMeta('room-301');
  const nearDoorTile = buildable
    .slice()
    .sort((a, b) => (
      Math.hypot(a.x - meta.doorPointLocal.x, a.y - meta.doorPointLocal.y)
      - Math.hypot(b.x - meta.doorPointLocal.x, b.y - meta.doorPointLocal.y)
    ))[0];
  if (nearDoorTile) {
    const doorSuggestions = getNeighborReactionSuggestions(state, nearDoorTile);
    assert.ok(
      doorSuggestions.some((s) => s.buildType === 'neutralizer'),
      '靠近房门的空格应建议放置中和池触发酸碱中和屏障',
    );
  }
});

test('梦魇头顶 HUD 叠层防重与离屏边缘指示器热区逻辑正确', () => {
  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 15, autoBed: true });
  const meta = getRoomFloorMeta('room-301');
  const camera = computeRoomFitCamera('room-301', 390, 844);
  const view = createView({ cssW: 390, cssH: 844, camera, room: 'room-301' });

  const defA = NIGHTMARES[0];
  const defB = NIGHTMARES[1] || NIGHTMARES[0];
  state.activeNightmares = [
    {
      id: 'nm-onscreen-1',
      type: defA.id,
      level: 4,
      hp: 360,
      maxHp: 500,
      pos: { x: meta.doorOutsideWorld.x, y: meta.doorOutsideWorld.y },
      facing: { x: 0, y: -1 },
      targetRoomId: 'room-301',
      state: 'attack',
      statuses: { burning: 2, slowed: 1.5 },
    },
    {
      id: 'nm-onscreen-2',
      type: defB.id,
      level: 2,
      hp: 400,
      maxHp: 400,
      pos: { x: meta.doorOutsideWorld.x + 0.05, y: meta.doorOutsideWorld.y },
      facing: { x: 0, y: -1 },
      targetRoomId: 'room-301',
      state: 'attack',
      statuses: {},
    },
    {
      id: 'nm-offscreen',
      type: defA.id,
      level: 6,
      hp: 700,
      maxHp: 1000,
      pos: { x: meta.doorOutsideWorld.x + 28, y: meta.doorOutsideWorld.y + 18 },
      facing: { x: -1, y: 0 },
      targetRoomId: 'room-306',
      state: 'attack',
      statuses: {},
    },
  ];

  const env = { state, view, now: 12, simNow: 12, reducedMotion: false, offscreenTargets: [] };
  env.nightmareVisuals = computeNightmareVisuals(env);
  const ctx = createFullMockCtx();
  drawNightmares(ctx, env);

  assert.ok(ctx.texts.some((t) => t.includes('Lv.4')), '屏内梦魇应在头顶渲染等级文本');
  assert.ok(ctx.texts.some((t) => t.includes('72%')), '屏内梦魇应在头顶渲染百分比血量');
  assert.equal(env.offscreenTargets.length, 1, '在床上守夜时屏外梦魇应生成 1 个边缘指示器热区');
  const indicator = env.offscreenTargets[0];
  assert.equal(indicator.id, 'nm-offscreen');
  assert.ok(indicator.x >= 24 && indicator.x <= 366, `边缘指示器 X 应在屏内安全范围: ${indicator.x}`);
  assert.ok(indicator.y >= 76 && indicator.y <= 760, `边缘指示器 Y 应在屏内安全范围: ${indicator.y}`);

  // 走廊阶段未上床时不绘制离屏指示器
  state.player.inBed = false;
  const envCorridor = { state, view, now: 12, simNow: 12, reducedMotion: false, offscreenTargets: [] };
  envCorridor.nightmareVisuals = computeNightmareVisuals(envCorridor);
  drawNightmares(createFullMockCtx(), envCorridor);
  assert.equal(envCorridor.offscreenTargets.length, 0, '走廊未上床阶段不应输出离屏边缘指示器');
});

test('走廊手动拖图后恢复自动跟随时相机平缓回位，且触控防重建与版本契约完备', async () => {
  const { panCamera } = await import('../src/render/layout.js');
  const { readFileSync } = await import('node:fs');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');

  const corridorState = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 21, autoBed: false });
  const cam = createCameraState();
  focusHomeCamera(cam, corridorState, 390, 844, { immediate: true });
  const panned = panCamera(cam, 120, -40, 390, 844);
  assert.equal(panned.manualPan, true, '手动拖图应置 manualPan 为 true');
  assert.ok(Math.hypot(panned.x - corridorState.player.pos.x, panned.y - corridorState.player.pos.y) > 1.5);

  // 模拟 resumeFollow：取消 manualPan 后 stepCamera 应向玩家当前位置靠拢
  panned.manualPan = false;
  panned.mode = 'follow';
  const beforeDist = Math.hypot(panned.x - corridorState.player.pos.x, panned.y - corridorState.player.pos.y);
  for (let i = 0; i < 30; i += 1) stepCamera(panned, corridorState, 390, 844, 1 / 60, false);
  const afterDist = Math.hypot(panned.x - corridorState.player.pos.x, panned.y - corridorState.player.pos.y);
  assert.ok(afterDist < beforeDist * 0.25, `恢复跟随后应迅速向玩家靠拢: ${beforeDist} -> ${afterDist}`);

  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const controllerSrc = readFileSync(path.join(root, 'src/app/controller.js'), 'utf8');
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.version, '6.1.0');
  assert.match(controllerSrc, /GHOST_CLICK_WINDOW_MS/);
  assert.match(controllerSrc, /lostpointercapture/);
  assert.match(controllerSrc, /maxDisp/);
});

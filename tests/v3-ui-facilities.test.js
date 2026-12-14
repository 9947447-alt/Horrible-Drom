// v3.0 Phase 4：双阶段 HUD、重构设施面板、选房蓝图/双魇与 UI 静态守卫测试。
// 运行：node --test tests/v3-ui-facilities.test.js

import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CONFIG,
  ROOMS,
  ACID_STAGES,
  TOWER_SERIES,
  SPECIAL_TOWERS,
  DEVICES,
  NIGHTMARES,
  getRoomFloorMeta,
  getBedUpgradeCost,
  getDoorUpgradeCost,
  getAcidBuildCost,
  getUpgradeCost,
} from '../src/content/index.js';
import { createRun, boardBed, build, step } from '../src/game/index.js';
import { deriveHudStage, buildFacilityViewModel } from '../src/ui/hud.js';
import { getDockCatalog, cardBuildInfo, unavailableReason, resolveSeriesStageChoice } from '../src/ui/dock.js';
import { buildInspectorViewModel } from '../src/ui/inspector.js';
import { roomMiniBlueprint } from '../src/ui/screens.js';
import {
  isPlayerBoarded,
  phaseLabel,
  roomNightmarePreview,
  roomSecondaryNightmarePreview,
  roomLayoutSummary,
  buildingTypeLabel,
  refundEstimate,
} from '../src/ui/kit.js';
import { createMockState } from '../src/ui/mock.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('双阶段 HUD 状态判定：未上床展示走廊跑路条，靠近床位可触发上床，上床后切回防守 HUD', () => {
  const state = createRun({ difficulty: 'normal', seed: 101, autoBed: false });
  assert.equal(isPlayerBoarded(state), false);

  const initialStage = deriveHudStage(state);
  assert.equal(initialStage.stage, 'corridor');
  assert.equal(initialStage.boarded, false);
  assert.equal(initialStage.showCorridorBar, true);
  assert.equal(initialStage.showDock, false);
  assert.equal(initialStage.showInspector, false);
  assert.equal(initialStage.showFacilities, false);
  assert.equal(initialStage.nearBedRoomId, null);
  assert.equal(initialStage.urgent, false);

  // 倒计时进入最后 5 秒 -> 触发加急提示
  state.prepRemaining = 4.2;
  assert.equal(deriveHudStage(state).urgent, true);

  // 玩家移动到 301 床位旁 -> nearBedRoomId 命中 room-301
  const meta301 = getRoomFloorMeta('room-301');
  state.player.pos = { ...meta301.bedAccessWorld };
  state.player.currentRoomId = 'room-301';
  assert.equal(deriveHudStage(state).nearBedRoomId, 'room-301');

  // 上床锁房后 -> 切换为房内防守阶段
  const boarded = boardBed(state, 'room-301');
  assert.equal(boarded.ok, true);
  assert.equal(isPlayerBoarded(state), true);

  const defendStage = deriveHudStage(state);
  assert.equal(defendStage.stage, 'defend');
  assert.equal(defendStage.boarded, true);
  assert.equal(defendStage.showCorridorBar, false);
  assert.equal(defendStage.showDock, true);
  assert.equal(defendStage.showInspector, true);
  assert.equal(defendStage.showFacilities, true);

  // mock 的 boarding 模式也必须稳定识别为走廊跑路阶段
  const mockCorridor = createMockState({ mode: 'boarding' });
  assert.equal(deriveHudStage(mockCorridor).stage, 'corridor');

  // 走廊/破门捕获时 phase='result' 也应准确识别结束标签
  assert.equal(phaseLabel({ phase: 'result', result: { outcome: 'defeat', reason: '未上床时被梦魇捕获' } }), '已被捕获');
});

test('建造抽屉目录与费用严格从 src/content/towers.js 读取，无硬编码分叉', () => {
  const catalog = getDockCatalog();
  const towers = catalog.filter((item) => item.category === 'tower');
  const devices = catalog.filter((item) => item.category === 'device');
  assert.equal(towers.length, TOWER_SERIES.length + SPECIAL_TOWERS.length);
  assert.equal(devices.length, DEVICES.length);

  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 22, autoBed: true });
  state.player.dream = 500;
  state.player.reagent = 80;
  state.acidUnlocked = 4;
  state.oxidUnlocked = 4;
  state.chelateUnlocked = 4;
  state.alkaliUnlocked = 4;

  // 四大炮台系列各阶段名称、费用与阶段解析一致
  for (const series of TOWER_SERIES) {
    const item = towers.find((entry) => entry.type === series.type);
    assert.ok(item, `建造目录缺少系列炮台 ${series.type}`);
    for (let stage = 1; stage <= 4; stage += 1) {
      const info = cardBuildInfo(item, state, stage);
      assert.deepEqual(info.cost, series.stages[stage - 1].buildCost);
      assert.equal(info.stageName, series.stages[stage - 1].name);
      assert.equal(resolveSeriesStageChoice(state, series.type, stage), stage);
    }
  }

  // 特化炮台与功能设备名字/费用严格一致
  for (const def of SPECIAL_TOWERS) {
    const item = towers.find((entry) => entry.type === def.type);
    assert.ok(item);
    assert.equal(item.name, def.name);
    assert.deepEqual(cardBuildInfo(item, state).cost, def.buildCost);
  }
  for (const def of DEVICES) {
    const item = devices.find((entry) => entry.type === def.type);
    assert.ok(item);
    assert.equal(item.name, def.name);
    assert.deepEqual(cardBuildInfo(item, state).cost, def.buildCost);
  }

  // 数量上限校验（accelerator 限 2）
  const accItem = devices.find((entry) => entry.type === 'accelerator');
  state.buildings.push(
    { id: 'acc-1', type: 'accelerator', level: 1, tile: { x: 2, y: 2 } },
    { id: 'acc-2', type: 'accelerator', level: 1, tile: { x: 3, y: 2 } },
  );
  assert.match(unavailableReason(accItem, state), /上限/);
});

test('宿舍防线中控栏床/门/喷淋费用与 config.js 唯一来源一致', () => {
  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 33, autoBed: true });
  for (let lv = 1; lv <= CONFIG.bed.maxLevel; lv += 1) {
    state.player.bedLevel = lv;
    const vm = buildFacilityViewModel(state);
    assert.deepEqual(vm.bed.cost, getBedUpgradeCost(lv));
  }
  for (let lv = 1; lv <= CONFIG.door.maxLevel; lv += 1) {
    state.player.doorLevel = lv;
    const vm = buildFacilityViewModel(state);
    assert.deepEqual(vm.door.upgradeCost, getDoorUpgradeCost(lv));
  }
  const vm = buildFacilityViewModel(state);
  assert.equal(vm.shower.healPct, CONFIG.shower.healPct);
  assert.equal(vm.shower.purifySeconds, CONFIG.shower.purifySeconds);
  assert.equal(buildingTypeLabel('acid'), '酸系主炮');
  assert.equal(buildingTypeLabel('door'), '气密门');
});

test('实验装置档案卡能匹配相邻反应链、升级/进阶费用与返还估价', () => {
  const state = createRun({ roomId: 'room-303', difficulty: 'normal', seed: 55, autoBed: true });
  state.player.dream = 1000;
  state.player.reagent = 100;

  // 在 303 室放置 1 座酸塔与相邻催化台，触发催化氧化反应链
  const b1 = build(state, 'acid', { stage: 1 }, { x: 5, y: 2 });
  const b2 = build(state, 'catalyst', {}, { x: 5, y: 1 });
  assert.equal(b1.ok, true);
  assert.equal(b2.ok, true);
  step(state, 0.1);

  const acidTower = state.buildings.find((b) => b.id === b1.id);
  const vm1 = buildInspectorViewModel(acidTower, state);
  assert.equal(vm1.name, ACID_STAGES[0].name);
  assert.deepEqual(vm1.cost, getUpgradeCost(acidTower));
  assert.equal(vm1.refund, refundEstimate(acidTower));
  assert.ok(vm1.activeReactions.some((r) => r.id === 'catalytic_oxidation'), '应识别已激活的催化氧化反应链');

  // 酸塔升至 III 级时进入研究进阶状态
  acidTower.level = 3;
  const vmEvo = buildInspectorViewModel(acidTower, state);
  assert.equal(vmEvo.isEvolve, true);
  assert.deepEqual(vmEvo.cost, getUpgradeCost(acidTower));
});

test('选房页 2D 迷你平面图、布局摘要与主/副魇双肖像解析', () => {
  for (const room of ROOMS) {
    const svg = roomMiniBlueprint(room);
    assert.ok(svg.startsWith('<svg') || svg.trim().startsWith('<svg'), `${room.id} 应返回有效 SVG`);
    assert.ok(svg.includes('<rect'), `${room.id} 蓝图应包含房间格子与床位`);
    const summary = roomLayoutSummary(room);
    assert.ok(summary.buildableCount > 0, `${room.id} 可建格数应大于 0`);
  }

  const normalState = { difficulty: 'normal', nightmarePreview: { mainId: NIGHTMARES[1].id, secondaryId: NIGHTMARES[2].id } };
  assert.equal(roomNightmarePreview(normalState, ROOMS[0]).id, NIGHTMARES[1].id);
  assert.equal(roomSecondaryNightmarePreview(normalState), null, '普通难度不应展示副魇');

  const nightmareState = { difficulty: 'nightmare', nightmarePreview: { mainId: NIGHTMARES[1].id, secondaryId: NIGHTMARES[2].id } };
  assert.equal(roomSecondaryNightmarePreview(nightmareState)?.id, NIGHTMARES[2].id, '噩梦难度应展示副魇');
});

test('静态红线守卫：src/ui 不直接写入模拟 state，CSS 全文本字号 >= 12px 且支持 reduced-motion', () => {
  const uiDir = path.join(ROOT, 'src', 'ui');
  const uiFiles = readdirSync(uiDir).filter((f) => f.endsWith('.js') && f !== 'mock.js');
  const directWriteRe = /\bstate\.(?:player|buildings|rooms|activeNightmares|minions|roommates|pressure|reactions|events|fx|stats|result|phase|nightElapsed|prepRemaining|acidUnlocked)\b\s*(?:\.[A-Za-z_$][\w$]*\s*)*=(?!=)/g;

  for (const file of uiFiles) {
    const text = readFileSync(path.join(uiDir, file), 'utf8');
    const matches = text.match(directWriteRe);
    assert.equal(matches, null, `${file} 不得直接修改模拟 state 字段: ${matches}`);
  }

  const stylesDir = path.join(ROOT, 'styles');
  const cssFiles = readdirSync(stylesDir).filter((f) => f.endsWith('.css'));
  let hasReducedMotion = false;
  for (const file of cssFiles) {
    const css = readFileSync(path.join(stylesDir, file), 'utf8');
    if (/prefers-reduced-motion/.test(css)) hasReducedMotion = true;
    const sub12 = css.match(/font-size:\s*(?:[0-9]|1[01])px\b/g);
    assert.equal(sub12, null, `${file} 不应出现小于 12px 的字体设置: ${sub12}`);
  }
  assert.equal(hasReducedMotion, true, 'styles/*.css 必须包含 prefers-reduced-motion 适配');
});

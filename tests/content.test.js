import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ROOMS, ACID_STAGES, TOWER_SERIES, SPECIAL_TOWERS, DEVICES, NIGHTMARES, REACTIONS,
  isBuildableTile, getAcidStage, getAcidStats, getAcidUpgradeCost,
  getSeriesStats, getSeriesUpgradeCost,
  getSpecialStats, getSpecialUpgradeCost, getDeviceStats, getDeviceUpgradeCost,
  getBuildingLabel, DIFFICULTIES, CONFIG, getDeviceDef, getDoorUpgradeCost,
} from '../src/content/index.js';
import { createRun, build, sellBuilding } from '../src/game/index.js';

test('十二间宿舍尺寸与起始道具有效', () => {
  const ids = new Set();
  for (const room of ROOMS) {
    assert.ok(!ids.has(room.id), '房间 id 唯一');
    ids.add(room.id);
    assert.ok(room.w >= 8 && room.h >= 6, `${room.id} 至少 8x6 大空间`);
    assert.ok(['north', 'south', 'east', 'west'].includes(room.doorSide), `${room.id} 门朝向有效`);
    assert.ok(room.starter && room.starter.type, `${room.id} 有起始道具`);
    assert.ok(isBuildableTile(room, room.starter.tile), `${room.id} 起始道具在可建造格`);
    assert.equal(room.bed.w, 2);
    assert.equal(room.bed.h, 2);
    let free = 0;
    for (let y = 0; y < room.h; y += 1) for (let x = 0; x < room.w; x += 1) if (isBuildableTile(room, { x, y })) free += 1;
    assert.ok(free >= 38, `${room.id} 至少 38 个可建格（实际 ${free}）`);
  }
  assert.equal(ROOMS.length, 20);
});

test('酸系六阶段与 I–III 成长', () => {
  assert.equal(ACID_STAGES.length, 6);
  for (const stage of ACID_STAGES) {
    const s1 = getAcidStats(stage.stage, 1);
    const s3 = getAcidStats(stage.stage, 3);
    assert.ok(s3.damage > s1.damage);
    assert.ok(s3.range >= s1.range);
    assert.ok(stage.buildCost.dream > 0);
    assert.ok(['heat', 'cold', 'electric', 'wind', 'corrosion', 'physical'].includes(s1.damageType));
  }
  assert.deepEqual(getAcidStage(99).stage, 1);
  const evolve = getAcidUpgradeCost(1, 3);
  assert.equal(evolve.kind, 'evolve');
  assert.equal(evolve.nextStage, 2);
});

test('四大炮台系列均含 6 阶段、I–III 成长、跨阶秒伤单调递增且各自机制区分明显', () => {
  assert.equal(TOWER_SERIES.length, 4);
  assert.deepEqual(TOWER_SERIES.map((s) => s.type), ['acid', 'oxid', 'chelate', 'alkali']);
  for (const series of TOWER_SERIES) {
    assert.equal(series.stages.length, 6, `${series.label} 应包含 6 阶段`);
    for (let i = 0; i < series.stages.length; i += 1) {
      const st = series.stages[i];
      const s1 = getSeriesStats(series.type, st.stage, 1);
      const s3 = getSeriesStats(series.type, st.stage, 3);
      assert.ok(s3.damage > s1.damage);
      assert.ok(s3.damage / s3.interval > s1.damage / s1.interval);
      if (i > 0) {
        const prevTop = getSeriesStats(series.type, series.stages[i - 1].stage, 3);
        assert.ok(
          s1.damage / s1.interval > prevTop.damage / prevTop.interval,
          `${series.label} 第 ${st.stage} 阶 I 级秒伤应高于第 ${st.stage - 1} 阶 III 级`,
        );
      }
    }
    assert.equal(getSeriesUpgradeCost(series.type, 6, 3), null);
  }
});

test('特化炮台 I–X 与 12 种设备等级上限', () => {
  assert.equal(SPECIAL_TOWERS.length, 2);
  assert.equal(SPECIAL_TOWERS.some((t) => t.type === 'chlorate' || t.type === 'benzene'), false, '已移除氯酸钾与苯炮台');
  for (const t of SPECIAL_TOWERS) {
    assert.equal(t.maxLevel, 10);
    assert.ok(getSpecialStats(t.type, 10).damage > getSpecialStats(t.type, 1).damage);
    assert.equal(getSpecialUpgradeCost(t.type, 10), null);
  }
  assert.equal(DEVICES.length, 12);
  for (const d of DEVICES) {
    assert.ok(d.maxLevel >= 3 && d.maxLevel <= 10);
    assert.ok(getDeviceStats(d.type, d.maxLevel));
    assert.equal(getDeviceUpgradeCost(d.type, d.maxLevel), null);
  }
  const capped = DEVICES.filter((d) => d.maxCount);
  assert.ok(capped.some((d) => d.type === 'accelerator'));
  assert.ok(capped.some((d) => d.type === 'atm'));
  assert.ok(capped.some((d) => d.type === 'dream_mine' && d.maxCount === 4));
});

test('六种梦魇有差异弱点、抗性与 14 级技能', () => {
  assert.equal(NIGHTMARES.length, 6);
  const types = new Set();
  for (const n of NIGHTMARES) {
    assert.ok(!types.has(n.id));
    types.add(n.id);
    assert.ok(n.weaknesses.length >= 2);
    assert.ok(n.resistances.length >= 1);
    assert.equal(n.skills.length, 5);
    assert.deepEqual(n.skills.map((s) => s.level), [3, 6, 9, 12, 14]);
    assert.ok(n.finalForm);
    for (const sk of n.skills) {
      assert.notEqual(sk.kind, 'repair_lock', `${n.id} 不得再包含 repair_lock 技能`);
      assert.equal(/锁修|封锁维修|锁维修/.test(`${sk.name}${sk.desc}`), false, `${n.id} 文案不应残留锁修技能`);
    }
  }
  assert.equal(new Set(NIGHTMARES.map((n) => n.weaknesses.join(','))).size, 6);
});

test('反应链包含十一条且需求有效', () => {
  assert.equal(REACTIONS.length, 11);
  const known = new Set(['acid', 'oxid', 'chelate', 'alkali', ...SPECIAL_TOWERS.map((t) => t.type), ...DEVICES.map((d) => d.type), 'door']);
  for (const r of REACTIONS) {
    assert.ok(r.requires.length >= 2);
    for (const req of r.requires) assert.ok(known.has(req), `${r.id} 需求未知：${req}`);
  }
});

test('难度矩阵完整、取消天亮且后期数值缩放显著提升', () => {
  for (const key of ['easy', 'normal', 'nightmare', 'abyss']) {
    assert.ok(DIFFICULTIES[key]);
    assert.equal(DIFFICULTIES[key].dawnSeconds, 0);
  }
  assert.equal(DIFFICULTIES.nightmare.secondary, true);
  assert.ok(DIFFICULTIES.nightmare.secondaryAt >= 240);
  assert.equal(DIFFICULTIES.normal.secondary, false);
  assert.equal(CONFIG.nightmare.maxLevel, 14);
  assert.ok(CONFIG.nightmare.hpScale[14] >= 12);
  assert.ok(CONFIG.nightmare.dmgScale[14] >= 12);
  assert.equal(CONFIG.nightmare.maxRetreats, Infinity);
});

test('建筑标签可读', () => {
  assert.match(getBuildingLabel({ type: 'acid', stage: 4, level: 2 }), /硫酸/);
  assert.match(getBuildingLabel({ type: 'oxid', stage: 2, level: 1 }), /臭氧/);
  assert.match(getBuildingLabel({ type: 'chelate', stage: 6, level: 3 }), /EDTA/);
  assert.match(getBuildingLabel({ type: 'alkali', stage: 6, level: 3 }), /钫/);
  assert.match(getBuildingLabel({ type: 'cryo_turret', level: 7 }), /VII/);
  assert.match(getBuildingLabel({ type: 'atm', level: 2 }), /II/);
});

test('v2.1 室友性格/每日挑战/成就数据完整', async () => {
  const social = await import('../src/content/social.js');
  assert.equal(social.ROOMMATE_TRAITS.economist.request.cost.dream > 0, true);
  assert.equal(Object.keys(social.ACHIEVEMENTS).length >= 9, true);
  assert.equal(social.DAILY_MODIFIERS.length >= 4, true);
  const a = social.getDailyPlan(new Date('2026-10-25T12:00:00'));
  const b = social.getDailyPlan(new Date('2026-10-25T23:00:00'));
  assert.deepEqual(a.modifierIds, b.modifierIds);
  assert.equal(a.modifierIds.length, 2);
  assert.notEqual(a.modifierIds[0], a.modifierIds[1]);
  const effects = social.getDailyEffects(['thin_air', 'brittle']);
  assert.equal(effects.economyMult, 0.9);
  assert.equal(effects.doorHpMult, 0.85);
});

test('全纯试剂设备建造升级、门与炮台物价上调守卫', () => {
  // 1. 除层析仪外，全部 11 种常规功能设备（矿机、取款机、增幅、辅助、护门）一律纯试剂建造与升级
  const pureReagentDevices = DEVICES.filter((d) => d.type !== 'analyzer');
  assert.equal(pureReagentDevices.length, 11);
  for (const dev of pureReagentDevices) {
    assert.equal(dev.buildCost.dream, 0, `${dev.type} 建造必须纯试剂（dream === 0）`);
    assert.ok(dev.buildCost.reagent > 0, `${dev.type} 建造必须消耗试剂`);
    for (let lv = 1; lv < dev.maxLevel; lv += 1) {
      const up = getDeviceUpgradeCost(dev.type, lv);
      assert.equal(up.dream, 0, `${dev.type} Lv.${lv}->${lv + 1} 升级必须纯试剂`);
      assert.ok(up.reagent > 0, `${dev.type} Lv.${lv}->${lv + 1} 升级必须消耗试剂`);
    }
  }
  const mineDef = getDeviceDef('dream_mine');
  assert.equal(mineDef.buildCost.dream, 0);
  assert.ok(mineDef.buildCost.reagent >= 10);

  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 808, autoBed: true });
  state.buildings = [];
  state.player.dream = 0;
  state.player.reagent = mineDef.buildCost.reagent;
  const tile = { x: 4, y: 2 };
  assert.equal(isBuildableTile(ROOMS.find((r) => r.id === 'room-301'), tile), true);

  const res = build(state, 'dream_mine', {}, tile);
  assert.equal(res.ok, true, `0 梦能下应可纯试剂建造梦晶矿机: ${res.error}`);
  assert.equal(state.player.dream, 0);
  assert.equal(state.player.reagent, 0);

  const sold = sellBuilding(state, res.id);
  assert.equal(sold.ok, true);
  assert.equal(state.player.dream, 0);
  assert.equal(state.player.reagent, Math.floor(mineDef.buildCost.reagent * CONFIG.sellRefund));

  // 2. 气密门升级费用上调且严格递增（Lv.1->2 >= 110）
  let prevDream = 0;
  for (let lv = 1; lv < CONFIG.door.maxLevel; lv += 1) {
    const cost = getDoorUpgradeCost(lv);
    assert.ok(cost.dream > prevDream);
    if (lv === 1) assert.ok(cost.dream >= 110, `门 Lv.1->2 价格应上调（实际 ${cost.dream}）`);
    prevDream = cost.dream;
  }

  // 3. 炮台物价上调：1 阶 <= 起始梦能，高阶与特化炮台均上调且跨阶严格递增
  for (const series of TOWER_SERIES) {
    assert.ok(series.stages[0].buildCost.dream <= CONFIG.startingDream, `${series.label} 1 阶应开局可建`);
    assert.ok(series.stages[5].buildCost.dream >= 20000, `${series.label} 6 阶造价应上调至 >= 20000`);
    for (let i = 1; i < series.stages.length; i += 1) {
      assert.ok(series.stages[i].buildCost.dream > series.stages[i - 1].buildCost.dream);
    }
  }
  const cryo = SPECIAL_TOWERS.find((t) => t.type === 'cryo_turret');
  const tesla = SPECIAL_TOWERS.find((t) => t.type === 'tesla_coil');
  assert.ok(cryo.buildCost.dream >= 320);
  assert.ok(tesla.buildCost.dream >= 360);
});

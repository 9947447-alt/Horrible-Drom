// v3.0 Phase 3：惊悚手绘梦魇、爪牙、技能特效及化学线稿图标集单测。
// 运行：node --test tests/v3-nightmares-icons.test.js

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  NIGHTMARES,
  REACTIONS,
  ACID_STAGES,
  SPECIAL_TOWERS,
  DEVICES,
  ACHIEVEMENTS,
  DAMAGE_TYPES,
  getRoomFloorMeta,
} from '../src/content/index.js';
import { createRun } from '../src/game/index.js';
import { icon, hasIcon, nightmarePortrait, hasNightmarePortrait } from '../src/ui/icons.js';
import { createView, createCameraState } from '../src/render/layout.js';
import { getNightmareLook } from '../src/render/themes.js';
import { computeNightmareVisuals, nightmareBodyCenter, drawNightmares } from '../src/render/nightmares.js';
import { createFxSystem } from '../src/render/fx.js';

const EXPECTED_ICON_KEYS = [
  'play', 'pause', 'close', 'check', 'x', 'plus', 'minus',
  'arrowLeft', 'arrowRight', 'arrowUp', 'chevronDown', 'chevronRight',
  'expand', 'rotate', 'home', 'restart', 'settings', 'book', 'info',
  'question', 'warning', 'alert', 'lock', 'eye', 'target', 'grid',
  'star', 'crown', 'trophy', 'targetHit', 'dice', 'level', 'infinity',
  'trash', 'wrench', 'sell', 'upgrade', 'filter', 'volume', 'mute',
  'motion', 'shake', 'keyboard', 'dot', 'slash', 'clock', 'moon', 'sun',
  'dream', 'reagent', 'pressure', 'heart', 'shield', 'shieldHalf', 'flame',
  'cold', 'snow', 'bolt', 'wind', 'drop', 'corrosion', 'impact', 'skull',
  'ghost', 'spark', 'burst', 'ring', 'tube', 'bubbles', 'flask', 'spray',
  'layers', 'pool', 'cash', 'acid', 'analyzer', 'condenser', 'vent',
  'catalyst', 'neutralizer', 'accelerator', 'atm', 'bed', 'door', 'shower',
  'lamp', 'notebook', 'beaker', 'testtube', 'hazard', 'tape', 'pin',
  'users', 'activity', 'radiation', 'fingerprint', 'mortarboard',
  'flaskGroup', 'log', 'tap', 'radio', 'archive', 'reaction', 'calendar',
  'bond',
];

const EXPECTED_ALIASES = [
  'flame', 'snow', 'bolt', 'wind', 'drop', 'impact', 'tube', 'bubbles',
  'droplet', 'flask', 'spray', 'burst', 'layers', 'spark', 'pool', 'cash',
  'ring', 'acid', 'snowflake', 'relic', 'achievement', 'fog',
];

function createFullMockCtx() {
  const ops = [];
  const noop = () => {};
  return {
    ops,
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
    beginPath() { ops.push('beginPath'); },
    closePath() { ops.push('closePath'); },
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() { ops.push('quadraticCurveTo'); },
    rect() {},
    arc() { ops.push('arc'); },
    ellipse() { ops.push('ellipse'); },
    clip() { ops.push('clip'); },
    setLineDash() {},
    fill() { ops.push('fill'); },
    stroke() { ops.push('stroke'); },
    fillRect() { ops.push('fillRect'); },
    strokeRect() { ops.push('strokeRect'); },
    drawImage() { ops.push('drawImage'); },
    fillText(text) { ops.push(`text:${String(text)}`); },
    strokeText: noop,
    measureText(text) { return { width: String(text || '').length * 8 }; },
    createRadialGradient() {
      return { addColorStop: noop };
    },
    createLinearGradient() {
      return { addColorStop: noop };
    },
  };
}

test('全套 102 个图标与 22 个别名均完整覆盖且保持 SVG 契约', () => {
  const dotBody = icon('__missing__').replace(/^<svg[^>]*>|<\/svg>$/g, '');
  for (const key of EXPECTED_ICON_KEYS) {
    assert.equal(hasIcon(key), true, `hasIcon("${key}") 应为 true`);
    const svg = icon(key, 'test-cls', 16);
    assert.ok(svg.startsWith('<svg class="ico test-cls" width="16" height="16"'), `${key} 应保留 class/width/height 签名`);
    assert.ok(svg.includes('viewBox="0 0 24 24"'), `${key} 应包含 24x24 viewBox`);
    assert.ok(svg.includes('currentColor'), `${key} 应兼容 currentColor`);
    if (key !== 'dot') {
      const body = svg.replace(/^<svg[^>]*>|<\/svg>$/g, '');
      assert.notEqual(body, dotBody, `${key} 不应退化为占位 dot`);
    }
  }

  for (const alias of EXPECTED_ALIASES) {
    assert.equal(hasIcon(alias), true, `别名 hasIcon("${alias}") 应为 true`);
  }

  const contentIcons = [
    ...Object.values(DAMAGE_TYPES).map((d) => d.icon),
    ...REACTIONS.map((r) => r.icon),
    ...ACID_STAGES.map((s) => s.icon),
    ...SPECIAL_TOWERS.map((t) => t.icon),
    ...DEVICES.map((d) => d.icon),
    ...ACHIEVEMENTS.map((a) => a.icon),
  ];
  for (const name of contentIcons) {
    assert.equal(hasIcon(name), true, `content 引用图标 "${name}" 必须存在`);
  }

  const noDim = icon('flask', '', NaN);
  assert.ok(!/\swidth="/.test(noDim) && !/\sheight="/.test(noDim), '非数字 size 不应输出 width/height 属性');
});

test('6 种梦魇手绘肖像徽记唯一、可识别且未知类型安全回退', () => {
  const bodies = new Set();
  for (const def of NIGHTMARES) {
    assert.equal(hasNightmarePortrait(def.id), true, `${def.id} 应有专属手绘肖像`);
    const svg = nightmarePortrait(def.id, 'nm-cls', 22);
    assert.ok(svg.includes('class="ico ico--nightmare nm-cls"'), `${def.id} 应带 ico--nightmare 类`);
    assert.ok(svg.includes('width="22" height="22"'));
    assert.ok(svg.includes('viewBox="0 0 24 24"') && svg.includes('currentColor'));
    bodies.add(svg);
  }
  assert.equal(bodies.size, NIGHTMARES.length, '6 种梦魇肖像应各具独特线条造型');

  assert.equal(hasNightmarePortrait('unknown_boss'), false);
  const fallback = nightmarePortrait('unknown_boss');
  assert.ok(fallback.includes('viewBox="0 0 24 24"'), '未知梦魇类型应安全回退而不抛错');
});

test('6 种梦魇与 2 种爪牙在所有状态/形态下渲染无异常且只读 state', () => {
  const state = createRun({ roomId: 'room-301', difficulty: 'nightmare', seed: 19, autoBed: true });
  const meta = getRoomFloorMeta('room-301');
  const now = 240;
  state.now = now;

  state.activeNightmares = NIGHTMARES.map((def, i) => ({
    id: `nm-${def.id}`,
    type: def.id,
    secondary: i % 2 === 1,
    level: i === 0 || i === 5 ? 14 : 6 + i,
    hp: i % 2 === 0 ? 320 : 1100,
    maxHp: 1000,
    pos: { x: meta.doorOutsideWorld.x + (i - 2) * 0.6, y: meta.doorOutsideWorld.y },
    facing: { x: 0, y: -1 },
    targetRoomId: 'room-301',
    state: i % 3 === 0 ? 'attack' : i % 3 === 1 ? 'move' : 'retreat',
    attackInterval: 2.0,
    attackTimer: i === 0 ? 0.12 : 0.7,
    revealUntil: def.id === 'carbon_monoxide' ? 0 : now + 4,
    statuses: {
      burnUntil: i === 1 ? now + 5 : 0,
      slowUntil: i === 2 ? now + 5 : 0,
      stunUntil: i === 3 ? now + 2 : 0,
      stealthUntil: def.id === 'carbon_monoxide' ? now + 6 : 0,
      shieldUntil: def.id === 'benzene' ? now + 5 : 0,
      sunderUntil: i === 4 ? now + 4 : 0,
      repairLockUntil: def.id === 'hydrogen_sulfide' ? now + 4 : 0,
    },
  }));

  state.minions = [
    { id: 'm-drop', kind: 'droplet', hp: 40, maxHp: 80, targetRoomId: 'room-301', alive: true },
    { id: 'm-spec', kind: 'specimen', hp: 60, maxHp: 90, targetRoomId: 'room-301', alive: true },
  ];

  // 确认 themes.js 补强后的色板键全部就绪
  for (const def of NIGHTMARES) {
    const look = getNightmareLook(def.id);
    assert.ok(look.hatch && look.finalGlow, `${def.id} 色板应包含 hatch 与 finalGlow`);
  }

  const snapshotBefore = JSON.stringify(state);
  const view = createView({
    cssW: 1280,
    cssH: 720,
    camera: createCameraState({ x: meta.doorOutsideWorld.x, y: meta.doorOutsideWorld.y, zoom: 1 }),
  });
  const ctx = createFullMockCtx();
  const env = { state, view, now, simNow: now, reducedMotion: false };

  const visuals = computeNightmareVisuals(env);
  assert.equal(visuals.length, NIGHTMARES.length);
  assert.equal(visuals[0].finalForm, true);
  assert.ok(visuals[0].impact > 0 || visuals[0].windup >= 0);

  for (const v of visuals) {
    const c = nightmareBodyCenter(v);
    assert.ok(Number.isFinite(c.x) && Number.isFinite(c.y));
  }

  drawNightmares(ctx, { ...env, nightmareVisuals: visuals });
  assert.ok(ctx.ops.includes('fill') && ctx.ops.includes('stroke'), '应产生实际手绘绘制调用');
  assert.equal(JSON.stringify(state), snapshotBefore, 'drawNightmares 必须严格只读 state');

  // reducedMotion 守卫：不同 now 下坐标必须完全一致（零晃动/零位移）
  const r1 = computeNightmareVisuals({ state, view, now: 100, simNow: 100, reducedMotion: true });
  const r2 = computeNightmareVisuals({ state, view, now: 137.4, simNow: 100, reducedMotion: true });
  for (let i = 0; i < r1.length; i++) {
    assert.equal(r1[i].x, r2[i].x, 'reducedMotion 下 X 坐标不应随时间抖动');
    assert.equal(r1[i].y, r2[i].y, 'reducedMotion 下 Y 坐标不应随时间抖动');
    assert.equal(r1[i].breath, 1, 'reducedMotion 下 breath 应保持 1');
  }
  const reducedCtx = createFullMockCtx();
  drawNightmares(reducedCtx, { state, view, now: 100, simNow: 100, reducedMotion: true, nightmareVisuals: r1 });
  assert.ok(reducedCtx.ops.includes('stroke'));
});

test('fx.js 针对 6 种梦魇技能触发专属世界爆发特效且只读 state.fx', () => {
  const state = createRun({ roomId: 'room-301', difficulty: 'normal', seed: 7, autoBed: true });
  const meta = getRoomFloorMeta('room-301');
  const view = createView({
    cssW: 1280,
    cssH: 720,
    camera: createCameraState({ x: meta.doorOutsideWorld.x, y: meta.doorOutsideWorld.y, zoom: 1 }),
  });

  state.activeNightmares = NIGHTMARES.map((def, i) => ({
    id: `fx-${def.id}`,
    type: def.id,
    level: 6,
    hp: 500,
    maxHp: 500,
    pos: { x: meta.doorOutsideWorld.x + i * 0.4, y: meta.doorOutsideWorld.y },
    facing: { x: 0, y: -1 },
    targetRoomId: 'room-301',
    state: 'attack',
    statuses: {},
  }));
  state.fx = NIGHTMARES.map((def, i) => ({
    id: `skill-fx-${i}`,
    kind: 'skill',
    space: 'screen',
    x: 0,
    y: 0,
    text: def.skillNames[0],
    color: def.accent,
    bornAt: 10,
    ttl: 1.6,
  }));

  const snap = JSON.stringify(state);
  const fx = createFxSystem();
  const env = { state, view, now: 10.2, simNow: 10.2, reducedMotion: false };
  env.nightmareVisuals = computeNightmareVisuals(env);
  fx.sync(env);
  fx.update(0.05, env);

  const ctx = createFullMockCtx();
  fx.drawWorld(ctx, env);
  fx.drawScreen(ctx, env);

  assert.equal(JSON.stringify(state), snap, 'fx 系统不得修改 state 或 state.fx');
  assert.ok(ctx.ops.includes('arc') && ctx.ops.includes('stroke'), '梦魇技能应生成可见环爆/粒子/光束');
});

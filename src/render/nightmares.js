// 2D 俯视手绘线稿风梦魇与爪牙渲染：
// 直接按 n.pos / n.facing 投影到 36×24 楼层平面，区分 6 种梦魇轮廓、攻门冲撞与状态效果。
// 严格只读 state；禁用 iso.js；遵循 reducedMotion。

import { TAU, clamp, hash01, hashString, rgba } from './util.js';
import * as layoutMod from './layout.js';
import * as paintMod from './paint.js';
import {
  drawGlow, drawSoftShadow, drawText, blobPath, flameShape, boltPath, roundRect, dot, FONT_SANS,
} from './paint.js';
import { getNightmareLook } from './themes.js';
import { FLOORPLAN, getNightmare, getRoomFloorMeta } from '../content/index.js';

function getView(env) {
  return env?.view || env?.layout || { cssW: 1280, cssH: 720, camX: 18, camY: 12, zoom: 1, tilePx: 48 };
}

function toScreen(view, wx, wy) {
  if (typeof layoutMod.worldToScreen === 'function') {
    return layoutMod.worldToScreen(view, wx, wy);
  }
  const tilePx = view.tilePx || 48;
  return {
    x: (view.cssW || 1280) * 0.5 + (wx - (view.camX || 0)) * tilePx,
    y: (view.cssH || 720) * 0.5 + (wy - (view.camY || 0)) * tilePx,
  };
}

function sCircle(ctx, cx, cy, r, opts = {}) {
  if (typeof paintMod.sketchCircle === 'function') {
    paintMod.sketchCircle(ctx, cx, cy, r, opts);
    return;
  }
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(0.5, r), 0, TAU);
  if (opts.fill) {
    ctx.fillStyle = opts.fill;
    ctx.fill();
  }
  if (opts.color !== null) {
    ctx.strokeStyle = opts.color || '#f3e7cf';
    ctx.lineWidth = opts.lineWidth ?? 1.4;
    if (opts.dash) ctx.setLineDash(opts.dash);
    ctx.stroke();
  }
  ctx.restore();
}

function sPoly(ctx, points, opts = {}) {
  if (!points || points.length < 2) return;
  if (typeof paintMod.sketchPoly === 'function') {
    paintMod.sketchPoly(ctx, points, opts);
    return;
  }
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  if (opts.close !== false) ctx.closePath();
  if (opts.fill) {
    ctx.fillStyle = opts.fill;
    ctx.fill();
  }
  ctx.strokeStyle = opts.color || '#f3e7cf';
  ctx.lineWidth = opts.lineWidth ?? 1.4;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

function sLine(ctx, x1, y1, x2, y2, opts = {}) {
  if (typeof paintMod.sketchLine === 'function') {
    paintMod.sketchLine(ctx, x1, y1, x2, y2, opts);
    return;
  }
  ctx.save();
  ctx.strokeStyle = opts.color || '#f3e7cf';
  ctx.lineWidth = opts.lineWidth ?? 1.4;
  ctx.lineCap = 'round';
  if (opts.dash) ctx.setLineDash(opts.dash);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

function resolveFacing(n, targetRoomId) {
  const f = n?.facing;
  if (f && Number.isFinite(f.x) && Number.isFinite(f.y) && Math.hypot(f.x, f.y) > 1e-4) {
    const len = Math.hypot(f.x, f.y);
    return { x: f.x / len, y: f.y / len };
  }
  if (targetRoomId && n?.pos) {
    const meta = getRoomFloorMeta(targetRoomId);
    if (meta) {
      const dx = meta.doorPointWorld.x - n.pos.x;
      const dy = meta.doorPointWorld.y - n.pos.y;
      const len = Math.hypot(dx, dy);
      if (len > 1e-4) return { x: dx / len, y: dy / len };
    }
  }
  return { x: 0, y: -1 };
}

function resolveWorldPos(n) {
  if (n?.pos && Number.isFinite(n.pos.x) && Number.isFinite(n.pos.y)) {
    return { x: n.pos.x, y: n.pos.y };
  }
  const meta = n?.targetRoomId ? getRoomFloorMeta(n.targetRoomId) : null;
  if (meta) return { ...meta.doorOutsideWorld };
  return { ...FLOORPLAN.stairs.spawn };
}

// ---------------- 视觉计算 ----------------

export function computeNightmareVisuals(env) {
  const view = getView(env);
  const state = env?.state;
  const now = env?.now || 0;
  const simNow = env?.simNow ?? now;
  const reduced = Boolean(env?.reducedMotion);
  const tilePx = view.tilePx || 48;
  const baseScale = tilePx / 48;

  const actives = (state?.activeNightmares || []).filter((n) => n && !n.dead && n.state !== 'dead');
  if (!actives.length) return [];

  const visuals = [];
  for (let i = 0; i < actives.length; i++) {
    const n = actives[i];
    const basePos = resolveWorldPos(n);
    const facing = resolveFacing(n, n.targetRoomId);
    const angle = Math.atan2(facing.y, facing.x);
    const seed = hashString(String(n.id || n.type || i));
    const phase = (seed % 1000) / 1000;
    const level = clamp(n.level || 1, 1, 14);
    const hpRatio = n.maxHp > 0 ? clamp(n.hp / n.maxHp, 0, 1) : 1;

    const st = n.statuses || {};
    const stunned = st.stunUntil > simNow || (typeof n.disabledUntil === 'number' && n.disabledUntil > simNow);
    const burning = st.burnUntil > simNow;
    const slowed = st.slowUntil > simNow;
    const stealthed = st.stealthUntil > simNow;
    const revealed = n.revealUntil > simNow;
    const hidden = stealthed && !revealed && !stunned;
    const shielded = st.shieldUntil > simNow;
    const sundered = st.sunderUntil > simNow || st.repairLockUntil > simNow;
    const enraged = hpRatio < 0.4;
    const retreat = n.state === 'retreat';
    const attacking = n.state === 'attack';

    // 攻门冲撞偏移：attackTimer 归零前瞬间向前扑出
    let lungeWorld = 0;
    if (attacking && !reduced && !stunned) {
      const interval = Math.max(0.2, n.attackInterval || 2);
      const progress = 1 - clamp((n.attackTimer ?? interval) / interval, 0, 1);
      if (progress > 0.78) {
        lungeWorld = Math.sin(((progress - 0.78) / 0.22) * Math.PI) * 0.24;
      }
    }
    const swayWorld = reduced || retreat ? 0 : Math.sin(now * 2.2 + phase * TAU) * 0.04;
    const wx = basePos.x + facing.x * lungeWorld - facing.y * swayWorld;
    const wy = basePos.y + facing.y * lungeWorld + facing.x * swayWorld;
    const screen = toScreen(view, wx, wy);

    const typeScale = n.type === 'benzene' ? 1.12 : n.type === 'formaldehyde' ? 1.08 : 1.0;
    const scale = baseScale * typeScale * (n.secondary ? 0.9 : 1) * (1 + (level - 1) * 0.014);

    const pulseMap = env?.pulses?.boss;
    const flash = clamp(
      (pulseMap && typeof pulseMap.get === 'function' ? pulseMap.get(n.id) : pulseMap?.[n.id]) || 0,
      0,
      1,
    );

    visuals.push({
      n,
      x: screen.x,
      y: screen.y,
      wx,
      wy,
      angle,
      scale,
      radius: 19 * scale,
      seed,
      phase,
      level,
      hpRatio,
      burning,
      slowed,
      stunned,
      stealthed,
      revealed,
      hidden,
      shielded,
      sundered,
      enraged,
      finalForm: level >= 14,
      retreat,
      attacking,
      flash,
    });
  }
  return visuals;
}

export function nightmareBodyCenter(v) {
  if (!v) return { x: 0, y: 0 };
  return { x: v.x, y: v.y };
}

// ---------------- 主绘制入口 ----------------

export function drawNightmares(ctx, env) {
  const visuals = Array.isArray(env?.nightmareVisuals) && env.nightmareVisuals.length
    ? env.nightmareVisuals
    : computeNightmareVisuals(env);
  const state = env?.state;
  const view = getView(env);
  const now = env?.now || 0;
  const reduced = Boolean(env?.reducedMotion);

  // 1. 先绘制小魇/分身（state.minions）
  drawMinions(ctx, state, view, now, reduced);

  // 2. 绘制主/副梦魇
  const pulseMap = env?.pulses?.boss;
  for (const v of visuals) {
    const liveFlash = clamp(
      (pulseMap && typeof pulseMap.get === 'function' ? pulseMap.get(v.n?.id) : pulseMap?.[v.n?.id]) || 0,
      0,
      1,
    );
    drawNightmareEntity(ctx, v, now, reduced, Math.max(v.flash || 0, liveFlash));
  }
}

// ---------------- 小魇 / 爪牙绘制 ----------------

function drawMinions(ctx, state, view, now, reduced) {
  const minions = Array.isArray(state?.minions) ? state.minions : [];
  if (!minions.length) return;
  const s = (view.tilePx || 48) / 48;

  for (let i = 0; i < minions.length; i++) {
    const m = minions[i];
    if (!m || !m.alive) continue;
    const meta = m.targetRoomId ? getRoomFloorMeta(m.targetRoomId) : null;
    const anchor = m.pos || meta?.doorOutsideWorld || FLOORPLAN.stairs.spawn;
    const seed = hashString(String(m.id || i));
    const spreadAng = hash01(seed, 1) * TAU;
    const spreadDist = 0.25 + hash01(seed, 2) * 0.42;
    const wobble = reduced ? 0 : Math.sin(now * 5 + seed) * 0.05;
    const wx = anchor.x + Math.cos(spreadAng) * spreadDist + wobble;
    const wy = anchor.y + Math.sin(spreadAng) * spreadDist;
    const p = toScreen(view, wx, wy);

    ctx.save();
    if (m.kind === 'droplet') {
      // 汞形分裂液滴：金属银蓝有机液珠
      drawGlow(ctx, '#9fd0f0', p.x, p.y, 10 * s, 0.22);
      ctx.fillStyle = '#8fa4b5';
      blobPath(ctx, p.x, p.y, 7.5 * s, 6.5 * s, seed, reduced ? 0 : now * 2.5, 0.14, 10);
      ctx.fill();
      ctx.strokeStyle = '#e2f2fc';
      ctx.lineWidth = Math.max(0.9, 1.2 * s);
      ctx.stroke();
      dot(ctx, p.x - 2 * s, p.y - 2 * s, 1.6 * s, '#ffffff');
    } else {
      // 甲醛标本虫：暗粉节肢剪影
      drawGlow(ctx, '#e8b6c8', p.x, p.y, 10 * s, 0.2);
      const pts = [
        { x: p.x, y: p.y - 7 * s },
        { x: p.x + 6 * s, y: p.y + 1 * s },
        { x: p.x + 3 * s, y: p.y + 7 * s },
        { x: p.x - 3 * s, y: p.y + 7 * s },
        { x: p.x - 6 * s, y: p.y + 1 * s },
      ];
      sPoly(ctx, pts, {
        fill: '#3d2530',
        color: '#e8b6c8',
        lineWidth: Math.max(1, 1.2 * s),
        seed,
        reducedMotion: true,
      });
      dot(ctx, p.x - 2 * s, p.y - 2 * s, 1.1 * s, '#fff0f5');
      dot(ctx, p.x + 2 * s, p.y - 2 * s, 1.1 * s, '#fff0f5');
    }

    // 迷你血条
    if (m.maxHp > 0 && m.hp < m.maxHp) {
      const bw = 16 * s;
      const ratio = clamp(m.hp / m.maxHp, 0, 1);
      ctx.fillStyle = 'rgba(8,10,14,0.85)';
      ctx.fillRect(p.x - bw * 0.5, p.y - 11 * s, bw, 2.5 * s);
      ctx.fillStyle = m.kind === 'droplet' ? '#9fd0f0' : '#e8b6c8';
      ctx.fillRect(p.x - bw * 0.5, p.y - 11 * s, bw * ratio, 2.5 * s);
    }
    ctx.restore();
  }
}

// ---------------- 6 种梦魇 2D 俯视手绘线稿 ----------------

function drawNightmareEntity(ctx, v, now, reduced, flash = v.flash || 0) {
  const { n, x, y, angle, scale: s } = v;
  const look = getNightmareLook(n.type);
  const def = getNightmare(n.type);

  ctx.save();
  if (v.hidden) {
    ctx.globalAlpha = 0.24;
  } else if (v.retreat) {
    ctx.globalAlpha = 0.72;
  }

  // 脚下阴影与灵气光环
  if (!v.hidden) {
    drawSoftShadow(ctx, x + 2 * s, y + 3 * s, 21 * s, 21 * s, 0.5);
    drawGlow(ctx, look.glow, x, y, 28 * s, v.enraged ? 0.36 : 0.22);
  }

  // 旋转体（按 n.facing 朝向）
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  switch (n.type) {
    case 'benzene':
      drawBenzeneNightmare(ctx, v, look, s, now, reduced);
      break;
    case 'phosphorus':
      drawPhosphorusNightmare(ctx, v, look, s, now, reduced);
      break;
    case 'mercury':
      drawMercuryNightmare(ctx, v, look, s, now, reduced);
      break;
    case 'hydrogen_sulfide':
      drawH2SNightmare(ctx, v, look, s, now, reduced);
      break;
    case 'carbon_monoxide':
      drawCONightmare(ctx, v, look, s, now, reduced);
      break;
    case 'formaldehyde':
      drawFormaldehydeNightmare(ctx, v, look, s, now, reduced);
      break;
    default:
      sCircle(ctx, 0, 0, 16 * s, { fill: look.ink, color: look.accent, lineWidth: 2 * s });
      break;
  }

  // 受击闪白叠层
  if (flash > 0.05) {
    sCircle(ctx, 0, 0, 17 * s, {
      fill: rgba('#ffffff', flash * 0.45),
      color: '#ffffff',
      lineWidth: 1.5 * s,
      reducedMotion: true,
    });
  }

  ctx.restore();

  // 状态视觉提示（护盾 / 减速 / 灼烧 / 眩晕 / 显隐 / 破防）
  drawStatusOverlays(ctx, v, s, now, reduced);

  // 头顶简洁血条与名称（隐身且未被反隐时弱化显示）
  if (!v.hidden) {
    drawNightmareHud(ctx, v, def, look, s);
  }

  ctx.restore();
}

function drawBenzeneNightmare(ctx, v, look, s, now, reduced) {
  // 苯环幽影：旋转六元几何棱环 + 6 颗顶点之眼 + 外伸触须
  const rot = reduced ? 0 : now * 0.7;
  ctx.save();
  ctx.rotate(rot);
  const r = 17.5 * s;
  const pts = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    pts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
    // 顶点微触须
    sLine(ctx, Math.cos(a) * r, Math.sin(a) * r, Math.cos(a) * (r + 6 * s), Math.sin(a) * (r + 6 * s), {
      color: look.accent,
      lineWidth: 1.2 * s,
      seed: v.seed + i,
      reducedMotion: true,
    });
  }
  sPoly(ctx, pts, {
    fill: rgba(look.ink, 0.92),
    color: look.accent,
    lineWidth: Math.max(1.4, 2 * s),
    seed: v.seed,
    amp: 1.0,
    now,
    reducedMotion: reduced,
  });
  sCircle(ctx, 0, 0, 9.5 * s, {
    color: look.eye,
    lineWidth: 1.3 * s,
    dash: [3.5 * s, 2.5 * s],
    reducedMotion: true,
  });
  for (const pt of pts) {
    dot(ctx, pt.x, pt.y, 2.3 * s, look.eyeCore);
  }
  ctx.restore();
  // 朝向前方指示主眼
  dot(ctx, 11 * s, 0, 3 * s, look.eyeCore);
}

function drawPhosphorusNightmare(ctx, v, look, s, now, reduced) {
  // 白磷鬼火：锯齿磷火外冠 + 焦黑人形肩廓 + 磷绿双眼
  ctx.save();
  ctx.fillStyle = rgba(look.flameLow, 0.55);
  blobPath(ctx, 0, 0, 18 * s, 16 * s, v.seed, reduced ? 0 : now * 3.4, 0.22, 14);
  ctx.fill();
  ctx.strokeStyle = look.accent;
  ctx.lineWidth = Math.max(1.2, 1.7 * s);
  ctx.stroke();

  if (!reduced) {
    flameShape(ctx, -6 * s, 6 * s, 14 * s, 18 * s, now * 1.6, v.seed, {
      hot: look.flameHot,
      mid: look.flameMid,
      low: look.flameLow,
    });
  }
  sCircle(ctx, 2 * s, 0, 9 * s, {
    fill: look.ink,
    color: look.flameHot,
    lineWidth: 1.4 * s,
    seed: v.seed + 2,
    reducedMotion: true,
  });
  dot(ctx, 6 * s, -3 * s, 2.1 * s, look.eyeCore);
  dot(ctx, 6 * s, 3 * s, 2.1 * s, look.eyeCore);
  ctx.restore();
}

function drawMercuryNightmare(ctx, v, look, s, now, reduced) {
  // 汞形怪：重液态金属多叶轮廓 + 镜面银白高光 + 卫星液滴
  ctx.save();
  ctx.fillStyle = look.ink;
  blobPath(ctx, 0, 0, 17.5 * s, 15.5 * s, v.seed, reduced ? 0 : now * 1.9, 0.16, 16);
  ctx.fill();
  ctx.strokeStyle = '#e8f5ff';
  ctx.lineWidth = Math.max(1.4, 1.9 * s);
  ctx.stroke();

  // 镜面高光弧
  sCircle(ctx, 4 * s, -4 * s, 6 * s, {
    fill: rgba('#ffffff', 0.32),
    color: '#ffffff',
    lineWidth: 1.1 * s,
    reducedMotion: true,
  });
  // 两颗环绕卫星液滴
  for (let i = 0; i < 2; i++) {
    const a = (reduced ? 0.6 : now * 1.8) + i * Math.PI;
    const dx = Math.cos(a) * 21 * s;
    const dy = Math.sin(a) * 18 * s;
    sCircle(ctx, dx, dy, 3.4 * s, {
      fill: look.inkSoft,
      color: '#e8f5ff',
      lineWidth: 1 * s,
      reducedMotion: true,
    });
  }
  dot(ctx, 8 * s, -3 * s, 2 * s, look.eyeCore);
  dot(ctx, 8 * s, 3 * s, 2 * s, look.eyeCore);
  ctx.restore();
}

function drawH2SNightmare(ctx, v, look, s, now, reduced) {
  // 硫化氢瘴气：外围弥散毒雾团 + 中央防毒面具俯视轮廓
  ctx.save();
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + (reduced ? 0 : now * 0.5);
    const ox = Math.cos(a) * 9 * s;
    const oy = Math.sin(a) * 9 * s;
    ctx.fillStyle = rgba(look.gas, 0.28);
    blobPath(ctx, ox, oy, 11 * s, 10 * s, v.seed + i, reduced ? 0 : now * 1.3, 0.15, 10);
    ctx.fill();
  }
  // 中心旧实验服躯干与防毒面具
  sCircle(ctx, 0, 0, 12.5 * s, {
    fill: look.ink,
    color: look.accent,
    lineWidth: Math.max(1.3, 1.7 * s),
    seed: v.seed,
    amp: 0.9,
    reducedMotion: true,
  });
  // 双滤毒罐突出前方左右
  sCircle(ctx, 8 * s, -6.5 * s, 4.2 * s, { fill: look.mask, color: look.accent, lineWidth: 1.1 * s, reducedMotion: true });
  sCircle(ctx, 8 * s, 6.5 * s, 4.2 * s, { fill: look.mask, color: look.accent, lineWidth: 1.1 * s, reducedMotion: true });
  dot(ctx, 6.5 * s, -3 * s, 2 * s, look.eye);
  dot(ctx, 6.5 * s, 3 * s, 2 * s, look.eye);
  ctx.restore();
}

function drawCONightmare(ctx, v, look, s, now, reduced) {
  // 一氧化碳潜影：狭长隐匿烟雾幽影 + 双苍白锐眼 + 扭曲热浪虚线轮廓
  ctx.save();
  const tail = [
    { x: 18 * s, y: 0 },
    { x: 4 * s, y: -12 * s },
    { x: -17 * s, y: -6 * s },
    { x: -12 * s, y: 0 },
    { x: -17 * s, y: 6 * s },
    { x: 4 * s, y: 12 * s },
  ];
  sPoly(ctx, tail, {
    fill: rgba(look.ink, v.hidden ? 0.45 : 0.85),
    color: v.revealed ? '#9ee7d8' : look.accent,
    lineWidth: Math.max(1.2, 1.6 * s),
    seed: v.seed,
    amp: v.hidden ? 1.8 : 1.1,
    now,
    reducedMotion: reduced,
  });
  dot(ctx, 8.5 * s, -3.5 * s, 2.4 * s, '#ffffff');
  dot(ctx, 8.5 * s, 3.5 * s, 2.4 * s, '#ffffff');
  ctx.restore();
}

function drawFormaldehydeNightmare(ctx, v, look, s, now, reduced) {
  // 甲醛标本：俯视重甲圆形标本罐 + 金属螺钉盖环 + 内部浸泡影子
  ctx.save();
  sCircle(ctx, 0, 0, 17 * s, {
    fill: rgba(look.liquidDark, 0.55),
    color: look.glass,
    lineWidth: Math.max(1.5, 2 * s),
    seed: v.seed,
    amp: 0.7,
    reducedMotion: true,
  });
  // 内浸福尔马林液面与标本剪影
  sCircle(ctx, 0, 0, 12.5 * s, {
    fill: rgba(look.liquid, 0.35),
    color: rgba(look.accent, 0.65),
    lineWidth: 1 * s,
    reducedMotion: true,
  });
  sCircle(ctx, 1 * s, 0, 6.8 * s, {
    fill: look.ink,
    color: look.accent,
    lineWidth: 1.2 * s,
    reducedMotion: true,
  });
  // 罐缘 4 颗黄铜螺栓
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + Math.PI * 0.25;
    dot(ctx, Math.cos(a) * 16.5 * s, Math.sin(a) * 16.5 * s, 2.1 * s, '#d9c49e');
  }
  dot(ctx, 4 * s, -2.2 * s, 1.7 * s, look.eyeCore);
  dot(ctx, 4 * s, 2.2 * s, 1.7 * s, look.eyeCore);
  ctx.restore();
}

// ---------------- 状态效果与头顶血条 ----------------

function drawStatusOverlays(ctx, v, s, now, reduced) {
  const { x, y, radius } = v;
  if (v.shielded) {
    sCircle(ctx, x, y, radius + 4 * s, {
      color: '#b49bff',
      lineWidth: 1.6 * s,
      dash: [5 * s, 4 * s],
      seed: v.seed + 11,
      reducedMotion: true,
    });
  }
  if (v.revealed && v.stealthed) {
    sCircle(ctx, x, y, radius + 6 * s, {
      color: '#9ee7d8',
      lineWidth: 1.3 * s,
      dash: [3 * s, 3 * s],
      reducedMotion: true,
    });
  }
  if (v.slowed) {
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + (reduced ? 0 : now * 0.9);
      dot(ctx, x + Math.cos(a) * (radius + 2 * s), y + Math.sin(a) * (radius + 2 * s), 2 * s, '#8fd8ff');
    }
  }
  if (v.burning) {
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + (reduced ? 0.5 : now * 3.1);
      dot(ctx, x + Math.cos(a) * radius * 0.75, y + Math.sin(a) * radius * 0.75, 2.3 * s, '#ff9a5c');
    }
  }
  if (v.stunned) {
    ctx.save();
    ctx.strokeStyle = '#ffe27a';
    ctx.lineWidth = Math.max(1.2, 1.6 * s);
    boltPath(
      ctx,
      x - 10 * s,
      y - radius - 4 * s,
      x + 10 * s,
      y - radius - 4 * s,
      reduced ? v.seed : Math.floor(now * 12),
      5,
      4 * s,
    );
    ctx.stroke();
    ctx.restore();
  }
  if (v.sundered) {
    sLine(ctx, x - 6 * s, y + radius + 3 * s, x + 6 * s, y + radius + 3 * s, {
      color: '#d7e36b',
      lineWidth: 1.6 * s,
      reducedMotion: true,
    });
  }
}

function drawNightmareHud(ctx, v, def, look, s) {
  const { x, y, radius, hpRatio, level } = v;
  const barW = Math.max(36, 46 * s);
  const barH = Math.max(4, 5 * s);
  const topY = y - radius - 13 * s;

  ctx.save();
  // 血条背景与手绘边框
  roundRect(ctx, x - barW * 0.5, topY, barW, barH, 2 * s, 'rgba(8,10,16,0.9)');
  if (hpRatio > 0) {
    const fillColor = v.enraged ? '#ff6b57' : look.accent;
    roundRect(ctx, x - barW * 0.5 + 1, topY + 1, Math.max(2, (barW - 2) * hpRatio), barH - 2, 1.5 * s, fillColor);
  }
  ctx.strokeStyle = 'rgba(243,231,207,0.65)';
  ctx.lineWidth = Math.max(0.8, 1 * s);
  ctx.strokeRect(x - barW * 0.5, topY, barW, barH);

  // 名称与等级小签
  const title = `Lv.${level} ${def?.short || v.n.type}`;
  drawText(ctx, title, x, topY - 7.5 * s, {
    size: clamp(10 * s, 9, 13),
    weight: 700,
    color: '#f3e7cf',
    stroke: 'rgba(8,10,16,0.9)',
    strokeWidth: 3,
  });
  ctx.restore();
}

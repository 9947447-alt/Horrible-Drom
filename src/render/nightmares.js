// 2D 俯视惊悚手绘线稿风梦魇与爪牙渲染：
// 直接按 n.pos / n.facing 投影到 36×24 楼层平面，复用 paint.js 手绘抖动/排线/裂纹原语，
// 区分 6 种梦魇与 2 种爪牙的轮廓、手绘排线阴影、动作演出及隐身/护盾/狂暴/终焉 Lv.14 形态变化。
// 严格只读 state；禁用 iso.js；严格遵守 reducedMotion。

import { TAU, clamp, hash01, hashString, rgba } from './util.js';
import { worldToScreen } from './layout.js';
import {
  sketchLine,
  sketchPoly,
  sketchCircle,
  hatchPoly,
  crackLine,
  flameShape,
  boltPath,
  wavePath,
  blobPath,
  inkSplat,
  dashedEllipse,
  drawGlow,
  drawSoftShadow,
  drawText,
  roundRect,
  dot,
} from './paint.js';
import { getNightmareLook } from './themes.js';
import { FLOORPLAN, getNightmare, getRoom, getRoomFloorMeta } from '../content/index.js';

const WEAKNESS_COLORS = {
  heat: '#ff9a5c',
  cold: '#8fd8ff',
  electric: '#ffe27a',
  wind: '#9ee7d8',
  corrosion: '#b8e37a',
  physical: '#d9c9ad',
};

function getView(env) {
  return env?.view || env?.layout || { cssW: 1280, cssH: 720, camX: 18, camY: 12, zoom: 1, tilePx: 48 };
}

function resolveFacing(n, targetRoomId) {
  const f = n?.facing;
  if (f && Number.isFinite(f.x) && Number.isFinite(f.y)) {
    const len = Math.hypot(f.x, f.y);
    if (len > 1e-4) return { x: f.x / len, y: f.y / len };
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

function hexPoints(r, startAngle = 0) {
  const pts = [];
  for (let i = 0; i < 6; i++) {
    const a = startAngle + (i / 6) * TAU;
    pts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
  }
  return pts;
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
    const moving = n.state === 'move' || n.state === 'chase' || n.state === 'roam';

    const interval = Math.max(0.2, n.attackInterval || 2);
    const attackProgress = attacking ? 1 - clamp((n.attackTimer ?? interval) / interval, 0, 1) : 0;
    const windup = attacking && !stunned ? clamp((attackProgress - 0.45) / 0.35, 0, 1) : 0;
    const impact =
      attacking && !stunned && attackProgress > 0.8
        ? Math.sin(((attackProgress - 0.8) / 0.2) * Math.PI)
        : 0;

    // 攻门蓄力后仰与冲撞位移；reducedMotion 时位移严格归零
    let lungeWorld = 0;
    if (!reduced && attacking && !stunned) {
      lungeWorld = impact > 0 ? impact * 0.26 : -windup * 0.09;
    }
    const swayWorld = reduced || retreat ? 0 : Math.sin(now * (moving ? 3.2 : 2.1) + phase * TAU) * (moving ? 0.045 : 0.025);
    const wx = basePos.x + facing.x * lungeWorld - facing.y * swayWorld;
    const wy = basePos.y + facing.y * lungeWorld + facing.x * swayWorld;
    const screen = worldToScreen(view, wx, wy);

    const typeScale = n.type === 'benzene' ? 1.12 : n.type === 'formaldehyde' ? 1.08 : 1.0;
    const scale = baseScale * typeScale * (n.secondary ? 0.9 : 1) * (1 + (level - 1) * 0.014);
    const breath = reduced ? 1 : 1 + Math.sin(now * (enraged ? 6.0 : 2.8) + phase * TAU) * (enraged ? 0.065 : 0.035);
    const stepPhase = reduced ? 0 : now * (moving ? 5.2 : 1.5) + phase * TAU;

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
      facing,
      angle,
      scale,
      radius: 19.5 * scale,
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
      moving,
      attackProgress,
      windup,
      impact,
      breath,
      stepPhase,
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

  drawMinions(ctx, state, view, now, reduced);

  const pulseMap = env?.pulses?.boss;
  for (const v of visuals) {
    const liveFlash = clamp(
      (pulseMap && typeof pulseMap.get === 'function' ? pulseMap.get(v.n?.id) : pulseMap?.[v.n?.id]) || 0,
      0,
      1,
    );
    drawNightmareEntity(ctx, v, now, reduced, Math.max(v.flash || 0, liveFlash));
  }

  // 统一在顶层绘制可见梦魇头顶等级/血条/状态徽标（防重叠）与屏幕外追踪箭头
  drawAllNightmareHuds(ctx, visuals, view, env);
  drawOffscreenNightmareIndicators(ctx, visuals, view, state, env);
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
    const spreadDist = 0.24 + hash01(seed, 2) * 0.42;
    const wobble = reduced ? 0 : Math.sin(now * 5.2 + seed) * 0.05;
    const wx = anchor.x + Math.cos(spreadAng) * spreadDist + wobble;
    const wy = anchor.y + Math.sin(spreadAng) * spreadDist + (reduced ? 0 : Math.cos(now * 4.3 + seed) * 0.03);
    const p = worldToScreen(view, wx, wy);

    let dirAngle = -Math.PI * 0.5;
    if (meta?.doorPointWorld) {
      const dx = meta.doorPointWorld.x - wx;
      const dy = meta.doorPointWorld.y - wy;
      if (Math.hypot(dx, dy) > 1e-4) dirAngle = Math.atan2(dy, dx);
    }

    ctx.save();
    if (m.kind === 'droplet') {
      // 游动汞滴爪牙：朝门游动的水滴金属 + 镜面斜排线 + 拉丝尾珠
      drawGlow(ctx, '#9fd0f0', p.x, p.y, 11 * s, 0.22);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(dirAngle);
      const dropPts = [
        { x: 8 * s, y: 0 },
        { x: 2 * s, y: -5.5 * s },
        { x: -6 * s, y: -3.8 * s },
        { x: -9 * s, y: 0 },
        { x: -6 * s, y: 3.8 * s },
        { x: 2 * s, y: 5.5 * s },
      ];
      sketchPoly(ctx, dropPts, {
        fill: '#4c5f70',
        fillAlpha: 0.94,
        color: '#e8f5ff',
        lineWidth: Math.max(0.95, 1.25 * s),
        seed,
        amp: 0.7,
        now,
        reducedMotion: reduced,
      });
      sketchLine(ctx, 4.5 * s, -2.5 * s, -1.5 * s, -3.5 * s, {
        color: '#ffffff',
        lineWidth: Math.max(0.8, 1.0 * s),
        seed: seed + 3,
        reducedMotion: true,
        doublePass: false,
      });
      sketchLine(ctx, -8.5 * s, 0, -13 * s, 0, {
        color: '#c7dce8',
        lineWidth: Math.max(0.7, 0.9 * s),
        seed: seed + 5,
        reducedMotion: reduced,
        doublePass: false,
      });
      dot(ctx, -14 * s, 0, 1.5 * s, '#e8f5ff');
      dot(ctx, 3.2 * s, -1.8 * s, 1.3 * s, '#ffffff');
      ctx.restore();
    } else {
      // 甲醛标本虫：3 节分节暗粉躯体 + 节肢触足 + 双针眼
      drawGlow(ctx, '#e8b6c8', p.x, p.y, 11 * s, 0.22);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(dirAngle);
      const legSwing = reduced ? 0 : Math.sin(now * 9 + seed) * 1.6 * s;
      for (let seg = -1; seg <= 1; seg++) {
        const lx = seg * 4.2 * s;
        const swing = seg % 2 === 0 ? legSwing : -legSwing;
        sketchLine(ctx, lx, -3 * s, lx - 1.5 * s + swing, -8.5 * s, {
          color: '#e8b6c8',
          lineWidth: Math.max(0.85, 1.05 * s),
          seed: seed + seg + 10,
          reducedMotion: true,
          doublePass: false,
        });
        sketchLine(ctx, lx, 3 * s, lx - 1.5 * s - swing, 8.5 * s, {
          color: '#e8b6c8',
          lineWidth: Math.max(0.85, 1.05 * s),
          seed: seed + seg + 20,
          reducedMotion: true,
          doublePass: false,
        });
      }
      const bodyPts = [
        { x: 8.5 * s, y: 0 },
        { x: 4 * s, y: -4.2 * s },
        { x: -3.5 * s, y: -4.6 * s },
        { x: -8.5 * s, y: -2 * s },
        { x: -8.5 * s, y: 2 * s },
        { x: -3.5 * s, y: 4.6 * s },
        { x: 4 * s, y: 4.2 * s },
      ];
      sketchPoly(ctx, bodyPts, {
        fill: '#3d2530',
        fillAlpha: 0.95,
        color: '#f0abc0',
        lineWidth: Math.max(0.95, 1.2 * s),
        seed,
        amp: 0.65,
        now,
        reducedMotion: reduced,
      });
      hatchPoly(ctx, bodyPts, 'rgba(240,171,192,0.32)', Math.max(2.5, 3.2 * s), 0.75 * s, seed);
      dot(ctx, 5 * s, -1.7 * s, 1.15 * s, '#fff0f5');
      dot(ctx, 5 * s, 1.7 * s, 1.15 * s, '#fff0f5');
      ctx.restore();
    }

    if (m.maxHp > 0 && m.hp < m.maxHp) {
      const bw = 16 * s;
      const ratio = clamp(m.hp / m.maxHp, 0, 1);
      ctx.fillStyle = 'rgba(8,10,16,0.88)';
      ctx.fillRect(p.x - bw * 0.5, p.y - 12 * s, bw, 2.6 * s);
      ctx.fillStyle = m.kind === 'droplet' ? '#9fd0f0' : '#f0abc0';
      ctx.fillRect(p.x - bw * 0.5, p.y - 12 * s, bw * ratio, 2.6 * s);
    }
    ctx.restore();
  }
}

// ---------------- 公共演出层（投影、拖影、终焉、攻门蓄力撞击） ----------------

function drawSketchShadow(ctx, x, y, s, seed, look) {
  drawSoftShadow(ctx, x + 2.5 * s, y + 3.5 * s, 22 * s, 22 * s, 0.52);
  for (let i = -2; i <= 2; i++) {
    const oy = i * 3.8 * s;
    sketchLine(ctx, x - 9 * s, y + 6 * s + oy, x + 10 * s, y + 2 * s + oy, {
      color: rgba(look.accent, 0.16),
      lineWidth: 0.9 * s,
      seed: seed + i * 7,
      amp: 0.55,
      reducedMotion: true,
      doublePass: false,
    });
  }
}

function drawMotionTrail(ctx, v, look, s, now, reduced) {
  if (!v.moving || v.hidden) return;
  const fx = v.facing?.x ?? 0;
  const fy = v.facing?.y ?? -1;
  const steps = reduced ? 1 : 3;

  for (let i = 1; i <= steps; i++) {
    const dist = (10 + i * 8) * s;
    const tx = v.x - fx * dist;
    const ty = v.y - fy * dist;
    const alpha = (0.42 - i * 0.1) * (reduced ? 0.7 : 1);

    if (v.n.type === 'phosphorus') {
      const side = i % 2 === 0 ? 1 : -1;
      const px = tx - fy * side * 3.5 * s;
      const py = ty + fx * side * 3.5 * s;
      inkSplat(ctx, px, py, 4.2 * s, look.char, alpha * 0.8, v.seed + i * 11);
      dot(ctx, px, py, 1.6 * s, rgba(look.ember, alpha));
    } else if (v.n.type === 'mercury') {
      sketchCircle(ctx, tx, ty, (5.5 - i) * s, {
        fill: rgba(look.shade, alpha * 0.55),
        color: rgba(look.edge, alpha),
        lineWidth: 0.9 * s,
        seed: v.seed + i,
        reducedMotion: true,
        doublePass: false,
      });
    } else if (v.n.type === 'hydrogen_sulfide') {
      ctx.save();
      ctx.fillStyle = rgba(look.gas, alpha * 0.45);
      blobPath(ctx, tx, ty, (8 - i) * s, (6.5 - i * 0.8) * s, v.seed + i, reduced ? 0 : now * 1.4, 0.18, 10);
      ctx.fill();
      ctx.restore();
    } else if (v.n.type === 'carbon_monoxide') {
      ctx.save();
      ctx.strokeStyle = rgba(look.heat, alpha * 0.8);
      ctx.lineWidth = 1.0 * s;
      ctx.setLineDash([3 * s, 3 * s]);
      wavePath(ctx, tx - fy * 6 * s, ty + fx * 6 * s, tx + fy * 6 * s, ty - fx * 6 * s, 1.6 * s, 2, reduced ? 0 : now * 5 + i);
      ctx.stroke();
      ctx.restore();
    } else if (v.n.type === 'benzene') {
      const pts = hexPoints((11 - i * 2) * s, reduced ? 0 : now * 0.6).map((pt) => ({ x: tx + pt.x, y: ty + pt.y }));
      sketchPoly(ctx, pts, {
        color: rgba(look.accent, alpha * 0.7),
        lineWidth: 0.9 * s,
        seed: v.seed + i * 5,
        reducedMotion: true,
        doublePass: false,
      });
    } else {
      inkSplat(ctx, tx, ty, 3.8 * s, look.liquidDark, alpha * 0.7, v.seed + i * 9);
    }
  }
}

function drawFinalFormHalo(ctx, v, look, s, now, reduced) {
  if (!v.finalForm || v.hidden) return;
  const r = 24.5 * s;
  const rot = reduced ? 0.2 : now * 0.55;
  drawGlow(ctx, look.finalGlow || look.glow, v.x, v.y, 36 * s, 0.28);
  dashedEllipse(ctx, v.x, v.y, r, r, {
    color: rgba(look.finalGlow || look.edge, 0.78),
    dash: [5 * s, 3.5 * s],
    offset: reduced ? 0 : -now * 18 * s,
    width: 1.4 * s,
  });
  for (let i = 0; i < 6; i++) {
    const a = rot + (i / 6) * TAU;
    sketchLine(
      ctx,
      v.x + Math.cos(a) * (r - 2 * s),
      v.y + Math.sin(a) * (r - 2 * s),
      v.x + Math.cos(a) * (r + 5.5 * s),
      v.y + Math.sin(a) * (r + 5.5 * s),
      {
        color: look.finalGlow || look.edge,
        lineWidth: 1.3 * s,
        seed: v.seed + i * 13,
        reducedMotion: reduced,
        doublePass: false,
      },
    );
  }
}

function drawAttackCue(ctx, v, look, s, reduced) {
  if (v.hidden) return;
  if (v.windup > 0.12) {
    const pull = 18 * s + (1 - v.windup) * 6 * s;
    for (let side = -1; side <= 1; side += 2) {
      sketchLine(ctx, pull, side * 9 * s, 24 * s, side * 2 * s, {
        color: rgba(look.edge, 0.5 + v.windup * 0.45),
        lineWidth: 1.3 * s,
        seed: v.seed + side * 19,
        reducedMotion: reduced,
        doublePass: false,
      });
    }
  }
  if (v.impact > 0.15) {
    ctx.save();
    ctx.strokeStyle = rgba(look.edge, v.impact * 0.95);
    ctx.lineWidth = Math.max(1.4, 2.1 * s);
    boltPath(ctx, 18 * s, -11 * s, 18 * s, 11 * s, reduced ? v.seed : Math.floor(v.attackProgress * 30), 6, 4.5 * s);
    ctx.stroke();
    ctx.restore();
  }
}

function drawEnragedCracks(ctx, v, look, s, now, reduced) {
  if (!v.enraged || v.hidden) return;
  const pulseAlpha = reduced ? 0.72 : 0.55 + Math.sin(now * 9) * 0.3;
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + 0.4;
    crackLine(
      ctx,
      Math.cos(a) * 6 * s,
      Math.sin(a) * 6 * s,
      a,
      11 * s,
      rgba('#ff7659', pulseAlpha),
      1.15 * s,
      v.seed + i * 29,
      1,
    );
  }
}

function drawNightmareEntity(ctx, v, now, reduced, flash = v.flash || 0) {
  const { n, x, y, angle, scale: s } = v;
  const look = getNightmareLook(n.type);

  ctx.save();
  if (v.hidden) {
    ctx.globalAlpha = 0.26;
  } else if (v.retreat) {
    ctx.globalAlpha = 0.72;
  }

  if (!v.hidden) {
    drawSketchShadow(ctx, x, y, s, v.seed, look);
    drawGlow(ctx, look.glow, x, y, (v.enraged ? 32 : 27) * s, v.enraged ? 0.38 : 0.22);
  }

  drawMotionTrail(ctx, v, look, s, now, reduced);
  drawFinalFormHalo(ctx, v, look, s, now, reduced);

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  if (!reduced) {
    const sx = v.breath * (1 - v.windup * 0.08 + v.impact * 0.14);
    const sy = v.breath * (1 + v.windup * 0.07 - v.impact * 0.08);
    ctx.scale(sx, sy);
  }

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
      sketchCircle(ctx, 0, 0, 16 * s, { fill: look.ink, color: look.accent, lineWidth: 2 * s, reducedMotion: reduced });
      break;
  }

  drawEnragedCracks(ctx, v, look, s, now, reduced);
  drawAttackCue(ctx, v, look, s, reduced);

  if (flash > 0.05) {
    sketchCircle(ctx, 0, 0, 17.5 * s, {
      fill: rgba('#ffffff', flash * 0.45),
      color: '#ffffff',
      lineWidth: 1.5 * s,
      reducedMotion: true,
      doublePass: false,
    });
  }

  ctx.restore();

  drawStatusOverlays(ctx, v, s, now, reduced);

  ctx.restore();
}

// ---------------- 6 种梦魇专属 2D 俯视手绘造型 ----------------

function drawBenzeneNightmare(ctx, v, look, s, now, reduced) {
  // 苯环幽影：旋转六元碳环骨骼 + 交替双键 + 六只不对称复眼 + 离域电弧虚线
  const rot = reduced ? 0.15 : now * (v.enraged ? 1.25 : 0.72);
  ctx.save();
  ctx.rotate(rot);

  const r = 17.5 * s;
  const pts = hexPoints(r, 0);

  // 外伸 C-H 骨刺触须
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    const tipR = r + (i % 2 === 0 ? 7.2 : 5.2) * s;
    const tx = Math.cos(a) * tipR;
    const ty = Math.sin(a) * tipR;
    sketchLine(ctx, pts[i].x, pts[i].y, tx, ty, {
      color: look.accent,
      lineWidth: 1.2 * s,
      seed: v.seed + i * 5,
      now,
      reducedMotion: reduced,
      doublePass: false,
    });
    dot(ctx, tx, ty, 1.45 * s, look.edge);
  }

  sketchPoly(ctx, pts, {
    fill: rgba(look.ink, 0.94),
    color: look.accent,
    lineWidth: Math.max(1.5, 2.05 * s),
    seed: v.seed,
    amp: v.enraged ? 1.35 : 0.95,
    now,
    reducedMotion: reduced,
  });
  hatchPoly(ctx, pts, look.hatch, Math.max(3.5, 4.6 * s), 0.85 * s, v.seed);

  // 凯库勒交替双键内弦
  for (let i = 0; i < 6; i += 2) {
    const a = pts[i];
    const b = pts[(i + 1) % 6];
    sketchLine(ctx, a.x * 0.74, a.y * 0.74, b.x * 0.74, b.y * 0.74, {
      color: look.edge,
      lineWidth: 1.25 * s,
      seed: v.seed + i + 31,
      reducedMotion: true,
      doublePass: false,
    });
  }

  // 离域 π 环虚线 + 跨环离域电弧
  sketchCircle(ctx, 0, 0, 8.8 * s, {
    color: look.arc,
    lineWidth: 1.25 * s,
    dash: [3.2 * s, 2.4 * s],
    seed: v.seed + 7,
    reducedMotion: true,
    doublePass: false,
  });

  const arcFrame = reduced ? v.seed : Math.floor(now * 8) + v.seed;
  ctx.save();
  ctx.strokeStyle = rgba(look.arc, 0.85);
  ctx.lineWidth = Math.max(0.9, 1.15 * s);
  for (let k = 0; k < 2; k++) {
    const p1 = pts[(k * 2) % 6];
    const p2 = pts[(k * 2 + 3) % 6];
    boltPath(ctx, p1.x * 0.75, p1.y * 0.75, p2.x * 0.75, p2.y * 0.75, arcFrame + k * 19, 4, 2.8 * s);
    ctx.stroke();
  }
  ctx.restore();

  // 六只不对称顶点复眼
  for (let i = 0; i < 6; i++) {
    const pt = pts[i];
    const eyeR = (2.1 + hash01(v.seed, i, 4) * 1.15) * s;
    sketchCircle(ctx, pt.x * 0.86, pt.y * 0.86, eyeR, {
      fill: look.inkSoft,
      color: look.eye,
      lineWidth: 0.95 * s,
      seed: v.seed + i,
      reducedMotion: true,
      doublePass: false,
    });
    const gazeA = hash01(v.seed, i, 9) * TAU + (reduced ? 0 : Math.sin(now * 2.5 + i) * 0.5);
    dot(
      ctx,
      pt.x * 0.86 + Math.cos(gazeA) * eyeR * 0.35,
      pt.y * 0.86 + Math.sin(gazeA) * eyeR * 0.35,
      eyeR * 0.48,
      look.eyeCore,
    );
  }
  ctx.restore();

  // 朝向前方主瞳（不被旋转遮蔽方向感）
  sketchCircle(ctx, 4.5 * s, 0, 3.8 * s, {
    fill: look.ink,
    color: look.edge,
    lineWidth: 1.1 * s,
    reducedMotion: true,
    doublePass: false,
  });
  dot(ctx, 5.4 * s, 0, 1.85 * s, look.eyeCore);
}

function drawPhosphorusNightmare(ctx, v, look, s, now, reduced) {
  // 白磷鬼火：锯齿磷绿鬼火外冠 + 扭曲孩童焦黑剪影 + 手绘余烬足迹
  ctx.save();

  // 后方余烬焦斑（常驻 2 枚）
  for (let i = 0; i < 2; i++) {
    const bx = (-14 - i * 5) * s;
    const by = (i === 0 ? -4.5 : 4.2) * s;
    inkSplat(ctx, bx, by, (3.2 - i * 0.6) * s, look.char, 0.72, v.seed + i * 7);
    dot(ctx, bx, by, 1.2 * s, look.ember);
  }

  // 外层不规则磷绿鬼火轮廓
  ctx.fillStyle = rgba(look.flameLow, v.enraged ? 0.68 : 0.52);
  blobPath(ctx, 0, 0, 18.5 * s, 16 * s, v.seed, reduced ? 0 : now * 3.5, v.enraged ? 0.28 : 0.21, 14);
  ctx.fill();
  ctx.strokeStyle = v.enraged ? look.flameHot : look.accent;
  ctx.lineWidth = Math.max(1.2, 1.75 * s);
  ctx.stroke();

  // 多层鬼火舌（reduced 时用静态相位保留火焰质感）
  const flameT = reduced ? v.phase * TAU : now * 1.9;
  flameShape(ctx, -4 * s, 6 * s, 16 * s, (v.enraged ? 24 : 20) * s, flameT, v.seed, {
    hot: look.flameHot,
    mid: look.flameMid,
    low: look.flameLow,
  });

  // 扭曲孩童肩躯 + 伸向前方的焦黑细臂
  const bodyPts = [
    { x: 6 * s, y: -7.5 * s },
    { x: -1 * s, y: -9.5 * s },
    { x: -9 * s, y: -5 * s },
    { x: -11 * s, y: 0 },
    { x: -8.5 * s, y: 5.5 * s },
    { x: 0, y: 9 * s },
    { x: 6.5 * s, y: 6.8 * s },
  ];
  sketchPoly(ctx, bodyPts, {
    fill: look.ink,
    fillAlpha: 0.94,
    color: look.flameMid,
    lineWidth: 1.3 * s,
    seed: v.seed + 13,
    amp: 0.9,
    now,
    reducedMotion: reduced,
  });
  hatchPoly(ctx, bodyPts, look.hatch, Math.max(3, 3.8 * s), 0.75 * s, v.seed + 3);

  // 前伸焦黑细长手臂
  const armSway = reduced ? 0 : Math.sin(v.stepPhase) * 2 * s;
  sketchLine(ctx, 4 * s, -6.5 * s, 14 * s, -8.5 * s + armSway, {
    color: look.edge,
    lineWidth: 1.5 * s,
    seed: v.seed + 21,
    reducedMotion: reduced,
  });
  sketchLine(ctx, 4 * s, 6.5 * s, 14 * s, 8.5 * s - armSway, {
    color: look.edge,
    lineWidth: 1.5 * s,
    seed: v.seed + 23,
    reducedMotion: reduced,
  });

  // 偏大扭曲孩童头颅 + 不对称鬼火瞳孔
  sketchCircle(ctx, 3.5 * s, -0.5 * s, 7.6 * s, {
    fill: look.char,
    color: look.flameHot,
    lineWidth: 1.4 * s,
    seed: v.seed + 5,
    amp: 0.85,
    now,
    reducedMotion: reduced,
  });
  dot(ctx, 6.8 * s, -3.1 * s, 2.2 * s, look.eyeCore);
  dot(ctx, 6.4 * s, 2.6 * s, 1.75 * s, look.flameMid);

  ctx.restore();
}

function drawMercuryNightmare(ctx, v, look, s, now, reduced) {
  // 汞形怪：流动液态金属躯干 + 分裂裂隙 + 镜面高光排线 + 游动卫星汞滴
  ctx.save();
  const t = reduced ? 0 : now * 1.9;

  ctx.fillStyle = look.ink;
  blobPath(ctx, 0, 0, 18 * s, 15.8 * s, v.seed, t, 0.17, 16);
  ctx.fill();
  ctx.strokeStyle = look.edge;
  ctx.lineWidth = Math.max(1.4, 2.0 * s);
  ctx.stroke();

  // 终焉 Lv.14 脚下铺展的镜面汞海微环
  if (v.finalForm) {
    sketchCircle(ctx, 0, 0, 21.5 * s, {
      color: rgba(look.spec, 0.55),
      lineWidth: 1.1 * s,
      dash: [6 * s, 4 * s],
      reducedMotion: true,
      doublePass: false,
    });
  }

  // 分裂裂隙（深暗色分叉裂纹）
  const fissureSpread = v.enraged || v.windup > 0.2 ? 1.3 : 1.0;
  crackLine(ctx, -2 * s, -1 * s, -0.45, 14 * s * fissureSpread, look.fissure, 1.8 * s, v.seed + 11, 2);
  crackLine(ctx, -1 * s, 2 * s, 2.55, 13 * s * fissureSpread, look.fissure, 1.6 * s, v.seed + 17, 2);

  // 镜面高光斑与钢笔排线
  sketchCircle(ctx, 3.5 * s, -4.5 * s, 5.4 * s, {
    fill: rgba(look.spec, 0.32),
    color: look.spec,
    lineWidth: 1.05 * s,
    reducedMotion: true,
    doublePass: false,
  });
  for (let i = 0; i < 4; i++) {
    const oy = (-5 + i * 3.4) * s;
    sketchLine(ctx, -8 * s, oy + 2 * s, -2 * s, oy - 3 * s, {
      color: look.hatch,
      lineWidth: 1.05 * s,
      seed: v.seed + i * 3,
      reducedMotion: true,
      doublePass: false,
    });
  }

  // 环绕游动汞滴与表面张力拉丝
  const satCount = v.finalForm ? 3 : 2;
  for (let i = 0; i < satCount; i++) {
    const a = (reduced ? 0.55 : now * 1.75) + (i / satCount) * TAU;
    const dx = Math.cos(a) * 21.5 * s;
    const dy = Math.sin(a) * 18.5 * s;
    sketchLine(ctx, Math.cos(a) * 14 * s, Math.sin(a) * 12 * s, dx, dy, {
      color: rgba(look.accent, 0.55),
      lineWidth: 0.9 * s,
      seed: v.seed + i + 40,
      reducedMotion: true,
      doublePass: false,
    });
    sketchCircle(ctx, dx, dy, 3.4 * s, {
      fill: look.inkSoft,
      color: look.spec,
      lineWidth: 1.05 * s,
      reducedMotion: true,
      doublePass: false,
    });
    dot(ctx, dx + 0.9 * s, dy - 0.9 * s, 1.0 * s, look.spec);
  }

  // 冰冷双银瞳
  dot(ctx, 8.2 * s, -3.2 * s, 2.0 * s, look.eyeCore);
  dot(ctx, 8.2 * s, 3.2 * s, 2.0 * s, look.eyeCore);
  ctx.restore();
}

function drawH2SNightmare(ctx, v, look, s, now, reduced) {
  // 硫化氢瘴气：破旧实验服廓形 + 防毒面具空洞目镜 + 溢散毒雾笔触
  ctx.save();

  // 外围溢散毒雾团与翻卷毒气丝
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + (reduced ? 0.3 : now * 0.52);
    const ox = Math.cos(a) * 10 * s;
    const oy = Math.sin(a) * 10 * s;
    ctx.fillStyle = rgba(look.gas, 0.27);
    blobPath(ctx, ox, oy, 11.5 * s, 9.5 * s, v.seed + i, reduced ? 0 : now * 1.35, 0.18, 10);
    ctx.fill();
  }
  ctx.save();
  ctx.strokeStyle = rgba(look.accent, 0.65);
  ctx.lineWidth = 1.05 * s;
  ctx.setLineDash([3.5 * s, 3 * s]);
  for (let i = 0; i < 3; i++) {
    const wy = (-8 + i * 8) * s;
    wavePath(ctx, -4 * s, wy, -21 * s, wy + (i - 1) * 3 * s, 2.4 * s, 2, reduced ? i : now * 3.2 + i);
    ctx.stroke();
  }
  ctx.restore();

  // 破旧实验服廓形（不规则衣摆 + 排线褶皱）
  const coatPts = [
    { x: 6 * s, y: -12 * s },
    { x: -5 * s, y: -15 * s },
    { x: -16 * s, y: -10 * s },
    { x: -12.5 * s, y: -3 * s },
    { x: -17 * s, y: 2 * s },
    { x: -12 * s, y: 11 * s },
    { x: -3 * s, y: 15 * s },
    { x: 6 * s, y: 12 * s },
  ];
  sketchPoly(ctx, coatPts, {
    fill: look.coat,
    fillAlpha: 0.94,
    color: look.coatEdge,
    lineWidth: Math.max(1.3, 1.7 * s),
    seed: v.seed,
    amp: 1.0,
    now,
    reducedMotion: reduced,
  });
  hatchPoly(ctx, coatPts, look.hatch, Math.max(3.5, 4.5 * s), 0.85 * s, v.seed + 5);

  // 防毒面具头罩与双滤毒罐
  sketchCircle(ctx, 3 * s, 0, 9.8 * s, {
    fill: look.mask,
    color: look.accent,
    lineWidth: 1.5 * s,
    seed: v.seed + 9,
    reducedMotion: reduced,
  });
  sketchCircle(ctx, 10.5 * s, -6.5 * s, 4.2 * s, {
    fill: look.filter,
    color: look.edge,
    lineWidth: 1.15 * s,
    reducedMotion: true,
    doublePass: false,
  });
  sketchCircle(ctx, 10.5 * s, 6.5 * s, 4.2 * s, {
    fill: look.filter,
    color: look.edge,
    lineWidth: 1.15 * s,
    reducedMotion: true,
    doublePass: false,
  });
  // 滤毒罐刻度短线
  sketchLine(ctx, 9 * s, -6.5 * s, 12 * s, -6.5 * s, { color: look.accent, lineWidth: 0.9 * s, reducedMotion: true, doublePass: false });
  sketchLine(ctx, 9 * s, 6.5 * s, 12 * s, 6.5 * s, { color: look.accent, lineWidth: 0.9 * s, reducedMotion: true, doublePass: false });

  // 防毒面具空洞大圆目镜（漆黑内腔 + 黄绿泛光边 + 极细划痕反光）
  for (const ey of [-3.6 * s, 3.6 * s]) {
    sketchCircle(ctx, 6.2 * s, ey, 3.1 * s, {
      fill: '#070805',
      color: look.eye,
      lineWidth: 1.1 * s,
      reducedMotion: true,
      doublePass: false,
    });
    sketchLine(ctx, 5.1 * s, ey - 1.2 * s, 7.1 * s, ey - 0.3 * s, {
      color: rgba(look.eyeCore, 0.72),
      lineWidth: 0.75 * s,
      reducedMotion: true,
      doublePass: false,
    });
  }

  ctx.restore();
}

function drawCONightmare(ctx, v, look, s, now, reduced) {
  // 一氧化碳潜影：热扭曲虚线轮廓 + 苍白双瞳 + 隐身半透撕裂感
  ctx.save();
  const tail = [
    { x: 18.5 * s, y: 0 },
    { x: 5 * s, y: -12.5 * s },
    { x: -17.5 * s, y: -6.5 * s },
    { x: -12 * s, y: 0 },
    { x: -17.5 * s, y: 6.5 * s },
    { x: 5 * s, y: 12.5 * s },
  ];

  sketchPoly(ctx, tail, {
    fill: rgba(look.ink, v.hidden ? 0.38 : 0.8),
    color: v.revealed ? look.tear : look.accent,
    lineWidth: Math.max(1.2, 1.65 * s),
    dash: [4.5 * s, 2.8 * s],
    seed: v.seed,
    amp: v.hidden ? 1.75 : 1.1,
    now,
    reducedMotion: reduced,
  });

  // 内部微排线与热扭曲波纹
  hatchPoly(ctx, tail, look.hatch, Math.max(4, 5.2 * s), 0.75 * s, v.seed);
  ctx.save();
  ctx.strokeStyle = rgba(v.revealed ? look.tear : look.heat, 0.6);
  ctx.lineWidth = 1.0 * s;
  ctx.setLineDash([3 * s, 2.5 * s]);
  const phase = reduced ? v.phase * TAU : now * 4.2;
  wavePath(ctx, -13 * s, -9.5 * s, 11 * s, -7.5 * s, 2.0 * s, 3, phase);
  ctx.stroke();
  wavePath(ctx, -13 * s, 9.5 * s, 11 * s, 7.5 * s, 2.0 * s, 3, phase + 1.8);
  ctx.stroke();
  ctx.restore();

  // 隐身/半透时的水平撕裂错位线
  if (v.stealthed || v.hidden) {
    const tearSeed = reduced ? v.seed : Math.floor(now * 6) + v.seed;
    for (let i = 0; i < 3; i++) {
      const ty = (-7 + i * 7) * s;
      const shift = (hash01(tearSeed, i, 2) - 0.5) * 6 * s;
      sketchLine(ctx, -10 * s + shift, ty, 12 * s + shift, ty, {
        color: rgba(look.edge, 0.78),
        lineWidth: 1.15 * s,
        dash: [4 * s, 2 * s],
        seed: tearSeed + i,
        reducedMotion: true,
        doublePass: false,
      });
    }
  }

  // 苍白锐眼（强对比竖瞳）
  for (const ey of [-3.6 * s, 3.6 * s]) {
    sketchCircle(ctx, 8.4 * s, ey, 2.8 * s, {
      fill: '#ffffff',
      color: look.edge,
      lineWidth: 0.9 * s,
      reducedMotion: true,
      doublePass: false,
    });
    sketchLine(ctx, 8.4 * s, ey - 1.5 * s, 8.4 * s, ey + 1.5 * s, {
      color: look.ink,
      lineWidth: 1.05 * s,
      reducedMotion: true,
      doublePass: false,
    });
  }

  ctx.restore();
}

function drawFormaldehydeNightmare(ctx, v, look, s, now, reduced) {
  // 甲醛标本：浮空玻璃标本罐 + 内部蜷缩黑影 + 悬浮气泡 + 黄铜螺钉
  ctx.save();

  // 外层玻璃罐壁与微裂纹
  sketchCircle(ctx, 0, 0, 17.8 * s, {
    fill: rgba(look.liquidDark, 0.56),
    color: look.glass,
    lineWidth: Math.max(1.6, 2.15 * s),
    seed: v.seed,
    amp: 0.75,
    now,
    reducedMotion: reduced,
  });
  crackLine(ctx, 9 * s, -12 * s, 2.1, 8 * s, rgba(look.glass, 0.7), 0.9 * s, v.seed + 3, 1);

  // 内液面
  sketchCircle(ctx, 0, 0, 13.5 * s, {
    fill: rgba(look.liquid, 0.34),
    color: rgba(look.accent, 0.68),
    lineWidth: 1.0 * s,
    seed: v.seed + 4,
    reducedMotion: true,
    doublePass: false,
  });

  // 内部蜷缩黑影（头 + 蜷曲脊背轮廓 + 排线）
  const curledPts = [
    { x: 5 * s, y: -3.5 * s },
    { x: -1 * s, y: -7.5 * s },
    { x: -7.5 * s, y: -4.5 * s },
    { x: -8.5 * s, y: 3.5 * s },
    { x: -2.5 * s, y: 7.5 * s },
    { x: 4.5 * s, y: 4.5 * s },
  ];
  sketchPoly(ctx, curledPts, {
    fill: look.ink,
    fillAlpha: 0.95,
    color: look.accent,
    lineWidth: 1.2 * s,
    seed: v.seed + 11,
    amp: 0.6,
    reducedMotion: true,
  });
  hatchPoly(ctx, curledPts, look.hatch, Math.max(3, 3.6 * s), 0.75 * s, v.seed + 9);

  // 透过福尔马林液体的苍白小眼
  dot(ctx, 3.8 * s, -1.9 * s, 1.55 * s, look.eyeCore);
  dot(ctx, 3.8 * s, 1.9 * s, 1.55 * s, look.eyeCore);

  // 悬浮气泡（4 颗循环漂浮，reduced 时固定位置）
  for (let i = 0; i < 4; i++) {
    const baseA = (i / 4) * TAU + 0.5;
    const drift = reduced ? 0 : Math.sin(now * 2.1 + i * 1.7) * 1.8 * s;
    const bx = Math.cos(baseA) * 9.5 * s + drift * 0.4;
    const by = Math.sin(baseA) * 9.5 * s - Math.abs(drift);
    sketchCircle(ctx, bx, by, (1.6 + (i % 2) * 0.8) * s, {
      color: look.bubble,
      lineWidth: 0.9 * s,
      reducedMotion: true,
      doublePass: false,
    });
  }

  // 罐壁斜向玻璃高光排线
  sketchLine(ctx, -12 * s, -9 * s, -6 * s, -14 * s, {
    color: rgba(look.fluidSpec, 0.72),
    lineWidth: 1.15 * s,
    reducedMotion: true,
    doublePass: false,
  });
  sketchLine(ctx, -10 * s, -6 * s, -3 * s, -13 * s, {
    color: rgba(look.fluidSpec, 0.45),
    lineWidth: 0.9 * s,
    reducedMotion: true,
    doublePass: false,
  });

  // 罐缘 4 颗黄铜螺钉
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + Math.PI * 0.25;
    dot(ctx, Math.cos(a) * 17.2 * s, Math.sin(a) * 17.2 * s, 2.15 * s, look.brass);
  }

  ctx.restore();
}

// ---------------- 状态效果与头顶血条 ----------------

function drawStatusOverlays(ctx, v, s, now, reduced) {
  const { x, y, radius } = v;
  if (v.shielded) {
    const pts = hexPoints(radius + 5 * s, reduced ? 0 : now * 0.4).map((pt) => ({ x: x + pt.x, y: y + pt.y }));
    sketchPoly(ctx, pts, {
      color: '#b49bff',
      lineWidth: 1.45 * s,
      dash: [4.5 * s, 3 * s],
      seed: v.seed + 11,
      reducedMotion: true,
      doublePass: false,
    });
  }
  if (v.revealed && v.stealthed) {
    const r = radius + 6 * s;
    const len = 5 * s;
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        const cx = x + sx * r;
        const cy = y + sy * r;
        sketchLine(ctx, cx, cy, cx - sx * len, cy, { color: '#9ee7d8', lineWidth: 1.35 * s, reducedMotion: true, doublePass: false });
        sketchLine(ctx, cx, cy, cx, cy - sy * len, { color: '#9ee7d8', lineWidth: 1.35 * s, reducedMotion: true, doublePass: false });
      }
    }
  }
  if (v.slowed) {
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + (reduced ? 0.3 : now * 0.85);
      const px = x + Math.cos(a) * (radius + 3 * s);
      const py = y + Math.sin(a) * (radius + 3 * s);
      sketchLine(ctx, px - 2.2 * s, py, px + 2.2 * s, py, { color: '#8fd8ff', lineWidth: 1.1 * s, reducedMotion: true, doublePass: false });
      sketchLine(ctx, px, py - 2.2 * s, px, py + 2.2 * s, { color: '#8fd8ff', lineWidth: 1.1 * s, reducedMotion: true, doublePass: false });
    }
  }
  if (v.burning) {
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + (reduced ? 0.5 : now * 3.1);
      const fx = x + Math.cos(a) * radius * 0.78;
      const fy = y + Math.sin(a) * radius * 0.78;
      flameShape(ctx, fx, fy + 2 * s, 5.5 * s, 7.5 * s, reduced ? i : now * 2.2 + i, v.seed + i, {
        hot: '#ffe9b8',
        mid: '#ff9a5c',
        low: '#d64e2a',
      });
    }
  }
  if (v.stunned) {
    ctx.save();
    ctx.strokeStyle = '#ffe27a';
    ctx.lineWidth = Math.max(1.2, 1.65 * s);
    boltPath(
      ctx,
      x - 11 * s,
      y - radius - 4 * s,
      x + 11 * s,
      y - radius - 4 * s,
      reduced ? v.seed : Math.floor(now * 12),
      5,
      4.2 * s,
    );
    ctx.stroke();
    ctx.restore();
  }
  if (v.sundered) {
    crackLine(ctx, x - 7 * s, y + radius + 3.5 * s, 0, 14 * s, '#d7e36b', 1.45 * s, v.seed + 53, 1);
  }
}

function collectNightmareStatuses(v) {
  const tags = [];
  if (v.retreat) tags.push({ label: '退', color: '#ff8d6b' });
  if (v.stunned) tags.push({ label: '晕', color: '#ffe27a' });
  if (v.burning) tags.push({ label: '灼', color: '#ff9a5c' });
  if (v.slowed) tags.push({ label: '冷', color: '#8fd8ff' });
  if (v.shielded) tags.push({ label: '盾', color: '#b49bff' });
  if (v.sundered && tags.length < 4) tags.push({ label: '破', color: '#d7e36b' });
  return tags.slice(0, 4);
}

function drawNightmareHud(ctx, v, def, look, s, hudCenterY) {
  const { x, y, hpRatio, level } = v;
  const barW = clamp(58 * s, 48, 78);
  const barH = clamp(6.5 * s, 5.5, 8.5);
  const topY = hudCenterY;
  const pct = Math.round(clamp(hpRatio, 0, 1) * 100);
  const statuses = collectNightmareStatuses(v);
  const weaknesses = Array.isArray(def?.weaknesses) ? def.weaknesses.slice(0, 3) : [];

  ctx.save();
  // 若发生防重叠推开，画一条细引线连回本体上方
  if (y - v.radius - 14 * s - topY > 6) {
    ctx.strokeStyle = rgba(look.accent || '#f3e7cf', 0.45);
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(x, topY + barH + 2);
    ctx.lineTo(x, y - v.radius - 4 * s);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 血条底框 + 20% 撤退刻度 + 填充
  roundRect(ctx, x - barW * 0.5, topY, barW, barH, 2.5 * s, 'rgba(8,10,16,0.94)');
  if (hpRatio > 0) {
    const fillColor = v.enraged ? '#ff6b57' : v.finalForm ? (look.finalGlow || look.edge) : look.accent;
    roundRect(ctx, x - barW * 0.5 + 1, topY + 1, Math.max(2, (barW - 2) * hpRatio), barH - 2, 1.5 * s, fillColor);
  }
  // 20% 残血回巢阈值线
  const retreatX = x - barW * 0.5 + barW * 0.2;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(retreatX, topY + 1);
  ctx.lineTo(retreatX, topY + barH - 1);
  ctx.stroke();

  ctx.strokeStyle = v.finalForm ? rgba(look.finalGlow || look.edge, 0.95) : (v.enraged ? 'rgba(255,107,87,0.9)' : 'rgba(243,231,207,0.75)');
  ctx.lineWidth = Math.max(0.9, 1.1 * s);
  ctx.strokeRect(x - barW * 0.5, topY, barW, barH);

  // 名称与等级胶囊 + 血条下方紧凑弱点属性点（避免横向挤压房门标签）
  const shortName = def?.short || v.n?.type || '梦魇';
  const title = `Lv.${level} ${shortName}${v.n?.secondary ? '·增' : ''}`;
  const titleSize = clamp(11 * s, 10.5, 13.5);
  const titleY = topY - 9 * s;
  drawText(ctx, title, x, titleY, {
    size: titleSize,
    weight: 800,
    color: v.finalForm ? (look.finalGlow || '#fff0c4') : (v.enraged ? '#ffb4ae' : '#f3e7cf'),
    stroke: 'rgba(8,10,16,0.95)',
    strokeWidth: 3.4,
  });

  if (weaknesses.length) {
    const dotY = topY + barH + 5.5;
    for (let i = 0; i < weaknesses.length; i += 1) {
      const wc = WEAKNESS_COLORS[weaknesses[i]] || '#f3e7cf';
      dot(ctx, x + (i - (weaknesses.length - 1) * 0.5) * 7.5, dotY, 2.3, wc);
    }
  }

  // 血量百分比标签（右侧紧贴）
  drawText(ctx, `${pct}%`, x + barW * 0.5 + 14, topY + barH * 0.5 + 0.5, {
    size: clamp(9.5 * s, 9.5, 11.5),
    weight: 700,
    color: v.enraged ? '#ff9388' : '#e5d9bf',
    stroke: 'rgba(8,10,16,0.95)',
    strokeWidth: 2.8,
  });

  // 状态微标带（灼/冷/晕/盾/退，排在标题上方）
  if (statuses.length) {
    const pillW = 14;
    const pillH = 13;
    const gap = 3;
    const totalW = statuses.length * pillW + (statuses.length - 1) * gap;
    const startX = x - totalW * 0.5;
    const sy = titleY - 14;
    for (let i = 0; i < statuses.length; i += 1) {
      const st = statuses[i];
      const px = startX + i * (pillW + gap);
      roundRect(ctx, px, sy, pillW, pillH, 3, 'rgba(8,10,16,0.9)');
      ctx.strokeStyle = rgba(st.color, 0.88);
      ctx.lineWidth = 1;
      ctx.strokeRect(px, sy, pillW, pillH);
      drawText(ctx, st.label, px + pillW * 0.5, sy + pillH * 0.5 + 0.5, {
        size: 9.5,
        weight: 800,
        color: st.color,
      });
    }
  }

  ctx.restore();
}

function drawAllNightmareHuds(ctx, visuals, view) {
  const placed = [];
  for (const v of visuals) {
    if (!v || v.hidden) continue;
    const s = v.scale || 1;
    const def = getNightmare(v.n?.type);
    const look = getNightmareLook(v.n?.type);
    const barW = clamp(58 * s, 48, 78) + 28;
    const hudH = 38;
    let topY = v.y - v.radius - 20 * s;

    // 防双魇或多目标头顶标签重叠
    for (let guard = 0; guard < 4; guard += 1) {
      const hit = placed.find((box) => (
        Math.abs(v.x - box.cx) < (barW + box.w) * 0.5
        && topY < box.bottom + 4
        && topY + hudH > box.top - 4
      ));
      if (!hit) break;
      topY = hit.top - hudH - 5;
    }
    const minTop = (view?.safe?.y || 68) + 22;
    topY = Math.max(minTop, topY);
    placed.push({ cx: v.x, w: barW, top: topY - 22, bottom: topY + 14 });
    drawNightmareHud(ctx, v, def, look, s, topY);
  }
}

function drawOffscreenNightmareIndicators(ctx, visuals, view, state, env) {
  if (!view || !state?.player?.inBed) return;
  const cssW = view.cssW || 1280;
  const cssH = view.cssH || 720;
  const marginX = 34;
  const minY = Math.max(76, (view.safe?.y || 76) + 18);
  const maxY = Math.min(cssH - 98, (view.safe?.y || 76) + (view.safe?.h || cssH - 160) - 22);
  const cx = cssW * 0.5;
  const cy = (minY + maxY) * 0.5;

  for (const v of visuals) {
    if (!v || v.hidden || !v.n) continue;
    if (v.x >= -10 && v.x <= cssW + 10 && v.y >= minY - 18 && v.y <= cssH - 48) {
      continue;
    }
    const dx = v.x - cx;
    const dy = v.y - cy;
    const distLen = Math.hypot(dx, dy);
    if (distLen < 1) continue;
    const ux = dx / distLen;
    const uy = dy / distLen;

    const halfW = Math.max(40, cssW * 0.5 - marginX);
    const halfH = Math.max(40, (maxY - minY) * 0.5);
    const tx = Math.abs(ux) > 1e-4 ? halfW / Math.abs(ux) : Infinity;
    const ty = Math.abs(uy) > 1e-4 ? halfH / Math.abs(uy) : Infinity;
    const t = Math.min(tx, ty);
    const px = clamp(cx + ux * t, marginX, cssW - marginX);
    const py = clamp(cy + uy * t, minY, maxY);

    const def = getNightmare(v.n.type);
    const look = getNightmareLook(v.n.type);
    const color = v.enraged ? '#ff6b57' : (look.accent || '#b49bff');
    const targetRoom = v.n.targetRoomId ? getRoom(v.n.targetRoomId) : null;
    const stateText = v.retreat
      ? '回巢'
      : (v.attacking && targetRoom ? `攻${targetRoom.number}` : '游荡');
    const label = `Lv.${v.level} ${stateText}`;

    ctx.save();
    const w = 74;
    const h = 24;
    roundRect(ctx, px - w * 0.5, py - h * 0.5, w, h, 6, 'rgba(12,13,18,0.92)');
    ctx.strokeStyle = rgba(color, 0.9);
    ctx.lineWidth = 1.4;
    ctx.strokeRect(px - w * 0.5, py - h * 0.5, w, h);

    // 指向外侧梦魇的小三角箭头
    const ang = Math.atan2(uy, ux);
    const ax = px + Math.cos(ang) * (w * 0.5 - 6);
    const ay = py + Math.sin(ang) * (h * 0.5 - 4);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(ax + Math.cos(ang) * 7, ay + Math.sin(ang) * 7);
    ctx.lineTo(ax + Math.cos(ang + 2.35) * 5, ay + Math.sin(ang + 2.35) * 5);
    ctx.lineTo(ax + Math.cos(ang - 2.35) * 5, ay + Math.sin(ang - 2.35) * 5);
    ctx.closePath();
    ctx.fill();

    drawText(ctx, label, px - 4, py + 0.5, {
      size: 10.5,
      weight: 700,
      color: '#f3e7cf',
    });
    ctx.restore();

    if (Array.isArray(env?.offscreenTargets)) {
      env.offscreenTargets.push({
        id: v.n.id,
        x: px,
        y: py,
        r: 40,
        worldPos: { x: v.wx, y: v.wy },
      });
    }
  }
}

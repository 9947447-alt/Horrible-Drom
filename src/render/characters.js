// 2D 俯视角色渲染：玩家开局走廊走位、寻路轨迹、手电朝向、[E] 上床提示，
// 以及 5 名 AI 室友（走动 / 已躺上床 / 已淘汰遗物包）。
// 严格只读 state；禁用 iso.js；遵循 reducedMotion。

import { TAU, clamp, hashString, rgba, darken } from './util.js';
import * as layoutMod from './layout.js';
import * as paintMod from './paint.js';
import { drawGlow, drawSoftShadow, drawText, roundRect, dot, FONT_SANS } from './paint.js';
import {
  CONFIG,
  ROOMS,
  getRoomFloorMeta,
  isNearRoomBed,
} from '../content/index.js';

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

function facingAngle(facing, fallback = -Math.PI * 0.5) {
  if (!facing) return fallback;
  const fx = Number(facing.x);
  const fy = Number(facing.y);
  if (!Number.isFinite(fx) || !Number.isFinite(fy) || (Math.abs(fx) < 1e-6 && Math.abs(fy) < 1e-6)) {
    return fallback;
  }
  return Math.atan2(fy, fx);
}

// ---------------- 主入口 ----------------

export function drawCharacters(ctx, env) {
  const state = env?.state;
  if (!state) return;
  const view = getView(env);
  const tilePx = view.tilePx || 48;
  const s = tilePx / 48;
  const now = env.now || 0;
  const reduced = Boolean(env.reducedMotion);

  // 1. 5 名 AI 室友（先画已淘汰遗物，再画在床/走动室友）
  const roommates = Array.isArray(state.roommates) ? state.roommates : [];
  for (let i = 0; i < roommates.length; i++) {
    const rm = roommates[i];
    if (!rm) continue;
    if (!rm.alive) {
      if (rm.relic && !rm.relic.collected) {
        drawRoommateRelic(ctx, view, rm, s, now, reduced);
      }
      continue;
    }
    if (rm.inBed) {
      drawRoommateInBed(ctx, view, rm, s, now, reduced);
    } else if (rm.pos) {
      drawHumanTopDown(ctx, view, {
        pos: rm.pos,
        facing: rm.facing,
        coatFill: '#cbd2d9',
        trimColor: rm.color || '#63e0c2',
        hairColor: '#232830',
        label: rm.name || `室友 ${i + 1}`,
        isPlayer: false,
        seed: hashString(rm.id || rm.name || String(i)),
      }, s, now, reduced);
    }
  }

  // 2. 未上床的玩家：寻路轨迹 + 人物角色 + [E] 上床提示
  const player = state.player;
  if (player && !player.inBed && player.pos) {
    drawPlayerPath(ctx, view, player, s, now, reduced);
    drawHumanTopDown(ctx, view, {
      pos: player.pos,
      facing: player.facing,
      coatFill: '#f3ede0',
      trimColor: '#63e0c2',
      hairColor: '#1a1e26',
      label: '我',
      isPlayer: true,
      seed: 101,
    }, s, now, reduced);
    drawBoardBedPrompt(ctx, view, state, s, now, reduced);
  }
}

// ---------------- 玩家寻路虚线与目标脚标 ----------------

function drawPlayerPath(ctx, view, player, s, now, reduced) {
  const path = Array.isArray(player.path) ? player.path : [];
  if (!path.length) return;

  ctx.save();
  const start = toScreen(view, player.pos.x, player.pos.y);
  let prev = start;
  for (let i = 0; i < path.length; i++) {
    const wp = path[i];
    if (!wp) continue;
    const next = toScreen(view, wp.x, wp.y);
    sLine(ctx, prev.x, prev.y, next.x, next.y, {
      color: 'rgba(99,224,194,0.72)',
      lineWidth: Math.max(1.2, 1.8 * s),
      dash: [5 * s, 5 * s],
      seed: i + 7,
      amp: 0.65,
      reducedMotion: true,
    });
    prev = next;
  }

  // 终点目标脚标圈
  const pulse = reduced ? 1 : 1 + Math.sin(now * 5) * 0.12;
  const r = 9.5 * s * pulse;
  drawGlow(ctx, '#63e0c2', prev.x, prev.y, 14 * s, 0.25);
  sCircle(ctx, prev.x, prev.y, r, {
    color: '#63e0c2',
    lineWidth: Math.max(1.2, 1.6 * s),
    dash: [4 * s, 3 * s],
    seed: 99,
    reducedMotion: true,
  });
  dot(ctx, prev.x, prev.y, Math.max(1.8, 2.4 * s), '#eafff8');
  ctx.restore();
}

// ---------------- 2D 俯视手绘人形（玩家与走动室友共用） ----------------

function drawHumanTopDown(ctx, view, opts, s, now, reduced) {
  const p = toScreen(view, opts.pos.x, opts.pos.y);
  const angle = facingAngle(opts.facing);
  const walkBob = reduced ? 0 : Math.sin(now * 7 + opts.seed) * 0.6 * s;

  ctx.save();

  // 玩家手电照明锥角（沿朝向扇形投射）
  if (opts.isPlayer) {
    const coneLen = (view.tilePx || 48) * 1.9;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(angle);
    const grad = ctx.createRadialGradient(4 * s, 0, 2 * s, 0, 0, coneLen);
    grad.addColorStop(0, 'rgba(255,236,184,0.34)');
    grad.addColorStop(0.55, 'rgba(255,220,150,0.12)');
    grad.addColorStop(1, 'rgba(255,220,150,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(4 * s, 0);
    ctx.arc(0, 0, coneLen, -0.44, 0.44);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 脚下识别微光环
    drawGlow(ctx, '#63e0c2', p.x, p.y, 20 * s, reduced ? 0.25 : 0.34);
    sCircle(ctx, p.x, p.y, 14.5 * s, {
      color: 'rgba(99,224,194,0.68)',
      lineWidth: Math.max(1, 1.3 * s),
      dash: [4 * s, 3 * s],
      seed: opts.seed,
      reducedMotion: true,
    });
  } else {
    drawGlow(ctx, opts.trimColor, p.x, p.y, 13 * s, 0.16);
  }

  drawSoftShadow(ctx, p.x + 1.5 * s, p.y + 2.5 * s, 11 * s, 11 * s, 0.42);

  // 旋转身体朝向
  ctx.save();
  ctx.translate(p.x, p.y + walkBob);
  ctx.rotate(angle);

  // 白大褂肩部轮廓（俯视椭圆肩 + 衣摆）
  const shoulder = [
    { x: -6 * s, y: -10.5 * s },
    { x: 4 * s, y: -9.5 * s },
    { x: 7.5 * s, y: 0 },
    { x: 4 * s, y: 9.5 * s },
    { x: -6 * s, y: 10.5 * s },
    { x: -8.5 * s, y: 0 },
  ];
  sPoly(ctx, shoulder, {
    fill: opts.coatFill,
    color: '#131720',
    lineWidth: Math.max(1.2, 1.6 * s),
    seed: opts.seed,
    amp: 0.75,
    now,
    reducedMotion: reduced,
  });

  // 实验服衣领 V 字翻领与饰边
  sPoly(ctx, [
    { x: -1 * s, y: -6.5 * s },
    { x: 6.8 * s, y: 0 },
    { x: -1 * s, y: 6.5 * s },
    { x: -3 * s, y: 0 },
  ], {
    fill: opts.trimColor,
    color: '#131720',
    lineWidth: Math.max(0.8, 1 * s),
    reducedMotion: true,
  });

  // 玩家手持微型手电筒伸出右侧肩前
  if (opts.isPlayer) {
    sLine(ctx, 5 * s, 5.5 * s, 11.5 * s, 4.5 * s, {
      color: '#ffc75a',
      lineWidth: Math.max(1.5, 2.2 * s),
      reducedMotion: true,
    });
    dot(ctx, 12 * s, 4.4 * s, Math.max(1.4, 1.8 * s), '#fff7dc');
  }

  // 头部与暗墨头发轮廓
  sCircle(ctx, 0.5 * s, 0, 5.6 * s, {
    fill: '#f0dec4',
    color: '#131720',
    lineWidth: Math.max(1.1, 1.4 * s),
    seed: opts.seed + 3,
    amp: 0.45,
    reducedMotion: true,
  });
  // 后脑头发覆盖半圆
  ctx.save();
  ctx.beginPath();
  ctx.arc(0.5 * s, 0, 5.4 * s, Math.PI * 0.45, Math.PI * 1.55);
  ctx.closePath();
  ctx.fillStyle = opts.hairColor;
  ctx.fill();
  ctx.restore();

  ctx.restore();

  // 姓名/身份标签（角色头顶偏上）
  if (opts.label) {
    drawNamePill(ctx, p.x, p.y - 19 * s, opts.label, opts.trimColor, s);
  }
  ctx.restore();
}

// ---------------- 室友已上床盖被轮廓 ----------------

function drawRoommateInBed(ctx, view, rm, s, now, reduced) {
  const meta = rm.roomId ? getRoomFloorMeta(rm.roomId) : null;
  const wx = meta ? meta.bedCenterWorld.x : rm.pos?.x;
  const wy = meta ? meta.bedCenterWorld.y : rm.pos?.y;
  if (!Number.isFinite(wx) || !Number.isFinite(wy)) return;

  const p = toScreen(view, wx, wy);
  const color = rm.color || '#63e0c2';
  const seed = hashString(rm.id || rm.name);

  ctx.save();
  // 被子轮廓落在床下半部（留出床左上枕/等级标识位置，避免遮挡床等级信息）
  const qx = p.x - 16 * s;
  const qy = p.y - 4 * s;
  const qw = 32 * s;
  const qh = 22 * s;
  roundRect(ctx, qx, qy, qw, qh, 5 * s, rgba(darken(color, 0.45), 0.88));
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, 1.3 * s);
  ctx.stroke();

  // 枕上头部轮廓
  sCircle(ctx, p.x, p.y - 10 * s, 5.2 * s, {
    fill: '#ebdac0',
    color: '#171b22',
    lineWidth: Math.max(1, 1.2 * s),
    seed,
    reducedMotion: true,
  });
  // 姓名小签放在床下方角落，避免挡住床中心等级字样
  if (rm.name) {
    drawNamePill(ctx, p.x, p.y + 24 * s, rm.name, color, s * 0.9);
  }
  ctx.restore();
}

// ---------------- 已淘汰室友遗物包 ----------------

function drawRoommateRelic(ctx, view, rm, s, now, reduced) {
  const meta = rm.roomId ? getRoomFloorMeta(rm.roomId) : null;
  if (!meta) return;
  // 放在对应房门内侧偏旁位置（紧邻门与床通路，清晰不遮门框）
  const wx = meta.doorInsideWorld.x + 0.35;
  const wy = meta.doorInsideWorld.y;
  const p = toScreen(view, wx, wy);
  const color = rm.relic?.color || rm.color || '#ffc75a';
  const pulse = reduced ? 0.55 : 0.45 + 0.45 * Math.sin(now * 4.2);

  ctx.save();
  drawGlow(ctx, color, p.x, p.y, 18 * s, 0.3 + pulse * 0.25);

  const bag = [
    { x: p.x - 8 * s, y: p.y - 5 * s },
    { x: p.x + 8 * s, y: p.y - 5 * s },
    { x: p.x + 9.5 * s, y: p.y + 7 * s },
    { x: p.x - 9.5 * s, y: p.y + 7 * s },
  ];
  sPoly(ctx, bag, {
    fill: '#231d19',
    color,
    lineWidth: Math.max(1.2, 1.6 * s),
    seed: hashString(rm.id || 'relic'),
    amp: 0.7,
    now,
    reducedMotion: reduced,
  });
  // 束口试剂丝带十字结
  sLine(ctx, p.x - 6 * s, p.y - 1 * s, p.x + 6 * s, p.y - 1 * s, {
    color,
    lineWidth: 1.5 * s,
    reducedMotion: true,
  });
  dot(ctx, p.x, p.y - 5 * s, 2.3 * s, '#fff4dc');

  const label = rm.relic?.label ? `遗物 · ${rm.relic.label}` : '遗物';
  drawNamePill(ctx, p.x, p.y - 16 * s, label, color, s * 0.9);
  ctx.restore();
}

// ---------------- [E] 上床世界空间提示标牌 ----------------

function drawBoardBedPrompt(ctx, view, state, s, now, reduced) {
  const radius = CONFIG.boarding?.bedInteractRadius || 1.85;
  const playerPos = state.player.pos;
  let targetRoom = null;

  for (const room of ROOMS) {
    const entry = state.rooms?.[room.id];
    if (!entry || entry.locked || entry.breached) continue;
    if (isNearRoomBed(room.id, playerPos, radius)) {
      targetRoom = room;
      break;
    }
  }
  if (!targetRoom) return;

  const meta = getRoomFloorMeta(targetRoom.id);
  if (!meta) return;
  const bp = toScreen(view, meta.bedCenterWorld.x, meta.bedCenterWorld.y);
  const bob = reduced ? 0 : Math.sin(now * 4.5) * 2.5 * s;
  const text = '[E] 上床';
  const size = clamp(12 * s, 10, 15);

  ctx.save();
  ctx.font = `700 ${size}px ${FONT_SANS}`;
  const tw = ctx.measureText(text).width;
  const w = tw + 18 * s;
  const h = 23 * s;
  const bx = bp.x;
  const by = bp.y - 26 * s + bob;

  drawGlow(ctx, '#63e0c2', bx, by, 24 * s, 0.28);
  roundRect(ctx, bx - w * 0.5, by - h * 0.5, w, h, 5 * s, 'rgba(12,18,24,0.92)');
  ctx.strokeStyle = '#63e0c2';
  ctx.lineWidth = Math.max(1.2, 1.6 * s);
  ctx.stroke();
  drawText(ctx, text, bx, by + 0.5, { size, color: '#eafff8', weight: 700 });
  ctx.restore();
}

// ---------------- 紧凑姓名标签 ----------------

function drawNamePill(ctx, x, y, text, accent, s) {
  const size = clamp(10 * s, 9, 13);
  ctx.save();
  ctx.font = `700 ${size}px ${FONT_SANS}`;
  const tw = ctx.measureText(text).width;
  const w = tw + 10 * s;
  const h = 15 * s;
  roundRect(ctx, x - w * 0.5, y - h * 0.5, w, h, 4 * s, 'rgba(9,12,18,0.86)');
  ctx.strokeStyle = rgba(accent || '#f3e7cf', 0.72);
  ctx.lineWidth = Math.max(0.8, 1 * s);
  ctx.stroke();
  drawText(ctx, text, x, y + 0.5, { size, color: '#f3e7cf', weight: 700 });
  ctx.restore();
}

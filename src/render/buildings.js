// 2D 俯视手绘线稿风建筑与化学反应渲染：
// 酸系 1–6 阶段、氯酸钾、苯炮台、急冻炮塔、电弧线圈、12 种功能装置、放置预览与化学反应连线。
// 严格只读 state；禁用 iso.js；全部采用纯 2D 俯视投影与手绘线稿。

import {
  TAU, clamp, lerp, hash01, hashString, rgba, darken, roman, dist,
} from './util.js';
import { worldToScreen, rangeCircle } from './layout.js';
import {
  drawText, drawGlow, drawSoftShadow, roundRect, blobPath, boltPath,
  dashedEllipse, dot, sketchLine, sketchRect, sketchPoly, sketchCircle,
  sketchHatchRect, FONT_SANS,
} from './paint.js';
import {
  CONFIG,
  REACTIONS,
  REACTION_LOOKUP,
  getAcidStage,
  getBuildCost,
  getBuildDef,
  getBuildingLabel,
  getBuildingStats,
  getDeviceStats,
  getRoom,
  getRoomFloorMeta,
  getSeriesStage,
  getSeriesUnlocked,
  getSpecialFacilityDef,
  isBuildableTile,
  isPointInTowerRange,
  isSeriesTowerType,
  isSpecialFacilityType,
  localToWorld,
} from '../content/index.js';

function getView(env) {
  return env?.view || env?.layout || { cssW: 1280, cssH: 720, camX: 18, camY: 12, zoom: 1, tilePx: 48 };
}

// ---------------- 坐标与属性查询 ----------------

const DEVICE_TYPES = new Set([
  'dream_mine', 'analyzer', 'condenser', 'vent', 'catalyst', 'neutralizer', 'accelerator', 'atm',
  'repair_bot', 'thorns_grid', 'emp_beacon', 'prism_relay',
]);

function effectiveDisplayRange(buildings, b, baseRange) {
  let r = Number(baseRange) || 0;
  if (!r || !b?.tile) return r;
  for (const other of buildings || []) {
    if (!other || other.type !== 'prism_relay' || !other.tile) continue;
    if (Math.hypot(other.tile.x - b.tile.x, other.tile.y - b.tile.y) <= 1.55) {
      r += getDeviceStats('prism_relay', other.level || 1).rangeBonus || 0;
    }
  }
  return r;
}

function resolvePlayerRoom(state, env) {
  const roomId = state?.player?.roomId || state?.roomId || env?.room?.id || null;
  return roomId ? getRoom(roomId) : null;
}

function buildingWorldCenter(room, tile) {
  return localToWorld(room, { x: tile.x, y: tile.y });
}

export function getBuildCenter(view, building, room) {
  const targetRoom = room || getRoom(null);
  const wp = buildingWorldCenter(targetRoom, building.tile);
  return worldToScreen(view, wp.x, wp.y);
}

function safeStats(building) {
  try {
    return getBuildingStats(building);
  } catch {
    return null;
  }
}

function occupied(state, x, y) {
  return (state?.buildings || []).some((b) => b.tile && b.tile.x === x && b.tile.y === y);
}

function checkPlacement(state, room, buildMode, tile) {
  const inRoom = !!tile && tile.x >= 0 && tile.y >= 0 && tile.x < room.w && tile.y < room.h;
  if (!inRoom) return { ok: false, inRoom: false, reason: 'outside' };
  if (!isBuildableTile(room, tile)) return { ok: false, inRoom: true, reason: 'blocked' };
  if (occupied(state, tile.x, tile.y)) return { ok: false, inRoom: true, reason: 'occupied' };
  const player = state?.player || {};
  const cost = getBuildCost(buildMode.type, { stage: buildMode.stage || 1 });
  if (cost) {
    if ((player.dream || 0) < (cost.dream || 0) || (player.reagent || 0) < (cost.reagent || 0)) {
      return { ok: false, inRoom: true, reason: 'cost' };
    }
  }
  if (isSeriesTowerType(buildMode.type)) {
    const stage = buildMode.stage || 1;
    if (stage > getSeriesUnlocked(state, buildMode.type)) return { ok: false, inRoom: true, reason: 'locked' };
  }
  const def = getBuildDef(buildMode.type);
  if (def?.maxCount) {
    const count = (state?.buildings || []).filter((b) => b.type === buildMode.type).length;
    if (count >= def.maxCount) return { ok: false, inRoom: true, reason: 'limit' };
  }
  return { ok: true, inRoom: true };
}

function defaultDoorAngle(view, room, bPos) {
  const meta = getRoomFloorMeta(room.id);
  if (!meta) return Math.PI * 0.5;
  const dw = worldToScreen(view, meta.doorOutsideWorld.x, meta.doorOutsideWorld.y);
  return Math.atan2(dw.y - bPos.y, dw.x - bPos.x);
}

function pickupTarget(env, room, b, p, rangeTiles) {
  const targets = env?.targets || [];
  const view = getView(env);
  const rangePx = (rangeTiles || 4) * (view.tilePx || 48);
  let best = null;
  let bestPriority = Infinity;
  let bestD = Infinity;
  for (const t of targets) {
    if (!t || t.dead || t.hidden) continue;
    const inRange = t.worldPos && room && b && b.tile
      ? isPointInTowerRange(room, b.tile, rangeTiles || 4, t.worldPos, {
        isOwnDoorAttack: t.state === 'attack' && t.targetRoomId === room.id,
        targetRadius: CONFIG.boarding.nightmareCollisionRadius,
      })
      : dist(p.x, p.y, t.x, t.y) <= rangePx;
    if (!inRange) continue;
    const priority = t.targetRoomId === room?.id ? 0 : 1;
    const d = dist(p.x, p.y, t.x, t.y);
    if (priority < bestPriority || (priority === bestPriority && d < bestD)) {
      bestPriority = priority;
      bestD = d;
      best = t;
    }
  }
  return best;
}

/**
 * 2D 俯视炮口位置与旋转角；特效层复用该函数对齐弹道起点。
 */
export function getBuildingMuzzle(view, building, target, room) {
  const activeRoom = room || getRoom(null);
  const p = getBuildCenter(view, building, activeRoom);
  const s = (view?.tilePx || 48) / 48;
  const angle = target
    ? Math.atan2(target.y - p.y, target.x - p.x)
    : defaultDoorAngle(view, activeRoom, p);
  const baseLen = building.type === 'cryo_turret'
    ? 18
    : building.type === 'tesla_coil'
      ? 16
      : isSeriesTowerType(building.type)
        ? 16 + (building.stage || 1) * 1.1
        : 12;
  const len = baseLen * s;
  return {
    x: p.x + Math.cos(angle) * len,
    y: p.y + Math.sin(angle) * len,
    pivot: p,
    angle,
    scale: s,
  };
}

// ---------------- 潜在反应预测（供建造预览） ----------------

function deviceAuraRange(type, level = 1) {
  if (!DEVICE_TYPES.has(type)) return 0;
  const stats = getDeviceStats(type, level);
  return Math.max(Number(stats?.range) || 0, Number(stats?.revealRange) || 0);
}

function findPotentialReactions(state, room, buildMode, tile) {
  const type = buildMode?.type;
  if (!type) return [];
  const results = [];
  const buildings = state?.buildings || [];
  const meta = getRoomFloorMeta(room.id);

  for (const def of REACTIONS) {
    if (!def.requires?.includes(type)) continue;
    if (def.id === 'neutralization_barrier') {
      if (type === 'neutralizer' && meta) {
        const stats = getDeviceStats('neutralizer', 1);
        const d = Math.hypot(tile.x - meta.doorPointLocal.x, tile.y - meta.doorPointLocal.y);
        if (d <= (stats.range || 2.4) + 1e-9) {
          results.push({ def, targetWorld: meta.doorPointWorld });
        }
      }
      continue;
    }
    const partnerType = def.requires[0] === type ? def.requires[1] : def.requires[0];
    for (const b of buildings) {
      if (!b || b.type !== partnerType || !b.tile) continue;
      const radius = Math.max(
        1.48,
        deviceAuraRange(type, 1),
        deviceAuraRange(b.type, b.level || 1),
      );
      const d = Math.hypot(tile.x - b.tile.x, tile.y - b.tile.y);
      if (d <= radius + 1e-9) {
        results.push({ def, targetWorld: buildingWorldCenter(room, b.tile) });
      }
    }
  }
  return results;
}

// ---------------- 放置提示与选中框 ----------------

export function drawPlacementHints(ctx, env) {
  const state = env?.state;
  if (!state?.player?.inBed || !state?.player?.roomId) return;
  const room = resolvePlayerRoom(state, env);
  if (!room) return;

  const view = getView(env);
  const tilePx = view.tilePx || 48;
  const s = tilePx / 48;
  const ui = state.ui || {};
  const buildMode = ui.buildMode;
  const pendingTile = !buildMode ? ui.pendingTile : null;
  const hover = ui.hoverTile;
  const selectedId = ui.selectedBuildingId;
  const reduced = Boolean(env.reducedMotion);
  const now = env.now || 0;

  // 0. 移动端/直触选定待建造空格高亮
  if (pendingTile && Number.isInteger(pendingTile.x) && Number.isInteger(pendingTile.y) && isBuildableTile(room, pendingTile) && !occupied(state, pendingTile.x, pendingTile.y)) {
    const wp = buildingWorldCenter(room, pendingTile);
    const cp = worldToScreen(view, wp.x, wp.y);
    const half = tilePx * 0.46;
    const pulse = reduced ? 1 : 0.78 + 0.22 * Math.sin(now * 4.2);
    ctx.save();
    sketchRect(ctx, cp.x - half, cp.y - half, half * 2, half * 2, {
      fill: 'rgba(99,224,194,0.2)',
      color: '#63e0c2',
      lineWidth: Math.max(1.6, 2.2 * s),
      seed: pendingTile.x * 23 + pendingTile.y * 37,
      amp: 0.85,
      alpha: pulse,
      now,
      reducedMotion: reduced,
    });
    const plusR = Math.max(4.5, tilePx * 0.16);
    sketchLine(ctx, cp.x - plusR, cp.y, cp.x + plusR, cp.y, { color: '#eafff8', lineWidth: Math.max(1.4, 1.8 * s), reducedMotion: true, doublePass: false });
    sketchLine(ctx, cp.x, cp.y - plusR, cp.x, cp.y + plusR, { color: '#eafff8', lineWidth: Math.max(1.4, 1.8 * s), reducedMotion: true, doublePass: false });
    drawCompactBadge(ctx, cp.x, cp.y - tilePx * 0.36, '待建', '#63e0c2', s * 0.88);
    ctx.restore();
  }

  // 1. 建造模式：所有可建造格淡线框
  if (buildMode) {
    ctx.save();
    for (let y = 0; y < room.h; y++) {
      for (let x = 0; x < room.w; x++) {
        if (!isBuildableTile(room, { x, y }) || occupied(state, x, y)) continue;
        const wp = buildingWorldCenter(room, { x, y });
        const cp = worldToScreen(view, wp.x, wp.y);
        const pad = tilePx * 0.43;
        sketchRect(ctx, cp.x - pad, cp.y - pad, pad * 2, pad * 2, {
          fill: 'rgba(243,231,207,0.04)',
          color: 'rgba(243,231,207,0.16)',
          lineWidth: Math.max(0.8, 1 * s),
          seed: x * 31 + y * 17,
          amp: 0.6,
          reducedMotion: true,
          doublePass: false,
        });
      }
    }
    ctx.restore();
  }

  // 2. 选中建筑：选中圈、射程圆与标签
  const selected = (state.buildings || []).find((b) => b.id === selectedId);
  if (selected && selected.tile) {
    const wp = buildingWorldCenter(room, selected.tile);
    const cp = worldToScreen(view, wp.x, wp.y);
    const stats = safeStats(selected);
    const baseRange = Number(stats?.range) || Number(stats?.revealRange) || 0;
    const isSelectedTower = !DEVICE_TYPES.has(selected.type);
    const range = isSelectedTower ? effectiveDisplayRange(state.buildings, selected, baseRange) : baseRange;
    if (range > 0) {
      const rc = rangeCircle(view, wp.x, wp.y, range);
      dashedEllipse(ctx, rc.x, rc.y, rc.r, rc.r, {
        color: 'rgba(255,199,90,0.58)',
        width: Math.max(1, 1.4 * s),
        dash: [6 * s, 6 * s],
        offset: reduced ? 0 : (now * 16 * s) % (12 * s),
      });
    }
    const pulseR = tilePx * (0.48 + (reduced ? 0 : Math.sin(now * 3.5) * 0.025));
    sketchCircle(ctx, cp.x, cp.y, pulseR, {
      color: '#ffc75a',
      lineWidth: Math.max(1.4, 2 * s),
      seed: hashString(selected.id),
      amp: 0.9,
      now,
      reducedMotion: reduced,
    });
    const label = getBuildingLabel(selected);
    drawCompactBadge(ctx, cp.x, cp.y - tilePx * 0.56, label, stats?.accent || '#ffc75a', s);
  }

  // 3. 悬停格预览 + 射程圆 + 潜在反应连线
  if (hover && Number.isInteger(hover.x) && Number.isInteger(hover.y)) {
    const inRoom = hover.x >= 0 && hover.y >= 0 && hover.x < room.w && hover.y < room.h;
    if (inRoom) {
      const wp = buildingWorldCenter(room, hover);
      const cp = worldToScreen(view, wp.x, wp.y);
      const half = tilePx * 0.46;

      if (buildMode) {
        const check = checkPlacement(state, room, buildMode, hover);
        const accent = check.ok ? '#63e0c2' : '#ff6b57';
        ctx.save();
        sketchRect(ctx, cp.x - half, cp.y - half, half * 2, half * 2, {
          fill: check.ok ? 'rgba(99,224,194,0.16)' : 'rgba(255,107,87,0.18)',
          color: accent,
          lineWidth: Math.max(1.4, 2 * s),
          seed: hover.x * 19 + hover.y * 29,
          amp: 0.9,
          now,
          reducedMotion: reduced,
        });
        if (!check.ok) {
          const r = tilePx * 0.22;
          sketchLine(ctx, cp.x - r, cp.y - r, cp.x + r, cp.y + r, { color: accent, lineWidth: 1.8 * s, reducedMotion: true });
          sketchLine(ctx, cp.x + r, cp.y - r, cp.x - r, cp.y + r, { color: accent, lineWidth: 1.8 * s, reducedMotion: true });
        }

        // 鬼影建筑轮廓
        const ghost = {
          id: '__preview__',
          type: buildMode.type,
          stage: buildMode.stage || 1,
          level: 1,
          tile: { x: hover.x, y: hover.y },
        };
        ctx.globalAlpha = check.ok ? 0.65 : 0.35;
        drawBuilding(ctx, ghost, env, room, { ghost: true });
        ctx.restore();

        // 射程圆预览（含折射棱镜邻接加成）
        const def = isSeriesTowerType(buildMode.type)
          ? getSeriesStage(buildMode.type, buildMode.stage || 1)
          : getBuildDef(buildMode.type);
        let previewRange = isSeriesTowerType(buildMode.type)
          ? def?.baseRange
          : (def?.baseRange || def?.range?.[1] || def?.revealRange?.[1] || 0);
        if (!DEVICE_TYPES.has(buildMode.type) && previewRange > 0) {
          previewRange = effectiveDisplayRange(state.buildings, { tile: hover }, previewRange);
        }
        if (previewRange > 0) {
          const rc = rangeCircle(view, wp.x, wp.y, previewRange);
          dashedEllipse(ctx, rc.x, rc.y, rc.r, rc.r, {
            color: check.ok ? rgba(def?.accent || '#63e0c2', 0.55) : 'rgba(255,107,87,0.45)',
            width: Math.max(1, 1.3 * s),
            dash: [5 * s, 5 * s],
            offset: reduced ? 0 : (now * 14 * s) % (10 * s),
          });
        }

        // 潜在反应连线预览
        if (check.ok) {
          const potentials = findPotentialReactions(state, room, buildMode, hover);
          for (const item of potentials) {
            const tp = worldToScreen(view, item.targetWorld.x, item.targetWorld.y);
            const col = item.def.accent || '#ffc75a';
            sketchLine(ctx, cp.x, cp.y, tp.x, tp.y, {
              color: col,
              lineWidth: Math.max(1.4, 2.2 * s),
              dash: [5 * s, 4 * s],
              seed: hashString(item.def.id),
              amp: 1.1,
              now,
              reducedMotion: reduced,
            });
            const mx = (cp.x + tp.x) * 0.5;
            const my = (cp.y + tp.y) * 0.5 - 10 * s;
            drawCompactBadge(ctx, mx, my, `可触发 · ${item.def.name}`, col, s * 0.92);
          }
        }
      } else {
        // 非建造模式下悬停高亮格
        sketchRect(ctx, cp.x - half, cp.y - half, half * 2, half * 2, {
          fill: 'rgba(255,199,90,0.08)',
          color: 'rgba(255,199,90,0.45)',
          lineWidth: Math.max(1, 1.2 * s),
          seed: hover.x * 7 + hover.y * 13,
          amp: 0.7,
          reducedMotion: true,
        });
      }
    }
  }
}

// ---------------- 化学反应连线与徽标 ----------------

function resolveReactionEndpoints(state, room, link) {
  const byId = new Map((state?.buildings || []).map((b) => [b.id, b]));
  const a = byId.get(link.aId);
  const b = byId.get(link.bId);
  const wa = a && a.tile ? buildingWorldCenter(room, a.tile) : null;
  let wb = null;
  if (b && b.tile) {
    wb = buildingWorldCenter(room, b.tile);
  } else if (link.bId === 'door') {
    const meta = getRoomFloorMeta(room.id);
    if (meta) wb = meta.doorPointWorld;
  }
  return wa && wb ? { wa, wb } : null;
}

export function drawReactionLinks(ctx, env) {
  const state = env?.state;
  if (!state?.player?.inBed || !state?.player?.roomId) return;
  const links = Array.isArray(state.reactions) ? state.reactions : [];
  if (!links.length) return;
  const room = resolvePlayerRoom(state, env);
  if (!room) return;

  const view = getView(env);
  const s = (view.tilePx || 48) / 48;
  const now = env.now || 0;
  const reduced = Boolean(env.reducedMotion);

  ctx.save();
  for (const link of links) {
    const pts = resolveReactionEndpoints(state, room, link);
    if (!pts) continue;
    const pa = worldToScreen(view, pts.wa.x, pts.wa.y);
    const pb = worldToScreen(view, pts.wb.x, pts.wb.y);
    const def = REACTION_LOOKUP[link.id] || null;
    const color = def?.accent || '#ffc75a';
    const seed = hashString(link.id);

    // 外层微光导管
    ctx.save();
    ctx.strokeStyle = rgba(color, 0.24);
    ctx.lineWidth = Math.max(3, 6 * s);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
    ctx.stroke();
    ctx.restore();

    // 手绘实线导管边框
    sketchLine(ctx, pa.x, pa.y, pb.x, pb.y, {
      color: rgba(color, 0.82),
      lineWidth: Math.max(1.2, 1.8 * s),
      seed,
      amp: 1.0,
      now,
      reducedMotion: reduced,
    });

    // 能量流动脉冲点
    const phase = reduced ? 0.5 : (now * 0.75 + (seed % 100) / 100) % 1;
    const count = reduced ? 1 : 2;
    for (let i = 0; i < count; i++) {
      const t = (phase + i * 0.5) % 1;
      const fx = lerp(pa.x, pb.x, t);
      const fy = lerp(pa.y, pb.y, t);
      drawGlow(ctx, color, fx, fy, 7 * s, reduced ? 0.3 : 0.55);
      dot(ctx, fx, fy, Math.max(1.5, 2.2 * s), '#f8f2e4');
    }
  }
  ctx.restore();
}

export function drawReactionEmblems(ctx, env) {
  const state = env?.state;
  if (!state?.player?.inBed || !state?.player?.roomId) return;
  const links = Array.isArray(state.reactions) ? state.reactions : [];
  if (!links.length) return;
  const room = resolvePlayerRoom(state, env);
  if (!room) return;

  const view = getView(env);
  const s = (view.tilePx || 48) / 48;
  const now = env.now || 0;
  const reduced = Boolean(env.reducedMotion);

  ctx.save();
  for (const link of links) {
    const pts = resolveReactionEndpoints(state, room, link);
    if (!pts) continue;
    const pa = worldToScreen(view, pts.wa.x, pts.wa.y);
    const pb = worldToScreen(view, pts.wb.x, pts.wb.y);
    const def = REACTION_LOOKUP[link.id] || null;
    const color = def?.accent || '#ffc75a';
    const mx = (pa.x + pb.x) * 0.5;
    const my = (pa.y + pb.y) * 0.5;
    const rot = reduced ? 0 : now * 0.35;

    // 中心六边形化学节点
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(rot);
    const hex = [];
    const r = 6.5 * s;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      hex.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
    }
    sketchPoly(ctx, hex, {
      fill: '#141820',
      color,
      lineWidth: Math.max(1, 1.3 * s),
      seed: hashString(link.id),
      amp: 0.4,
      reducedMotion: true,
    });
    dot(ctx, 0, 0, Math.max(1.5, 2 * s), color);
    ctx.restore();

    // 反应中文小徽标
    const label = def?.name || link.name || link.id;
    drawCompactBadge(ctx, mx, my - 13 * s, label, color, s * 0.85);
  }
  ctx.restore();
}

// ---------------- 建筑遍历与单栋绘制 ----------------

export function drawBuildings(ctx, env) {
  const state = env?.state;
  const playerRoom = resolvePlayerRoom(state, env);
  const selectedId = state?.ui?.selectedBuildingId;
  const hover = state?.ui?.hoverTile;

  if (playerRoom && Array.isArray(state?.buildings) && state.buildings.length) {
    const sorted = [...state.buildings].sort((a, b) => {
      const da = (a.tile?.y || 0) - (b.tile?.y || 0);
      return da !== 0 ? da : (a.tile?.x || 0) - (b.tile?.x || 0);
    });
    for (const b of sorted) {
      if (!b || !b.tile) continue;
      drawBuilding(ctx, b, env, playerRoom, {
        selected: b.id === selectedId,
        hover: !!hover && b.tile.x === hover.x && b.tile.y === hover.y,
      });
    }
  }

  const roommates = Array.isArray(state?.roommates) ? state.roommates : [];
  for (const rm of roommates) {
    if (!rm || !rm.roomId || !Array.isArray(rm.buildings) || !rm.buildings.length) continue;
    if (!rm.inBed && rm.alive) continue;
    const rmRoom = getRoom(rm.roomId);
    if (!rmRoom) continue;
    const sorted = [...rm.buildings].sort((a, b) => {
      const da = (a.tile?.y || 0) - (b.tile?.y || 0);
      return da !== 0 ? da : (a.tile?.x || 0) - (b.tile?.x || 0);
    });
    for (const b of sorted) {
      if (!b || !b.tile) continue;
      drawBuilding(ctx, b, env, rmRoom, {
        selected: false,
        hover: false,
        ownerDead: !rm.alive,
      });
    }
  }
}

function drawBuilding(ctx, b, env, room, opts = {}) {
  const view = getView(env);
  const tilePx = view.tilePx || 48;
  const s = tilePx / 48;
  const p = getBuildCenter(view, b, room);
  const now = env.now || 0;
  const simNow = env.simNow ?? now;
  const reduced = Boolean(env.reducedMotion);
  const disabled = !opts.ghost && typeof b.disabledUntil === 'number' && b.disabledUntil > simNow;
  const overheat = !opts.ghost && typeof b.overheat === 'number' && b.overheat > 0;
  const seed = hashString(b.id || `${b.type}${b.tile.x},${b.tile.y}`);
  const stats = safeStats(b);
  const accent = stats?.accent || '#b8e37a';

  ctx.save();
  if (opts.ownerDead) {
    ctx.globalAlpha *= 0.45;
  }
  if (!opts.ghost) {
    drawSoftShadow(ctx, p.x + 1.5 * s, p.y + 2.5 * s, 21 * s, 21 * s, 0.42);
  }

  // 1. 实验室台面底座（俯视八角/倒角方垫）
  const pad = 17.5 * s;
  const cut = 4 * s;
  const padPts = [
    { x: p.x - pad + cut, y: p.y - pad },
    { x: p.x + pad - cut, y: p.y - pad },
    { x: p.x + pad, y: p.y - pad + cut },
    { x: p.x + pad, y: p.y + pad - cut },
    { x: p.x + pad - cut, y: p.y + pad },
    { x: p.x - pad + cut, y: p.y + pad },
    { x: p.x - pad, y: p.y + pad - cut },
    { x: p.x - pad, y: p.y - pad + cut },
  ];
  const spec = isSpecialFacilityType(b.type) ? getSpecialFacilityDef(b.type) : null;
  const padColor = opts.selected
    ? '#ffc75a'
    : (b.type === 'blind_box' ? '#ff9af2' : (spec ? spec.accent : '#d6cab2'));
  const lineW = Math.max(1, (opts.selected ? 1.8 : (spec || b.type === 'blind_box' ? 1.55 : 1.2)) * s);
  sketchPoly(ctx, padPts, {
    fill: spec?.rarity === 'N' ? '#1c1a19' : '#1b2029',
    color: padColor,
    lineWidth: lineW,
    seed,
    amp: 0.75,
    now,
    reducedMotion: reduced,
  });

  if (spec && !opts.ghost) {
    const auraAlpha = spec.rarity === 'SSR' ? 0.28 : (spec.rarity === 'SR' ? 0.20 : (spec.rarity === 'R' ? 0.16 : 0.08));
    drawGlow(ctx, spec.accent, p.x, p.y, 19 * s, auraAlpha);
  }

  // 底座四角铆钉
  const rv = 12.2 * s;
  for (const [rx, ry] of [[-rv, -rv], [rv, -rv], [rv, rv], [-rv, rv]]) {
    dot(ctx, p.x + rx, p.y + ry, Math.max(0.9, 1.2 * s), 'rgba(214,202,178,0.45)');
  }

  // 2. 具体化学装置俯视线稿
  switch (b.type) {
    case 'acid':
      drawAcidTopDown(ctx, b, env, room, p, s, seed, now, reduced, accent, opts.ownerDead);
      break;
    case 'oxid':
      drawOxidTopDown(ctx, b, env, room, p, s, seed, now, reduced, accent, opts.ownerDead);
      break;
    case 'chelate':
      drawChelateTopDown(ctx, b, env, room, p, s, seed, now, reduced, accent, opts.ownerDead);
      break;
    case 'alkali':
      drawAlkaliTopDown(ctx, b, env, room, p, s, seed, now, reduced, accent, opts.ownerDead);
      break;
    case 'cryo_turret':
      drawCryoTopDown(ctx, b, env, room, p, s, seed, now, reduced, opts.ownerDead);
      break;
    case 'tesla_coil':
      drawTeslaTopDown(ctx, b, env, room, p, s, seed, now, reduced);
      break;
    case 'dream_mine':
      drawDreamMineTopDown(ctx, b, p, s, seed, now, reduced);
      break;
    case 'analyzer':
      drawAnalyzerTopDown(ctx, b, p, s, seed, now, reduced);
      break;
    case 'condenser':
      drawCondenserTopDown(ctx, b, p, s, seed, now, reduced);
      break;
    case 'vent':
      drawVentTopDown(ctx, b, p, s, seed, now, reduced);
      break;
    case 'catalyst':
      drawCatalystTopDown(ctx, b, p, s, seed, now, reduced);
      break;
    case 'neutralizer':
      drawNeutralizerTopDown(ctx, b, p, s, seed, now, reduced);
      break;
    case 'accelerator':
      drawAcceleratorTopDown(ctx, b, p, s, seed, now, reduced);
      break;
    case 'atm':
      drawAtmTopDown(ctx, b, p, s, seed, now, reduced);
      break;
    case 'repair_bot':
      drawRepairBotTopDown(ctx, b, p, s, seed, now, reduced);
      break;
    case 'thorns_grid':
      drawThornsTopDown(ctx, b, p, s, seed, now, reduced);
      break;
    case 'emp_beacon':
      drawEmpTopDown(ctx, b, p, s, seed, now, reduced);
      break;
    case 'prism_relay':
      drawPrismTopDown(ctx, b, p, s, seed, now, reduced);
      break;
    case 'blind_box':
      drawBlindBoxTopDown(ctx, b, p, s, seed, now, reduced);
      break;
    case 'aqua_regia_cannon':
    case 'unstable_nitro_flask':
    case 'leaky_thermos':
      drawSpecialTowerTopDown(ctx, b, env, room, p, s, seed, now, reduced, accent, opts.ownerDead);
      break;
    default:
      drawSpecialFacilityTopDown(ctx, b, p, s, seed, now, reduced, accent, spec);
      break;
  }

  // 3. 等级或稀有度角标（右下角）
  if (!opts.ghost) {
    let lvText = isSeriesTowerType(b.type)
      ? `${b.stage || 1}-${roman(b.level || 1)}`
      : roman(b.level || 1);
    if (b.type === 'blind_box') lvText = '?';
    else if (spec && (spec.maxLevel || 1) <= 1) lvText = spec.rarity;
    drawCornerLevel(ctx, p.x + 19.5 * s, p.y + 19.5 * s, lvText, accent, s);
  }

  // 4. 停机 / 过热覆盖状态
  if (disabled) {
    sketchHatchRect(ctx, p.x - pad, p.y - pad, pad * 2, pad * 2, {
      color: 'rgba(180,155,255,0.42)',
      spacing: Math.max(4, 5.5 * s),
      lineWidth: 1,
    });
    drawCompactBadge(ctx, p.x, p.y - 17 * s, '停机', '#b49bff', s * 0.85);
  } else if (overheat) {
    sketchCircle(ctx, p.x, p.y, 15 * s, {
      color: '#ff6b57',
      lineWidth: Math.max(1.2, 1.6 * s),
      dash: [3 * s, 3 * s],
      seed,
      reducedMotion: true,
    });
    drawCompactBadge(ctx, p.x, p.y - 17 * s, '过热', '#ff8d6b', s * 0.85);
  }

  ctx.restore();
}

// ---------------- 各建筑 2D 俯视线稿绘制 ----------------

function resolveAimAngle(env, view, room, b, p, rangeTiles, ownerDead = false) {
  if (!ownerDead) {
    const target = pickupTarget(env, room, b, p, rangeTiles);
    if (target) return Math.atan2(target.y - p.y, target.x - p.x);
  }
  return defaultDoorAngle(view, room, p);
}

function drawAcidTopDown(ctx, b, env, room, p, s, seed, now, reduced, accent, ownerDead = false) {
  const stage = clamp(b.stage || 1, 1, 6);
  const stats = safeStats(b);
  const view = getView(env);
  const aim = resolveAimAngle(env, view, room, b, p, stats?.range || 3.8, ownerDead);

  // 烧瓶化学反应核心微光
  drawGlow(ctx, accent, p.x, p.y, (13 + stage) * s, reduced ? 0.25 : 0.34);

  // 高阶外围夹持环
  if (stage >= 3) {
    const ringPts = [];
    const sides = stage >= 6 ? 8 : 6;
    const rr = (12.5 + (stage - 3) * 0.8) * s;
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * TAU + Math.PI / sides;
      ringPts.push({ x: p.x + Math.cos(a) * rr, y: p.y + Math.sin(a) * rr });
    }
    sketchPoly(ctx, ringPts, {
      fill: 'rgba(20,26,34,0.65)',
      color: rgba(accent, 0.7),
      lineWidth: Math.max(1, 1.2 * s),
      seed: seed + stage,
      amp: 0.6,
      reducedMotion: true,
    });
  }

  // 俯视玻璃烧瓶本体
  const flaskR = (9 + stage * 0.55) * s;
  sketchCircle(ctx, p.x, p.y, flaskR, {
    fill: rgba(darken(accent, 0.55), 0.85),
    color: '#e8dec8',
    lineWidth: Math.max(1.1, 1.5 * s),
    seed,
    amp: 0.65,
    now,
    reducedMotion: reduced,
  });

  // 内部冒泡试剂液面
  const bubbleR = flaskR * 0.62;
  sketchCircle(ctx, p.x, p.y, bubbleR, {
    fill: rgba(accent, 0.55),
    color: rgba('#ffffff', 0.45),
    lineWidth: Math.max(0.8, 0.9 * s),
    seed: seed + 5,
    amp: 0.5,
    reducedMotion: true,
  });
  if (!reduced && stage >= 2) {
    const bPhase = (now * 2.1 + (seed % 7)) % 1;
    dot(ctx, p.x + Math.cos(bPhase * TAU) * bubbleR * 0.45, p.y + Math.sin(bPhase * TAU) * bubbleR * 0.45, 1.4 * s, '#f7f2e4');
  }

  // 随梦魇旋转瞄准的滴定炮管
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(aim);

  const barrelLen = (15 + stage * 1.1) * s;
  const barrelW = (3.4 + (stage >= 4 ? 1.2 : 0)) * s;
  if (stage === 2 || stage === 6) {
    // 双联滴定管（碳酸连射 / 高氯酸双管爆轰）
    for (const oy of [-barrelW * 0.65, barrelW * 0.65]) {
      sketchRect(ctx, 2 * s, oy - barrelW * 0.35, barrelLen, barrelW * 0.7, {
        fill: '#2c3542',
        color: '#f0e4ca',
        lineWidth: Math.max(0.9, 1.1 * s),
        reducedMotion: true,
      });
    }
  } else {
    sketchRect(ctx, 2 * s, -barrelW * 0.5, barrelLen, barrelW, {
      fill: '#2c3542',
      color: '#f0e4ca',
      lineWidth: Math.max(1, 1.2 * s),
      reducedMotion: true,
    });
  }
  // 炮口荧光滴头
  dot(ctx, barrelLen + 1.5 * s, 0, Math.max(1.5, 2.2 * s), accent);
  // 中心玻璃瓶口塞
  sketchCircle(ctx, 0, 0, 3.6 * s, {
    fill: '#e8dec8',
    color: '#141820',
    lineWidth: 1 * s,
    reducedMotion: true,
  });
  ctx.restore();
}

function drawOxidTopDown(ctx, b, env, room, p, s, seed, now, reduced, accent, ownerDead = false) {
  const stage = clamp(b.stage || 1, 1, 6);
  const stats = safeStats(b);
  const view = getView(env);
  const aim = resolveAimAngle(env, view, room, b, p, stats?.range || 4.0, ownerDead);

  drawGlow(ctx, accent, p.x, p.y, (14 + stage * 0.9) * s, reduced ? 0.28 : 0.36);
  // 双氧高压罐底座
  for (const [ox, oy] of [[-5.5 * s, -4.5 * s], [-5.5 * s, 4.5 * s]]) {
    sketchCircle(ctx, p.x + ox, p.y + oy, 4.2 * s, {
      fill: rgba(darken(accent, 0.5), 0.9),
      color: '#f0e4ca',
      lineWidth: 1.1 * s,
      reducedMotion: true,
    });
  }
  sketchCircle(ctx, p.x, p.y, (9 + stage * 0.5) * s, {
    fill: rgba(darken(accent, 0.55), 0.88),
    color: accent,
    lineWidth: Math.max(1.2, 1.5 * s),
    seed,
    amp: 0.55,
    now,
    reducedMotion: reduced,
  });

  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(aim);
  const barrelLen = (15.5 + stage * 1.1) * s;
  const barrelW = (4.2 + (stage >= 4 ? 1.1 : 0)) * s;
  sketchRect(ctx, 1 * s, -barrelW * 0.5, barrelLen, barrelW, {
    fill: '#332528',
    color: '#ffd7be',
    lineWidth: Math.max(1.1, 1.3 * s),
    reducedMotion: true,
  });
  // 加压焰环
  sketchLine(ctx, barrelLen * 0.65, -barrelW * 0.85, barrelLen * 0.65, barrelW * 0.85, {
    color: accent,
    lineWidth: 1.3 * s,
    reducedMotion: true,
  });
  dot(ctx, barrelLen + 1.5 * s, 0, Math.max(1.8, 2.5 * s), accent);
  sketchCircle(ctx, 0, 0, 3.4 * s, { fill: accent, color: '#141820', lineWidth: 1 * s, reducedMotion: true });
  ctx.restore();
}

function drawChelateTopDown(ctx, b, env, room, p, s, seed, now, reduced, accent, ownerDead = false) {
  const stage = clamp(b.stage || 1, 1, 6);
  const stats = safeStats(b);
  const view = getView(env);
  const aim = resolveAimAngle(env, view, room, b, p, stats?.range || 4.2, ownerDead);

  drawGlow(ctx, accent, p.x, p.y, (14 + stage * 0.8) * s, reduced ? 0.25 : 0.34);
  const ringPts = [];
  const rr = (10.5 + stage * 0.55) * s;
  const rot = reduced ? 0 : now * 0.35;
  for (let i = 0; i < 6; i += 1) {
    const a = rot + (i * TAU) / 6;
    ringPts.push({ x: p.x + Math.cos(a) * rr, y: p.y + Math.sin(a) * rr });
  }
  sketchPoly(ctx, ringPts, {
    fill: rgba(darken(accent, 0.62), 0.84),
    color: accent,
    lineWidth: Math.max(1.2, 1.45 * s),
    seed: seed + stage,
    amp: 0.45,
    reducedMotion: true,
  });
  sketchCircle(ctx, p.x, p.y, 4.8 * s, {
    fill: rgba(accent, 0.45),
    color: '#e8fef7',
    lineWidth: 1 * s,
    reducedMotion: true,
  });

  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(aim);
  const len = (14.5 + stage * 0.9) * s;
  for (const sign of [-1, 1]) {
    sketchLine(ctx, 3 * s, sign * 4.2 * s, len, sign * 1.8 * s, {
      color: '#e8fef7',
      lineWidth: 1.3 * s,
      reducedMotion: true,
    });
    dot(ctx, len, sign * 1.8 * s, 1.5 * s, accent);
  }
  dot(ctx, len + 2 * s, 0, 2.0 * s, '#ffffff');
  ctx.restore();
}

function drawAlkaliTopDown(ctx, b, env, room, p, s, seed, now, reduced, accent, ownerDead = false) {
  const stage = clamp(b.stage || 1, 1, 6);
  const stats = safeStats(b);
  const view = getView(env);
  const aim = resolveAimAngle(env, view, room, b, p, stats?.range || 4.0, ownerDead);

  drawGlow(ctx, accent, p.x, p.y, (14 + stage * 1.0) * s, reduced ? 0.28 : 0.36);
  // 厚实圆角底座 + 侧置水蓝色喷水贮水罐
  sketchCircle(ctx, p.x, p.y, (10.2 + stage * 0.45) * s, {
    fill: rgba(darken(accent, 0.62), 0.9),
    color: accent,
    lineWidth: Math.max(1.2, 1.5 * s),
    seed,
    amp: 0.5,
    now,
    reducedMotion: reduced,
  });

  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(aim);
  // 侧置喷水罐与细管
  sketchRect(ctx, -6.5 * s, 5.2 * s, 9.5 * s, 4.2 * s, {
    fill: '#1b3b4e',
    color: '#72d8ff',
    lineWidth: 1.1 * s,
    reducedMotion: true,
  });
  sketchLine(ctx, 3 * s, 7.2 * s, 12.5 * s, 2.6 * s, {
    color: '#72d8ff',
    lineWidth: 1.2 * s,
    reducedMotion: true,
  });
  // 短粗投掷炮筒
  const barrelLen = (12.5 + stage * 0.9) * s;
  const barrelW = (6.4 + (stage >= 4 ? 1.2 : 0)) * s;
  sketchRect(ctx, 0.5 * s, -barrelW * 0.5, barrelLen, barrelW, {
    fill: '#262b36',
    color: '#f3e7cf',
    lineWidth: Math.max(1.1, 1.35 * s),
    reducedMotion: true,
  });
  // 弹舱内部发光碱金属块
  sketchCircle(ctx, 1.5 * s, 0, 3.6 * s, {
    fill: accent,
    color: '#141820',
    lineWidth: 1 * s,
    reducedMotion: true,
  });
  dot(ctx, barrelLen + 1.2 * s, 0, Math.max(1.8, 2.3 * s), '#72d8ff');
  ctx.restore();
}

function drawCryoTopDown(ctx, b, env, room, p, s, seed, now, reduced, ownerDead = false) {
  const view = getView(env);
  const stats = safeStats(b);
  const aim = resolveAimAngle(env, view, room, b, p, stats?.range || 4.2, ownerDead);
  const accent = '#7cd8ff';
  drawGlow(ctx, accent, p.x, p.y, 15 * s, 0.28);

  sketchCircle(ctx, p.x, p.y, 12 * s, {
    fill: '#182b3a',
    color: '#d4f1ff',
    lineWidth: Math.max(1.2, 1.45 * s),
    seed,
    amp: 0.75,
    reducedMotion: true,
  });
  sketchCircle(ctx, p.x, p.y, 6.8 * s, {
    fill: '#10202c',
    color: accent,
    lineWidth: 1.1 * s,
    reducedMotion: true,
  });

  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(aim);
  sketchRect(ctx, 0, -3.5 * s, 17.5 * s, 7 * s, {
    fill: '#23465c',
    color: '#e5f7ff',
    lineWidth: 1.2 * s,
    reducedMotion: true,
  });
  dot(ctx, 17.5 * s, 0, 2.5 * s, '#d8f6ff');
  ctx.restore();
}

function drawTeslaTopDown(ctx, b, env, room, p, s, seed, now, reduced) {
  const accent = '#9ae6ff';
  drawGlow(ctx, accent, p.x, p.y, 17 * s, 0.34);

  sketchCircle(ctx, p.x, p.y, 12.2 * s, {
    fill: '#1b2234',
    color: '#e6dcc8',
    lineWidth: 1.4 * s,
    seed,
    reducedMotion: true,
  });
  sketchCircle(ctx, p.x, p.y, 8.2 * s, {
    fill: '#2c3954',
    color: accent,
    lineWidth: 1.4 * s,
    dash: [3 * s, 2 * s],
    reducedMotion: true,
  });
  sketchCircle(ctx, p.x, p.y, 4 * s, {
    fill: '#d8f6ff',
    color: '#192234',
    lineWidth: 1 * s,
    reducedMotion: true,
  });
  if (!reduced) {
    const a = now * 3.5 + (seed % 5);
    const sx = p.x + Math.cos(a) * 10 * s;
    const sy = p.y + Math.sin(a) * 10 * s;
    boltPath(ctx, p.x, p.y, sx, sy, Math.floor(now * 16) + seed, 3, 2.5 * s);
    ctx.strokeStyle = '#d8f6ff';
    ctx.lineWidth = 1.1 * s;
    ctx.stroke();
  }
}

function drawAnalyzerTopDown(ctx, b, p, s, seed, now, reduced) {
  const accent = '#63e0c2';
  // 层析托盘矩形 + 双柱管俯视
  sketchRect(ctx, p.x - 11 * s, p.y - 10 * s, 22 * s, 20 * s, {
    fill: '#182a2c',
    color: '#d9ece6',
    lineWidth: Math.max(1, 1.3 * s),
    seed,
    amp: 0.6,
    reducedMotion: true,
  });
  for (const ox of [-5 * s, 5 * s]) {
    sketchCircle(ctx, p.x + ox, p.y - 3 * s, 3.6 * s, {
      fill: rgba(accent, 0.5),
      color: '#e8f4ef',
      lineWidth: 1.1 * s,
      reducedMotion: true,
    });
    sketchLine(ctx, p.x + ox, p.y + 1 * s, p.x + ox, p.y + 8 * s, {
      color: accent,
      lineWidth: 1.8 * s,
      reducedMotion: true,
    });
  }
  const ph = reduced ? 0.5 : (now * 0.9) % 1;
  dot(ctx, p.x - 5 * s, p.y + lerp(1, 8, ph) * s, 1.4 * s, '#ffffff');
}

function drawCondenserTopDown(ctx, b, p, s, seed, now, reduced) {
  const accent = '#8fd8ff';
  drawGlow(ctx, accent, p.x, p.y, 13 * s, 0.24);
  // 俯视螺旋冷凝盘管
  sketchCircle(ctx, p.x, p.y, 12 * s, {
    fill: '#172636',
    color: '#cde7f7',
    lineWidth: 1.3 * s,
    seed,
    reducedMotion: true,
  });
  ctx.save();
  ctx.strokeStyle = accent;
  ctx.lineWidth = Math.max(1.1, 1.5 * s);
  ctx.beginPath();
  const turns = 2.4;
  const steps = 28;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const ang = t * turns * TAU + (reduced ? 0 : now * 0.6);
    const rr = t * 9.5 * s;
    const vx = p.x + Math.cos(ang) * rr;
    const vy = p.y + Math.sin(ang) * rr;
    if (i === 0) ctx.moveTo(vx, vy);
    else ctx.lineTo(vx, vy);
  }
  ctx.stroke();
  ctx.restore();
  dot(ctx, p.x, p.y, 2.2 * s, '#e8f7ff');
}

function drawVentTopDown(ctx, b, p, s, seed, now, reduced) {
  const accent = '#9ee7d8';
  // 通风柜栅格与旋转风扇叶
  sketchCircle(ctx, p.x, p.y, 12.5 * s, {
    fill: '#182725',
    color: '#d2eae4',
    lineWidth: 1.4 * s,
    seed,
    reducedMotion: true,
  });
  const rot = reduced ? 0.3 : now * 4.2;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(rot);
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI * 0.5);
    sketchPoly(ctx, [
      { x: 0, y: 0 },
      { x: 9.5 * s, y: -2.6 * s },
      { x: 9.5 * s, y: 2.2 * s },
    ], {
      fill: rgba(accent, 0.6),
      color: '#e6f7f3',
      lineWidth: 0.9 * s,
      reducedMotion: true,
    });
  }
  ctx.restore();
  sketchCircle(ctx, p.x, p.y, 3 * s, { fill: '#273836', color: '#e6f7f3', lineWidth: 1 * s, reducedMotion: true });
}

function drawCatalystTopDown(ctx, b, p, s, seed, now, reduced) {
  const accent = '#ffb45e';
  drawGlow(ctx, accent, p.x, p.y, 13 * s, 0.25);
  // 加热搅拌台圆形热板 + 三角烧瓶
  sketchCircle(ctx, p.x, p.y, 11.5 * s, {
    fill: '#2b1e16',
    color: '#efd8bc',
    lineWidth: 1.3 * s,
    seed,
    reducedMotion: true,
  });
  const tri = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU - Math.PI * 0.5 + (reduced ? 0 : Math.sin(now * 2) * 0.06);
    tri.push({ x: p.x + Math.cos(a) * 8.5 * s, y: p.y + Math.sin(a) * 8.5 * s });
  }
  sketchPoly(ctx, tri, {
    fill: rgba(accent, 0.45),
    color: '#ffeed4',
    lineWidth: 1.2 * s,
    reducedMotion: true,
  });
  dot(ctx, p.x, p.y, 2.4 * s, '#fff0d6');
}

function drawNeutralizerTopDown(ctx, b, p, s, seed, now, reduced) {
  const accent = '#c7e8a8';
  // 下沉碱液中和池
  sketchRect(ctx, p.x - 12.5 * s, p.y - 12.5 * s, 25 * s, 25 * s, {
    fill: '#1b281a',
    color: '#d8e8c8',
    lineWidth: 1.4 * s,
    seed,
    amp: 0.7,
    reducedMotion: true,
  });
  const ripple = reduced ? 0.5 : (now * 0.7) % 1;
  ctx.save();
  ctx.fillStyle = rgba(accent, 0.28);
  blobPath(ctx, p.x, p.y, 9 * s, 8.5 * s, seed, reduced ? 0 : now * 1.1, 0.08, 12);
  ctx.fill();
  ctx.restore();
  sketchCircle(ctx, p.x, p.y, (3 + ripple * 6.5) * s, {
    color: rgba(accent, 1 - ripple * 0.75),
    lineWidth: 1.1 * s,
    reducedMotion: true,
  });
}

function drawAcceleratorTopDown(ctx, b, p, s, seed, now, reduced) {
  const accent = '#ffe27a';
  drawGlow(ctx, accent, p.x, p.y, 13 * s, 0.25);
  // 双铜环电磁线圈
  for (const ox of [-6.5 * s, 6.5 * s]) {
    sketchCircle(ctx, p.x + ox, p.y, 6 * s, {
      fill: '#2e2618',
      color: '#f2dfb0',
      lineWidth: 1.3 * s,
      seed: seed + Math.round(ox),
      reducedMotion: true,
    });
    dot(ctx, p.x + ox, p.y, 2 * s, accent);
  }
  if ((b.level || 1) >= 2) {
    ctx.save();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.2 * s;
    const boltSeed = reduced ? seed : seed + Math.floor(now * 10);
    boltPath(ctx, p.x - 6.5 * s, p.y, p.x + 6.5 * s, p.y, boltSeed, 5, 4 * s);
    ctx.stroke();
    ctx.restore();
  } else {
    sketchLine(ctx, p.x - 4 * s, p.y, p.x + 4 * s, p.y, { color: accent, lineWidth: 1.4 * s, reducedMotion: true });
  }
}

function drawAtmTopDown(ctx, b, p, s, seed, now, reduced) {
  const accent = '#c7a8ff';
  // 梦能取款机：俯视主机壳 + 紫晶计数槽
  sketchRect(ctx, p.x - 11 * s, p.y - 11 * s, 22 * s, 22 * s, {
    fill: '#221b2d',
    color: '#e0d4f0',
    lineWidth: 1.3 * s,
    seed,
    reducedMotion: true,
  });
  sketchRect(ctx, p.x - 7 * s, p.y - 6 * s, 14 * s, 6.5 * s, {
    fill: rgba(accent, 0.38),
    color: accent,
    lineWidth: 1 * s,
    reducedMotion: true,
  });
  // 投币/出梦能槽
  sketchLine(ctx, p.x - 5 * s, p.y + 5.5 * s, p.x + 5 * s, p.y + 5.5 * s, {
    color: '#ffc75a',
    lineWidth: Math.max(1.5, 2.2 * s),
    reducedMotion: true,
  });
  if (!reduced && Math.sin(now * 3 + (seed % 5)) > 0.3) {
    dot(ctx, p.x + 4.5 * s, p.y - 2.8 * s, 1.4 * s, '#ffffff');
  }
}

function drawDreamMineTopDown(ctx, b, p, s, seed, now, reduced) {
  const accent = '#f6c453';
  drawGlow(ctx, accent, p.x, p.y, 15 * s, 0.28);
  const shardPts = [
    { x: p.x, y: p.y - 13 * s },
    { x: p.x + 11 * s, y: p.y - 3 * s },
    { x: p.x + 7 * s, y: p.y + 11 * s },
    { x: p.x - 8 * s, y: p.y + 10 * s },
    { x: p.x - 11 * s, y: p.y - 4 * s },
  ];
  sketchPoly(ctx, shardPts, {
    fill: '#2b2416',
    color: '#f2dfb2',
    lineWidth: 1.3 * s,
    seed,
    reducedMotion: true,
  });
  sketchCircle(ctx, p.x, p.y, 5.2 * s, {
    fill: rgba(accent, 0.72),
    color: '#fff4cf',
    lineWidth: 1.1 * s,
    reducedMotion: true,
  });
  if (!reduced) {
    const pulseA = 0.5 + 0.5 * Math.sin(now * 3.8 + (seed % 7));
    dot(ctx, p.x, p.y, (2 + pulseA * 1.1) * s, '#fff7d6');
  }
}

function drawRepairBotTopDown(ctx, b, p, s, seed, now, reduced) {
  const accent = '#72e3a8';
  drawGlow(ctx, accent, p.x, p.y, 13 * s, 0.22);
  sketchRect(ctx, p.x - 10 * s, p.y - 8 * s, 20 * s, 16 * s, {
    fill: '#182b24',
    color: '#d9ede3',
    lineWidth: 1.3 * s,
    seed,
    reducedMotion: true,
  });
  sketchLine(ctx, p.x - 4.5 * s, p.y, p.x + 4.5 * s, p.y, {
    color: accent,
    lineWidth: 2 * s,
    reducedMotion: true,
  });
  sketchLine(ctx, p.x, p.y - 4.5 * s, p.x, p.y + 4.5 * s, {
    color: accent,
    lineWidth: 2 * s,
    reducedMotion: true,
  });
  const orbitA = reduced ? 0.8 : now * 2.2 + (seed % 5);
  dot(ctx, p.x + Math.cos(orbitA) * 9 * s, p.y + Math.sin(orbitA) * 7 * s, 1.8 * s, '#c8ffe0');
}

function drawThornsTopDown(ctx, b, p, s, seed, now, reduced) {
  const accent = '#f2845c';
  drawGlow(ctx, accent, p.x, p.y, 13 * s, 0.22);
  sketchCircle(ctx, p.x, p.y, 11.5 * s, {
    fill: '#2a1b18',
    color: accent,
    lineWidth: 1.2 * s,
    dash: [3 * s, 2 * s],
    reducedMotion: true,
  });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + (reduced ? 0 : Math.sin(now * 1.5) * 0.05);
    sketchLine(
      ctx,
      p.x + Math.cos(a) * 4 * s,
      p.y + Math.sin(a) * 4 * s,
      p.x + Math.cos(a) * 13 * s,
      p.y + Math.sin(a) * 13 * s,
      { color: '#f3d6c8', lineWidth: 1.4 * s, doublePass: false, reducedMotion: true },
    );
  }
  dot(ctx, p.x, p.y, 3 * s, accent);
}

function drawEmpTopDown(ctx, b, p, s, seed, now, reduced) {
  const accent = '#7eb6ff';
  drawGlow(ctx, accent, p.x, p.y, 16 * s, 0.28);
  sketchCircle(ctx, p.x, p.y, 12 * s, {
    fill: '#172133',
    color: '#d8e6ff',
    lineWidth: 1.3 * s,
    seed,
    reducedMotion: true,
  });
  const wave = reduced ? 0.5 : (now * 0.85 + (seed % 3)) % 1;
  sketchCircle(ctx, p.x, p.y, (4 + wave * 7.5) * s, {
    color: rgba(accent, 1 - wave * 0.7),
    lineWidth: 1.2 * s,
    doublePass: false,
    reducedMotion: true,
  });
  dot(ctx, p.x, p.y, 2.6 * s, '#e8f3ff');
}

function drawPrismTopDown(ctx, b, p, s, seed, now, reduced) {
  const accent = '#d8b4fe';
  drawGlow(ctx, accent, p.x, p.y, 14 * s, 0.26);
  const rot = reduced ? 0.2 : now * 0.45;
  const pts = [];
  for (let i = 0; i < 4; i++) {
    const a = rot + (i * TAU) / 4;
    pts.push({ x: p.x + Math.cos(a) * 12 * s, y: p.y + Math.sin(a) * 12 * s });
  }
  sketchPoly(ctx, pts, {
    fill: 'rgba(54, 34, 78, 0.86)',
    color: '#f3e7ff',
    lineWidth: 1.4 * s,
    seed,
    reducedMotion: true,
  });
  sketchLine(ctx, pts[0].x, pts[0].y, pts[2].x, pts[2].y, { color: accent, lineWidth: 1 * s, reducedMotion: true });
  sketchLine(ctx, pts[1].x, pts[1].y, pts[3].x, pts[3].y, { color: accent, lineWidth: 1 * s, reducedMotion: true });
  dot(ctx, p.x, p.y, 2.5 * s, '#ffffff');
}

function drawBlindBoxTopDown(ctx, b, p, s, seed, now, reduced) {
  const accent = '#ff9af2';
  const jx = reduced ? 0 : Math.sin(now * 28 + seed) * 1.4 * s;
  const jy = reduced ? 0 : Math.cos(now * 22 + seed) * 1.1 * s;
  drawGlow(ctx, accent, p.x, p.y, 18 * s, 0.36);
  sketchRect(ctx, p.x - 10 * s + jx, p.y - 10 * s + jy, 20 * s, 20 * s, {
    fill: '#2e1a36',
    color: accent,
    lineWidth: 1.5 * s,
    seed,
    reducedMotion: reduced,
  });
  sketchLine(ctx, p.x - 10 * s + jx, p.y + jy, p.x + 10 * s + jx, p.y + jy, { color: '#ffd86b', lineWidth: 1.4 * s, reducedMotion: true });
  sketchLine(ctx, p.x + jx, p.y - 10 * s + jy, p.x + jx, p.y + 10 * s + jy, { color: '#ffd86b', lineWidth: 1.4 * s, reducedMotion: true });
  drawText(ctx, '?', p.x + jx, p.y + jy + 0.5, { size: 12 * s, color: '#ffffff', weight: 800 });
}

function drawSpecialTowerTopDown(ctx, b, env, room, p, s, seed, now, reduced, accent, ownerDead) {
  const angle = resolveAimAngle(env, getView(env), room, b, p, 4.8, ownerDead);
  drawGlow(ctx, accent, p.x, p.y, 15 * s, 0.28);
  sketchCircle(ctx, p.x, p.y, 11 * s, { fill: '#221c24', color: accent, lineWidth: 1.5 * s, seed, reducedMotion: true });
  const tx = p.x + Math.cos(angle) * 15 * s;
  const ty = p.y + Math.sin(angle) * 15 * s;
  sketchLine(ctx, p.x, p.y, tx, ty, { color: accent, lineWidth: (b.type === 'leaky_thermos' ? 2 : 3.2) * s, reducedMotion: true });
  dot(ctx, tx, ty, (b.type === 'leaky_thermos' ? 1.8 : 2.8) * s, '#fff4dc');
  if (b.type === 'leaky_thermos') {
    sketchCircle(ctx, p.x + 4 * s, p.y + 5 * s, 4 * s, { fill: 'rgba(110,165,210,0.35)', color: '#78b8dd', lineWidth: 0.9 * s, reducedMotion: true });
  }
}

function drawSpecialFacilityTopDown(ctx, b, p, s, seed, now, reduced, accent, spec) {
  if (spec?.rarity === 'N') {
    sketchRect(ctx, p.x - 10 * s, p.y - 8 * s, 20 * s, 16 * s, { fill: '#23201e', color: accent, lineWidth: 1.2 * s, seed, reducedMotion: true });
    sketchLine(ctx, p.x - 7 * s, p.y - 5 * s, p.x + 7 * s, p.y + 5 * s, { color: '#6b675e', lineWidth: 1.2 * s, reducedMotion: true });
    sketchLine(ctx, p.x + 7 * s, p.y - 5 * s, p.x - 7 * s, p.y + 5 * s, { color: '#6b675e', lineWidth: 1.2 * s, reducedMotion: true });
    return;
  }
  const rot = reduced ? 0 : now * 0.7;
  const ringPts = [];
  const sides = spec?.rarity === 'SSR' ? 6 : 4;
  for (let i = 0; i < sides; i += 1) {
    const a = rot + (i * TAU) / sides;
    ringPts.push({ x: p.x + Math.cos(a) * 12 * s, y: p.y + Math.sin(a) * 12 * s });
  }
  sketchPoly(ctx, ringPts, { fill: '#192231', color: accent, lineWidth: 1.5 * s, seed, reducedMotion: true });
  sketchCircle(ctx, p.x, p.y, 5.5 * s, { fill: rgba(accent, 0.35), color: '#ffffff', lineWidth: 1.1 * s, reducedMotion: true });
}

// ---------------- 紧凑徽标与等级角标 ----------------

function drawCornerLevel(ctx, rightX, bottomY, text, color, s) {
  const size = Math.max(8, 8.2 * s);
  ctx.save();
  ctx.font = `700 ${size}px ${FONT_SANS}`;
  const maxW = 30 * s;
  const w = Math.min(maxW, Math.max(11 * s, ctx.measureText(text).width + 4.5 * s));
  const h = Math.max(9.5, 10.5 * s);
  const cx = rightX - w * 0.5;
  const cy = bottomY - h * 0.5;
  roundRect(ctx, rightX - w, bottomY - h, w, h, 2.5 * s, 'rgba(11,14,20,0.92)');
  ctx.strokeStyle = rgba(color, 0.75);
  ctx.lineWidth = Math.max(0.8, 0.9 * s);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f3e7cf';
  ctx.fillText(text, cx, cy + 0.5, Math.max(8, w - 3 * s));
  ctx.restore();
}

function drawCompactBadge(ctx, x, y, text, color, s) {
  const size = clamp(10.5 * s, 9, 13);
  ctx.save();
  ctx.font = `700 ${size}px ${FONT_SANS}`;
  const tw = ctx.measureText(text).width;
  const w = tw + 11 * s;
  const h = 16 * s;
  roundRect(ctx, x - w * 0.5, y - h * 0.5, w, h, 4 * s, 'rgba(10,13,18,0.88)');
  ctx.strokeStyle = rgba(color, 0.72);
  ctx.lineWidth = Math.max(0.9, 1 * s);
  ctx.stroke();
  drawText(ctx, text, x, y + 0.5, { size, color, weight: 700 });
  ctx.restore();
}

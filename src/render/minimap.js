// 2D 惊悚手绘线稿风交互小地图：
// 独立于 paint.js，仅使用标准 Canvas 2D API 与 util.js/layout.js/content 绘制。
// 只读 env.state，绝不修改任何模拟字段；严格遵守 reducedMotion。

import { FLOORPLAN, ROOMS, getRoomFloorMeta } from '../content/index.js';
import { clamp, hash01, pulse, rgba } from './util.js';
import { FLOOR_BOUNDS, worldToMinimapPoint } from './layout.js';

const FONT_MINI =
  '"PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Microsoft YaHei", system-ui, sans-serif';

const DEFAULT_CORRIDOR_RECTS = [
  { x: 1, y: 8, w: 66, h: 2 },
  { x: 1, y: 17, w: 66, h: 2 },
  { x: 1, y: 27, w: 66, h: 2 },
  { x: 1, y: 36, w: 66, h: 2 },
];

function traceSketchLine(ctx, x1, y1, x2, y2, seed, amp, reducedMotion, now) {
  const tick = reducedMotion ? 0 : Math.floor((now || 0) * 6);
  const steps = Math.max(2, Math.min(6, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 28)));
  ctx.moveTo(x1, y1);
  for (let i = 1; i < steps; i += 1) {
    const t = i / steps;
    const jx = (hash01(seed, tick, i, 11) - 0.5) * 2 * amp;
    const jy = (hash01(seed, tick, i, 29) - 0.5) * 2 * amp;
    ctx.lineTo(x1 + (x2 - x1) * t + jx, y1 + (y2 - y1) * t + jy);
  }
  ctx.lineTo(x2, y2);
}

function strokeSketchRect(ctx, x, y, w, h, seed, amp, reducedMotion, now) {
  ctx.beginPath();
  traceSketchLine(ctx, x, y, x + w, y, seed + 1, amp, reducedMotion, now);
  traceSketchLine(ctx, x + w, y, x + w, y + h, seed + 2, amp, reducedMotion, now);
  traceSketchLine(ctx, x + w, y + h, x, y + h, seed + 3, amp, reducedMotion, now);
  traceSketchLine(ctx, x, y + h, x, y, seed + 4, amp, reducedMotion, now);
  ctx.stroke();
}

function mapWorldRect(rect, wx0, wy0, wx1, wy1) {
  const tl = worldToMinimapPoint(rect, wx0, wy0);
  const br = worldToMinimapPoint(rect, wx1, wy1);
  return {
    x: tl.x,
    y: tl.y,
    w: Math.max(1, br.x - tl.x),
    h: Math.max(1, br.y - tl.y),
  };
}

function findRoommateColor(state, ownerId) {
  const mates = state?.roommates;
  if (!Array.isArray(mates)) return '#63e0c2';
  const found = mates.find((rm) => rm && rm.id === ownerId);
  return found?.color || '#63e0c2';
}

export function drawMinimap(ctx, env) {
  const view = env?.view;
  const rect = view?.minimapRect;
  if (!ctx || !rect || rect.w <= 0 || rect.h <= 0) return;

  const state = env?.state;
  const now = Number(env?.now) || 0;
  const reducedMotion = Boolean(env?.reducedMotion ?? state?.settings?.reducedMotion);
  const mapX = Number.isFinite(rect.mapX) ? rect.mapX : rect.x + (rect.pad || 8);
  const mapY = Number.isFinite(rect.mapY) ? rect.mapY : rect.y + (rect.pad || 8) + (rect.headerH || 16);
  const mapW = Math.max(12, Number.isFinite(rect.mapW) ? rect.mapW : rect.w - (rect.pad || 8) * 2);
  const mapH = Math.max(8, Number.isFinite(rect.mapH) ? rect.mapH : rect.h - (rect.pad || 8) * 2 - (rect.headerH || 16));

  ctx.save();

  // 1. 暗色实验图纸底框 + 墨线双边
  ctx.fillStyle = 'rgba(10, 12, 16, 0.88)';
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

  ctx.fillStyle = 'rgba(19, 23, 30, 0.72)';
  ctx.fillRect(mapX, mapY, mapW, mapH);

  ctx.strokeStyle = 'rgba(207, 195, 168, 0.42)';
  ctx.lineWidth = 1;
  strokeSketchRect(ctx, rect.x + 0.5, rect.y + 0.5, rect.w - 1, rect.h - 1, 101, 0.55, reducedMotion, now);

  ctx.strokeStyle = 'rgba(62, 74, 90, 0.55)';
  ctx.lineWidth = 0.8;
  strokeSketchRect(ctx, mapX, mapY, mapW, mapH, 202, 0.35, reducedMotion, now);

  // 2. “楼层平面”小标题与缩放读数
  const pad = rect.pad || 8;
  const headerH = rect.headerH || 16;
  const titleSize = rect.w < 160 ? 10 : 11;
  ctx.font = `600 ${titleSize}px ${FONT_MINI}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#e7dcc5';
  ctx.fillText('楼层平面', rect.x + pad, rect.y + pad + headerH * 0.48);

  if (rect.w >= 165) {
    const zoomPct = `${Math.round((view.zoom || 1) * 100)}%`;
    ctx.font = `500 10px ${FONT_MINI}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(207, 195, 168, 0.72)';
    ctx.fillText(zoomPct, rect.x + rect.w - pad, rect.y + pad + headerH * 0.48);
  }

  // 3. 裁剪至楼层绘制区
  ctx.save();
  ctx.beginPath();
  ctx.rect(mapX, mapY, mapW, mapH);
  ctx.clip();

  // 微弱图纸网格线
  ctx.strokeStyle = 'rgba(207, 195, 168, 0.06)';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  for (let gx = 6; gx < FLOOR_BOUNDS.width; gx += 6) {
    const p = worldToMinimapPoint(rect, gx - 0.5, FLOOR_BOUNDS.minY);
    ctx.moveTo(p.x, mapY);
    ctx.lineTo(p.x, mapY + mapH);
  }
  for (let gy = 6; gy < FLOOR_BOUNDS.height; gy += 6) {
    const p = worldToMinimapPoint(rect, FLOOR_BOUNDS.minX, gy - 0.5);
    ctx.moveTo(mapX, p.y);
    ctx.lineTo(mapX + mapW, p.y);
  }
  ctx.stroke();

  // 4. 四翼多环走廊与立管通道轮廓
  const corridorRects = FLOORPLAN.corridorRects || DEFAULT_CORRIDOR_RECTS;
  ctx.fillStyle = 'rgba(54, 65, 80, 0.52)';
  for (const seg of corridorRects) {
    const r = mapWorldRect(rect, seg.x - 0.5, seg.y - 0.5, seg.x + seg.w - 0.5, seg.y + seg.h - 0.5);
    ctx.fillRect(r.x, r.y, r.w, r.h);
  }
  const outerCorridor = mapWorldRect(rect, 0.5, 0.5, FLOOR_BOUNDS.width - 1.5, FLOOR_BOUNDS.height - 1.5);
  ctx.strokeStyle = 'rgba(182, 174, 158, 0.2)';
  ctx.lineWidth = 0.8;
  ctx.strokeRect(outerCorridor.x, outerCorridor.y, outerCorridor.w, outerCorridor.h);

  // 5. 中央楼梯间与东西南北 4 处回血点
  const st = FLOORPLAN.stairs;
  const stRect = mapWorldRect(rect, st.x - 0.5, st.y - 0.5, st.x + st.w - 0.5, st.y + st.h - 0.5);
  ctx.fillStyle = 'rgba(14, 17, 23, 0.9)';
  ctx.fillRect(stRect.x, stRect.y, stRect.w, stRect.h);
  ctx.strokeStyle = 'rgba(207, 195, 168, 0.45)';
  ctx.lineWidth = 0.9;
  strokeSketchRect(ctx, stRect.x, stRect.y, stRect.w, stRect.h, 303, 0.35, reducedMotion, now);
  ctx.beginPath();
  for (let i = 1; i <= 4; i += 1) {
    const sx = stRect.x + (stRect.w * i) / 5;
    ctx.moveTo(sx, stRect.y + 1);
    ctx.lineTo(sx, stRect.y + stRect.h - 1);
  }
  ctx.stroke();

  for (const node of FLOORPLAN.healNodes || []) {
    const hRect = mapWorldRect(rect, node.x - 0.5, node.y - 0.5, node.x + node.w - 0.5, node.y + node.h - 0.5);
    ctx.fillStyle = 'rgba(196, 44, 58, 0.48)';
    ctx.fillRect(hRect.x, hRect.y, hRect.w, hRect.h);
    ctx.strokeStyle = 'rgba(255, 118, 126, 0.88)';
    ctx.lineWidth = 0.9;
    ctx.strokeRect(hRect.x, hRect.y, hRect.w, hRect.h);
  }

  // 6. 二十间宿舍房间色块与编号（301–320，外室先绘、嵌套内室后绘，镂空缺角不遮盖夹道与内室）
  const roomStates = state?.rooms || {};
  const playerRoomId = state?.player?.roomId || null;
  const orderedRooms = [...ROOMS].sort((a, b) => {
    const aInner = a.nestedKind === 'alcove_inner' || a.nestedKind === 'door_inner' ? 1 : 0;
    const bInner = b.nestedKind === 'alcove_inner' || b.nestedKind === 'door_inner' ? 1 : 0;
    return aInner - bInner;
  });

  for (let i = 0; i < orderedRooms.length; i += 1) {
    const room = orderedRooms[i];
    const rs = roomStates[room.id];
    const rBox = mapWorldRect(
      rect,
      room.origin.x - 0.5,
      room.origin.y - 0.5,
      room.origin.x + room.w - 0.5,
      room.origin.y + room.h - 0.5,
    );

    const isBreached = Boolean(rs?.breached);
    const isPlayerOwned = rs?.ownerType === 'player' || (state?.player?.inBed && playerRoomId === room.id);
    const isRoommateOwned = !isPlayerOwned && rs?.ownerType === 'roommate';
    const isNestedOuter = room.nestedKind === 'alcove_outer' || room.nestedKind === 'door_outer';

    let fill = 'rgba(116, 130, 148, 0.16)';
    let stroke = 'rgba(207, 195, 168, 0.42)';
    let textColor = 'rgba(231, 220, 197, 0.72)';

    if (isBreached) {
      fill = 'rgba(168, 42, 42, 0.32)';
      stroke = '#ff5a52';
      textColor = '#ffb4ae';
    } else if (isPlayerOwned) {
      fill = 'rgba(255, 199, 90, 0.26)';
      stroke = '#ffc75a';
      textColor = '#fff1cb';
    } else if (isRoommateOwned) {
      const mateColor = findRoommateColor(state, rs?.ownerId);
      fill = rgba(mateColor, 0.22);
      stroke = rgba(mateColor, 0.78);
      textColor = '#e8e2d2';
    }

    if (isNestedOuter) {
      // 嵌套外室逐格绘制非镂空区，避免盖住中间公共夹道与内室
      const cutoutSet = new Set((room.cutouts || []).map((p) => `${p.x},${p.y}`));
      ctx.fillStyle = fill;
      for (let ly = 0; ly < room.h; ly += 1) {
        for (let lx = 0; lx < room.w; lx += 1) {
          if (cutoutSet.has(`${lx},${ly}`)) continue;
          const cellBox = mapWorldRect(
            rect,
            room.origin.x + lx - 0.5,
            room.origin.y + ly - 0.5,
            room.origin.x + lx + 0.5,
            room.origin.y + ly + 0.5,
          );
          ctx.fillRect(cellBox.x, cellBox.y, cellBox.w + 0.3, cellBox.h + 0.3);
        }
      }
      ctx.strokeStyle = stroke;
      ctx.lineWidth = isPlayerOwned || isBreached ? 1.2 : 0.85;
      strokeSketchRect(ctx, rBox.x, rBox.y, rBox.w, rBox.h, 400 + i * 17, 0.35, reducedMotion, now);
    } else {
      ctx.fillStyle = fill;
      ctx.fillRect(rBox.x, rBox.y, rBox.w, rBox.h);

      ctx.strokeStyle = stroke;
      ctx.lineWidth = isPlayerOwned || isBreached ? 1.25 : 0.9;
      strokeSketchRect(ctx, rBox.x, rBox.y, rBox.w, rBox.h, 400 + i * 17, 0.4, reducedMotion, now);
    }

    if (isBreached && !isNestedOuter) {
      ctx.strokeStyle = 'rgba(255, 90, 82, 0.78)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(rBox.x + 2, rBox.y + 2);
      ctx.lineTo(rBox.x + rBox.w - 2, rBox.y + rBox.h - 2);
      ctx.stroke();
    }

    // 门位刻度
    const meta = getRoomFloorMeta(room.id);
    if (meta?.doorWallWorld) {
      const dp = worldToMinimapPoint(rect, meta.doorWallWorld.x, meta.doorWallWorld.y);
      ctx.fillStyle = isBreached ? '#ff5a52' : rs?.locked ? stroke : 'rgba(243, 231, 207, 0.8)';
      ctx.fillRect(dp.x - 1.5, dp.y - 1.5, 3, 3);
    }

    // 房间号 301–320：仅宽屏小地图绘制（避免窄屏拥挤），嵌套外室标注在靠近门口一侧，避免与居中内室房号重叠
    if (rect.w >= 165 && rBox.w >= 10 && rBox.h >= 8) {
      const numSize = rBox.w < 20 ? 6.8 : (rBox.w < 26 ? 7.5 : 8.5);
      ctx.font = `600 ${numSize}px ${FONT_MINI}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = textColor;
      const labelPos = isNestedOuter && meta?.doorInsideWorld
        ? worldToMinimapPoint(rect, meta.doorInsideWorld.x, meta.doorInsideWorld.y)
        : { x: rBox.x + rBox.w * 0.5, y: rBox.y + rBox.h * 0.5 + 0.5 };
      ctx.fillText(room.number, labelPos.x, labelPos.y, Math.max(9, rBox.w - 2));
    }
  }

  // 7. 室友标记
  if (Array.isArray(state?.roommates)) {
    for (const rm of state.roommates) {
      if (!rm || rm.alive === false || !rm.pos) continue;
      const mp = worldToMinimapPoint(rect, rm.pos.x, rm.pos.y);
      ctx.beginPath();
      ctx.arc(mp.x, mp.y, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = rm.color || '#63e0c2';
      ctx.fill();
      ctx.strokeStyle = '#090b0f';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
  }

  // 8. 梦魇位置（暗红脉动标记，reducedMotion 下静止）
  if (Array.isArray(state?.activeNightmares)) {
    const wave = reducedMotion ? 0.65 : pulse(now, 1.8);
    for (const nm of state.activeNightmares) {
      if (!nm || nm.state === 'dead' || (nm.hp !== undefined && nm.hp <= 0) || !nm.pos) continue;
      const np = worldToMinimapPoint(rect, nm.pos.x, nm.pos.y);
      const ringR = 3.2 + wave * 2.2;
      ctx.beginPath();
      ctx.arc(np.x, np.y, ringR, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 71, 71, ${(0.38 + wave * 0.42).toFixed(3)})`;
      ctx.lineWidth = 1.1;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(np.x, np.y, 2.3, 0, Math.PI * 2);
      ctx.fillStyle = '#e63946';
      ctx.fill();
      ctx.strokeStyle = '#24070a';
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }
  }

  // 9. 玩家标记（高亮十字与光点）
  if (state?.player?.pos) {
    const pp = worldToMinimapPoint(rect, state.player.pos.x, state.player.pos.y);
    ctx.strokeStyle = '#fff5d6';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(pp.x - 4, pp.y);
    ctx.lineTo(pp.x + 4, pp.y);
    ctx.moveTo(pp.x, pp.y - 4);
    ctx.lineTo(pp.x, pp.y + 4);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(pp.x, pp.y, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffc75a';
    ctx.fill();
    ctx.strokeStyle = '#12100b';
    ctx.lineWidth = 0.9;
    ctx.stroke();
  }

  // 10. 当前视口框（view.viewportWorld 映射到小地图的细亮线框）
  if (view.viewportWorld) {
    const vp = view.viewportWorld;
    const vx0 = clamp(vp.minX, FLOOR_BOUNDS.minX, FLOOR_BOUNDS.maxX);
    const vy0 = clamp(vp.minY, FLOOR_BOUNDS.minY, FLOOR_BOUNDS.maxY);
    const vx1 = clamp(vp.maxX, FLOOR_BOUNDS.minX, FLOOR_BOUNDS.maxX);
    const vy1 = clamp(vp.maxY, FLOOR_BOUNDS.minY, FLOOR_BOUNDS.maxY);
    const vpBox = mapWorldRect(rect, vx0, vy0, vx1, vy1);
    ctx.strokeStyle = 'rgba(243, 231, 207, 0.9)';
    ctx.lineWidth = 1.15;
    ctx.strokeRect(vpBox.x, vpBox.y, vpBox.w, vpBox.h);
  }

  ctx.restore();
  ctx.restore();
}

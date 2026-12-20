// 68×46 连通楼层平面图静态离屏层与动态房门/床位/走廊渲染（2D 俯视惊悚手绘线稿风）。
// 只读 state，绝不修改 state 任何字段；严格遵守 reducedMotion。

import {
  TAU, clamp, hash01, hashString, rngFrom, rgba, smoothNoise,
} from './util.js';
import { worldToScreen } from './layout.js';
import { CONFIG, ROOMS, FLOORPLAN, TILE_TYPES, isNearRoomBed } from '../content/index.js';
import {
  makeCanvas, getGrainTile, drawGlow, drawSoftShadow, drawText, drawTag,
  sketchLine, sketchRect, sketchCircle, sketchHatchRect, lightPool,
  crackLine, stainShape, inkSplat, cobweb, blobPath, gearPath, dot,
  FONT_SANS, FONT_SERIF,
} from './paint.js';
import { INK, CORRIDOR, getRoomTheme } from './themes.js';

export const STATIC_TILE_PX = 48;

const DEFAULT_CORRIDOR_LIGHTS = [
  { x: 14, y: 8.5, seed: 11 },
  { x: 52, y: 8.5, seed: 23 },
  { x: 14, y: 36.5, seed: 37 },
  { x: 52, y: 36.5, seed: 43 },
  { x: 3.5, y: 22.5, seed: 59 },
  { x: 63.5, y: 22.5, seed: 71 },
];

function isWallLike(tile) {
  return !tile || tile.type === TILE_TYPES.WALL || tile.type === TILE_TYPES.VOID;
}

function drawBlueprintBackdrop(ctx, worldW, worldH, tilePx) {
  const w = worldW * tilePx;
  const h = worldH * tilePx;

  ctx.fillStyle = '#0e0d0c';
  ctx.fillRect(0, 0, w, h);

  const grain = getGrainTile(29, 128);
  if (grain) {
    const pattern = ctx.createPattern(grain, 'repeat');
    if (pattern) {
      ctx.save();
      ctx.globalAlpha = 0.08;
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
  }

  // 微弱实验室坐标网格与 4 格主刻度线
  ctx.save();
  for (let gx = 0; gx <= worldW; gx += 1) {
    const x = gx * tilePx;
    ctx.strokeStyle = gx % 4 === 0 ? 'rgba(235, 226, 204, 0.065)' : 'rgba(235, 226, 204, 0.025)';
    ctx.lineWidth = gx % 4 === 0 ? 1 : 0.6;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let gy = 0; gy <= worldH; gy += 1) {
    const y = gy * tilePx;
    ctx.strokeStyle = gy % 4 === 0 ? 'rgba(235, 226, 204, 0.065)' : 'rgba(235, 226, 204, 0.025)';
    ctx.lineWidth = gy % 4 === 0 ? 1 : 0.6;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // 外缘图纸刻度与编号
  for (let gx = 0; gx < worldW; gx += 4) {
    const x = (gx + 0.5) * tilePx;
    drawText(ctx, String(gx).padStart(2, '0'), x, tilePx * 0.32, {
      size: 9,
      color: 'rgba(184, 173, 150, 0.28)',
      weight: 600,
    });
  }
  for (let gy = 0; gy < worldH; gy += 4) {
    const y = (gy + 0.5) * tilePx;
    drawText(ctx, String(gy).padStart(2, '0'), tilePx * 0.32, y, {
      size: 9,
      color: 'rgba(184, 173, 150, 0.28)',
      weight: 600,
    });
  }
  ctx.restore();
}

function drawCorridorTile(ctx, gx, gy, tilePx, grid) {
  const x = gx * tilePx;
  const y = gy * tilePx;
  const checker = (gx + gy) % 2 === 0;
  const toneShift = hash01(gx, gy, 19);

  ctx.fillStyle = checker ? CORRIDOR.floor : CORRIDOR.floorDark;
  ctx.fillRect(x, y, tilePx, tilePx);
  if (toneShift > 0.72) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.018)';
    ctx.fillRect(x + 2, y + 2, tilePx - 4, tilePx - 4);
  }

  // 旧地砖接缝
  ctx.strokeStyle = 'rgba(9, 10, 12, 0.65)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, tilePx - 1, tilePx - 1);

  // 墙根阴影排线
  const northWall = isWallLike(grid[gy - 1]?.[gx]);
  const southWall = isWallLike(grid[gy + 1]?.[gx]);
  const westWall = isWallLike(grid[gy]?.[gx - 1]);
  const eastWall = isWallLike(grid[gy]?.[gx + 1]);
  const shadowColor = 'rgba(235, 226, 204, 0.075)';
  if (northWall) {
    sketchHatchRect(ctx, x, y, tilePx, tilePx * 0.22, {
      color: shadowColor, spacing: 5.5, lineWidth: 0.7, seed: gx * 13 + gy,
    });
  }
  if (southWall) {
    sketchHatchRect(ctx, x, y + tilePx * 0.78, tilePx, tilePx * 0.22, {
      color: shadowColor, spacing: 5.5, lineWidth: 0.7, seed: gx * 17 + gy,
    });
  }
  if (westWall) {
    sketchHatchRect(ctx, x, y, tilePx * 0.22, tilePx, {
      color: shadowColor, spacing: 5.5, lineWidth: 0.7, seed: gx * 23 + gy,
    });
  }
  if (eastWall) {
    sketchHatchRect(ctx, x + tilePx * 0.78, y, tilePx * 0.22, tilePx, {
      color: shadowColor, spacing: 5.5, lineWidth: 0.7, seed: gx * 29 + gy,
    });
  }

  // 零星试剂污渍与地面裂缝
  const stainPick = hash01(gx, gy, 77);
  if (stainPick > 0.91) {
    stainShape(ctx, x + tilePx * 0.52, y + tilePx * 0.48, tilePx * 0.28, '#0c1614', 0.32, gx * 7 + gy);
  } else if (stainPick < 0.04) {
    crackLine(ctx, x + tilePx * 0.2, y + tilePx * 0.3, 0.55, tilePx * 0.55, 'rgba(235,226,204,0.14)', 0.8, gx * 11 + gy, 1);
  }
}

function drawUtilityShafts(ctx, floorplan, tilePx) {
  // 设备竖井与管线通道（管道间 / 水电竖井 / 新风井 / 强电竖井，叠于墙块之上）
  const shafts = floorplan.utilityShafts || [];
  for (let i = 0; i < shafts.length; i += 1) {
    const sh = shafts[i];
    const ux = sh.x * tilePx;
    const uy = sh.y * tilePx;
    const uw = sh.w * tilePx;
    const uh = sh.h * tilePx;
    ctx.save();
    ctx.fillStyle = 'rgba(13, 16, 21, 0.9)';
    ctx.fillRect(ux + 2, uy + 2, uw - 4, uh - 4);
    ctx.strokeStyle = 'rgba(214, 174, 78, 0.38)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(ux + 2, uy + 2, uw - 4, uh - 4);
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(132, 168, 178, 0.3)';
    ctx.lineWidth = 1.2;
    for (let k = 1; k <= 3; k += 1) {
      const lx = ux + (uw * k) / 4;
      ctx.beginPath();
      ctx.moveTo(lx, uy + 5);
      ctx.lineTo(lx, uy + uh - 5);
      ctx.stroke();
    }
    ctx.restore();
    if (sh.label) {
      drawText(ctx, sh.label, ux + uw * 0.5, uy + uh * 0.5, {
        size: 9,
        color: 'rgba(218, 206, 180, 0.44)',
        weight: 700,
      });
    }
  }
}

function drawCorridorMarkings(ctx, floorplan, tilePx) {
  // 化学实验警示边线（环绕楼梯间外圈通道）
  const st = floorplan.stairs;
  if (st) {
    const sx = st.x * tilePx;
    const sy = st.y * tilePx;
    const sw = st.w * tilePx;
    const sh = st.h * tilePx;
    ctx.save();
    ctx.strokeStyle = rgba(CORRIDOR.hazard, 0.34);
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(sx - 4, sy - 4, sw + 8, sh + 8);
    ctx.restore();
  }

  // 走廊分区喷涂标记
  const labels = floorplan.corridorLabels || [
    { text: '北翼走廊', x: 18, y: 8.5 },
    { text: '南翼走廊', x: 48, y: 36.5 },
    { text: '中央大厅', x: 34, y: 17.5 },
  ];
  for (const lb of labels) {
    drawText(ctx, lb.text, (lb.x + 0.5) * tilePx, (lb.y + 0.5) * tilePx, {
      size: 10,
      color: 'rgba(207, 197, 176, 0.24)',
      weight: 700,
    });
  }
}

function drawStairwell(ctx, floorplan, tilePx) {
  const st = floorplan.stairs;
  if (!st) return;
  const x = st.x * tilePx;
  const y = st.y * tilePx;
  const w = st.w * tilePx;
  const h = st.h * tilePx;

  // 底层暗褐混凝土底色
  ctx.fillStyle = '#0c0d10';
  ctx.fillRect(x, y, w, h);

  // 左右两侧手绘梯级（向中央深渊暗井下行）
  const flightTiles = 2;
  const flightW = flightTiles * tilePx;
  const stepCount = 9;
  const stepW = flightW / stepCount;

  for (let i = 0; i < stepCount; i++) {
    const shade = 0.24 - (i / stepCount) * 0.16;
    // 左侧梯级（左高右低）
    const lx = x + i * stepW;
    ctx.fillStyle = `rgba(42, 46, 52, ${shade})`;
    ctx.fillRect(lx, y + 3, stepW - 1, h - 6);
    sketchLine(ctx, lx, y + 4, lx, y + h - 4, {
      color: 'rgba(235, 226, 204, 0.36)',
      lineWidth: 1,
      amp: 0.7,
      seed: 400 + i,
      doublePass: false,
    });

    // 右侧梯级（右高左低）
    const rx = x + w - (i + 1) * stepW;
    ctx.fillStyle = `rgba(42, 46, 52, ${shade})`;
    ctx.fillRect(rx, y + 3, stepW - 1, h - 6);
    sketchLine(ctx, rx + stepW, y + 4, rx + stepW, y + h - 4, {
      color: 'rgba(235, 226, 204, 0.36)',
      lineWidth: 1,
      amp: 0.7,
      seed: 500 + i,
      doublePass: false,
    });
  }

  // 中央深渊暗井
  const pitX = x + flightW;
  const pitW = w - flightW * 2;
  const pitCx = pitX + pitW * 0.5;
  const pitCy = y + h * 0.5;
  const g = ctx.createRadialGradient(pitCx, pitCy, tilePx * 0.2, pitCx, pitCy, Math.max(pitW, h) * 0.7);
  g.addColorStop(0, 'rgba(3, 4, 6, 0.96)');
  g.addColorStop(0.7, 'rgba(8, 10, 14, 0.86)');
  g.addColorStop(1, 'rgba(14, 18, 22, 0.45)');
  ctx.fillStyle = g;
  ctx.fillRect(pitX, y, pitW, h);

  sketchHatchRect(ctx, pitX + 4, y + 4, pitW - 8, h - 8, {
    color: 'rgba(235, 226, 204, 0.14)',
    spacing: 6.5,
    lineWidth: 0.8,
    cross: true,
    seed: 611,
  });

  // 铁栏杆线稿（上下边与暗井护栏）
  sketchRect(ctx, x + 2, y + 2, w - 4, h - 4, {
    color: 'rgba(207, 197, 176, 0.48)',
    lineWidth: 1.4,
    amp: 0.9,
    seed: 620,
  });
  sketchRect(ctx, pitX, y + 5, pitW, h - 10, {
    color: 'rgba(216, 180, 78, 0.35)',
    lineWidth: 1.1,
    amp: 0.8,
    seed: 630,
  });

  // 隐约“楼梯间”标识
  drawText(ctx, '楼梯间', pitCx, pitCy - 6, {
    size: 13,
    font: FONT_SERIF,
    weight: 700,
    color: 'rgba(235, 226, 204, 0.34)',
    stroke: 'rgba(5, 6, 8, 0.7)',
    strokeWidth: 3,
  });
  drawText(ctx, '渊口禁区', pitCx, pitCy + 11, {
    size: 9,
    weight: 600,
    color: 'rgba(216, 180, 78, 0.32)',
  });
}

function drawObstacleProp(ctx, gx, gy, tilePx, room, propIndex) {
  const x = gx * tilePx;
  const y = gy * tilePx;
  const pad = tilePx * 0.12;
  const props = room.props || [];
  const propType = props[propIndex % Math.max(1, props.length)] || 'desk';
  const seed = hashString(`${room.id}|obs|${gx}|${gy}`);
  const theme = getRoomTheme(room);

  // 底层投射阴影
  drawSoftShadow(ctx, x + tilePx * 0.5, y + tilePx * 0.54, tilePx * 0.42, tilePx * 0.42, 0.45);

  if (propType === 'vats' || propType === 'freezer') {
    // 标本缸 / 低温罐俯视图（双圆缸与冷管接头）
    sketchRect(ctx, x + pad, y + pad, tilePx - pad * 2, tilePx - pad * 2, {
      fill: '#141d22',
      color: INK.paperDim,
      lineWidth: 1.2,
      seed,
      amp: 0.8,
    });
    sketchCircle(ctx, x + tilePx * 0.34, y + tilePx * 0.48, tilePx * 0.16, {
      fill: rgba(theme.accent, 0.2), color: theme.accent, lineWidth: 1.1, seed: seed + 5,
    });
    sketchCircle(ctx, x + tilePx * 0.67, y + tilePx * 0.52, tilePx * 0.14, {
      fill: 'rgba(124, 216, 255, 0.2)', color: '#7cd8ff', lineWidth: 1.1, seed: seed + 9,
    });
    return;
  }

  if (propType === 'dynamo' || propType === 'enlarger') {
    // 电机/放大机光学底座
    sketchRect(ctx, x + pad * 1.1, y + pad * 1.1, tilePx - pad * 2.2, tilePx - pad * 2.2, {
      fill: '#1d1915',
      color: INK.paperDim,
      lineWidth: 1.25,
      seed,
      amp: 0.9,
    });
    sketchCircle(ctx, x + tilePx * 0.5, y + tilePx * 0.5, tilePx * 0.22, {
      fill: rgba(theme.propTint, 0.28), color: theme.accent, lineWidth: 1.2, seed: seed + 15,
    });
    dot(ctx, x + tilePx * 0.5, y + tilePx * 0.5, 2.2, theme.accent);
    return;
  }

  if (propType === 'planter') {
    // 温室栽培槽俯视图
    sketchRect(ctx, x + pad, y + pad * 1.1, tilePx - pad * 2, tilePx - pad * 2.2, {
      fill: '#182115',
      color: INK.paperDim,
      lineWidth: 1.2,
      seed,
      amp: 0.9,
    });
    sketchCircle(ctx, x + tilePx * 0.36, y + tilePx * 0.44, tilePx * 0.13, {
      fill: 'rgba(155, 216, 106, 0.28)', color: '#9bd86a', lineWidth: 1, seed: seed + 4,
    });
    sketchCircle(ctx, x + tilePx * 0.65, y + tilePx * 0.58, tilePx * 0.11, {
      fill: 'rgba(155, 216, 106, 0.24)', color: '#bdf08c', lineWidth: 1, seed: seed + 8,
    });
    return;
  }

  if (propType === 'bookshelf' || propType === 'pipes' || propType === 'cabinet') {
    // 仪器柜 / 试剂架俯视图
    sketchRect(ctx, x + pad, y + pad * 1.1, tilePx - pad * 2, tilePx - pad * 2.2, {
      fill: '#1b1815',
      color: INK.paperDim,
      lineWidth: 1.3,
      seed,
      amp: 0.9,
    });
    sketchHatchRect(ctx, x + pad + 2, y + pad * 1.1 + 2, tilePx - pad * 2 - 4, tilePx - pad * 2.2 - 4, {
      color: 'rgba(235, 226, 204, 0.14)',
      spacing: 5,
      seed: seed + 3,
    });
    // 几个试剂瓶圆顶与隔板线
    sketchLine(ctx, x + pad, y + tilePx * 0.5, x + tilePx - pad, y + tilePx * 0.5, {
      color: theme.propTint, lineWidth: 1.2, seed: seed + 7, doublePass: false,
    });
    sketchCircle(ctx, x + tilePx * 0.34, y + tilePx * 0.32, tilePx * 0.08, {
      fill: rgba(theme.accent, 0.25), color: theme.accent, lineWidth: 1, seed: seed + 11,
    });
    sketchCircle(ctx, x + tilePx * 0.64, y + tilePx * 0.68, tilePx * 0.09, {
      fill: 'rgba(94, 242, 214, 0.22)', color: INK.reagentCyan, lineWidth: 1, seed: seed + 13,
    });
    return;
  }

  if (propType === 'boxes' || propType === 'laundry' || propType === 'slope') {
    // 杂物箱俯视图（带封箱胶带 X 线）
    sketchRect(ctx, x + pad, y + pad, tilePx - pad * 2, tilePx - pad * 2, {
      fill: '#1d1813',
      color: INK.paperDim,
      lineWidth: 1.3,
      seed,
      amp: 1.1,
    });
    sketchLine(ctx, x + pad + 3, y + pad + 3, x + tilePx - pad - 3, y + tilePx - pad - 3, {
      color: rgba(theme.propTint, 0.6), lineWidth: 1.1, seed: seed + 5, doublePass: false,
    });
    sketchLine(ctx, x + tilePx - pad - 3, y + pad + 3, x + pad + 3, y + tilePx - pad - 3, {
      color: rgba(theme.propTint, 0.6), lineWidth: 1.1, seed: seed + 9, doublePass: false,
    });
    return;
  }

  // 默认：书桌 / 实验台俯视图（含实验记录本与小仪器）
  sketchRect(ctx, x + pad * 0.9, y + pad * 1.15, tilePx - pad * 1.8, tilePx - pad * 2.3, {
    fill: '#1c1712',
    color: INK.paper,
    lineWidth: 1.25,
    seed,
    amp: 0.95,
  });
  // 记录本
  sketchRect(ctx, x + tilePx * 0.24, y + tilePx * 0.3, tilePx * 0.34, tilePx * 0.36, {
    fill: '#2c261f',
    color: 'rgba(235, 226, 204, 0.68)',
    lineWidth: 0.9,
    seed: seed + 19,
    doublePass: false,
  });
  // 小试剂杯 / 暖水瓶顶面
  sketchCircle(ctx, x + tilePx * 0.72, y + tilePx * 0.42, tilePx * 0.1, {
    fill: rgba(theme.accent, 0.22),
    color: theme.accent,
    lineWidth: 1,
    seed: seed + 29,
  });
}

function drawHealNodesStatic(ctx, floorplan, tilePx) {
  const nodes = floorplan?.healNodes || [];
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    const x = node.x * tilePx;
    const y = node.y * tilePx;
    const w = node.w * tilePx;
    const h = node.h * tilePx;
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const r = Math.min(w, h) * 0.38;

    ctx.fillStyle = '#150c10';
    ctx.fillRect(x, y, w, h);

    lightPool(ctx, cx, cy, Math.max(w, h) * 0.55, Math.max(w, h) * 0.55, '#c83446', 0.22);

    ctx.save();
    ctx.strokeStyle = 'rgba(235, 92, 98, 0.52)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(x + 3, y + 3, w - 6, h - 6);
    ctx.setLineDash([]);
    ctx.restore();

    sketchCircle(ctx, cx, cy, r, {
      fill: 'rgba(130, 26, 38, 0.28)',
      color: 'rgba(255, 118, 124, 0.72)',
      lineWidth: 1.4,
      seed: 610 + i * 29,
      doublePass: true,
    });
    sketchCircle(ctx, cx, cy, r * 0.52, {
      fill: 'rgba(190, 44, 60, 0.25)',
      color: 'rgba(255, 168, 168, 0.55)',
      lineWidth: 1.0,
      seed: 640 + i * 29,
      doublePass: false,
    });
    // 十字回血标纹
    sketchLine(ctx, cx - r * 0.34, cy, cx + r * 0.34, cy, {
      color: 'rgba(255, 185, 185, 0.78)',
      lineWidth: 1.6,
      amp: 0.4,
      doublePass: false,
    });
    sketchLine(ctx, cx, cy - r * 0.34, cx, cy + r * 0.34, {
      color: 'rgba(255, 185, 185, 0.78)',
      lineWidth: 1.6,
      amp: 0.4,
      doublePass: false,
    });

    drawText(ctx, node.name || `${node.direction || ''}回血点`, cx, y + h - 9, {
      size: 9.5,
      weight: 700,
      color: 'rgba(255, 188, 188, 0.78)',
      stroke: 'rgba(10, 6, 8, 0.85)',
      strokeWidth: 2.2,
    });
  }
}

function drawRoomStatic(ctx, room, meta, tilePx) {
  const theme = getRoomTheme(room);
  const { origin, w, h, doorInsideWorld, doorWallWorld } = meta;
  const cutoutSet = new Set((room.cutouts || []).map((p) => `${p.x},${p.y}`));
  const partitionSet = new Set((room.partitions || []).map((p) => `${p.x},${p.y}`));
  const blockedSet = new Set((room.blocked || []).map((p) => `${p.x},${p.y}`));
  const noBuildSet = new Set((room.noBuild || []).map((p) => `${p.x},${p.y}`));

  let obstacleIdx = 0;

  for (let ly = 0; ly < h; ly += 1) {
    for (let lx = 0; lx < w; lx += 1) {
      const key = `${lx},${ly}`;
      if (cutoutSet.has(key)) continue;

      const gx = origin.x + lx;
      const gy = origin.y + ly;
      const x = gx * tilePx;
      const y = gy * tilePx;

      // 房间地板暗纸底色（随房间主题微调）
      const plankAlt = (lx + ly) % 2 === 0;
      ctx.fillStyle = plankAlt ? theme.floor.plankA : theme.floor.plankB;
      ctx.fillRect(x, y, tilePx, tilePx);

      // 地板纹理线
      ctx.strokeStyle = theme.floor.seam;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, tilePx - 1, tilePx - 1);
      ctx.strokeStyle = rgba(theme.floor.grain, 0.24);
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(x + 2, y + tilePx * 0.5);
      ctx.lineTo(x + tilePx - 2, y + tilePx * 0.5);
      ctx.stroke();

      if (partitionSet.has(key)) {
        // 实心线稿隔断墙
        sketchRect(ctx, x + 1, y + 1, tilePx - 2, tilePx - 2, {
          fill: '#0c0b0b',
          color: INK.paper,
          lineWidth: 1.6,
          amp: 1.0,
          seed: gx * 31 + gy * 17,
        });
        sketchHatchRect(ctx, x + 3, y + 3, tilePx - 6, tilePx - 6, {
          color: 'rgba(235, 226, 204, 0.24)',
          spacing: 5.5,
          lineWidth: 0.9,
          cross: true,
          seed: gx * 41 + gy,
        });
      } else if (blockedSet.has(key)) {
        drawObstacleProp(ctx, gx, gy, tilePx, room, obstacleIdx);
        obstacleIdx += 1;
      } else if (noBuildSet.has(key)) {
        // 门中门内室玄关：允许通行但不可放置炮台阻挡内门
        ctx.save();
        ctx.strokeStyle = rgba(theme.accent, 0.36);
        ctx.lineWidth = 1.1;
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(x + 4, y + 4, tilePx - 8, tilePx - 8);
        ctx.setLineDash([]);
        ctx.restore();
        drawText(ctx, '内门道', x + tilePx * 0.5, y + tilePx * 0.5, {
          size: 8,
          weight: 600,
          color: rgba(theme.accent, 0.52),
        });
      } else if (hash01(gx, gy, 109) > 0.89) {
        stainShape(ctx, x + tilePx * 0.5, y + tilePx * 0.5, tilePx * 0.22, theme.floor.stain, 0.45, gx * 13 + gy);
      }
    }
  }

  // 门框格（门槛底板 + 门框立柱，兼容东西南北四向门，中央通道留给动态门绘制）
  const dx = doorWallWorld.x * tilePx;
  const dy = doorWallWorld.y * tilePx;
  ctx.fillStyle = theme.floor.base;
  ctx.fillRect(dx, dy, tilePx, tilePx);
  const jambW = tilePx * 0.14;
  const verticalDoor = meta.doorSide === 'east' || meta.doorSide === 'west';
  ctx.save();
  ctx.translate(dx + tilePx * 0.5, dy + tilePx * 0.5);
  if (verticalDoor) ctx.rotate(Math.PI * 0.5);
  const hx = -tilePx * 0.5;
  const hy = -tilePx * 0.5;
  ctx.fillStyle = '#1b1e23';
  ctx.fillRect(hx + tilePx * 0.1, hy + tilePx * 0.24, tilePx * 0.8, tilePx * 0.52);

  // 门框左右固定侧柱
  sketchRect(ctx, hx, hy + tilePx * 0.12, jambW, tilePx * 0.76, {
    fill: '#111216',
    color: INK.paperDim,
    lineWidth: 1.3,
    seed: hashString(room.id) + 1,
    doublePass: false,
  });
  sketchRect(ctx, hx + tilePx - jambW, hy + tilePx * 0.12, jambW, tilePx * 0.76, {
    fill: '#111216',
    color: INK.paperDim,
    lineWidth: 1.3,
    seed: hashString(room.id) + 2,
    doublePass: false,
  });
  // 门槛虚线警示
  sketchLine(ctx, hx + jambW, 0, hx + tilePx - jambW, 0, {
    color: rgba(theme.accent, 0.28),
    lineWidth: 1,
    dash: [4, 4],
    amp: 0.4,
    doublePass: false,
  });
  ctx.restore();

  // 地上喷涂房号与宿舍名（位于门口内侧 FLOOR 格，永不遮挡）
  const numX = (doorInsideWorld.x + 0.5) * tilePx;
  const numY = (doorInsideWorld.y + 0.5) * tilePx;
  drawText(ctx, room.number, numX, numY - 4, {
    size: 14,
    font: FONT_SERIF,
    weight: 700,
    color: rgba(theme.accent, 0.44),
  });
  drawText(ctx, room.name, numX, numY + 11, {
    size: 8.5,
    weight: 600,
    color: 'rgba(235, 226, 204, 0.28)',
  });

  // 房间内部微弱主题光氛围与角落蛛网
  const roomCx = (origin.x + w * 0.5) * tilePx;
  const roomCy = (origin.y + h * 0.5) * tilePx;
  lightPool(ctx, roomCx, roomCy, w * tilePx * 0.45, h * tilePx * 0.45, theme.accent, 0.055);
  cobweb(ctx, (origin.x + w - 0.1) * tilePx, (origin.y + 0.1) * tilePx, tilePx * 0.35, INK.paperDim, 0.12, hashString(room.id));
}

function drawWallsAndOutlines(ctx, grid, worldW, worldH, tilePx) {
  for (let gy = 0; gy < worldH; gy += 1) {
    for (let gx = 0; gx < worldW; gx += 1) {
      const tile = grid[gy]?.[gx];
      if (!isWallLike(tile)) continue;

      const x = gx * tilePx;
      const y = gy * tilePx;

      // 墨黑/深炭填充
      ctx.fillStyle = '#09090b';
      ctx.fillRect(x, y, tilePx, tilePx);

      const nN = grid[gy - 1]?.[gx];
      const nS = grid[gy + 1]?.[gx];
      const nW = grid[gy]?.[gx - 1];
      const nE = grid[gy]?.[gx + 1];
      const nearOpen = !isWallLike(nN) || !isWallLike(nS) || !isWallLike(nW) || !isWallLike(nE);

      // 密集斜线排线阴影（临近室内/走廊墙体加密，外墙略疏）
      sketchHatchRect(ctx, x, y, tilePx, tilePx, {
        color: nearOpen ? 'rgba(235, 226, 204, 0.17)' : 'rgba(235, 226, 204, 0.075)',
        spacing: nearOpen ? 6.5 : 10,
        lineWidth: 0.85,
        cross: nearOpen,
        seed: gx * 53 + gy * 37,
      });

      // 仅在墙与可活动区域的交界处绘制双遍抖动外轮廓，保持建筑图清晰可读
      const edgeOpts = {
        color: '#dfd4bc',
        lineWidth: 1.8,
        amp: 1.05,
        doublePass: true,
        alpha: 0.9,
      };
      if (nN && !isWallLike(nN)) {
        sketchLine(ctx, x, y, x + tilePx, y, { ...edgeOpts, seed: gx * 101 + gy * 7 + 1 });
      }
      if (nS && !isWallLike(nS)) {
        sketchLine(ctx, x, y + tilePx, x + tilePx, y + tilePx, { ...edgeOpts, seed: gx * 101 + gy * 7 + 2 });
      }
      if (nW && !isWallLike(nW)) {
        sketchLine(ctx, x, y, x, y + tilePx, { ...edgeOpts, seed: gx * 101 + gy * 7 + 3 });
      }
      if (nE && !isWallLike(nE)) {
        sketchLine(ctx, x + tilePx, y, x + tilePx, y + tilePx, { ...edgeOpts, seed: gx * 101 + gy * 7 + 4 });
      }
    }
  }
}

/**
 * 构建 68×46 连通楼层静态底图离屏画布。
 * 世界范围 [-0.5, 67.5] × [-0.5, 45.5]，格 (gx, gy) 中心位于 (originX + gx*tilePx, originY + gy*tilePx)。
 */
export function buildStaticFloorplanCanvas(floorplan = FLOORPLAN, { tilePx = STATIC_TILE_PX, dpr = 1 } = {}) {
  const safeTilePx = Math.max(8, Number(tilePx) || STATIC_TILE_PX);
  const requestedDpr = Math.max(1, Number(dpr) || 1);
  const worldW = floorplan?.width || 68;
  const worldH = floorplan?.height || 46;
  const originX = 0.5 * safeTilePx;
  const originY = 0.5 * safeTilePx;
  const cssW = worldW * safeTilePx;
  const cssH = worldH * safeTilePx;
  // 限制静态离屏底图总像素，防止移动端高 DPR 超出单张 Canvas 显存/像素上限。
  const maxStaticPixels = 14_000_000;
  const safeDpr = cssW * requestedDpr * cssH * requestedDpr > maxStaticPixels
    ? Math.max(1, Math.sqrt(maxStaticPixels / (cssW * cssH)))
    : requestedDpr;

  const canvas = makeCanvas(Math.round(cssW * safeDpr), Math.round(cssH * safeDpr));
  const ctx = canvas && canvas.getContext ? canvas.getContext('2d') : null;
  if (!ctx) {
    return { canvas, tilePx: safeTilePx, dpr: safeDpr, originX, originY, worldW, worldH };
  }

  ctx.setTransform(safeDpr, 0, 0, safeDpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  // 1. 暗色实验纸张底色与坐标网格
  drawBlueprintBackdrop(ctx, worldW, worldH, safeTilePx);

  // 2. 双环走廊
  const grid = floorplan.grid || [];
  for (let gy = 0; gy < worldH; gy += 1) {
    for (let gx = 0; gx < worldW; gx += 1) {
      const tile = grid[gy]?.[gx];
      if (tile && tile.type === TILE_TYPES.CORRIDOR) {
        drawCorridorTile(ctx, gx, gy, safeTilePx, grid);
      }
    }
  }
  drawCorridorMarkings(ctx, floorplan, safeTilePx);

  // 3. 中央楼梯间与东西南北 4 处梦魇回血点
  drawStairwell(ctx, floorplan, safeTilePx);
  drawHealNodesStatic(ctx, floorplan, safeTilePx);

  // 4. 全部宿舍静态地板、隔断、家具、门框与房号
  for (const room of ROOMS) {
    const meta = floorplan.rooms?.[room.id];
    if (meta) drawRoomStatic(ctx, room, meta, safeTilePx);
  }

  // 5. 墙体与房间缺角（墨黑填充 + 排线阴影 + 边界抖动描边）
  drawWallsAndOutlines(ctx, grid, worldW, worldH, safeTilePx);

  // 6. 设备竖井与管线通道（绘于墙块上方，保留清晰可见的管井细部）
  drawUtilityShafts(ctx, floorplan, safeTilePx);

  // 7. 少量静态走廊墨点污渍（点缀于走廊表面）
  inkSplat(ctx, 24.5 * safeTilePx, 10.5 * safeTilePx, 10, '#09090a', 0.35, 31);
  inkSplat(ctx, 58.5 * safeTilePx, 46.5 * safeTilePx, 11, '#09090a', 0.35, 47);

  return {
    canvas,
    tilePx: safeTilePx,
    dpr: safeDpr,
    originX,
    originY,
    worldW,
    worldH,
  };
}

// ---------------- 动态层：6 间房床位 / 气密门 / 走廊灯与雾气 ----------------

function drawRoomBedDynamic(ctx, view, state, room, meta, now, reducedMotion, roommates) {
  const tilePx = view.tilePx || STATIC_TILE_PX;
  const s = tilePx / STATIC_TILE_PX;
  const theme = getRoomTheme(room);
  const roomState = state?.rooms?.[room.id];
  const rect = meta.bedWorldRect;
  const topLeft = worldToScreen(view, rect.x - 0.5, rect.y - 0.5);
  const bw = rect.w * tilePx;
  const bh = rect.h * tilePx;
  const pad = 4 * s;
  const bx = topLeft.x + pad;
  const by = topLeft.y + pad;
  const w = bw - pad * 2;
  const h = bh - pad * 2;
  const cx = topLeft.x + bw * 0.5;
  const cy = topLeft.y + bh * 0.5;

  const playerOccupied =
    Boolean(state?.player?.inBed && state.player.roomId === room.id) ||
    roomState?.ownerType === 'player';
  const roommate = roommates.find(
    (rm) => rm && rm.alive !== false && rm.inBed && rm.roomId === room.id,
  );
  const roommateOccupied = Boolean(roommate) || roomState?.ownerType === 'roommate';
  const breached = Boolean(roomState?.breached);
  const locked = Boolean(roomState?.locked);
  const emptyBoardable = !locked && !breached && !playerOccupied && !roommateOccupied;
  const playerOutOfBed = Boolean(state?.player && !state.player.inBed);
  const nearBed =
    playerOutOfBed &&
    emptyBoardable &&
    isNearRoomBed(room.id, state.player.pos, CONFIG.boarding.bedInteractRadius);

  const seed = hashString(`${room.id}|bed`);
  const animNow = reducedMotion ? 0 : now;

  // 占床微光（玩家 / 室友 / 空床引导）
  if (playerOccupied) {
    drawGlow(ctx, INK.reagentCyan, cx, cy, tilePx * 1.25, 0.24);
  } else if (roommateOccupied) {
    const rmColor = roommate?.color || theme.accent;
    drawGlow(ctx, rmColor, cx, cy, tilePx * 1.0, 0.14);
  } else if (emptyBoardable && playerOutOfBed) {
    const pulseA = reducedMotion ? 0.65 : 0.45 + 0.4 * Math.sin(now * 3.2 + seed);
    drawGlow(ctx, nearBed ? INK.reagentCyan : theme.accent, cx, cy, tilePx * 1.15, (nearBed ? 0.22 : 0.1) * pulseA);
  }

  // 床底阴影与金属冷气床架
  drawSoftShadow(ctx, cx, cy + 2 * s, w * 0.56, h * 0.54, 0.45);
  const frameColor = playerOccupied
    ? INK.reagentCyan
    : roommateOccupied
      ? (roommate?.color || theme.accent)
      : breached
        ? '#5b4040'
        : INK.paperDim;

  sketchRect(ctx, bx, by, w, h, {
    fill: breached ? '#141112' : '#1a1b20',
    color: frameColor,
    lineWidth: (playerOccupied ? 2.0 : 1.4) * s,
    amp: 0.9 * s,
    now: animNow,
    reducedMotion,
    seed,
  });

  // 床垫内框
  const inset = 5 * s;
  sketchRect(ctx, bx + inset, by + inset, w - inset * 2, h - inset * 2, {
    fill: breached ? '#191416' : '#22242a',
    color: 'rgba(235, 226, 204, 0.28)',
    lineWidth: 0.9 * s,
    amp: 0.6 * s,
    now: animNow,
    reducedMotion,
    doublePass: false,
    seed: seed + 5,
  });

  // 枕头与被褥朝向：始终背向房门一侧（兼容东西南北四向门）
  const horizontalBed = meta.doorSide === 'east' || meta.doorSide === 'west';
  const quiltColor = playerOccupied
    ? '#25393d'
    : roommateOccupied
      ? rgba(roommate?.color || theme.accent, 0.22)
      : theme.cloth;
  const pipeColor = playerOccupied ? INK.reagentCyan : rgba('#7fd6e8', breached ? 0.15 : 0.45);

  if (horizontalBed) {
    const pillowWest = meta.doorSide === 'east';
    const pillowW = 14 * s;
    const pillowX = pillowWest ? bx + inset + 4 * s : bx + w - inset - 18 * s;
    const pillowH = (h - inset * 2 - 12 * s) * 0.5;
    sketchRect(ctx, pillowX, by + inset + 4 * s, pillowW, pillowH, {
      fill: '#2e3138',
      color: 'rgba(235, 226, 204, 0.45)',
      lineWidth: 0.9 * s,
      amp: 0.55 * s,
      doublePass: false,
      seed: seed + 11,
    });
    sketchRect(ctx, pillowX, by + h * 0.5 + 2 * s, pillowW, pillowH, {
      fill: '#2e3138',
      color: 'rgba(235, 226, 204, 0.45)',
      lineWidth: 0.9 * s,
      amp: 0.55 * s,
      doublePass: false,
      seed: seed + 12,
    });
    const quiltX = pillowWest ? pillowX + pillowW + 4 * s : bx + inset + 4 * s;
    const quiltW = w - inset * 2 - pillowW - 12 * s;
    sketchRect(ctx, quiltX, by + inset + 3 * s, quiltW, h - inset * 2 - 6 * s, {
      fill: breached ? '#21181a' : quiltColor,
      color: 'rgba(235, 226, 204, 0.4)',
      lineWidth: 1 * s,
      amp: 0.7 * s,
      doublePass: false,
      seed: seed + 17,
    });
    for (let i = 0; i < 3; i++) {
      const fx = quiltX + quiltW * (0.28 + i * 0.24);
      sketchLine(ctx, fx, by + inset + 8 * s, fx + (i % 2 ? 2 : -2) * s, by + h - inset - 8 * s, {
        color: 'rgba(235, 226, 204, 0.24)',
        lineWidth: 0.85 * s,
        amp: 0.8 * s,
        doublePass: false,
        seed: seed + 20 + i,
      });
    }
    sketchLine(ctx, bx + 10 * s, by + 2 * s, bx + w - 10 * s, by + 2 * s, {
      color: pipeColor, lineWidth: 1.5 * s, amp: 0.4 * s, doublePass: false, seed: seed + 31,
    });
    sketchLine(ctx, bx + 10 * s, by + h - 2 * s, bx + w - 10 * s, by + h - 2 * s, {
      color: pipeColor, lineWidth: 1.5 * s, amp: 0.4 * s, doublePass: false, seed: seed + 32,
    });
    dot(ctx, cx, by + 2 * s, 2.2 * s, playerOccupied ? INK.reagentCyan : '#7fd6e8');
    dot(ctx, cx, by + h - 2 * s, 2.2 * s, playerOccupied ? INK.reagentCyan : '#7fd6e8');
  } else {
    const pillowNorth = meta.doorSide === 'south';
    const pillowY = pillowNorth ? by + inset + 4 * s : by + h - inset - 18 * s;
    const pillowH = 14 * s;
    const pillowW = (w - inset * 2 - 12 * s) * 0.5;
    sketchRect(ctx, bx + inset + 4 * s, pillowY, pillowW, pillowH, {
      fill: '#2e3138',
      color: 'rgba(235, 226, 204, 0.45)',
      lineWidth: 0.9 * s,
      amp: 0.55 * s,
      doublePass: false,
      seed: seed + 11,
    });
    sketchRect(ctx, bx + w * 0.5 + 2 * s, pillowY, pillowW, pillowH, {
      fill: '#2e3138',
      color: 'rgba(235, 226, 204, 0.45)',
      lineWidth: 0.9 * s,
      amp: 0.55 * s,
      doublePass: false,
      seed: seed + 12,
    });

    const quiltY = pillowNorth ? pillowY + pillowH + 4 * s : by + inset + 4 * s;
    const quiltH = h - inset * 2 - pillowH - 12 * s;
    sketchRect(ctx, bx + inset + 3 * s, quiltY, w - inset * 2 - 6 * s, quiltH, {
      fill: breached ? '#21181a' : quiltColor,
      color: 'rgba(235, 226, 204, 0.4)',
      lineWidth: 1 * s,
      amp: 0.7 * s,
      doublePass: false,
      seed: seed + 17,
    });
    for (let i = 0; i < 3; i++) {
      const fy = quiltY + quiltH * (0.28 + i * 0.24);
      sketchLine(ctx, bx + inset + 8 * s, fy, bx + w - inset - 8 * s, fy + (i % 2 ? 2 : -2) * s, {
        color: 'rgba(235, 226, 204, 0.24)',
        lineWidth: 0.85 * s,
        amp: 0.8 * s,
        doublePass: false,
        seed: seed + 20 + i,
      });
    }

    sketchLine(ctx, bx + 2 * s, by + 10 * s, bx + 2 * s, by + h - 10 * s, {
      color: pipeColor, lineWidth: 1.5 * s, amp: 0.4 * s, doublePass: false, seed: seed + 31,
    });
    sketchLine(ctx, bx + w - 2 * s, by + 10 * s, bx + w - 2 * s, by + h - 10 * s, {
      color: pipeColor, lineWidth: 1.5 * s, amp: 0.4 * s, doublePass: false, seed: seed + 32,
    });
    dot(ctx, bx + 2 * s, cy, 2.2 * s, playerOccupied ? INK.reagentCyan : '#7fd6e8');
    dot(ctx, bx + w - 2 * s, cy, 2.2 * s, playerOccupied ? INK.reagentCyan : '#7fd6e8');
  }

  // 空床可上床引导边线（玩家未上床时显示）
  if (emptyBoardable && playerOutOfBed) {
    const guideColor = nearBed ? INK.reagentCyan : '#9ec4e6';
    const guideAlpha = nearBed ? 0.92 : (reducedMotion ? 0.5 : 0.35 + 0.28 * Math.sin(now * 3.4 + seed));
    sketchRect(ctx, topLeft.x + 1.5 * s, topLeft.y + 1.5 * s, bw - 3 * s, bh - 3 * s, {
      color: guideColor,
      lineWidth: (nearBed ? 2.2 : 1.4) * s,
      dash: [6 * s, 4 * s],
      amp: 0.7 * s,
      alpha: guideAlpha,
      now: animNow,
      reducedMotion,
      doublePass: false,
      seed: seed + 41,
    });
  }

  // 破门破坏划痕
  if (breached) {
    sketchLine(ctx, bx + 6 * s, by + 6 * s, bx + w - 6 * s, by + h - 6 * s, {
      color: rgba(INK.coral, 0.55), lineWidth: 1.3 * s, amp: 1.1 * s, doublePass: false, seed: seed + 51,
    });
    sketchLine(ctx, bx + w - 6 * s, by + 6 * s, bx + 6 * s, by + h - 6 * s, {
      color: rgba(INK.coral, 0.55), lineWidth: 1.3 * s, amp: 1.1 * s, doublePass: false, seed: seed + 52,
    });
  }

  // 玩家点选床位时的快捷选中高亮框
  if (playerOccupied && state?.ui?.quickTarget === 'bed') {
    const pulse = reducedMotion ? 1 : 0.82 + 0.18 * Math.sin(now * 4);
    sketchRect(ctx, topLeft.x - 1 * s, topLeft.y - 1 * s, bw + 2 * s, bh + 2 * s, {
      color: '#ffc75a',
      lineWidth: Math.max(1.6, 2.2 * s),
      dash: [6 * s, 4 * s],
      amp: 0.7 * s,
      alpha: pulse,
      now: animNow,
      reducedMotion,
      doublePass: false,
      seed: seed + 63,
    });
  }

  // 占床者与等级角标（固定放在左上角，避免与字符层姓名冲突）
  if (playerOccupied) {
    const bedLvl = state?.player?.bedLevel || 1;
    drawTag(ctx, bx + 20 * s, by + 10 * s, 34 * s, 14 * s, `床 Lv.${bedLvl}`, {
      fill: '#132428',
      color: INK.reagentCyan,
      bar: INK.reagentCyan,
      size: Math.max(8, 8.5 * s),
    });
  } else if (roommateOccupied) {
    const rmColor = roommate?.color || theme.accent;
    const rmLvl = roommate?.bedLevel || 1;
    drawTag(ctx, bx + 20 * s, by + 10 * s, 32 * s, 14 * s, `Lv.${rmLvl}`, {
      fill: '#18161a',
      color: rmColor,
      bar: rmColor,
      size: Math.max(8, 8.5 * s),
    });
  }
}

function drawRoomDoorDynamic(ctx, view, state, room, meta, now, simNow, reducedMotion, repairLockUntil, roommates = []) {
  const tilePx = view.tilePx || STATIC_TILE_PX;
  const s = tilePx / STATIC_TILE_PX;
  const roomState = state?.rooms?.[room.id];
  const dw = meta.doorWallWorld;
  const topLeft = worldToScreen(view, dw.x - 0.5, dw.y - 0.5);
  const center = worldToScreen(view, dw.x, dw.y);

  const isPlayerRoom = state?.player?.roomId === room.id;
  const roomOwnerMate = !isPlayerRoom
    ? roommates.find((rm) => rm && rm.alive !== false && rm.inBed && rm.roomId === room.id)
    : null;
  const locked = Boolean(roomState?.locked);
  const breached = Boolean(roomState?.breached);
  const hp =
    isPlayerRoom && state?.player?.inBed && typeof state.player.doorHp === 'number'
      ? state.player.doorHp
      : (roomState?.doorHp ?? 0);
  const maxHp =
    isPlayerRoom && state?.player?.inBed && typeof state.player.doorMaxHp === 'number'
      ? state.player.doorMaxHp
      : (roomState?.doorMaxHp ?? 1);
  const hpPct = maxHp > 0 ? clamp(hp / maxHp, 0, 1) : 0;
  const doorLevel = isPlayerRoom && state?.player?.inBed
    ? (state.player.doorLevel || 1)
    : (roomOwnerMate ? (roomOwnerMate.doorLevel || 1) : null);

  const seed = hashString(`${room.id}|door`);
  const animNow = reducedMotion ? 0 : now;
  const doorW = tilePx * 0.72;
  const doorH = tilePx * 0.34;
  const isVertical = meta.doorSide === 'east' || meta.doorSide === 'west';
  const doorAngle = isVertical ? Math.PI * 0.5 : 0;
  const localInwardY = (meta.doorSide === 'south' || meta.doorSide === 'west') ? -1 : 1;
  const inwardWX = meta.doorSide === 'west' ? 1 : meta.doorSide === 'east' ? -1 : 0;
  const inwardWY = meta.doorSide === 'north' ? 1 : meta.doorSide === 'south' ? -1 : 0;
  const halfW = doorW * 0.5;
  const halfH = doorH * 0.5;

  if (breached) {
    // 破门状态：门框撕裂歪斜与红墨警告
    drawGlow(ctx, INK.coral, center.x, center.y, tilePx * 0.72, 0.18);
    ctx.save();
    ctx.translate(center.x, center.y);
    if (doorAngle) ctx.rotate(doorAngle);
    ctx.save();
    ctx.translate(-halfW, 0);
    ctx.rotate(localInwardY * 0.55);
    sketchRect(ctx, 0, -doorH * 0.45, doorW * 0.62, doorH * 0.9, {
      fill: '#241416',
      color: INK.coral,
      lineWidth: 1.5 * s,
      amp: 1.4 * s,
      seed: seed + 3,
    });
    ctx.restore();
    sketchLine(ctx, -halfW + 4 * s, -tilePx * 0.33, halfW - 4 * s, tilePx * 0.33, {
      color: INK.coral, lineWidth: 1.8 * s, amp: 1.3 * s, seed: seed + 7,
    });
    sketchLine(ctx, halfW - 4 * s, -tilePx * 0.33, -halfW + 4 * s, tilePx * 0.33, {
      color: INK.coral, lineWidth: 1.8 * s, amp: 1.3 * s, seed: seed + 8,
    });
    ctx.restore();
    drawText(ctx, '破门', center.x - inwardWX * 18 * s, center.y - inwardWY * 18 * s, {
      size: Math.max(8, 9 * s),
      color: INK.coral,
      weight: 700,
      stroke: 'rgba(8, 8, 10, 0.9)',
    });
    return;
  }

  if (locked) {
    // 已锁状态：厚重气密门闭合 + 密封阀 + 裂纹 + 手绘血条
    const hpColor = hpPct > 0.6 ? INK.reagentGreen : hpPct > 0.3 ? INK.warm : INK.coral;
    ctx.save();
    ctx.translate(center.x, center.y);
    if (doorAngle) ctx.rotate(doorAngle);
    sketchRect(ctx, -halfW, -halfH, doorW, doorH, {
      fill: '#23272e',
      color: INK.paper,
      lineWidth: 1.6 * s,
      amp: 0.85 * s,
      now: animNow,
      reducedMotion,
      seed,
    });

    // 中央气密密封肋与阀门手轮
    sketchLine(ctx, -halfW + 3 * s, 0, halfW - 3 * s, 0, {
      color: 'rgba(235, 226, 204, 0.35)', lineWidth: 1 * s, amp: 0.5 * s, doublePass: false, seed: seed + 2,
    });
    ctx.save();
    gearPath(ctx, 0, 0, 5.5 * s, 6, 0.2);
    ctx.fillStyle = '#333942';
    ctx.fill();
    ctx.strokeStyle = INK.paperDim;
    ctx.lineWidth = 1.1 * s;
    ctx.stroke();
    ctx.restore();

    // 门受损裂纹
    if (hpPct < 0.78) {
      const cracks = hpPct < 0.35 ? 3 : 2;
      for (let i = 0; i < cracks; i++) {
        crackLine(
          ctx,
          -halfW + doorW * (0.25 + i * 0.24),
          -halfH + 2 * s,
          0.9 + i * 0.6,
          doorH * 0.9,
          rgba(INK.coral, 0.78),
          1.1 * s,
          seed + 40 + i,
          1,
        );
      }
    }

    // 状态灯
    const blink = reducedMotion ? 0.9 : 0.6 + 0.4 * Math.sin(now * (hpPct < 0.3 ? 8 : 3) + seed);
    drawGlow(ctx, hpColor, halfW - 5 * s, 0, 9 * s, 0.35 * blink);
    dot(ctx, halfW - 5 * s, 0, 2.2 * s, hpColor);
    ctx.restore();

    // 维修封锁图标（当梦魇施加锁修时在玩家房门显示）
    if (isPlayerRoom && repairLockUntil > simNow) {
      const lockAlpha = reducedMotion ? 0.8 : 0.55 + 0.35 * Math.sin(now * 5);
      sketchCircle(ctx, center.x, center.y, 11 * s, {
        color: INK.coral,
        lineWidth: 1.6 * s,
        alpha: lockAlpha,
        now: animNow,
        reducedMotion,
        seed: seed + 60,
      });
      sketchLine(ctx, center.x - 6 * s, center.y - 6 * s, center.x + 6 * s, center.y + 6 * s, {
        color: INK.coral, lineWidth: 1.6 * s, alpha: lockAlpha, doublePass: false, seed: seed + 61,
      });
    }

    // 手绘血条（门受损或玩家自己房间显示）
    if (hpPct < 0.999 || isPlayerRoom) {
      const barW = tilePx * 0.86;
      const barH = Math.max(4, 5 * s);
      const barX = isVertical
        ? center.x + inwardWX * (doorH * 0.5 + 10 * s) - barW * 0.5
        : center.x - barW * 0.5;
      const barY = isVertical
        ? center.y + halfW * 0.55
        : center.y - inwardWY * (doorH * 0.5 + 8 * s) - barH * 0.5;
      ctx.fillStyle = 'rgba(9, 10, 13, 0.85)';
      ctx.fillRect(barX, barY, barW, barH);
      ctx.fillStyle = hpColor;
      ctx.fillRect(barX + 1, barY + 1, Math.max(0, (barW - 2) * hpPct), Math.max(1, barH - 2));
      sketchRect(ctx, barX, barY, barW, barH, {
        color: 'rgba(235, 226, 204, 0.72)',
        lineWidth: 0.9 * s,
        amp: 0.4 * s,
        doublePass: false,
        seed: seed + 70,
      });
    }

    if (doorLevel) {
      const lx = isVertical ? center.x : topLeft.x - 10 * s;
      const ly = isVertical ? center.y - halfW - 8 * s : center.y - 2 * s;
      drawText(ctx, `门${doorLevel}`, lx, ly, {
        size: Math.max(8, 8.5 * s),
        color: INK.paper,
        weight: 700,
        stroke: 'rgba(8, 9, 12, 0.9)',
      });
    }
    if (isPlayerRoom && state?.ui?.quickTarget === 'door') {
      const pulse = reducedMotion ? 1 : 0.8 + 0.2 * Math.sin(now * 4.2);
      sketchCircle(ctx, center.x, center.y, tilePx * 0.52, {
        color: '#63e0c2',
        lineWidth: Math.max(1.5, 2.1 * s),
        dash: [5 * s, 3 * s],
        alpha: pulse,
        now: animNow,
        reducedMotion,
        seed: seed + 91,
      });
    }
    return;
  }

  // 未锁状态：门扇向室内敞开，留出清晰通道 + 摆动弧线
  ctx.save();
  ctx.translate(center.x, center.y);
  if (doorAngle) ctx.rotate(doorAngle);
  ctx.save();
  ctx.strokeStyle = 'rgba(235, 226, 204, 0.24)';
  ctx.lineWidth = 1 * s;
  ctx.setLineDash([3 * s, 3 * s]);
  ctx.beginPath();
  if (localInwardY < 0) {
    ctx.arc(-halfW, 0, doorW * 0.88, -Math.PI * 0.45, 0);
  } else {
    ctx.arc(-halfW, 0, doorW * 0.88, 0, Math.PI * 0.45);
  }
  ctx.stroke();
  ctx.restore();

  ctx.translate(-halfW, 0);
  ctx.rotate(localInwardY * 1.32);
  sketchRect(ctx, 0, -doorH * 0.25, doorW * 0.86, doorH * 0.5, {
    fill: '#232830',
    color: INK.paperDim,
    lineWidth: 1.2 * s,
    amp: 0.7 * s,
    doublePass: false,
    seed: seed + 80,
  });
  ctx.restore();
}

function drawCorridorAndStairsDynamic(ctx, view, state, now, reducedMotion) {
  const tilePx = view.tilePx || STATIC_TILE_PX;
  const s = tilePx / STATIC_TILE_PX;

  // 1. 走廊昏暗应急灯微弱闪烁
  const lights = FLOORPLAN.corridorLights || DEFAULT_CORRIDOR_LIGHTS;
  for (const lamp of lights) {
    const p = worldToScreen(view, lamp.x, lamp.y);
    const flick = reducedMotion
      ? 0.82
      : clamp(0.7 + 0.3 * smoothNoise(now * 2.2, lamp.seed), 0.35, 1);
    drawGlow(ctx, CORRIDOR.light, p.x, p.y, tilePx * 1.45, 0.14 * flick);
    drawGlow(ctx, CORRIDOR.lamp, p.x, p.y, tilePx * 0.48, 0.22 * flick);
    dot(ctx, p.x, p.y, 2.5 * s, rgba(CORRIDOR.lamp, 0.75 * flick));
  }

  // 2. 楼梯间阴冷雾气
  const st = FLOORPLAN.stairs;
  if (st) {
    const stCenter = worldToScreen(view, st.x + st.w * 0.5 - 0.5, st.y + st.h * 0.5 - 0.5);
    const t = reducedMotion ? 0 : now;
    ctx.save();
    for (let i = 0; i < 4; i++) {
      const driftX = reducedMotion ? 0 : Math.sin(t * (0.28 + i * 0.09) + i * 1.7) * 26 * s;
      const driftY = reducedMotion ? 0 : Math.cos(t * (0.22 + i * 0.07) + i * 2.3) * 8 * s;
      const rx = (52 + i * 18) * s;
      const ry = (22 + i * 6) * s;
      ctx.fillStyle = `rgba(88, 134, 150, ${0.055 + (i % 2) * 0.025})`;
      blobPath(ctx, stCenter.x + driftX + (i - 1.5) * 18 * s, stCenter.y + driftY, rx, ry, i + 7, t * 0.35, 0.22, 16);
      ctx.fill();
    }
    ctx.restore();

    // 熄灯前夕楼梯间深处睁开的幽暗红眼预兆
    if (state?.phase === 'prep' && typeof state.prepRemaining === 'number' && state.prepRemaining < 14) {
      const wake = clamp(1 - state.prepRemaining / 14, 0, 1);
      const blink = reducedMotion ? 0.85 : 0.55 + 0.45 * Math.sin(now * 1.8);
      drawGlow(ctx, INK.coral, stCenter.x - 7 * s, stCenter.y, 9 * s, 0.28 * wake * blink);
      drawGlow(ctx, INK.coral, stCenter.x + 7 * s, stCenter.y, 9 * s, 0.28 * wake * blink);
      dot(ctx, stCenter.x - 7 * s, stCenter.y, 2.1 * s, rgba(INK.coral, 0.85 * wake));
      dot(ctx, stCenter.x + 7 * s, stCenter.y, 2.1 * s, rgba(INK.coral, 0.85 * wake));
    }
  }

  // 3. 东西南北 4 处梦魇回血点动态赤红脉动光晕
  const healNodes = FLOORPLAN.healNodes || [];
  const retreatingNightmares = (state?.activeNightmares || []).filter((n) => n && n.state === 'retreat' && n.pos);
  for (let i = 0; i < healNodes.length; i += 1) {
    const node = healNodes[i];
    const center = worldToScreen(view, node.x + node.w * 0.5 - 0.5, node.y + node.h * 0.5 - 0.5);
    const activeHere = retreatingNightmares.some(
      (n) => Math.hypot(n.pos.x - node.spawn.x, n.pos.y - node.spawn.y) <= 4.5,
    );
    const pulseWave = reducedMotion ? 0.72 : (0.58 + 0.42 * Math.sin(now * (activeHere ? 4.2 : 1.6) + i * 1.3));
    const glowR = tilePx * (activeHere ? 2.1 : 1.35);
    drawGlow(ctx, '#ff4d5a', center.x, center.y, glowR, (activeHere ? 0.34 : 0.14) * pulseWave);
    if (activeHere && !reducedMotion) {
      ctx.save();
      ctx.strokeStyle = rgba('#ff7580', 0.55 * pulseWave);
      ctx.lineWidth = 1.6 * s;
      ctx.beginPath();
      ctx.arc(center.x, center.y, (16 + pulseWave * 14) * s, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }
}

/**
 * 绘制全部 6 间宿舍动态元素（2×2 冷凝床、气密门）以及走廊应急灯与楼梯间雾气。
 */
export function drawRoomsDynamic(ctx, env) {
  if (!ctx || !env || !env.view) return;
  const {
    view,
    state,
    now = 0,
    simNow = 0,
    reducedMotion = false,
    repairLockUntil = 0,
  } = env;

  const roommates = Array.isArray(state?.roommates) ? state.roommates : [];

  drawCorridorAndStairsDynamic(ctx, view, state, now, reducedMotion);

  for (const room of ROOMS) {
    const meta = FLOORPLAN.rooms?.[room.id];
    if (!meta) continue;
    drawRoomBedDynamic(ctx, view, state, room, meta, now, reducedMotion, roommates);
    drawRoomDoorDynamic(ctx, view, state, room, meta, now, simNow, reducedMotion, repairLockUntil, roommates);
  }
}

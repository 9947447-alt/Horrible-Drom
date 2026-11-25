// 全屏叠加层：2D 俯视暗色实验图纸暗角、四边 HUD 轻压暗与细微纸张划痕。
// 在 resize / DPR 变化时重建一次，之后每帧只需一次 drawImage。

import { rngFrom, TAU } from './util.js';
import { makeCanvas, getGrainTile } from './paint.js';

export function buildOverlayCanvas(cssW, cssH, dpr = 1) {
  const safeW = Math.max(1, Number(cssW) || 1);
  const safeH = Math.max(1, Number(cssH) || 1);
  const safeDpr = Math.max(1, Number(dpr) || 1);
  const canvas = makeCanvas(safeW * safeDpr, safeH * safeDpr);
  const ctx = canvas && canvas.getContext ? canvas.getContext('2d', { willReadFrequently: true }) : null;
  if (!ctx) return null;

  ctx.setTransform(safeDpr, 0, 0, safeDpr, 0, 0);
  ctx.clearRect(0, 0, safeW, safeH);

  // 1. 2D 俯视对称暗角：保持中央视野清晰，四周沉入暗色旧图纸
  const cx = safeW * 0.5;
  const cy = safeH * 0.5;
  const radius = Math.hypot(safeW, safeH) * 0.58;
  const vg = ctx.createRadialGradient(cx, cy, radius * 0.36, cx, cy, radius);
  vg.addColorStop(0, 'rgba(9, 10, 13, 0)');
  vg.addColorStop(0.62, 'rgba(9, 10, 13, 0.08)');
  vg.addColorStop(0.86, 'rgba(7, 8, 11, 0.28)');
  vg.addColorStop(1, 'rgba(5, 6, 9, 0.54)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, safeW, safeH);

  // 2. 四边 HUD 轻压暗，保证顶栏与底栏文字可读
  const edge = (x0, y0, x1, y1, stops) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    for (const [p, c] of stops) g.addColorStop(p, c);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, safeW, safeH);
  };
  edge(0, 0, 0, safeH * 0.11, [[0, 'rgba(8, 9, 12, 0.44)'], [1, 'rgba(8, 9, 12, 0)']]);
  edge(0, safeH, 0, safeH * 0.85, [[0, 'rgba(8, 9, 12, 0.54)'], [1, 'rgba(8, 9, 12, 0)']]);
  edge(0, 0, safeW * 0.12, 0, [[0, 'rgba(8, 9, 12, 0.34)'], [1, 'rgba(8, 9, 12, 0)']]);
  edge(safeW, 0, safeW * 0.86, 0, [[0, 'rgba(8, 9, 12, 0.42)'], [1, 'rgba(8, 9, 12, 0)']]);

  // 3. 暗色实验纸张颗粒
  const grain = getGrainTile(19, 128);
  if (grain) {
    const pattern = ctx.createPattern(grain, 'repeat');
    if (pattern) {
      ctx.save();
      ctx.globalAlpha = 0.045;
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, safeW, safeH);
      ctx.restore();
    }
  }

  // 4. 细微纸张纤维、划痕与图纸边框角标
  const rand = rngFrom(1337);
  ctx.save();
  for (let i = 0; i < 14; i++) {
    const y = rand() * safeH;
    const x = rand() * safeW * 0.78;
    const len = safeW * (0.08 + rand() * 0.24);
    ctx.strokeStyle = `rgba(235, 226, 204, ${0.014 + rand() * 0.022})`;
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + len, y + (rand() - 0.5) * 4);
    ctx.stroke();
  }
  for (let i = 0; i < 8; i++) {
    const x = rand() * safeW;
    const y = rand() * safeH;
    ctx.fillStyle = `rgba(235, 226, 204, ${0.02 + rand() * 0.025})`;
    ctx.beginPath();
    ctx.arc(x, y, 0.5 + rand() * 1.2, 0, TAU);
    ctx.fill();
  }

  // 四角轻微墨渍与图纸裁切暗角
  const corners = [
    [0, 0],
    [safeW, 0],
    [0, safeH],
    [safeW, safeH],
  ];
  for (const [x, y] of corners) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, Math.min(safeW, safeH) * 0.24);
    g.addColorStop(0, 'rgba(6, 6, 8, 0.2)');
    g.addColorStop(1, 'rgba(6, 6, 8, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, safeW, safeH);
  }
  ctx.restore();

  return canvas;
}

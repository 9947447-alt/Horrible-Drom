// 2D 俯视手绘线稿风特效系统：
// 装饰性炮台弹道、化学反应环爆、破门火花、伤害飘字、屏幕震动。
// 严格只读消费 state.fx（绝不修改 state.fx）；禁用 iso.js；严格遵守 reducedMotion。

import {
  TAU, clamp, lerp, hash01, rgba, easeOutCubic, easeOutBack, smoothNoise,
} from './util.js';
import { worldToScreen } from './layout.js';
import {
  drawGlow, drawText, roundRect, boltPath, dot, FONT_SANS,
} from './paint.js';
import { getBuildingMuzzle } from './buildings.js';
import { nightmareBodyCenter } from './nightmares.js';
import {
  CONFIG, getAcidStage, getBuildingStats, getDeviceStats, getNightmare, getRoom, getRoomFloorMeta, getRunDifficultyProfile, getSeriesStage, getTargetWorldPos, isPointInTowerRange, isSeriesTowerType, localToWorld,
} from '../content/index.js';
import { FX_STYLE, getNightmareLook } from './themes.js';

const MAX_PARTICLES = 300;
const MAX_PROJECTILES = 72;
const MAX_RINGS = 28;
const MAX_BEAMS = 32;

function getView(env) {
  return env?.view || env?.layout || { cssW: 1280, cssH: 720, camX: 18, camY: 12, zoom: 1, tilePx: 48 };
}

function createParticle() {
  return {
    active: false,
    x: 0, y: 0, vx: 0, vy: 0, drag: 0.9,
    life: 0, maxLife: 1, size: 3, color: '#f3e7cf',
    shape: 'dot', additive: false, alpha: 1, seed: 0,
  };
}

export function createFxSystem() {
  const particles = Array.from({ length: MAX_PARTICLES }, createParticle);
  const projectiles = Array.from({ length: MAX_PROJECTILES }, () => ({
    active: false, x: 0, y: 0, sx: 0, sy: 0, tx: 0, ty: 0,
    t: 0, dur: 0.3, color: '#fff', size: 4, kind: 'droplet',
    trail: 0, seed: 1, targetId: null, spin: 0,
  }));
  const rings = Array.from({ length: MAX_RINGS }, () => ({
    active: false, x: 0, y: 0, r: 0, maxR: 40,
    life: 0, maxLife: 0.4, color: '#ffc75a', width: 2, fill: false,
  }));
  const beams = Array.from({ length: MAX_BEAMS }, () => ({
    active: false, x1: 0, y1: 0, x2: 0, y2: 0,
    life: 0, maxLife: 0.16, color: '#ff9ab5', width: 2, seed: 1, jagged: 6,
  }));

  const fireTimers = new Map();
  const seenIds = new Set();
  const pulses = { door: 0, boss: new Map(), screen: 0 };

  let shakeAmp = 0;
  let shakeSeed = 1;
  let particleCursor = 0;
  let simTime = 0;
  let shakeSettingDisabled = false;

  // ---------------- 粒子 / 环 / 光束 ----------------

  function spawnParticle(x, y, opts = {}) {
    let slot = null;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const idx = (particleCursor + i) % MAX_PARTICLES;
      if (!particles[idx].active) {
        slot = particles[idx];
        particleCursor = (idx + 1) % MAX_PARTICLES;
        break;
      }
    }
    if (!slot) {
      slot = particles[particleCursor];
      particleCursor = (particleCursor + 1) % MAX_PARTICLES;
    }
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.vx = opts.vx ?? 0;
    slot.vy = opts.vy ?? 0;
    slot.drag = opts.drag ?? 0.9;
    slot.maxLife = opts.life ?? 0.5;
    slot.life = slot.maxLife;
    slot.size = opts.size ?? 2.8;
    slot.color = opts.color ?? '#f3e7cf';
    slot.shape = opts.shape ?? 'dot';
    slot.additive = Boolean(opts.additive);
    slot.alpha = opts.alpha ?? 1;
    slot.seed = opts.seed ?? 1;
    return slot;
  }

  function spawnBurst(x, y, opts = {}) {
    const n = opts.count ?? 8;
    const color = opts.color ?? '#ffc75a';
    const speed = opts.speed ?? 80;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + (opts.angle ?? 0) + (hash01(i, 3) - 0.5) * 0.6;
      const spd = speed * (0.45 + hash01(i, 4) * 0.85);
      spawnParticle(x, y, {
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: (opts.life ?? 0.45) * (0.65 + hash01(i, 5) * 0.6),
        size: (opts.size ?? 2.4) * (0.6 + hash01(i, 6) * 0.8),
        color,
        shape: opts.shape ?? 'dot',
        additive: opts.additive ?? true,
        drag: opts.drag ?? 0.88,
        seed: i,
      });
    }
  }

  function spawnRing(x, y, opts = {}) {
    const ring = rings.find((r) => !r.active);
    if (!ring) return;
    ring.active = true;
    ring.x = x;
    ring.y = y;
    ring.r = opts.startR ?? 4;
    ring.maxR = opts.maxR ?? 36;
    ring.life = ring.maxLife = opts.life ?? 0.35;
    ring.color = opts.color ?? '#ffc75a';
    ring.width = opts.width ?? 2;
    ring.fill = Boolean(opts.fill);
  }

  function spawnBeam(x1, y1, x2, y2, opts = {}) {
    const beam = beams.find((b) => !b.active);
    if (!beam) return;
    beam.active = true;
    beam.x1 = x1;
    beam.y1 = y1;
    beam.x2 = x2;
    beam.y2 = y2;
    beam.life = beam.maxLife = opts.life ?? 0.16;
    beam.color = opts.color ?? '#ff9ab5';
    beam.width = opts.width ?? 2;
    beam.seed = opts.seed ?? 1;
    beam.jagged = opts.jagged ?? 6;
  }

  function addShake(amount) {
    shakeAmp = Math.min(12, shakeAmp + amount);
    shakeSeed = (shakeSeed * 17 + 13) % 9999;
  }

  function pulseBoss(id, amount) {
    if (!id) return;
    pulses.boss.set(id, Math.min(1, (pulses.boss.get(id) || 0) + amount));
  }

  // ---------------- state.fx 位置解析（严格只读） ----------------

  function resolveItemScreenPos(env, item) {
    const view = getView(env);
    const state = env?.state;
    const roomId = state?.player?.roomId || state?.roomId || env?.room?.id || null;
    const space = item.space || 'tile';

    if (space === 'tile') {
      const room = roomId ? getRoom(roomId) : getRoom(null);
      const wp = localToWorld(room, { x: item.x ?? 0, y: item.y ?? 0 });
      return worldToScreen(view, wp.x, wp.y);
    }
    if (space === 'world') {
      return worldToScreen(view, item.x ?? 0, item.y ?? 0);
    }
    if (space === 'door') {
      const meta = roomId ? getRoomFloorMeta(roomId) : null;
      const doorPt = meta?.doorPointWorld || state?.doorPoint || { x: 17, y: 11 };
      const outPt = meta?.doorOutsideWorld;
      const anchor = item.kind === 'damage' && outPt
        ? { x: lerp(doorPt.x, outPt.x, 0.72), y: lerp(doorPt.y, outPt.y, 0.72) }
        : doorPt;
      const spreadX = item.kind === 'damage' ? (hash01(item.id || item.bornAt || 1) - 0.5) * 0.55 : 0;
      const ox = (Math.abs(item.x || 0) <= 2 ? (item.x || 0) * 0.4 : 0) + spreadX;
      const oy = Math.abs(item.y || 0) <= 2 ? (item.y || 0) * 0.4 : 0;
      return worldToScreen(view, anchor.x + ox, anchor.y + oy);
    }
    if (space === 'boss') {
      const visuals = env?.nightmareVisuals || [];
      if (visuals.length) {
        const idx = Math.abs(Math.round(item.y || 0)) % visuals.length;
        const v = visuals[idx];
        const c = nightmareBodyCenter(v);
        const sc = (view.tilePx || 48) / 48;
        const spread = (hash01(item.id || String(item.id || '').length, 7) - 0.5) * 34 * sc;
        const offsetY = item.kind === 'damage'
          ? (v.radius + 36 * sc)
          : v.radius * 0.9;
        return { x: c.x + spread, y: c.y - offsetY };
      }
      const n = state?.activeNightmares?.[0];
      if (n?.pos) return worldToScreen(view, n.pos.x, n.pos.y);
      return { x: (view.cssW || 1280) * 0.5, y: (view.cssH || 720) * 0.4 };
    }

    // screen
    const cssW = view.cssW || 1280;
    const cssH = view.cssH || 720;
    const rawX = Number(item.x) || 0;
    const rawY = Number(item.y) || 0;
    const sx = Math.abs(rawX) <= 1 ? (rawX === 0 ? 0.5 : rawX) * cssW : rawX;
    const sy = Math.abs(rawY) <= 1 ? (rawY === 0 ? 0.24 : rawY) * cssH : rawY;
    return { x: clamp(sx, 24, cssW - 24), y: clamp(sy, 28, cssH - 28) };
  }

  function emitNightmareSkillBurst(env, item, s, reduced) {
    const visuals = env?.nightmareVisuals || [];
    if (!visuals.length) return;
    const text = String(item.text || '');
    const target =
      visuals.find((v) => {
        const def = getNightmare(v?.n?.type);
        return def && (def.name === text || (def.skillNames || []).includes(text) || def.accent === item.color);
      }) || visuals[0];
    if (!target) return;

    const c = nightmareBodyCenter(target);
    const type = target.n?.type;
    const look = getNightmareLook(type);
    const color = item.color || look.accent;

    spawnRing(c.x, c.y, {
      startR: 8 * s,
      maxR: (reduced ? 32 : 46) * s,
      color,
      width: 2.2 * s,
      life: 0.48,
    });

    if (type === 'benzene') {
      const rays = reduced ? 2 : 3;
      for (let i = 0; i < rays; i++) {
        const a = (i / rays) * TAU + (simTime * 0.7);
        spawnBeam(c.x, c.y, c.x + Math.cos(a) * 38 * s, c.y + Math.sin(a) * 38 * s, {
          color: look.arc || color,
          width: 1.6 * s,
          life: 0.22,
          seed: Math.floor(simTime * 10) + i * 7,
          jagged: 6 * s,
        });
      }
    } else if (type === 'mercury') {
      spawnRing(c.x, c.y, {
        startR: 12 * s,
        maxR: (reduced ? 24 : 34) * s,
        color: look.spec || '#ffffff',
        width: 1.4 * s,
        life: 0.36,
      });
      spawnBurst(c.x, c.y, {
        count: reduced ? 4 : 8,
        color,
        speed: 78 * s,
        size: 2.3 * s,
        life: 0.42,
      });
    } else if (type === 'hydrogen_sulfide' || type === 'formaldehyde') {
      spawnBurst(c.x, c.y, {
        count: reduced ? 4 : 9,
        color,
        speed: 55 * s,
        size: 3.1 * s,
        life: 0.55,
        shape: 'ring',
        additive: false,
      });
    } else if (type === 'carbon_monoxide') {
      spawnBurst(c.x, c.y, {
        count: reduced ? 4 : 8,
        color: look.tear || color,
        speed: 110 * s,
        size: 2.4 * s,
        life: 0.34,
        shape: 'streak',
      });
    } else {
      spawnBurst(c.x, c.y, {
        count: reduced ? 5 : 10,
        color: look.flameHot || color,
        speed: 88 * s,
        size: 2.5 * s,
        life: 0.44,
        shape: 'streak',
      });
    }
  }

  // ---------------- 同步 state.fx ----------------

  function sync(env) {
    const state = env?.state;
    if (!state) return;
    shakeSettingDisabled = state.settings?.shake === false;
    const reduced = Boolean(env.reducedMotion || state.settings?.reducedMotion);
    const view = getView(env);
    const s = (view.tilePx || 48) / 48;

    const fxList = Array.isArray(state.fx) ? state.fx : [];
    const liveIds = new Set();

    for (const item of fxList) {
      if (!item) continue;
      const id = item.id ?? `${item.bornAt}|${item.text}|${item.kind}`;
      liveIds.add(id);
      if (seenIds.has(id)) continue;
      seenIds.add(id);

      const kind = item.kind || 'text';
      const pos = resolveItemScreenPos(env, item);

      if (kind === 'damage') {
        if (item.space === 'door') {
          pulses.door = 1;
          if (!reduced) addShake(2.0);
          spawnBurst(pos.x, pos.y, {
            count: reduced ? 4 : 9,
            color: '#ff8d6b',
            speed: 95 * s,
            size: 2.2 * s,
            life: 0.35,
            shape: 'streak',
          });
        } else if (item.space === 'boss') {
          if (!reduced) addShake(0.9);
          for (const v of env.nightmareVisuals || []) {
            if (v?.n?.id) pulseBoss(v.n.id, 0.28);
          }
        }
      } else if (kind === 'bomb_blast') {
        const blastR = Math.max(24 * s, (item.radius || 1.8) * (view.tilePx || 48));
        if (!reduced) addShake(2.4);
        spawnRing(pos.x, pos.y, {
          startR: 6 * s,
          maxR: blastR,
          color: item.color || '#ffd15c',
          width: 2.8 * s,
          life: 0.42,
        });
        spawnRing(pos.x, pos.y, {
          startR: 4 * s,
          maxR: blastR * 0.72,
          color: '#72d8ff',
          width: 2.0 * s,
          life: 0.30,
        });
        spawnBurst(pos.x, pos.y, {
          count: reduced ? 6 : 18,
          color: item.color || '#ffd15c',
          speed: 145 * s,
          size: 2.7 * s,
          life: 0.42,
          shape: 'streak',
        });
        spawnBurst(pos.x, pos.y, {
          count: reduced ? 3 : 8,
          color: '#8ee6ff',
          speed: 95 * s,
          size: 2.2 * s,
          life: 0.32,
        });
      } else if (kind === 'reaction') {
        if (!reduced) addShake(0.6);
        spawnRing(pos.x, pos.y, {
          maxR: 38 * s,
          color: item.color || '#ffc75a',
          width: 2 * s,
          life: 0.45,
        });
        spawnBurst(pos.x, pos.y, {
          count: reduced ? 5 : 10,
          color: item.color || '#ffc75a',
          speed: 75 * s,
          size: 2.2 * s,
          life: 0.45,
        });
      } else if (kind === 'skill') {
        if (!reduced) addShake(2.5);
        pulses.screen = reduced ? 0.4 : 1;
        if (item.space !== 'screen') {
          spawnRing(pos.x, pos.y, {
            maxR: 42 * s,
            color: item.color || '#ffc75a',
            width: 2.2 * s,
            life: 0.45,
          });
        } else {
          emitNightmareSkillBurst(env, item, s, reduced);
        }
      }
    }

    if (seenIds.size > 240) {
      for (const id of [...seenIds]) {
        if (!liveIds.has(id)) seenIds.delete(id);
      }
    }
  }

  // ---------------- 装饰性弹道发射 ----------------

  function pickTarget(env, room, b, fromScreen, rangeTiles) {
    const visuals = env?.nightmareVisuals || [];
    let best = null;
    let bestPriority = Infinity;
    let bestD = Infinity;
    for (const v of visuals) {
      if (!v || v.hidden) continue;
      const inRange = isPointInTowerRange(
        room,
        b.tile,
        rangeTiles || 4,
        getTargetWorldPos(v.n),
        {
          isOwnDoorAttack: v.n?.state === 'attack' && v.n?.targetRoomId === room.id,
          targetRadius: CONFIG.boarding.nightmareCollisionRadius,
        },
      );
      if (!inRange) continue;
      const c = nightmareBodyCenter(v);
      const d = Math.hypot(c.x - fromScreen.x, c.y - fromScreen.y);
      const priority = v.n?.targetRoomId === room.id ? 0 : 1;
      if (priority < bestPriority || (priority === bestPriority && d < bestD)) {
        bestPriority = priority;
        bestD = d;
        best = { v, c };
      }
    }
    return best;
  }

  function fireInterval(b) {
    try {
      const st = getBuildingStats(b);
      if (st && st.interval) return st.interval;
    } catch { /* ignore */ }
    return b.type === 'oxid' ? 1.35 : b.type === 'chelate' ? 0.9 : 1.0;
  }

  function updateCosmeticFire(env, dt) {
    const state = env?.state;
    if (!state || state.screen !== 'game') return;
    if (state.phase !== 'night' && state.phase !== 'victory') return;

    const groups = [];
    if (state.player?.inBed && state.player?.roomId && Array.isArray(state.buildings) && state.buildings.length) {
      groups.push({ room: getRoom(state.player.roomId), buildings: state.buildings });
    }
    for (const rm of state.roommates || []) {
      if (!rm || !rm.alive || !rm.inBed || !rm.roomId) continue;
      if (!Array.isArray(rm.buildings) || !rm.buildings.length) continue;
      groups.push({ room: getRoom(rm.roomId), buildings: rm.buildings });
    }
    if (!groups.length) return;

    const simNow = env.simNow ?? env.now ?? 0;
    const view = getView(env);
    const tilePx = view.tilePx || 48;
    const s = tilePx / 48;
    let fired = 0;

    for (const group of groups) {
      const { room, buildings } = group;
      if (!room) continue;
      for (const b of buildings) {
        if (!b || !b.tile) continue;
        if (
          b.type !== 'acid'
          && b.type !== 'oxid'
          && b.type !== 'chelate'
          && b.type !== 'cryo_turret'
          && b.type !== 'tesla_coil'
        ) continue;
        if (typeof b.disabledUntil === 'number' && b.disabledUntil > simNow) continue;
        if (typeof b.overheat === 'number' && b.overheat > 0) continue;

        let entry = fireTimers.get(b.id);
        if (!entry) {
          entry = { next: simNow + hash01(b.tile.x, b.tile.y, 7) * 0.7 };
          fireTimers.set(b.id, entry);
        }
        if (simNow < entry.next) continue;
        if (fired >= 16) break;

        const wp = localToWorld(room, b.tile);
        const from = worldToScreen(view, wp.x, wp.y);
        const st = (() => {
          try { return getBuildingStats(b); } catch { return null; }
        })();
        let effectiveRange = st?.range || 4;
        for (const other of buildings) {
          if (other?.type === 'prism_relay' && other.tile) {
            if (Math.hypot(other.tile.x - b.tile.x, other.tile.y - b.tile.y) <= 1.55) {
              effectiveRange += getDeviceStats('prism_relay', other.level || 1).rangeBonus || 0;
            }
          }
        }
        const target = pickTarget(env, room, b, from, effectiveRange);
        if (!target) {
          entry.next = simNow + 0.25;
          continue;
        }

        if (b.type === 'tesla_coil' || b.type === 'chelate') {
          const muzzle = getBuildingMuzzle(view, b, target.c, room);
          const stageColor = b.type === 'chelate' ? getSeriesStage('chelate', b.stage || 1).accent : '#ff9ab5';
          const beamColor = b.type === 'tesla_coil' ? '#8ce8ff' : stageColor;
          spawnBeam(muzzle.x, muzzle.y, target.c.x, target.c.y, {
            color: beamColor,
            width: (b.type === 'tesla_coil' ? 2.2 : 2) * s,
            life: 0.16,
            seed: Math.floor(simNow * 30) % 9999,
            jagged: b.type === 'tesla_coil' ? 7 : b.type === 'chelate' ? 2 : 5,
          });
          pulseBoss(target.v.n?.id, 0.3);
          const chainLimit = b.type === 'tesla_coil'
            ? Math.max(1, (st?.chainTargets || 2) - 1)
            : b.type === 'chelate'
              ? Math.max(1, st?.chains || 1)
              : 1;
          const others = (env.nightmareVisuals || []).filter((v) => v !== target.v && !v.hidden).slice(0, chainLimit);
          let prevPos = target.c;
          for (let ci = 0; ci < others.length; ci += 1) {
            const ov = others[ci];
            const c2 = nightmareBodyCenter(ov);
            spawnBeam(prevPos.x, prevPos.y, c2.x, c2.y, {
              color: beamColor,
              width: 1.5 * s,
              life: 0.17,
              seed: (Math.floor(simNow * 30) + 7 + ci * 13) % 9999,
              jagged: 6,
            });
            pulseBoss(ov.n?.id, 0.2);
            prevPos = c2;
          }
        } else {
          const proj = projectiles.find((p) => !p.active);
          if (proj) {
            const muzzle = getBuildingMuzzle(view, b, target.c, room);
            const stage = b.stage || 1;
            const color = b.type === 'cryo_turret'
              ? '#7cd8ff'
              : isSeriesTowerType(b.type)
                ? getSeriesStage(b.type, stage).accent
                : getAcidStage(stage).accent;
            const distPx = Math.hypot(target.c.x - muzzle.x, target.c.y - muzzle.y);
            proj.active = true;
            proj.x = proj.sx = muzzle.x;
            proj.y = proj.sy = muzzle.y;
            proj.tx = target.c.x;
            proj.ty = target.c.y;
            proj.t = 0;
            proj.dur = clamp(distPx / (380 * s), 0.14, 0.42);
            proj.color = color;
            proj.size = (b.type === 'cryo_turret' ? 4.2 : b.type === 'oxid' ? 4.2 + stage * 0.28 : 3.4 + stage * 0.25) * s;
            proj.kind = b.type === 'oxid'
              ? 'fireball'
              : b.type === 'cryo_turret'
                ? 'frost'
                : stage === 2 ? 'bubble' : stage >= 5 ? 'spray' : 'droplet';
            proj.trail = 0;
            proj.seed = Math.floor(simNow * 100);
            proj.targetId = target.v.n?.id || null;
            proj.spin = 0;
          }
        }

        entry.next = simNow + fireInterval(b) * (0.9 + hash01(Math.floor(simNow * 10), fired) * 0.2);
        fired++;
      }
      if (fired >= 16) break;
    }
  }

  // ---------------- 主更新 ----------------

  function update(dt, env) {
    const d = clamp(Number(dt) || 0, 0, 0.05);
    simTime += d;
    const reduced = Boolean(env?.reducedMotion || env?.state?.settings?.reducedMotion);
    const view = getView(env);
    const s = (view.tilePx || 48) / 48;

    sync(env);
    updateCosmeticFire(env, d);

    for (const p of particles) {
      if (!p.active) continue;
      p.life -= d;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      const drag = Math.pow(p.drag, d * 60);
      p.vx *= drag;
      p.vy *= drag;
      p.x += p.vx * d;
      p.y += p.vy * d;
    }

    for (const p of projectiles) {
      if (!p.active) continue;
      p.t += d;
      const k = clamp(p.t / p.dur, 0, 1);
      const e = easeOutCubic(k);
      p.x = lerp(p.sx, p.tx, e);
      p.y = lerp(p.sy, p.ty, e);
      p.spin += d * 8;
      p.trail -= d;
      if (p.trail <= 0 && k < 0.88) {
        p.trail = 0.032;
        spawnParticle(p.x, p.y, {
          vx: (hash01(p.seed, Math.floor(p.t * 60)) - 0.5) * 14 * s,
          vy: (hash01(p.seed + 3, Math.floor(p.t * 60)) - 0.5) * 14 * s,
          life: 0.2,
          size: p.size * 0.45,
          color: p.color,
          additive: true,
        });
      }
      if (k >= 1) {
        p.active = false;
        spawnBurst(p.tx, p.ty, {
          count: p.kind === 'fireball' ? (reduced ? 6 : 12) : (reduced ? 4 : 7),
          color: p.color,
          speed: (p.kind === 'fireball' ? 120 : 80) * s,
          size: p.size * 0.5,
          life: 0.36,
        });
        if (p.kind === 'fireball' || p.kind === 'spray' || p.kind === 'frost') {
          spawnRing(p.tx, p.ty, {
            maxR: (p.kind === 'fireball' ? 28 : 18) * s,
            color: p.color,
            width: 1.8 * s,
            life: 0.3,
          });
        }
        if (p.targetId) pulseBoss(p.targetId, p.kind === 'fireball' ? 0.5 : 0.3);
      }
    }

    for (const r of rings) {
      if (!r.active) continue;
      r.life -= d;
      if (r.life <= 0) r.active = false;
    }

    for (const b of beams) {
      if (!b.active) continue;
      b.life -= d;
      if (b.life <= 0) b.active = false;
    }

    shakeAmp *= Math.exp(-6 * d);
    pulses.door *= Math.exp(-7 * d);
    pulses.screen *= Math.exp(-6 * d);
    for (const [id, v] of pulses.boss) {
      const nv = v * Math.exp(-8 * d);
      if (nv < 0.02) pulses.boss.delete(id);
      else pulses.boss.set(id, nv);
    }
  }

  function drawAlkaliBombs(ctx, env, view, s, reduced) {
    const bombs = Array.isArray(env?.state?.bombs) ? env.state.bombs : [];
    if (!bombs.length) return;
    const simNow = env?.simNow ?? env?.now ?? env?.state?.now ?? 0;
    const tilePx = view.tilePx || 48;

    for (const bomb of bombs) {
      if (!bomb || !bomb.fromWorld || !bomb.toWorld) continue;
      const createdAt = Number(bomb.createdAt) || 0;
      const sprayAt = Number(bomb.sprayAt) || (createdAt + 0.25);
      const detonateAt = Number(bomb.detonateAt) || (createdAt + 0.5);
      if (simNow > detonateAt + 0.05) continue;

      const from = worldToScreen(view, bomb.fromWorld.x, bomb.fromWorld.y);
      const to = worldToScreen(view, bomb.toWorld.x, bomb.toWorld.y);
      const radiusPx = Math.max(18 * s, (bomb.radius || 1.6) * tilePx);
      const accent = bomb.accent || '#ffd15c';
      const totalDur = Math.max(0.1, detonateAt - createdAt);
      const throwDur = Math.max(0.05, sprayAt - createdAt);

      ctx.save();
      if (simNow < sprayAt) {
        // 0 ~ 0.25s 投掷期：抛物线飞行金属块 + 落点淡色警戒范围圈
        const t = clamp((simNow - createdAt) / throwDur, 0, 1);
        const arcLift = reduced ? 0 : Math.sin(t * Math.PI) * 26 * s;
        const bx = lerp(from.x, to.x, t);
        const by = lerp(from.y, to.y, t) - arcLift;

        ctx.strokeStyle = rgba(accent, 0.36);
        ctx.lineWidth = 1.4 * s;
        ctx.setLineDash([5 * s, 4 * s]);
        ctx.beginPath();
        ctx.arc(to.x, to.y, radiusPx, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);

        drawGlow(ctx, accent, bx, by, 14 * s, 0.42);
        ctx.fillStyle = accent;
        ctx.strokeStyle = '#12151d';
        ctx.lineWidth = Math.max(1.1, 1.3 * s);
        ctx.beginPath();
        ctx.arc(bx, by, 5.2 * s, 0, TAU);
        ctx.fill();
        ctx.stroke();
        dot(ctx, bx - 1.4 * s, by - 1.4 * s, 1.6 * s, '#ffffff');
      } else {
        // 0.25 ~ 0.50s 喷水蓄爆期：高压水柱浇向落点 + 快速收缩引爆圈 + 闪烁沸腾
        const k = clamp((simNow - sprayAt) / Math.max(0.05, detonateAt - sprayAt), 0, 1);
        const pulse = reduced ? 1 : (0.75 + 0.25 * Math.sin(k * Math.PI * 6));

        ctx.fillStyle = rgba(accent, 0.08 + k * 0.14);
        ctx.strokeStyle = rgba(accent, 0.65 + k * 0.3);
        ctx.lineWidth = (1.6 + k * 1.4) * s;
        ctx.beginPath();
        ctx.arc(to.x, to.y, radiusPx, 0, TAU);
        ctx.fill();
        ctx.stroke();

        // 收缩引爆环
        ctx.strokeStyle = rgba('#8ee6ff', 0.85);
        ctx.lineWidth = 1.8 * s;
        ctx.beginPath();
        ctx.arc(to.x, to.y, Math.max(4 * s, radiusPx * (1 - k * 0.82)), 0, TAU);
        ctx.stroke();

        // 从炮台口喷射向落点的水蓝色高压水柱
        ctx.strokeStyle = rgba('#72d8ff', 0.88);
        ctx.lineWidth = (2.8 - k * 0.8) * s;
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(235,252,255,0.75)';
        ctx.lineWidth = 1.1 * s;
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
        ctx.stroke();

        // 落地沸腾金属弹
        drawGlow(ctx, accent, to.x, to.y, (16 + k * 10) * s, 0.55 * pulse);
        ctx.fillStyle = k > 0.7 ? '#ffffff' : accent;
        ctx.strokeStyle = '#12151d';
        ctx.lineWidth = 1.4 * s;
        ctx.beginPath();
        ctx.arc(to.x, to.y, (5.5 + k * 2) * s, 0, TAU);
        ctx.fill();
        ctx.stroke();
        dot(ctx, to.x + 4 * s, to.y - 3 * s, 2.1 * s, '#8ee6ff');
      }
      ctx.restore();
    }
  }

  // ---------------- 世界空间绘制 ----------------

  function drawWorld(ctx, env) {
    const view = getView(env);
    const s = (view.tilePx || 48) / 48;
    const reduced = Boolean(env?.reducedMotion || env?.state?.settings?.reducedMotion);

    // 1. 苯炮台电弧
    ctx.save();
    for (const b of beams) {
      if (!b.active) continue;
      const a = clamp(b.life / b.maxLife, 0, 1);
      ctx.globalAlpha = a;
      ctx.strokeStyle = b.color;
      ctx.lineWidth = b.width;
      boltPath(ctx, b.x1, b.y1, b.x2, b.y2, b.seed, b.jagged, 7 * s);
      ctx.stroke();
    }
    ctx.restore();

    // 2. 弹道
    for (const p of projectiles) {
      if (!p.active) continue;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(Math.atan2(p.ty - p.sy, p.tx - p.sx));
      drawGlow(ctx, p.color, 0, 0, p.size * 2.4, 0.35);
      ctx.fillStyle = p.color;
      ctx.strokeStyle = '#12151d';
      ctx.lineWidth = Math.max(0.9, 1.1 * s);
      ctx.beginPath();
      ctx.ellipse(0, 0, p.size * 1.25, p.size * 0.78, 0, 0, TAU);
      ctx.fill();
      ctx.stroke();
      dot(ctx, p.size * 0.25, -p.size * 0.2, p.size * 0.26, '#ffffff');
      ctx.restore();
    }

    // 2.5 碱金属炸弹：投掷抛物线 -> 自动喷水 -> 0.5s 延迟引爆演出（严格只读 state.bombs）
    drawAlkaliBombs(ctx, env, view, s, reduced);

    // 3. 化学爆发冲击环
    ctx.save();
    for (const r of rings) {
      if (!r.active) continue;
      const k = 1 - clamp(r.life / r.maxLife, 0, 1);
      const rad = lerp(r.r, r.maxR, easeOutCubic(k));
      ctx.globalAlpha = clamp(1 - k, 0, 1) * 0.85;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.width;
      ctx.beginPath();
      ctx.arc(r.x, r.y, Math.max(1, rad), 0, TAU);
      ctx.stroke();
    }
    ctx.restore();

    // 4. 粒子
    ctx.save();
    for (const p of particles) {
      if (!p.active) continue;
      const k = clamp(p.life / p.maxLife, 0, 1);
      ctx.globalAlpha = p.alpha * k;
      ctx.fillStyle = p.color;
      if (p.shape === 'streak') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(Math.atan2(p.vy, p.vx));
        ctx.fillRect(-p.size * 2.2, -p.size * 0.4, p.size * 2.8, p.size * 0.8);
        ctx.restore();
      } else if (p.shape === 'ring') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(0.9, p.size * 0.38);
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(1, p.size * (0.7 + 0.5 * (1 - k))), 0, TAU);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.5 + 0.5 * k), 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();

    // 5. 世界空间飘字（tile / world / door / boss）+ 视野内舍友产能浮动 [图标]+x
    drawStateFxBySpace(ctx, env, false, s, reduced);
    drawVisibleRoommateYieldPops(ctx, env, view, s, reduced);
  }

  function formatCompactYield(val) {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return '';
    if (n >= 1000000) return `+${(n / 1000000).toFixed(1)}M`;
    if (n >= 10000) return `+${(n / 1000).toFixed(1)}k`;
    if (n >= 1000) return `+${(n / 1000).toFixed(2).replace(/\.?0+$/, '')}k`;
    if (n >= 10) return `+${Math.round(n)}`;
    if (Math.abs(n - Math.round(n)) < 0.05) return `+${Math.round(n)}`;
    return `+${n.toFixed(1)}`;
  }

  // 手绘矢量资源小图标：梦能为金色星晶菱形，试剂为青绿色锥形烧瓶（零 Emoji、零文字后缀）
  function drawResourceBadgeIcon(ctx, resource, cx, cy, r) {
    const closePathSafe = () => {
      if (typeof ctx.closePath === 'function') ctx.closePath();
    };
    const quadToSafe = (cpx, cpy, x, y) => {
      if (typeof ctx.quadraticCurveTo === 'function') ctx.quadraticCurveTo(cpx, cpy, x, y);
      else ctx.lineTo(x, y);
    };
    ctx.save();
    ctx.translate(cx, cy);
    if (resource === 'reagent') {
      // 锥形试剂烧瓶矢量图标
      ctx.beginPath();
      ctx.moveTo(-r * 0.34, -r * 0.95);
      ctx.lineTo(r * 0.34, -r * 0.95);
      ctx.lineTo(r * 0.34, -r * 0.32);
      ctx.lineTo(r * 0.92, r * 0.68);
      quadToSafe(r * 0.96, r * 0.95, r * 0.62, r * 0.95);
      ctx.lineTo(-r * 0.62, r * 0.95);
      quadToSafe(-r * 0.96, r * 0.95, -r * 0.92, r * 0.68);
      ctx.lineTo(-r * 0.34, -r * 0.32);
      closePathSafe();
      ctx.fillStyle = '#0f2222';
      ctx.fill();
      ctx.lineWidth = Math.max(1.0, r * 0.24);
      ctx.strokeStyle = '#63f2cf';
      ctx.stroke();

      // 瓶内荧光试剂液面
      ctx.beginPath();
      ctx.moveTo(-r * 0.56, r * 0.14);
      ctx.lineTo(r * 0.56, r * 0.14);
      ctx.lineTo(r * 0.78, r * 0.72);
      ctx.lineTo(-r * 0.78, r * 0.72);
      closePathSafe();
      ctx.fillStyle = '#63f2cf';
      ctx.fill();

      // 瓶口高光
      ctx.beginPath();
      ctx.moveTo(-r * 0.46, -r * 0.95);
      ctx.lineTo(r * 0.46, -r * 0.95);
      ctx.strokeStyle = '#dcfff6';
      ctx.lineWidth = Math.max(1.0, r * 0.24);
      ctx.stroke();
    } else {
      // 梦能金色菱晶矢量图标
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.02);
      ctx.lineTo(r * 0.86, 0);
      ctx.lineTo(0, r * 1.02);
      ctx.lineTo(-r * 0.86, 0);
      closePathSafe();
      ctx.fillStyle = '#ffd86b';
      ctx.fill();
      ctx.lineWidth = Math.max(1.0, r * 0.24);
      ctx.strokeStyle = '#141008';
      ctx.stroke();

      // 内部高光星芒
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.58);
      ctx.lineTo(r * 0.36, 0);
      ctx.lineTo(0, r * 0.58);
      ctx.lineTo(-r * 0.36, 0);
      closePathSafe();
      ctx.fillStyle = '#fff6d6';
      ctx.fill();
    }
    ctx.restore();
  }

  function drawYieldBadge(ctx, x, y, resource, text, size, alpha) {
    if (!text || alpha <= 0.02) return;
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.font = `800 ${size}px ${FONT_SANS}`;
    const textW = ctx.measureText(text).width;
    const iconR = clamp(size * 0.44, 4.2, 7.2);
    const gap = Math.max(3, size * 0.24);
    const totalW = iconR * 2 + gap + textW;
    const padX = Math.max(5, size * 0.42);
    const pillW = totalW + padX * 2;
    const pillH = size * 1.48;
    const accent = resource === 'reagent' ? '#63f2cf' : '#ffd86b';

    roundRect(ctx, x - pillW * 0.5, y - pillH * 0.5, pillW, pillH, pillH * 0.5, 'rgba(10, 13, 18, 0.78)');
    ctx.strokeStyle = rgba(accent, 0.58);
    ctx.lineWidth = 1;
    ctx.stroke();

    const leftX = x - totalW * 0.5;
    drawResourceBadgeIcon(ctx, resource, leftX + iconR, y, iconR);
    drawText(ctx, text, leftX + iconR * 2 + gap, y + 0.5, {
      align: 'left',
      size,
      weight: 800,
      color: accent,
      stroke: 'rgba(8, 10, 16, 0.92)',
      strokeWidth: Math.max(2, size * 0.2),
    });
    ctx.restore();
  }

  function drawVisibleRoommateYieldPops(ctx, env, view, s, reduced) {
    const state = env?.state;
    if (!state || state.screen !== 'game' || (state.phase !== 'prep' && state.phase !== 'night')) return;
    const roommates = Array.isArray(state.roommates) ? state.roommates : [];
    if (!roommates.length) return;
    const vp = view?.viewportWorld;
    const simNow = env?.simNow ?? env?.now ?? state.now ?? 0;
    const diff = getRunDifficultyProfile(state);
    const econMult = (diff.economyMult || 1) * (state.dailyEffects?.economyMult || 1) * (CONFIG.roommates.economyMult || 1);
    const size = clamp(10.5 * s, 8.5, 13.5);
    const cycle = 1.25;

    const emitVisual = (wx, wy, resource, amount, phaseOffset) => {
      if (!(amount > 0)) return;
      if (vp && (wx < vp.minX - 1 || wx > vp.maxX + 1 || wy < vp.minY - 1 || wy > vp.maxY + 1)) return;
      const t = ((simNow + phaseOffset) % cycle) / cycle;
      const ageK = clamp(t, 0, 1);
      const alpha = ageK < 0.14 ? ageK / 0.14 : (ageK > 0.68 ? 1 - (ageK - 0.68) / 0.32 : 1);
      const rise = (reduced ? 6 : easeOutCubic(ageK) * 20) * s;
      const screenPos = worldToScreen(view, wx, wy);
      drawYieldBadge(ctx, screenPos.x, screenPos.y - rise, resource, formatCompactYield(amount), size, alpha * 0.92);
    };

    for (let rIdx = 0; rIdx < roommates.length; rIdx += 1) {
      const rm = roommates[rIdx];
      if (!rm || !rm.alive || !rm.inBed || !rm.roomId) continue;
      const room = getRoom(rm.roomId);
      const meta = getRoomFloorMeta(rm.roomId);
      if (!room || !meta) continue;
      if (vp) {
        const minX = room.origin.x - 1;
        const maxX = room.origin.x + room.w + 1;
        const minY = room.origin.y - 1;
        const maxY = room.origin.y + room.h + 1;
        if (maxX < vp.minX || minX > vp.maxX || maxY < vp.minY || minY > vp.maxY) continue;
      }

      const bedRate = (CONFIG.bed.income[rm.bedLevel || 1] || 4) * econMult;
      emitVisual(meta.bedCenterWorld.x, meta.bedWorldRect.y - 0.15, 'dream', bedRate * cycle, rIdx * 0.21);

      for (let bIdx = 0; bIdx < (rm.buildings || []).length; bIdx += 1) {
        const b = rm.buildings[bIdx];
        if (!b || !b.tile || (b.disabledUntil || 0) > simNow) continue;
        if (b.type === 'dream_mine') {
          const wp = localToWorld(room, { x: b.tile.x, y: b.tile.y - 0.25 });
          const rate = (getDeviceStats('dream_mine', b.level || 1).dreamPerSec || 0) * econMult;
          emitVisual(wp.x, wp.y, 'dream', rate * cycle, rIdx * 0.21 + (bIdx + 1) * 0.19);
        } else if (b.type === 'analyzer') {
          const wp = localToWorld(room, { x: b.tile.x, y: b.tile.y - 0.25 });
          const rate = (getDeviceStats('analyzer', b.level || 1).reagentPerSec || 0) * econMult;
          emitVisual(wp.x, wp.y, 'reagent', rate * cycle, rIdx * 0.21 + (bIdx + 1) * 0.19);
        }
      }
    }
  }

  // ---------------- 屏幕空间绘制 ----------------

  function drawScreen(ctx, env) {
    const view = getView(env);
    const cssW = view.cssW || 1280;
    const cssH = view.cssH || 720;
    const s = (view.tilePx || 48) / 48;
    const reduced = Boolean(env?.reducedMotion || env?.state?.settings?.reducedMotion);

    if (pulses.door > 0.04) {
      ctx.save();
      ctx.globalAlpha = pulses.door * (reduced ? 0.06 : 0.14);
      const g = ctx.createRadialGradient(
        cssW * 0.5, cssH * 0.5, Math.min(cssW, cssH) * 0.25,
        cssW * 0.5, cssH * 0.5, Math.max(cssW, cssH) * 0.72,
      );
      g.addColorStop(0, 'rgba(255,80,60,0)');
      g.addColorStop(1, 'rgba(255,70,50,1)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, cssW, cssH);
      ctx.restore();
    }

    if (pulses.screen > 0.04) {
      ctx.save();
      ctx.fillStyle = `rgba(255,236,206,${pulses.screen * (reduced ? 0.025 : 0.06)})`;
      ctx.fillRect(0, 0, cssW, cssH);
      ctx.restore();
    }

    // 屏幕空间飘字（space === 'screen'）
    drawStateFxBySpace(ctx, env, true, s, reduced);
  }

  function drawStateFxBySpace(ctx, env, screenOnly, s, reduced) {
    const fxList = Array.isArray(env?.state?.fx) ? env.state.fx : [];
    if (!fxList.length) return;
    const simNow = env?.simNow ?? env?.now ?? 0;

    for (const item of fxList) {
      if (!item) continue;
      const isScreen = item.space === 'screen';
      if (isScreen !== screenOnly) continue;

      const born = typeof item.bornAt === 'number' ? item.bornAt : simNow;
      const ttl = typeof item.ttl === 'number' ? item.ttl : 1.0;
      const age = simNow - born;
      if (age < 0 || age > ttl) continue;

      const k = clamp(age / ttl, 0, 1);
      const text = String(item.text ?? '');
      if (!text) continue;
      const kind = item.kind || 'text';
      const color = item.color || (kind === 'damage' ? '#f3e7cf' : '#ffc75a');
      const pos = resolveItemScreenPos(env, item);

      ctx.save();
      if (kind === 'yield') {
        const pop = reduced ? 1 : easeOutBack(clamp(age / 0.14, 0, 1));
        const rise = (reduced ? 7 : easeOutCubic(k) * 24) * (screenOnly ? 1 : s);
        const alpha = k > 0.68 ? 1 - (k - 0.68) / 0.32 : Math.min(1, age / 0.1);
        const size = clamp(11.5 * (screenOnly ? 1 : s), 9.5, 15);
        ctx.translate(pos.x, pos.y - rise);
        ctx.scale(pop, pop);
        drawYieldBadge(ctx, 0, 0, item.resource || 'dream', text, size, alpha);
      } else if (kind === 'damage') {
        const numVal = Math.abs(Number(text.replace(/[^0-9.]/g, ''))) || 0;
        const magnitudeBoost = numVal >= 100000 ? 1.38 : (numVal >= 10000 ? 1.24 : (numVal >= 1000 ? 1.12 : 1.0));
        const pop = reduced ? 1 : easeOutBack(clamp(age / 0.15, 0, 1));
        const rise = easeOutCubic(k) * FX_STYLE.damage.rise * (screenOnly ? 1 : s);
        const alpha = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
        const size = clamp(14 * magnitudeBoost * (screenOnly ? 1 : s), 11, 26);
        ctx.globalAlpha = clamp(alpha, 0, 1);
        ctx.translate(pos.x, pos.y - rise);
        ctx.scale(pop, pop);
        drawText(ctx, text, 0, 0, {
          size,
          weight: 800,
          color,
          stroke: 'rgba(8,10,16,0.9)',
          strokeWidth: Math.max(2.5, size * 0.25),
        });
      } else if (kind === 'skill' || kind === 'reaction') {
        const alpha = k > 0.65 ? 1 - (k - 0.65) / 0.35 : Math.min(1, age / 0.12);
        const rise = easeOutCubic(k) * FX_STYLE.skill.rise * (screenOnly ? 1 : s);
        const size = clamp(12 * (screenOnly ? 1 : s), 10, 15);
        ctx.globalAlpha = clamp(alpha, 0, 1);
        ctx.font = `700 ${size}px ${FONT_SANS}`;
        const tw = ctx.measureText(text).width;
        const w = tw + 18;
        const h = size * 1.9;
        const bx = pos.x;
        const by = pos.y - rise;
        roundRect(ctx, bx - w * 0.5, by - h * 0.5, w, h, 6, 'rgba(11,15,22,0.88)');
        ctx.strokeStyle = rgba(color, 0.78);
        ctx.lineWidth = 1.2;
        ctx.stroke();
        drawText(ctx, text, bx, by + 0.5, { size, color, weight: 700 });
      } else {
        const alpha = k > 0.65 ? 1 - (k - 0.65) / 0.35 : 1;
        const rise = easeOutCubic(k) * FX_STYLE.text.rise * (screenOnly ? 1 : s);
        const size = clamp(11.5 * (screenOnly ? 1 : s), 9, 14);
        ctx.globalAlpha = clamp(alpha, 0, 1);
        drawText(ctx, text, pos.x, pos.y - rise, {
          size,
          weight: 600,
          color,
          stroke: 'rgba(8,10,16,0.85)',
          strokeWidth: 3,
        });
      }
      ctx.restore();
    }
  }

  // ---------------- 屏幕震动 ----------------

  function getShake(reducedMotionOrEnv) {
    const isObj = reducedMotionOrEnv && typeof reducedMotionOrEnv === 'object';
    const reduced = isObj
      ? Boolean(reducedMotionOrEnv.reducedMotion || reducedMotionOrEnv.state?.settings?.reducedMotion)
      : Boolean(reducedMotionOrEnv);
    const disabled = isObj
      ? reducedMotionOrEnv.state?.settings?.shake === false
      : shakeSettingDisabled;

    if (reduced || disabled || shakeAmp < 0.02) {
      return { x: 0, y: 0, amp: 0 };
    }
    const x = smoothNoise(simTime * 47, shakeSeed) * shakeAmp * 0.65;
    const y = smoothNoise(simTime * 43, shakeSeed + 7) * shakeAmp * 0.55;
    return { x, y, amp: shakeAmp };
  }

  return {
    reset() {
      for (const p of particles) p.active = false;
      for (const p of projectiles) p.active = false;
      for (const r of rings) r.active = false;
      for (const b of beams) b.active = false;
      fireTimers.clear();
      seenIds.clear();
      pulses.door = 0;
      pulses.screen = 0;
      pulses.boss.clear();
      shakeAmp = 0;
      simTime = 0;
      shakeSettingDisabled = false;
    },
    sync,
    update,
    drawWorld,
    drawScreen,
    getShake,
    getPulses() {
      return pulses;
    },
    addShake,
    pulseBoss,
  };
}

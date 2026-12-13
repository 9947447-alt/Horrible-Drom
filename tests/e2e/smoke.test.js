// E2E 冒烟测试：真实 headless Chrome + 本地服务，覆盖 v3.0 核心链路。
// 更完整的人工验收见 tools/qa/regress.mjs 与 docs/QA_V3.md。
//
// 运行：node --test tests/e2e/
// 若本地服务未启动（npm start）或本机没有 Chrome，测试自动跳过而不是失败。
// 可用环境变量：QA_URL（默认 http://127.0.0.1:8787）、CHROME_PATH。

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { openBrowser, CHROME, sleepMs } from '../../tools/qa/browser.mjs';
import { ROOMS, REACTIONS, TOWER_SERIES, SPECIAL_TOWERS, TILE_TYPES, getFloorTile, getRoomFloorMeta } from '../../src/content/index.js';
import { computeMinimapRect } from '../../src/render/layout.js';

const META_301 = getRoomFloorMeta('room-301');
const FLOOR_TILES_301 = [];
{
  const r301 = ROOMS.find((r) => r.id === 'room-301');
  for (let y = 0; y < r301.h; y += 1) {
    for (let x = 0; x < r301.w; x += 1) {
      if (getFloorTile(META_301.origin.x + x, META_301.origin.y + y).type === TILE_TYPES.FLOOR) {
        FLOOR_TILES_301.push({ x, y });
      }
    }
  }
}

const BASE = process.env.QA_URL || 'http://127.0.0.1:8787';

async function environmentProblem() {
  if (!existsSync(CHROME)) return `Chrome 不存在：${CHROME}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const res = await fetch(`${BASE}/__health`, { signal: controller.signal });
    clearTimeout(timer);
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) return `本地服务不可用：${BASE}`;
  } catch {
    return `无法连接本地服务：${BASE}（先运行 npm start）`;
  }
  return null;
}

const problem = await environmentProblem();

test('E2E 冒烟：v3.0 真实浏览器验收', { skip: problem || false }, async (t) => {
  const browser = await openBrowser({ width: 1280, height: 720 });
  try {
    await t.test('首屏加载：UI 挂载、无 console error、无外部请求/404', async () => {
      await browser.goto(BASE, { wait: 2000 });
      assert.equal(await browser.evalJs('Boolean(document.querySelector("[data-hd-ui]"))'), true);
      assert.equal(await browser.evalJs('Boolean(document.querySelector(".screen--menu"))'), true);
      assert.deepEqual(browser.consoleErrors, []);
      assert.deepEqual(browser.exceptions, []);
      const external = browser.requests.filter((r) => {
        if (r.url.startsWith('data:')) return false;
        try { return new URL(r.url).origin !== new URL(BASE).origin; } catch { return true; }
      });
      assert.deepEqual(external.map((r) => r.url), []);
      const bad = browser.responses.filter((r) => r.status >= 400);
      assert.deepEqual(bad.map((r) => `${r.status} ${r.url}`), []);
      const favicon = browser.requests.filter((r) => /favicon/.test(r.url));
      assert.equal(favicon.length, 0, 'favicon 已内联，不应产生请求');
      const canvas = await browser.evalJs('(() => { const c = document.getElementById("game-canvas"); return { w: c.clientWidth, h: c.clientHeight }; })()');
      assert.deepEqual(canvas, { w: 1280, h: 720 });
      await browser.evalJs(`window.__qaE2E = {
        click(sel) { const el = document.querySelector(sel); if (!el) throw new Error('缺少 ' + sel); el.click(); return true; },
        state() { return window.__HORRIBLE_DORM.state; },
        snap() {
          const s = window.__HORRIBLE_DORM.state;
          return {
            screen: s.screen, phase: s.phase, paused: s.paused, roomId: s.roomId, difficulty: s.difficulty,
            inBed: Boolean(s.player && s.player.inBed),
            pos: s.player && s.player.pos ? { ...s.player.pos } : null,
            buildings: (s.buildings || []).length,
            result: s.result && s.result.outcome,
          };
        },
        worldToScreen(wx, wy) {
          const L = window.__HORRIBLE_DORM.renderer.getLayout(window.__HORRIBLE_DORM.state);
          return L && L.worldToScreen ? L.worldToScreen(wx, wy) : null;
        },
        async freeTileScreen() {
          const d = window.__HORRIBLE_DORM;
          const s = d.state;
          const L = d.renderer.getLayout(s);
          const content = await import('/src/content/index.js');
          const room = content.getRoom(s.roomId);
          for (let y = 0; y < room.h; y += 1) {
            for (let x = 0; x < room.w; x += 1) {
              if (!content.isBuildableTile(room, { x, y })) continue;
              if ((s.buildings || []).some((b) => b.tile && b.tile.x === x && b.tile.y === y)) continue;
              const p = L.projectTile(x, y);
              if (p.x < 12 || p.y < 12 || p.x > innerWidth - 12 || p.y > innerHeight - 12) continue;
              const top = document.elementFromPoint(p.x, p.y);
              if (top && top.tagName === 'CANVAS') {
                const hit = d.renderer.pickTile(p.x, p.y, s);
                if (hit && hit.tile && hit.tile.x === x && hit.tile.y === y) {
                  return { x: p.x, y: p.y, tile: hit.tile };
                }
              }
            }
          }
          return null;
        },
      }; true`);
    });

    await t.test('主流程：菜单 → 难度 → 走廊抢房 + 宿舍档案选房 → 首次教程', async () => {
      await browser.evalJs(`window.__qaE2E.click('[data-menu="start"]')`);
      await browser.waitFor(`Boolean(document.querySelector('[data-diff="normal"]'))`, { timeout: 4000 });
      await browser.evalJs(`window.__qaE2E.click('[data-diff="normal"]')`);
      await browser.evalJs(`window.__qaE2E.click('[data-diff-rooms]')`);
      await browser.waitFor(`Boolean(document.querySelector('.screen--room'))`, { timeout: 4000 });
      assert.equal(await browser.evalJs(`document.querySelectorAll('[data-room-pick]').length`), ROOMS.length);
      await browser.evalJs(`window.__qaE2E.click('[data-room-pick="room-301"]')`);
      await browser.evalJs(`window.__qaE2E.click('[data-room-confirm]')`);
      await browser.waitFor(`window.__HORRIBLE_DORM.state.screen === 'game'`, { timeout: 5000 });
      assert.equal(await browser.waitFor(`document.querySelector('.panel--tutorial') ? 'yes' : ''`, { timeout: 4000 }), 'yes');
      assert.equal(await browser.evalJs(`localStorage.getItem('hd-tutorial-seen-v1')`), '1');
      await browser.evalJs(`window.__qaE2E.click('[data-tut-skip]')`);
      await browser.waitFor(`!document.querySelector('.panel--tutorial')`, { timeout: 3000 });
      const snap = await browser.evalJs('window.__qaE2E.snap()');
      assert.equal(snap.inBed, false, '点击选房也应先进入走廊抢房，不直接躺床开局');
      assert.equal(snap.difficulty, 'normal');
      assert.equal(snap.phase, 'prep');
      assert.ok(await browser.evalJs('Boolean(window.__HORRIBLE_DORM.state.player.moveTarget)'));
      assert.ok(await browser.evalJs('window.__HORRIBLE_DORM.state.prepRemaining > 20 && window.__HORRIBLE_DORM.state.prepRemaining <= 30'));

      // 主 CTA 直接进入走廊抢房
      await browser.evalJs(`window.__HORRIBLE_DORM.goMenu(); true`);
      await browser.waitFor(`Boolean(document.querySelector('[data-menu="start"]'))`, { timeout: 4000 });
      await browser.evalJs(`window.__qaE2E.click('[data-menu="start"]')`);
      await browser.waitFor(`Boolean(document.querySelector('[data-diff-confirm]'))`, { timeout: 4000 });
      await browser.evalJs(`window.__qaE2E.click('[data-diff-confirm]')`);
      await browser.waitFor(`window.__HORRIBLE_DORM.state.screen === 'game'`, { timeout: 5000 });
      const snapDirect = await browser.evalJs('window.__qaE2E.snap()');
      assert.equal(snapDirect.inBed, false);
      assert.equal(snapDirect.roomId, null);
    });

    await t.test('v3.0 走廊自由移动（WASD / 点击寻路）→ 走进空房上床锁门 → HUD 自动切换', async () => {
      await browser.evalJs(`window.__HORRIBLE_DORM.startRun(null, 'normal', { autoBed: false }); true`);
      await sleepMs(200);
      const s0 = await browser.evalJs('window.__qaE2E.snap()');
      assert.equal(s0.inBed, false);
      assert.equal(s0.roomId, null);
      assert.equal(await browser.evalJs(`document.querySelector('[data-ref="corridorBar"]').hidden`), false);
      assert.equal(await browser.evalJs(`document.querySelector('.hud').classList.contains('hud--corridor')`), true);

      // 1) WASD 真实按键移动
      const p0 = await browser.evalJs(`({ ...window.__HORRIBLE_DORM.state.player.pos })`);
      await browser.holdKey('d', 300);
      const p1 = await browser.evalJs(`({ ...window.__HORRIBLE_DORM.state.player.pos })`);
      assert.ok(Math.hypot(p1.x - p0.x, p1.y - p0.y) > 0.25, 'WASD 应驱动玩家在走廊产生位移');

      // 2) Canvas 点击地面寻路（点击玩家西侧走廊格，屏幕中心附近可见且可走）
      const clickPt = await browser.evalJs(`window.__qaE2E.worldToScreen(31, 19)`);
      assert.ok(clickPt && clickPt.x > 10 && clickPt.y > 10);
      await browser.click(clickPt.x, clickPt.y);
      await sleepMs(120);
      const targetAfterClick = await browser.evalJs(`({
        target: window.__HORRIBLE_DORM.state.player.moveTarget,
        pathLen: (window.__HORRIBLE_DORM.state.player.path || []).length,
      })`);
      assert.ok(targetAfterClick.target && targetAfterClick.pathLen >= 1, '点击走廊应生成寻路路径');

      // 3) 寻路走进 301 室并靠近冷凝床，按 E 上床锁门 -> HUD 自动切回防守态
      const bedPosJson = JSON.stringify(META_301.bedAccessWorld);
      await browser.evalJs(`(() => {
        const d = window.__HORRIBLE_DORM;
        const target = ${bedPosJson};
        d.moveToWorld(target);
        for (let i = 0; i < 120 && !d.state.player.inBed; i += 1) {
          d.advance(0.2);
          if (Math.hypot(d.state.player.pos.x - target.x, d.state.player.pos.y - target.y) <= 0.45) break;
        }
        return d.state.player.pos;
      })()`);
      await sleepMs(150);
      await browser.key('e');
      await browser.waitFor(`window.__HORRIBLE_DORM.state.player.inBed === true`, { timeout: 3000 });
      const boarded = await browser.evalJs(`({
        inBed: window.__HORRIBLE_DORM.state.player.inBed,
        roomId: window.__HORRIBLE_DORM.state.roomId,
        locked: window.__HORRIBLE_DORM.state.rooms['room-301']?.locked,
        corridorHidden: document.querySelector('[data-ref="corridorBar"]').hidden,
        isDefend: document.querySelector('.hud').classList.contains('hud--defend'),
        buildCards: document.querySelectorAll('.build-card').length,
      })`);
      assert.equal(boarded.inBed, true);
      assert.equal(boarded.roomId, 'room-301');
      assert.equal(boarded.locked, true);
      assert.equal(boarded.corridorHidden, true);
      assert.equal(boarded.isDefend, true);
      assert.equal(boarded.buildCards, TOWER_SERIES.length + SPECIAL_TOWERS.length);
    });

    await t.test('v3.0 画布拖拽 / 点击小地图 / 触发「回本房」聚焦', async () => {
      await browser.evalJs(`window.__HORRIBLE_DORM.focusHome({ immediate: true }); true`);
      await sleepMs(120);
      const cam0 = await browser.evalJs(`window.__HORRIBLE_DORM.renderer.getCamera()`);
      await browser.drag(640, 340, 500, 270);
      await sleepMs(120);
      const cam1 = await browser.evalJs(`window.__HORRIBLE_DORM.renderer.getCamera()`);
      assert.equal(cam1.manualPan, true, '拖拽画布应进入手动平移态');
      assert.ok(Math.hypot(cam1.x - cam0.x, cam1.y - cam0.y) > 0.5, '拖拽应移动相机视野');

      // 点击小地图右侧区域（避开左上房间）跳转视野
      const mmPt = await browser.evalJs(`(() => {
        const L = window.__HORRIBLE_DORM.renderer.getLayout(window.__HORRIBLE_DORM.state);
        const r = L && L.minimapRect;
        return r ? { x: r.x + r.w * 0.82, y: r.y + r.h * 0.72 } : null;
      })()`);
      assert.ok(mmPt, '应存在小地图矩形');
      await browser.click(mmPt.x, mmPt.y);
      await sleepMs(150);
      const cam2 = await browser.evalJs(`window.__HORRIBLE_DORM.renderer.getCamera()`);
      assert.equal(cam2.manualPan, true);
      assert.ok(Math.hypot(cam2.x - cam1.x, cam2.y - cam1.y) > 0.5, '点击小地图应跳转到对应楼层位置');

      // 点击「回本房」聚焦
      await browser.clickSelector('[data-ref="focusHomeBtn"]');
      await browser.waitFor(`window.__HORRIBLE_DORM.renderer.getCamera().manualPan === false`, { timeout: 3000 });
      const cam3 = await browser.evalJs(`window.__HORRIBLE_DORM.renderer.getCamera()`);
      assert.equal(cam3.manualPan, false);
      assert.equal(cam3.followRoomId, 'room-301');
    });

    await t.test('新版建造抽屉 / 档案检查器 / 防线中控 / 暂停 / 帮助 4 tab', async () => {
      await browser.evalJs(`window.__HORRIBLE_DORM.setDream(10000); window.__HORRIBLE_DORM.setReagent(500); true`);
      await sleepMs(200);
      const countBefore = await browser.evalJs(`window.__HORRIBLE_DORM.state.buildings.length`);

      // 桌面模式下点击空地不应误弹手机全宽建造抽屉覆盖桌面 Dock
      const emptyDeskSpot = await browser.evalJs(`window.__qaE2E.freeTileScreen()`);
      assert.ok(emptyDeskSpot, '房间内应存在空闲地板');
      await browser.click(emptyDeskSpot.x, emptyDeskSpot.y);
      await sleepMs(120);
      assert.equal(await browser.evalJs(`Boolean(document.querySelector('.mbuild-sheet')?.hidden)`), true, '桌面端点击空地不得弹出移动建造抽屉');

      // 建造抽屉：点氧化/络合主卡直接选塔建塔；点阶段角标展开多系列阶段浮层，高梦能跳变下仍可正常切换阶段与系列
      await browser.evalJs(`(() => {
        const s = window.__HORRIBLE_DORM.state;
        s.acidUnlocked = 3;
        s.oxidUnlocked = 3;
        s.chelateUnlocked = 3;
        window.__HORRIBLE_DORM.setDream(10000);
        window.__HORRIBLE_DORM.setReagent(500);
        return true;
      })()`);
      await sleepMs(160);

      // 验证高梦能跨阈值跳变下，.build-card 与 .stage-row 节点保持同一实例（不重建吞点击）
      await browser.clickSelector('.build-card[data-dock-build="acid"] [data-dock-series-badge]');
      await browser.waitFor(`(() => { const p = document.querySelector('.dock-pop'); return p && !p.hidden; })()`, { timeout: 3000 });
      await browser.evalJs(`(() => {
        window.__testDockCardRef = document.querySelector('.build-card[data-dock-build="acid"]');
        window.__testStageRowRef = document.querySelector('.dock-pop [data-dock-stage="1"]');
        window.__HORRIBLE_DORM.setDream(80);
        return true;
      })()`);
      await sleepMs(120);
      await browser.evalJs(`window.__HORRIBLE_DORM.setDream(10000); true`);
      await sleepMs(120);
      const refsPreserved = await browser.evalJs(`({
        cardSame: document.querySelector('.build-card[data-dock-build="acid"]') === window.__testDockCardRef,
        rowSame: document.querySelector('.dock-pop [data-dock-stage="1"]') === window.__testStageRowRef,
      })`);
      assert.equal(refsPreserved.cardSame, true, '资源跳变时建造卡 DOM 不应被替换');
      assert.equal(refsPreserved.rowSame, true, '资源跳变时阶段行 DOM 不应被替换');
      await browser.clickSelector('[data-dock-pop-series="oxid"]');
      await browser.waitFor(`Boolean(document.querySelector('[data-dock-pop-series="oxid"].is-active'))`, { timeout: 3000 });
      await browser.clickSelector('.dock-pop [data-dock-stage="2"]');
      await browser.waitFor(`window.__HORRIBLE_DORM.state.ui.buildMode?.type === 'oxid' && window.__HORRIBLE_DORM.state.ui.buildMode?.stage === 2`, { timeout: 3000 });
      const oxidSpot = await browser.evalJs(`window.__qaE2E.freeTileScreen()`);
      assert.ok(oxidSpot, '房间内应存在可用建造空格');
      await browser.click(oxidSpot.x, oxidSpot.y);
      await browser.waitFor(`window.__HORRIBLE_DORM.state.buildings.length === ${countBefore + 1}`, { timeout: 3000 });
      assert.equal(
        await browser.evalJs(`window.__HORRIBLE_DORM.state.buildings.some((b) => b.type === 'oxid' && b.stage === 2)`),
        true,
        '桌面抽屉应支持切换氧化系列阶段并建造',
      );
      await browser.clickSelector('[data-insp="sell"]');
      await browser.waitFor(`window.__HORRIBLE_DORM.state.buildings.length === ${countBefore}`, { timeout: 3000 });

      // 点击络合主卡直接进入建造态（不强制弹阶段遮罩），建完后再点击酸系主卡建酸塔验证升级/进阶链路
      await browser.clickSelector('.build-card[data-dock-build="chelate"]');
      await browser.waitFor(`window.__HORRIBLE_DORM.state.ui.buildMode?.type === 'chelate'`, { timeout: 3000 });
      assert.equal(await browser.evalJs(`Boolean(document.querySelector('.dock-pop')?.hidden)`), true, '点击主卡本体不应弹出遮挡房间格的阶段浮层');
      await browser.click(oxidSpot.x, oxidSpot.y);
      await browser.waitFor(`window.__HORRIBLE_DORM.state.buildings.length === ${countBefore + 1}`, { timeout: 3000 });
      await browser.clickSelector('[data-insp="sell"]');
      await browser.waitFor(`window.__HORRIBLE_DORM.state.buildings.length === ${countBefore}`, { timeout: 3000 });

      // 切回酸系阶段 I 并点选建造，测试档案检查器升级至 III 级 -> 研究进阶 -> 拆除
      await browser.clickSelector('.build-card[data-dock-build="acid"] [data-dock-series-badge="acid"]');
      await browser.waitFor(`(() => { const p = document.querySelector('.dock-pop'); return p && !p.hidden; })()`, { timeout: 3000 });
      await browser.clickSelector('.dock-pop [data-dock-stage="1"]');
      await browser.waitFor(`window.__HORRIBLE_DORM.state.ui.buildMode?.type === 'acid' && window.__HORRIBLE_DORM.state.ui.buildMode?.stage === 1`, { timeout: 3000 });
      const spot = await browser.evalJs(`window.__qaE2E.freeTileScreen()`);
      assert.ok(spot, '房间内应存在可用建造空格');
      await browser.click(spot.x, spot.y);
      await browser.waitFor(`window.__HORRIBLE_DORM.state.buildings.length === ${countBefore + 1}`, { timeout: 3000 });

      // 档案检查器：升级至 III 级 -> 研究进阶 -> 拆除
      await browser.waitFor(`!document.querySelector('.inspector').hidden`, { timeout: 3000 });
      await browser.clickSelector('[data-insp="upgrade"]');
      await browser.clickSelector('[data-insp="upgrade"]');
      await browser.waitFor(`!document.querySelector('[data-insp="evolve"]').hidden`, { timeout: 3000 });
      await browser.clickSelector('[data-insp="evolve"]');
      await sleepMs(180);
      const evolved = await browser.evalJs(`window.__HORRIBLE_DORM.state.buildings.some((b) => b.type === 'acid' && b.stage >= 2)`);
      assert.equal(evolved, true, '档案检查器应可研究进阶酸系主炮');
      await browser.clickSelector('[data-insp="sell"]');
      await browser.waitFor(`window.__HORRIBLE_DORM.state.buildings.length === ${countBefore}`, { timeout: 3000 });

      // 防线中控：床 / 门 / 维修 / 喷淋
      await browser.clickSelector('[data-act="hud.bedUpgrade"]');
      await browser.clickSelector('[data-act="hud.doorUpgrade"]');
      await browser.evalJs(`(() => { const s = window.__HORRIBLE_DORM.state; s.player.doorHp = Math.round(s.player.doorMaxHp * 0.5); s.player.showerReadyAt = 0; return true; })()`);
      await sleepMs(150);
      await browser.clickSelector('[data-act="hud.repair"]');
      await browser.evalJs(`window.__HORRIBLE_DORM.state.player.doorHp = Math.round(window.__HORRIBLE_DORM.state.player.doorMaxHp * 0.6); true`);
      await sleepMs(150);
      await browser.clickSelector('[data-act="hud.shower"]');
      const fac = await browser.evalJs(`(() => { const s = window.__HORRIBLE_DORM.state; return { bed: s.player.bedLevel, door: s.player.doorLevel, repairs: s.stats.repairs, showerAt: s.player.showerReadyAt }; })()`);
      assert.ok(fac.bed >= 2 && fac.door >= 2 && fac.repairs >= 1 && fac.showerAt > 0);

      // 暂停 / 帮助 4 tab
      await browser.key(' ');
      await browser.waitFor(`window.__HORRIBLE_DORM.state.paused === true`, { timeout: 3000 });
      assert.match(await browser.evalJs(`document.querySelector('[data-hd-overlays]').getAttribute('data-key') || ''`), /^pause/);
      await browser.key(' ');
      await browser.waitFor(`window.__HORRIBLE_DORM.state.paused === false`, { timeout: 3000 });
      await browser.evalJs(`window.__qaE2E.click('[data-act="hud.codex"]')`);
      await browser.waitFor(`document.querySelectorAll('[data-help-tab]').length === 4`, { timeout: 3000 });
      await browser.evalJs(`window.__qaE2E.click('[data-help-tab="reactions"]')`);
      assert.equal(await browser.evalJs(`document.querySelectorAll('.reaction-card').length`), REACTIONS.length);
      await browser.key('Escape');
      await browser.waitFor(`document.querySelector('[data-hd-overlays]').hidden === true`, { timeout: 3000 });
    });

    await t.test('v3.0 梦魇走廊寻路与未上床碰撞判负 → 重开', async () => {
      await browser.evalJs(`(() => {
        const d = window.__HORRIBLE_DORM;
        d.startRun(null, 'normal', { autoBed: false });
        // 先将玩家移动到西侧走廊，确保有充分走廊距离观测梦魇寻路移动，再追击碰撞
        d.moveToWorld({ x: 3, y: 12 });
        d.advance(10);
        d.advance(20.2);
        return d.state.player.pos;
      })()`);
      const nm0 = await browser.evalJs(`(() => {
        const n = window.__HORRIBLE_DORM.state.activeNightmares[0];
        return n ? { pos: { ...n.pos }, state: n.state } : null;
      })()`);
      assert.ok(nm0 && nm0.pos, '熄灯后主魇应从楼梯间苏醒');

      await browser.evalJs(`window.__HORRIBLE_DORM.advance(2.0); true`);
      const nm1 = await browser.evalJs(`(() => {
        const n = window.__HORRIBLE_DORM.state.activeNightmares[0];
        return n ? { pos: { ...n.pos }, state: n.state } : null;
      })()`);
      assert.ok(nm1 && Math.hypot(nm1.pos.x - nm0.pos.x, nm1.pos.y - nm0.pos.y) > 0.5, '梦魇应在走廊寻路移动');

      // 玩家停在走廊未上床，继续推进直至梦魇碰撞玩家判负
      await browser.evalJs(`(() => {
        const d = window.__HORRIBLE_DORM;
        for (let i = 0; i < 80 && !d.state.result; i += 1) {
          d.advance(1.5);
        }
        return d.state.phase;
      })()`);
      await browser.waitFor(`Boolean(window.__HORRIBLE_DORM.state.result)`, { timeout: 4000 });
      await browser.waitFor(`Boolean(document.querySelector('[data-result="restart"]'))`, { timeout: 4000 });
      const result = await browser.evalJs(`window.__HORRIBLE_DORM.state.result`);
      assert.equal(result.outcome, 'defeat');
      assert.ok(result.grade);

      await browser.evalJs(`window.__qaE2E.click('[data-result="restart"]')`);
      await browser.waitFor(`window.__HORRIBLE_DORM.state.phase === 'prep'`, { timeout: 4000 });
      const snap = await browser.evalJs('window.__qaE2E.snap()');
      assert.equal(snap.screen, 'game');
      assert.equal(snap.inBed, false);
      assert.equal(snap.difficulty, 'normal');

      // 严格 0 错误 / 0 外部请求 / 0 >=400 响应
      assert.deepEqual(browser.consoleErrors, []);
      assert.deepEqual(browser.exceptions, []);
      const external = browser.requests.filter((r) => {
        if (r.url.startsWith('data:')) return false;
        try { return new URL(r.url).origin !== new URL(BASE).origin; } catch { return true; }
      });
      assert.deepEqual(external, []);
      const bad = browser.responses.filter((r) => r.status >= 400);
      assert.deepEqual(bad, []);
    });

    await t.test('v6.0 手机端：横屏拦截 + 竖屏 390x844 全链路触控操作', async () => {
      async function touchTap(x, y) {
        await browser.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x, y, radiusX: 6, radiusY: 6, force: 1, id: 1 }],
        });
        await sleepMs(45);
        await browser.send('Input.dispatchTouchEvent', {
          type: 'touchEnd',
          touchPoints: [],
        });
        await sleepMs(180);
      }

      async function touchTapSelector(selector) {
        const pt = await browser.evalJs(`(() => {
          const el = document.querySelector(${JSON.stringify(selector)});
          if (!el) return null;
          const st = getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden') return null;
          const r = el.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0) return null;
          return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
        })()`);
        assert.ok(pt, `未找到可触控元素: ${selector}`);
        await touchTap(pt.x, pt.y);
      }

      // 1) 横屏手机 844x390 展示“请竖屏守夜”阻止提示
      await browser.evalJs(`window.__HORRIBLE_DORM.goMenu(); true`);
      await browser.waitFor(`Boolean(document.querySelector('.screen--menu'))`, { timeout: 4000 });
      await browser.setViewport(844, 390, { mobile: true });
      const landscapeTip = await browser.evalJs(`(() => {
        const el = document.querySelector('.hd-rotate-tip');
        if (!el) return null;
        return { display: getComputedStyle(el).display, text: el.textContent.trim() };
      })()`);
      assert.equal(landscapeTip?.display, 'flex');
      assert.ok(landscapeTip?.text.includes('请竖屏守夜'), `横屏提示文本应包含请竖屏守夜: ${landscapeTip?.text}`);

      // 2) 切回竖屏 390x844 完整走菜单 -> 选房 -> 走廊摇杆走位
      await browser.setViewport(390, 844, { mobile: true });
      const portraitMenu = await browser.evalJs(`(() => {
        const tip = document.querySelector('.hd-rotate-tip');
        return {
          tipDisplay: tip ? getComputedStyle(tip).display : null,
          overflowX: document.documentElement.scrollWidth > window.innerWidth,
        };
      })()`);
      assert.equal(portraitMenu.tipDisplay, 'none');
      assert.equal(portraitMenu.overflowX, false);

      await touchTapSelector('[data-menu="start"]');
      await browser.waitFor(`Boolean(document.querySelector('[data-diff-rooms]'))`, { timeout: 4000 });
      await touchTapSelector('[data-diff-rooms]');
      await browser.waitFor(`Boolean(document.querySelector('.screen--room'))`, { timeout: 4000 });

      const roomGridCols = await browser.evalJs(`(() => {
        const cards = [...document.querySelectorAll('.room-card')];
        if (cards.length < 2) return null;
        const r0 = cards[0].getBoundingClientRect();
        const r1 = cards[1].getBoundingClientRect();
        return { count: cards.length, colGap: r1.left - r0.left, sameRow: Math.abs(r1.top - r0.top) < 8 };
      })()`);
      assert.equal(roomGridCols.count, ROOMS.length);
      assert.ok(roomGridCols.sameRow && roomGridCols.colGap > 80, '竖屏选房应呈现双列网格');

      await touchTapSelector('[data-room-pick="room-301"]');
      await touchTapSelector('[data-room-confirm]');
      await browser.waitFor(`window.__HORRIBLE_DORM.state.screen === 'game'`, { timeout: 5000 });
      if (await browser.evalJs(`Boolean(document.querySelector('[data-tut-skip]'))`)) {
        await touchTapSelector('[data-tut-skip]');
        await browser.waitFor(`!document.querySelector('.panel--tutorial')`, { timeout: 3000 });
      }

      // 3) 走廊阶段：验证虚拟摇杆真实触控走位 + 触屏模式
      await browser.evalJs(`window.__HORRIBLE_DORM.startRun(null, 'normal', { autoBed: false }); true`);
      await sleepMs(220);
      const joyRect = await browser.evalJs(`(() => {
        const z = document.querySelector('.hud-joystick__zone');
        if (!z) return null;
        const r = z.getBoundingClientRect();
        return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5, hidden: document.querySelector('.hud-joystick').hidden };
      })()`);
      assert.ok(joyRect && joyRect.hidden === false, '竖屏走廊阶段应显示虚拟摇杆');
      const pos0 = await browser.evalJs(`({ ...window.__HORRIBLE_DORM.state.player.pos })`);
      await browser.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: joyRect.x, y: joyRect.y, radiusX: 8, radiusY: 8, force: 1, id: 2 }],
      });
      for (let i = 1; i <= 5; i += 1) {
        await browser.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x: joyRect.x + i * 7, y: joyRect.y - i * 3, radiusX: 8, radiusY: 8, force: 1, id: 2 }],
        });
        await sleepMs(45);
      }
      await sleepMs(220);
      await browser.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleepMs(120);
      const afterJoy = await browser.evalJs(`({
        pos: { ...window.__HORRIBLE_DORM.state.player.pos },
        inputMode: window.__HORRIBLE_DORM.state.ui?.inputMode,
      })`);
      assert.ok(
        Math.hypot(afterJoy.pos.x - pos0.x, afterJoy.pos.y - pos0.y) > 0.3,
        `虚拟摇杆拖动应产生位移: before=${JSON.stringify(pos0)} after=${JSON.stringify(afterJoy.pos)}`,
      );
      assert.equal(afterJoy.inputMode, 'touch');

      // 4) 进入 301 上床守夜，检查竖屏双层顶栏与底部快捷栏
      await browser.evalJs(`window.__HORRIBLE_DORM.startRun('room-301', 'normal', { autoBed: true }); window.__HORRIBLE_DORM.setDream(2500); window.__HORRIBLE_DORM.setReagent(800); window.__HORRIBLE_DORM.focusHome({ immediate: true }); true`);
      await sleepMs(260);

      const defendMetrics = await browser.evalJs(`(() => {
        const dock = document.querySelector('.dock');
        const bar = document.querySelector('.hud-mobile-bar');
        const top = document.querySelector('.hud-top');
        return {
          dockDisplay: dock ? getComputedStyle(dock).display : null,
          barDisplay: bar ? getComputedStyle(bar).display : null,
          barHidden: bar ? bar.hidden : true,
          topHeight: top ? top.getBoundingClientRect().height : 999,
          overflowX: document.documentElement.scrollWidth > window.innerWidth,
        };
      })()`);
      assert.equal(defendMetrics.dockDisplay, 'none', '竖屏防守态应隐藏桌面 Dock');
      assert.equal(defendMetrics.barDisplay, 'grid', '竖屏防守态应显示底部快捷栏');
      assert.equal(defendMetrics.barHidden, false);
      assert.ok(defendMetrics.topHeight <= 112, `竖屏 2 行顶栏高度不应超过 112px，实际 ${defendMetrics.topHeight}`);
      assert.equal(defendMetrics.overflowX, false);

      // 5) 点房内空格子 -> 打开 6 类建造面板 -> 建造后自动收起
      const roomTiles = await browser.evalJs(`(() => {
        const s = window.__HORRIBLE_DORM.state;
        const layout = window.__HORRIBLE_DORM.renderer.getLayout();
        const occupied = new Set((s.buildings || []).map((b) => b.tile.x + ',' + b.tile.y));
        const pts = [];
        for (const t of ${JSON.stringify(FLOOR_TILES_301)}) {
          if (occupied.has(t.x + ',' + t.y)) continue;
          const sc = layout.projectTile(t.x, t.y);
          if (sc.x > 40 && sc.x < 350 && sc.y > 135 && sc.y < 690) {
            pts.push({ x: t.x, y: t.y, sx: sc.x, sy: sc.y });
          }
        }
        return pts;
      })()`);
      assert.ok(roomTiles.length >= 2, `room-301 应至少有 2 个屏幕安全区空格: ${roomTiles.length}`);
      const count0 = await browser.evalJs(`window.__HORRIBLE_DORM.state.buildings.length`);
      await touchTap(roomTiles[0].sx, roomTiles[0].sy);
      await browser.waitFor(`(() => { const el = document.querySelector('.mbuild-sheet'); return el && !el.hidden; })()`, { timeout: 3000 });
      assert.equal(await browser.evalJs(`document.querySelectorAll('.mbuild-tab').length`), 6);

      await touchTapSelector('[data-ms-tab="defense"]');
      await touchTapSelector('[data-ms-tab="tower"]');
      await touchTapSelector('[data-mbuild-type="acid"]');
      await sleepMs(180);
      assert.equal(await browser.evalJs(`window.__HORRIBLE_DORM.state.buildings.length`), count0 + 1);
      assert.equal(await browser.evalJs(`(() => { const el = document.querySelector('.mbuild-sheet'); return !el || el.hidden; })()`), true, '点空格建造后应立即自动收起面板');

      // 6) 底栏[建造] + 连续放置开关 -> 连建后保持建造模式 -> 取消
      await touchTapSelector('[data-act="hud.openMobileBuild"]');
      await browser.waitFor(`(() => { const el = document.querySelector('.mbuild-sheet'); return el && !el.hidden; })()`, { timeout: 3000 });
      await touchTapSelector('[data-ms-cont]');
      await touchTapSelector('[data-ms-tab="economy"]');
      await touchTapSelector('[data-mbuild-type="analyzer"]');
      await browser.waitFor(`(() => { const b = document.querySelector('.hud-banner'); return b && !b.hidden; })()`, { timeout: 3000 });
      await touchTap(roomTiles[1].sx, roomTiles[1].sy);
      await sleepMs(180);
      assert.equal(await browser.evalJs(`window.__HORRIBLE_DORM.state.buildings.length`), count0 + 2);
      assert.equal(await browser.evalJs(`(() => { const b = document.querySelector('.hud-banner'); return Boolean(b && !b.hidden); })()`), true, '开启连续放置后应保留当前建造模式');
      await touchTapSelector('[data-act="hud.cancelBuild"]');

      // 7) 点门 / 点床直达快捷菜单并升级（先升门再升床，确保不触发等级门槛）
      const doorPt = await browser.evalJs(`window.__HORRIBLE_DORM.renderer.getLayout().worldToScreen(${META_301.doorWallWorld.x}, ${META_301.doorWallWorld.y})`);
      await touchTap(doorPt.x, doorPt.y);
      await browser.waitFor(`(() => { const el = document.querySelector('.mobile-sheet--facility'); return el && !el.hidden; })()`, { timeout: 3000 });
      await touchTapSelector('.mobile-sheet--facility [data-act="hud.doorUpgrade"]');
      assert.equal(await browser.evalJs(`window.__HORRIBLE_DORM.state.player.doorLevel`), 2);
      await touchTapSelector('.mobile-sheet--facility [data-act="hud.closeQuickTarget"]');

      const bedPt = await browser.evalJs(`window.__HORRIBLE_DORM.renderer.getLayout().worldToScreen(${META_301.bedCenterWorld.x}, ${META_301.bedCenterWorld.y})`);
      await touchTap(bedPt.x, bedPt.y);
      await browser.waitFor(`(() => { const el = document.querySelector('.mobile-sheet--facility'); return el && !el.hidden; })()`, { timeout: 3000 });
      await touchTapSelector('.mobile-sheet--facility [data-act="hud.bedUpgrade"]');
      assert.equal(await browser.evalJs(`window.__HORRIBLE_DORM.state.player.bedLevel`), 2);
      await touchTapSelector('.mobile-sheet--facility [data-act="hud.closeQuickTarget"]');

      // 8) 点小地图展开放大平面雷达
      const mm = computeMinimapRect(390, 844);
      await touchTap(mm.x + mm.w * 0.5, mm.y + mm.h * 0.5);
      await browser.waitFor(`(() => { const el = document.querySelector('.mobile-sheet--radar'); return el && !el.hidden; })()`, { timeout: 3000 });
      assert.ok(await browser.evalJs(`document.querySelectorAll('.radar-room').length`) >= 6);
      await touchTapSelector('[data-act="hud.closeRadar"]');

      // 9) 唤醒梦魇后点击顶部梦魇卡打开完整技能弱点抽屉
      await browser.evalJs(`window.__HORRIBLE_DORM.advance(32); true`);
      await browser.waitFor(`Boolean(document.querySelector('.nm[data-nm-id]'))`, { timeout: 4000 });
      await touchTapSelector('.nm[data-nm-id]');
      await browser.waitFor(`(() => { const el = document.querySelector('.mobile-sheet--nm'); return el && !el.hidden; })()`, { timeout: 3000 });
      assert.equal(await browser.evalJs(`document.querySelectorAll('.nm-detail__sk').length`), 5);
      await touchTapSelector('[data-act="hud.closeNmDetail"]');

      await browser.setViewport(1280, 720, { mobile: false });
      assert.deepEqual(browser.consoleErrors, []);
      assert.deepEqual(browser.exceptions, []);
      assert.deepEqual(browser.responses.filter((r) => r.status >= 400), []);
    });

    await t.test('v6.1 手机触控稳定性回归：防点穿 / 高频刷新不吞点击 / 微抖 / 指针不泄漏 / 走廊镜头跟随 / 建造模式点床', async () => {
      let nextTouchId = 100;
      async function touchTapHold(x, y, holdMs = 130) {
        const id = nextTouchId++;
        await browser.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x, y, radiusX: 10, radiusY: 10, force: 1, id }],
        });
        await sleepMs(holdMs);
        await browser.send('Input.dispatchTouchEvent', {
          type: 'touchEnd',
          touchPoints: [],
        });
        await sleepMs(160);
      }

      await browser.setViewport(390, 844, { mobile: true });
      await browser.evalJs(`(() => {
        const d = window.__HORRIBLE_DORM;
        d.startRun('room-301', 'normal', { autoBed: true });
        d.setDream(50000);
        d.setReagent(5000);
        d.state.player.bedLevel = 10;
        d.state.player.doorLevel = 6;
        d.focusHome({ immediate: true });
        return true;
      })()`);
      await sleepMs(260);
      if (await browser.evalJs(`Boolean(document.querySelector('[data-tut-skip]'))`)) {
        await browser.evalJs(`document.querySelector('[data-tut-skip]').click(); true`);
        await sleepMs(120);
      }

      // 1) 防点穿：下半屏空格点击只打开建造面板，不直接穿透建塔
      const lowerFreePt = await browser.evalJs(`(() => {
        const d = window.__HORRIBLE_DORM;
        d.renderer.zoomAt(195, 422, 1.35);
        d.renderer.panBy(0, 320);
        const s = d.state;
        const l = d.renderer.getLayout(s);
        const occ = new Set((s.buildings || []).map((b) => b.tile.x + ',' + b.tile.y));
        const candidates = [];
        for (const t of ${JSON.stringify(FLOOR_TILES_301)}) {
          if (occ.has(t.x + ',' + t.y)) continue;
          const sc = l.projectTile(t.x, t.y);
          if (sc.x > 40 && sc.x < 350 && sc.y > 600 && sc.y < 785) {
            const hit = d.renderer.pickTile(sc.x, sc.y, s);
            if (hit && hit.tile && !hit.buildingId && !hit.isBed && !hit.isDoor) {
              candidates.push({ tile: t, sx: sc.x, sy: sc.y });
            }
          }
        }
        candidates.sort((a, b) => b.sy - a.sy);
        return candidates[0] || null;
      })()`);
      assert.ok(lowerFreePt, '应能在下半屏找到可测空格');
      const countBeforeTapThrough = await browser.evalJs(`window.__HORRIBLE_DORM.state.buildings.length`);
      await touchTapHold(lowerFreePt.sx, lowerFreePt.sy, 60);
      await browser.waitFor(`(() => { const el = document.querySelector('.mbuild-sheet'); return el && !el.hidden; })()`, { timeout: 3000 });
      assert.equal(await browser.evalJs(`window.__HORRIBLE_DORM.state.buildings.length`), countBeforeTapThrough, '轻点下半屏空格不应穿透触发建造卡片');
      assert.ok(await browser.evalJs(`Boolean(window.__HORRIBLE_DORM.state.ui.pendingTile)`), '应保留 pendingTile 等待用户手动选卡');

      // 1b) 下半屏已有设施防点穿：点击后只打开档案卡，不穿透触发升级或拆除
      const lowerBuiltInfo = await browser.evalJs(`(() => {
        const d = window.__HORRIBLE_DORM;
        d.actions.clearSelection();
        d.build('acid', { stage: 1 }, ${JSON.stringify(lowerFreePt.tile)});
        const b = d.state.buildings.find((x) => x.tile.x === ${lowerFreePt.tile.x} && x.tile.y === ${lowerFreePt.tile.y});
        if (!b) return null;
        return { id: b.id, level: b.level, sx: ${lowerFreePt.sx}, sy: ${lowerFreePt.sy} };
      })()`);
      assert.ok(lowerBuiltInfo, '应能在下半屏位置放置测试炮台');
      await touchTapHold(lowerBuiltInfo.sx, lowerBuiltInfo.sy, 60);
      await browser.waitFor(`(() => { const el = document.querySelector('.inspector'); return el && !el.hidden; })()`, { timeout: 3000 });
      const afterTapBuilt = await browser.evalJs(`(() => {
        const b = window.__HORRIBLE_DORM.state.buildings.find((x) => x.id === ${JSON.stringify(lowerBuiltInfo.id)});
        return b ? { id: b.id, level: b.level } : null;
      })()`);
      assert.deepEqual(afterTapBuilt, { id: lowerBuiltInfo.id, level: lowerBuiltInfo.level }, '轻点下半屏已有建筑不应穿透触发升级或拆除');
      await browser.evalJs(`window.__HORRIBLE_DORM.actions.clearSelection(); window.__HORRIBLE_DORM.focusHome({ immediate: true }); true`);
      await sleepMs(150);

      // 2) 高频刷新不吞点击：高产出下真实人手按压 140ms 连续建造与升级
      let buildSuccess = 0;
      const tileForTest = lowerFreePt.tile;
      for (let i = 0; i < 5; i += 1) {
        await browser.evalJs(`(() => {
          const d = window.__HORRIBLE_DORM;
          d.state.buildings = d.state.buildings.filter((b) => b.isStarter);
          d.actions.selectBuildTile(${JSON.stringify(tileForTest)});
          return true;
        })()`);
        await sleepMs(100);
        const beforeCount = await browser.evalJs(`window.__HORRIBLE_DORM.state.buildings.length`);
        const pt = await browser.evalJs(`(() => {
          const el = document.querySelector('.mbuild-sheet [data-mbuild-type="acid"]');
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
        })()`);
        assert.ok(pt, '建造卡片应可见');
        await touchTapHold(pt.x, pt.y, 140);
        if (await browser.evalJs(`window.__HORRIBLE_DORM.state.buildings.length`) === beforeCount + 1) buildSuccess += 1;
      }
      assert.equal(buildSuccess, 5, '高梦能每秒产出下 5/5 次 140ms 触控建造应全部命中');

      // 2b) 床位快捷菜单高产出下连续升级 4/4 成功
      await browser.evalJs(`(() => {
        const d = window.__HORRIBLE_DORM;
        d.state.player.bedLevel = 6;
        d.state.player.doorLevel = 12;
        d.actions.inspectQuickTarget('bed');
        return true;
      })()`);
      await sleepMs(120);
      let bedUpSuccess = 0;
      for (let i = 0; i < 4; i += 1) {
        const lv0 = await browser.evalJs(`window.__HORRIBLE_DORM.state.player.bedLevel`);
        const pt = await browser.evalJs(`(() => {
          const el = document.querySelector('.mobile-sheet--facility [data-act="hud.bedUpgrade"]');
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
        })()`);
        assert.ok(pt, '床位升级按钮应可见');
        await touchTapHold(pt.x, pt.y, 140);
        if (await browser.evalJs(`window.__HORRIBLE_DORM.state.player.bedLevel`) === lv0 + 1) bedUpSuccess += 1;
      }
      assert.equal(bedUpSuccess, 4, '高产出下连续 4/4 次 140ms 触控升级床位应全部成功');
      await browser.evalJs(`window.__HORRIBLE_DORM.actions.clearSelection(); true`);

      // 2c) 战斗中梦魇掉血移动期间点梦魇详情关闭不吞点击
      await browser.evalJs(`window.__HORRIBLE_DORM.advance(32); true`);
      await browser.waitFor(`Boolean(document.querySelector('.nm[data-nm-id]'))`, { timeout: 4000 });
      const nmCardPt = await browser.evalJs(`(() => {
        const el = document.querySelector('.nm[data-nm-id]');
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
      })()`);
      await touchTapHold(nmCardPt.x, nmCardPt.y, 140);
      await browser.waitFor(`(() => { const el = document.querySelector('.mobile-sheet--nm'); return el && !el.hidden; })()`, { timeout: 3000 });
      const closeNmPt = await browser.evalJs(`(() => {
        const el = document.querySelector('[data-act="hud.closeNmDetail"]');
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
      })()`);
      await touchTapHold(closeNmPt.x, closeNmPt.y, 140);
      assert.equal(await browser.evalJs(`Boolean(document.querySelector('.mobile-sheet--nm')?.hidden)`), true, '战斗高频刷新下关闭梦魇详情应一次生效');

      // 3) 生理微抖不误判拖拽（起止位移<=4px，往返累计>=16px）
      await browser.evalJs(`(() => {
        const d = window.__HORRIBLE_DORM;
        d.actions.clearSelection();
        d.focusHome({ immediate: true });
        d.state.buildings = d.state.buildings.filter((b) => b.isStarter);
        return true;
      })()`);
      await sleepMs(160);
      const jitterPt = await browser.evalJs(`(() => {
        const d = window.__HORRIBLE_DORM;
        const s = d.state;
        const occ = new Set((s.buildings || []).map((b) => b.tile.x + ',' + b.tile.y));
        const t = ${JSON.stringify(FLOOR_TILES_301)}.find((item) => !occ.has(item.x + ',' + item.y));
        const sc = d.renderer.getLayout().projectTile(t.x, t.y);
        return { x: t.x, y: t.y, sx: sc.x, sy: sc.y };
      })()`);
      const jitId = nextTouchId++;
      await browser.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: jitterPt.sx, y: jitterPt.sy, radiusX: 10, radiusY: 10, force: 1, id: jitId }],
      });
      for (const [dx, dy] of [[4, 0], [0, 0], [4, 1], [0, 1], [3, 0]]) {
        await sleepMs(20);
        await browser.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x: jitterPt.sx + dx, y: jitterPt.sy + dy, radiusX: 10, radiusY: 10, force: 1, id: jitId }],
        });
      }
      await browser.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleepMs(180);
      assert.equal(await browser.evalJs(`Boolean(document.querySelector('.mbuild-sheet') && !document.querySelector('.mbuild-sheet').hidden)`), true, '微抖轻点应仍打开建造面板');

      // 4) 幽灵指针不泄漏：按住画布期间暂停 -> 抬手 -> 恢复后再单指点击正常
      await browser.evalJs(`window.__HORRIBLE_DORM.actions.clearSelection(); true`);
      const ghostId = nextTouchId++;
      await browser.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: 180, y: 360, radiusX: 10, radiusY: 10, force: 1, id: ghostId }],
      });
      await sleepMs(40);
      await browser.evalJs(`window.__HORRIBLE_DORM.actions.pause(); true`);
      await sleepMs(60);
      await browser.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleepMs(60);
      await browser.evalJs(`window.__HORRIBLE_DORM.actions.resume(); true`);
      await sleepMs(140);
      await touchTapHold(jitterPt.sx, jitterPt.sy, 60);
      assert.equal(await browser.evalJs(`Boolean(document.querySelector('.mbuild-sheet') && !document.querySelector('.mbuild-sheet').hidden)`), true, '暂停前未释放的指针不应泄漏锁死后续单指点击');

      // 5) 建造模式下点击冷凝床应直接打开床位菜单而非报错提示不能建
      await browser.evalJs(`window.__HORRIBLE_DORM.actions.startBuild('acid', {}); true`);
      await sleepMs(100);
      const bedPt = await browser.evalJs(`window.__HORRIBLE_DORM.renderer.getLayout().worldToScreen(${META_301.bedCenterWorld.x}, ${META_301.bedCenterWorld.y})`);
      await touchTapHold(bedPt.x, bedPt.y, 80);
      assert.equal(await browser.evalJs(`window.__HORRIBLE_DORM.state.ui.quickTarget`), 'bed', '建造模式下点击冷凝床应打开床位快捷菜单');
      await browser.evalJs(`window.__HORRIBLE_DORM.actions.clearSelection(); true`);

      // 6) 走廊拖图后推摇杆自动恢复镜头跟随 + 持摇杆暂停复位不漂移
      await browser.evalJs(`window.__HORRIBLE_DORM.startRun(null, 'normal', { autoBed: false }); true`);
      await sleepMs(220);
      const dragId = nextTouchId++;
      await browser.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: 200, y: 360, radiusX: 10, radiusY: 10, force: 1, id: dragId }],
      });
      await sleepMs(30);
      await browser.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: 110, y: 360, radiusX: 10, radiusY: 10, force: 1, id: dragId }],
      });
      await sleepMs(30);
      await browser.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleepMs(100);
      assert.equal(await browser.evalJs(`window.__HORRIBLE_DORM.renderer.getCamera().manualPan`), true);

      const joyCenter = await browser.evalJs(`(() => {
        const r = document.querySelector('.hud-joystick__zone').getBoundingClientRect();
        return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
      })()`);
      const jMoveId = nextTouchId++;
      await browser.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: joyCenter.x, y: joyCenter.y, radiusX: 10, radiusY: 10, force: 1, id: jMoveId }],
      });
      await browser.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: joyCenter.x + 36, y: joyCenter.y, radiusX: 10, radiusY: 10, force: 1, id: jMoveId }],
      });
      await sleepMs(260);
      assert.equal(await browser.evalJs(`window.__HORRIBLE_DORM.renderer.getCamera().manualPan`), false, '推摇杆走位应自动恢复镜头跟随');
      await browser.evalJs(`window.__HORRIBLE_DORM.actions.pause(); true`);
      await sleepMs(60);
      await browser.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleepMs(60);
      await browser.evalJs(`window.__HORRIBLE_DORM.actions.resume(); true`);
      await sleepMs(120);
      const driftBefore = await browser.evalJs(`({ ...window.__HORRIBLE_DORM.state.player.pos })`);
      await sleepMs(300);
      const driftAfter = await browser.evalJs(`({ ...window.__HORRIBLE_DORM.state.player.pos })`);
      assert.ok(Math.hypot(driftAfter.x - driftBefore.x, driftAfter.y - driftBefore.y) < 0.01, '暂停期间释放摇杆恢复后不应持续漂移');
      assert.deepEqual(await browser.evalJs(`window.__HORRIBLE_DORM.state.player.moveInput`), { x: 0, y: 0 });

      await browser.setViewport(1280, 720, { mobile: false });
      assert.deepEqual(browser.consoleErrors, []);
      assert.deepEqual(browser.exceptions, []);
      assert.deepEqual(browser.responses.filter((r) => r.status >= 400), []);
    });
  } finally {
    await browser.close();
    await sleepMs(100);
  }
});

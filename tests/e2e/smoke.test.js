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
import { ROOMS, REACTIONS, SPECIAL_TOWERS, getRoomFloorMeta } from '../../src/content/index.js';

const META_301 = getRoomFloorMeta('room-301');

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
      assert.equal(boarded.buildCards, 1 + SPECIAL_TOWERS.length);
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

      // 建造抽屉：打开酸系 -> 点击空格建塔
      await browser.clickSelector('.build-card[data-dock-build="acid"]');
      await browser.waitFor(`Boolean(window.__HORRIBLE_DORM.state.ui.buildMode)`, { timeout: 3000 });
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
  } finally {
    await browser.close();
    await sleepMs(100);
  }
});

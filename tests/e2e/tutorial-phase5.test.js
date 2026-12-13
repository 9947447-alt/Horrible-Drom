// Phase 5 遗留清理与全路径双视口回归 E2E 验收（Desktop 1280x720 + Mobile 390x844 + 截图存档）。
// 运行：node --test tests/e2e/tutorial-phase5.test.js

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openBrowser, CHROME, sleepMs } from '../../tools/qa/browser.mjs';
import { getRoomFloorMeta, TUTORIAL_RUN_CONFIG } from '../../src/content/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');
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

async function installHelpers(browser) {
  await browser.evalJs(`window.__p5E2E = {
    readSave() {
      try {
        const raw = localStorage.getItem('horrible-dorm-reaction-v1');
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    },
    checkOverlayOrBubble(isMobile, rootSel) {
      const root = document.querySelector(rootSel);
      if (!root) return { ok: false, reason: 'missing ' + rootSel };
      const br = root.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (br.width < 100 || br.height < 50) return { ok: false, reason: 'empty rect: ' + JSON.stringify(br) };
      if (br.left < -1 || br.top < -1 || br.right > vw + 1 || br.bottom > vh + 1) {
        return { ok: false, reason: 'out of viewport: ' + JSON.stringify(br) };
      }
      if (document.documentElement.scrollWidth > vw + 1) {
        return { ok: false, reason: 'horizontal overflow: ' + document.documentElement.scrollWidth + ' > ' + vw };
      }
      const sub12 = [];
      for (const el of root.querySelectorAll('*')) {
        if (!el.textContent?.trim()) continue;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        const fs = parseFloat(cs.fontSize);
        if (Number.isFinite(fs) && fs < 11.9) sub12.push({ tag: el.tagName, cls: el.className, fs });
      }
      if (sub12.length) return { ok: false, reason: 'sub12 font in ' + rootSel, sub12 };
      if (isMobile) {
        const smallBtns = [];
        for (const btn of root.querySelectorAll('button')) {
          const r = btn.getBoundingClientRect();
          if (r.width > 0 && r.height > 0 && (r.height < 43.5 || r.width < 43.5)) {
            smallBtns.push({ text: btn.textContent.trim(), w: r.width, h: r.height });
          }
        }
        if (smallBtns.length) return { ok: false, reason: 'mobile button < 44px in ' + rootSel, smallBtns };
      }
      return { ok: true };
    },
    checkToastAvoidsResultActions() {
      const toasts = Array.from(document.querySelectorAll('.hd-toasts .toast'));
      const actions = Array.from(document.querySelectorAll('.result-actions button'));
      if (!actions.length) return { ok: false, reason: 'missing .result-actions buttons' };
      const overlaps = (a, b) => !(a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1);
      for (const t of toasts) {
        const tr = t.getBoundingClientRect();
        if (tr.width <= 0 || tr.height <= 0) continue;
        for (const b of actions) {
          const br = b.getBoundingClientRect();
          if (br.width <= 0 || br.height <= 0) continue;
          if (overlaps(tr, br)) {
            return { ok: false, reason: 'toast overlaps result button', toastRect: tr, btnRect: br, btnText: b.textContent.trim() };
          }
        }
      }
      return { ok: true, toastCount: toasts.length, buttonCount: actions.length };
    },
    freeTile(nearType = null) {
      const d = window.__HORRIBLE_DORM;
      const s = d.state;
      const L = d.renderer.getLayout(s);
      if (!L) return null;
      return import('/src/content/index.js').then((content) => {
        const room = content.getRoom(s.roomId);
        if (!room) return null;
        const occupied = new Set((s.buildings || []).filter((b) => b.tile).map((b) => b.tile.x + ',' + b.tile.y));
        const candidates = [];
        if (nearType) {
          const anchors = (s.buildings || []).filter((b) => b.type === nearType && b.tile);
          for (const a of anchors) {
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              const t = { x: a.tile.x + dx, y: a.tile.y + dy };
              if (content.isBuildableTile(room, t) && !occupied.has(t.x + ',' + t.y)) candidates.push(t);
            }
          }
        }
        for (let y = 0; y < room.h; y += 1) {
          for (let x = 0; x < room.w; x += 1) {
            if (content.isBuildableTile(room, { x, y }) && !occupied.has(x + ',' + y)) candidates.push({ x, y });
          }
        }
        for (const t of candidates) {
          const p = L.projectTile(t.x, t.y);
          if (p.x < 12 || p.y < 12 || p.x > innerWidth - 12 || p.y > innerHeight - 12) continue;
          const top = document.elementFromPoint(p.x, p.y);
          if (top && top.tagName === 'CANVAS') {
            const hit = d.renderer.pickTile(p.x, p.y, s);
            if (hit && hit.tile && hit.tile.x === t.x && hit.tile.y === t.y) {
              return { x: p.x, y: p.y, tile: t };
            }
          }
        }
        return { tile: candidates[0] || null, x: null, y: null };
      });
    },
    buildingScreen(type = null) {
      const d = window.__HORRIBLE_DORM;
      const s = d.state;
      const L = d.renderer.getLayout(s);
      if (!L) return null;
      const list = (s.buildings || []).filter((b) => b && b.tile && (!type || b.type === type));
      const b = list[list.length - 1];
      if (!b) return null;
      const p = L.projectTile(b.tile.x, b.tile.y);
      return { x: p.x, y: p.y, id: b.id, type: b.type };
    },
  }; true`);
}

async function waitForStep(browser, expectedStepId, timeout = 5000) {
  await browser.waitFor(
    `window.__HORRIBLE_DORM?.getTutorialSnapshot?.()?.stepId === ${JSON.stringify(expectedStepId)}`,
    { timeout },
  );
}

async function assertHintVisibleAndHealthy(browser, isMobile, expectedId, label) {
  await browser.waitFor(
    `document.querySelector('[data-hd-hint]')?.hidden === false && document.querySelector('[data-hd-hint]')?.getAttribute('data-hint-id') === ${JSON.stringify(expectedId)}`,
    { timeout: 4000 },
  );
  const paused = await browser.evalJs(`window.__HORRIBLE_DORM.state.paused`);
  assert.equal(paused, false, `[${label}] 上下文提示不得暂停游戏`);
  const res = await browser.evalJs(`window.__p5E2E.checkOverlayOrBubble(${Boolean(isMobile)}, '[data-hint-bubble]')`);
  assert.equal(res.ok, true, `[${label}] 提示气泡布局校验失败: ${JSON.stringify(res)}`);
  return await browser.evalJs(`document.querySelector('[data-hint-bubble]')?.textContent?.trim() || ''`);
}

async function buildFromDockOrSheet(browser, isMobile, tab, item) {
  if (isMobile) {
    await browser.clickSelector('[data-ref="mobileBuildBtn"]');
    await sleepMs(160);
    await browser.clickSelector(`.mbuild-sheet [data-build-tab="${tab}"]`);
    await sleepMs(140);
    await browser.clickSelector(`.mbuild-sheet [data-build-item="${item}"]`);
  } else {
    await browser.clickSelector(`.dock [data-build-tab="${tab}"]`);
    await sleepMs(140);
    await browser.clickSelector(`.dock [data-build-item="${item}"]`);
  }
  await sleepMs(140);
}

async function clickVisibleSelector(browser, selector) {
  await browser.evalJs(`document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({ block: 'center', inline: 'nearest' }); true`);
  await sleepMs(60);
  return browser.clickSelector(selector);
}

async function placeFromSpotOrFallback(browser, type, options, nearType = null) {
  const spot = await browser.evalJs(`window.__p5E2E.freeTile(${JSON.stringify(nearType)})`);
  if (spot && spot.x != null && spot.y != null) {
    await browser.click(spot.x, spot.y);
    return;
  }
  assert.ok(spot && spot.tile, `未找到空闲建造格 (${type})`);
  await browser.evalJs(`window.__HORRIBLE_DORM.actions.buildAt(${JSON.stringify(type)}, ${JSON.stringify(options || {})}, ${JSON.stringify(spot.tile)}); true`);
}

async function boardPlayerInRoom301(browser) {
  const bedPosJson = JSON.stringify(getRoomFloorMeta('room-301').bedAccessWorld);
  return await browser.evalJs(`(() => {
    const d = window.__HORRIBLE_DORM;
    const target = ${bedPosJson};
    d.moveToWorld(target);
    for (let i = 0; i < 120 && !d.state.player.inBed; i += 1) {
      d.advance(0.2);
      if (Math.hypot(d.state.player.pos.x - target.x, d.state.player.pos.y - target.y) <= 0.45) break;
    }
    if (!d.state.player.inBed) d.boardBed('room-301');
    return Boolean(d.state.player.inBed);
  })()`);
}

async function runPhase5E2E(viewport) {
  const isMobile = viewport.width <= 768;
  const shotDir = path.join(ROOT, 'shots', 'phase5', isMobile ? 'mobile' : 'desktop');
  if (existsSync(shotDir)) await rm(shotDir, { recursive: true, force: true });
  await mkdir(shotDir, { recursive: true });

  const browser = await openBrowser({ width: viewport.width, height: viewport.height });
  try {
    if (isMobile) {
      await browser.send('Emulation.setDeviceMetricsOverride', {
        width: viewport.width,
        height: viewport.height,
        deviceScaleFactor: 2,
        mobile: true,
      });
      await browser.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    }

    await browser.goto(BASE, { wait: 2000 });
    await browser.evalJs(`localStorage.clear(); true`);
    await browser.goto(BASE, { wait: 2000 });
    await installHelpers(browser);

    // =========================================================================
    // 路径 1：完整走完 9 步 -> 第 9 步完成Toast避让结算按钮 -> 战绩隔离 -> 开启正式守夜保留 nightmare
    // =========================================================================
    // 1.1 先在主菜单难度弹窗选中 nightmare 并关闭弹窗，再进入新手引导
    await browser.clickSelector('[data-menu="start"]');
    await browser.waitFor(`Boolean(document.querySelector('[data-diff="nightmare"]'))`, { timeout: 3000 });
    await clickVisibleSelector(browser, '[data-diff="nightmare"]');
    await sleepMs(100);
    await browser.clickSelector('[data-overlay-close]');
    await sleepMs(120);

    await browser.clickSelector('[data-menu="tutorial"]');
    await browser.waitFor(`window.__HORRIBLE_DORM?.state?.screen === 'game'`, { timeout: 5000 });
    await waitForStep(browser, 'guide.p3.boarding');

    // Step 1: 上床
    assert.equal(await boardPlayerInRoom301(browser), true);
    await waitForStep(browser, 'guide.p3.dreamEconomy');

    // Step 2: 建造产能设施（矿机）
    await browser.evalJs(`window.__HORRIBLE_DORM.setDream(800); true`);
    await sleepMs(180);
    await buildFromDockOrSheet(browser, isMobile, 'economy', 'dream_mine');
    await placeFromSpotOrFallback(browser, 'dream_mine', {});
    await waitForStep(browser, 'guide.p3.firstTurret');
    await sleepMs(180);

    // Step 3: 建首座硅酸炮台
    await buildFromDockOrSheet(browser, isMobile, 'tower', 'acid');
    await placeFromSpotOrFallback(browser, 'acid', { stage: 1 });
    await waitForStep(browser, 'guide.p3.bedGate');
    await sleepMs(180);

    // Step 4: 尝试升床至触发门级门槛再升门
    await browser.evalJs(`window.__HORRIBLE_DORM.setDream(2000); window.__HORRIBLE_DORM.setReagent(20); window.__HORRIBLE_DORM.advance(0.15); true`);
    await sleepMs(180);
    for (let i = 0; i < 3; i += 1) {
      if (isMobile) {
        const qsOpen = await browser.evalJs(`!document.querySelector('[data-ref="quickSheet"]').hidden`);
        if (!qsOpen) {
          await browser.clickSelector('[data-ref="mobileBedBtn"]');
          await sleepMs(150);
        }
        await browser.clickSelector('[data-ref="quickSheet"] [data-act="hud.bedUpgrade"]');
      } else {
        await browser.clickSelector('[data-ref="bedBtn"]');
      }
      await sleepMs(140);
    }
    await waitForStep(browser, 'guide.p3.upgradeDoor');
    await sleepMs(220);

    // Step 5: 升门到 2 级
    if (isMobile) {
      const qsHasDoor = await browser.evalJs(`Boolean(document.querySelector('[data-ref="quickSheet"]:not([hidden]) [data-act="hud.doorUpgrade"]'))`);
      if (!qsHasDoor) {
        await browser.clickSelector('[data-ref="mobileDoorBtn"]');
        await sleepMs(160);
      }
      await browser.clickSelector('[data-ref="quickSheet"] [data-act="hud.doorUpgrade"]');
      await sleepMs(150);
      if (await browser.evalJs(`!document.querySelector('[data-ref="quickSheet"]').hidden`)) {
        await browser.clickSelector('[data-ref="quickSheet"] [data-act="hud.closeQuickTarget"]');
        await sleepMs(120);
      }
    } else {
      await browser.clickSelector('[data-ref="doorUpBtn"]');
    }
    await waitForStep(browser, 'guide.p3.reactionChain');
    await sleepMs(180);

    // Step 6: 补齐试剂并建催化台与硅酸炮台形成邻接反应链
    await browser.evalJs(`window.__HORRIBLE_DORM.setDream(1500); window.__HORRIBLE_DORM.setReagent(20); window.__HORRIBLE_DORM.advance(1); true`);
    await sleepMs(150);
    await buildFromDockOrSheet(browser, isMobile, 'buff', 'catalyst');
    await placeFromSpotOrFallback(browser, 'catalyst', {}, 'acid');
    await waitForStep(browser, 'guide.p3.blindboxDemolish');
    await sleepMs(180);

    // Step 7: 开盲盒并拆除
    await browser.evalJs(`window.__HORRIBLE_DORM.setDream(1500); window.__HORRIBLE_DORM.advance(1); true`);
    await sleepMs(150);
    await buildFromDockOrSheet(browser, isMobile, 'blindbox', 'blind_box');
    await placeFromSpotOrFallback(browser, 'blind_box', {});
    await browser.evalJs(`window.__HORRIBLE_DORM.advance(1); true`);
    await sleepMs(180);
    const selPt = await browser.evalJs(`window.__p5E2E.buildingScreen('catalyst') || window.__p5E2E.buildingScreen('acid') || window.__p5E2E.buildingScreen()`);
    await browser.click(selPt.x, selPt.y);
    await browser.waitFor(`Boolean(document.querySelector('[data-build-demolish]'))`, { timeout: 4000 });
    await browser.clickSelector('[data-build-demolish]');
    await waitForStep(browser, 'guide.p3.nightmareRetreat');

    // Step 8: 梦魇回巢 -> Step 9
    await browser.evalJs(`(() => {
      const d = window.__HORRIBLE_DORM;
      for (let i = 0; i < 60 && d.state.activeNightmares.length === 0; i += 1) d.advance(1);
      for (let i = 0; i < 60; i += 1) {
        const nm = d.state.activeNightmares[0];
        if (!nm || nm.state === 'attack' || nm.state === 'retreat') break;
        d.advance(1);
      }
      const nm = d.state.activeNightmares[0];
      if (nm) {
        nm.hp = Math.max(10, Math.round(nm.maxHp * 0.18));
        d.advance(0.5);
      }
      return d.state.activeNightmares[0]?.state || null;
    })()`);
    await waitForStep(browser, 'guide.p3.secondaryAndFinish');
    await browser.waitFor(`Boolean(document.querySelector('[data-guide-confirm]'))`, { timeout: 3000 });
    await sleepMs(180);

    // 确认教程局内不弹上下文提示
    assert.equal(await browser.evalJs(`window.__HORRIBLE_DORM.getActiveHint()`), null, '教程局内必须屏蔽 L3 上下文提示');

    // Step 9: 点完成引导 -> 触发成功 Toast 后立即触发结算，验证 Toast 顶置避让不压按钮
    await clickVisibleSelector(browser, '[data-guide-confirm]');
    await browser.waitFor(`window.__HORRIBLE_DORM.getTutorialSnapshot().status === 'completed'`, { timeout: 3000 });
    await browser.evalJs(`(() => {
      const d = window.__HORRIBLE_DORM;
      d.state.activeNightmares.length = 0;
      for (let i = 0; i < 400 && !d.state.result; i += 1) {
        d.state.activeNightmares.forEach((n) => { n.state = 'dead'; n.hp = 0; });
        d.advance(1);
      }
      return d.state.result?.outcome;
    })()`);
    await browser.waitFor(`Boolean(document.querySelector('.panel--result'))`, { timeout: 4000 });
    await sleepMs(160);

    // Phase 3-4 断言：.hd-ui.has-result-overlay 存在且 Toast 与所有结算按钮零重叠
    assert.equal(await browser.evalJs(`document.querySelector('.hd-ui')?.classList.contains('has-result-overlay')`), true);
    const toastCheck = await browser.evalJs(`window.__p5E2E.checkToastAvoidsResultActions()`);
    assert.equal(toastCheck.ok, true, `Toast 不得压到结算按钮: ${JSON.stringify(toastCheck)}`);
    assert.ok(toastCheck.toastCount >= 1, '第9步完成后立即结算应仍可见成功 Toast 并完成顶部避让验证');
    await browser.shot(path.join(shotDir, '01-settlement-toast-avoidance.png'));

    // 教程战绩与成就隔离断言
    const saveAfterPath1 = await browser.evalJs(`window.__p5E2E.readSave()`);
    assert.equal(saveAfterPath1.records.runs, 0, '教程局不得计入 records.runs');
    assert.equal(Object.keys(saveAfterPath1.records.achievements || {}).length, 0, '教程局不得解锁成就');

    // Phase 3-1 断言：点击「开启正式守夜」打开难度弹窗仍高亮进教程前选中的 nightmare
    await browser.clickSelector('[data-result="start-normal"]');
    await browser.waitFor(`Boolean(document.querySelector('.diff-card[data-diff="nightmare"]'))`, { timeout: 3000 });
    await sleepMs(150);
    const preservedDiff = await browser.evalJs(`({
      nightmareSelected: document.querySelector('[data-diff="nightmare"]')?.classList.contains('is-selected'),
      nightmarePressed: document.querySelector('[data-diff="nightmare"]')?.getAttribute('aria-pressed'),
      easySelected: document.querySelector('[data-diff="easy"]')?.classList.contains('is-selected'),
    })`);
    assert.deepEqual(preservedDiff, { nightmareSelected: true, nightmarePressed: 'true', easySelected: false });
    await browser.shot(path.join(shotDir, '02-difficulty-preserved.png'));
    await browser.clickSelector('[data-overlay-close]');
    await sleepMs(120);

    // =========================================================================
    // 路径 3（重玩引导：预置已读 hints，从设置重玩 -> 回到 Step 1 且已读 hints 保留）
    // =========================================================================
    await browser.clickSelector('[data-result="menu"]');
    await browser.waitFor(`window.__HORRIBLE_DORM.state.screen === 'menu'`, { timeout: 3000 });
    await browser.evalJs(`(() => {
      const raw = JSON.parse(localStorage.getItem('horrible-dorm-reaction-v1'));
      raw.tutorial.hints = { 'hint.door.firstHit': 1765600000100 };
      localStorage.setItem('horrible-dorm-reaction-v1', JSON.stringify(raw));
      return true;
    })()`);
    await browser.goto(BASE, { wait: 2000 });
    await installHelpers(browser);
    await browser.clickSelector('[data-menu="settings"]');
    await browser.waitFor(`Boolean(document.querySelector('[data-tutorial-replay]'))`, { timeout: 3000 });
    await browser.clickSelector('[data-tutorial-replay]');
    await browser.waitFor(`window.__HORRIBLE_DORM?.state?.mode === 'tutorial'`, { timeout: 5000 });
    await waitForStep(browser, 'guide.p3.boarding');
    assert.equal(await browser.evalJs(`window.__HORRIBLE_DORM.state.seed`), TUTORIAL_RUN_CONFIG.seed);
    assert.equal(await browser.evalJs(`window.__HORRIBLE_DORM.state.difficulty`), TUTORIAL_RUN_CONFIG.difficulty);
    const hintsAfterReplay = await browser.evalJs(`window.__p5E2E.readSave()?.tutorial?.hints || {}`);
    assert.ok(hintsAfterReplay['hint.door.firstHit'] > 0, '重玩引导不应清空已读 hints');
    await browser.shot(path.join(shotDir, '04-replay-step1.png'));

    // =========================================================================
    // 路径 2（中途跳过：引导进行中跳过 -> 进正常局、无旧教程、skipped 持久化、刷新不强弹）
    // =========================================================================
    await browser.clickSelector('[data-guide-skip-all]');
    await browser.waitFor(`window.__HORRIBLE_DORM?.state?.mode === 'classic'`, { timeout: 5000 });
    await sleepMs(180);
    assert.equal(await browser.evalJs(`Boolean(document.querySelector('.panel--tutorial'))`), false, '跳过引导进入经典局不应弹旧版教程面板');
    const skippedSave = await browser.evalJs(`window.__p5E2E.readSave()`);
    assert.equal(skippedSave.tutorial.guide.status, 'skipped');
    await browser.shot(path.join(shotDir, '03-skip-to-normal.png'));

    // 刷新页面：不强弹引导且菜单显示「重玩引导」
    await browser.goto(BASE, { wait: 2000 });
    await installHelpers(browser);
    assert.equal(await browser.evalJs(`window.__HORRIBLE_DORM.state.screen`), 'menu');
    assert.equal(await browser.evalJs(`document.querySelector('[data-hd-guide]')?.hidden`), true, '跳过后刷新首页不得强弹引导');
    assert.equal(await browser.evalJs(`document.querySelector('[data-menu="tutorial"]')?.textContent?.trim()`), '重玩引导');

    // =========================================================================
    // 路径 4（中途继续 + Phase 3-2 边界：进行到第 3 步刷新恢复、清 hd-tutorial-seen-v1 开经典局不弹旧教程）
    // =========================================================================
    await browser.clickSelector('[data-menu="settings"]');
    await browser.waitFor(`Boolean(document.querySelector('[data-tutorial-replay]'))`, { timeout: 3000 });
    await browser.clickSelector('[data-tutorial-replay]');
    await browser.waitFor(`window.__HORRIBLE_DORM?.state?.mode === 'tutorial'`, { timeout: 5000 });
    await waitForStep(browser, 'guide.p3.boarding');
    assert.equal(await boardPlayerInRoom301(browser), true);
    await waitForStep(browser, 'guide.p3.dreamEconomy');
    await browser.evalJs(`window.__HORRIBLE_DORM.setDream(800); true`);
    await sleepMs(180);
    await buildFromDockOrSheet(browser, isMobile, 'economy', 'dream_mine');
    await placeFromSpotOrFallback(browser, 'dream_mine', {});
    await waitForStep(browser, 'guide.p3.firstTurret');

    // 刷新页面验证「继续引导」与 Phase 3-2 边界
    await browser.goto(BASE, { wait: 2000 });
    await installHelpers(browser);
    assert.equal(await browser.evalJs(`document.querySelector('[data-menu="tutorial"]')?.textContent?.trim()`), '继续引导');

    // Phase 3-2：人工清除 hd-tutorial-seen-v1 后开经典局，不得弹出旧教程面板
    await browser.evalJs(`localStorage.removeItem('hd-tutorial-seen-v1'); window.__HORRIBLE_DORM.startRun('room-301', 'normal'); true`);
    await browser.waitFor(`window.__HORRIBLE_DORM?.state?.mode === 'classic'`, { timeout: 4000 });
    await sleepMs(180);
    assert.equal(await browser.evalJs(`Boolean(document.querySelector('.panel--tutorial'))`), false, 'guide 进行中清除 seen 键开经典局不得弹旧教程');

    // 回到主菜单点「继续引导」，恢复到第 3 步（已上床），不重做第 1/2 步且已读 hints 保留
    await browser.evalJs(`window.__HORRIBLE_DORM.actions.goMenu(); true`);
    await browser.waitFor(`window.__HORRIBLE_DORM?.state?.screen === 'menu'`, { timeout: 3000 });
    await browser.clickSelector('[data-menu="tutorial"]');
    await browser.waitFor(`window.__HORRIBLE_DORM?.state?.mode === 'tutorial'`, { timeout: 5000 });
    await waitForStep(browser, 'guide.p3.firstTurret');
    assert.equal(await browser.evalJs(`window.__HORRIBLE_DORM.state.player.inBed`), true, '中途继续第3步应直接入住 bed');
    const hintsResumed = await browser.evalJs(`window.__p5E2E.readSave()?.tutorial?.hints || {}`);
    assert.ok(hintsResumed['hint.door.firstHit'] > 0, '中途继续后已读 hints 必须保持');
    await browser.shot(path.join(shotDir, '05-resume-midway.png'));

    // =========================================================================
    // 路径 5（图鉴 12 章可达与已读持久化回归）
    // =========================================================================
    await browser.evalJs(`window.__HORRIBLE_DORM.actions.goMenu(); true`);
    await browser.waitFor(`window.__HORRIBLE_DORM?.state?.screen === 'menu'`, { timeout: 3000 });
    await browser.clickSelector('[data-menu="codex"]');
    await browser.waitFor(`Boolean(document.querySelector('[data-tutorial-chapters-open]'))`, { timeout: 3000 });
    await browser.clickSelector('[data-tutorial-chapters-open]');
    await browser.waitFor(`Boolean(document.querySelector('[data-tut-chapters-root]'))`, { timeout: 3000 });
    const chapterIds = await browser.evalJs(`Array.from(document.querySelectorAll('[data-tut-chapter]')).map((el) => el.getAttribute('data-tut-chapter'))`);
    assert.equal(chapterIds.length, 12, '图鉴必须呈现全部 12 章');
    await clickVisibleSelector(browser, `[data-tut-chapter="ch08-blindbox"]`);
    await sleepMs(140);
    await clickVisibleSelector(browser, `[data-tut-chapter="ch12-playbook"]`);
    await sleepMs(140);
    const chaptersCheck = await browser.evalJs(`window.__p5E2E.checkOverlayOrBubble(${Boolean(isMobile)}, '.panel--help')`);
    assert.equal(chaptersCheck.ok, true, `图鉴章节面板布局失败: ${JSON.stringify(chaptersCheck)}`);
    const savedChapters = await browser.evalJs(`window.__p5E2E.readSave()?.tutorial?.chaptersRead || []`);
    assert.ok(savedChapters.includes('ch08-blindbox') && savedChapters.includes('ch12-playbook'), '章节已读应写入存档');
    await browser.shot(path.join(shotDir, '06-codex-12-chapters.png'));
    await browser.clickSelector('[data-overlay-close]');
    await sleepMs(120);

    // =========================================================================
    // 路径 6（6 条上下文提示全真机回归：含 inspector 入口、door 中性文案、blindbox 与 retreat 补齐）
    // =========================================================================
    await browser.evalJs(`(() => {
      const raw = JSON.parse(localStorage.getItem('horrible-dorm-reaction-v1'));
      raw.tutorial.guide.status = 'completed';
      raw.tutorial.guide.stepId = null;
      raw.tutorial.hints = {};
      localStorage.setItem('horrible-dorm-reaction-v1', JSON.stringify(raw));
      localStorage.setItem('hd-tutorial-seen-v1', '1');
      return true;
    })()`);
    await browser.goto(BASE, { wait: 2000 });
    await installHelpers(browser);
    await browser.evalJs(`window.__HORRIBLE_DORM.startRun('room-301', 'nightmare'); true`);
    await browser.waitFor(`window.__HORRIBLE_DORM?.state?.screen === 'game' && window.__HORRIBLE_DORM?.state?.player?.inBed === true`, { timeout: 4000 });
    await sleepMs(150);

    // 6.1 Phase 4-1：建一座催化台选中打开档案卡，清试剂为 0 后点击 aria-disabled 升级按钮触发 hint.reagent.shortage
    await browser.evalJs(`window.__HORRIBLE_DORM.setDream(2000); window.__HORRIBLE_DORM.setReagent(20); true`);
    const freeCat = await browser.evalJs(`window.__p5E2E.freeTile()`);
    await browser.evalJs(`(() => {
      const d = window.__HORRIBLE_DORM;
      const res = d.actions.buildAt('catalyst', {}, ${JSON.stringify(freeCat.tile)});
      d.setReagent(0);
      if (res?.id) d.actions.selectBuilding(res.id);
      return res?.ok;
    })()`);
    await browser.waitFor(`Boolean(document.querySelector('[data-insp="upgrade"]'))`, { timeout: 3000 });
    await sleepMs(140);
    await browser.clickSelector('[data-insp="upgrade"]');
    const inspHintBody = await assertHintVisibleAndHealthy(browser, isMobile, 'hint.reagent.shortage', 'inspector-reagent-shortage');
    assert.match(inspHintBody, /缺试剂/);
    await browser.shot(path.join(shotDir, '07-hint-inspector-reagent.png'));
    await browser.clickSelector('[data-hd-hint] [data-hint-dismiss]');
    await sleepMs(140);
    // 已读后再次点击不再重复触发
    await browser.clickSelector('[data-insp="upgrade"]');
    await sleepMs(140);
    assert.equal(await browser.evalJs(`window.__HORRIBLE_DORM.getActiveHint()`), null);

    // 6.2 Phase 4-2：触发 hint.door.firstHit 验证无「按 R」且含「补门」
    await browser.evalJs(`(() => {
      const d = window.__HORRIBLE_DORM;
      for (let i = 0; i < 120; i += 1) {
        if (i === 40 && d.state.activeNightmares?.[0]) d.state.activeNightmares[0].targetRoomId = d.state.roomId;
        d.advance(1);
        if (d.getActiveHint()?.id === 'hint.door.firstHit') break;
      }
      return d.getActiveHint()?.id || null;
    })()`);
    const doorHintBody = await assertHintVisibleAndHealthy(browser, isMobile, 'hint.door.firstHit', 'door-first-hit');
    assert.equal(/按\s*R/.test(doorHintBody), false, 'hint.door.firstHit 不得包含桌面 按 R');
    assert.match(doorHintBody, /点击气密门或补门按钮可手动补门/);
    await browser.clickSelector('[data-hd-hint] [data-hint-dismiss]');
    await sleepMs(120);

    // 6.3 Phase 4-3：真实盲盒开启触发 hint.blindbox.firstOpen
    await browser.evalJs(`window.__HORRIBLE_DORM.actions.selectBuilding(null); window.__HORRIBLE_DORM.setDream(3000); window.__HORRIBLE_DORM.setReagent(50); window.__HORRIBLE_DORM.advance(12); true`);
    await sleepMs(120);
    await buildFromDockOrSheet(browser, isMobile, 'blindbox', 'blind_box');
    await placeFromSpotOrFallback(browser, 'blind_box', {});
    await browser.evalJs(`window.__HORRIBLE_DORM.advance(0.2); true`);
    const boxHintBody = await assertHintVisibleAndHealthy(browser, isMobile, 'hint.blindbox.firstOpen', 'blindbox-first-open');
    assert.match(boxHintBody, /返还/);
    await browser.shot(path.join(shotDir, '08-hint-blindbox-open.png'));
    await browser.clickSelector('[data-hd-hint] [data-hint-dismiss]');
    await sleepMs(120);

    // 6.4 Phase 4-3：重开一局干净的正式 nightmare 对局（保留前面已读 hints），确保主魇初次进场残血回巢触发 hint.nightmare.retreat
    await browser.evalJs(`(() => {
      const d = window.__HORRIBLE_DORM;
      d.startRun('room-301', 'nightmare');
      return true;
    })()`);
    await browser.waitFor(`window.__HORRIBLE_DORM?.state?.screen === 'game' && window.__HORRIBLE_DORM?.state?.player?.inBed === true`, { timeout: 4000 });
    await sleepMs(140);
    const freeAcid = await browser.evalJs(`window.__p5E2E.freeTile()`);
    await browser.evalJs(`(() => {
      const d = window.__HORRIBLE_DORM;
      d.setDream(3000);
      d.actions.buildAt('acid', { stage: 1 }, ${JSON.stringify(freeAcid.tile)});
      for (let i = 0; i < 60 && d.state.activeNightmares.length === 0; i += 1) d.advance(1);
      for (let i = 0; i < 30; i += 1) {
        const nm = d.state.activeNightmares[0];
        if (!nm || nm.state === 'chase' || nm.state === 'attack') break;
        d.advance(1);
      }
      const nm = d.state.activeNightmares[0];
      if (nm) {
        nm.targetRoomId = d.state.roomId;
        nm.hp = Math.max(10, Math.round(nm.maxHp * 0.10));
        d.advance(0.6);
      }
      return { state: d.state.activeNightmares[0]?.state, hint: d.getActiveHint()?.id || null };
    })()`);
    const retreatHintBody = await assertHintVisibleAndHealthy(browser, isMobile, 'hint.nightmare.retreat', 'nightmare-retreat');
    assert.match(retreatHintBody, /硫酸|回血/);
    await browser.shot(path.join(shotDir, '09-hint-nightmare-retreat.png'));
    await browser.clickSelector('[data-hd-hint] [data-hint-dismiss]');
    await sleepMs(120);

    // 6.5 升床门槛 + 次魇预警回归 & 渲染同框截屏 + 降动效检查
    await browser.evalJs(`(() => {
      const d = window.__HORRIBLE_DORM;
      d.setDream(8000);
      d.setReagent(20);
      d.actions.upgradeBed();
      d.actions.upgradeBed();
      d.actions.upgradeBed();
      return d.getActiveHint()?.id || null;
    })()`);
    await assertHintVisibleAndHealthy(browser, isMobile, 'hint.bed.gateBlocked', 'bed-gate');
    await browser.clickSelector('[data-hd-hint] [data-hint-dismiss]');
    await sleepMs(120);

    // 验证所有 5 条已触发过的 hints 都持久化且关闭，并截小地图/室内设施同框图
    const finalHints = await browser.evalJs(`window.__p5E2E.readSave()?.tutorial?.hints || {}`);
    for (const id of [
      'hint.reagent.shortage',
      'hint.door.firstHit',
      'hint.blindbox.firstOpen',
      'hint.nightmare.retreat',
      'hint.bed.gateBlocked',
    ]) {
      assert.ok(finalHints[id] > 0, `提示 ${id} 应写入持久化 hints`);
    }
    await browser.evalJs(`document.querySelector('.hd-ui')?.classList.add('hd-reduce-motion'); true`);
    await sleepMs(140);
    await browser.shot(path.join(shotDir, '10-render-minimap-labels.png'));

    assert.deepEqual(browser.consoleErrors, [], `不应产生控制台错误: ${JSON.stringify(browser.consoleErrors)}`);
    assert.deepEqual(browser.exceptions, [], `不应产生未捕获异常: ${JSON.stringify(browser.exceptions)}`);
  } finally {
    await browser.close();
  }
}

test('Phase 5 桌面端 1280×720 全路径回归与遗留清理 E2E', { skip: problem || false }, async () => {
  await runPhase5E2E({ width: 1280, height: 720 });
});

test('Phase 5 移动端 390×844 全路径回归与遗留清理 E2E', { skip: problem || false }, async () => {
  await runPhase5E2E({ width: 390, height: 844 });
});

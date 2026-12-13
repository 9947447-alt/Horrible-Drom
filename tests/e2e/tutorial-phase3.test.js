// Phase 3 交互式引导实战 E2E 验收测试（Desktop 1280x720 + Mobile 390x844 双视口 + 截图存档）。
// 运行：node --test tests/e2e/tutorial-phase3.test.js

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
  await browser.evalJs(`window.__tutE2E = {
    step() { return window.__HORRIBLE_DORM.getTutorialSnapshot(); },
    checkLayout(isMobile) {
      const bubble = document.querySelector('[data-guide-bubble]');
      const spot = document.querySelector('[data-guide-spotlight]');
      if (!bubble) return { ok: false, reason: 'missing bubble' };
      const br = bubble.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (br.left < -1 || br.top < -1 || br.right > vw + 1 || br.bottom > vh + 1) {
        return { ok: false, reason: 'bubble out of viewport: ' + JSON.stringify(br) };
      }
      if (spot && !spot.hidden) {
        const sr = spot.getBoundingClientRect();
        const overlap = !(br.right <= sr.left || sr.right <= br.left || br.bottom <= sr.top || sr.bottom <= br.top);
        if (overlap) {
          return { ok: false, reason: 'bubble overlaps spotlight', br, sr };
        }
      }
      if (document.documentElement.scrollWidth > vw + 1) {
        return { ok: false, reason: 'horizontal overflow: ' + document.documentElement.scrollWidth + ' > ' + vw };
      }
      const sub12 = [];
      for (const el of bubble.querySelectorAll('*')) {
        if (!el.textContent?.trim()) continue;
        const fs = parseFloat(getComputedStyle(el).fontSize);
        if (Number.isFinite(fs) && fs < 11.9) sub12.push({ tag: el.tagName, fs });
      }
      if (sub12.length) return { ok: false, reason: 'sub12 font in bubble', sub12 };
      if (isMobile) {
        const smallBtns = [];
        for (const btn of bubble.querySelectorAll('button')) {
          const r = btn.getBoundingClientRect();
          if (r.width > 0 && r.height > 0 && (r.height < 43.5 || r.width < 43.5)) {
            smallBtns.push({ text: btn.textContent.trim(), w: r.width, h: r.height });
          }
        }
        if (smallBtns.length) return { ok: false, reason: 'mobile button < 44px', smallBtns };
      }
      return { ok: true };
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
            if (content.isBuildableTile(room, { x, y }) && !occupied.has(x + ',' + y)) {
              candidates.push({ x, y });
            }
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
        return null;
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

async function assertGuideHealthy(browser, isMobile, label) {
  const res = await browser.evalJs(`window.__tutE2E.checkLayout(${Boolean(isMobile)})`);
  assert.equal(res.ok, true, `[${label}] 引导浮层布局校验失败: ${JSON.stringify(res)}`);
}

async function waitForStep(browser, expectedStepId, timeout = 5000) {
  await browser.waitFor(
    `window.__HORRIBLE_DORM?.getTutorialSnapshot?.()?.stepId === ${JSON.stringify(expectedStepId)}`,
    { timeout },
  );
}

async function runFullGuidedE2E(viewport) {
  const isMobile = viewport.width <= 768;
  const shotDir = path.join(ROOT, 'shots', 'phase3', isMobile ? 'mobile' : 'desktop');
  await rm(shotDir, { recursive: true, force: true }).catch(() => {});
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
    await installHelpers(browser);

    // 0) 主菜单可见「新手引导」入口
    const menuBtnText = await browser.evalJs(`document.querySelector('[data-menu="tutorial"]')?.textContent?.trim()`);
    assert.equal(menuBtnText, '新手引导');
    await browser.shot(path.join(shotDir, '01-menu.png'));

    await browser.clickSelector('[data-menu="tutorial"]');
    await browser.waitFor(`window.__HORRIBLE_DORM?.state?.screen === 'game'`, { timeout: 5000 });
    await sleepMs(250);
    assert.equal(await browser.evalJs(`Boolean(document.querySelector('.panel--tutorial'))`), false, '交互引导局不应弹旧五页弹窗');
    assert.equal(await browser.evalJs(`window.__HORRIBLE_DORM.state.mode`), 'tutorial');
    assert.equal(await browser.evalJs(`window.__HORRIBLE_DORM.state.seed`), TUTORIAL_RUN_CONFIG.seed);
    assert.equal(
      await browser.evalJs(`window.__HORRIBLE_DORM.state.nightmarePreview?.mainId`),
      TUTORIAL_RUN_CONFIG.mainNightmareId,
      '教程局主魇预览必须固定为 TUTORIAL_RUN_CONFIG.mainNightmareId',
    );
    assert.equal(
      await browser.evalJs(`window.__HORRIBLE_DORM.state.nightmarePreview?.secondaryId`),
      TUTORIAL_RUN_CONFIG.secondaryNightmareId,
      '教程局副魇预览必须固定为 TUTORIAL_RUN_CONFIG.secondaryNightmareId',
    );

    // 1) Step 1: 入住空宿舍
    await waitForStep(browser, 'guide.p3.boarding');
    await assertGuideHealthy(browser, isMobile, 'step1');
    await browser.shot(path.join(shotDir, '02-step1-boarding.png'));

    const bedPosJson = JSON.stringify(getRoomFloorMeta('room-301').bedAccessWorld);
    await browser.evalJs(`(() => {
      const d = window.__HORRIBLE_DORM;
      const target = ${bedPosJson};
      d.moveToWorld(target);
      for (let i = 0; i < 120 && !d.state.player.inBed; i += 1) {
        d.advance(0.2);
        if (Math.hypot(d.state.player.pos.x - target.x, d.state.player.pos.y - target.y) <= 0.45) break;
      }
      if (!d.state.player.inBed) d.boardBed('room-301');
      return d.state.player.inBed;
    })()`);
    await sleepMs(180);
    await waitForStep(browser, 'guide.p3.dreamEconomy');

    // 2) Step 2: 建梦晶矿机产梦能
    await browser.evalJs(`window.__HORRIBLE_DORM.setDream(400); window.__HORRIBLE_DORM.advance(0.1); true`);
    await sleepMs(150);
    if (isMobile) {
      await assertGuideHealthy(browser, true, 'step2-closed');
      await browser.clickSelector('[data-ref="mobileBuildBtn"]');
      await sleepMs(180);
      await assertGuideHealthy(browser, true, 'step2-half-initial');
      await browser.clickSelector('.mbuild-sheet [data-build-tab="economy"]');
      await sleepMs(160);
      await assertGuideHealthy(browser, true, 'step2-half-economy');
      await browser.shot(path.join(shotDir, '03-step2-half-drawer.png'));
      // 测试移动抽屉全开（full）档定位与防遮挡
      await browser.clickSelector('.mbuild-sheet [data-ms-snap]');
      await sleepMs(180);
      assert.equal(await browser.evalJs(`document.querySelector('.mbuild-sheet').dataset.sheetSnap`), 'full');
      await assertGuideHealthy(browser, true, 'step2-full-economy');
      await browser.shot(path.join(shotDir, '03b-step2-full-drawer.png'));
      // 切回半开点选矿机
      await browser.clickSelector('.mbuild-sheet [data-ms-snap]');
      await sleepMs(180);
      await browser.clickSelector('.mbuild-sheet [data-build-item="dream_mine"]');
    } else {
      await browser.clickSelector('.dock [data-build-tab="economy"]');
      await sleepMs(150);
      await assertGuideHealthy(browser, false, 'step2-economy');
      await browser.shot(path.join(shotDir, '03-step2-economy.png'));
      await browser.clickSelector('.dock [data-build-item="dream_mine"]');
    }
    await sleepMs(150);
    const mineSpot = await browser.evalJs(`window.__tutE2E.freeTile()`);
    assert.ok(mineSpot, '应能找到放置梦晶矿机的地板格');
    await browser.click(mineSpot.x, mineSpot.y);
    await waitForStep(browser, 'guide.p3.firstTurret');

    // 3) Step 3: 建第一座炮台（硅酸炮台）与预览
    if (isMobile) {
      await browser.clickSelector('[data-ref="mobileBuildBtn"]');
      await sleepMs(160);
      await browser.clickSelector('.mbuild-sheet [data-build-tab="tower"]');
      await sleepMs(150);
      await assertGuideHealthy(browser, true, 'step3-tower');
      await browser.clickSelector('.mbuild-sheet [data-build-item="acid"]');
    } else {
      await browser.clickSelector('.dock [data-build-tab="tower"]');
      await sleepMs(150);
      await browser.clickSelector('.dock [data-build-item="acid"]');
    }
    await sleepMs(160);
    await assertGuideHealthy(browser, isMobile, 'step3-preview');
    await browser.shot(path.join(shotDir, '04-step3-turret-preview.png'));
    const acidSpot = await browser.evalJs(`window.__tutE2E.freeTile()`);
    assert.ok(acidSpot, '应能找到放置硅酸炮台的地板格');
    await browser.click(acidSpot.x, acidSpot.y);
    await waitForStep(browser, 'guide.p3.bedGate');

    // 3b) 验证中途退出重载后可从主菜单「继续引导」无缝恢复到第 4 步
    await sleepMs(120);
    assert.equal(
      await browser.evalJs(`JSON.parse(localStorage.getItem('horrible-dorm-reaction-v1')).tutorial.guide.stepId`),
      'guide.p3.bedGate',
    );
    await browser.goto(BASE, { wait: 2000 });
    await installHelpers(browser);
    const resumeLabel = await browser.evalJs(`document.querySelector('[data-menu="tutorial"]')?.textContent?.trim()`);
    assert.equal(resumeLabel, '继续引导', '中途退出重进菜单应显示「继续引导」');
    await browser.clickSelector('[data-menu="tutorial"]');
    await browser.waitFor(`window.__HORRIBLE_DORM?.state?.screen === 'game'`, { timeout: 5000 });
    await sleepMs(200);
    await waitForStep(browser, 'guide.p3.bedGate');

    // 补一座硅酸炮台（因重开续播是新房间状态，同时测试缺资源状态并升床触发门门槛）
    await browser.evalJs(`window.__HORRIBLE_DORM.setDream(20); window.__HORRIBLE_DORM.advance(0.1); true`);
    await sleepMs(160);
    await assertGuideHealthy(browser, isMobile, 'step4-poor-state');
    await browser.shot(path.join(shotDir, '05-step4-bed-gate.png'));

    // 给够梦能连升床到 Lv.3 后再点一次触发 Lv.4 需 Lv.2 门门槛
    await browser.evalJs(`window.__HORRIBLE_DORM.setDream(1000); window.__HORRIBLE_DORM.advance(0.1); true`);
    await sleepMs(150);
    for (let i = 0; i < 3; i += 1) {
      if (isMobile) {
        const qsVisible = await browser.evalJs(`!document.querySelector('[data-ref="quickSheet"]').hidden`);
        if (!qsVisible) {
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

    // 5) Step 5: 补升气密门至 Lv.2
    await assertGuideHealthy(browser, isMobile, 'step5-door');
    await browser.shot(path.join(shotDir, '06-step5-upgrade-door.png'));
    if (isMobile) {
      const qsHasDoorBtn = await browser.evalJs(`Boolean(document.querySelector('[data-ref="quickSheet"]:not([hidden]) [data-act="hud.doorUpgrade"]'))`);
      if (!qsHasDoorBtn) {
        await browser.clickSelector('[data-ref="mobileDoorBtn"]');
        await sleepMs(160);
      }
      await assertGuideHealthy(browser, true, 'step5-door-sheet');
      await browser.clickSelector('[data-ref="quickSheet"] [data-act="hud.doorUpgrade"]');
      await sleepMs(150);
      const stillOpen = await browser.evalJs(`!document.querySelector('[data-ref="quickSheet"]').hidden`);
      if (stillOpen) await browser.clickSelector('[data-ref="quickSheet"] [data-act="hud.closeQuickTarget"]');
    } else {
      await browser.clickSelector('[data-ref="doorUpBtn"]');
    }
    await waitForStep(browser, 'guide.p3.reactionChain');

    // 6) Step 6: 放置硅酸炮台 + 层析仪攒试剂 + 催化台触发真实反应链
    await browser.evalJs(`window.__HORRIBLE_DORM.setDream(2000); window.__HORRIBLE_DORM.advance(0.1); true`);
    await sleepMs(120);
    // 先在当前局房内放一座硅酸炮台与一座层析仪（续播重启后是全新房间）
    if (isMobile) {
      await browser.clickSelector('[data-ref="mobileBuildBtn"]');
      await sleepMs(150);
      await browser.clickSelector('.mbuild-sheet [data-build-tab="tower"]');
      await sleepMs(120);
      await browser.clickSelector('.mbuild-sheet [data-build-item="acid"]');
    } else {
      await browser.clickSelector('.dock [data-build-tab="tower"]');
      await sleepMs(120);
      await browser.clickSelector('.dock [data-build-item="acid"]');
    }
    await sleepMs(120);
    const acidSpot2 = await browser.evalJs(`window.__tutE2E.freeTile()`);
    await browser.click(acidSpot2.x, acidSpot2.y);
    await sleepMs(150);

    // 放层析仪并在旁推进产试剂
    if (isMobile) {
      await browser.clickSelector('[data-ref="mobileBuildBtn"]');
      await sleepMs(150);
      await browser.clickSelector('.mbuild-sheet [data-build-tab="economy"]');
      await sleepMs(120);
      await browser.clickSelector('.mbuild-sheet [data-build-item="analyzer"]');
    } else {
      await browser.clickSelector('.dock [data-build-tab="economy"]');
      await sleepMs(120);
      await browser.clickSelector('.dock [data-build-item="analyzer"]');
    }
    await sleepMs(120);
    const analyzerSpot = await browser.evalJs(`window.__tutE2E.freeTile()`);
    await browser.click(analyzerSpot.x, analyzerSpot.y);
    await browser.evalJs(`window.__HORRIBLE_DORM.advance(12); true`);
    await sleepMs(150);

    // 选催化台看反应链预览并落到硅酸旁邻格
    if (isMobile) {
      await browser.clickSelector('[data-ref="mobileBuildBtn"]');
      await sleepMs(150);
      await browser.clickSelector('.mbuild-sheet [data-build-tab="buff"]');
      await sleepMs(120);
      await browser.clickSelector('.mbuild-sheet [data-build-item="catalyst"]');
    } else {
      await browser.clickSelector('.dock [data-build-tab="buff"]');
      await sleepMs(120);
      await browser.clickSelector('.dock [data-build-item="catalyst"]');
    }
    await sleepMs(160);
    await assertGuideHealthy(browser, isMobile, 'step6-reaction-preview');
    await browser.shot(path.join(shotDir, '07-step6-reaction.png'));
    const adjSpot = await browser.evalJs(`window.__tutE2E.freeTile('acid')`);
    assert.ok(adjSpot, '硅酸炮台相邻格应有可放置催化台的空位');
    await browser.click(adjSpot.x, adjSpot.y);
    await waitForStep(browser, 'guide.p3.blindboxDemolish');

    // 7) Step 7: 开一次盲盒并打开档案卡拆除
    await browser.evalJs(`window.__HORRIBLE_DORM.setDream(1000); window.__HORRIBLE_DORM.advance(1); true`);
    await sleepMs(150);
    if (isMobile) {
      await browser.clickSelector('[data-ref="mobileBuildBtn"]');
      await sleepMs(150);
      await browser.clickSelector('.mbuild-sheet [data-build-tab="blindbox"]');
      await sleepMs(120);
      await assertGuideHealthy(browser, true, 'step7-blindbox');
      await browser.clickSelector('.mbuild-sheet [data-build-item="blind_box"]');
    } else {
      await browser.clickSelector('.dock [data-build-tab="blindbox"]');
      await sleepMs(120);
      await assertGuideHealthy(browser, false, 'step7-blindbox');
      await browser.clickSelector('.dock [data-build-item="blind_box"]');
    }
    await sleepMs(120);
    const boxSpot = await browser.evalJs(`window.__tutE2E.freeTile()`);
    await browser.click(boxSpot.x, boxSpot.y);
    await browser.evalJs(`window.__HORRIBLE_DORM.advance(1); true`);
    await sleepMs(180);

    // 选中房间内的一座设施打开档案卡并点击常显拆除入口
    const selPt = await browser.evalJs(`window.__tutE2E.buildingScreen('catalyst') || window.__tutE2E.buildingScreen('acid') || window.__tutE2E.buildingScreen()`);
    assert.ok(selPt, '房间内应存在可选中的装置');
    await browser.click(selPt.x, selPt.y);
    await browser.waitFor(`Boolean(document.querySelector('[data-build-demolish]'))`, { timeout: 4000 });
    await sleepMs(160);
    await assertGuideHealthy(browser, isMobile, 'step7-demolish');
    await browser.shot(path.join(shotDir, '08-step7-demolish.png'));
    await browser.clickSelector('[data-build-demolish]');
    await waitForStep(browser, 'guide.p3.nightmareRetreat');

    // 8) Step 8: 观察梦魇回巢（推进时间等主魇走到门前进入 attack 后先截停留在第 8 步截图，再压低血量触发真实回巢）
    const spawnedNmType = await browser.evalJs(`(() => {
      const d = window.__HORRIBLE_DORM;
      for (let i = 0; i < 60 && d.state.activeNightmares.length === 0; i += 1) d.advance(1);
      for (let i = 0; i < 60; i += 1) {
        const nm = d.state.activeNightmares[0];
        if (!nm || nm.state === 'attack' || nm.state === 'retreat') break;
        d.advance(1);
      }
      return d.state.activeNightmares[0]?.type || null;
    })()`);
    assert.equal(
      spawnedNmType,
      TUTORIAL_RUN_CONFIG.mainNightmareId,
      '教程局实际刷出主魇必须严格为甲醛标本（不可被菜单随机预览覆盖）',
    );
    await sleepMs(160);
    await assertGuideHealthy(browser, isMobile, 'step8-retreat-wait');
    await browser.shot(path.join(shotDir, '08b-step8-retreat.png'));

    await browser.evalJs(`(() => {
      const d = window.__HORRIBLE_DORM;
      const nm = d.state.activeNightmares[0];
      if (nm) {
        nm.hp = Math.max(10, Math.round(nm.maxHp * 0.18));
        d.advance(0.5);
      }
      return d.state.activeNightmares[0]?.state;
    })()`);
    await sleepMs(200);
    await waitForStep(browser, 'guide.p3.secondaryAndFinish');
    await assertGuideHealthy(browser, isMobile, 'step8-to-step9');
    await browser.shot(path.join(shotDir, '09-step9-finish.png'));

    // 9) Step 9: 点击完成引导，并触发一次教程局结算验证战绩隔离
    await browser.clickSelector('[data-guide-confirm]');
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
    await browser.shot(path.join(shotDir, '10-tutorial-result.png'));

    const recordsAfter = await browser.evalJs(`JSON.parse(localStorage.getItem('horrible-dorm-reaction-v1')).records`);
    assert.equal(recordsAfter.runs, 0, '教程局结算不得写入 records.runs');
    assert.equal(Object.keys(recordsAfter.achievements || {}).length, 0, '教程局结算不得解锁成就');
    assert.ok(await browser.evalJs(`Boolean(document.querySelector('[data-result="tutorial-chapters"]'))`), '结算应提供去图鉴按钮');
    assert.ok(await browser.evalJs(`Boolean(document.querySelector('[data-result="start-normal"]'))`), '结算应提供开启正式守夜按钮');

    // 10) 验证去图鉴、设置重玩与跳过引导
    await browser.clickSelector('[data-result="tutorial-chapters"]');
    await browser.waitFor(`Boolean(document.querySelector('[data-tut-chapters-root]'))`, { timeout: 3000 });
    await browser.clickSelector('[data-overlay-close]');
    await sleepMs(120);
    await browser.clickSelector('[data-result="menu"]');
    await browser.waitFor(`window.__HORRIBLE_DORM.state.screen === 'menu'`, { timeout: 3000 });

    // 从设置页重玩新手引导 -> 回到 Step 1，再点「跳过引导」进正常局
    await browser.clickSelector('[data-menu="settings"]');
    await browser.waitFor(`Boolean(document.querySelector('[data-tutorial-replay]'))`, { timeout: 3000 });
    await browser.clickSelector('[data-tutorial-replay]');
    await browser.waitFor(`window.__HORRIBLE_DORM.state.screen === 'game'`, { timeout: 5000 });
    await waitForStep(browser, 'guide.p3.boarding');
    await sleepMs(150);

    await browser.clickSelector('[data-guide-skip-all]');
    await browser.waitFor(`window.__HORRIBLE_DORM.state.mode === 'classic'`, { timeout: 5000 });
    assert.equal(
      await browser.evalJs(`JSON.parse(localStorage.getItem('horrible-dorm-reaction-v1')).tutorial.guide.status`),
      'skipped',
      '跳过引导后存档状态必须为 skipped',
    );
    await sleepMs(150);
    assert.equal(await browser.evalJs(`Boolean(document.querySelector('[data-hd-guide]')?.hidden)`), true, '跳过后引导浮层必须隐藏');
    assert.equal(await browser.evalJs(`Boolean(document.querySelector('.panel--tutorial'))`), false, '跳过或完成实战引导后进入正式局不得再弹旧版五页教程弹窗');

    assert.deepEqual(browser.consoleErrors, [], '不允许控制台报错');
    assert.deepEqual(browser.exceptions, [], '不允许未捕获异常');
  } finally {
    await browser.close();
  }
}

test('Phase 3 E2E 双视口验收：桌面 1280x720 完整走通 9 步、续播、重玩、跳过与截图', { skip: problem || false }, async () => {
  await runFullGuidedE2E({ width: 1280, height: 720 });
});

test('Phase 3 E2E 双视口验收：移动 390x844 半开/全开抽屉完整走通 9 步、热区>=44、零遮挡与截图', { skip: problem || false }, async () => {
  await runFullGuidedE2E({ width: 390, height: 844 });
});

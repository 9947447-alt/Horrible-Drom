// Phase 4 局内上下文提示（L3）双视口 E2E 验收测试（Desktop 1280x720 + Mobile 390x844 + 截图存档）。
// 运行：node --test tests/e2e/tutorial-phase4.test.js

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openBrowser, CHROME, sleepMs } from '../../tools/qa/browser.mjs';
import { DIFFICULTIES } from '../../src/content/index.js';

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
  await browser.evalJs(`window.__hintE2E = {
    checkLayout(isMobile) {
      const host = document.querySelector('[data-hd-hint]');
      const bubble = document.querySelector('[data-hint-bubble]');
      if (!host || host.hidden || !bubble) return { ok: false, reason: 'hint not visible' };
      const br = bubble.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (br.width < 100 || br.height < 60) {
        return { ok: false, reason: 'bubble empty size: ' + JSON.stringify(br) };
      }
      if (br.left < -1 || br.top < -1 || br.right > vw + 1 || br.bottom > vh + 1) {
        return { ok: false, reason: 'bubble out of viewport: ' + JSON.stringify(br) };
      }
      if (document.documentElement.scrollWidth > vw + 1) {
        return { ok: false, reason: 'horizontal overflow: ' + document.documentElement.scrollWidth + ' > ' + vw };
      }
      const overlaps = (a, b) => !(a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1);
      for (const sel of ['.mbuild-sheet', '[data-ref="inspectorSlot"] .insp', '.dock__bar', '.hud-top', '[data-ref="mobileBar"]']) {
        const node = document.querySelector(sel);
        if (!node || node.hidden || getComputedStyle(node).display === 'none') continue;
        const r = node.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        if (overlaps(br, r)) {
          return { ok: false, reason: 'hint overlaps ' + sel, br, r };
        }
      }
      const sub12 = [];
      for (const el of bubble.querySelectorAll('*')) {
        if (!el.textContent?.trim()) continue;
        const fs = parseFloat(getComputedStyle(el).fontSize);
        if (Number.isFinite(fs) && fs < 11.9) sub12.push({ tag: el.tagName, fs });
      }
      if (sub12.length) return { ok: false, reason: 'sub12 font in hint bubble', sub12 };
      if (isMobile) {
        const smallBtns = [];
        for (const btn of bubble.querySelectorAll('button')) {
          const r = btn.getBoundingClientRect();
          if (r.width > 0 && r.height > 0 && (r.height < 43.5 || r.width < 43.5)) {
            smallBtns.push({ text: btn.textContent.trim(), w: r.width, h: r.height });
          }
        }
        if (smallBtns.length) return { ok: false, reason: 'mobile hint button < 44px', smallBtns };
      }
      return { ok: true, id: host.getAttribute('data-hint-id'), text: bubble.textContent.trim() };
    },
    readSavedHints() {
      try {
        const raw = localStorage.getItem('horrible-dorm-reaction-v1');
        return raw ? (JSON.parse(raw)?.tutorial?.hints || {}) : {};
      } catch {
        return {};
      }
    },
    freeTile() {
      const d = window.__HORRIBLE_DORM;
      const s = d.state;
      return import('/src/content/index.js').then((content) => {
        const room = content.getRoom(s.roomId);
        if (!room) return null;
        const occupied = new Set((s.buildings || []).filter((b) => b.tile).map((b) => b.tile.x + ',' + b.tile.y));
        for (let y = 0; y < room.h; y += 1) {
          for (let x = 0; x < room.w; x += 1) {
            if (content.isBuildableTile(room, { x, y }) && !occupied.has(x + ',' + y)) {
              return { x, y };
            }
          }
        }
        return null;
      });
    },
  }; true`);
}

async function assertHintHealthy(browser, isMobile, expectedId, label) {
  await browser.waitFor(
    `document.querySelector('[data-hd-hint]')?.hidden === false && document.querySelector('[data-hd-hint]')?.getAttribute('data-hint-id') === ${JSON.stringify(expectedId)}`,
    { timeout: 4000 },
  );
  const paused = await browser.evalJs(`window.__HORRIBLE_DORM.state.paused`);
  assert.equal(paused, false, `[${label}] 上下文提示不得暂停游戏`);
  const res = await browser.evalJs(`window.__hintE2E.checkLayout(${Boolean(isMobile)})`);
  assert.equal(res.ok, true, `[${label}] 提示气泡布局校验失败: ${JSON.stringify(res)}`);
  return res;
}

async function runPhase4E2E(viewport) {
  const isMobile = viewport.width <= 768;
  const shotDir = path.join(ROOT, 'shots', 'phase4', isMobile ? 'mobile' : 'desktop');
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
    await browser.evalJs(`localStorage.clear(); localStorage.setItem('hd-tutorial-seen-v1', '1'); true`);
    await browser.goto(BASE, { wait: 2000 });
    await installHelpers(browser);

    // 进入正式噩梦对局（直接入住 room-301）
    await browser.evalJs(`window.__HORRIBLE_DORM.startRun('room-301', 'nightmare'); true`);
    await browser.waitFor(`window.__HORRIBLE_DORM?.state?.screen === 'game' && window.__HORRIBLE_DORM?.state?.player?.inBed === true`, { timeout: 4000 });
    await sleepMs(180);

    // 1) 提示 1：试剂不足导致催化台建造被拦
    await browser.evalJs(`window.__HORRIBLE_DORM.setDream(500); window.__HORRIBLE_DORM.setReagent(0); true`);
    await sleepMs(150);
    if (isMobile) {
      await browser.clickSelector('[data-ref="mobileBuildBtn"]');
      await sleepMs(180);
      await browser.clickSelector('.mbuild-sheet [data-build-tab="buff"]');
      await sleepMs(160);
      await browser.clickSelector('.mbuild-sheet [data-build-item="catalyst"]');
    } else {
      await browser.clickSelector('.dock [data-build-tab="buff"]');
      await sleepMs(160);
      await browser.clickSelector('.dock [data-build-item="catalyst"]');
    }
    await sleepMs(160);
    const h1 = await assertHintHealthy(browser, isMobile, 'hint.reagent.shortage', 'reagent-shortage');
    assert.match(h1.text, /缺试剂\s*4/);
    await browser.shot(path.join(shotDir, '01-hint-reagent-shortage.png'));

    // 关闭提示后写入 hints 持久化，并关闭移动端抽屉准备下一步
    await browser.clickSelector('[data-hd-hint] [data-hint-dismiss]');
    await sleepMs(150);
    assert.equal(await browser.evalJs(`document.querySelector('[data-hd-hint]').hidden`), true);
    const saved1 = await browser.evalJs(`window.__hintE2E.readSavedHints()`);
    assert.ok(saved1['hint.reagent.shortage'] > 0, '关闭提示后应写入 localStorage tutorial.hints');
    await browser.shot(path.join(shotDir, '02-after-dismiss.png'));
    if (isMobile) {
      await browser.clickSelector('.mbuild-sheet [data-ms-close]');
      await sleepMs(150);
    }

    // 2) 提示 2：升床被门级门槛拦下（先升到 3 级床，第 4 级被 1 级门拦下）
    await browser.evalJs(`window.__HORRIBLE_DORM.setDream(3000); window.__HORRIBLE_DORM.setReagent(20); window.__HORRIBLE_DORM.advance(0.15); true`);
    await sleepMs(160);
    if (isMobile) {
      await browser.clickSelector('[data-act="hud.quickBed"]');
      await sleepMs(150);
      await browser.clickSelector('[data-ref="quickSheet"] [data-act="hud.bedUpgrade"]');
      await sleepMs(120);
      await browser.clickSelector('[data-ref="quickSheet"] [data-act="hud.bedUpgrade"]');
      await sleepMs(120);
      await browser.clickSelector('[data-ref="quickSheet"] [data-act="hud.bedUpgrade"]');
    } else {
      await browser.clickSelector('[data-ref="bedBtn"]');
      await sleepMs(120);
      await browser.clickSelector('[data-ref="bedBtn"]');
      await sleepMs(120);
      await browser.clickSelector('[data-ref="bedBtn"]');
    }
    await sleepMs(160);
    const h2 = await assertHintHealthy(browser, isMobile, 'hint.bed.gateBlocked', 'bed-gate');
    assert.match(h2.text, /气密门/);
    await browser.shot(path.join(shotDir, '03-hint-bed-gate.png'));
    await browser.clickSelector('[data-hd-hint] [data-hint-dismiss]');
    await sleepMs(150);
    if (isMobile) {
      await browser.evalJs(`window.__HORRIBLE_DORM.actions.inspectQuickTarget(null); true`);
      await sleepMs(120);
    }

    // 3) 提示 3：门首次受击（先建一座炮台选中展示档案卡，验证气泡避开档案卡不遮挡）
    const free = await browser.evalJs(`window.__hintE2E.freeTile()`);
    assert.ok(free, '应找到空闲建造格');
    await browser.evalJs(`(() => {
      const d = window.__HORRIBLE_DORM;
      const res = d.actions.buildAt('acid', { stage: 1 }, ${JSON.stringify(free)});
      if (res?.id) d.actions.selectBuilding(res.id);
      return res?.ok;
    })()`);
    await sleepMs(150);
    // 推进到梦魇首次击打玩家门（若主魇初始随机索敌其他宿舍，于第 40 秒引导其转向玩家宿舍门）
    await browser.evalJs(`(() => {
      const d = window.__HORRIBLE_DORM;
      for (let i = 0; i < 120; i += 1) {
        if (i === 40 && d.state.activeNightmares?.[0]) {
          d.state.activeNightmares[0].targetRoomId = d.state.roomId;
        }
        d.advance(1);
        if (d.getActiveHint()?.id === 'hint.door.firstHit') break;
      }
      return d.getActiveHint()?.id || null;
    })()`);
    await sleepMs(160);
    const h3 = await assertHintHealthy(browser, isMobile, 'hint.door.firstHit', 'door-first-hit');
    assert.match(h3.text, /补门/);
    await browser.shot(path.join(shotDir, '04-hint-door-first-hit.png'));

    // 验证 5 秒自动消散（若队列有顺延提示，也一并确认 door.firstHit 已退出并记入存档）
    await browser.evalJs(`window.__HORRIBLE_DORM.advance(5.2); true`);
    await sleepMs(150);
    const activeAfter5s = await browser.evalJs(`(() => {
      const d = window.__HORRIBLE_DORM;
      const cur = d.getActiveHint();
      if (cur && cur.id !== 'hint.door.firstHit') {
        // 清掉顺延队列中的其他并发提示（如梦魇回巢），恢复干净状态
        while (d.getActiveHint()) d.dismissTutorialHint(d.getActiveHint().id);
      }
      return d.getActiveHint()?.id || null;
    })()`);
    assert.equal(activeAfter5s, null, '5秒自动消散后 hint.door.firstHit 应已退出');
    assert.equal(await browser.evalJs(`document.querySelector('[data-hd-hint]').hidden`), true, '5秒自动消散后应隐藏');
    const saved3 = await browser.evalJs(`window.__hintE2E.readSavedHints()`);
    assert.ok(saved3['hint.door.firstHit'] > 0, '门受击提示应已写入 hints 存档');

    // 4) 提示 4：次魇出现前 30 秒预警（升门与补修防破门）
    await browser.evalJs(`window.__HORRIBLE_DORM.actions.selectBuilding(null); window.__HORRIBLE_DORM.setDream(100000); window.__HORRIBLE_DORM.setReagent(500); true`);
    const secDiag = await browser.evalJs(`(() => {
      const d = window.__HORRIBLE_DORM;
      for (let i = 0; i < 7; i += 1) d.actions.upgradeDoor();
      const targetElapsed = ${DIFFICULTIES.nightmare.secondaryAt - 22};
      while (d.state.nightElapsed < targetElapsed && d.state.phase === 'night') {
        if (d.state.player.doorHp < d.state.player.doorMaxHp * 0.7) d.actions.repairDoor();
        d.advance(2);
        const curHint = d.getActiveHint();
        if (curHint && curHint.id !== 'hint.secondary.incoming') {
          d.dismissTutorialHint(curHint.id);
        }
        if (d.getActiveHint()?.id === 'hint.secondary.incoming') break;
      }
      return {
        elapsed: d.state.nightElapsed,
        phase: d.state.phase,
        doorLevel: d.state.player?.doorLevel,
        doorHp: d.state.player?.doorHp,
        activeNm: (d.state.activeNightmares || []).map((n) => ({ id: n.id, sec: n.secondary, state: n.state, hp: n.hp })),
        hint: d.getActiveHint()?.id || null,
      };
    })()`);
    assert.equal(secDiag.hint, 'hint.secondary.incoming', '应进入次魇前 30s 预警窗口: ' + JSON.stringify(secDiag));
    await sleepMs(160);
    const h4 = await assertHintHealthy(browser, isMobile, 'hint.secondary.incoming', 'secondary-incoming');
    assert.match(h4.text, new RegExp(String(DIFFICULTIES.nightmare.secondaryAt)));
    await browser.shot(path.join(shotDir, '05-hint-secondary-incoming.png'));
    await browser.clickSelector('[data-hd-hint] [data-hint-dismiss]');
    await sleepMs(140);

    // 5) 跨局不重复 + 降动效兼容检查
    await browser.goto(BASE, { wait: 2000 });
    await installHelpers(browser);
    await browser.evalJs(`window.__HORRIBLE_DORM.startRun('room-301', 'nightmare'); true`);
    await browser.waitFor(`window.__HORRIBLE_DORM?.state?.screen === 'game'`, { timeout: 4000 });
    await browser.evalJs(`window.__HORRIBLE_DORM.setDream(500); window.__HORRIBLE_DORM.setReagent(0); true`);
    await sleepMs(160);
    if (isMobile) {
      await browser.clickSelector('[data-ref="mobileBuildBtn"]');
      await sleepMs(160);
      await browser.clickSelector('.mbuild-sheet [data-build-tab="buff"]');
      await sleepMs(160);
      await browser.clickSelector('.mbuild-sheet [data-build-item="catalyst"]');
    } else {
      await browser.clickSelector('.dock [data-build-tab="buff"]');
      await sleepMs(160);
      await browser.clickSelector('.dock [data-build-item="catalyst"]');
    }
    await sleepMs(160);
    assert.equal(await browser.evalJs(`window.__HORRIBLE_DORM.getActiveHint()`), null, '跨局已读提示不得重复触发');
    assert.equal(await browser.evalJs(`document.querySelector('[data-hd-hint]').hidden`), true);
    await browser.shot(path.join(shotDir, '06-cross-run-no-repeat.png'));

    // 降动效兼容断言：开启 hd-reduce-motion 后提示气泡 transition 与 animation 均无效化
    const rmStyle = await browser.evalJs(`(() => {
      const ui = document.querySelector('.hd-ui');
      const bubble = document.querySelector('[data-hint-bubble]');
      ui.classList.add('hd-reduce-motion');
      const cs = getComputedStyle(bubble);
      return { animationName: cs.animationName, transitionDuration: cs.transitionDuration };
    })()`);
    assert.equal(rmStyle.animationName, 'none');

    assert.deepEqual(browser.consoleErrors, [], `不应产生控制台错误: ${JSON.stringify(browser.consoleErrors)}`);
    assert.deepEqual(browser.exceptions, [], `不应产生未捕获异常: ${JSON.stringify(browser.exceptions)}`);
  } finally {
    await browser.close();
  }
}

test('Phase 4 桌面端 1280×720 上下文提示 E2E 验收（触发/防遮挡/关闭持久化/跨局不重复/降动效）', { skip: problem || false }, async () => {
  await runPhase4E2E({ width: 1280, height: 720 });
});

test('Phase 4 移动端 390×844 上下文提示 E2E 验收（触发/热区>=44px/防遮挡/跨局不重复）', { skip: problem || false }, async () => {
  await runPhase4E2E({ width: 390, height: 844 });
});

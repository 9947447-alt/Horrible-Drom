// Phase 2 图鉴教程章节页 UI 静态与渲染契约测试。
// 运行：node --test tests/tutorial-ui-contract.test.js

import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  getTutorialChapters,
  renderInjectedParagraphHtml,
  renderTutorialChaptersMarkup,
  mountTutorialChaptersPanel,
} from '../src/ui/tutorial.js';
import { HELP_TABS } from '../src/ui/overlays.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function stripHtmlTags(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

test('src/ui/tutorial.js 导出全部预期渲染函数与 12 章数据', () => {
  assert.equal(typeof getTutorialChapters, 'function');
  assert.equal(typeof renderInjectedParagraphHtml, 'function');
  assert.equal(typeof renderTutorialChaptersMarkup, 'function');
  assert.equal(typeof mountTutorialChaptersPanel, 'function');

  const chapters = getTutorialChapters();
  assert.equal(chapters.length, 12, 'UI 章节页应读取全部 12 章');
});

test('段落数值注入渲染无损保留原文并标记 .tut-val / data-inject-key', () => {
  const chapters = getTutorialChapters();
  for (const chapter of chapters) {
    for (const para of chapter.paragraphs) {
      const html = renderInjectedParagraphHtml(para);
      assert.equal(stripHtmlTags(html), para.text, `${chapter.id} 段落去标签后须与 text 严格一致`);
      for (const key of Object.keys(para.inject || {})) {
        assert.ok(html.includes(`data-inject-key="${key}"`), `${chapter.id} 应保留注入键 ${key}`);
      }
    }
  }
});

test('renderTutorialChaptersMarkup 正确输出 12 章列表、正文段落、注入数值与已读标记', () => {
  const chapters = getTutorialChapters();
  const readList = ['ch01-goal', 'ch06-devices'];
  const html = renderTutorialChaptersMarkup({
    chapters,
    activeChapterId: 'ch06-devices',
    chaptersRead: readList,
  });

  for (const chapter of chapters) {
    assert.ok(html.includes(`data-tut-chapter="${chapter.id}"`), `缺少章节按钮 ${chapter.id}`);
    const expectedReadAttr = readList.includes(chapter.id) ? 'data-tut-read="1"' : 'data-tut-read="0"';
    const btnPattern = new RegExp(`data-tut-chapter="${chapter.id}"[^>]*${expectedReadAttr}`);
    assert.match(html, btnPattern, `章节 ${chapter.id} 已读标记应为 ${expectedReadAttr}`);
  }

  assert.ok(html.includes('已读 2 / 12'), '应展示准确的已读进度统计');
  assert.ok(html.includes('data-active-chapter="ch06-devices"'), '应标记当前激活章节');
  assert.ok(html.includes('class="tut-val"'), '应包含数值注入高亮元素');
  assert.ok(html.includes('tut-badge--read'), '已读激活章节应展示已读印章');
});

test('静态契约：帮助与图鉴入口保留 4 个既有页签并接入教程章节页', () => {
  assert.equal(HELP_TABS.length, 4, 'HELP_TABS 须保留原有 4 个页签以兼容 E2E 冒烟检查');

  const overlaysSrc = readFileSync(path.join(ROOT, 'src/ui/overlays.js'), 'utf8');
  assert.match(overlaysSrc, /from\s+['"]\.\/tutorial\.js['"]/, 'overlays.js 须导入 tutorial.js');
  assert.match(overlaysSrc, /mountTutorialChaptersPanel/, 'overlays.js 须调用 mountTutorialChaptersPanel');
  assert.match(overlaysSrc, /data-tutorial-chapters-open/, '帮助与图鉴须提供教程章节页入口按钮');
  assert.match(overlaysSrc, /data-tutorial-chapters-panel/, '帮助与图鉴须挂载教程章节页容器');
});

test('静态契约：已读状态通过 storage loadSave/saveSave 写入 tutorial.chaptersRead', () => {
  const controllerSrc = readFileSync(path.join(ROOT, 'src/app/controller.js'), 'utf8');
  assert.match(controllerSrc, /loadSave/, 'controller.js 须通过 loadSave 读取存档');
  assert.match(controllerSrc, /saveSave/, 'controller.js 须通过 saveSave 写入存档');
  assert.match(controllerSrc, /markTutorialChapterRead/, 'controller.js 须提供 markTutorialChapterRead 动作');
  assert.match(controllerSrc, /chaptersRead/, 'controller.js 须写入 tutorial.chaptersRead');
  assert.match(controllerSrc, /getTutorial\s*:/, 'controller.js 须向 createUI 传入 getTutorial');

  const uiIndexSrc = readFileSync(path.join(ROOT, 'src/ui/index.js'), 'utf8');
  assert.match(uiIndexSrc, /getTutorialChaptersRead/, 'ui/index.js 须向 overlayContext 暴露 getTutorialChaptersRead');
  assert.match(uiIndexSrc, /markTutorialChapterRead/, 'ui/index.js 须向 overlayContext 暴露 markTutorialChapterRead');

  const tutorialUiSrc = readFileSync(path.join(ROOT, 'src/ui/tutorial.js'), 'utf8');
  assert.match(tutorialUiSrc, /onMarkChapterRead/, 'ui/tutorial.js 须触发已读写入回调');
  assert.equal(/from\s+['"]\.\.\/core\//.test(tutorialUiSrc), false, 'ui/tutorial.js 不得跨层导入 src/core');
  assert.equal(/from\s+['"]\.\.\/tutorial\//.test(tutorialUiSrc), false, 'ui/tutorial.js 不得跨层导入 src/tutorial');
});

test('静态契约：全部样式表遵守 font-size >= 12px 下限', () => {
  const stylesDir = path.join(ROOT, 'styles');
  const cssFiles = readdirSync(stylesDir).filter((f) => f.endsWith('.css'));
  for (const file of cssFiles) {
    const css = readFileSync(path.join(stylesDir, file), 'utf8');
    const sub12 = css.match(/font-size:\s*(?:[0-9]|1[01])px\b/g);
    assert.equal(sub12, null, `${file} 不得出现小于 12px 的字号: ${sub12}`);
  }
});

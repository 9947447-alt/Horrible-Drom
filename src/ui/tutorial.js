// 图鉴教程章节页 DOM 呈现（纯 UI 展示层：只读 content 数据，经回调读写已读状态，不直接改写模拟 state）。

import { CONFIG, TUTORIAL_CHAPTER_DEFS, getDeviceDef } from '../content/index.js';
import { icon } from './icons.js';
import { esc, bar } from './kit.js';

export function getTutorialChapters() {
  return TUTORIAL_CHAPTER_DEFS;
}

function padOrder(order) {
  return String(Math.max(1, Number(order) || 1)).padStart(2, '0');
}

function normalizeReadSet(chaptersRead) {
  const set = new Set();
  if (Array.isArray(chaptersRead)) {
    for (const id of chaptersRead) {
      if (typeof id === 'string' && id) set.add(id);
    }
  } else if (chaptersRead instanceof Set) {
    for (const id of chaptersRead) {
      if (typeof id === 'string' && id) set.add(id);
    }
  }
  return set;
}

/**
 * 将带占位符的段落渲染为安全 HTML，并突出展示由 src/content 注入的数值与实体术语。
 * 去除标签后的纯文本与 paragraph.text 严格一致。
 */
export function renderInjectedParagraphHtml(paragraph) {
  if (!paragraph || typeof paragraph !== 'object') return '';
  const template = typeof paragraph.template === 'string' ? paragraph.template : '';
  const inject = paragraph.inject && typeof paragraph.inject === 'object' ? paragraph.inject : {};
  if (!template) return esc(paragraph.text || '');

  const parts = [];
  const tokenRe = /\{([A-Za-z0-9_]+)\}/g;
  let lastIndex = 0;
  let match;
  while ((match = tokenRe.exec(template)) !== null) {
    if (match.index > lastIndex) {
      parts.push(esc(template.slice(lastIndex, match.index)));
    }
    const key = match[1];
    if (Object.prototype.hasOwnProperty.call(inject, key)) {
      const val = inject[key];
      const raw = String(val);
      const isMetric = typeof val === 'number' || (raw.length <= 28 && /[\d%×/→]/.test(raw));
      const cls = isMetric ? 'tut-val' : 'tut-term';
      parts.push(`<span class="${cls}" data-inject-key="${esc(key)}">${esc(raw)}</span>`);
    } else {
      parts.push(esc(match[0]));
    }
    lastIndex = tokenRe.lastIndex;
  }
  if (lastIndex < template.length) {
    parts.push(esc(template.slice(lastIndex)));
  }
  return parts.join('');
}

/**
 * 纯 HTML 渲染：生成完整的图鉴教程双栏章节页标记（供 DOM 挂载与单元测试直接检验）。
 */
export function renderTutorialChaptersMarkup({
  chapters = TUTORIAL_CHAPTER_DEFS,
  activeChapterId = null,
  chaptersRead = [],
} = {}) {
  const list = Array.isArray(chapters) && chapters.length > 0 ? chapters : TUTORIAL_CHAPTER_DEFS;
  const readSet = normalizeReadSet(chaptersRead);
  const active = list.find((c) => c.id === activeChapterId) || list[0];
  const activeIndex = Math.max(0, list.indexOf(active));
  const prevChapter = activeIndex > 0 ? list[activeIndex - 1] : null;
  const nextChapter = activeIndex < list.length - 1 ? list[activeIndex + 1] : null;

  const readCount = list.filter((c) => readSet.has(c.id)).length;
  const totalCount = list.length;
  const pct = totalCount > 0 ? readCount / totalCount : 0;

  const navItems = list.map((chapter) => {
    const isActive = chapter.id === active.id;
    const isRead = readSet.has(chapter.id);
    return `
      <button type="button"
        class="tut-chapter-btn${isActive ? ' is-active' : ''}${isRead ? ' is-read' : ''}"
        data-tut-chapter="${esc(chapter.id)}"
        data-tut-read="${isRead ? '1' : '0'}"
        aria-current="${isActive ? 'true' : 'false'}">
        <span class="tut-chapter-btn__num mono">${esc(padOrder(chapter.order))}</span>
        <span class="tut-chapter-btn__ico">${icon(chapter.icon || 'book', '', 15)}</span>
        <span class="tut-chapter-btn__title">${esc(chapter.title)}</span>
        <span class="tut-chapter-btn__state" aria-label="${isRead ? '已读' : '未读'}">
          ${isRead ? `${icon('check', '', 12)}<span>已读</span>` : '<span class="tut-dot" aria-hidden="true"></span>'}
        </span>
      </button>`;
  }).join('');

  const paragraphsHtml = (active.paragraphs || []).map((para, index) => `
    <article class="tut-para"${para.refType ? ` data-ref-type="${esc(para.refType)}"` : ''}${para.refId ? ` data-ref-id="${esc(para.refId)}"` : ''}>
      ${para.heading ? `<h4 class="tut-para__heading"><span class="tut-para__idx mono">${esc(String(index + 1).padStart(2, '0'))}</span><span>${esc(para.heading)}</span></h4>` : ''}
      <p class="tut-para__body">${renderInjectedParagraphHtml(para)}</p>
    </article>`).join('');

  const activeIsRead = readSet.has(active.id);

  return `
    <div class="tut-layout" data-tut-chapters-root="1" data-active-chapter="${esc(active.id)}">
      <aside class="tut-sidebar" aria-label="教程章节目录">
        <div class="tut-progress">
          <div class="tut-progress__head">
            <span class="tut-progress__label">${icon('book', '', 14)} 守夜手册目录</span>
            <span class="tut-progress__count mono" data-tut-progress-text>已读 ${readCount} / ${totalCount}</span>
          </div>
          ${bar('bar--tut', pct, { label: `教程阅读进度 ${readCount} / ${totalCount}` })}
        </div>
        <nav class="tut-chapter-list" aria-label="全部章节">${navItems}</nav>
      </aside>
      <section class="tut-reader" aria-label="${esc(active.title)}" data-tut-reader="1">
        <header class="tut-reader__head">
          <div class="tut-reader__meta">
            <span class="tut-reader__kicker mono">第 ${esc(padOrder(active.order))} 章 / 共 ${totalCount} 章</span>
            <span class="tut-badge ${activeIsRead ? 'tut-badge--read' : 'tut-badge--unread'}" data-tut-active-badge>
              ${activeIsRead ? `${icon('check', '', 12)} 已读` : '未读'}
            </span>
          </div>
          <h3 class="tut-reader__title">${icon(active.icon || 'book', '', 19)}<span>${esc(active.title)}</span></h3>
          ${active.summary ? `<p class="tut-reader__summary">${esc(active.summary)}</p>` : ''}
        </header>
        <div class="tut-paragraphs">${paragraphsHtml}</div>
        <footer class="tut-reader__foot">
          <button type="button" class="btn btn--quiet btn--sm" data-tut-nav="prev"${prevChapter ? ` data-target-chapter="${esc(prevChapter.id)}"` : ' disabled aria-disabled="true"'}>
            ${icon('arrowLeft', 'btn__ico', 14)}<span class="btn__label">${prevChapter ? `上一章 · ${esc(prevChapter.title)}` : '已是首章'}</span>
          </button>
          <button type="button" class="btn btn--primary btn--sm" data-tut-nav="next"${nextChapter ? ` data-target-chapter="${esc(nextChapter.id)}"` : ' disabled aria-disabled="true"'}>
            <span class="btn__label">${nextChapter ? `下一章 · ${esc(nextChapter.title)}` : '已是末章'}</span>${icon('arrowRight', 'btn__ico', 14)}
          </button>
        </footer>
      </section>
    </div>`;
}

/**
 * 将图鉴教程章节页挂载到指定容器，绑定切换、键盘导航与已读持久化回调。
 */
export function mountTutorialChaptersPanel(container, options = {}) {
  const chapters = Array.isArray(options.chapters) && options.chapters.length > 0
    ? options.chapters
    : TUTORIAL_CHAPTER_DEFS;
  const getChaptersReadFn = typeof options.getChaptersRead === 'function' ? options.getChaptersRead : null;
  const onMarkChapterRead = typeof options.onMarkChapterRead === 'function' ? options.onMarkChapterRead : null;
  const onProgressChange = typeof options.onProgressChange === 'function' ? options.onProgressChange : null;

  let activeChapterId = chapters.some((c) => c.id === options.initialChapterId)
    ? options.initialChapterId
    : chapters[0].id;
  const readSet = normalizeReadSet(getChaptersReadFn ? getChaptersReadFn() : options.chaptersRead);

  function syncFromSource() {
    if (!getChaptersReadFn) return;
    const latest = getChaptersReadFn();
    if (Array.isArray(latest)) {
      for (const id of latest) {
        if (typeof id === 'string' && id) readSet.add(id);
      }
    }
  }

  function emitProgress() {
    const validIds = chapters.filter((c) => readSet.has(c.id)).map((c) => c.id);
    if (onProgressChange) {
      onProgressChange({
        readCount: validIds.length,
        totalCount: chapters.length,
        chaptersRead: validIds,
      });
    }
  }

  function markRead(chapterId) {
    if (!chapterId) return;
    const already = readSet.has(chapterId);
    readSet.add(chapterId);
    if (onMarkChapterRead && !already) {
      const updated = onMarkChapterRead(chapterId);
      if (Array.isArray(updated)) {
        for (const id of updated) {
          if (typeof id === 'string' && id) readSet.add(id);
        }
      }
    }
  }

  function paint({ scrollReaderTop = false, scrollActiveChip = false } = {}) {
    if (!container) return;
    syncFromSource();
    container.innerHTML = renderTutorialChaptersMarkup({
      chapters,
      activeChapterId,
      chaptersRead: Array.from(readSet),
    });
    if (scrollReaderTop) {
      const reader = container.querySelector('[data-tut-reader]');
      if (reader) reader.scrollTop = 0;
    }
    if (scrollActiveChip) {
      const listEl = container.querySelector('.tut-chapter-list');
      const activeBtn = listEl && listEl.querySelector('.tut-chapter-btn.is-active');
      if (listEl && activeBtn) {
        if (listEl.scrollWidth > listEl.clientWidth) {
          const targetLeft = activeBtn.offsetLeft - Math.max(0, (listEl.clientWidth - activeBtn.offsetWidth) / 2);
          listEl.scrollLeft = Math.max(0, Math.min(listEl.scrollWidth - listEl.clientWidth, targetLeft));
        } else if (listEl.scrollHeight > listEl.clientHeight) {
          const top = activeBtn.offsetTop;
          const bottom = top + activeBtn.offsetHeight;
          if (top < listEl.scrollTop) listEl.scrollTop = top;
          else if (bottom > listEl.scrollTop + listEl.clientHeight) {
            listEl.scrollTop = bottom - listEl.clientHeight;
          }
        }
      }
    }
    emitProgress();
  }

  function selectChapter(chapterId, { markAsRead = true, scrollTop = true } = {}) {
    const found = chapters.find((c) => c.id === chapterId);
    if (!found) return false;
    activeChapterId = found.id;
    if (markAsRead) markRead(found.id);
    paint({ scrollReaderTop: scrollTop, scrollActiveChip: true });
    return true;
  }

  function activate() {
    markRead(activeChapterId);
    paint({ scrollReaderTop: false, scrollActiveChip: true });
  }

  if (container && typeof container.addEventListener === 'function') {
    container.addEventListener('click', (event) => {
      const chapterBtn = event.target?.closest?.('[data-tut-chapter]');
      if (chapterBtn) {
        const id = chapterBtn.getAttribute('data-tut-chapter');
        if (id) selectChapter(id, { markAsRead: true, scrollTop: true });
        return;
      }
      const navBtn = event.target?.closest?.('[data-tut-nav]');
      if (navBtn && !navBtn.disabled) {
        const targetId = navBtn.getAttribute('data-target-chapter');
        if (targetId) selectChapter(targetId, { markAsRead: true, scrollTop: true });
      }
    });

    container.addEventListener('keydown', (event) => {
      if (!event || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
      const focused = event.target?.closest?.('[data-tut-chapter]');
      if (!focused) return;
      event.preventDefault();
      const idx = chapters.findIndex((c) => c.id === activeChapterId);
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const nextIdx = (idx + delta + chapters.length) % chapters.length;
      selectChapter(chapters[nextIdx].id, { markAsRead: true, scrollTop: true });
      const nextEl = container.querySelector(`[data-tut-chapter="${chapters[nextIdx].id}"]`);
      if (nextEl && typeof nextEl.focus === 'function') nextEl.focus();
    });
  }

  if (options.markActiveOnMount) {
    markRead(activeChapterId);
  }
  paint({ scrollReaderTop: false, scrollActiveChip: false });

  return {
    activate,
    selectChapter,
    getActiveChapterId: () => activeChapterId,
    getChaptersRead: () => chapters.filter((c) => readSet.has(c.id)).map((c) => c.id),
    refresh: () => paint({ scrollReaderTop: false, scrollActiveChip: false }),
  };
}

// ---------- Phase 3：交互式引导实战层（高亮遮罩 + 防遮挡气泡 + 任务链进度条） ----------

function rectsOverlap(a, b, pad = 0) {
  if (!a || !b) return false;
  return !(
    a.left + a.width + pad <= b.left
    || b.left + b.width + pad <= a.left
    || a.top + a.height + pad <= b.top
    || b.top + b.height + pad <= a.top
  );
}

function clampVal(v, min, max) {
  if (max < min) return min;
  return Math.max(min, Math.min(max, v));
}

function normalizeRect(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const left = Number(raw.left ?? raw.x ?? 0);
  const top = Number(raw.top ?? raw.y ?? 0);
  const width = Math.max(0, Number(raw.width ?? raw.w ?? 0));
  const height = Math.max(0, Number(raw.height ?? raw.h ?? 0));
  if (!Number.isFinite(left) || !Number.isFinite(top) || width <= 0 || height <= 0) return null;
  return { left, top, width, height };
}

/**
 * 纯几何防遮挡放置计算：保证气泡在视口内且不遮挡高亮目标元素本身。
 */
export function computeGuideBubblePlacement(targetRect, bubbleSize, viewport, options = {}) {
  const vw = Math.max(280, Number(viewport?.width) || 1280);
  const vh = Math.max(320, Number(viewport?.height) || 720);
  const pad = Math.max(6, Number(options.edgePad ?? 10));
  const gap = Math.max(8, Number(options.gap ?? 12));
  const bw = Math.min(vw - pad * 2, Math.max(220, Number(bubbleSize?.width) || 320));
  const bh = Math.min(vh - pad * 2, Math.max(110, Number(bubbleSize?.height) || 176));
  const target = normalizeRect(targetRect);

  const avoidRects = Array.isArray(options.avoidRects)
    ? options.avoidRects.map((r) => normalizeRect(r)).filter(Boolean)
    : [];

  if (!target) {
    const isNarrow = vw <= 768;
    const defaultPos = {
      left: isNarrow ? Math.round((vw - bw) / 2) : pad + 8,
      top: isNarrow ? Math.max(pad + 56, Math.round(vh * 0.14)) : Math.max(pad + 64, Math.round(vh - bh - pad - 180)),
      width: bw,
      placement: 'floating',
      overlapsTarget: false,
    };
    const hitsAvoid = avoidRects.some((ar) => rectsOverlap({ ...defaultPos, height: bh }, ar, 4));
    if (!hitsAvoid) return defaultPos;
    const topSafe = { left: Math.round((vw - bw) / 2), top: pad, width: bw, placement: 'top-edge', overlapsTarget: false };
    if (!avoidRects.some((ar) => rectsOverlap({ ...topSafe, height: bh }, ar, 2))) return topSafe;
    return defaultPos;
  }

  const maxLeft = vw - bw - pad;
  const maxTop = vh - bh - pad;
  const cx = target.left + target.width * 0.5;
  const cy = target.top + target.height * 0.5;

  const candidates = [
    {
      placement: 'top',
      left: clampVal(cx - bw * 0.5, pad, maxLeft),
      top: target.top - bh - gap,
    },
    {
      placement: 'bottom',
      left: clampVal(cx - bw * 0.5, pad, maxLeft),
      top: target.top + target.height + gap,
    },
    {
      placement: 'right',
      left: target.left + target.width + gap,
      top: clampVal(cy - bh * 0.5, pad, maxTop),
    },
    {
      placement: 'left',
      left: target.left - bw - gap,
      top: clampVal(cy - bh * 0.5, pad, maxTop),
    },
    ...avoidRects.map((ar, i) => ({
      placement: `above-avoid-${i}`,
      left: clampVal(cx - bw * 0.5, pad, maxLeft),
      top: ar.top - bh - gap,
    })),
    // 安全角落回退：优先选与目标中心距离最远的角
    { placement: 'top-left', left: pad, top: pad + 54 },
    { placement: 'top-right', left: maxLeft, top: pad + 54 },
    { placement: 'bottom-left', left: pad, top: maxTop },
    { placement: 'bottom-right', left: maxLeft, top: maxTop },
    { placement: 'top-edge', left: clampVal(cx - bw * 0.5, pad, maxLeft), top: pad },
  ];

  const insideViewport = (pos) => (
    pos.left >= pad - 0.5
    && pos.top >= pad - 0.5
    && pos.left + bw <= vw - pad + 0.5
    && pos.top + bh <= vh - pad + 0.5
  );

  for (const cand of candidates) {
    const box = { left: cand.left, top: cand.top, width: bw, height: bh };
    if (!insideViewport(box)) continue;
    if (!rectsOverlap(box, target, 4) && !avoidRects.some((ar) => rectsOverlap(box, ar, 4))) {
      return {
        left: Math.round(box.left),
        top: Math.round(box.top),
        width: Math.round(bw),
        placement: cand.placement,
        overlapsTarget: false,
      };
    }
  }

  for (const cand of candidates) {
    const box = { left: cand.left, top: cand.top, width: bw, height: bh };
    if (!insideViewport(box)) continue;
    if (!rectsOverlap(box, target, 4)) {
      return {
        left: Math.round(box.left),
        top: Math.round(box.top),
        width: Math.round(bw),
        placement: cand.placement,
        overlapsTarget: false,
      };
    }
  }

  // 极限紧凑视口（例如抽屉全开）：选择离目标垂直中心最远的安全位，并强行避免重叠
  const preferTop = target.top + target.height * 0.5 >= vh * 0.45;
  const fallbackTop = preferTop
    ? Math.max(pad, Math.min(maxTop, target.top - bh - gap))
    : Math.min(maxTop, Math.max(pad, target.top + target.height + gap));
  const fallbackBox = {
    left: Math.round(clampVal(cx - bw * 0.5, pad, maxLeft)),
    top: Math.round(clampVal(fallbackTop, pad, maxTop)),
    width: Math.round(bw),
  };
  return {
    ...fallbackBox,
    placement: preferTop ? 'top-clamped' : 'bottom-clamped',
    overlapsTarget: rectsOverlap({ ...fallbackBox, height: bh }, target, 0),
  };
}

function isHiddenInDom(node) {
  let cur = node;
  while (cur) {
    if (cur.hidden || (typeof cur.getAttribute === 'function' && cur.getAttribute('hidden') !== null)) {
      return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

function measureVisibleElement(node, containerClipRect = null) {
  if (!node || isHiddenInDom(node)) return { visible: false, rect: null };
  if (typeof node.getBoundingClientRect !== 'function') {
    // 无真实 layout 的单元测试环境：只要节点未 hidden 即可定位
    return { visible: true, rect: null };
  }
  const rect = normalizeRect(node.getBoundingClientRect());
  if (!rect) return { visible: false, rect: null };
  if (containerClipRect) {
    const clippedLeft = Math.max(rect.left, containerClipRect.left);
    const clippedTop = Math.max(rect.top, containerClipRect.top);
    const clippedRight = Math.min(rect.left + rect.width, containerClipRect.left + containerClipRect.width);
    const clippedBottom = Math.min(rect.top + rect.height, containerClipRect.top + containerClipRect.height);
    if (clippedRight - clippedLeft <= 4 || clippedBottom - clippedTop <= 4) {
      return { visible: false, rect };
    }
    return {
      visible: true,
      rect: {
        left: clippedLeft,
        top: clippedTop,
        width: clippedRight - clippedLeft,
        height: clippedBottom - clippedTop,
      },
    };
  }
  return { visible: true, rect };
}

function queryVisibleBuildEl(root, selector, { allowScrollIntoView = true } = {}) {
  if (!root || !selector) return null;
  const sheet = root.querySelector('.mbuild-sheet');
  const mobileSheetOpen = Boolean(sheet && !isHiddenInDom(sheet));
  const dock = root.querySelector('.dock');
  const dockActive = Boolean(dock && !isHiddenInDom(dock));

  // 在双套组件共存时优先查当前激活的那套建造容器，保证与唯一契约一致
  const scopes = mobileSheetOpen
    ? [sheet, root]
    : (dockActive ? [dock, root] : [root]);

  for (const scope of scopes) {
    const candidates = typeof scope.querySelectorAll === 'function'
      ? scope.querySelectorAll(selector)
      : (scope.querySelector?.(selector) ? [scope.querySelector(selector)] : []);
    for (const node of candidates) {
      if (!node || isHiddenInDom(node)) continue;
      if (mobileSheetOpen && sheet.contains?.(node) && allowScrollIntoView && typeof node.scrollIntoView === 'function') {
        try {
          node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        } catch {
          /* ignore */
        }
      }
      const clip = mobileSheetOpen && sheet.contains?.(node) && typeof sheet.getBoundingClientRect === 'function'
        ? normalizeRect(sheet.getBoundingClientRect())
        : null;
      const measured = measureVisibleElement(node, clip);
      if (measured.visible) {
        return { node, rect: measured.rect };
      }
    }
  }
  return null;
}

function queryAnyVisible(root, selector) {
  if (!root || !selector) return null;
  const list = typeof root.querySelectorAll === 'function'
    ? root.querySelectorAll(selector)
    : (root.querySelector?.(selector) ? [root.querySelector(selector)] : []);
  for (const node of list) {
    const measured = measureVisibleElement(node, null);
    if (measured.visible) {
      return { node, rect: measured.rect };
    }
  }
  return null;
}

function isTabActive(root, tabId) {
  const hit = queryVisibleBuildEl(root, `[data-build-tab="${tabId}"]`, { allowScrollIntoView: false });
  if (!hit || !hit.node) return false;
  const cls = hit.node.classList;
  if (cls && typeof cls.contains === 'function' && cls.contains('is-active')) return true;
  return hit.node.getAttribute?.('aria-selected') === 'true';
}

function pickBestVisibleBuildNode(root, selectors, logger, fallbackNote) {
  for (const item of selectors) {
    const sel = typeof item === 'string' ? item : item.selector;
    const label = typeof item === 'string' ? '' : item.subHint;
    const hit = queryVisibleBuildEl(root, sel);
    if (hit) {
      return { selector: sel, node: hit.node, rect: hit.rect, subHint: label, fallbackUsed: false };
    }
  }
  // 契约降级：任一建造要素不可见时退回整块建造抽屉或移动端建造按钮，并记日志，绝不静默卡死
  const dockHit = queryAnyVisible(root, '[data-build-dock]');
  if (dockHit) {
    logger?.warn?.(`[TutorialGuide] 高亮目标定位失败，已降级到建造抽屉容器: ${selectors.map((s) => (typeof s === 'string' ? s : s.selector)).join(' | ')}`);
    return {
      selector: '[data-build-dock]',
      node: dockHit.node,
      rect: dockHit.rect,
      subHint: fallbackNote || '在建造抽屉中选择对应分类与装置',
      fallbackUsed: true,
    };
  }
  const mobileOpenBtn = queryAnyVisible(root, '[data-ref="mobileBuildBtn"]');
  if (mobileOpenBtn) {
    logger?.warn?.('[TutorialGuide] 建造抽屉未打开，已降级指向底部「建造」入口');
    return {
      selector: '[data-ref="mobileBuildBtn"]',
      node: mobileOpenBtn.node,
      rect: mobileOpenBtn.rect,
      subHint: '点击底部「建造」打开建造抽屉',
      fallbackUsed: true,
    };
  }
  logger?.warn?.('[TutorialGuide] 当前目标与建造抽屉均不可见，暂隐藏高亮框保留气泡');
  return {
    selector: null,
    node: null,
    rect: null,
    subHint: fallbackNote || '按下方引导提示完成本步操作',
    fallbackUsed: true,
  };
}

/**
 * 动态解析当前教程步骤的高亮落点（覆盖桌面 Dock + 移动半开/全开抽屉 + 画布区域，支持降级不卡死）。
 */
export function resolveGuideHighlightTarget(step, state, context = {}) {
  if (!step || !state) return { selector: null, node: null, rect: null, subHint: '', fallbackUsed: false };
  const root = context.root || null;
  const resolveCanvasRect = typeof context.resolveCanvasRect === 'function' ? context.resolveCanvasRect : null;
  const subPhase = context.subPhase || {};
  const logger = context.logger || null;

  const mobileBarHit = queryAnyVisible(root, '[data-ref="mobileBar"]');
  const sheetNode = root?.querySelector?.('.mbuild-sheet');
  const mobileSheetOpen = Boolean(sheetNode && !isHiddenInDom(sheetNode));
  const isMobileUi = Boolean(mobileBarHit || mobileSheetOpen || state?.ui?.inputMode === 'touch');

  const resolveCanvas = (regionId, subHint) => {
    const rect = normalizeRect(resolveCanvasRect ? resolveCanvasRect(regionId, state) : null);
    return { selector: regionId, node: null, rect, subHint, fallbackUsed: false };
  };

  const buildModeType = state?.ui?.buildMode?.type || null;

  switch (step.id) {
    case 'guide.p3.boarding': {
      const boardBtn = queryAnyVisible(root, '[data-ref="corridorBoardBtn"]');
      const btnDisabled = boardBtn?.node?.getAttribute?.('aria-disabled') === 'true';
      if (boardBtn && !btnDisabled) {
        return {
          selector: '[data-ref="corridorBoardBtn"]',
          node: boardBtn.node,
          rect: boardBtn.rect,
          subHint: '点击「上床锁室」或按 E 立即入住',
          fallbackUsed: false,
        };
      }
      return resolveCanvas('canvas:dorm-room', '走近空宿舍冷凝床并上床关门');
    }

    case 'guide.p3.dreamEconomy': {
      if (buildModeType === 'analyzer' || buildModeType === 'dream_mine') {
        return resolveCanvas('canvas:build-tile', '点击房间内空闲地板放置产能设施');
      }
      if (isMobileUi && !mobileSheetOpen) {
        const openBtn = queryAnyVisible(root, '[data-ref="mobileBuildBtn"]');
        if (openBtn) {
          return {
            selector: '[data-ref="mobileBuildBtn"]',
            node: openBtn.node,
            rect: openBtn.rect,
            subHint: '点击底部「建造」打开抽屉（支持半开/全开）',
            fallbackUsed: false,
          };
        }
      }
      if (!isTabActive(root, 'economy')) {
        return pickBestVisibleBuildNode(
          root,
          [{ selector: '[data-build-tab="economy"]', subHint: '先切换到「产能」分类标签' }],
          logger,
        );
      }
      return pickBestVisibleBuildNode(
        root,
        [
          { selector: '[data-build-item="analyzer"] [data-build-cost]', subHint: '查看层析仪梦能成本，点击卡片选中放置以产出试剂' },
          { selector: '[data-build-item="analyzer"]', subHint: '点击选中层析仪并放到房间空格' },
        ],
        logger,
      );
    }

    case 'guide.p3.firstTurret': {
      if (buildModeType === 'acid') {
        const previewHit = queryVisibleBuildEl(root, '[data-build-preview]');
        if (previewHit && previewHit.node.textContent?.trim()) {
          return {
            selector: '[data-build-preview]',
            node: previewHit.node,
            rect: previewHit.rect,
            subHint: '已显示射程与反应预览，在房间空格点击放下硅酸炮台',
            fallbackUsed: false,
          };
        }
        return resolveCanvas('canvas:build-tile', '点击房间空格放置硅酸炮台');
      }
      if (isMobileUi && !mobileSheetOpen) {
        const openBtn = queryAnyVisible(root, '[data-ref="mobileBuildBtn"]');
        if (openBtn) {
          return {
            selector: '[data-ref="mobileBuildBtn"]',
            node: openBtn.node,
            rect: openBtn.rect,
            subHint: '打开建造抽屉选择炮台',
            fallbackUsed: false,
          };
        }
      }
      if (!isTabActive(root, 'tower')) {
        return pickBestVisibleBuildNode(
          root,
          [{ selector: '[data-build-tab="tower"]', subHint: '切换到「炮台」分类标签' }],
          logger,
        );
      }
      return pickBestVisibleBuildNode(
        root,
        [{ selector: '[data-build-item="acid"]', subHint: '选中硅酸炮台，查看放置预览射程后落格' }],
        logger,
      );
    }

    case 'guide.p3.bedGate': {
      // 优先检查门等级门槛与不可建状态：若玩家梦能尚不足或存在不可建卡片，突出展示 data-build-state 与 data-build-cost
      const poorStateHit = queryVisibleBuildEl(root, '[data-build-item] [data-build-state="poor"]');
      const bedLevel = Number(state?.player?.bedLevel) || 1;
      const doorLevel = Number(state?.player?.doorLevel) || 1;
      const nextGate = CONFIG.bed.doorGate[bedLevel + 1];
      const atDoorGate = Boolean(nextGate && doorLevel < nextGate);

      if (!atDoorGate && poorStateHit) {
        const card = poorStateHit.node.closest?.('[data-build-item]');
        const costHit = card ? queryVisibleBuildEl(card, '[data-build-cost]') : null;
        return {
          selector: '[data-build-state="poor"]',
          node: poorStateHit.node,
          rect: poorStateHit.rect,
          secondaryRect: costHit?.rect || null,
          subHint: '不可建状态与缺口数字会标明差多少梦能/试剂；同时可点升床体验门门槛',
          fallbackUsed: false,
        };
      }

      if (isMobileUi) {
        const qsBedBtn = queryAnyVisible(root, '[data-ref="quickSheet"] [data-act="hud.bedUpgrade"]');
        if (qsBedBtn) {
          return {
            selector: '[data-ref="quickSheet"] [data-act="hud.bedUpgrade"]',
            node: qsBedBtn.node,
            rect: qsBedBtn.rect,
            subHint: atDoorGate ? '点击升级冷凝床触发门等级门槛提示' : '持续升级冷凝床直到触发门等级门槛',
            fallbackUsed: false,
          };
        }
        const mBedBtn = queryAnyVisible(root, '[data-ref="mobileBedBtn"]');
        if (mBedBtn) {
          return {
            selector: '[data-ref="mobileBedBtn"]',
            node: mBedBtn.node,
            rect: mBedBtn.rect,
            subHint: '点「床」查看升级门槛并尝试升床',
            fallbackUsed: false,
          };
        }
      }

      const bedBtn = queryAnyVisible(root, '[data-ref="bedBtn"]');
      if (bedBtn) {
        return {
          selector: '[data-ref="bedBtn"]',
          node: bedBtn.node,
          rect: bedBtn.rect,
          secondaryRect: poorStateHit?.rect || null,
          subHint: atDoorGate ? '点击「升级床位」体验门等级门槛拦截' : '升床发育，遇到门等级门槛或缺资源时看清缺口提示',
          fallbackUsed: false,
        };
      }
      return pickBestVisibleBuildNode(
        root,
        [
          '[data-build-state="poor"]',
          '[data-build-state]',
          '[data-build-cost]',
        ],
        logger,
        '查看不可建状态与缺口数字，并升级冷凝床',
      );
    }

    case 'guide.p3.upgradeDoor': {
      if (isMobileUi) {
        const qsDoorBtn = queryAnyVisible(root, '[data-ref="quickSheet"] [data-act="hud.doorUpgrade"]');
        if (qsDoorBtn) {
          return {
            selector: '[data-ref="quickSheet"] [data-act="hud.doorUpgrade"]',
            node: qsDoorBtn.node,
            rect: qsDoorBtn.rect,
            subHint: '点击升级气密门至二级',
            fallbackUsed: false,
          };
        }
        const mDoorBtn = queryAnyVisible(root, '[data-ref="mobileDoorBtn"]');
        if (mDoorBtn) {
          return {
            selector: '[data-ref="mobileDoorBtn"]',
            node: mDoorBtn.node,
            rect: mDoorBtn.rect,
            subHint: '点击底部「门」按钮打开防门面板并升级气密门',
            fallbackUsed: false,
          };
        }
      }
      const doorUpBtn = queryAnyVisible(root, '[data-ref="doorUpBtn"]');
      if (doorUpBtn) {
        return {
          selector: '[data-ref="doorUpBtn"]',
          node: doorUpBtn.node,
          rect: doorUpBtn.rect,
          subHint: '点击右侧「升级」把气密门升到二级',
          fallbackUsed: false,
        };
      }
      return { selector: null, node: null, rect: null, subHint: '点击气密门升级到二级', fallbackUsed: true };
    }

    case 'guide.p3.reactionChain': {
      const catalystReagentNeed = Number(getDeviceDef('catalyst')?.buildCost?.reagent) || 0;
      const hasEnoughReagent = Number(state?.player?.reagent || 0) >= catalystReagentNeed;
      const hasAnalyzer = (state?.buildings || []).some((b) => b && b.type === 'analyzer');
      if (!hasEnoughReagent && !hasAnalyzer) {
        if (buildModeType === 'analyzer') {
          return resolveCanvas('canvas:build-tile', '放下层析仪开始产出试剂');
        }
        if (isMobileUi && !mobileSheetOpen) {
          const openBtn = queryAnyVisible(root, '[data-ref="mobileBuildBtn"]');
          if (openBtn) {
            return {
              selector: '[data-ref="mobileBuildBtn"]',
              node: openBtn.node,
              rect: openBtn.rect,
              subHint: '还缺试剂，先打开建造抽屉建一座层析仪',
              fallbackUsed: false,
            };
          }
        }
        if (!isTabActive(root, 'economy')) {
          return pickBestVisibleBuildNode(
            root,
            [{ selector: '[data-build-tab="economy"]', subHint: '先切到「产能」建层析仪产试剂' }],
            logger,
          );
        }
        return pickBestVisibleBuildNode(
          root,
          [{ selector: '[data-build-item="analyzer"]', subHint: '选中层析仪放置后即可积攒催化台所需试剂' }],
          logger,
        );
      }

      if (buildModeType === 'catalyst' || buildModeType === 'cryo_turret' || buildModeType === 'condenser') {
        const previewHit = queryVisibleBuildEl(root, '[data-build-preview]');
        if (previewHit && previewHit.node.textContent?.trim()) {
          return {
            selector: '[data-build-preview]',
            node: previewHit.node,
            rect: previewHit.rect,
            subHint: '悬停或点选硅酸炮台上下左右的邻格，按反应预览落格即可成链',
            fallbackUsed: false,
          };
        }
        return resolveCanvas('canvas:build-tile', '点在已有炮台上下左右相邻格即可真实触发反应链');
      }

      if (isMobileUi && !mobileSheetOpen) {
        const openBtn = queryAnyVisible(root, '[data-ref="mobileBuildBtn"]');
        if (openBtn) {
          return {
            selector: '[data-ref="mobileBuildBtn"]',
            node: openBtn.node,
            rect: openBtn.rect,
            subHint: '打开建造抽屉，去「增幅」页选催化台',
            fallbackUsed: false,
          };
        }
      }
      if (!isTabActive(root, 'buff')) {
        return pickBestVisibleBuildNode(
          root,
          [{ selector: '[data-build-tab="buff"]', subHint: '切换到「增幅」分类选择催化台' }],
          logger,
        );
      }
      return pickBestVisibleBuildNode(
        root,
        [{ selector: '[data-build-item="catalyst"]', subHint: '选中催化台并放置在硅酸炮台相邻格' }],
        logger,
      );
    }

    case 'guide.p3.blindboxDemolish': {
      if (subPhase.blindBoxOpened) {
        const demolishHit = queryAnyVisible(root, '[data-build-demolish]');
        if (demolishHit) {
          const refundPct = Math.round((Number(CONFIG.sellRefund) || 0.5) * 100);
          return {
            selector: '[data-build-demolish]',
            node: demolishHit.node,
            rect: demolishHit.rect,
            subHint: `档案卡常显拆除返还金额，点击即可拆除并收回 ${refundPct}% 成本`,
            fallbackUsed: false,
          };
        }
        return resolveCanvas('canvas:building-select', '点击房间内任意一座已建设备打开档案卡并尝试拆除');
      }
      if (buildModeType === 'blind_box') {
        return resolveCanvas('canvas:build-tile', '点击房间内空闲地板开启这枚盲盒');
      }
      if (isMobileUi && !mobileSheetOpen) {
        const openBtn = queryAnyVisible(root, '[data-ref="mobileBuildBtn"]');
        if (openBtn) {
          return {
            selector: '[data-ref="mobileBuildBtn"]',
            node: openBtn.node,
            rect: openBtn.rect,
            subHint: '打开建造抽屉切到「盲盒」分类',
            fallbackUsed: false,
          };
        }
      }
      if (!isTabActive(root, 'blindbox')) {
        return pickBestVisibleBuildNode(
          root,
          [{ selector: '[data-build-tab="blindbox"]', subHint: '切换到「盲盒」分类标签' }],
          logger,
        );
      }
      return pickBestVisibleBuildNode(
        root,
        [{ selector: '[data-build-item="blind_box"]', subHint: '点击盲盒卡片并在房间空格开启' }],
        logger,
      );
    }

    case 'guide.p3.nightmareRetreat': {
      const canvasHit = resolveCanvas('canvas:nightmare-retreat', '关注压低血量后退向楼梯间的梦魇');
      if (canvasHit.rect) return canvasHit;
      const nmBar = queryAnyVisible(root, '[data-ref="nightmareWrap"]');
      if (nmBar) {
        return {
          selector: '[data-ref="nightmareWrap"]',
          node: nmBar.node,
          rect: nmBar.rect,
          subHint: '观察顶部梦魇血量：跌破回巢阈值后会向楼梯间撤退回血',
          fallbackUsed: false,
        };
      }
      return canvasHit;
    }

    case 'guide.p3.secondaryAndFinish': {
      const dawnHit = queryAnyVisible(root, '[data-ref="dawnLabel"]');
      if (dawnHit) {
        return {
          selector: '[data-ref="dawnLabel"]',
          node: dawnHit.node,
          rect: dawnHit.rect,
          subHint: '此处会提前预警增援次魇倒计时；点击气泡按钮即可完成引导',
          fallbackUsed: false,
        };
      }
      return { selector: null, node: null, rect: null, subHint: '准备就绪，可前往图鉴或开启正式局', fallbackUsed: false };
    }

    default:
      return { selector: null, node: null, rect: null, subHint: '', fallbackUsed: false };
  }
}

/**
 * 纯 HTML 渲染：引导气泡主体与进度条（全部数值来自 step.template + step.inject，无 Emoji）。
 */
export function renderGuideBubbleMarkup(snapshot, meta = {}) {
  const step = snapshot?.currentStep;
  if (!step) return '';
  const total = Math.max(1, Number(snapshot?.totalSteps) || 1);
  const idx = Math.max(0, Number(snapshot?.stepIndex) || 0) + 1;
  const pct = clampVal(idx / total, 0, 1);
  const subHint = typeof meta.subHint === 'string' && meta.subHint ? meta.subHint : '';
  const isManual = step.advance?.type === 'manual';

  return `
    <header class="guide-bubble__head">
      <span class="guide-bubble__step mono" data-guide-progress>步骤 ${idx} / ${total}</span>
      <div class="guide-bubble__head-actions">
        <button type="button" class="btn btn--quiet btn--xs" data-guide-replay="1" aria-label="重玩新手引导">重玩</button>
        <button type="button" class="btn btn--quiet btn--xs" data-guide-skip-all="1" aria-label="跳过全部新手引导">跳过引导</button>
      </div>
    </header>
    <div class="guide-bubble__bar" aria-hidden="true"><i style="width:${(pct * 100).toFixed(1)}%"></i></div>
    <h3 class="guide-bubble__title" id="hd-guide-title">${esc(step.title)}</h3>
    <p class="guide-bubble__body">${renderInjectedParagraphHtml({ template: step.template, inject: step.inject, text: step.body })}</p>
    ${subHint ? `<p class="guide-bubble__subhint" data-guide-subhint>${icon('target', '', 13)}<span>${esc(subHint)}</span></p>` : ''}
    <footer class="guide-bubble__foot">
      ${isManual ? `
        <button type="button" class="btn btn--quiet btn--sm" data-guide-open-chapters="1">${icon('book', 'btn__ico', 14)}<span class="btn__label">去图鉴查细节</span></button>
        <button type="button" class="btn btn--primary btn--sm" data-guide-confirm="1">${icon('check', 'btn__ico', 14)}<span class="btn__label">完成引导</span></button>
      ` : `
        <button type="button" class="btn btn--quiet btn--xs" data-guide-open-chapters="1">${icon('book', 'btn__ico', 13)}<span class="btn__label">查看图鉴</span></button>
        ${step.skippable !== false ? '<button type="button" class="btn btn--quiet btn--xs" data-guide-skip-step="1">跳过本步</button>' : ''}
      `}
    </footer>`;
}

/**
 * 挂载并更新屏幕外层的新手引导高亮与气泡层（仅呈现，不改变游戏模拟 state）。
 */
export function createTutorialGuideOverlay(options = {}) {
  const {
    doc = (typeof document !== 'undefined' ? document : null),
    resolveRoot,
    resolveCanvasRect,
    onConfirm,
    onSkipStep,
    onSkipAll,
    onReplay,
    onOpenChapters,
    logger = (typeof console !== 'undefined' ? console : null),
  } = options;
  if (!doc || typeof doc.createElement !== 'function') {
    throw new Error('createTutorialGuideOverlay: 需要有效的 document');
  }

  const host = doc.createElement('div');
  host.className = 'hd-guide-host';
  host.setAttribute('data-hd-guide', '1');
  host.hidden = true;
  if (typeof host.setAttribute === 'function') {
    try {
      if (typeof HTMLElement !== 'undefined' && Object.hasOwn(HTMLElement.prototype, 'popover')) {
        host.setAttribute('popover', 'manual');
      }
    } catch {
      /* ignore */
    }
  }
  host.innerHTML = `
    <div class="guide-spotlight" data-guide-spotlight hidden aria-hidden="true"></div>
    <div class="guide-spotlight guide-spotlight--secondary" data-guide-spotlight-2 hidden aria-hidden="true"></div>
    <section class="guide-bubble" data-guide-bubble role="dialog" aria-modal="false" aria-labelledby="hd-guide-title"></section>`;

  const spotlightEl = host.querySelector('[data-guide-spotlight]');
  const spotlight2El = host.querySelector('[data-guide-spotlight-2]');
  const bubbleEl = host.querySelector('[data-guide-bubble]');

  let lastMarkupKey = '';
  let lastWarningKey = '';
  let popoverShown = false;

  const throttledLogger = {
    warn(msg) {
      if (msg === lastWarningKey) return;
      lastWarningKey = msg;
      logger?.warn?.(msg);
    },
  };

  function showHost() {
    host.hidden = false;
    if (!popoverShown && typeof host.showPopover === 'function' && host.getAttribute('popover') === 'manual') {
      try {
        host.showPopover();
        popoverShown = true;
      } catch {
        popoverShown = false;
      }
    }
  }

  function hideHost() {
    if (popoverShown && typeof host.hidePopover === 'function') {
      try {
        host.hidePopover();
      } catch {
        /* ignore */
      }
      popoverShown = false;
    }
    host.hidden = true;
  }

  host.addEventListener('click', (event) => {
    const target = event?.target;
    if (!target || typeof target.closest !== 'function') return;
    if (target.closest('[data-guide-confirm]')) {
      onConfirm?.();
      return;
    }
    if (target.closest('[data-guide-skip-step]')) {
      onSkipStep?.();
      return;
    }
    if (target.closest('[data-guide-skip-all]')) {
      onSkipAll?.();
      return;
    }
    if (target.closest('[data-guide-replay]')) {
      onReplay?.();
      return;
    }
    if (target.closest('[data-guide-open-chapters]')) {
      const stepChapter = host.getAttribute('data-guide-chapter') || 'ch01-goal';
      onOpenChapters?.(stepChapter);
    }
  });

  function update({ state, snapshot, subPhase, overlayOpen = false } = {}) {
    const active = Boolean(
      state
      && state.screen === 'game'
      && state.mode === 'tutorial'
      && !overlayOpen
      && snapshot?.status === 'in-progress'
      && snapshot?.currentStep,
    );
    if (!active) {
      hideHost();
      return;
    }

    const step = snapshot.currentStep;
    const rootEl = typeof resolveRoot === 'function' ? resolveRoot() : doc;
    const resolved = resolveGuideHighlightTarget(step, state, {
      root: rootEl,
      resolveCanvasRect,
      subPhase,
      logger: throttledLogger,
    });

    showHost();
    host.setAttribute('data-guide-step', step.id);
    host.setAttribute('data-guide-chapter', step.chapter || 'ch01-goal');
    if (resolved.selector) host.setAttribute('data-guide-target', resolved.selector);
    else host.removeAttribute('data-guide-target');

    const markupKey = `${step.id}|${snapshot.stepIndex}|${resolved.subHint || ''}`;
    if (markupKey !== lastMarkupKey) {
      lastMarkupKey = markupKey;
      bubbleEl.innerHTML = renderGuideBubbleMarkup(snapshot, { subHint: resolved.subHint });
    }

    const rect = resolved.rect;
    if (rect && spotlightEl) {
      spotlightEl.hidden = false;
      spotlightEl.style.left = `${Math.round(rect.left - 4)}px`;
      spotlightEl.style.top = `${Math.round(rect.top - 4)}px`;
      spotlightEl.style.width = `${Math.round(rect.width + 8)}px`;
      spotlightEl.style.height = `${Math.round(rect.height + 8)}px`;
    } else if (spotlightEl) {
      spotlightEl.hidden = true;
    }

    const secRect = resolved.secondaryRect;
    if (secRect && spotlight2El) {
      spotlight2El.hidden = false;
      spotlight2El.style.left = `${Math.round(secRect.left - 3)}px`;
      spotlight2El.style.top = `${Math.round(secRect.top - 3)}px`;
      spotlight2El.style.width = `${Math.round(secRect.width + 6)}px`;
      spotlight2El.style.height = `${Math.round(secRect.height + 6)}px`;
    } else if (spotlight2El) {
      spotlight2El.hidden = true;
    }

    const win = doc.defaultView || (typeof window !== 'undefined' ? window : null);
    const viewport = {
      width: win?.innerWidth || 1280,
      height: win?.innerHeight || 720,
    };

    const avoidRects = [];
    let isFullMobileSheet = false;
    if (rootEl && typeof rootEl.querySelector === 'function') {
      const mSheet = rootEl.querySelector('.mbuild-sheet');
      if (mSheet && !isHiddenInDom(mSheet)) {
        isFullMobileSheet = mSheet.dataset?.sheetSnap === 'full';
        for (const sel of ['.mbuild-sheet__head', '.mbuild-tabs']) {
          const hit = measureVisibleElement(mSheet.querySelector(sel));
          if (hit.visible && hit.rect) avoidRects.push(hit.rect);
        }
      }
      const qSheet = rootEl.querySelector('[data-ref="quickSheet"]');
      if (qSheet && !isHiddenInDom(qSheet)) {
        const hit = measureVisibleElement(qSheet);
        if (hit.visible && hit.rect) avoidRects.push(hit.rect);
      }
      const mBar = rootEl.querySelector('[data-ref="mobileBar"]');
      if (mBar && !isHiddenInDom(mBar)) {
        const hit = measureVisibleElement(mBar);
        if (hit.visible && hit.rect) avoidRects.push(hit.rect);
      }
      const dockBar = rootEl.querySelector('.dock__bar');
      if (dockBar && !isHiddenInDom(dockBar)) {
        const hit = measureVisibleElement(dockBar);
        if (hit.visible && hit.rect) avoidRects.push(hit.rect);
      }
    }
    bubbleEl.classList?.toggle?.('guide-bubble--compact', isFullMobileSheet);

    const bubbleRect = typeof bubbleEl.getBoundingClientRect === 'function'
      ? bubbleEl.getBoundingClientRect()
      : null;
    const bubbleSize = {
      width: (bubbleRect && bubbleRect.width > 40) ? bubbleRect.width : (viewport.width <= 768 ? Math.min(340, viewport.width - 20) : 340),
      height: (bubbleRect && bubbleRect.height > 40) ? bubbleRect.height : (isFullMobileSheet ? 160 : 184),
    };
    const pos = computeGuideBubblePlacement(rect, bubbleSize, viewport, { avoidRects });
    bubbleEl.style.left = `${pos.left}px`;
    bubbleEl.style.top = `${pos.top}px`;
    bubbleEl.style.width = `${pos.width}px`;
    bubbleEl.setAttribute('data-placement', pos.placement);
  }

  return {
    el: host,
    update,
    destroy() {
      hideHost();
      host.remove();
    },
  };
}

/**
 * 纯 HTML 渲染：Phase 4 非阻塞上下文提示气泡（复用引导气泡样式与数值注入规则，无 Emoji）。
 */
export function renderContextualHintMarkup(hint) {
  if (!hint || typeof hint !== 'object' || !hint.id) return '';
  const totalMs = Math.max(1, Number(hint.totalMs) || 5000);
  const remainingMs = clampVal(
    hint.remainingMs !== undefined ? Number(hint.remainingMs) : totalMs,
    0,
    totalMs,
  );
  const pct = clampVal(remainingMs / totalMs, 0, 1);

  return `
    <header class="guide-bubble__head">
      <span class="hint-bubble__badge mono" data-hint-badge>${icon('info', '', 13)}<span>局内提示</span></span>
      <button type="button" class="btn btn--quiet btn--xs" data-hint-dismiss="1" aria-label="关闭提示">关闭</button>
    </header>
    <div class="hint-bubble__bar" aria-hidden="true"><i data-hint-bar style="width:${(pct * 100).toFixed(1)}%"></i></div>
    <h3 class="guide-bubble__title" id="hd-hint-title">${esc(hint.title || '')}</h3>
    <p class="guide-bubble__body" data-hint-body>${renderInjectedParagraphHtml({ template: hint.template, inject: hint.inject, text: hint.body })}</p>
    <footer class="guide-bubble__foot">
      <button type="button" class="btn btn--quiet btn--xs" data-hint-open-chapter="${esc(hint.chapter || 'ch01-goal')}"><span class="btn__label">查看图鉴</span></button>
      <button type="button" class="btn btn--primary btn--xs" data-hint-dismiss="1"><span class="btn__label">知道了</span></button>
    </footer>`;
}

/**
 * 计算非阻塞上下文提示气泡定位：避开 HUD 顶栏、建造抽屉与档案卡等关键区域，永不溢出视口。
 */
export function computeContextualHintPlacement(bubbleSize, viewport, options = {}) {
  const vw = Math.max(280, Number(viewport?.width) || 1280);
  const vh = Math.max(320, Number(viewport?.height) || 720);
  const pad = Math.max(6, Number(options.edgePad ?? 10));
  const gap = Math.max(8, Number(options.gap ?? 10));
  const bw = Math.min(vw - pad * 2, Math.max(220, Number(bubbleSize?.width) || 336));
  const bh = Math.min(vh - pad * 2, Math.max(110, Number(bubbleSize?.height) || 176));
  const maxLeft = Math.max(pad, vw - bw - pad);
  const maxTop = Math.max(pad, vh - bh - pad);

  const hudTopRect = normalizeRect(options.hudTopRect);
  const topSafe = hudTopRect
    ? Math.max(pad + 6, Math.round(hudTopRect.top + hudTopRect.height + gap))
    : (vw <= 768 ? pad + 96 : pad + 64);

  const avoidRects = Array.isArray(options.avoidRects)
    ? options.avoidRects.map((r) => normalizeRect(r)).filter(Boolean)
    : [];

  const isNarrow = vw <= 768;
  const centerLeft = Math.round(clampVal((vw - bw) * 0.5, pad, maxLeft));

  const candidates = isNarrow
    ? [
        { placement: 'mobile-top-center', left: centerLeft, top: topSafe },
        ...avoidRects.map((ar, idx) => ({
          placement: `mobile-above-avoid-${idx}`,
          left: centerLeft,
          top: Math.round(ar.top - bh - gap),
        })),
        { placement: 'mobile-top-edge', left: centerLeft, top: pad },
      ]
    : [
        { placement: 'top-left', left: pad + 4, top: topSafe },
        { placement: 'top-center', left: centerLeft, top: topSafe },
        { placement: 'top-right', left: maxLeft - 4, top: topSafe },
        { placement: 'bottom-left', left: pad + 4, top: maxTop - 4 },
        ...avoidRects.map((ar, idx) => ({
          placement: `above-avoid-${idx}`,
          left: pad + 4,
          top: Math.round(ar.top - bh - gap),
        })),
        { placement: 'top-edge', left: pad + 4, top: pad },
      ];

  const insideViewport = (pos) => (
    pos.left >= pad - 0.5
    && pos.top >= pad - 0.5
    && pos.left + bw <= vw - pad + 0.5
    && pos.top + bh <= vh - pad + 0.5
  );

  for (const cand of candidates) {
    const box = { left: cand.left, top: cand.top, width: bw, height: bh };
    if (!insideViewport(box)) continue;
    const hitAvoid = avoidRects.some((ar) => rectsOverlap(box, ar, 4));
    const hitHud = hudTopRect ? rectsOverlap(box, hudTopRect, 2) : false;
    if (!hitAvoid && !hitHud) {
      return {
        left: Math.round(box.left),
        top: Math.round(box.top),
        width: Math.round(bw),
        placement: cand.placement,
      };
    }
  }

  for (const cand of candidates) {
    const box = { left: cand.left, top: cand.top, width: bw, height: bh };
    if (!insideViewport(box)) continue;
    if (!avoidRects.some((ar) => rectsOverlap(box, ar, 2))) {
      return {
        left: Math.round(box.left),
        top: Math.round(box.top),
        width: Math.round(bw),
        placement: cand.placement,
      };
    }
  }

  return {
    left: isNarrow ? centerLeft : Math.round(clampVal(pad + 4, pad, maxLeft)),
    top: Math.round(clampVal(topSafe, pad, maxTop)),
    width: Math.round(bw),
    placement: 'clamped',
  };
}

/**
 * 挂载并更新非阻塞上下文提示气泡层（仅观察触发结果，不阻塞对局也不改变模拟 state）。
 */
export function createContextualHintOverlay(options = {}) {
  const {
    doc = (typeof document !== 'undefined' ? document : null),
    resolveRoot,
    onDismiss,
    onOpenChapter,
  } = options;
  if (!doc || typeof doc.createElement !== 'function') {
    throw new Error('createContextualHintOverlay: 需要有效的 document');
  }

  const host = doc.createElement('div');
  host.className = 'hd-hint-host';
  host.setAttribute('data-hd-hint', '1');
  host.hidden = true;
  if (typeof host.setAttribute === 'function') {
    try {
      if (typeof HTMLElement !== 'undefined' && Object.hasOwn(HTMLElement.prototype, 'popover')) {
        host.setAttribute('popover', 'manual');
      }
    } catch {
      /* ignore */
    }
  }
  host.innerHTML = '<section class="guide-bubble hint-bubble" data-hint-bubble role="status" aria-live="polite" aria-labelledby="hd-hint-title"></section>';
  const bubbleEl = host.querySelector('[data-hint-bubble]');

  let lastMarkupKey = '';
  let popoverShown = false;

  function showHost() {
    host.hidden = false;
    if (!popoverShown && typeof host.showPopover === 'function' && host.getAttribute('popover') === 'manual') {
      try {
        host.showPopover();
        popoverShown = true;
      } catch {
        popoverShown = false;
      }
    }
  }

  function hideHost() {
    if (popoverShown && typeof host.hidePopover === 'function') {
      try {
        host.hidePopover();
      } catch {
        /* ignore */
      }
      popoverShown = false;
    }
    host.hidden = true;
  }

  host.addEventListener('click', (event) => {
    const target = event?.target;
    if (!target || typeof target.closest !== 'function') return;
    const hintId = host.getAttribute('data-hint-id') || null;
    if (target.closest('[data-hint-dismiss]')) {
      onDismiss?.(hintId);
      return;
    }
    const openBtn = target.closest('[data-hint-open-chapter]');
    if (openBtn) {
      const chapterId = openBtn.getAttribute('data-hint-open-chapter') || 'ch01-goal';
      onDismiss?.(hintId);
      onOpenChapter?.(chapterId);
    }
  });

  function update({ state, hint, overlayOpen = false } = {}) {
    const active = Boolean(
      state
      && state.screen === 'game'
      && state.mode !== 'tutorial'
      && !overlayOpen
      && hint
      && hint.id,
    );
    if (!active) {
      lastMarkupKey = '';
      host.removeAttribute('data-hint-id');
      hideHost();
      return;
    }

    showHost();
    host.setAttribute('data-hint-id', hint.id);
    const markupKey = `${hint.id}|${hint.body || ''}`;
    if (markupKey !== lastMarkupKey) {
      lastMarkupKey = markupKey;
      bubbleEl.innerHTML = renderContextualHintMarkup(hint);
    }

    const totalMs = Math.max(1, Number(hint.totalMs) || 5000);
    const remainingMs = clampVal(
      hint.remainingMs !== undefined ? Number(hint.remainingMs) : totalMs,
      0,
      totalMs,
    );
    const barEl = bubbleEl.querySelector('[data-hint-bar]');
    if (barEl && barEl.style) {
      barEl.style.width = `${(clampVal(remainingMs / totalMs, 0, 1) * 100).toFixed(1)}%`;
    }

    const rootEl = typeof resolveRoot === 'function' ? resolveRoot() : doc;
    const win = doc.defaultView || (typeof window !== 'undefined' ? window : null);
    const viewport = {
      width: win?.innerWidth || 1280,
      height: win?.innerHeight || 720,
    };

    const avoidRects = [];
    let hudTopRect = null;
    let isFullMobileSheet = false;
    if (rootEl && typeof rootEl.querySelector === 'function') {
      const hudTop = measureVisibleElement(rootEl.querySelector('.hud-top'));
      if (hudTop.visible && hudTop.rect) hudTopRect = hudTop.rect;

      const mSheet = rootEl.querySelector('.mbuild-sheet');
      if (mSheet && !isHiddenInDom(mSheet)) {
        isFullMobileSheet = mSheet.dataset?.sheetSnap === 'full';
        const hit = measureVisibleElement(mSheet);
        if (hit.visible && hit.rect) avoidRects.push(hit.rect);
      }
      for (const sel of [
        '[data-ref="inspectorSlot"]',
        '.inspector',
        '[data-ref="quickSheet"]',
        '[data-ref="mobileBar"]',
        '.dock__bar',
        '[data-build-dock]',
      ]) {
        const hit = measureVisibleElement(rootEl.querySelector(sel));
        if (hit.visible && hit.rect) avoidRects.push(hit.rect);
      }
    }

    bubbleEl.classList?.toggle?.('hint-bubble--compact', isFullMobileSheet);

    const bubbleRect = typeof bubbleEl.getBoundingClientRect === 'function'
      ? bubbleEl.getBoundingClientRect()
      : null;
    const bubbleSize = {
      width: (bubbleRect && bubbleRect.width > 40) ? bubbleRect.width : (viewport.width <= 768 ? Math.min(344, viewport.width - 20) : 340),
      height: (bubbleRect && bubbleRect.height > 40) ? bubbleRect.height : (isFullMobileSheet ? 148 : 176),
    };
    const pos = computeContextualHintPlacement(bubbleSize, viewport, { hudTopRect, avoidRects });
    bubbleEl.style.left = `${pos.left}px`;
    bubbleEl.style.top = `${pos.top}px`;
    bubbleEl.style.width = `${pos.width}px`;
    bubbleEl.setAttribute('data-placement', pos.placement);
  }

  return {
    el: host,
    update,
    destroy() {
      hideHost();
      host.remove();
    },
  };
}

// 图鉴教程章节页 DOM 呈现（纯 UI 展示层：只读 content 数据，经回调读写已读状态，不直接改写模拟 state）。

import { TUTORIAL_CHAPTER_DEFS } from '../content/index.js';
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

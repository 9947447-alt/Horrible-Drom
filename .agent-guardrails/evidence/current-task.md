# Current Task Evidence

- Task: 实现新手教程 Phase 2：补全全部 12 章教程纯数据、新建图鉴教程章节页 UI 并接入「帮助与图鉴」及 `tutorial.chaptersRead` 存档持久化
- Spec: `docs/tutorial/TUTORIAL_SPEC.md`（§1、§2、§5、§6、§7）、`docs/tutorial/PLAN.md`（§二、§三）、`docs/tutorial/PHASE2-PROMPT.md`
- Scope (`src/content/`, `src/tutorial/`, `src/ui/`, `src/app/controller.js`, `styles/overlays.css`, `tests/`):
  - `src/content/tutorial-chapters.js`（新增）：
    - 定义并冻结全部 12 章纯数据 `TUTORIAL_CHAPTER_DEFS`（`ch01-goal` 至 `ch12-playbook`）与 `renderTemplate`，零 DOM/Storage 依赖、零 Emoji、零模板手写魔法数；
    - 全部数值严格从 `src/content/*`（`config.js`、`towers.js`、`nightmares.js`、`rooms.js`、`reactions.js`、`social.js`）导出注入；第 6 章与 `DEVICES`（12 项）一一对应、第 7 章与 `REACTIONS`（10 项）一一对应、第 5 章覆盖 6 阶段酸系与 4 种特化炮台、第 8 章覆盖 12 种特殊设施、第 9 章覆盖 6 种梦魇、第 10 章覆盖 5 种舍友流派与 3 类遗物、第 11 章覆盖 4 档难度（深渊次魇严格取源码 `secondaryAt: 280` = `4 分 40 秒`）与 4 种每日修饰词。
  - `src/content/index.js`（扩展）：导出 `TUTORIAL_CHAPTER_DEFS` 与 `renderTemplate`。
  - `src/tutorial/steps.js`（更新）：
    - 从 `../content/index.js` 复用 `TUTORIAL_CHAPTER_DEFS` 与 `renderTemplate`，补全全部 12 章 `TUTORIAL_CHAPTERS` 并与既有 5 个 Phase 1 实战步骤双向绑定（`ch01-goal` 1 步、`ch02-boarding` 1 步、`ch03-economy` 3 步，其余 9 章 `stepIds: []`）；保留所有既有步骤 id 与查询函数，零 DOM/Storage 依赖。
  - `src/ui/tutorial.js`（新增）：
    - 导出 `getTutorialChapters`、`renderInjectedParagraphHtml`、`renderTutorialChaptersMarkup`、`mountTutorialChaptersPanel`；
    - 渲染 12 章目录列表、进度条、正文段落、`.tut-val` / `.tut-term` 数值注入高亮及已读标记，支持点击切换、上一章/下一章翻页与键盘 `ArrowUp`/`ArrowDown`；切换章节时直接滚动 `.tut-chapter-list` 自身而不滚动外层弹窗，仅经回调触发已读写入，不直接修改模拟 `state`。
  - `src/ui/overlays.js`（更新）：
    - 保留 `HELP_TABS` 原有 4 个 `[data-help-tab]`（确保 `tests/e2e/smoke.test.js` 4 页签契约零破坏），在 `.help-bar` 右侧（`role="tablist"` 之外，遵循 Modern Web Guidance）新增「教程章节（已读 X/12）」切换按钮 `data-tutorial-chapters-open="1"`，挂载 `data-tutorial-chapters-panel="1"`，并在「操作与规则」面板补充跳转入口，支持 `openOverlay('help', 'chapters')`。
  - `src/ui/index.js`（更新）：接收 `getTutorial`，向 `overlayContext` 暴露 `getTutorialChaptersRead` 与 `markTutorialChapterRead`。
  - `src/app/controller.js`（更新）：加载 `save.tutorial` 挂载到状态与 `createUI`，新增 `actions.getTutorial()` 与 `actions.markTutorialChapterRead(chapterId)`，通过既有 `loadSave()` / `saveSave()` 持久化 `tutorial.chaptersRead`（不覆盖 `guide`/`hints`）。
  - `styles/overlays.css`（更新）：复用 `--paper`、`--ink-text`、`--lamp`、`--aqua-deep`、`--font-serif`、`--font-mono` 等既有令牌，实现桌面双栏与移动竖屏单栏横向章节条排版；为 `.panel--help` 增加 `overflow: clip` 杜绝窄屏横向滚偏；全部 CSS 字号严格 `>= 12px` 并支持 `prefers-reduced-motion` 与 `.hd-reduce-motion`。
  - `tests/tutorial-content.test.js`（扩展，共 7 条用例）：新增 12 章齐全与图标有效性、逐章注入数值核对、设备（12/12）/反应链（10/10）/炮台/特殊设施/梦魇/舍友流派/难度一一对应无遗漏无臆造断言。
  - `tests/tutorial-ui-contract.test.js`（新增，共 6 条用例）：验证 `src/ui/tutorial.js` 导出、全量段落去标签无损渲染与注入高亮、12 章列表与已读标记渲染、「帮助与图鉴」4 页签保留及章节页入口、`storage` 已读读写路径、分层边界零跨层与 CSS 字号 `>= 12px`。

## Non-Functional & Guardrail Notes
- Security: 全部动态文案与注入值均经 `esc()` HTML 转义，无 `innerHTML` 未转义插值；仅在本地 `localStorage` 持久化非敏感已读章节 id，无认证、密钥、权限或网络请求变更。
- Dependencies: 零新增第三方依赖，`package.json` 保持零依赖原生 ES Modules，无 lockfile 变更。
- Performance: 章节数据为模块加载期一次冻结的纯对象，无轮询、无高频定时器与额外网络请求；对局内渲染帧率与首屏加载无负面影响。
- Accessibility: 遵循 Modern Web Guidance 标签页规范，非 tab 按钮置于 `role="tablist"` 外，激活章节同时以深色底+金色字+左侧实线边条标识（不只靠颜色），支持键盘上下切换、移动端 40px–44px 触控热区及降动效模式。
- Understanding / Tradeoffs: `tools/check-production.mjs` 的 `LAYER_ALLOWED_TARGETS` 规定 `src/ui/*` 仅可导入 `ui`/`content`、`src/app/*` 仅可导入 `app`/`game`/`render`/`ui`/`core`/`content`，为严格遵守「不改既有检查规则」且避免双份数据漂移，将 12 章纯只读数据放在 `src/content/tutorial-chapters.js` 作为唯一事实源，再由 `src/tutorial/steps.js` 装配 `stepIds` 导出 `TUTORIAL_CHAPTERS`、`src/ui/tutorial.js` 从 `../content/index.js` 只读消费；保留 `HELP_TABS` 4 个 `[data-help-tab]` 并将「教程章节」作为独立视图切换按钮置于 `.help-bar`，同时满足用户入口可达性与 `tests/e2e/smoke.test.js` 既有 4 页签断言。
- Continuity: 完全复用 `src/ui/overlays.js` 手札纸面浮层、`src/core/storage.js` `loadSave`/`saveSave` 与 `styles/base.css` 令牌体系；未改动 `src/game/`、`src/render/`、`index.html`、游戏平衡数值、AI 行为或任何既有测试与检查规则。

## Verification Commands & Observed Results (after final edits)
- `npm run check:all`: PASS（exit 0）
  - `npm run check` (`node --check src/main.js`): PASS
  - `npm run check:production`: PASS（语法校验 59 files、模拟零DOM 21 files、禁外链资源 65 files、禁Emoji文案 60 files、零依赖ESM包 1 file、纯ESM规范 59 files、分层有向边界 58 files、禁网络请求 58 files、入口与降动效 18 files 全部 PASS）
  - `node src/render/selfcheck.mjs`: PASS（`render selfcheck: 180705 项 2D 投影与坐标反算断言全部通过`）
  - `npm run test:unit` (`node --test 'tests/*.test.js'`): PASS（`130 / 130` 通过，0 失败，0 跳过；含原有 105 条 + Phase 1 17 条 + Phase 2 新增 8 条）
- 内置浏览器真机视口验收（`http://127.0.0.1:8789`）：
  - 桌面端（`1280×720`）：双栏布局完整（左 248px 12 章竖向目录 + 右正文阅读区），4 个既有 `[data-help-tab]` 完整保留，切换第 6 章「设备系统」后 67 处 `.tut-val` 注入数值清晰高亮，整页刷新后 `已读 2/12` 持久化保留，0 控制台错误。
  - 移动竖屏（`390×844`）：单栏顶部横向章节条 + 正文阅读区居中对齐（`dialogBox x=7.80, width=374.40`，`bannerBox x=9.30`），无横向溢出、无左偏裁切、底部翻页按钮高度 `44px`，0 控制台错误。
- `npx agent-guardrails check --base-ref HEAD~1 --commands-run "npm run check:all"`: BLOCKED（Score 35.7/100，exit 1，未改弱任何检查规则）：
  - `HEAD~1..HEAD` 比对的是已提交的 Phase 1 commit（`eaf4dbf` 中的 `docs/tutorial/TUTORIAL_SPEC.md`、`src/core/storage.js`、`src/tutorial/state.js`、`tests/storage-tutorial.test.js`、`tests/tutorial-state.test.js`），与当前尚未提交的 Phase 2 契约路径不同步，故报 `task-path-violation` / `intended-file-violation`。
- `git status --short` 核验：仅包含本次 Phase 2 目标改动文件与 `.agent-guardrails/{task-contract.json,evidence/current-task.md}`（以及动手前既有未跟踪的 `docs/`）；零平衡数值、零 AI 行为、零既有测试或检查规则改动。

# Current Task Evidence

- Task: Phase 8 移动端 bug 收集与修复、Phase 7 遗留非重大项清理及全流程真机验收
- Spec: `docs/tutorial/PHASE8-PROMPT.md`、`docs/tutorial/AUDIT.md`、`docs/tutorial/BUILD_MENU_SPEC.md`、`docs/PR_CHECKLIST.md`、`AGENTS.md`

## Bug 清单（采集 → 修复状态）

| 编号 | 严重度 | 复现步骤与问题 | 修复文件与方案 | 状态 |
|---|---|---|---|---|
| BUG-01 | 阻断游玩 | 移动端 390×844 下打开建筑档案卡（`.inspector`）或进入放置模式（`.hud-banner`），`styles/hud.css` 的 `hd-pop-center` 动画以 `both` 保留 `translateX(-50%)`，使固定定位容器左移溢出至 `left: -179px`，左半部、设施名称与「升级」按钮被裁至视口外 | `styles/responsive.css` 在 `@media (max-width: 1024px), (max-height: 640px)` 下将 `.hud-banner` / `.inspector` 动效切换为不含水平位移的 `hd-pop-in`（保留 `prefers-reduced-motion` 降动效兼容） | 已修复（真机实测 `left: 8, right: 382`） |
| BUG-02 | 阻断游玩 | 移动端档案卡因 `styles/responsive.css` 隐藏 `.inspector__actions .btn__cost`，导致升级费用与「拆除返还金额（`返 +X梦`）」在移动端完全不显示 | `styles/responsive.css` 移除对 `.inspector__actions .btn__cost` 的隐藏并在竖屏按钮中换行显示 | 已修复（真机实测升级费用与 `拆除返 +30梦` 清晰可见） |
| BUG-03 | 影响操作 | 移动端建造抽屉半开档（252px）下，`.mbuild-tabs` 被 Flexbox 压缩至 `2px` 高导致 6 分类标签不可见；右侧「盲盒」标签在 390px 下溢出被切；首排卡片底边在带反应建议时裁切「可建造」胶囊 | `styles/hud.css` 为头部/预览/分类栏/网格显式加 `flex: none`，收紧半开档头部副标题与提示占高，调整 `.mbuild-tab` 宽为 `53px`（6 分类全显不裁切），精简半开卡片内边距 | 已修复（真机实测 `tabsH: 44`, 6 分类全显，首排卡片底边 `<= sheetBottom`） |
| BUG-04 | 影响操作 | 移动端 390×844 下多个交互按钮热区不足 `44px`（顶栏 `iconbtn` 36×36、回本房 `29×38`、抽屉切档/连续放置 `36px`、帮助 4 页签与 12 章按钮 `40px`、弹窗关闭 `40×40`、选房/菜单按钮 `30–40px`） | `styles/responsive.css` 与 `styles/overlays.css` 在竖屏及 `(hover: none), (pointer: coarse)` 断点下统一将按钮/图标热区提升至 `>= 44px`（不改变桌面鼠标态） | 已修复（真机全流程扫描 `smallTargets: []`） |
| BUG-05 | 仅视觉（违反字号下限） | 移动端空地打开抽屉时，「邻格可触发」反应芯片 `<small>` 继承默认小字号，实测仅 `10px`（违反 `>= 12px` 规范） | `styles/hud.css` 为 `.mbuild-rxn__chip small` 显式设置 `font-size: 12px` | 已修复（真机全流程 `sub12Fonts: []`） |
| BUG-06 | 影响操作（桌面回归） | 桌面 1280×720 建造坞中，系列炮台卡片因「阶段 I ∨」徽章放在顶行，把设施名压成 2 字省略号；卡片偏窄且预览区单行截断 | `src/ui/dock.js` 将阶段/上限徽章移至最底行 `.build-card__staterow` 与状态胶囊并排（避开卡片几何中心防 E2E 误触，同时释放顶行给完整设施名）；`styles/hud.css` 将 `.dock` 放宽至 `calc(100vw - 440px)`、卡片 `min-width: 150px` 并支持预览区与状态条折行 | 已修复（1280×720 实测卡片名 `scrollWidth === clientWidth`，`smoke.test.js` 9/9 全通过） |
| BUG-07 | 仅视觉 | 移动端 390×844 选房页双列房间卡片左下角 `.room-card__feature` 在窄卡片内频繁断行贴底或过早截断 | `styles/responsive.css` 增加卡片内边距与 `word-break: break-word; overflow-wrap: anywhere; -webkit-line-clamp: 3` | 已修复 |
| BUG-08 | 仅视觉 | 移动端 390×844 难度弹窗底栏按钮提示文案占行且底栏顶边与滚动卡片边界不够分明 | `styles/overlays.css` 移动端隐藏冗余快捷键提示 `.overlay__foot-hint`，为 `.overlay__foot` 增加明显边框与顶阴影分隔 | 已修复 |
| BUG-09 | 仅视觉 | 移动端走廊未靠床时「靠床一键上床」禁用按钮暗底偏暗、文字对比度较低 | `styles/hud.css` 为 `.hud-corridor__board:disabled` 提升浅色文字对比度（`color: var(--text)`） | 已修复 |
| P7-01 | Phase 7 非重大清理 | `buildCardHtml` 与移动端卡片初始模板未写 `data-state-code` | `src/ui/dock.js` 两处模板补齐初始 `data-state-code` | 已清理 |
| P7-02 | Phase 7 非重大清理 | `arm` 模式下 `getPlacementPreviewInfo` 对显式传 `tile = null` 仍冗余回退到 `hoverTile`/`pendingTile` | `src/ui/dock.js` 改用 `tile !== undefined` 判断，显式传 `null` 不再回退陈旧坐标，省略参数保留兼容 | 已清理 |
| P7-03 | Phase 7 非重大清理 | 桌面 1280×720 下 `.hud-right` 默认 `bottom: 154px` 略低于 `.dock` 顶边（`556px`） | `styles/hud.css` 将 `.hud-left, .hud-right` 默认底距调至 `bottom: 168px` | 已清理（1280×720 实测 `rightBottom: 552 <= dockTop: 556`） |

## 遗留清单（未越界改动 `src/render/` / `src/ui/screens.js` 的低优视觉项）
- `src/render/` 画布绘制层：左上角小地图内房间号（如 308/309）在窄缩略图下略显拥挤；房间内相邻设施/炮台 Canvas 浮动标签（如床等级标签与起始设施角标）在特定布局格存在轻微文字重叠。因 Phase 8 提示词限定「修复只动 `src/ui/` 与 `styles/`」，本阶段未修改 `src/render/`，记录在案供后续渲染打磨阶段处理。
- `src/ui/screens.js` 桌面主菜单背景装饰 SVG 楼层图内的 `<text>`（9px 装饰测绘标号，非交互正文）未改动，仅在 DOM 正文外作为矢量底图呈现。

## Scope & Guardrail Notes
- 本阶段改动文件严格限定于：`src/ui/dock.js`、`styles/hud.css`、`styles/responsive.css`、`styles/overlays.css`、`tests/mobile-ui-regression.test.js`（新增，5 条回归用例）、`docs/PROJECT_STATE.md`、`.agent-guardrails/evidence/current-task.md`。
- 绝对未改动：`src/game/`、`src/content/`、`src/render/`、`index.html`、`package.json`、Phase 2 `data-tutorial-chapters-open` 契约、Phase 7 `data-build-*` 唯一契约、存档格式、`release/v1.0` 与 `v1.0.0` 标签、既有测试用例与检查规则。
- Security: `src/ui/dock.js` 保持全部动态文案 `esc()` 转义或 `textContent` 写入，无认证/密钥/网络请求变更。
- Dependencies: 零新增第三方依赖，`package.json` 保持零依赖 ES Modules。
- Performance: 仅调整 CSS 弹性/盒模型尺寸与 `buildCardHtml` 内部结构顺序，未增加定时器或轮询，保持桌面/移动就地 DOM 更新与防重建机制。
- Accessibility: 移动端全站交互热区提升至 `>= 44px`，全站 CSS `font-size >= 12px`，保留 `prefers-reduced-motion` 与 `.hd-reduce-motion` 降动效分支。
- Understanding / Tradeoffs: 将桌面 `.build-card` 的阶段/上限胶囊从卡片顶行移入最底行 `.build-card__staterow` 与状态胶囊并排，既保住设施名称在 `1280×720` 下 100% 不被挤压截断、又避开卡片几何中心防点击误触（维持 `tests/e2e/smoke.test.js` 9/9 通过），同时保持卡片四层结构与总高度（`154px`）不变；移动端则通过收紧半开档副标题/重复提示并给 `.mbuild-tabs` 加 `flex: none` 与 `53px` 单卡基准，让 6 分类和首排卡片可建造徽章在 `252px` 限高内一次完整呈现而不遮 302 室门。
- Continuity: 完整复用既有 `styles/base.css` 令牌、`hd-pop-in` 关键帧与 `tests/build-menu-contract.test.js` 契约结构。

## Verification Commands & Observed Results
- `npx agent-guardrails plan ...`: PASS（写入 `.agent-guardrails/task-contract.json`）
- `npm run check:all`: PASS（exit 0，`check` + `check:production` + `selfcheck` + `test:unit` 全部通过；`151 / 151` 通过，较基线 146 新增 5 条，0 失败，0 跳过）
- `node --test tests/e2e/smoke.test.js`（Playwright Chromium + 临时 `tools/serve.mjs`）：PASS（exit 0，`9 / 9` 通过，0 失败，0 跳过）
- 浏览器真机验收（Playwright Chromium 无头驱动 `tools/qa/browser.mjs`，`shots/phase8/`，0 控制台错误 / 0 未捕获异常 / 0 屏外交互元素 / 0 `<12px` 字号 / 0 `<44px` 移动端热区）：
  - 移动端 `390×844` 全流程与横竖屏切回（21 张，`shots/phase8/mobile/`：`m01-menu.png`、`m02-difficulty.png`、`m03-room-pick.png`、`m04-first-tutorial.png`、`m05-corridor.png`、`m06-in-bed-hud.png`、`m07-drawer-half.png`、`m07b-room302-half.png`、`m08-drawer-blindbox.png`、`m09-drawer-full.png`、`m10-arm-preview.png`、`m11-inspector-building.png`、`m12-tile-pick-reactions.png`、`m13-help-guide.png`、`m14-help-tutorial-chapters.png`、`m15-pause.png`、`m15b-hud-left-drawer.png`、`m15c-hud-right-drawer.png`、`m16-landscape-844x390.png`、`m17-back-portrait.png`、`m18-settlement-defeat.png`）
  - 桌面端 `1280×720` 关键页（5 张，`shots/phase8/desktop/`：`d01-menu.png`、`d02-defend-dock.png`、`d03-arm-preview.png`、`d04-inspector.png`、`d05-help-chapters.png`）

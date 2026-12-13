# Current Task Evidence

- Task: Phase 7 建造菜单翻新（中改+保留抽屉）：统一 6 分类与卡片信息层级、放置预览（射程+邻格反应链）、拆除返还常显、移动端半开/全开两档与唯一元素标识契约
- Spec: `docs/tutorial/BUILD_MENU_SPEC.md`（唯一事实源）、`docs/tutorial/PHASE7-PROMPT.md`、`docs/tutorial/AUDIT.md`、`DESIGN.md`、`AGENTS.md`
- Scope (`src/ui/`, `styles/`, `tests/`, `docs/PROJECT_STATE.md`, `.agent-guardrails/`):
  - `src/ui/kit.js`：升级 `disabledReasonForResource(state, cost)`，明确输出缺哪种资源与具体差额（`缺梦能 X` / `缺试剂 Y` / `缺梦能 X · 缺试剂 Y`），作为全 UI 唯一缺资源文案来源。
  - `src/ui/dock.js`：
    - 修复并统一 `getNeighborReactionSuggestions(state, tile)` 邻接判定半径（`Math.max(1.42, deviceAuraRange(...))`），与 `src/game/geometry.js` `isNear` 及 `src/game/reactions.js` `computeReactionPairs` 完全对齐，并从 `getBuildDef('neutralizer')` 读取名称；
    - 新增纯只读导出 `getBuildCardState`、`getItemPreviewRange`、`getPlacementPreviewInfo`（直接复用 `getNeighborReactionSuggestions` 与 `disabledReasonForResource`，零模拟状态突变）；
    - 桌面 `createDock` 统一为 `MOBILE_DOCK_TABS` 全部 6 分类、统一 4 层卡片信息（图标、名称、关键数值、成本+状态胶囊）、1280×720+ 显式放置预览区（射程/作用范围 + 悬停格邻接反应链），保持就地 DOM 更新不吞点击；
    - 移动 `createMobileBuildSheet` 升级为半开（`half`，默认）/ 全开（`full`）两档高度，单行横滑 6 分类 + `scrollIntoView` 保持当前分类可见，统一卡片状态区与放置预览区，并修复首次调用 `openArm` 时被 `lastRunKey` 重置的边界问题；
    - 桌面与移动均支持 `setContractActive(flag)`，按活跃端输出唯一 `data-build-dock`、`data-build-tab`、`data-build-item`、`data-build-cost`、`data-build-state`、`data-build-preview`。
  - `src/ui/inspector.js`：为拆除按钮 `[data-insp="sell"]` 增加 `data-build-demolish="1"`，常显返还金额（`getBuildingSellRefund`），移除手写 `（50%）` 并改为从 `CONFIG.sellRefund` 动态格式化。
  - `src/ui/hud.js`：新增 `syncBuildContract` 随视口/输入模式同步桌面与移动唯一 `data-build-*` 契约，在 `destroy()` 中清理 `resize` 监听。
  - `styles/hud.css`、`styles/responsive.css`：严格沿用 `DESIGN.md`（Citron Cadre）设计令牌；1280×720+ 展示 `.dock__preview` 并调整 `.hud-banner`/`.inspector` 底距避让；移动端 `.mbuild-sheet.is-half` 上限 `min(30dvh, 252px)`（避开 390×844 下最靠南 302 室门墙 `558px`）、`.is-full` 上限 `min(74dvh, 620px)`，全部交互热区 `>= 44px`，全样式表 `font-size >= 12px`，动效遵循 `prefers-reduced-motion` 与 `.hd-reduce-motion`。
  - `tests/build-menu-contract.test.js`（新增，5 条用例）：覆盖 7 项元素标识存在且全局唯一、6 分类与 `MOBILE_DOCK_TABS` 一致、缺资源/冷却/上限与 `disabledReasonForResource` 对齐、放置预览复用 `getNeighborReactionSuggestions` 且只读并与 `computeReactionPairs` 一致、档案卡拆除返还来源与无手写比例、移动端两档抽屉及样式热区/字号/降动效守卫。
  - `docs/PROJECT_STATE.md`：同步当前状态（仅记录已验证事实并如实标注浏览器验收按用户要求跳过）。

## Non-Functional & Guardrail Notes
- Security: 所有动态文本均经 `esc()` 转义或 `textContent` 写入，无未转义 `innerHTML` 注入；无认证、密钥、权限、存档结构或网络请求变更。
- Dependencies: 零新增第三方依赖，`package.json` 保持零依赖原生 ES Modules，无 lockfile 变更。
- Performance: 桌面与移动卡片沿用就地 DOM 更新（资源高频跳变时不重建卡片节点），预览区带结构/坐标缓存键防无意义重绘，无新增定时器或后台轮询。
- Accessibility: 遵循 Modern Web Guidance 标签页与降动效规范——激活标签使用边框+底线形状双重指示（不只靠颜色）、横滑分类自动 `scrollIntoView({ block: 'nearest', inline: 'nearest' })`、移动端所有可点控件 `>= 44px`、全站字号 `>= 12px`、抽屉高度过渡仅在 `prefers-reduced-motion: no-preference` 且非 `.hd-reduce-motion` 时启用。
- Understanding / Tradeoffs: 为同时满足「桌面与移动同一套 `data-build-*` 标识且全页唯一」与「不破坏既有 `smoke.test.js` 对 `.dock`/`.mbuild-sheet` 同时挂载的兼容断言」，由 `hud.js` 依据 `isMobileUiMode` 动态切换两端的 `contractActive` 属性集，既确保单端运行期全局唯一，又避免大改 HUD 挂载结构。
- Continuity: 完整复用 `src/content/`、`src/ui/kit.js`、`src/ui/icons.js` 与 `styles/base.css` 令牌体系；未改动 `src/content/`、`src/game/`、`src/render/`、`index.html`、Phase 2 教程章节契约、存档格式或任何既有测试与检查规则。

## Verification Commands & Observed Results
- `npx agent-guardrails plan ...`: PASS（已写入 `.agent-guardrails/task-contract.json`）
- `node --test tests/build-menu-contract.test.js`: PASS（`5 / 5` 通过，0 失败）
- `npm run check:all`: PASS（exit 0）
  - `npm run check`: PASS
  - `npm run check:production`: PASS（零外链、零 Emoji、分层边界、入口与降动效全通过）
  - `node src/render/selfcheck.mjs`: PASS
  - `npm run test:unit`: PASS（`146 / 146` 通过，较基线 141 新增 5 条，0 失败，0 跳过）
- 浏览器真机验收（桌面 1280×720 与移动 390×844 截图）：按用户明确指示「不开浏览器验收」跳过（未执行，待后续按需补测）。
- 独立审计（2026-12-13，按 `docs/tutorial/AUDIT.md` 执行）：PASS（无重大问题，可放行）；独立复跑 `npm run check:all` 真实通过（exit 0，`146 / 146` 通过，0 失败，0 跳过；既有 `tests/` 与检查规则零删减/改弱；`release/v1.0` 与 `v1.0.0` 未变动）。记录 5 项非重大项供 Phase 5 统一清理或备查（`buildCardHtml` / 移动卡片初始模板未写 `data-state-code`、`arm` 模式下 `getPlacementPreviewInfo` 的 `hoverTile` 冗余回退、`styles/hud.css:667` 右栏默认底距、浏览器截图验收按指示跳过、`PHASE7-PROMPT.md` 示例 `git add` 漏列 `hud.js`/`inspector.js`）。
- `npx agent-guardrails check --base-ref HEAD~1 --commands-run "npm run check:all"`（提交后）：PASS（exit 0，Score `80/100` `pass-with-concerns`，`Changed files: 9`，`Errors: 0`，`Warnings: 4`，全部改动文件严格落在 `allowedPaths` 与 `intendedFiles` 内，未改弱任何规则）。

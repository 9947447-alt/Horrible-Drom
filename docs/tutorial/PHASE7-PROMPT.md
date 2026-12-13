# Phase 7 提示词：建造菜单翻新（中改 + 保留抽屉）

启用时机：Phase 2 已完成并推送（check:all 130/130 全绿，桌面 1280×720 与移动 390×844 浏览器验收通过）。本阶段是 Phase 3 交互引导的前置：先冻结建造菜单元素标识，Phase 3 的高亮才有稳定目标。
推理强度建议：medium；视觉核对与移动端两档抽屉联动环节局部 high。

## 基线事实（2026-12-13 Sol 核验，动手前先复核）

- 当前测试基线：130/130（原有 105 + Phase 1 新增 17 + Phase 2 新增 8）。本阶段只增不减，完工后总数应 ≥130 且全绿。
- 分层规则（tools/check-production.mjs 的 LAYER_ALLOWED_TARGETS）：src/ui/* 只能导入 ui/content；src/app/* 只能导入 app/game/render/ui/core/content。违反会被 check:production 的「分层有向边界」挡下，不要改检查规则绕过。
- Phase 2 已落地：src/content/tutorial-chapters.js（12 章纯数据唯一事实源）、src/ui/tutorial.js（章节页）、overlays 中 data-tutorial-chapters-open 入口、tutorial.chaptersRead 持久化。本阶段不得破坏这些契约（tests/tutorial-ui-contract.test.js 与 tests/e2e/smoke.test.js 的 4 页签断言）。
- guardrails 基线文档 docs/PROJECT_STATE.md 与 docs/PR_CHECKLIST.md 已补齐；Phase 2 的 guardrails BLOCKED 是因为 --base-ref HEAD~1 当时比对到 Phase 1 提交而非未提交的 Phase 2 改动。本阶段提交后，用 HEAD~1 比对本阶段提交应能对齐；若仍报 task-path-violation，先核对 task-contract 路径与实际改动是否一致，不要改弱规则。

## Antigravity 提示词（整段发送）

你在 ~/Developer/Horrible-Drom-tutorial 工作区（feat/tutorial 分支）执行《熄灯之后》建造菜单翻新。唯一事实源是 docs/tutorial/BUILD_MENU_SPEC.md（已冻结：深度 B 中改 + 保留抽屉），审计标准是 docs/tutorial/AUDIT.md，仓库规则见根目录 AGENTS.md，提交前清单见 docs/PR_CHECKLIST.md。

先读真实源码再动手：src/ui/dock.js（建造抽屉全量，含 MOBILE_DOCK_TABS、getDockCatalog、getNeighborReactionSuggestions）、src/ui/kit.js（costHtml、disabledReasonForResource、reactionsForBuildingType）、src/ui/tutorial.js 与 src/ui/overlays.js（Phase 2 契约，不得破坏）、DESIGN.md（设计令牌）。数值与名称只从 src/content 读取，禁止在 UI 手写魔法数；遵守分层导入规则。

任务范围：
1. 条目卡片统一信息层级：图标、名称、关键数值、成本（梦能+试剂）、状态（可建/缺资源/冷却/已达上限）；缺资源明确标缺哪种、缺多少，复用 disabledReasonForResource。
2. 放置预览：显示射程/作用范围，并复用 getNeighborReactionSuggestions 显示相邻反应链提示；预览只读，不改变模拟。
3. 拆除返还：档案卡常显拆除入口与返还金额，返还数值从 src/content 既有规则读取。
4. 视觉沿用 DESIGN.md 令牌与 kit 组件，字号 ≥ 12px，支持 prefers-reduced-motion。
5. 移动端抽屉半开/全开两档，热区 ≥ 44px，半开不遮挡宿舍门区域；桌面与移动同一套标识。
6. 按 BUILD_MENU_SPEC.md 的元素标识契约提供稳定标识：data-build-dock、data-build-tab（tower/economy/buff/control/defense/blindbox）、data-build-item="<type>"、data-build-cost、data-build-state、data-build-preview、data-build-demolish，每个唯一。

禁止：改建造流程顺序、改平衡数值或 src/content 的既有数值、改模拟逻辑与存档格式、破坏 Phase 2 的教程章节契约、引入依赖、移动 release/v1.0 或重打 v1.0.0 标签、改弱或删减既有测试与检查规则。

完成标准：
- 先运行 npx agent-guardrails plan 登记计划；完工后 npm run check:all 真实通过（测试总数 ≥130），npx agent-guardrails check --base-ref HEAD~1 通过，更新 .agent-guardrails/evidence/current-task.md（写明命令与实际结果）。
- 新增 UI 契约测试：标识存在且唯一、六个分类与 MOBILE_DOCK_TABS 一致、缺资源文案与 disabledReasonForResource 一致、放置预览复用 getNeighborReactionSuggestions。
- 浏览器真机验收：桌面 1280×720 与移动 390×844 各截分类切换、缺资源状态、放置预览（射程+反应链）、拆除返还、抽屉半开/全开，0 控制台错误。
- 同步更新 docs/PROJECT_STATE.md 的当前状态。
- 汇报格式：改动文件清单、check:all 与 guardrails 的实际输出结论、测试总数变化、截图清单、git status --short 结果。不要声称未实际运行的通过。

## 审计（实现完成后，独立只读会话执行）

按 docs/tutorial/AUDIT.md 定级：功能回归（建不了、价格显示错、热区失效、预览与实际反应链不一致、标识缺失或重复、破坏 Phase 2 契约、check:all 未真过）记重大阻断；视觉分歧记非重大记录放行。审计报告交 Sol 抽查重大项。

## 提交检查点（审计无重大问题后执行）

git add src/ui/dock.js src/ui/kit.js styles tests docs/PROJECT_STATE.md .agent-guardrails
git status --short
git commit -m "feat(ui): 建造菜单翻新（中改+保留抽屉）与元素标识契约"
git push origin feat/tutorial

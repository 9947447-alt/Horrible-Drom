# 建造菜单翻新规格（冻结，2026-12-13 用户拍板）

拍板结果：深度 B 中改（视觉与信息层级全改 + 放置时射程/反应链预览 + 拆除返还常显，建造流程「选条目 → 放置」不变）；形态保留抽屉，移动端半开/全开两档。
硬约束：本翻新必须在教程 Phase 3（引导高亮）之前完成并冻结元素标识；翻新后变更下表标识须同步更新教程规格 TUTORIAL_SPEC.md。顺序：Phase 2 → 本翻新 → 移动端 bug 修复 → Phase 3。

## 现状事实（2026-12-13 读 src/ui/dock.js 核实）

- 建造抽屉实现于 src/ui/dock.js（约 1094 行），名称与数值全部从 src/content 读取，UI 不硬编码。
- 移动端分类标签 MOBILE_DOCK_TABS：tower（炮台）、economy（产能）、buff（增幅）、control（控场）、defense（护门）、blindbox（盲盒）。
- 条目目录 getDockCatalog()：酸系主炮（六阶段）、SPECIAL_TOWERS 特种炮台、12 种 DEVICES（按 DEVICE_SUBCATEGORY 分入产能/增幅/控场/护门）、盲盒；含 hotkey（1–9、0、B）。
- 已有 getNeighborReactionSuggestions(state, tile)：按相邻建筑与 REACTIONS 计算反应链建议（含 neutralization_barrier 的门距判定），放置预览应复用它，不得另写一套判定。
- 设计令牌见仓库 DESIGN.md（Citron Cadre：炭黑底 + 霓虹柠檬黄绿唯一强调色，字号下限 12px）。

## 翻新目标

1. 信息层级：条目卡片统一结构——图标、名称、关键数值（伤害/产出/效果）、成本（梦能+试剂）、状态（可建/缺资源/冷却/已达上限）。缺资源时明确标出缺哪种、缺多少（复用 kit.js 的 disabledReasonForResource 与 costHtml，不另造文案逻辑）。
2. 放置预览：选中条目进入放置时，在画布上显示射程/作用范围（炮台与有范围设备），并用 getNeighborReactionSuggestions 显示与当前悬停格相邻可触发的反应链；预览为只读呈现，不改变模拟结果。
3. 拆除返还：条目档案卡中常显拆除入口与返还金额（数值从 src/content 的既有返还规则读取，禁止在 UI 手写比例）。
4. 视觉：严格沿用 DESIGN.md 令牌，柠檬黄绿只用于可交互强调，语义色只用于游戏区分；卡片间距与圆角对齐现有 kit 组件，不新造体系；字号不低于 12px。
5. 移动端：抽屉半开/全开两档；条目点击热区 ≥ 44px；半开档不遮挡宿舍门区域（与小地图联动核对）；分类标签横滑时保持当前分类可见。

## 元素标识契约（教程 Phase 3 高亮依赖，冻结）

翻新实现须为下列元素提供稳定标识（已有则保留，无则新增 data 属性），且每个标识在页面中唯一：

| 标识 | 元素 |
|---|---|
| data-build-dock | 建造抽屉根容器 |
| data-build-tab="tower" / "economy" / "buff" / "control" / "defense" / "blindbox" | 六个分类标签（与 MOBILE_DOCK_TABS 的 id 一致） |
| data-build-item="<type>" | 每张条目卡片，type 与 getDockCatalog 的 type 一致（如 acid、dream_mine、盲盒 type） |
| data-build-cost | 卡片内成本区（梦能+试剂） |
| data-build-state | 卡片内状态区（可建/缺资源/冷却/上限） |
| data-build-preview | 放置预览层（射程+反应链提示） |
| data-build-demolish | 拆除入口（含返还金额文本） |

## 验收

- npm run check:all 真实通过；npx agent-guardrails check --base-ref HEAD~1 通过（docs/PROJECT_STATE.md 与 docs/PR_CHECKLIST.md 已补齐）；更新 .agent-guardrails/evidence/current-task.md。
- 新增 UI 契约测试：断言上表标识存在且唯一、六个分类标签与 MOBILE_DOCK_TABS 一致、缺资源状态文案与 disabledReasonForResource 一致、放置预览复用 getNeighborReactionSuggestions（静态守卫或行为断言）。
- 桌面 1280×720 与移动 390×844 两档截图核对：分类切换、缺资源状态、放置预览（射程+反应链）、拆除返还、抽屉半开/全开各一张。
- 本地独立只读审计按 docs/tutorial/AUDIT.md 定级：功能回归（建不了、价格显示错、热区失效、预览与实际反应链不一致、标识缺失或重复）记重大阻断；视觉分歧记非重大记录放行。
- 不改动：建造流程顺序、平衡数值、src/content、模拟逻辑、存档格式、release/v1.0 与 v1.0.0 标签。

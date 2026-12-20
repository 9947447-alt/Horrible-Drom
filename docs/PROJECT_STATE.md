# PROJECT_STATE

## 项目

- 《熄灯之后：反应 / Horrible Dorm: Reaction》：零依赖浏览器端化学幻想宿舍生存塔防。
- 本地版本：v8.0.0，原生 JS ES Modules，零第三方依赖。
- 仓库：~/Developer/Horrible-Drom-v3-p2；教程开发在独立 Worktree ~/Developer/Horrible-Drom-tutorial（feat/tutorial 分支）。

## 门禁

- npm run check:all 必须真实通过；禁止靠改弱测试或跳过检查过关。
- 每阶段运行 npx agent-guardrails plan 登记计划、npx agent-guardrails check --base-ref HEAD~1 检查，并更新 .agent-guardrails/evidence/current-task.md。
- 禁止移动 release/v1.0 或重打 v1.0.0 标签。

## 当前状态（2026-12-13）

- 新手教程 Phase 1（数据模型/状态机/存档迁移+测试）与 Phase 2（12 章图鉴教程页+已读持久化，合入 `ablation/cond-c` 三系主炮对齐后基线 141/141）均已完成并推送。
- Phase 7 建造菜单翻新（中改+保留抽屉、6 分类统一、卡片信息层级与缺资源明细、放置预览射程+邻格反应链、档案卡拆除返还常显、移动端半开/全开两档及唯一 `data-build-*` 元素标识契约）已完成代码实现、契约测试与独立审计（`npm run check:all` 146/146 全绿，较基线 +5；按 `AUDIT.md` 审计无重大问题放行）。
- Phase 8 移动端 bug 收集与修复、Phase 7 移动相关 3 项非重大欠账清理（`data-state-code` 初始模板、`getPlacementPreviewInfo` 的 `tile=null` 冗余回退、桌面右栏底距避让）及 390×844 全流程 / 844×390 横竖屏切换 / 1280×720 桌面复测真机截图验收已完成：修复档案卡与放置提示条左移出屏、档案卡隐藏返还/升级费用、半开抽屉分类栏压缩与底边裁切、全站触控热区 <44px、反应芯片 10px 字号、桌面建造坞系列卡缺名截断等 9 项问题；`src/render/` 低优画布标签重叠与小地图编号拥挤记入 `.agent-guardrails/evidence/current-task.md` 遗留清单。
- 新手教程 Phase 3（交互式引导实战：9 步数值注入任务链、`src/tutorial/triggers.js` 只读触发桥接、`src/ui/tutorial.js` 高亮遮罩与防遮挡气泡、`TUTORIAL_RUN_CONFIG` 固定种子低压力教程局与战绩/成就隔离、主菜单续播/设置重玩/跳过进正常局、桌面 1280×720 与移动 390×844 双视口全链路 E2E 及 22 张截图存档）已完成实现与复核（`npm run check:all` 157/157、E2E 冒烟 9/9、Phase 3 双视口 E2E 2/2）。
- 新手教程 Phase 4（局内上下文提示 L3：6 条数值注入触发提示、1→6 优先级排队与 5 秒自动消散、手动关闭即写入 `tutorial.hints` 跨局持久化、教程局完全屏蔽、防遮挡桌面/移动非阻塞气泡与降动效支持、`tests/tutorial-phase4.test.js` 11 条单测及双视口 E2E 12 张截图验收）已完成实现与复测（`npm run check:all` 168/168、E2E 冒烟 9/9、Phase 3 E2E 2/2、Phase 4 双视口 E2E 2/2）。
- 新手教程 Phase 5（遗留清理与全路径回归：清理 Phase 3 遗留 5 项、Phase 8 渲染遗留 2 项低风险纯呈现层修复、Phase 4 遗留 3 项，新增 `tests/tutorial-phase5.test.js` 7 条单测与 `tests/e2e/tutorial-phase5.test.js` 完整走完/跳过/重玩/中途继续/12 章图鉴/6 条上下文提示双视口全路径回归及 20 张截图验收）已完成实现与全量复测（`npm run check:all` 175/175、E2E 冒烟 9/9、Phase 3 E2E 2/2、Phase 4 E2E 2/2、Phase 5 E2E 2/2）。
- v7.1.0（碱金属主炮上线与标本虫调优）：新增第四条 6 阶段主炮系列 `alkali`（锂→钠→钾→铷→铯→钫，投掷→自动喷水→0.5s 延迟全额范围引爆，对召唤物 2×/2.2× 伤害）与第 11 条反应链 `water_detonation`（「遇水爆燃」，`alkali` + `neutralizer`），并将甲醛标本虫伤害系数由 `0.38×`（基础 `7.5`）温和下调至 `0.28×`（基础 `6.0`），同步接入建造栏、档案卡、AI 室友策略与双阶段炸弹/水柱 Canvas 渲染。
- 顺序：Phase 2 → 建造菜单翻新 → 移动端 bug → Phase 3 → Phase 4/5 → Pages + Release → 在线化 → App Store。

## 更新规则

- 每阶段提交时同步更新本文件的「当前状态」一节；只写已验证事实，未验证项明确标注未验证。

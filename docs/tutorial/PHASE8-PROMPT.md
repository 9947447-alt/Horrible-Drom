# Phase 8 提示词：移动端 bug 收集与修复

启用时机：Phase 7 建造菜单翻新已过审（独立审计 PASS、guardrails 80/100、146/146 全绿）。本阶段是 Phase 3 交互引导的前置：先把移动端修稳，高亮与气泡才不会踩在坏布局上。
推理强度建议：medium；bug 复现定位环节局部 high。

## 背景与欠账

- Phase 7 的浏览器真机截图验收按用户指示跳过，本阶段必须补上，且范围扩大为全流程移动验收。
- Phase 7 审计记录的 5 项非重大项中，与移动端相关的在本阶段顺手清理：移动卡片初始模板未写 data-state-code、arm 模式下 getPlacementPreviewInfo 的 hoverTile 冗余回退、styles/hud.css 右栏默认底距。

## Antigravity 提示词（整段发送）

你在 ~/Developer/Horrible-Drom-tutorial 工作区（feat/tutorial 分支）执行《熄灯之后》移动端 bug 收集与修复。审计标准见 docs/tutorial/AUDIT.md，仓库规则见根目录 AGENTS.md，提交前清单见 docs/PR_CHECKLIST.md。

第一步只收集不修：启动本地服务，用移动竖屏视口（390×844）完整走一遍主流程并逐项记录 bug：开始界面与选局、入住、建造抽屉（半开/全开、六分类横滑、放置预览、拆除返还）、档案卡、帮助与图鉴（含 Phase 2 教程章节页）、暂停与结算、竖屏横屏切换。每条 bug 记录：复现步骤、期望与实际、截图、严重度（阻断游玩/影响操作/仅视觉）。同时复测桌面 1280×720 同一流程，确认桌面无回归。

第二步按严重度从高到低修复：先阻断与影响操作的，再视觉类。修复只动 src/ui/ 与 styles/（及必要测试），不改 src/game/、src/content/ 数值、模拟逻辑与存档格式；遵守分层导入规则与 Phase 2、Phase 7 的既有契约（data-tutorial-chapters-open、data-build-* 标识、4 页签断言）；字号 ≥12px、热区 ≥44px、降动效支持保持。Phase 7 审计的移动相关非重大项一并清理并在证据中标注。

完成标准：
- 先运行 npx agent-guardrails plan 登记计划；完工后 npm run check:all 真实通过（测试总数 ≥146），guardrails check 通过，更新 .agent-guardrails/evidence/current-task.md。
- 每条已修 bug 有对应回归测试或明确的真机复测记录；未修的低优先 bug 列入证据文件的遗留清单，不许默默丢弃。
- 浏览器真机验收：390×844 全流程截图（含抽屉两档、教程章节页、结算），1280×720 关键页截图，0 控制台错误。
- 同步更新 docs/PROJECT_STATE.md。
- 汇报格式：bug 清单（含严重度与修复状态）、改动文件、check:all 与 guardrails 实际结论、测试总数变化、截图清单、git status --short。

## 审计（独立只读会话）

按 AUDIT.md 定级：仍有阻断游玩的 bug 未修、修复引入桌面回归、破坏 Phase 2/7 契约、check:all 未真过记重大；纯视觉瑕疵记非重大记录放行。报告交 Sol 抽查。

## 提交检查点（审计无重大问题后执行）

git add -A
git status --short
git commit -m "fix(mobile): 移动端 bug 修复与全流程真机验收"
git push origin feat/tutorial

# Phase 3 提示词（定版）：交互式引导实战

状态：2026-12-13 定版，Phase 8 过审后同步。推理强度建议：high（状态机接入、事件映射、多视口高亮定位）；纯文案与样式微调处可降 medium。

## 基线事实（开跑前先复核，写进证据文件）

- Phase 7 建造菜单翻新与 Phase 8 移动端修复均已过独立审计：`npm run check:all` 151/151 全绿、E2E smoke 9/9、既有测试零删减；Phase 8 已补齐 390×844 全流程真机验收（26 张截图、0 控制台错误）。
- 建造菜单 7 类元素标识已冻结且全局唯一、桌面与移动动态切换：`data-build-dock`、`data-build-tab`（tower/economy/buff/control/defense/blindbox）、`data-build-item`、`data-build-cost`、`data-build-state`、`data-build-preview`、`data-build-demolish`。契约以 `docs/tutorial/BUILD_MENU_SPEC.md` 为唯一事实源（Sol 已于同步时逐项核对一致）。
- Phase 8 已修复两个与本阶段直接相关的阻断 bug：移动端档案卡左移溢出、移动端拆除返还金额不显示；移动端全站热区 ≥44px、字号 ≥12px。高亮定位仍须在双视口真机复核。
- Phase 7 已把邻接反应链判定半径与模拟层对齐：放置预览显示的反应链与实际触发一致，任务链第 6 步可以放心让玩家「按预览建」。
- Phase 2 图鉴 12 章数值全部从 `src/content` 注入且有逐项断言；本阶段气泡文案必须走同一注入路径，禁止硬编码数值。
- 开跑第一步：先跑一遍 `npm run check:all` 并记录基线测试数（应 ≥151），确认标识契约测试仍绿；若标识漂移，先停下报告，不许自行改契约。

## 目标

新手第一次进游戏时，用一局固定种子的脚本局边玩边学：任务链逐步解锁操作，高亮气泡指向当前要点的元素，玩家做对一步才推进下一步；可跳过、可重玩；教程层只读观察，不改变正常对局模拟结果。

## 任务链与高亮落点（数值全部从 src/content 注入）

1. 入住：倒计时内进入空宿舍（对应图鉴第 2 章）。高亮落在画布宿舍区域，用区域遮罩，不依赖建造标识。
2. 建床产梦能：`data-build-dock` 打开抽屉 → `data-build-tab` 切到床所在分类（以 getDockCatalog 归类为准）→ `data-build-item` 选床 → `data-build-cost` 读梦能成本，建 1 级床后观察梦能增长（第 3 章）。
3. 建第一座炮台：`data-build-tab="tower"` → `data-build-item` 选硅酸炮台 → `data-build-preview` 看射程预览，气泡讲弱点与抗性读法（第 5、9 章）。
4. 升床与门槛：攒梦能升床，第一次被门槛拦下时高亮 `data-build-state` 的不可建状态与 `data-build-cost` 的缺口数字，讲清门等级要求（第 3、4 章）。
5. 补门：`data-build-item` 升气密门，讲门血与挠门压力（第 4 章）。
6. 反应链：按 `data-build-preview` 的相邻反应链预览，在相邻格建配链设备触发第一条反应链（第 7 章）。预览与模拟已对齐，做对判定以模拟事件为准，不以预览为准。
7. 盲盒与拆除：`data-build-tab="blindbox"` 开一次，讲开出不好的设施可以拆；高亮 `data-build-demolish` 的返还金额常显（第 8 章）。
8. 梦魇回巢：观察梦魇低血回巢回血，讲硫酸压回血（第 5、9 章）。高亮落在画布梦魇与巢穴区域。
9. 次魇预告与收尾：次魇出现前提示补火力；脚本局结束结算，引导去图鉴查细节或直接开正式局（第 11、12 章）。

## 实现要点

- 先读真实源码与契约再动手：`src/tutorial/state.js`（Phase 1 状态机）、`src/ui/tutorial.js`（Phase 2 图鉴页）、`src/ui/dock.js` 现行结构与标识契约测试。禁止绕过状态机自建推进逻辑；乱序与重复事件沿用状态机的安全忽略语义。
- 新建 `src/tutorial/triggers.js`：把游戏事件与只读状态映射为状态机推进信号；映射表逐项对应任务链 9 步，每步写明触发事件与乱序防护。
- `src/ui/tutorial.js` 增加引导层：高亮遮罩（目标用上表标识定位；移动端抽屉半开/全开两种状态都要能定位，定位失败时降级为指向抽屉整体并记录日志，不许静默卡死）、气泡文案（每步 ≤3 句，数值注入）、任务链进度条、跳过与重玩入口。
- 教程局参数：固定种子、简单难度倍率起步、梦魇压力降低；教程局不计入战绩与成就；中途退出保存进度（storage 的 tutorial.guide），重进可继续。
- 全部文案中文、无 Emoji、字号 ≥12px；高亮与气泡不得遮挡当前任务目标本身；`prefers-reduced-motion` 下关闭高亮动画。
- guardrails 按 Phase 7 的正确用法运行：提交后比对，base-ref 指向本阶段开始前的基线提交并把该提交哈希写进证据文件；不许再用错位的 `HEAD~1` 比对制造假 BLOCKED。

## 验收

- `npm run check:all` 与 guardrails check 真实通过，测试总数 ≥151 且既有测试零删减；证据文件更新。
- 新增测试：triggers 映射覆盖任务链每一步的推进与乱序防护；教程局种子固定时模拟结果确定性断言；教程层开启/关闭时正常对局模拟结果一致（只读性断言）；9 步高亮目标标识存在且唯一。
- E2E 走通：桌面 1280×720 与移动 390×844 各完整走一遍任务链（含跳过、重玩、中途退出再继续），截图存档。双视口截图是硬门槛，不许跳过。
- 独立只读审计按 AUDIT.md：流程走不通、高亮错位到不可点元素、教程层改变模拟结果、数值漂移、标识契约被破坏记重大；文案语气与视觉细节记非重大。

## 交给 Antigravity 的一句话

请阅读 docs/tutorial/PHASE3-PROMPT.md 并按其中整段执行；元素标识契约以 docs/tutorial/BUILD_MENU_SPEC.md 为唯一事实源，审计标准见 docs/tutorial/AUDIT.md；开跑先复核基线（check:all 计数与标识契约测试）并写入证据文件。

## 提交检查点（审计无重大问题后执行）

git status
git add -A
git commit -m "feat(tutorial): phase 3 guided playthrough"
git push origin feat/tutorial

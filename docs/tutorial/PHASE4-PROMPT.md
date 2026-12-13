# Phase 4 提示词：局内上下文提示与存档进度

启用时机：Phase 3 交互引导已过审并推送（feat/tutorial 提交 3894f04，157/157）。推理强度建议：medium；触发条件与防重复逻辑环节局部 high。

## 基线事实（开跑前先复核，写进证据文件）

- Phase 3 已落地：src/tutorial/triggers.js 只读映射、9 步任务链、教程局参数 TUTORIAL_RUN_CONFIG（固定种子 20261213）、教程结算隔离 records 与成就。check:all 157/157、E2E smoke 9/9、tutorial-phase3 E2E 2/2。
- Phase 1 存档结构已含 tutorial.hints 字段与迁移；Phase 2 已用 tutorial.chaptersRead；Phase 3 已用 tutorial.guide。本阶段只扩展 hints 的读写，不改存档版本结构之外的字段。
- 5 项 Phase 3 非重大遗留记录在案，属 Phase 5 清理范围，本阶段不顺手改（除非与提示触发直接冲突，冲突时先报告）。

## Antigravity 提示词（整段发送）

你在 ~/Developer/Horrible-Drom-tutorial 工作区（feat/tutorial 分支）执行《熄灯之后》Phase 4：局内上下文提示。规格以 docs/tutorial/TUTORIAL_SPEC.md 的 L3 层为准，审计标准见 docs/tutorial/AUDIT.md，仓库规则见根目录 AGENTS.md，提交前清单见 docs/PR_CHECKLIST.md。

先读真实源码：src/tutorial/state.js 与 triggers.js（复用只读事件映射，不另建一套监听）、src/core/storage.js（hints 字段现状）、src/ui/tutorial.js（提示呈现复用引导层气泡样式）、src/content 全部数值来源。

任务：实现首批 6 条上下文提示，每条只在对应情境首次发生时出现一次，出现后写入 tutorial.hints 持久化，跨局不再重复；教程局内不触发（任务链已覆盖）；提示可关闭，关闭即记为已读。
1. 门首次受击：提示补门与护门设备，数值从 src/content 注入。
2. 试剂不足导致关键建造被拦：提示试剂来源与产能设备，缺口数字走既有 disabledReasonForResource。
3. 梦魇首次回巢：提示硫酸压回血与追击窗口。
4. 升床被门槛拦下：提示门等级要求与升级顺序。
5. 首次开盲盒：提示开出不好的设施可拆除返还，返还金额从既有规则注入。
6. 次魇出现前 30 秒：提示补火力与护门，倒计时数值从难度配置注入。

实现要点：触发判定全部走 triggers 的只读映射扩展；提示层只读观察，不改变模拟；同一时刻最多一条提示，冲突时按上表顺序排队；提示出现不暂停游戏、不遮挡建造抽屉与档案卡关键区域；移动端 390×844 下气泡不溢出、热区 ≥44px、字号 ≥12px、降动效兼容；文案中文无 Emoji，每条 ≤2 句且数值注入，禁止手写魔法数。

完成标准：
- 先运行 npx agent-guardrails plan 登记计划；完工后 npm run check:all 真实通过（测试总数 ≥157，既有零删减），guardrails 提交后比对通过（base-ref 指向基线提交并记录哈希），更新证据文件。
- 新增测试：6 条触发条件逐条覆盖（触发/不触发/已读不重复/教程局不触发）、hints 持久化读写与旧存档兼容、提示层开启关闭时模拟结果一致（只读性断言）。
- 浏览器真机验收：桌面 1280×720 与移动 390×844 各触发至少 3 条提示截图（含关闭与跨局不重复），0 控制台错误。
- 同步更新 docs/PROJECT_STATE.md。汇报格式：改动文件、6 条触发的测试覆盖表、check:all 与 guardrails 实际结论、测试总数变化、截图清单、git status --short。

## 审计（独立只读会话）

按 AUDIT.md 定级：提示重复刷屏、触发条件误判（该弹不弹/不该弹乱弹）、hints 持久化破坏旧存档、提示层改变模拟、数值漂移、check:all 未真过记重大；文案语气记非重大。报告交 Sol 抽查。

## 提交检查点（审计无重大问题后执行）

git status
git add -A
git commit -m "feat(tutorial): phase 4 contextual hints"
git push origin feat/tutorial

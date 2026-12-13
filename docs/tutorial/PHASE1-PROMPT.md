# Phase 1：工作区设定 + Antigravity 提示词

## 一、工作区设定（用户在 Mac 终端执行一次）

在主仓库创建独立 Worktree 与分支，并放入冻结规格：

```bash
cd ~/Developer/Horrible-Drom-v3-p2
git status --short
git worktree add ../Horrible-Drom-tutorial -b feat/tutorial
cd ../Horrible-Drom-tutorial
mkdir -p docs/tutorial
cp ~/Downloads/01-TUTORIAL_SPEC.md docs/tutorial/TUTORIAL_SPEC.md
npm run check:all
```

说明：
- git status --short 先确认主仓库没有未提交改动会被带进新分支基线；有改动先处理再建 Worktree。
- 01-TUTORIAL_SPEC.md 需先从聊天附件下载到 ~/Downloads（或改成实际下载路径）。
- npm run check:all 在新 Worktree 先跑一遍基线，确认起点是绿的。

## 二、Antigravity 提示词（整段复制）

```text
你正在 Horrible-Drom-tutorial 这个 Git Worktree 中工作，为《熄灯之后：反应》实现新手教程的 Phase 1。先完整阅读以下文件再动手：AGENTS.md、docs/tutorial/TUTORIAL_SPEC.md、src/content/config.js、src/core/storage.js、src/game/state.js、src/game/index.js、tests/storage-preview.test.js。

本阶段只做三件事，严格按 TUTORIAL_SPEC.md §1、§2、§3、§5、§7 执行：
1. 新建 src/tutorial/steps.js：教程步骤与章节的纯数据定义。先只落地数据结构与第一章「目标与胜负、入住阶段、经济双资源」的步骤数据（后续章节 Phase 2/3 再补），数值一律从 src/content 导出注入，禁止手写魔法数。
2. 新建 src/tutorial/state.js：教程状态机（not-started/in-progress/completed/skipped、当前步骤推进、跳过、重玩重置、manual 步骤等待确认、事件乱序不崩）。纯逻辑，不 import DOM、不写游戏状态。
3. 扩展 src/core/storage.js：按规格 §5 增加 tutorial 存档字段与旧存档默认值迁移，保持 loadSave/saveSave 既有签名兼容。

同时新建测试：tests/tutorial-state.test.js、tests/tutorial-content.test.js、tests/storage-tutorial.test.js，覆盖规格 §7 列出的全部断言。

硬性约束：
- 不改任何游戏平衡数值、不改梦魇/舍友 AI、不引入第三方依赖、不改既有测试与检查规则。
- 不碰 UI 层（src/ui/*、styles/*）与渲染层，本阶段零 UI 改动。
- 保持改动小且可审查；先运行 npx agent-guardrails plan 按其要求登记计划。
- 完成后真实运行 npm run check:all 与 npx agent-guardrails check --base-ref HEAD~1，更新 .agent-guardrails/evidence/current-task.md 记录真实结果；禁止通过改弱测试或检查制造通过。
- 汇报时列出：改动文件清单、每个测试文件的断言要点、check:all 的真实输出结论、遗留问题。
```

推理强度建议：high。本阶段是数据模型与状态机定型，错误会传导到后续所有阶段，值得用高推理换一次到位；不需要 xhigh（范围已由规格冻结）。

## 三、Phase 1 提交检查点（审计通过后，用户在 Worktree 终端执行）

```bash
cd ~/Developer/Horrible-Drom-tutorial
git status --short
git diff --stat
npm run check:all
git add docs/tutorial/TUTORIAL_SPEC.md src/tutorial/steps.js src/tutorial/state.js src/core/storage.js tests/tutorial-state.test.js tests/tutorial-content.test.js tests/storage-tutorial.test.js .agent-guardrails/evidence/current-task.md
git commit -m "feat(tutorial): phase 1 data model, state machine and save migration"
git log --oneline -3
```

审计流程：实现完成后，按 docs/tutorial/AUDIT.md §2 的提示词开独立只读审计会话。无重大问题即放行：直接执行上面的提交并进入 Phase 2，审计报告发给 Sol 备案（Sol 只抽查重大项判定）。有重大问题则修复后只重审修复项。非重大问题记录放行，不阻断。

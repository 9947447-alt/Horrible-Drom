# Phase 2：图鉴教程章节页（Phase 1 审计通过后启用）

前置：Phase 1 已审计通过并提交；Worktree 在 feat/tutorial 分支、check:all 为绿。

## Antigravity 提示词（整段复制）

```text
你正在 Horrible-Drom-tutorial 这个 Git Worktree 中工作，为《熄灯之后：反应》实现新手教程的 Phase 2：图鉴教程章节页。先完整阅读：AGENTS.md、docs/tutorial/TUTORIAL_SPEC.md、src/tutorial/steps.js、src/tutorial/state.js、src/ui/overlays.js、src/ui/index.js、styles/main.css，以及 src/content/ 下全部内容文件（config.js、towers.js、nightmares.js、rooms.js、reactions.js）。

本阶段只做三件事：
1. 在 src/tutorial/steps.js 中补全全部 12 章的章节数据（大纲见 TUTORIAL_SPEC 与项目计划）：目标与胜负、入住阶段、经济双资源、门系统、炮台系统、设备系统、反应链、盲盒与拆除、梦魇机制、舍友系统、难度差异、实战流程。每章段落中的数值必须从 src/content 导出注入，禁止手写魔法数；设备与反应链条目以源码实际条目为准逐个覆盖，不得臆造不存在的设备或反应。
2. 新建 src/ui/tutorial.js：图鉴章节页的 DOM 呈现（章节列表、段落渲染、数值注入显示、已读标记）。复用 overlays.js 的既有浮层模式与 styles 的既有设计令牌，不新造一套视觉体系；字号遵守仓库既有下限（CSS font-size >= 12px）。
3. 把章节页接入既有「帮助与图鉴」入口；章节已读状态写入存档 tutorial.chaptersRead（走 storage 既有 loadSave/saveSave）。

同时扩展测试：tests/tutorial-content.test.js 增加断言——12 章齐全、每章数值注入与 content 一致、设备/反应条目与源码条目一一对应无遗漏无臆造；新增 tests/tutorial-ui-contract.test.js 做静态契约检查（入口存在、章节页渲染函数导出、已读写入路径存在）。

硬性约束：
- 不改游戏平衡数值与 AI 行为；不引入第三方依赖；不改既有测试与检查规则。
- 不实现引导式实战与局内提示（那是 Phase 3/4），本阶段只有图鉴页与数据补全。
- 先运行 npx agent-guardrails plan 登记计划；完成后真实运行 npm run check:all 与 npx agent-guardrails check --base-ref HEAD~1，更新 .agent-guardrails/evidence/current-task.md。
- 汇报时列出：改动文件清单、12 章各自覆盖的源码条目清单、check:all 真实结论、桌面与移动竖屏各一张图鉴页截图。
```

推理强度建议：medium。内容量大但模式已被 Phase 1 与既有 overlays 冻结，主要是忠实转写与覆盖完整性，medium 兼顾成本与速度；若设备/反应条目核对出现歧义，局部升 high 复核。

## Phase 2 提交检查点（审计通过后执行）

```bash
cd ~/Developer/Horrible-Drom-tutorial
git status --short
git diff --stat
npm run check:all
git add src/tutorial/steps.js src/ui/tutorial.js src/ui/overlays.js src/ui/index.js styles/main.css tests/tutorial-content.test.js tests/tutorial-ui-contract.test.js .agent-guardrails/evidence/current-task.md
git commit -m "feat(tutorial): phase 2 codex chapters page"
git log --oneline -3
```

注意：git add 的文件清单以实际改动为准，提交前用 git status --short 核对，缺文件或多文件都先停下来问 Sol。

# Phase 5 提示词：遗留清理与全路径回归

启用时机：Phase 4 局内提示已过独立审计并推送（feat/tutorial 提交 31ef723，check:all 168/168）。推理强度建议：medium；中途继续状态恢复与渲染风险评估环节局部 high。

## 基线事实（开跑前先复核，写进证据文件）

- Phase 4 已落地：6 条上下文提示（数值注入、1→6 优先级排队、5 秒自动消散、关闭即写入 tutorial.hints 跨局持久化、教程局屏蔽）、tests/tutorial-phase4.test.js 11 条单测、双视口 E2E 2/2。基线提交哈希 31ef7231c13bace1ca0211d3e5c59ad70a6fa21b，开跑前 check:all 应为 168/168。
- 本阶段是教程线的收尾回归：只清理下列已记录在案的非重大遗留并做全路径回归，不新增功能、不改数值、不改存档结构。行号为各阶段审计当时位置，开跑时按语义重新定位，以真实源码为准。

## 清理清单（逐项处理，证据中逐项给出处置结论）

Phase 3 遗留 5 项：
1. src/ui/overlays.js 教程结算页点「开启正式守夜」打开难度弹窗时默认高亮 easy，未保留玩家进教程前菜单所选难度。修复：难度弹窗打开时高亮玩家此前选择（无记录时才用默认），补单测或 E2E 断言。
2. src/ui/index.js 极端边界：guide 进行中且人工清除 hd-tutorial-seen-v1 后直接开经典局仍会触发旧版教程弹窗。修复：补齐判定使教程进行中状态下不弹旧面板；不得破坏「未看过教程直接进正式局」的既有冒烟路径，补回归断言。
3. src/tutorial/triggers.js 纯无控制器调用下 observeState 产能兜底仅检测 dream_mine 与 analyzer 增量，未覆盖 atm。修复：兜底检测覆盖全部产能来源（含 atm），真实 UI 路径行为不变，补单测。
4. 第 9 步点「完成引导」立即结算时，底部成功 Toast 在自动消散前轻微压在结算按钮上沿。修复：仅在 src/ui 与 styles 范围内做层级或位置避让，E2E 截图验证 Toast 不遮挡结算按钮可点区域。
5. Phase 8 渲染遗留（与下条同源）：小地图编号拥挤、室内设施标签轻微重叠。处置见「渲染遗留处置规则」。

Phase 8 渲染遗留 2 项：小地图编号拥挤、室内设施标签轻微重叠（原记录在 src/render 低优视觉问题）。

Phase 4 遗留 3 项（Phase 4 审计明确留待本阶段）：
1. src/ui/inspector.js 档案卡点击 aria-disabled 的升级或进阶按钮时只 notify 并返回，未回调 onBuildBlocked，导致该入口无法触发对应上下文提示。修复：接通 onBuildBlocked 回调，与建造坞等入口一致，补单测或 E2E 断言。
2. src/tutorial/steps.js 的 hint.door.firstHit 文案含桌面快捷键措辞「按 R 可手动补门」，移动端无物理 R 键。修复：文案按输入方式区分或改为中性表述（点门或补门按钮），数值注入保持不变，双视口验证。
3. Phase 4 双视口 E2E 仅真机覆盖 4/6 条提示，hint.nightmare.retreat 与 hint.blindbox.firstOpen 仅有单元测试。修复：补双视口 E2E 覆盖这两条的完整触发路径，截图存档。

## 渲染遗留处置规则（硬规则）

- 先在证据文件中逐项评估：问题成因、拟改文件与范围、是否触及 src/render、render selfcheck 与性能影响、回滚难度。
- 能在 src/ui 与 styles 范围内修的直接修。需改 src/render 的：仅当改动属于纯呈现层（标签布局、避让、字号或间距），且不改变模拟、数值与绘制顺序语义时，才可按低风险修复，并须有 selfcheck 与双视口截图证据；否则记为高风险保留，在证据与 PROJECT_STATE 中写明保留理由与后续建议，不得擅自大改。
- 未写评估就改 src/render，或高风险项无保留记录，审计记重大。

## 全路径回归（本阶段核心验收）

逐条走通并留证据，桌面 1280×720 与移动 390×844 双视口：
1. 完整走完：主菜单进入引导，9 步任务链逐步完成至结算，教程局战绩与成就隔离仍成立（records 不增加），结算后开启正式守夜的难度选择保留（对应清理项 Phase3-1）。
2. 中途跳过：引导进行中跳过，进入正常局不弹旧版教程面板，guide 状态 skipped 持久化，重进游戏不强弹引导。
3. 重玩：从既有重玩入口重新进入引导，9 步从头开始，固定种子脚本局参数不变，已读 hints 不因重玩重复刷屏（以 TUTORIAL_SPEC 为准核对）。
4. 中途继续：引导进行中退出或刷新页面后继续，恢复到当前步，已完成步骤不重做，已读 hints 不重复触发。
5. 图鉴回归：12 章章节页可达，已读持久化正常。
6. 提示回归：6 条提示触发、不触发、已读不重复、教程局屏蔽四类断言全过，含本阶段补齐的 2 条 E2E 与 inspector 入口触发。

## Antigravity 提示词（整段发送）

你在 ~/Developer/Horrible-Drom-tutorial 工作区（feat/tutorial 分支）执行《熄灯之后》Phase 5：遗留清理与全路径回归。规格以 docs/tutorial/TUTORIAL_SPEC.md 为准，审计标准见 docs/tutorial/AUDIT.md，仓库规则见根目录 AGENTS.md，提交前清单见 docs/PR_CHECKLIST.md，清理清单与处置规则见 docs/tutorial/PHASE5-PROMPT.md。

先读真实源码再动手：按清理清单逐项定位对应文件与当前实现，核对 src/tutorial/state.js 与 triggers.js、src/ui/tutorial.js、src/ui/index.js、src/ui/overlays.js、src/ui/inspector.js 与 src/core/storage.js 的现状。先运行 npx agent-guardrails plan 登记计划，并在证据文件中记录开跑前基线（提交哈希与 check:all 结果）。

任务：逐项处置清理清单（Phase 3 五项、Phase 8 渲染两项、Phase 4 三项），渲染项严格执行处置规则；完成跳过、重玩、中途继续、完整走完四条路径及图鉴与提示的双视口全流程回归。新增 tests/e2e/tutorial-phase5.test.js 覆盖四条路径与本阶段修复项，截图存入 shots/phase5/（桌面与移动各一组，覆盖跳过、重玩、中途继续、结算、补齐的两条提示与 Toast 避让）。复跑既有 E2E：smoke、tutorial-phase3、tutorial-phase4 全部通过。

约束：不改 src/game 模拟与数值、不改 DIFFICULTIES、不改存档版本结构、不破坏 7 类 data-build 标识契约与既有 168 条测试（零删减、零改弱）；教程与提示层保持只读观察，只读性断言不得删除；零新增依赖；文案中文无 Emoji，数值一律注入禁止手写魔法数；禁止移动 release/v1.0 或重打 v1.0.0 标签。

完成标准：
- npm run check:all 真实通过（测试总数不低于 168，既有零删减）；guardrails 检查通过，base-ref 指向基线提交 31ef723 并记录哈希。
- 双视口 E2E：phase5 新增用例全过，既有 smoke 9/9、phase3 2/2、phase4 2/2 复跑全过，0 控制台错误，移动热区不小于 44px、字号不小于 12px、降动效兼容。
- 证据文件逐项给出清理清单处置结论（已修或保留及理由）、渲染风险评估、四条路径回归结果、测试总数变化、截图清单；同步更新 docs/PROJECT_STATE.md。
- 汇报格式：改动文件、清理清单处置表、四条路径回归表、check:all 与 guardrails 实际结论、截图清单、git status --short。

## 审计（独立子代理只读审计）

实现完成后开独立只读子代理按 AUDIT.md 审计，禁止实现会话自审。记重大：任一回归路径走不通、存档或已读状态被破坏、教程或提示层改变模拟、数值漂移、标识契约被破坏、check:all 未真过或靠改弱测试过关、渲染项未评估擅自改 src/render 或高风险保留无记录。记非重大：纯视觉微调分歧、文案语气。审计有重大先修复后重审修复项，无重大才进入提交。

## 提交检查点（审计无重大问题后执行）

git status
git add -A
git commit -m "feat(tutorial): phase 5 regression and cleanup"
git push origin feat/tutorial

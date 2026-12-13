# Current Task Evidence

- Task: Phase 5 遗留清理与全路径回归
- Spec: `docs/tutorial/PHASE5-PROMPT.md`、`docs/tutorial/TUTORIAL_SPEC.md`、`docs/tutorial/AUDIT.md`、`docs/PR_CHECKLIST.md`、`AGENTS.md`

## 开跑前基线复核

- 基线提交哈希（`git rev-parse HEAD`）：`31ef7231c13bace1ca0211d3e5c59ad70a6fa21b`（`31ef723`）
- 开跑前 `npm run check:all`：PASS（exit 0，`check` + `check:production` 9/9 + `render selfcheck` 180705 + `test:unit` **`168 / 168` 通过**，0 失败，0 跳过）

## 清理清单逐项处置结论（共 10 项）

| 来源与编号 | 原问题 | 处置方式 | 修改文件 | 验证证据 |
|---|---|---|---|---|
| Phase 3-1 | 教程结算点「开启正式守夜」打开难度弹窗时默认高亮 `easy`，未保留玩家进教程前菜单所选难度 | **已修复**：`controller.js` 向 `createUI` 透传 `getPreferredDifficulty`，`ui/index.js` 跟踪最近非教程难度并传给 `overlayContext`，`overlays.js` `renderDifficulty` 在 `mode === 'tutorial'` 时优先高亮 `preferredDifficulty`（无记录默认 `normal`） | `src/app/controller.js`、`src/ui/index.js`、`src/ui/overlays.js` | `tests/tutorial-phase5.test.js`（Phase 3-1 用例）+ 双视口 E2E `02-difficulty-preserved.png` |
| Phase 3-2 | `guide` 进行中且人工清除 `hd-tutorial-seen-v1` 后开经典局仍弹旧版教程弹窗 | **已修复**：`ui/index.js` `guideStatus` 读取优先采纳 `getGuideSnapshot()?.status`，并在 `guideStatus === 'in-progress'` 时同步抑制旧五页弹窗；`not-started` 且未看过教程的冒烟路径保持不变 | `src/ui/index.js` | `tests/tutorial-phase5.test.js`（Phase 3-2 用例）+ 双视口 E2E 路径 4 边界验证 + `smoke.test.js` 9/9 |
| Phase 3-3 | `src/tutorial/triggers.js` 无控制器调用下 `observeState` 产能兜底仅检测 `dream_mine` 与 `analyzer`，未覆盖 `atm` | **已修复**：新增 `countPlayerEconomyDevices` 统一统计 `dream_mine`/`analyzer`/`atm`（过滤 `isStarter`），在 `observeState` 的 `guide.p3.dreamEconomy` 步检测增量推进 | `src/tutorial/triggers.js` | `tests/tutorial-phase5.test.js`（Phase 3-3 用例：3 类全通过 + 反例不误触发） |
| Phase 3-4 | 第 9 步点「完成引导」立即结算时，底部成功 Toast 轻微压在结算按钮上沿 | **已修复**：`ui/index.js` 在显示 `result` 弹窗时为 `.hd-ui` 切换 `has-result-overlay` 类，`styles/base.css` 新增 `.hd-ui.has-result-overlay .hd-toasts { top: calc(12px + var(--safe-top)); bottom: auto; }` 将 Toast 顶置避让 | `src/ui/index.js`、`styles/base.css` | `tests/tutorial-phase5.test.js`（Phase 3-4 用例）+ 双视口 E2E 几何重叠校验及 `01-settlement-toast-avoidance.png` |
| Phase 3-5 / Phase 8-1 | 小地图房号（如 308/309）在窄缩略图下拥挤溢出 | **已修复（低风险纯呈现层）**：在 `src/render/minimap.js` 增加 `rBox.w >= 16 && rBox.h >= 11` 阈值与自适应字号 + `maxWidth` 约束（390×844 隐藏拥挤编号，1280×720 全部 12 房号清晰居中） | `src/render/minimap.js` | `tests/tutorial-phase5.test.js` + `tests/v3-camera-render.test.js` + `selfcheck.mjs` 180705 + 双视口截图 `10-render-minimap-labels.png` |
| Phase 3-5 / Phase 8-2 | 室内设施右下角角标超出格界，邻接床位时与 `床 Lv.X` 标签轻微重叠 | **已修复（低风险纯呈现层）**：`src/render/buildings.js` 将 `drawCornerLevel` 改为格内右下锚定（`p.x + 19.5*s, p.y + 19.5*s`）并限宽绘制，杜绝跨格侵入 | `src/render/buildings.js` | `selfcheck.mjs` 180705 + `tests/contract-invariants.test.js` + 双视口截图 `10-render-minimap-labels.png` |
| Phase 4-1 | `src/ui/inspector.js` 点击 `aria-disabled` 升级/进阶按钮时只 `notify` 未回调 `onBuildBlocked` | **已修复**：`createInspector` 接收并在缺资源拦截分支回调 `onBuildBlocked`，`src/ui/hud.js` 透传 `onBuildBlocked` | `src/ui/inspector.js`、`src/ui/hud.js` | `tests/tutorial-phase5.test.js`（Phase 4-1 用例）+ 双视口 E2E `07-hint-inspector-reagent.png` |
| Phase 4-2 | `src/tutorial/steps.js` `hint.door.firstHit` 文案含桌面快捷键「按 R 可手动补门」 | **已修复**：改为跨端中性表述「点击气密门或补门按钮可手动补门」，保留全部 5 个内容注入字段与「补门」关键词 | `src/tutorial/steps.js` | `tests/tutorial-phase5.test.js`（Phase 4-2 用例）+ 双视口 E2E 校验 + `tutorial-phase4.test.js` 复跑 |
| Phase 4-3 | Phase 4 双视口 E2E 仅真机覆盖 4/6 条提示，缺少 `hint.nightmare.retreat` 与 `hint.blindbox.firstOpen` 真机覆盖 | **已补齐**：`tests/e2e/tutorial-phase5.test.js` 在桌面与移动双视口完整跑通这两条提示的真机触发、注入校验、防遮挡与写档持久化 | `tests/e2e/tutorial-phase5.test.js` | 双视口 E2E `08-hint-blindbox-open.png`、`09-hint-nightmare-retreat.png` |

## 渲染遗留逐项评估（修改 `src/render/` 前已落盘）

| 遗留项 | 问题成因 | 拟改文件与范围 | 是否触及 `src/render` | `render selfcheck` 与性能影响 | 回滚难度 | 处置结论 |
|---|---|---|---|---|---|---|
| Phase 8-1 / Phase 3-5a：小地图房号拥挤 | `src/render/minimap.js` L219-226 无条件绘制 8–9px 三位房号；390×844 竖屏下房间框仅 `9.5–11.9px × 7.2–8.4px`，文字溢出邻框；1280×720 桌面最小房框 `22.5×16.8px` 也略贴边 | 仅修改 `src/render/minimap.js` L219-226：增加可用尺寸阈值（`rBox.w >= 16 && rBox.h >= 11`），窄屏隐藏拥挤房号，桌面端自适应字号（`7.5/8/9px`）并传 `maxWidth` | 是（仅纯呈现层，不触碰 `layout.js`、模拟逻辑、数值或绘制顺序） | `selfcheck.mjs`（180705 项断言）全通过零影响；移动端每帧减少 12 次 `fillText` 调用 | 极低（单个 `if` 块约 8 行） | **低风险纯呈现层已修复**（已附 `selfcheck` 与双视口截图） |
| Phase 8-2 / Phase 3-5b：室内设施标签轻微重叠 | `src/render/buildings.js` L711 与 L1362-1374 `drawCornerLevel` 以 `(p.x + 13*s, p.y + 13*s)` 为中心绘制宽约 `28*s` 角标，右下缘溢出格界与床位 `床 Lv.X` 标签重叠 | 仅修改 `src/render/buildings.js` L711 与 `drawCornerLevel`（L1362-1374）：锚定格内右下角（`p.x + 19.5*s, p.y + 19.5*s` 右底对齐），限制最大宽度 `30*s` 并加 `maxWidth` | 是（仅纯呈现层，不触碰模拟、数值、Hit-test 或绘制顺序） | `selfcheck.mjs`（180705 项断言）全通过零影响；无新增 Canvas API 调用，帧耗零增量 | 极低（单函数局部调整） | **低风险纯呈现层已修复**（已附 `selfcheck` 与双视口截图） |

## 全路径双视口回归结果（桌面 1280×720 & 移动 390×844）

| 回归路径 | 桌面 1280×720 | 移动 390×844 | 关键断言与证据 |
|---|---|---|---|
| 1. 完整走完（9 步→结算→难度保留） | PASS | PASS | 9 步全部推进至结算；教程战绩 `records.runs === 0` 且 0 成就；底部成功 Toast 顶置与 4 个结算按钮零重叠（`01-settlement-toast-avoidance.png`）；点「开启正式守夜」难度弹窗高亮进教程前选中的 `nightmare`（`02-difficulty-preserved.png`） |
| 2. 中途跳过 | PASS | PASS | 进行中跳过进入 `classic` 正常局；无旧教程弹窗；`tutorial.guide.status === 'skipped'` 持久化；刷新后菜单显示「重玩引导」且不强弹引导（`03-skip-to-normal.png`） |
| 3. 重玩引导 | PASS | PASS | 设置页 `[data-tutorial-replay]` 触发回到第 1 步 `guide.p3.boarding`；使用 `TUTORIAL_RUN_CONFIG` 固定种子与难度；既有已读 `hints` 保留不被清空（`04-replay-step1.png`） |
| 4. 中途继续（+ Phase 3-2 边界） | PASS | PASS | 进行到第 3 步刷新后主菜单显示「继续引导」；人工移除 `hd-tutorial-seen-v1` 开经典局不弹旧教程面板；回到菜单点「继续引导」恢复至 `guide.p3.firstTurret`（已上床不重做前 2 步）且已读 `hints` 保留（`05-resume-midway.png`） |
| 5. 图鉴 12 章回归 | PASS | PASS | 12 章全部可达，点击阅读章节写入 `tutorial.chaptersRead` 持久化（`06-codex-12-chapters.png`） |
| 6. 上下文提示 6 条全回归 | PASS | PASS | 教程局内屏蔽 L3 提示；正式局真机验证 `inspector` 禁用升级触发 `hint.reagent.shortage`（`07-hint-inspector-reagent.png`）、`hint.door.firstHit` 中性文案无「按 R」、`hint.blindbox.firstOpen`（`08-hint-blindbox-open.png`）、`hint.nightmare.retreat`（`09-hint-nightmare-retreat.png`）、`hint.bed.gateBlocked`、`hint.secondary.incoming`（`tutorial-phase4.test.js`），全部已读不重复且支持降动效 |

## 截图清单（`shots/phase5/`，共 20 张）

- 桌面 `1280×720`（`shots/phase5/desktop/` 10 张）：
  - `01-settlement-toast-avoidance.png`、`02-difficulty-preserved.png`、`03-skip-to-normal.png`、`04-replay-step1.png`、`05-resume-midway.png`、`06-codex-12-chapters.png`、`07-hint-inspector-reagent.png`、`08-hint-blindbox-open.png`、`09-hint-nightmare-retreat.png`、`10-render-minimap-labels.png`
- 移动 `390×844`（`shots/phase5/mobile/` 10 张）：
  - `01-settlement-toast-avoidance.png`、`02-difficulty-preserved.png`、`03-skip-to-normal.png`、`04-replay-step1.png`、`05-resume-midway.png`、`06-codex-12-chapters.png`、`07-hint-inspector-reagent.png`、`08-hint-blindbox-open.png`、`09-hint-nightmare-retreat.png`、`10-render-minimap-labels.png`

## Scope & Guardrail Notes

- 本阶段变更文件严格限定于清理清单、单测/E2E 与文档证据：`src/app/controller.js`、`src/ui/overlays.js`、`src/ui/index.js`、`src/ui/hud.js`、`src/ui/inspector.js`、`src/tutorial/triggers.js`、`src/tutorial/steps.js`、`src/render/minimap.js`、`src/render/buildings.js`、`styles/base.css`、`tests/tutorial-phase5.test.js`、`tests/e2e/tutorial-phase5.test.js`、`docs/PROJECT_STATE.md`、`.agent-guardrails/evidence/current-task.md`。
- 绝对未改动：`src/game/*`、`src/content/*`、`DIFFICULTIES`、存档版本结构、`7` 类 `data-build-*` 元素标识契约、既有 168 条单元测试（零删减、零改弱）、`release/v1.0` 分支与 `v1.0.0` 标签。
- Security: 新增 `renderDifficulty`、`inspector.js` 与 `steps.js` 文案渲染沿用 `esc()` / `textContent`；无外链、无网络请求、无凭据或权限变更。
- Dependencies: 零新增第三方依赖，`package.json` 未修改，保持纯零依赖 ES Modules。
- Performance: `minimap.js` 窄屏跳过拥挤房号减少每帧 12 次 `fillText`，`buildings.js` 仅调整角标锚点坐标，`ui/index.js` 仅在模态切换时更新根类名，无新增定时器或渲染循环开销。
- Understanding / Tradeoffs:
  - 结算 Toast 避让通过 `.hd-ui.has-result-overlay .hd-toasts` 高特异性规则实现，仅在结算弹窗打开时将 Toast 移至顶部安全区，不改动常规对局中所有断点的底部 Toast 高度；
  - `minimap.js` 仅在房间框窄于 `16×11px`（如 `390×844` 仅 `9.5–11.9px` 宽）时隐藏房号，保留桌面端 1280×720 全 12 间房号显示以兼顾清晰度与既有渲染契约。
- Continuity: 完整复用既有 `difficulty` 状态跟踪、`disabledReasonForResource`、`onBuildBlocked` 回调通路与 `tools/qa/browser.mjs` 双视口验收基座。

## Verification Commands & Observed Results

- `npm run check:all`：PASS（exit 0，`check` + `check:production` 9/9 + `render selfcheck` 180705 + `test:unit` **`175 / 175` 通过**，0 失败，0 跳过；较基线 168 新增 7 条）
- `QA_URL=http://127.0.0.1:18795 node --test tests/e2e/tutorial-phase5.test.js`：PASS（exit 0，**`2 / 2` 通过**，0 控制台错误，0 未捕获异常，移动热区 `>= 44px`，字号 `>= 12px`，降动效兼容）
- `QA_URL=http://127.0.0.1:18795 node --test tests/e2e/smoke.test.js`：PASS（exit 0，**`9 / 9` 通过**）
- `QA_URL=http://127.0.0.1:18795 node --test tests/e2e/tutorial-phase3.test.js`：PASS（exit 0，**`2 / 2` 通过**）
- `QA_URL=http://127.0.0.1:18795 node --test tests/e2e/tutorial-phase4.test.js`：PASS（exit 0，**`2 / 2` 通过**）
- `npx agent-guardrails check --review --commands-run "npm run check:all"`（工作区未提交态）：PASS（exit 0，Score `75/100`，`Changed files: 15`，`Errors: 0`，`Scope issues: 0`，`Validation issues: 0`，仅余跨层收尾阶段与 E2E 循环等待结构性提醒）。
- 独立只读子代理审计（`self` / `pro` 模型，严格按 `docs/tutorial/AUDIT.md` §2）：
  - **审计结论：通过（无重大问题，可放行）**。
  - 重大问题清单：无。
  - 审计实测 `npm run check:all`：PASS（exit 0，`check` + `check:production` 9/9 + `render selfcheck` 180705 + `test:unit` `175 / 175` 通过，基线 168 零删减零改弱），`release/v1.0` 与 `v1.0.0` 未改动，`src/game/*`、`src/content/*`、`src/core/*`、`package.json` 零改动。
  - 非重大记录清单（放行）：
    1. `tests/e2e/tutorial-phase5.test.js` Phase 3-2 边界在清除 `hd-tutorial-seen-v1` 后未刷新重载页面（冷启动路径已由 `tests/tutorial-phase5.test.js` 单测覆盖）；
    2. `tests/e2e/tutorial-phase5.test.js` 覆盖 5/6 条上下文提示，`hint.secondary.incoming` 沿用 `tests/e2e/tutorial-phase4.test.js` 双视口覆盖；
    3. `tests/e2e/tutorial-phase5.test.js` 降动效采用类挂载截屏，计算样式 `animationName === 'none'` 断言已由 `tutorial-phase4.test.js` 与 `contract-invariants.test.js` 覆盖；
    4. `--base-ref 31ef723` 在提交前与当前 `HEAD` 同提交需以提交后复核为准。

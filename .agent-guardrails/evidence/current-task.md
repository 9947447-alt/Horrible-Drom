# Current Task Evidence

- Task: Phase 3 交互式引导实战（9 步任务链、只读 triggers、双视口高亮气泡 UI、脚本教程局参数与双视口 E2E）
- Spec: `docs/tutorial/PHASE3-PROMPT.md`、`docs/tutorial/TUTORIAL_SPEC.md`、`docs/tutorial/BUILD_MENU_SPEC.md`、`docs/tutorial/AUDIT.md`、`AGENTS.md`

## Phase 3 开跑前基线复核

- 基线提交哈希（`git rev-parse HEAD`）：`01b1acfea97f20f6730d78697f9ff8e136e0c633`（`01b1acf`）
- 开跑前 `npm run check:all`：PASS（exit 0，`check` + `check:production` 9/9 + `render selfcheck` 180705 + `test:unit` `151 / 151` 通过，0 失败，0 跳过）
- 开跑前标识契约复核（`tests/build-menu-contract.test.js`）：PASS（`data-build-dock`、`data-build-tab`、`data-build-item`、`data-build-cost`、`data-build-state`、`data-build-preview`、`data-build-demolish` 7 类冻结标识全局唯一、无漂移）

## Scope & Guardrail Notes

- 变更文件：
  - 内容与模拟局参数：`src/content/config.js`（新增 `TUTORIAL_RUN_CONFIG` 与 `getRunDifficultyProfile`）、`src/content/index.js`、`src/game/state.js`、`src/game/pressure.js`、`src/game/nightmare.js`、`src/game/economy.js`、`src/game/devices.js`、`src/game/roommates.js`、`src/game/result.js`
  - 教程引擎与触发：`src/tutorial/steps.js`（完整保留 Phase 1 5 步，新增 9 步 `GUIDED_TUTORIAL_STEPS`）、`src/tutorial/triggers.js`（只读状态映射与乱序/预览防护）
  - 界面与样式：`src/ui/tutorial.js`（引导高亮遮罩、防遮挡气泡、移动半开/全开定位与失败降级日志）、`src/ui/index.js`、`src/ui/screens.js`、`src/ui/overlays.js`、`src/ui/hud.js`（放行禁用态升床门槛点击以触发引导事件）、`src/ui/kit.js`、`styles/hud.css`、`styles/responsive.css`
  - 控制与门禁：`src/app/controller.js`、`tools/check-production.mjs`（新增 `tutorial` 分层白名单）
  - 测试与记录：`tests/tutorial-phase3.test.js`、`tests/e2e/tutorial-phase3.test.js`、`shots/phase3/`（桌面 11 张 + 移动 12 张）、`docs/PROJECT_STATE.md`、`.agent-guardrails/evidence/current-task.md`
- 绝对未改动：Phase 1 既有 `TUTORIAL_STEPS` 5 步、既有 151 条单元测试、`DIFFICULTIES` 原值、建造菜单 7 类 `data-build-*` 唯一契约、零第三方依赖、`release/v1.0` 分支与 `v1.0.0` 标签。
- Security: 全部动态文案均经 `esc()` 或 `textContent` 写入，无外链/网络请求/密钥变更；教程局结算严格隔离 `records` 与成就。
- Dependencies: 零新增第三方依赖，`package.json` 保持零依赖 ES Modules。
- Performance: `guideOverlay.update` 仅在结构键变化时重建气泡 HTML，其余帧仅增量更新坐标；无定时器或后台轮询；支持 `prefers-reduced-motion` 与 `.hd-reduce-motion` 关闭脉冲与平滑过渡动画。
- Understanding / Tradeoffs:
  - 在 `src/content/config.js` 独立冻结 `TUTORIAL_RUN_CONFIG`（固定种子 `20261213`、主魇 `formaldehyde`、副魇 `benzene`、`xpMult: 0.55`、`secondaryAt: 210`）并通过 `getRunDifficultyProfile(state)` 隔离 `mode === 'tutorial'` 与正常/每日局，保证正常与每日对局模拟零偏移；
  - `src/app/controller.js` 的 `startRun` 对 `mode === 'tutorial'` 保留引擎生成的 `nightmarePreview` 与原菜单 `difficulty` 闭包，避免菜单随机抽样覆盖脚本局主/副魇；
  - `src/ui/index.js` 在 `guide.status === 'skipped' | 'completed'` 时同步置位 `hd-tutorial-seen-v1`，防止跳过/完成实战引导后进入正式局重复弹出旧版 5 页 `.panel--tutorial`（同时不影响直接进入正式局的既有冒烟流程）。
- Continuity: 完整复用 Phase 1 `createTutorialMachine`、Phase 2 `renderInjectedParagraphHtml` 与章节页面板、Phase 7 7 类唯一 `data-build-*` 标识，以及 `tools/qa/browser.mjs` 无头测试底座。

## Verification Commands & Observed Results

- `npm run check:all`（最终修复后）：PASS（exit 0，`check` + `check:production` 9/9 + `render selfcheck` 180705 + `test:unit` **`157 / 157` 通过**，0 失败，0 跳过；较基线 151 新增 6 条，既有测试零删减）
- `QA_URL=http://127.0.0.1:18793 node --test tests/e2e/smoke.test.js`（临时静态服务）：PASS（exit 0，**`9 / 9` 通过**，0 失败，0 跳过）
- `QA_URL=http://127.0.0.1:18793 node --test tests/e2e/tutorial-phase3.test.js`（临时静态服务，Playwright/Headless Chrome 双视口验收）：PASS（exit 0，**`2 / 2` 通过**，0 控制台错误，0 未捕获异常，气泡与高亮零重叠，移动热区 >= 44px，字号 >= 12px，固定主魇 `formaldehyde` 实测匹配，`records.runs === 0`，跳过进正常局不弹旧教程面板）：
  - 桌面 `1280×720`（11 张，`shots/phase3/desktop/`）：`01-menu.png`、`02-step1-boarding.png`、`03-step2-economy.png`、`04-step3-turret-preview.png`、`05-step4-bed-gate.png`、`06-step5-upgrade-door.png`、`07-step6-reaction.png`、`08-step7-demolish.png`、`08b-step8-retreat.png`、`09-step9-finish.png`、`10-tutorial-result.png`
  - 移动 `390×844`（12 张，`shots/phase3/mobile/`）：`01-menu.png`、`02-step1-boarding.png`、`03-step2-half-drawer.png`、`03b-step2-full-drawer.png`、`04-step3-turret-preview.png`、`05-step4-bed-gate.png`、`06-step5-upgrade-door.png`、`07-step6-reaction.png`、`08-step7-demolish.png`、`08b-step8-retreat.png`、`09-step9-finish.png`、`10-tutorial-result.png`
- 独立只读审计（隔离 `research` 子代理，按 `docs/tutorial/AUDIT.md`）：
  - 初审（检出 2 项重大项 + 7 项非重大项）→ 已全部修复 2 项重大项（`controller.js` 保留教程局固定 `nightmarePreview` 与菜单 `difficulty`；`ui/index.js` 在 `skipped/completed` 时置位 `hd-tutorial-seen-v1`）及补齐第 8 步停留截图、第 7 步起价描述、3 处无用导入清理。
  - 修复后独立只读重审结论：**通过（无重大问题，可放行）**；`npm run check:all` 实测 `157 / 157` 通过，既有 151 条零删减，23 张双视口截图核验无阻断。
  - 非重大遗留清单（记录放行，留待 Phase 5 统一清理）：
    1. `src/ui/overlays.js:876-880`：教程结算页点「开启正式守夜」打开难度弹窗时默认高亮 `easy`（非玩家进教程前菜单选择的难度）。
    2. `src/ui/index.js:749`：`guideStatus === 'in-progress'` 且人工清除 `hd-tutorial-seen-v1` 后直接开经典局的极端边界仍会触发旧弹窗（正常游览路径已覆盖）。
    3. `src/tutorial/triggers.js:276-285`：纯无控制器调用下 `observeState` 产能兜底仅检测 `dream_mine` 与 `analyzer` 增量（真实 UI 动作均走 `onAction` 覆盖 `atm`）。
    4. `shots/phase3/desktop/10-tutorial-result.png`：第 9 步点击「完成引导」立即结算时，底部成功 Toast 在约 3.8 秒自动消散前轻微压在结算按钮上沿。
    5. Phase 8 既有遗留（未触碰 `src/render/`）：小地图编号拥挤与室内设施标签轻微重叠。

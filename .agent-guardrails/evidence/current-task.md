# Current Task Evidence

- Task: Phase 4 局内上下文提示（L3）与存档进度
- Spec: `docs/tutorial/PHASE4-PROMPT.md`、`docs/tutorial/TUTORIAL_SPEC.md`（L3）、`docs/tutorial/AUDIT.md`、`docs/PR_CHECKLIST.md`、`AGENTS.md`

## Phase 4 开跑前基线复核

- 基线提交哈希（`git rev-parse HEAD`）：`3894f043587ccd74ae667901f93e982c9edfe7ec`（`3894f04`）
- 开跑前 `npm run check:all`：PASS（exit 0，`check` + `check:production` 9/9 + `render selfcheck` 180705 + `test:unit` **`157 / 157` 通过**，0 失败，0 跳过）

## Scope & Guardrail Notes

- 变更文件：
  - 提示数据与只读触发：`src/tutorial/steps.js`（新增 `HINT_AUTO_DISMISS_MS`、`CONTEXTUAL_HINT_IDS`、`CONTEXTUAL_HINTS`、`getContextualHint`、`formatSellRefundSummary`、`buildContextualHint`）、`src/tutorial/triggers.js`（新增 `CONTEXTUAL_HINT_TRIGGER_MAP` 与 6 条只读条件触发、1→6 优先级排队、5s 自动消散、教程局隔离、关闭即持久化）
  - 非阻塞气泡与接线：`src/ui/tutorial.js`（`renderContextualHintMarkup`、`computeContextualHintPlacement`、`createContextualHintOverlay`）、`src/ui/dock.js`（资源拦截 `onBuildBlocked` 回调）、`src/ui/hud.js`、`src/ui/index.js`、`src/app/controller.js`、`styles/hud.css`、`styles/responsive.css`
  - 测试与记录：`tests/tutorial-phase4.test.js`（新增 11 条单元测试）、`tests/e2e/tutorial-phase4.test.js`（桌面 1280×720 与移动 390×844 双视口 E2E）、`shots/phase4/`（桌面 6 张 + 移动 6 张）、`docs/PROJECT_STATE.md`、`.agent-guardrails/evidence/current-task.md`
- 绝对未改动：`src/game/*`、`src/render/*`、`src/content/*`、`DIFFICULTIES`、Phase 1/2/3 既有步骤与章节定义、既有 157 条单元测试（零删减、零改弱）、`release/v1.0` 分支与 `v1.0.0` 标签、Phase 3 既定 5 项非重大遗留。
- Security: 全部动态注入文本均经过 `esc()` 或 `textContent` 安全渲染；无外链、无网络请求、无凭据/权限修改；`tutorial.hints` 仅写本地存档时间戳，不影响 `records` 或成就。
- Dependencies: 零新增第三方依赖，`package.json` 保持纯零依赖 ES Modules。
- Performance: `createContextualHintOverlay.update` 仅在 `hint.id + '|' + hint.body` 变化时重建 HTML，其余帧仅增量更新进度条与位置坐标，无新增独立定时器，支持 `prefers-reduced-motion` 与 `.hd-reduce-motion`。
- Understanding / Tradeoffs:
  - 在 `src/tutorial/triggers.js` 复用既有只读桥接器（`createTutorialTriggerBridge`），传入可选 `resolveResourceReason`（主应用绑定 `disabledReasonForResource`）保持 `src/tutorial/` 与 `src/ui/` 的单向分层边界；
  - `controller.js` 的 `syncGuideObservation(dtSec)` 先步进旧提示的自动消散计时，再观测当帧状态新触发的提示，避免单步推进时间较大时把同帧刚触发的提示一并扣掉计时；
  - 提示队列同帧多发严格按 `CONTEXTUAL_HINT_IDS` 1→6 排序，仅当前展示或关闭/到期弹出队首时才写入 `tutorial.hints`，避免排队未看的提示被误标已读。
- Continuity: 完整复用 Phase 1 `createTutorialMachine`（`triggerHint`/`hasHintTriggered`）与 `storage.js` `tutorial.hints` 迁移架构、Phase 2 `renderInjectedParagraphHtml` 与图鉴跳转、Phase 3 `triggers.js` 只读观察通道与 `.guide-bubble` 视觉规范、以及 `tools/qa/browser.mjs` 无头验收底座。

## 6 条触发测试覆盖表

| Hint ID | 优先级 | 触发与数值注入 | 反例（不误触发） | 持久化与跨局不重复 | 教程局屏蔽 |
| --- | --- | --- | --- | --- | --- |
| `hint.door.firstHit` | 1 | `tutorial-phase4.test.js` + 双视口 E2E（含 `getDoorRepairCost`） | 未上床 / 满血未受击 | 已测 | 已测 |
| `hint.reagent.shortage` | 2 | `tutorial-phase4.test.js` + 双视口 E2E（含 `disabledReasonForResource`） | 纯缺梦能 / 冷却中 | 已测 | 已测 |
| `hint.nightmare.retreat` | 3 | `tutorial-phase4.test.js`（含 `sulfuricName` 与回血/减疗数值） | 普攻态 / 未回巢 | 已测 | 已测 |
| `hint.bed.gateBlocked` | 4 | `tutorial-phase4.test.js` + 双视口 E2E（含目标/所需门级） | 缺梦能升床失败 | 已测 | 已测 |
| `hint.blindbox.firstOpen` | 5 | `tutorial-phase4.test.js`（开出设施与即时补给，含 `getBuildingSellRefund`） | 起始设施 / 普通建塔 / 拆未开盲盒 | 已测 | 已测 |
| `hint.secondary.incoming` | 6 | `tutorial-phase4.test.js` + 双视口 E2E（含倒计时与 `secondaryAt`） | 简单/普通 / >30s 窗口 | 已测 | 已测 |

## Verification Commands & Observed Results

- `npm run check:all`（最终代码与单测就绪后）：PASS（exit 0，`check` + `check:production` 9/9 + `render selfcheck` 180705 + `test:unit` **`168 / 168` 通过**，0 失败，0 跳过；较基线 157 新增 11 条）
- `QA_URL=http://127.0.0.1:18794 node --test tests/e2e/tutorial-phase4.test.js`（临时静态服务）：PASS（exit 0，**`2 / 2` 通过**，桌面 `1280×720` 与移动 `390×844`，0 控制台错误，0 未捕获异常，提示不暂停游戏、不溢出视口、不遮挡建造抽屉/档案卡、字号 >= 12px、移动按钮热区 >= 44px、5 秒自动消散与关闭写 `localStorage` 跨局不重复、降动效兼容）：
  - 桌面 `1280×720`（`shots/phase4/desktop/` 6 张）：`01-hint-reagent-shortage.png`、`02-after-dismiss.png`、`03-hint-bed-gate.png`、`04-hint-door-first-hit.png`、`05-hint-secondary-incoming.png`、`06-cross-run-no-repeat.png`
  - 移动 `390×844`（`shots/phase4/mobile/` 6 张）：`01-hint-reagent-shortage.png`、`02-after-dismiss.png`、`03-hint-bed-gate.png`、`04-hint-door-first-hit.png`、`05-hint-secondary-incoming.png`、`06-cross-run-no-repeat.png`
- `QA_URL=http://127.0.0.1:18794 node --test tests/e2e/smoke.test.js`：PASS（exit 0，**`9 / 9` 通过**）
- `QA_URL=http://127.0.0.1:18794 node --test tests/e2e/tutorial-phase3.test.js`：PASS（exit 0，**`2 / 2` 通过**）
- 独立只读审计（隔离 `self` 子代理，按 `docs/tutorial/AUDIT.md` §2）：
  - 审计结论：**通过（无重大问题，可放行）**。
  - `npm run check:all` 审计侧实测：`168 / 168` 通过（`tests/tutorial-phase4.test.js` `11 / 11` 通过，既有 157 条零删减零改弱），`check:production` 9/9 通过，`render selfcheck` 180705 通过，基线 `release/v1.0` / `v1.0.0` 未受触碰。
  - 非重大遗留清单（记录放行，留待 Phase 5 统一清理）：
    1. `src/ui/inspector.js:228-245`：档案卡点击 `aria-disabled="true"` 的升级/进阶按钮时直接 `notify` 并返回，未回调 `onBuildBlocked`（建造坞/门/床等主要拦截入口均已接通）。
    2. `src/tutorial/steps.js:460`：`hint.door.firstHit` 文案含桌面快捷键措辞（`按 R 可手动补门`），移动端无物理 `R` 键。
    3. `tests/e2e/tutorial-phase4.test.js` 双视口真机覆盖了 4/6 条提示（`hint.reagent.shortage`、`hint.bed.gateBlocked`、`hint.door.firstHit`、`hint.secondary.incoming`），另外 2 条（`hint.nightmare.retreat`、`hint.blindbox.firstOpen`）由 `tests/tutorial-phase4.test.js` 单元测试闭环。

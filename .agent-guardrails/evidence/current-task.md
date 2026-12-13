# Current Task Evidence

- Task: 实现新手教程 Phase 1（纯数据步骤、状态机、存档扩展与单元测试）
- Spec: `docs/tutorial/TUTORIAL_SPEC.md`（§1、§2、§3、§5、§6、§7）
- Scope (`src/tutorial/`, `src/core/storage.js`, `tests/`):
  - `src/tutorial/steps.js`（新增）：
    - 定义教程步骤与图鉴章节纯数据结构及查询函数（`TUTORIAL_STEPS`、`TUTORIAL_CHAPTERS`、`ADVANCE_TYPES`、`VALID_ADVANCE_REFS`、`renderTemplate`、`getTutorialStep`、`getTutorialStepIndex`、`getNextTutorialStep`、`getTutorialChapter`、`getChapterSteps`）；
    - 仅落地第一章 `ch1-basics`（「目标与胜负、入住阶段、经济双资源」共 5 个实战步骤与 4 段图鉴段落），所有数值均从 `src/content/index.js`（`CONFIG`、`ROOMS`、`getBedUpgradeCost`、`getDeviceDef`、`getDeviceStats`）注入，零魔法数、零 DOM 依赖、零 Emoji。
  - `src/tutorial/state.js`（新增）：
    - 实现纯逻辑教程状态机 `createTutorialMachine` 与状态枚举 `TUTORIAL_STATUS`（`not-started` / `in-progress` / `completed` / `skipped`）；
    - 支持 `start`、`confirmManual`、`handleEvent`、`evaluateState`、`skipStep`、`skip`、`replay`、`reset`、`triggerHint`、`markChapterRead`、`getSnapshot`、`toSaveData`；
    - 内部状态隔离（外部修改快照不影响内部索引）、`manual` 步骤等待显式确认、乱序/历史重复/非法事件安全忽略不崩且不回退不跳步、零 DOM 依赖且不修改游戏状态。
  - `src/core/storage.js`（扩展）：
    - 新增 `DEFAULT_TUTORIAL` 与 `normalizeTutorial`，按规格 §5 扩展 `tutorial: { guide: { status, stepId, updatedAt }, hints, chaptersRead }`；
    - `loadSave()` 对无 `tutorial` 字段的旧存档自动补齐默认值，对异常字段安全归一化；
    - `saveSave({ settings, records, tutorial })` 保持既有签名兼容，未传 `tutorial` 时保留本地已有 `tutorial` 数据不被抹除。
  - `tests/tutorial-state.test.js`（新增，7 条用例）：覆盖状态机生命周期、三类推进条件、乱序与非法事件防护、跳过/重玩/重置、快照隔离、提示单次触发、存档恢复与只读性。
  - `tests/tutorial-content.test.js`（新增，5 条用例）：覆盖步骤 id 唯一性、字段与 `advance` 引用合法性、中文无 Emoji 无魔法数且 ≤ 3 句、注入数值与 `src/content` 一致性、章节双向引用完整性、纯逻辑零 DOM 静态守卫。
  - `tests/storage-tutorial.test.js`（新增，5 条用例）：覆盖空存储默认值、旧存档迁移、新字段全状态往返一致、旧签名 `saveSave({ settings, records })` 兼容不丢数据、损坏字段归一化及存储异常静默容错。

## Non-Functional & Guardrail Notes
- Security: 仅操作本地 `localStorage` 中非敏感教程进度字段，无认证、密钥、权限或外部网络请求变更。
- Dependencies: 零新增第三方依赖，`package.json` 保持零依赖原生 ES Modules，无 lockfile 变更。
- Performance: 本阶段均为轻量纯数据与内存状态机，零 UI/CSS/渲染改动，对首屏加载、渲染帧率与资源体积无负面影响。
- Understanding / Tradeoffs: 采用 `template + inject -> renderTemplate` 模式同时保留渲染后中文文案与注入值映射，避免教程文案与 `src/content` 数值漂移并便于单测逐项校验；`saveSave` 省略 `tutorial` 时回读本地旧值，确保尚未接入教程的 `src/app/controller.js` 调用不会覆盖教程存档。
- Continuity: 复用 `src/content/index.js` 既有导出函数与 `src/core/storage.js` 既有读写链路；未破坏任何既有公共 API、平衡数值、AI 行为、UI/渲染或既有测试。

## Verification Commands & Observed Results (after final edits)
- `npm run check:all`: PASS（exit 0）
  - `npm run check` (`node --check src/main.js`): PASS
  - `npm run check:production`: PASS（语法校验 57 files、模拟零DOM 21 files、禁外链资源 63 files、禁Emoji文案 58 files、零依赖ESM包 1 file、纯ESM规范 57 files、分层有向边界 56 files、禁网络请求 56 files、入口与降动效 17 files 全部 PASS）
  - `node src/render/selfcheck.mjs`: PASS（`render selfcheck: 180705 项 2D 投影与坐标反算断言全部通过`）
  - `npm run test:unit` (`node --test 'tests/*.test.js'`): PASS（`122 / 122` 通过，0 失败，0 跳过；含原有 105 条 + 新增 17 条）
- `npx agent-guardrails check --base-ref HEAD~1 --commands-run "npm run check:all"`: BLOCKED（Score 0/100，exit 1，属既有历史基线与未提交状态导致的外部限制，未改弱检查规则）：
  - `HEAD~1..HEAD` 指向历史基线 commit `05ea562` 的 16 个文档/配置改动，而非本阶段尚未提交的工作区改动；
  - 仓库既有历史基线缺失 `docs/PROJECT_STATE.md` 与 `docs/PR_CHECKLIST.md`（`missing-required-file`），在 `--base-ref HEAD` 下同样报此 2 项缺失（Score 65/100，exit 1）。
- `git status --short` 核验：仅含本次 Phase 1 的 6 个目标文件与 `.agent-guardrails/{task-contract.json,evidence/current-task.md}`（以及动手前既有未跟踪的 `docs/`）；零 UI/渲染/平衡数值/AI/既有测试改动。

## Remaining Scope (Next Phases)
- 后续章节步骤数据（第二章及以后）留待 Phase 2/3 补充。
- `src/tutorial/triggers.js`（游戏事件/只读状态到教程推进信号的映射层）与 `src/ui/tutorial.js`（气泡、高亮、图鉴章节页 DOM 呈现）留待 Phase 2/3 实施。
- 教程局独立参数（固定种子、简单倍率起步、降低梦魇压力经验倍率与不计入战绩成就）按规格 §3 在 Phase 3 规格增补冻结后接入。

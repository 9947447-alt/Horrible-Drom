# Current Task Evidence

- Task: 新增第四条主炮系列「碱金属炮」（v7.1.0）+ 标本虫伤害轻调 + 发布 GitHub Pages & Release v7.1.0
- Base Commit: `847bf1d`（`v7.0.0`）

## 变更范围与核心实现

1. **内容与数据层（`src/content/`）**
   - `src/content/towers.js`：新增 6 阶段主炮系列 `ALKALI_STAGES`（锂→钠→钾→铷→铯→钫）与 `ALKALI_DEF`，并入 `TOWER_SERIES`、`BUILD_DEFS` 与 `STARTER_POOL`（严格维持常规池 50% / 特殊池 50% 权重）。
   - `src/content/reactions.js`：新增第 11 条化学反应链 `water_detonation`（「遇水爆燃」，`alkali` + `neutralizer`，伤害 +22%、爆炸半径 +0.4 格）。
   - `src/content/index.js`、`src/content/tutorial-chapters.js`：导出并补充 `alkali` 名称解析。

2. **模拟与战斗层（`src/game/`）**
   - `src/game/nightmare.js`：将 `alkali` 加入 `TOWER_TYPES`；标本虫伤害从 `7.5` / 母体 `0.38×` 下调至 `6.0` / 母体 `0.28×`。
   - `src/game/combat.js`、`src/game/internals.js`、`src/game/state.js`、`src/game/engine.js`、`src/game/build.js`、`src/game/reactions.js`、`src/game/roommates.js`：
     - 实现先投掷金属弹（带轻度移动预判）→ 自动喷水（0.25s）→ 0.5s 延迟全额范围引爆，对召唤物造成 `2.0×`（6 阶 `2.2×`）暴沸伤害，并按阶段施加灼烧或破甲；
     - 接入「遇水爆燃」加成、AI 室友在甲醛/汞局建造与升级 `alkali` 策略，以及 `alkaliUnlocked` 全局解锁进度。

3. **UI、图标、渲染与教学（`src/ui/`, `src/render/`, `src/app/`, `src/tutorial/`）**
   - `src/ui/icons.js`、`src/ui/kit.js`、`src/ui/dock.js`、`src/ui/index.js`、`src/ui/mock.js`、`src/app/controller.js`、`src/tutorial/triggers.js`：接入无 Emoji SVG 图标、建造抽屉与档案卡「爆径」展示。
   - `src/render/buildings.js`、`src/render/fx.js`、`src/render/dev/mock-state.js`：新增碱金属炮俯视绘制、`drawAlkaliBombs`（只读 `state.bombs` 渲染抛物线投掷与高压喷水蓄爆）及 `bomb_blast` 焰色双环爆裂粒子特效。

4. **版本升级与测试（v7.1.0）**
   - `package.json`、`README.md`、`docs/PROJECT_STATE.md`、`src/ui/screens.js`、`src/ui/overlays.js`、`tests/v6-mobile-portrait.test.js` 同步升级至 `v7.1.0`。
   - 新增 `tests/alkali-bomb.test.js`，更新 `tests/content.test.js`、`tests/v3-ui-facilities.test.js`、`tests/v5-overhaul.test.js`、`tests/game.test.js`、`tests/ai-and-turret-range.test.js`、`tests/v4-overhaul.test.js` 与 `tools/balance-sim.mjs`。

## Scope & Guardrail Notes

- 本次变更文件严格对应 6 阶段碱金属主炮系列、`water_detonation` 反应链、标本虫伤害调整与 `v7.1.0` 发版所需模块及对应测试契约；未改动 `release/v1.0` 分支与 `v1.0.0` 标签。
- Security: 新增内容、模拟、UI 与渲染均沿用既有 `esc()` / `textContent` 及无 DOM 边界；无外链资源、无网络请求、无凭据或权限变更。
- Dependencies: 零新增第三方依赖，`package.json` 仅将 `version` 从 `7.0.0` 升级至 `7.1.0`，保持零依赖 ES Modules 架构。
- Performance: `state.bombs` 与 `internals.pendingBombs` 仅保存活跃投掷期内（0.5s）的炸弹并在引爆时即刻清理；`drawAlkaliBombs` 只遍历活跃炸弹（通常 0–2 个），无额外定时器与显著渲染开销。
- Understanding / Tradeoffs:
  - 选用第 4 条 6 阶段主炮系列（`alkali`）而非特化塔或一次性消耗品，既覆盖周期表 6 种碱金属，又天然复用 `SERIES_TOWER_TYPES` 全局解锁与 I–III 进化体系；
  - 将 `alkali` 的 0.5s 延迟爆破逻辑拆为「投掷入队 (`launchAlkaliBomb`) + 60Hz 引擎定时引爆 (`tickPendingBombs`)」，确保逻辑耗时与 Canvas 抛物线/喷水动画严格同步且 AI 室友共享该机制。
- Continuity: 完整复用 `TOWER_SERIES`、`computeTowerContextsForRoom`、`getDockCatalog`、`cardBuildInfo`、`createInspector` 等既有框架，仅在必须区分物理投掷的部位新增 `drawAlkaliTopDown` 与 `drawAlkaliBombs`。

## Verification Commands & Observed Results

- `npm run check:all`：PASS（exit 0，`check` + `check:production` 9/9 + `render selfcheck` 180705 + `test:unit` **`179 / 179` 通过**，0 失败，0 跳过）。
- `QA_URL=http://127.0.0.1:18796 node --test tests/e2e/smoke.test.js`：PASS（exit 0，**`9 / 9` 通过**，含桌面端与手机竖屏 390×844 全链路触控）。
- `node tools/balance-sim.mjs --runs 20 --difficulty normal --assert`：PASS（普通难度 **15/20 = 75.0%**，0 timeout，符合 [60%, 75%] 目标区间）。
- `node tools/balance-sim.mjs --runs 20 --difficulty easy --assert`：PASS（简单难度 **20/20 = 100.0%**，0 timeout）。
- 浏览器双视口实测（`browser` 子代理 / `flash` 模型，桌面 1280×720 & 手机 390×844）：`v7.1` 版本展示正确、6 张炮台卡片与「锂弹投掷炮」档案卡布局无遮挡、无横向溢出、0 控制台报错。
- 约束遵守：未改动 `release/v1.0` 分支与 `v1.0.0` 标签。

# v3.0 Phase 5 全套门禁与审计收口记录

> 归档日期：2026-11-27  
> 分支：`feat/v3-p4-ui-facilities`（Phase 5 收口）

## 1. 全套门禁实测结果

在真实 macOS 环境启动本地服务（`node tools/serve.mjs`）与 headless Google Chrome 复核全部 7 项门禁命令：

| 门禁命令 | 结果 | 实测数据 |
|---|---|---|
| `pnpm run check` | PASS | `node --check src/main.js` 通过 |
| `pnpm run check:production` | PASS | 语法校验 54 files、模拟零 DOM 20 files、禁外链资源 60 files、禁 Emoji 文案 55 files 全部 PASS |
| `pnpm run test:unit` | PASS | **73 / 73** 单元测试通过（0 fail, 0 skip） |
| `node src/render/selfcheck.mjs` | PASS | **31,513** 项 2D 投影与坐标反算断言全部通过 |
| `pnpm run test:e2e` | PASS | **7 / 7**（含顶层套件与 6 项浏览器子测试，**0 skipped**） |
| `pnpm run test:regress` | PASS | **198 / 198** 检查通过，产出 47 张真实截图；`consoleErrors: 0`、`exceptions: 0`、`warnings: 0`、`external: 0`、`badResponses: 0` |
| `node tools/balance-sim.mjs` | PASS | 四难度 30 seeds 全部在健康区间，无 timeout |

## 2. v3.0 浏览器 E2E 与回归新增覆盖链路

`tests/e2e/smoke.test.js` 与 `tools/qa/regress.mjs`（新增 `P2b` 场景，辅助驱动增强于 `tools/qa/browser.mjs`）明确覆盖：

1. **走廊自由移动 → 上床锁门 → HUD 自动切换**：
   - 走廊开局（`autoBed: false`）未上床态验证（`hud--corridor` 显示走廊指引条、隐藏防线中控与建造栏）。
   - 真实 `WASD` 按键（`holdKey('d', 300)`）驱动角色位移 + Canvas 点击走廊格子触发 A* 寻路。
   - 走进 `room-301` 靠近冷凝床按 `E` 上床锁门，验证 `inBed: true` / `rooms['room-301'].locked: true` 及 HUD 自动切换至 `hud--defend`。
2. **相机交互 / 小地图 / 回本房聚焦**：
   - Canvas 拖拽平移进入 `manualPan: true`。
   - 点击小地图坐标跳转到对应楼层视野。
   - 点击「回本房」（`[data-ref="focusHomeBtn"]`）复位 `manualPan: false` 并聚焦本房。
3. **梦魇走廊寻路与未上床碰撞判负**：
   - 熄灯 30 秒后主魇从楼梯间沿走廊寻路移动。
   - 玩家未上床滞留走廊被梦魇追及碰撞后直接判负并正常弹出结算面板、支持「再来一局」重开。
4. **新版建造抽屉 / 档案检查器 / 防线中控**：
   - 30 秒准备倒计时对齐；酸系建造卡默认最高可用阶段、阶段弹层切换、数字键 `1–0` 映射；档案检查器升级 / 研究进阶 / 拆除；防线中控床/门升级、维修 `R`、喷淋 `Q`；正交相邻反应链激活。

## 3. 30-seed 平衡矩阵（详情见 `docs/BALANCE.md`）

使用对齐后的 `tools/balance-sim.mjs`（显式 `autoBed: true`、复用 `getBedUpgradeCost` / `getDoorUpgradeCost`）在 `room-301` 跑 30 seeds（`1009 + i*7919`）：

| 难度 | 胜 / 局 | 胜率 | 平均夜长 | 平均压力 | 平均击杀 | 平均最差门比 | 平均建筑 |
|---|---|---|---|---|---|---|---|
| 简单 | 30 / 30 | 100% | 319.4s | Lv8.4 | 0.6 | 38.4% | 15.0 |
| 普通 | 21 / 30 | 70% | 383.4s | Lv10.0 | 0.0 | 21.2% | 14.4 |
| 噩梦 | 15 / 30 | 50% | 379.2s | Lv10.7 | 0.0 | 11.9% | 12.9 |
| 深渊 | 9 / 30 | 30% | 291.0s | Lv8.6 | 0.0 | 5.3% | 10.4 |

各房型普通难度 10-seed 抽检：`room-302` 50%、`room-303` 70%、`room-304` 70%、`room-305` 70%、`room-306` 100%。所有指标处于健康区间，未改动 `src/content/config.js`。

## 4. `/ponytail-audit` 全库审计与收口摘要

- **真实 Bug 修复**：
  1. `src/render/index.js`：`layout.projectTile(x, y)` 仍残留 v2 `+0.5` 偏移导致在 v3 格心坐标系下点击偏至格角；已修正为 `project(view, x, y)`。
  2. `src/ui/index.js`、`src/ui/hud.js`、`src/ui/kit.js`：v3.0 走廊未上床捕获与破门入房捕获将 `state.phase` 设为 `'result'`，但 UI 层仅识别 `'victory'` / `'defeat'` 导致结算弹层不弹出；已统一纳入 `ENDED` 判定并补充单元测试。
  3. `src/ui/dock.js`：开新局时重置 `selectedAcidStage` 与默认 `tower` 分类标签，消除跨局阶段/分类状态残留。
- **死代码与重复封装清理**（总计精简约 400+ 行冗余渲染/工具代码）：
  - 清理 31 处 0 外部引用的死导出/死函数：`src/render/paint.js`（10 个）、`src/render/util.js`（12 个）、`src/render/themes.js`（3 个）、`src/render/room.js`（1 个）、`src/ui/kit.js`（3 个）、`src/ui/screens.js`（1 个）、`src/core/storage.js`（2 个；其中 `paint.js` 与 `util.js` 均为零引用死代码）。
  - 清理 `styles/base.css` 2 个未引用样式类（`.tabular`、`.kicker__rule--ink`）。
  - 移除 `src/render/buildings.js`、`src/render/characters.js`、`src/render/fx.js` 中 Phase 2 过渡期重复的 `paintMod`/`layoutMod` 兜底封装（`toScreen`、`getRangeCircle`、`sLine`、`sRect`、`sPoly`、`sCircle`、`sHatchRect`），统一直接调用 `layout.js` 与 `paint.js` 导出原语。
- **保留观察项（未改数值）**：
  - `src/content/config.js` 中 `bed.upgradeCost` / `door.upgradeCost` / `door.upgradeReagent` 数组长度为 8（索引 `0..7`），因此升至 Lv8 时读取索引 `8` 会回退为 `0`；因现行单测与平衡基线基于该表，本轮保持不改数值，留作后续平衡专题评估。

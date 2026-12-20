# Current Task Evidence

- Task: 全面升级三楼地图与玩法数值（84×58 大地图 / 20 间含中岛与双嵌套宿舍 / 东西南北四向回血点 / 人机纯随机进房与 7 人机 Lv.14 前存活 / 废除通关率上限全档调难 / 非炮台非层析仪非床设施全纯试剂建造升级 / 炮台与物资涨价 / 方案 B 门高额自动回血 / 梦魇慢升级与随机加长单房进攻窗口 / 后期超标爽感数值与产能设施 [图标]+x 浮动数字）
- Base Commit: `d79b832`（`v7.1.0`）

## 变更范围与核心实现

1. **84×58 大地图、20 间含中岛与双嵌套宿舍、四向回血点（`src/content/rooms.js`、`src/content/floorplan.js`、`src/content/index.js`、`src/game/pathfinding.js`、`src/game/movement.js`、`src/game/nightmare.js`）**
   - 地图由 `68×46` 扩大至 `84×58`，宿舍由 12 间扩至 20 间（`room-301`–`room-320`）：8 间外环分布 + 4 间中庭岛室（`309`–`312`）+ 2 组嵌套型 A 包夹夹道套间（`313/314`、`315/316`）+ 2 组嵌套型 B 真·门中门套间（`317/318`、`319/320`，外房含内门缓冲禁建格 `noBuild`）。
   - 梦魇回血点改为东西南北 4 处方向回血点（`TILE_TYPES.HEAL_NODE` / `FLOORPLAN.healNodes`），中央楼梯间保留为出生点。
   - 门中门逻辑：外房锁门未破时梦魇须先攻破外房门才能进入攻内房门；外房锁门时安全移出滞留外房的漫游玩家/人机。
   - A* 寻路升级为确定性二叉最小堆，并将 `HEAL_NODE` 纳入可行走格；人机队友（`autoBed` 与 30s 走廊抢房双路径）均改为 Fisher-Yates 纯随机进房。

2. **废除通关率上限、全档调难、7 名强化人机与随机加长进攻窗口（`src/content/config.js`、`src/game/state.js`、`src/game/roommates.js`、`src/game/nightmare.js`、`src/game/devices.js`、`src/game/damage.js`）**
   - 废除四档 `DIFFICULTIES` 的 `targetWin` 字段及 `tools/balance-sim.mjs` 中的胜率上限断言，四档整体调难并保持严格递增梯度。
   - 人机队友扩编至 **7 名**（`CONFIG.roommates.count = 7`），采用方案 A 纯实力生存：解耦纯试剂并行建造/升级轨道、积极补多层析仪与全四系列炮台进化、提前护门与低血先升门再喷淋，配合按 7 人比例校准的 `roommateAggroWeight = 0.36`、`firstEliminationMinTime = 180`、`eliminationCooldown = 95` 与双魇防扎堆机制；同时统一将人机设备/反伤伤害纳入 `CONFIG.roommates.damageMult` 避免挂机局被人机抢杀。
   - 梦魇压力升级放慢约 40%（`pressureXpForLevel` 差值严格递增至 `8520`），单房进攻换房窗口拉长并随机化为 `[36, 74]` 秒（仅在进入攻门状态后计时，仍允许换房）。

3. **纯试剂非炮台生态、更贵炮台/物资、方案 B 门回血与后期超标数值（`src/content/towers.js`、`src/content/config.js`、`src/game/economy.js`、`src/game/build.js`、`src/game/blindbox.js`）**
   - 除冷凝床、层析仪（纯梦能）、炮台（4 主炮系列 + 2 特化炮台 + 2 特殊设施炮台）、门与盲盒外，其余 **11 种常规功能设备**（矿机、取款机、催化台、加速器、棱镜增程仪、冷凝器、通风柜、震荡干扰塔、中和池、焊门臂、荆棘网）及 **5 种非炮台可升级特殊设施** 一律改为 **纯试剂（`dream: 0`）** 建造与升级。
   - 炮台（四主炮 1–6 阶、特化炮台、特殊设施炮台）、层析仪、气密门升级/维修与盲盒（起价 `125` 梦能）全线上调；中后期炮台与梦魇数值梯度同步拉高（满阶单发/联动暴击可达十万至数十万，单局总伤可达数百万至数千万）。
   - 方案 B 气密门自动回血：战时即生效，按门等级由前期 `2%–10%/s`（Lv.1–4）成长至后期 `15.5%–20%/s`（Lv.8–12），脱战满 3 秒后进一步提速至 `4%–22%/s`。

4. **渲染、浮动产能 `[图标]+x`、界面与教程同步（`src/render/room.js`、`src/render/minimap.js`、`src/render/fx.js`、`src/render/layout.js`、`src/render/paint.js`、`src/game/economy.js`、`src/game/combat.js`、`src/game/devices.js`、`src/ui/*.js`、`src/content/tutorial-chapters.js`、`src/tutorial/steps.js`）**
   - 冷凝床、梦晶矿机、层析仪、梦能取款机与持续产出特殊设施上方周期浮动手绘矢量 **`[资源图标]+x`** 徽章（金色梦能菱晶 / 青绿试剂烧瓶，纯数值无“梦能/试剂”文字后缀、零 Emoji），并对画布内可见 AI 宿舍提供只读产能弹出；大额伤害按千/万/十万档位强化字号与配色。
   - 静态/动态绘制东西南北 4 处回血节点与门中门禁建通道；小地图与移动端楼层雷达同步 20 间嵌套房轮廓及 4 处回血点（窄屏自动隐藏拥挤房号）。
   - 难度面板移除目标通关率显示；检查卡适配纯试剂费用/拆除返还；HUD 动态显示当前门级自愈倍率；主菜单、帮助手册与 12 章教程文案全量同步。

5. **测试与守卫（`tests/v6-overhaul.test.js` 及 10 个既有测试文件、`tools/balance-sim.mjs`）**
   - 新增 `tests/v6-overhaul.test.js` 覆盖 84×58 / 20 间双嵌套房与四向回血连通、门中门先破外门、人机纯随机分布、全纯试剂非炮台设施、方案 B 门回血曲线、随机进攻窗口及 `[图标]+x` 浮动产能弹出与只读渲染。
   - 更新既有单元测试以对齐新地图尺寸、20 间宿舍、7 名 AI、纯试剂造价、方案 B 门回血与废除通关率上限契约，无任何削弱核心不变量之改动。

## Scope & Guardrail Notes

- 未改动 `release/v1.0` 分支与 `v1.0.0` 标签（当前分支 `feat/tutorial`），完整保留既有用户未提交改动。
- Security & Dependencies：零新增依赖，零外链资源，零 Emoji 文案，零 DOM 侵入模拟层，渲染与 UI 严格只读 `state`。
- 用户已明确指示“不用验证了”，故跳过浏览器页面实机操作。

## Verification Commands & Observed Results

- `npm run check:all`：PASS（exit 0，`check` + `check:production` 9/9 + `render selfcheck` 284,991 项通过 + `test:unit` **`188 / 188` 通过**，0 失败，0 跳过）。
- 平衡与 Lv.14 人机存活模拟（`tools/balance-sim.mjs --assert` 及强制拖满 Lv.14 探针）：
  - `easy`（10 seeds）：PASS（10/10，avg damage 576.6 万，0 timeout，Lv.14 前最低存活 AI=4，均存 6.5）。
  - `normal`（10 seeds，调优复测）：PASS（5/10 = 50%，0 timeout，Lv.14 前最低存活 AI=3，均存 6.3）。
  - `nightmare`（10 seeds）：PASS（3/10 = 30%，avg damage 443.3 万，0 timeout，Lv.14 前最低存活 AI=5，均存 5.8）。
  - `abyss`（10 seeds）：PASS（1/10 = 10%，avg damage 675.4 万，0 timeout，Lv.14 前最低存活 AI=3，均存 5.3）。
  - `normal --afk`（16 seeds）：PASS（**0/16 = 0.0%**，0 timeout）。
  - 强制 Lv.14 存活探针（`normal` / `nightmare` / `abyss` 锁梦魇不早死，测试纯实力生存到满级）：`normal` 至 Lv.13 仍活 3–7 人；`nightmare` 达 Lv.14 时刻仍活 2 人；`abyss` 达 Lv.14 时刻仍活 1 人。
- 约束遵守：未改动 `release/v1.0` 分支与 `v1.0.0` 标签。

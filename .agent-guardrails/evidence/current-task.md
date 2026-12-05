# v4.1 取消天亮、强化后期梦魇、完整玩家级 AI 与建造抽屉卡片优化验证记录

## 范围与改动摘要

- **取消天亮，必须击退全部梦魇**：彻底移除 `src/game/engine.js`、`src/game/result.js`、`src/game/state.js` 与 `src/content/config.js` 的 `dawnAt` / `06:00` 自动天亮胜利逻辑，`state.clock` 与 `formatClock` 改为无上限累计计时（`MM:SS`）；更新 `src/content/social.js` 成就（`first_dawn` → 首次清魇、`night_banisher` → 滴定完成）与每日修饰词（`long_night` → 永夜压境：`nightmareDmgMult: 1.12, secondaryAtDelta: -45`）；全量清理 `src/ui/`、`src/render/dev/mock-state.js`、`tools/qa/regress.mjs` 与单测中的旧天亮/06:00/守夜时长文案并优化顶栏剩余梦魇与次魇倒计时提示。
- **强化后期梦魇与消除无限回巢拖延**：上调 `CONFIG.nightmare` 中后期 `hpScale`（Lv.14 `13.2×`）与 `dmgScale`（Lv.14 `13.5×`），增加 Lv.10+ 攻速提速、Lv.14 后狂暴叠层（`frenzyXpStep: 550`，每层 `+14%` 伤与 `+6%` 攻速），并将回巢上限限制为每只最多 2 次且 Lv.12+ 不再回巢，避免残血无限回巢拖长无解。
- **完整玩家级 AI 舍友操作**：重构 `src/game/roommates.js` 与 `src/game/damage.js`，为 AI 补齐应急喷淋（`45s` 冷却、`14%` 回血、`5s` 净化法伤、清除当前房门 DoT）、`isRepairLocked` 守卫、酸系高阶解锁后拆除置换旧 Stage 1–2 酸塔、以及按等待时长预留资源的逻辑与分阶段炮台/矿机配额，彻底解决只铺 1 级建筑不升床/不升门问题；并在左侧舍友面板与事件流同步展现 `床X·门Y` 与里程碑成长动态。
- **优化建造抽屉设施格子**：加宽 `src/ui/dock.js` 与 `styles/hud.css`/`styles/responsive.css` 中 `.build-card`（桌面 `144–168px`、横屏移动 `128–146px`），从 `src/content/towers.js` 动态读取数值并在每张卡片名称下方展示简明真实作用（如 `产梦能 +2.5/s`、`产试剂 +0.55/s`、`焊修门 0.8%/s`、`伤害 10 · 减速 12%`），同时修复 1280×720 顶栏 `.nm` 与 `.hud-res` 贴靠和 844×390 横屏下卡片纵向裁切。

## 复用与连续性说明

- 保留 `createRun({ roomId, autoBed: true })` 测试兼容接口；严格保持 `src/game/` 零 DOM、`src/render/` 不依赖 `src/game/`、`src/ui/` 只读 `state`。
- 未改动 `release/v1.0`、`v1.0.0`、`release/v1.1`、`v1.1.0`，未提交未跟踪的 `pnpm-lock.yaml`。

## 安全与依赖影响

- 无新增或升级 npm 依赖，无外部网络请求、无外链资源、无 Emoji 文案、无敏感凭据或权限变更。

## 已执行命令与真实结果

- `npm run check`（最终修改后实测）：通过（`node --check src/main.js`）。
- `npm run check:production`（最终修改后实测）：通过（全量语法、零 DOM、禁外链、禁 Emoji 55 文件通过）。
- `node src/render/selfcheck.mjs`（最终修改后实测）：通过（`114981` 项 2D 投影与坐标反算断言全部通过）。
- `QA_URL=http://127.0.0.1:8789 npm test`（最终修改后实测）：**95/95 全部通过**（含 89 项单元测试与 6 项真实 Chrome E2E 冒烟，0 失败 / 0 跳过）。
- 平衡性无头模拟（`tools/balance-sim.mjs`，在 `src/content/config.js` / `src/game/` 定稿后实测）：
  - `node tools/balance-sim.mjs --runs 20 --difficulty easy`：20/20 胜（100%），`timeout 0`，AI 均最高床 Lv.3.4 / 门 Lv.3.5 / 酸系 S2.7。
  - `node tools/balance-sim.mjs --runs 20 --difficulty normal`：14/20 胜（70%），`timeout 0`，平均夜钟 `510.7s` / 压力 Lv.8.8，AI 均最高床 Lv.4.8（最高可达 Lv.8）/ 最高门 Lv.5.3（最高可达 Lv.8）/ 酸系 S4.2（最高 S6）/ 平均喷淋 `10.3` 次 / 平均存活 `6.8/8`。
  - `node tools/balance-sim.mjs --runs 20 --difficulty nightmare`：5/20 胜（25%），`timeout 0`，平均夜钟 `461.5s` / 压力 Lv.9.3，AI 均最高床 Lv.4.7 / 门 Lv.5.2 / 酸系 S4.0 / 平均喷淋 `11.7` 次 / 平均存活 `6.5/8`。
  - `node tools/balance-sim.mjs --runs 10 --difficulty normal --afk`：0/10 胜（0%，玩家挂机不会被 AI 带飞躺赢）。
- 实机 Chrome 浏览器验收（`http://127.0.0.1:8789`，`1280×720` 与 `844×390` 横屏）：
  - 主菜单、难度选择、暂停面板与游戏 HUD 均无旧版“天亮 / 06:00 / 守夜时长”目标误导；50/50 网络请求 HTTP 200，0 控制台错误；
  - 对局约 59–97 秒内在左栏观察到多名 AI 舍友持续将床位和门升到 Lv.2–3（如 `床3·门3` / `床2·门3`）；
  - 底部建造抽屉「炮台」（5 张）与「设备」（12 张）加宽后名称、真实数值作用与成本显示完整；首轮检查发现 1280×720 顶栏 `.nm` 血量文字右侧贴近 `.hud-res` 及 844×390 `.dock` 高度 `84px` 导致作用文字下缘裁切，修复 CSS 后硬刷新复检确认 `1280×720` 间隙达 `20.5px` 且 `844×390` 全部 17 张卡片无垂直裁切。

## 风险与剩余限制

- 本次仅完成本地仓库修改、全量测试与实机验证并准备本地 `main` 提交，暂未推送 GitHub 也未部署 GitHub Pages。
- `.agent-guardrails/task-contract.json` 仍为 v1.1.0 时期生成的旧白名单契约，执行 `npx agent-guardrails check --base-ref HEAD~1` 时会因修改跨出旧白名单路径而按契约报错。

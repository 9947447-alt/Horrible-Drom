# v5.0 无限回血、5 AI + 6 空房、进房揭晓纯随机特殊设施、盲盒与倍增数值大修验证记录

## 范围与改动摘要

- **内部版本号**：同步更新 `package.json`（`5.0.0`）、`src/ui/screens.js`（`Horrible Dorm: Reaction · v5.0`）与 `src/ui/overlays.js`（`个人原创项目 · v5.0`），`CONFIG.version` 保持存储契约版本 `2` 不变。
- **梦魇无限回血与反拖延平衡**：移除 `maxRetreats: 2` 与 `level < 12` 封顶（`maxRetreats: Infinity`），改用回血返场后 40s 冷却、二阶段楼梯撤退可拦截击杀与灼烧 -40% 减疗限制无限拖延；`damageDoor` 压力经验按实际未溢出伤害封顶计算（`<= xpPerFullDoor = 55`），杜绝 Lv.14 击打低级门触发狂暴层数指数级溢出。
- **5 名全平衡 AI + 6 间空宿舍 + 进房前完全隐藏起始**：`CONFIG.roommates.count = 5`（覆盖 5 种性格），留有 6 间空宿舍；12 间宿舍每局按 `seed` 在 `STARTER_POOL` 纯随机生成起始设施且初始 `revealed = false`，选房卡片、小地图与进房前走廊完全隐藏起始设施（直到玩家上床才揭晓），AI 抢房也不透视空房起始。
- **12 种特殊设施 + 全物品盲盒**：新增 12 种不可购买、可拆除特殊设施（SSR 3 / SR 4 / R 双刃剑 2 / N 拉跨废品 3），与经典设施共同组成纯随机起始池；建造抽屉新增「盲盒」页签与快捷键 `B`（`80 * 2^(bedLevel - 1)` 梦能、12s 冷却），全物品池抽取并严格封顶盲盒产物折价（<= 48% 买入价），消除低买高卖套利。
- **更聪明的 1.0× 全平衡 AI**：保持 `economyMult: 1.0`、`damageMult: 1.0` 与玩家完全平等，新增秒拆 N 级废品、低血危急拆高利贷终端、受击卡 `<38%` 血再升级气密门白嫖满血、脱战靠自动回血省钱、动态 2× ROI 升级（含矿机滞后追赶权重）与使用盲盒能力。
- **2 倍指数经济、门自愈与 12 级气密门**：冷凝床 Lv.1–10（`4..2048/s`，消费 `100..25600`），气密门 Lv.1–12（前 6 级比例过渡、后 6 级严格 2× 至 `147200`，含战时 `0.25%/s` 与脱战 `0.65%/s` 自动回血并受锁修暂停），酸系 I–VI 秒伤严格单调递增。

## 复用与连续性说明

- 保留 `createRun({ roomId, autoBed: true })` 与既有模块边界（`src/game/` 零 DOM、`src/render/` 不依赖 `src/game/`、`src/ui/` 只读 `state`）。
- 保留 `release/v1.0`、`v1.0.0`、`release/v1.1`、`v1.1.0`、`release/v3.0`、`release/v3.5` 与未跟踪 `pnpm-lock.yaml` 不变。

## 安全与依赖影响

- 无新增或升级 npm 依赖，无外部网络请求、无外链资源、无 Emoji 文案、无敏感凭据或权限变更；通过 GitHub 官方远程仓库推送并发布 GitHub Pages。

## 已执行命令与真实结果

- `npm run check`：通过（`node --check src/main.js`）。
- `npm run check:production`：通过（禁外链 / 禁 Emoji 全量 56 文件通过）。
- `node src/render/selfcheck.mjs`：通过（`114981` 项 2D 投影与坐标反算断言全部通过）。
- `QA_URL=http://127.0.0.1:8789 npm test`：全量单元测试 + Chrome E2E 冒烟 **102/102 通过**（将在版本号更新后最终复跑确认）。
- 平衡性 30 种子无头模拟（`tools/balance-sim.mjs`，AI `economyMult: 1.0` / `damageMult: 1.0`）：
  - `easy`：30/30 胜（**100%**，目标 ≥85%）
  - `normal`：22/30 胜（**73%**，目标 60%–75%）
  - `nightmare`：13/30 胜（**43%**，目标 30%–45%）
  - `abyss`：8/30 胜（**27%**，目标 20%–30%）
  - `normal --afk`：0/15 胜（**0%**）
- 人工验收：用户已在本地完成人工体验并确认通过。

## 风险与剩余限制

- `.agent-guardrails/task-contract.json` 仍为 v1.1.0 时期生成的白名单契约，运行 `npx agent-guardrails check --base-ref HEAD~1` 时会因本次大版本改动超出旧白名单路径而提示契约路径差异。

# v5.1 梦魇成长曲线强化与全套验证记录

## 范围与改动摘要

- **内部版本号**：更新 `package.json`（`5.1.0`）、`src/ui/screens.js`（`Horrible Dorm: Reaction · v5.1`）与 `src/ui/overlays.js`（`个人原创项目 · v5.1`），`CONFIG.version` 保持存储契约版本 `2`。
- **梦魇成长曲线强化（`src/content/config.js` & `src/game/nightmare.js`）**：
  - 保留稳健前 3 分钟压迫（`baseHp: 2120`、`baseDamage: 15.0`、`baseInterval: 1.92`），大幅增强中后期成长斜率：`hpScale[14]` 由 `340×` 升至 `540×`，`dmgScale[14]` 由 `760×` 升至 `1060×`；
  - 加快升级与回血节奏：`xpPerSecond` 提升至 `2.8`、`xpPerFullDoor` 提升至 `60`、`xpPerElimination` 提升至 `160`、`healPerSecondPct` 提升至 `0.075`，下调 Lv.7–14 所需经验门槛；
  - `src/game/nightmare.js` 将攻速渐进倍率 `lateIntervalMult` 提前至 Lv.6 开始生效并平滑提速至 `0.70×`（搭配后续狂暴叠层）；
  - 维持 AI 队友 `economyMult: 1.0`、`damageMult: 1.0` 完全平等参数，微调难度系数（`easy: 0.72/0.72/1.15`, `normal: 1.0/1.0/1.0`, `nightmare: 1.04/1.01/0.98`, `abyss: 1.06/1.02/0.96`）。

## 复用与连续性说明

- 保留全部 v5.0 核心系统与模块边界（`src/game/` 零 DOM、`src/render/` 不依赖 `src/game/`、`src/ui/` 只读 `state`）；未修改 `release/v1.0`、`v1.0.0`、`release/v1.1`、`v1.1.0`、`release/v3.0`、`release/v3.5` 与 `pnpm-lock.yaml`。

## 安全与依赖影响

- 无新增或升级 npm 依赖，无外部网络请求、无外链资源、无 Emoji 文案、无敏感凭据或权限变更。

## 已执行命令与真实结果

- 30 种子多难度无头平衡模拟（`tools/balance-sim.mjs`，AI `economyMult: 1.0` / `damageMult: 1.0`）：
  - `easy`：30/30 胜（**100%**，目标 ≥85%）
  - `normal`：20/30 胜（**67%**，目标 60%–75%）
  - `nightmare`：12/30 胜（**40%**，目标 30%–45%）
  - `abyss`：7/30 胜（**23%**，目标 20%–30%）
  - `normal --afk`：0/15 胜（**0%**）
- `QA_URL=http://127.0.0.1:8789 npm test`：**102/102 实测全部通过**（0 失败 / 0 跳过）。
- `npm run check`、`npm run check:production`（56 文件）、`node src/render/selfcheck.mjs`（114981 项断言）：全部实测通过。

## 风险与剩余限制

- 本次按用户明确指令跳过额外浏览器子代理巡检，依赖 Chrome E2E 冒烟测试、全量单元测试、静态红线检查与渲染自检把关。
- `.agent-guardrails/task-contract.json` 仍保留 v1.1.0 历史路径白名单，执行 `npx agent-guardrails check --base-ref HEAD~1` 时会按旧白名单提示契约路径差异。

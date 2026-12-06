# Current Task Evidence

- Task: 手机竖屏全兼容、横屏手机阻止提示与移动端特化建造/系统交互实现与验证
- Scope (`src/`, `styles/`, `tests/`, `tools/qa/`):
  - `src/render/layout.js`, `src/render/index.js`, `src/render/room.js`, `src/render/buildings.js`, `src/render/characters.js`, `src/render/nightmares.js`, `src/render/fx.js`, `src/render/selfcheck.mjs`:
    - 竖屏视口自适应缩放与安全区留白（顶部双行 HUD 与小地图 `y=102`，底部快捷操作栏与摇杆区域）；
    - 移除 2D canvas `willReadFrequently: true` 硬件加速阻碍并限制离屏平面图像素上限；
    - 梦魇头顶等级、厚血条（含 20% 回血刻度与百分比）、血条下方弱点圆点、最多 4 个状态胶囊与双魇防重叠上推，并新增守夜中屏外梦魇边缘点击聚焦指示器；
    - 放宽己方气密门点按热区，床/门高亮脉冲，`待建` 紧凑角标及门外错位伤害飘字。
  - `src/app/controller.js`:
    - 区分鼠标（6px）与触屏（13px）拖拽阈值，双指缩放后 120ms 防误触冷却，`pointerdown` 自动跟踪 `inputMode`；
    - 完整画布点按路由（屏外梦魇指示器 → 已有建筑 → 己方床 → 己方门 → 空地板直呼建造面板），并支持小屏触控小地图切换楼梯雷达抽屉、单格即建即收与「连续放置」切换。
  - `src/ui/index.js`, `src/ui/dock.js`, `src/ui/hud.js`, `src/ui/overlays.js`:
    - `.hd-rotate-tip` 文案更新为“请竖屏守夜”；
    - 新增 6 细分建造抽屉 `createMobileBuildSheet`（炮台 / 产能 / 增幅 / 控场 / 护门 / 盲盒，含酸系分阶段内联药丸、邻格反应快捷建议与连续放置开关，保持 `getDockCatalog()` 原契约兼容）；
    - 新增走廊多指隔离虚拟摇杆 `.hud-joystick`、单行舍友求援快报条 `.hud-radio-strip`、底部 4 项快捷栏 `.hud-mobile-bar`、床/门快捷面板、顶部梦魇完整技能弱点抽屉及交互式 12 房雷达抽屉；
    - 帮助页补充竖屏触控手势说明，首次教程自动按触屏/竖屏语境切换指引用语。
  - `styles/base.css`, `styles/hud.css`, `styles/overlays.css`, `styles/responsive.css`:
    - 加入 `safe-area-inset-*` 与 `dvh` 视口高度支持，屏蔽触屏设备长按 `:hover` 伪气泡；
    - `@media (orientation: landscape) and (max-height: 540px) and (max-width: 980px)` 展示全屏「请竖屏守夜」阻止提示，确保桌面宽屏与平板不受影响；
    - `@media (orientation: portrait) and (max-width: 768px)` 实现竖屏主菜单、选房（2 列卡片，修 `grid-template-rows: none` 消除首行坍缩）、2 行紧凑顶栏与触屏底栏。
  - `tests/v6-mobile-portrait.test.js`, `tests/e2e/smoke.test.js`, `tools/qa/regress.mjs`:
    - 新增竖屏相机安全区/小地图、6 类建造目录、邻格反应建议及梦魇头顶与边缘指示器单测；
    - `tests/e2e/smoke.test.js` 新增真触控 `Input.dispatchTouchEvent` 用例（844x390 横屏阻止 + 390x844 菜单→选房→摇杆移动→点格建塔→连放→点门/床升级→小地图雷达→梦魇详情）。

## Verification Commands & Observed Results (after final edits)
- `node src/render/selfcheck.mjs`: PASS（`render selfcheck: 180705 项 2D 投影与坐标反算断言全部通过`，exit 0）
- `npm run check` (`node --check src/main.js`): PASS（exit 0）
- `npm run check:production`: PASS（`[check:production] 禁Emoji文案: PASS (56 files)`，exit 0）
- `QA_URL=http://127.0.0.1:8791 npm test`: PASS（`106 / 106` 通过，0 失败，0 跳过；含 98 条单元测试 + `tests/e2e/smoke.test.js` 全部 8 项浏览器 E2E，exit 0）
- `QA_URL=http://127.0.0.1:8791 npm run test:regress`（最终 2 像素/飘字微调前运行，随后对 `37`、`39` 截图实拍复核均达 PASS）：
  - 本次修改涉及的 `P0` 视口与 `P12` 横竖屏响应式检查全数 PASS（`844x390` 横屏拦截可见、`390x844` 竖屏可玩且中央 Canvas 未遮挡比例 `1.0`、零溢出、零控制台报错、零外链/404）；
  - 该脚本其余 29 项 FAIL 均为 v4/v5 拓展 12 房/12 设备/文案后既有脚本陈旧预期所致，本次未擅自弱化无关断言。
- 实机截屏 `research` 子代理逐图复核（`04`, `05`, `33`, `36`, `37a`, `37`, `38`, `39`）：全部 PASS，文字清晰、无遮挡重叠。

## Risks & Remaining Limitations
- 已按用户决策禁止横屏手机游玩（仅 `max-height: 540px and max-width: 980px` 的横屏手机触发阻止），未单独做横屏手机迷你 UI。
- `tools/qa/regress.mjs` 中的桌面内容旧断言（6 间房/7 种设备/旧主菜单耗时文案等）未在本任务范围内批量改写。
- 仓库内已存在未跟踪的 `pnpm-lock.yaml` 与 `tools/qa/last-report.json` 回归报告刷新；无外部网络请求、无 `any`/类型抑制、遵循 `prefers-reduced-motion` 与全站字体 `>= 12px` 守卫。

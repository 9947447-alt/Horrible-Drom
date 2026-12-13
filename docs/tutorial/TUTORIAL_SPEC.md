# 新手教程冻结规格（TUTORIAL_SPEC）

版本：spec-1（2026-12-13 冻结，变更须先改本文件并注明原因）
适用：Horrible-Drom-v3-p2 v6.1.0
原则：教程是游戏的「只读观察层 + 引导层」，不得改变正常对局的模拟结果；教程局用独立参数，不污染正常难度数值。

## 1. 模块划分

- src/tutorial/steps.js：教程步骤与章节的纯数据定义（id、标题、正文、完成条件引用、高亮目标引用）。只导出数据与查询函数，不 import DOM。
- src/tutorial/state.js：教程状态机（未开始/进行中/已完成/已跳过、当前步骤、已触发提示集合）。纯逻辑，可在 node --test 中直接测。
- src/tutorial/triggers.js：把游戏事件映射为教程推进信号的纯函数层。只读游戏状态，不写游戏状态。
- src/ui/tutorial.js：气泡、高亮、章节页等 DOM 呈现。只读教程状态机输出。
- src/core/storage.js：存档扩展 tutorial 字段（见 §5），向后兼容旧存档。

## 2. 步骤数据模型

每个实战步骤至少包含：
- id：全局唯一字符串，如 guide.bed.upgrade。
- chapter：所属章节 id。
- title / body：中文文案（body 可含数值，但数值必须来自 content 导出，禁止手写魔法数与源码漂移；需要展示的数值由代码从 CONFIG/内容表注入）。
- advance：完成条件类型枚举：event（游戏事件）、state（状态谓词）、manual（玩家点「知道了」）。
- highlight：高亮目标引用（UI 元素选择器或画布区域 id），无高亮时为 null。
- skippable：是否允许跳过本步（默认 true）。

章节（图鉴）数据：id、标题、段落数组（text 或 {text, inject} 注入数值）、关联实战步骤 id 列表。

## 3. 状态机规则

- 教程进度只由状态机推进；UI 不得直接改步骤索引。
- 步骤完成条件满足后自动推进；manual 步骤等玩家确认。
- 跳过整段教程后进入正常对局，存档标记 skipped；设置页可重玩（重置到第一步）。
- 同一局内步骤不回退；重玩是新的一次运行。
- 教程局参数：固定种子、简单难度倍率起步、梦魇压力经验倍率降低（具体值在 Phase 3 规格增补中冻结）；教程局不计入 records 战绩与成就。

## 4. 局内上下文提示（L3）

首批提示清单（每条只触发一次，触发后写入存档）：
- hint.door.firstHit：门首次受击 → 提示维修与升门。
- hint.reagent.shortage：因试剂不足建造失败 → 提示试剂来源（层析仪等）。
- hint.nightmare.retreat：梦魇首次回巢 → 提示硫酸减疗克制。
- hint.bed.gateBlocked：升床被门槛拦下 → 提示先升门。
- hint.blindbox.firstOpen：首次开盲盒 → 提示拆除返还规则。
- hint.secondary.incoming：次魇出现前 30 秒 → 提示成型检查。
提示呈现：非阻塞气泡，5 秒自动消失或手动关闭；不暂停游戏（暂停式讲解只用于 L1 实战教程）。

## 5. 存档扩展

storage 存档新增 tutorial 字段：
- guide: { status: 'not-started' | 'in-progress' | 'completed' | 'skipped', stepId: string | null, updatedAt: number }
- hints: { [hintId]: number }（触发时间戳）
- chaptersRead: string[]
旧存档无 tutorial 字段时用默认值补齐；saveSave/loadSave 保持既有签名兼容；新增字段必须有 storage 单元测试覆盖旧存档迁移。

## 6. 文案与数值纪律

- 所有数值（价格、倍率、时间、血量）必须从 src/content 的导出注入，禁止在教程文案里手写数值常量；测试需断言文案注入值与 content 一致。
- 文案语言：中文；术语与游戏内一致（梦能、试剂、冷凝床、气密门、梦魇、反应链、盲盒）。
- 每步 body 不超过 3 句；细节放图鉴章节。

## 7. 测试要求

- tests/tutorial-state.test.js：状态机推进、跳过、重玩、manual 步骤、事件乱序不崩。
- tests/tutorial-content.test.js：步骤 id 唯一、advance 引用合法、注入数值与 content 一致、章节引用完整。
- tests/storage-tutorial.test.js：旧存档（无 tutorial 字段）加载补默认值、新字段往返一致。
- 全部阶段 npm run check:all 必须真实通过；禁止改弱既有测试或检查规则制造通过。

## 8. 非目标

- 不做联网教程、不做视频、不改游戏平衡数值、不改梦魇/舍友 AI 行为。
- 不引入第三方依赖（保持零依赖）。

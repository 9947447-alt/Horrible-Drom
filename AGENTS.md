# Agent 工作规则

非平凡任务按需运行 `npx agent-guardrails plan`；保持修改小且可审查，保留既有用户改动。
未经用户明确要求，禁止移动 `release/v1.0` 或重新打 `v1.0.0` 标签。
完成前真实运行 `npm run check:all` 与 `npx agent-guardrails check --base-ref HEAD~1` 并更新 `.agent-guardrails/evidence/current-task.md`；禁止通过改弱测试或检查规则制造通过。

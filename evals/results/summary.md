# Text eval results

Agent: local deterministic v0 (planner + cart tools; no model credentials).

| Date | Cases | Cart match | Clarification recall | Clarification precision | Task success |
|---|---|---|---|---|---|
| 2026-12-05 | 60 | 100% | 100% | 100% | 96.7% |

The two intentional off-menu cases (`sushi`, `pizza`) count as task failures; the agent reports
suggestions instead of guessing. Production AgentCore/Bedrock results will be added once AWS
credentials and the deployed runtime exist.

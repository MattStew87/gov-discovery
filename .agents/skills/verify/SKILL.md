---
name: verify
description: Verify gov-discovery behavior against the project feature map and report missing runtime coverage.
---

Use [the feature map](features/README.md). Check the entries affected by the change. Use synthetic inputs and a disposable database. Never use production accounts or send messages.

Report each observed end state and its evidence. Mark unavailable journeys as blocked. Until a runnable app exists, only repository checks can pass.

For repository checks, run git diff --cached --check, inspect the staged diff and confirm git check-ignore covers data/private/example.pdf, data/local.sqlite and .env. Check relative links resolve.

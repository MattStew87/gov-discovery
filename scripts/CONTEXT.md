# Startup and verification

- `prepare.mjs` runs before `npm start`. On a fresh checkout it installs the lockfile with dependency scripts disabled. If the existing dependency folder is out of date, show a recovery command. Build the interface locally.
- `codex/` owns a separate pinned npm package. Only the explicit install action can download it. A missing client must leave ordinary discovery usable.
- `verify.mjs` drives Chrome or Edge using temporary SQLite workspaces, generated PDFs, simulated public responses and a simulated Codex account. Keep each run under `.work/check-*/`.

Read [the verification guide](../.agents/skills/verify/SKILL.md). Run `npm run verify`, inspect the latest desktop and phone captures, and check the one-command start from a clean source archive when installation changes.

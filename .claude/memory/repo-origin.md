---
name: repo-origin
description: This repo continues packages/kendo-grid-server from the sleep-written/bleed-believer monorepo; its code started identical to v0.1.0 (5e16756)
metadata:
  type: project
---

This repo is the continuation of the package that lived in the monorepo
https://github.com/sleep-written/bleed-believer/tree/master/packages/kendo-grid-server.
Work from 2026-12-11 onwards is the continuation of that development here.

As of 2026-12-11 (commit `d4c485b`), the library code (`src/` without tests) and `README.md` are
identical to the monorepo at `5e16756` ("v0.1.0", the `gitHead` in `package.json`; published to npm as
0.1.0). The only differences are standalone setup and tests:

- `package.json` (own scripts, devDependencies no longer hoisted from the monorepo), `tsconfig.json`
  (no `extends` to the monorepo root), `.gitignore`, `LICENSE`, `package-lock.json`.
- Tests moved from ava to `node:test` and placed next to the files they cover.

**Why:** Stated by the user when moving the package to its own repo.
**How to apply:** For history or behaviour before this repo, look at the monorepo package. To compare
with the published version, diff against `5e16756`. Do not port new changes back to the monorepo
unless asked.

---
name: branching
description: Commit directly on master (no feature branches) until the repo has its first git tag; then ask how to branch
metadata:
  type: feedback
---

Work and commit directly on `master`, without creating feature branches, while the repo has no git tags.

**Why:** The user decided on 2026-12-11 to work on `master` "hasta que en este repo aparezca el primer tag".
**How to apply:** Before committing, run `git tag -l`. Empty → commit on `master`. If any tag exists, this rule no longer holds: ask the user how to branch before committing. Commit messages follow [[commit-style]].

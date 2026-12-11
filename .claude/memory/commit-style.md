---
name: commit-style
description: Commit message format for this repo: a title (generic "Minor changes:" for unrelated changes, specific when all are related) plus a short dash list of the changes
metadata:
  type: feedback
---

Commit messages follow this format:

- **Title:** if the changes are unrelated to each other, a generic title such as `Minor changes:` is enough. If all the changes are related, the title must be specific to what they do together.
- **Body:** one dash-list item (`- `) per change covered by the commit; each item specific, concrete and as short as possible.
- **Trailer:** keep the `Co-Authored-By: Claude ...` line at the end, after a blank line (confirmed by the user).

```
Minor changes:

- Convert tests from ava to node:test
- Add .claude config with the bleed-believer-di skill

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
```

**Why:** The user's stated convention for this repo (2026-12-11).
**How to apply:** Every commit written in this repo. Group the changes first, to decide whether a specific title fits.

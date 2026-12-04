# Record closure of the deferred bulk-delete feature (#16 / PR #17)

Issue: #37
Requirements-SHA256: ccdd7c71da3d98b70da6634c70c1965fabd55c652caf831142a81f1607c9eec6

## Goal
Record in the project documents that the deferred app feature (issue #16 / PR #17, bulk delete of completed tasks) was closed without merging at the owner's request, instead of describing it as pending or on hold. Only documentation and the static presentation page change; the app, tests and workflows stay untouched.

## Acceptance criteria
- docs/FINAL_PROJECT.md, docs/AUTOMATIC_REVIEW.md, docs/HARDENING_RESULTS.md, docs/PRESENTATION.md, docs/TASKS.md and the published public/presentation.html state that PR #17 and issue #16 were closed without merging, and no longer say they are on hold or open.
- Historical verification records for #16/PR #17 (rerun, metadata removal and recovery) are kept as they were observed.
- The docs/TASKS.md item for this feature is checked as closed, not left as an open item.
- Unit and E2E tests pass.

## Design
Edit the sentences that call #16/PR #17 on hold or open so they say it was closed without merging on 2026-12-04 and that the head branch ai/issue-16 was deleted. The issue table row, the out-of-scope bullet, the "not yet proven" list, the hardening result closing paragraph, the presentation limitation and demo notes, the TASKS item and the matching two lines of public/presentation.html (the table row and the limitation bullet) are updated. Observed facts about the rerun (run ids, head 7aeeef3, 11/11 checks) are not rewritten. Where the presentation demo showed PR #17 as an open PR, it now says the closed PR page is shown.

## Test plan
Unit: the existing Jest suite, including the presentation document tests, must pass unchanged. E2E: the app is not modified, so the existing Playwright suite must still pass.

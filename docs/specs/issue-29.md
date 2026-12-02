# Harden the evidence report and close out final-project records

Issue: #29
Requirements-SHA256: 33e8694969799765a069804dcc754cd375b9987d7a4e749b30b25422ab99519d

## Goal
Make the evidence report refuse to guess when provenance is unresolved, render GitHub data safely, document it for operators, and record the verified Evidence report run in the checklist and task list without changing the app or Pages deployment.

## Acceptance criteria
- When the workflow path of a same-named GitHub Actions check cannot be resolved, the CI result of that job is reported as `unknown` instead of falling back to an older passing check.
- PR titles are escaped in the Markdown report and the Actions summary so links, images and formatting in GitHub data appear as literal text.
- `docs/OPERATIONS.md` describes how to run the `Evidence report` workflow and read its artifact.
- `docs/PRESENTATION.md` marks the spec-to-merge evidence item complete, citing the verified Evidence report run 46828601806, and `docs/TASKS.md` marks #20 done and keeps #23, #21 and #16/#17 open.

## Design
In `automation/evidence.cjs`, `checks` stops treating a failed workflow-run lookup as "another workflow": a lookup error for a candidate named check makes that job's result `unknown`; only a successfully resolved path that differs from `.github/workflows/ci.yml` skips the candidate. `toMarkdown` escapes Markdown-significant characters in titles before collapsing whitespace. Documentation changes are limited to the three files above. Wording about the main-update ruleset is not touched here; aligning it with the review prompt is a separate change.

## Test plan
Unit: a newer same-named check whose workflow lookup fails yields `unknown` rather than the older success; a title containing brackets, parentheses, backticks and an image link renders as literal text in one table row. Existing evidence tests keep passing. E2E: the existing suite is unchanged and must still pass because the app is not modified.

# Final project scope and automated evidence

Issue: #20
Requirements-SHA256: 2a9e143bb375a0eaf6ce4bc759acb0341714b91b95fe6443081aedc0febaef61

## Goal
Define Small Steps as the final project, replace stale execution records with the facts that now exist, and produce an evidence report from GitHub data instead of hand-written claims, without changing the app or the Pages deployment.

## Acceptance criteria
- A final-project document states the project name, repository, scope, the issue-to-PR task mapping and the operating rules, and marks anything not actually done (presentation, held app feature) as open.
- `docs/TASKS.md` and `docs/PRESENTATION.md` reflect the verified state: the automatic review gate is active, #12/#15 and #16/#17 evidence is stated accurately, and items that were never performed stay unchecked.
- A manually dispatched `Evidence report` workflow uploads a downloadable report that links, for each merged pull request, its issues, the spec commit relative to the first implementation commit, the head CI result, the approval, the merge time and the Pages deployments.
- The report generator is a unit-tested module that reads GitHub data only and cannot change the repository.

## Design
Add `automation/evidence.cjs` exporting `collect({ github, context })` and `toMarkdown(report)`. `collect` lists merged pull requests into the default branch, reads each one's commits and files to decide whether a `docs/specs/issue-*.md` commit comes before the first non-documentation commit, reads the latest CI check results and reviews for the head SHA, and lists Pages workflow runs on the default branch. Missing data is reported as `unknown`, never guessed. Add `.github/workflows/evidence.yml` triggered only by `workflow_dispatch`, with `contents: read`, `pull-requests: read`, `actions: read`, `issues: read`, which runs the module from the default branch and uploads `evidence-report.json` and `evidence-report.md` as an artifact kept for 14 days. Add `docs/FINAL_PROJECT.md` and update `docs/TASKS.md`, `docs/PRESENTATION.md` and `docs/OPERATIONS.md`. #23 stays open for the held #16 run; this change records only the evidence that exists.

## Test plan
Unit: `collect` with mocked GitHub responses covering a spec-first PR, a PR whose spec commit is late, a failing CI head, a missing review and a missing Pages run (reported as unknown); `toMarkdown` output; workflow structure (dispatch-only trigger, read-only permissions, artifact upload, default-branch module). E2E: the existing suite is unchanged and must still pass because the app is not modified.

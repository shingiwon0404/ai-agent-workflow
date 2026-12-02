# Activate the automatic PR review gate

Issue: #26
Requirements-SHA256: 29c9c96ea66f99d0e05ebbcab82024072588fc1f2f693577b48dd15a82889396

## Goal
Turn on the automatic PR review that stage 1 (#18, PR #25) merged inert, without changing the app, its storage behavior or the working Pages deployment.

## Acceptance criteria
- A default-branch `pr-review.yml` runs the trusted review for PR metadata events, CI completion, issue edits, pushes to main, the 30-minute sweep and main-only dispatch.
- The Issue agent `release_review` job calls the shared `review-one.yml`, so a bot-authored maintenance PR receives Issue linkage, Spec first and Review gate from the same trusted module.
- CI report artifacts carry the run attempt in their names, so retrying a job never fails on a duplicate artifact name, and the review gate reads each report from the attempt of the job that succeeded.
- Documentation states that automatic review is active, removing the stage 1 inert-install notice and the one-time exception wording.

## Design
Add `.github/workflows/pr-review.yml` (discover job plus a matrix calling `review-one.yml`) and replace the inline `release_review`/`release_verdict` jobs in `issue-agent.yml` with a call to `review-one.yml`; both were validated as a tested branch in stage 1. In `ci.yml`, name the unit and E2E report artifacts `unit-report-<run_id>-<run_attempt>` and `e2e-report-<run_id>-<run_attempt>`. In `ciState`, find the latest attempt whose Unit and E2E jobs both succeeded, take reports named for that attempt, require both for a fresh run, and keep the rule that only aged runs may lack them. Update `docs/AUTOMATIC_REVIEW.md`, `docs/OPERATIONS.md` and `docs/TASKS.md`. The activation PR itself is still judged by the legacy release review on main, because pull request events for new workflow files run the default-branch definitions; native owner approval remains required.

## Test plan
Unit: workflow structure of `pr-review.yml` and the `issue-agent.yml` caller, attempt-specific artifact names, `ciState` choosing the successful attempt (including a partial rerun and a retried job), fresh-run missing report, aged run without reports. E2E: existing suite unchanged. Remote: after merge, open a PR and confirm the automatic Review gate, Issue linkage and Spec first appear, then confirm Pages still serves.

# Wake the automatic PR review when a bot-dispatched CI finishes

Issue: #32
Requirements-SHA256: 5a133983bd233f42eb7cf08bba6e8d9087105a8283e2a121c23bcffe6b447f0c

## Goal
Remove the manual "Automatic PR review" dispatch after every bot-created PR. The Issue agent already dispatches CI with `workflow_dispatch`; when that CI completes, the agent must also dispatch the review for the PR, using only the existing trusted `pr-review.yml` entry point on the default branch.

## Acceptance criteria
- Root cause is documented from run history: `workflow_run` runs of `pr-review.yml` exist only for CI runs started by the owner (push to main, owner-approved pull_request); no review run follows any CI run whose actor is github-actions[bot], because events created with the repository token do not start further workflows other than `workflow_dispatch`.
- After the Issue agent (normal path and manual release path) dispatches CI, a new job waits for that CI run for the exact tested SHA to complete, then dispatches `pr-review.yml` on the default branch with `pull_number` and `expected_sha`.
- The wake-up does nothing when the branch no longer points at the tested SHA, when no open same-repository PR exists for the branch, or when the CI run does not appear/complete within the time limit; a scheduled review still covers those cases.
- The review's own checks are unchanged: the review still runs only default-branch code, validates `expected_sha`, requires CI success itself, and external forks stay excluded. No new write permission is given to candidate code; the waiting job runs only default-branch code with `actions: write` and read access elsewhere.
- Unit tests cover waiting, dispatching with the right inputs and each no-op case. `docs/AUTOMATIC_REVIEW.md` and `docs/TASKS.md` state the cause and the fix, and mark the post-merge observation as pending until actually seen.

## Design
Add `automation/wake-review.cjs` exporting `wake({ github, context, core, branch, sha, number, sleep, intervalMs, timeoutMs })`. It receives the instant at which the dispatching job called `createWorkflowDispatch` for CI (a job output, `since`), resolves the open PR (given `number`, or the open same-repository PR whose head is `branch`), re-checks the branch head equals `sha`, then polls `ci.yml` runs filtered by `head_sha`, `event: workflow_dispatch`, created at or after that instant (minus a small clock-skew allowance), so no earlier or unrelated run of the same branch and SHA can stand in for the agent's own run. It waits until every such run is completed and the same completed set is seen on two consecutive polls, and it never dispatches once the time limit has passed, including at the final revalidation. When the newest such run is `completed` it calls `createWorkflowDispatch` for `pr-review.yml` on the default branch with `pull_number` and `expected_sha`; the review conclusion of a failed CI is still recorded by the review gate itself. Timeouts and missing runs end quietly with a notice. `issue-agent.yml` gets two jobs, `wake_review` (after `publish`, only when its CI dispatch step succeeded and did not stop) and `release_wake` (after `release_pr`), both checking out the default branch with read-only contents, `actions: write`, `pull-requests: read`. The `discover`/`review-one` path is untouched.

## Test plan
Unit: `wake` dispatches the review with the PR number and SHA after a completed CI run; keeps waiting while CI is queued or in progress and ignores runs created before the agent run or for another SHA or event; does nothing when the branch moved, no PR is open, or the timeout passes; workflow YAML wires the new jobs with the expected needs, conditions and permissions. E2E: the app is not modified, so the existing E2E suite must still pass unchanged.

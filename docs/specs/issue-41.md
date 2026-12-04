# CI approval waiting and automatic review recovery

Issue: #41
Requirements-SHA256: b4b04763ff703f680f065bca7e6d0684f32765c9447fbe5ae2999713791cf35d

## Goal

Keep Review gate pending while GitHub requires approval to execute CI, and automatically resume review when the same latest official CI has been approved and rerun. Review and wake-up must use the same policy without weakening the exact-head, trusted-code or test-evidence boundary.

Observed case: PR #40 at `6745c798f07a0197db4761a2e22355d2ae920c95`. Dispatch CI 47276999905 succeeded, but newer PR CI 47277001165 attempt 1 ended `action_required`. Review 47277327171 treated this as failure. The owner reran CI as attempt 2 and all jobs succeeded, but the previous gate status remained until another review.

## Acceptance criteria

- Approval-required CI is pending with an explicit approval-needed description. Queued and running CI also remain pending. No harness or AI review starts while CI is pending.
- The latest official `ci.yml` run for the exact head SHA, and branch when provided, is selected consistently in prepare, publish and wake-up. Older successful runs cannot override newer approval-blocked runs.
- Successful runs require the existing Unit/E2E jobs and attempt-specific reports. Failed, cancelled, timed-out or otherwise unsuccessful completed runs remain blocking.
- Wake-up retains its own dispatch-time correlation and overlapping-dispatch guard, but also waits for the latest official CI. Same-ID reruns are identified by `run_attempt`, status and conclusion.
- CI is checked again immediately before review dispatch and verdict publication. A newly pending CI leaves the gate pending and cannot publish success.
- Branch movement, PR closure, deleted branches, timeout and verification errors retain their existing blocking/quiet-skip behavior as appropriate. No new candidate-code privileges or workflow credentials.
- Existing CI-completion events and scheduled review remain recovery paths after the bounded wake-up timeout.
- Add meaningful regression coverage and pass existing Unit and E2E suites. Update current operating documentation with approval/rerun behavior.

## Design

1. Add trusted `automation/ci-policy.cjs` with a shared official-run selector, run-state classifier, report validator and `inspectCI(github, context, sha, { branch })`. Return `{ state, reason, description, runId, runAttempt }`. `action_required` is pending regardless of its completed status; queued/running runs are pending; unsuccessful terminal conclusions fail. Preserve latest-job selection across partial reruns, attempt-specific reports and the existing retention rules.
2. Keep the exported `review.cjs` `ciState` string wrapper and `ciReportsPassed` for existing callers/tests. Prepare and publish use the detailed shared inspection to show the reason. Pending inspection at publication is pending when the other review/harness guards pass; actual failures and invalid evidence still fail closed.
3. Wake-up retains the original same-branch/SHA/time filtered dispatch query and all-overlap wait. It additionally calls the shared inspection for the same branch and SHA. Both must settle before dispatch. Require two consecutive identical signatures including run IDs, attempts, statuses/conclusions and shared inspection state. Re-inspect CI, PR and branch immediately before dispatch; if CI changed, continue waiting within the deadline.
4. Keep `workflow_run`, issue/PR events and 30-minute scheduled review unchanged. They re-evaluate current GitHub state, including rerun attempts, and recover after a wait timeout. Wake-up continues to use trusted default-branch code with its existing permissions.

## Test plan

### Unit

- Existing successful/failing CI, report expiry, missing reports and partial reruns must keep their behavior after extraction.
- New approval-blocked PR run overrides older successful dispatch, returns pending and avoids job/report reads and AI work.
- Prepare displays approval waiting; publish cannot approve when CI becomes approval-blocked or running after AI review.
- Wake-up waits through approval-required → same-ID attempt 2 queued/running → successful completion, and dispatches exact PR/SHA only once.
- Failed/cancelled/timed-out reruns trigger reevaluation but cannot approve. A newly pending CI during final inspection restarts waiting. Attempts changing between stable polls reset confirmation.
- Preserve existing dispatch-time, overlapping-run, branch movement, PR closure, deleted branch and deadline regressions; add a branch change during approval waiting.
- Compile workflow inline scripts and retain privilege-boundary checks.

### E2E

The app is unchanged. Run the existing Chromium suite on the Pages mount (`TEST_BASE_PATH=/ai-agent-workflow`) to prove service and presentation behavior remains intact. Real GitHub approval/rerun observation after main publication is a separate operational verification; mock tests do not claim that it has occurred.

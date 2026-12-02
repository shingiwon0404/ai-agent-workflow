# Align review prompt and release PR wording with the actual main protection

Issue: #33
Requirements-SHA256: 28fcb78ccc00e02c457fce28ff064ff75d05e11a7a06f76640b8e9d8aeac176a

## Goal
Make the independent reviewer prompt and the release PR body describe the main protection that is actually configured, so documents that describe the removed "Restrict updates" rule are no longer rejected. The wording is verified from the repository settings: the ruleset "Owner-controlled main updates" is active but has no rules enabled (Restrict updates is off), and the classic branch protection on main requires a pull request, one approval, review from Code Owners, the checks Unit tests, E2E tests, Issue linkage, Spec first and Review gate, up-to-date branches, conversation resolution, and does not allow bypassing.

## Acceptance criteria
- The prompt written by `automation/review.cjs` and the release PR body in `.github/workflows/issue-agent.yml` no longer claim owner-only main updates.
- Both state the boundary as required checks plus one native CODEOWNERS approval, with the owner merging personally.
- `docs/OPERATIONS.md`, `docs/AUTOMATIC_REVIEW.md` and `docs/FINAL_PROJECT.md` describe the same protection, and the matching `docs/TASKS.md` item is checked.
- Unit and E2E tests pass.

## Design
Replace the phrase "Native owner approval and owner-only main updates remain the authorization boundary" in the review prompt with a statement that the required checks and one native CODEOWNERS approval, followed by a personal owner merge, are the authorization boundary and that the absence of an update restriction is not a defect. Replace "owner-only main updates remain enforced" in the release PR body the same way. Documentation drops the "owner User account only" claim and states the verified settings, including that an active ruleset with no rules exists and that the owner decided to leave Restrict updates off. The workflow change is limited to the one PR body line; `pr-review.yml` is untouched.

## Test plan
Unit: a test asserts the generated review prompt mentions the required checks and native CODEOWNERS approval and does not contain "owner-only"; a workflow test asserts the release PR body text does not contain "owner-only". Existing unit tests keep passing. E2E: the app is not modified, so the existing suite must still pass.

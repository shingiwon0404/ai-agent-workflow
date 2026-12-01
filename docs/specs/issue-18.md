# Trusted PR governance and independent review

Issue: #18
Requirements-SHA256: dcc7e2452554eb79c9b0e1f6c13f4b62a7cc25f4f32dfee22683ec1b7fa96495

## Goal
Fulfil the registered scope for issue #18 and the user-approved workflow implementation plan.

## Acceptance criteria
- All outcomes in the registered issue are implemented and reviewable with linked execution evidence.
- Existing task behavior, storage recovery and automated coding workflow remain covered.

## Design
Validate current PR metadata and linked issues for PR events, CI dispatch, reviews and issue edits. Require a docs-only issue spec commit before code. Run an independent read-only Codex reviewer in a separate runner; publish verdict only after rechecking SHA and requirements. Require Issue linkage, Spec first and Review gate statuses alongside Unit/E2E. Require one native code-owner approval in addition to the independent Review gate. Manual maintenance routes skip the coding agent. Bootstrap the new trusted policy through an explicit maintenance dispatch of the existing issue-agent workflow.

## Test plan
Unit: policy error paths, identity validation, workflow syntax and scorecard data mapping. E2E: task behavior and repository-subpath assets, keyboard focus, persistence and Pages publication. Remote CI and read-only review must pass before merge. For presentation delivery, record actual evidence only after the user presents.

## Native enforcement amendment
The GitHub Actions app identity is shared across workflows. Require one native code-owner approval for @shingiwon0404 using default-branch CODEOWNERS, dismiss stale approvals, and retain the five required checks. Candidate workflows cannot impersonate that owner. A local owner-authorized merge controller verifies current issues, historical specs, canonical CI and actual independent-review artifacts immediately before approval/merge; owner credentials never enter Actions. Initial installation is the sole explicit bootstrap exception while the base branch has no CODEOWNERS: the independent reviewer may approve the owner-authored initial PR after the source review passes. Subsequent bot PRs require owner approval, submitted by a person or the owner-authorized local agent after independent review. Actual human review is never claimed for agent approvals. Bind CI dispatch checkout to the dispatched run SHA and require PR/SHA inputs together. Verify current change-request reviews before bootstrap publication.

# Trusted PR governance and independent review

Issue: #18
Requirements-SHA256: dcc7e2452554eb79c9b0e1f6c13f4b62a7cc25f4f32dfee22683ec1b7fa96495

## Goal
Fulfil the registered scope for issue #18 and the user-approved workflow implementation plan.

## Acceptance criteria
- All outcomes in the registered issue are implemented and reviewable with linked execution evidence.
- Existing task behavior, storage recovery and automated coding workflow remain covered.

## Design
Validate current PR metadata and linked issues for PR events, CI dispatch, reviews and issue edits. Require a docs-only issue spec commit before code. Run an independent read-only Codex reviewer in a separate runner; publish verdict only after rechecking SHA and requirements. Require Issue linkage, Spec first and Review gate statuses alongside Unit/E2E. Keep approval count zero with the mandatory review gate. Manual maintenance routes skip the coding agent. Bootstrap the new trusted policy through an explicit maintenance dispatch of the existing issue-agent workflow.

## Test plan
Unit: policy error paths, identity validation, workflow syntax and scorecard data mapping. E2E: task behavior and repository-subpath assets, keyboard focus, persistence and Pages publication. Remote CI and read-only review must pass before merge. For presentation delivery, record actual evidence only after the user presents.

# Final project evidence and scorecard

Issue: #20
Requirements-SHA256: 2a9e143bb375a0eaf6ce4bc759acb0341714b91b95fe6443081aedc0febaef61

## Goal
Fulfil the registered scope for issue #20 and the user-approved workflow implementation plan.

## Acceptance criteria
- All outcomes in the registered issue are implemented and reviewable with linked execution evidence.
- Existing task behavior, storage recovery and automated coding workflow remain covered.

## Design
Define Small Steps as the final project and map scope to registered issues. Update stale #12/#15 and #16/#17 records accurately. Generate a JSON and Markdown scorecard with issue/PR/commit/review/CI timestamps and Pages status using read-only GitHub APIs. Store downloadable evidence artifacts and use immutable spec links in PRs.

## Test plan
Unit: policy error paths, identity validation, workflow syntax and scorecard data mapping. E2E: task behavior and repository-subpath assets, keyboard focus, persistence and Pages publication. Remote CI and read-only review must pass before merge. For presentation delivery, record actual evidence only after the user presents.

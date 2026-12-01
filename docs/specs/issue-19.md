# GitHub Pages publication

Issue: #19
Requirements-SHA256: 76dbe52f5c7fc8b1c874ca89f6b4e5f2d3acb4a104d9938a0700d7c8e778351f

## Goal
Fulfil the registered scope for issue #19 and the user-approved workflow implementation plan.

## Acceptance criteria
- All outcomes in the registered issue are implemented and reviewable with linked execution evidence.
- Existing task behavior, storage recovery and automated coding workflow remain covered.

## Design
Use relative HTML resource URLs. Serve the same public directory under /ai-agent-workflow/ in local E2E tests. A Pages Actions workflow tests a main commit, uploads only public/, and deploys to github-pages after protected main changes. Verify the live application and persistence using a temporary test list.

## Test plan
Unit: policy error paths, identity validation, workflow syntax and scorecard data mapping. E2E: task behavior and repository-subpath assets, keyboard focus, persistence and Pages publication. Remote CI and read-only review must pass before merge. For presentation delivery, record actual evidence only after the user presents.

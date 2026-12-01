# GitHub Pages release design

Issue: #19
Requirements-SHA256: 76dbe52f5c7fc8b1c874ca89f6b4e5f2d3acb4a104d9938a0700d7c8e778351f

## Goal
Publish the existing Small Steps service through GitHub Pages without running a local server.

## Acceptance criteria
- The HTTPS repository URL loads the app, CSS and scripts, and task add/complete/reload/delete works.
- Existing Unit and E2E tests pass; repository-subpath tests reject root-relative assets.
- Independent review and native owner approval precede a protected main merge and tested Pages deployment.
- Workflow governance expansion and issue #16 / PR #17 remain deferred.

## Design
Use relative public asset links and a strict optional repository mount in the development test server. Publish only public/ after tests on the exact main commit. Keep the existing issue coding workflow, with a manual bot-authored release PR and read-only review path so the sole owner can approve the bot PR. The initial release branch is the only pre-main dispatch exception. Native main protection requires tests, review, owner approval and owner-only PR updates; owner credentials stay outside Actions.

## Test plan
Unit: run all existing Jest assertions. E2E: run existing task/storage/recovery/keyboard/mobile tests and add successful CSS/subpath/home-link and root-mount rejection checks. Verify the independent review verdict and native approval, then test the live Pages add/complete/reload/delete flow.
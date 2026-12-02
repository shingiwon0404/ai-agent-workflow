# Automatic PR review and project governance

Issue: #18
Requirements-SHA256: 4921949deb70dddf8f5a589413e0c13194aef59779dc44e91e0ebff52a9ecbf3

## Goal
Make PR review automatic for all current project PRs while retaining the native owner boundary and the working Pages deployment.

## Acceptance criteria
- Trusted default-branch events validate current PR/issue metadata, substantive spec-first history and real Unit/E2E evidence.
- Independent read-only reviewers never receive owner credentials or write tokens. A separate trusted host publishes only a matching SHA/base/body/requirements verdict.
- Duplicate statuses are not rewritten; valid original artifacts are checked before caching and expired proof is renewed.
- Failed checks or requested changes block review, and bot-authored maintenance PRs permit native owner approval.

## Design
Use pull_request_target metadata events, workflow_run CI completion, issue edits and a default-branch sweep. Explicit dispatch is main-only. The privileged jobs check out only trusted main code; the reviewer receives inert diff/spec data in an initialized empty Git repository. Compare immutable base/head commits. Read uploaded JSON reports from the official CI run and protect test tooling/configuration against unapproved candidate changes. Keep native CODEOWNERS approval and owner-only PR main updates as the unforgeable authorization boundary. Reuse the existing bot release-publishing path for manual work and make its review implementation share the trusted module. Older draft PR #22 is superseded only after this tested replacement merges. Semantic design validity remains an independent reviewer/owner responsibility.

## Test plan
Unit: metadata edits, invalid/closed issue links, doc-only design order, frozen spec, CI run/report identity, empty/skipped tests, expired verdicts, verdict format, duplicate status suppression and changed base/head. E2E: preserve all existing app/storage/recovery/keyboard/mobile/subpath checks. Remote: create a bot maintenance PR, pass CI/review/native owner approval, verify automatic triggers with an existing PR and a metadata negative case, and confirm Pages remains usable.
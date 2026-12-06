# Keep the trusted home-link test usable across brand changes

Issue: #47
Requirements-SHA256: 8480db34621099ed07b54d9fdf206fd15d6d3a851c7b1203b2ff7dadda967291

## Goal

Allow the trusted Pages E2E test to verify the home link when an issue changes the app brand, including the proposed change in PR #46.

## Acceptance criteria

- Identify the header brand link without a fixed brand name and verify it has a nonempty accessible name.
- Clicking the link returns to the home page, and the current main app and the proposed app name pass the same trusted check.
- Preserve the trusted test inventory, isolation and review gates.

## Design

In the existing Pages test, select the header brand link by its existing class, assert its accessible name is nonempty and click it. Keep the existing home-input assertion and the asset and mount checks. Brand-specific assertions remain the feature's responsibility.

## Test plan

### Unit

Run the existing unit suite to verify the unchanged application and automation policies.

### E2E

Run the Pages test against the current app and against the app from PR #46 using the trusted main test. Confirm both app names pass, the home link works, and the existing asset and Pages mount checks remain intact. Run the full existing Chromium suite.

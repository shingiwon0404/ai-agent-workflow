# Prepare the final project presentation page and demo script

Issue: #21
Requirements-SHA256: d9ac8ffd43c8bb08de4c69db884d81e6301e7dd81e6e41d02acbb282050c4a0f

## Goal
Provide reviewable presentation material for the Small Steps final project: a static presentation page published with the existing GitHub Pages directory, plus a presentation order and demo script in `docs/PRESENTATION.md`. It covers requirements, automation, tests, the live Pages service, measured results and remaining limitations using only facts already recorded in the repository documents. Team name, presenter and date are shown explicitly as "미정" (undecided) until they are supplied. The actual delivery is performed by a person, so this change does not claim it happened and does not close the issue.

## Acceptance criteria
- `public/presentation.html` is a static page (relative links only, no external scripts or fonts) that is served next to the app and published by the existing Pages workflow, which publishes the `public` directory.
- The page shows team, presenter and date as "미정" and states that the actual delivery is not yet performed.
- The page and `docs/PRESENTATION.md` cite only recorded facts: the issue-to-PR table, the spec → implementation → test → bot PR → independent review → owner approval and merge flow, five required checks plus one owner approval, the verified cases (#16 rerun, metadata removal and recovery, #29 evidence report hardening, #32 wake-up PR #35) and the limits (#16 / PR #17 held, delivery not performed). Measured values are copied from the documents and nothing is estimated.
- `docs/PRESENTATION.md` gains a speaker-ordered script with demo steps; the delivery evidence checkbox stays unchecked, and `docs/TASKS.md` marks #21 as "materials prepared, actual delivery undecided".
- The app, its routes and its behavior are unchanged; the test server serves the page only at `/presentation.html`, so existing service paths are not affected.
- The delivery evidence stays an unchecked item. The required Issue linkage check demands a closing keyword and the release PR body contains `Closes #21`, so merging will close the issue; the PR states this and the owner reopens it or records the delivery evidence afterwards.
- Unit and E2E tests pass.

## Design
The page is a single static HTML file with inline CSS reusing the app's calm palette, relative links to `./` (the app) and to GitHub documents by absolute HTTPS URL. `server.cjs` gets one extra allow-listed route `/presentation.html` so local and E2E runs mirror Pages, which serves any file in `public`; every other path still returns 404, including paths outside the Pages base path. `docs/PRESENTATION.md` keeps the evidence checklist, adds the presentation order with timing-free speaking points and a numbered demo script that only uses steps already shown in `docs/DEMO.md` and `docs/FINAL_PROJECT.md`. No personal data, contact details or estimated figures are written. Because the delivery cannot be proven by this change, the evidence item stays unchecked and the documents say so. The Issue linkage gate requires a closing keyword and the release PR body adds `Closes #21`, so merge would close the issue; this limitation is stated in the PR and the owner reopens the issue (or records the evidence before closing) as a manual follow-up.

## Test plan
Unit: a test reads `public/presentation.html` and asserts that team, presenter and date are "미정", that the delivery is stated as not performed, that every relative link and anchor resolves to an existing file or id, that there are no external scripts or stylesheets, that the figures quoted from the documents (for example 2분 5초, Unit 95, E2E 12, 11/11) appear in the source documents, and that the TASKS entry for #21 stays unchecked. E2E: the page loads at `/presentation.html` under the Pages base path with its heading visible, the link back to the app works, the app route, `/styles.css` and `/app.js` still load, and an origin-root `/presentation.html` returns 404 when a base path is configured. The existing app tests must keep passing unchanged.

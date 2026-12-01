// Trusted harness configuration loaded from the default branch, never from the candidate.
// Playwright collects test files inside its own (report-writing) process, so that process loads
// only trusted code: this config, the default-branch E2E tests and the default-branch Playwright.
// The candidate application runs as a separate server process and is exercised over HTTP through a browser.
const path = require('node:path');
const root = process.env.HARNESS_ROOT;
if (!root) throw new Error('HARNESS_ROOT is required.');
const app = process.env.HARNESS_APP || root;
const { defineConfig } = require(require.resolve('@playwright/test', { paths: [root] }));
const port = process.env.TEST_PORT || '3000';
const basePath = (process.env.TEST_BASE_PATH || '').replace(/\/$/, '');
const baseURL = `http://127.0.0.1:${port}${basePath}/`;
// With HARNESS_EXTERNAL_SERVER the harness script itself starts the candidate server as the
// unprivileged user and stops it afterwards (Playwright cannot signal another user's processes).
const external = process.env.HARNESS_EXTERNAL_SERVER === '1';

module.exports = defineConfig({
  testDir: path.join(root, 'tests/e2e'),
  outputDir: path.join(process.env.HARNESS_SCRATCH || root, 'pw-output'),
  forbidOnly: true,
  retries: 0,
  use: { baseURL, browserName: 'chromium' },
  reporter: [['json']],
  webServer: external ? undefined : { command: 'node server.cjs', cwd: app, url: baseURL, env: { PORT: port, BASE_PATH: basePath }, reuseExistingServer: false, timeout: 30000 },
});

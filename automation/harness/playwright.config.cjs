// Trusted harness configuration loaded from the default branch, never from the candidate.
// Playwright collects test files inside its own (report-writing) process, so that process loads
// only trusted code: this config, the default-branch E2E tests and the default-branch Playwright.
// The candidate application runs as a separate server process, as the unprivileged HARNESS_SERVER_USER
// when given, and is exercised over HTTP through a sandboxed browser.
const path = require('node:path');
const root = process.env.HARNESS_ROOT;
if (!root) throw new Error('HARNESS_ROOT is required.');
const app = process.env.HARNESS_APP || root;
const { defineConfig } = require(require.resolve('@playwright/test', { paths: [root] }));
const port = process.env.TEST_PORT || '3000';
const basePath = (process.env.TEST_BASE_PATH || '').replace(/\/$/, '');
const baseURL = `http://127.0.0.1:${port}${basePath}/`;
const quote = value => `'${String(value).replace(/'/g, `'\\''`)}'`;
const user = process.env.HARNESS_SERVER_USER;
const command = user
  ? `sudo -n -u ${quote(user)} env -i ${quote(`PATH=${process.env.PATH}`)} ${quote(`HOME=${process.env.HARNESS_SERVER_HOME || '/tmp'}`)} ${quote(`PORT=${port}`)} ${quote(`BASE_PATH=${basePath}`)} node server.cjs`
  : 'node server.cjs';

module.exports = defineConfig({
  testDir: path.join(root, 'tests/e2e'),
  outputDir: path.join(process.env.HARNESS_SCRATCH || root, 'pw-output'),
  forbidOnly: true,
  retries: 0,
  use: { baseURL, browserName: 'chromium' },
  reporter: [['json']],
  webServer: { command, cwd: app, url: baseURL, env: { PORT: port, BASE_PATH: basePath }, reuseExistingServer: false, timeout: 30000 },
});

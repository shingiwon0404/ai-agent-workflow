// Trusted harness configuration loaded from the default branch, never from the candidate.
// The candidate checkout supplies only the tests and the application under test.
const path = require('node:path');
const root = process.env.HARNESS_ROOT;
if (!root) throw new Error('HARNESS_ROOT is required.');
const { defineConfig } = require(require.resolve('@playwright/test', { paths: [root] }));
const port = process.env.TEST_PORT || '3000';
const basePath = (process.env.TEST_BASE_PATH || '').replace(/\/$/, '');
const baseURL = `http://127.0.0.1:${port}${basePath}/`;

module.exports = defineConfig({
  testDir: path.join(root, 'tests/e2e'),
  outputDir: path.join(process.env.HARNESS_SCRATCH || root, 'pw-output'),
  forbidOnly: true,
  retries: 0,
  use: { baseURL, browserName: 'chromium' },
  reporter: [['json']],
  webServer: { command: 'node server.cjs', cwd: root, url: baseURL, env: { PORT: port, BASE_PATH: basePath }, reuseExistingServer: false, timeout: 30000 },
});

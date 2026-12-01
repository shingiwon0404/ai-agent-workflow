const { defineConfig } = require('@playwright/test');
const port = process.env.TEST_PORT || '3000';
const basePath = (process.env.TEST_BASE_PATH || '').replace(/\/$/, '');
const baseURL = `http://127.0.0.1:${port}${basePath}/`;

module.exports = defineConfig({
  testDir: './tests/e2e',
  use: { baseURL, browserName: 'chromium', trace: 'retain-on-failure' },
  reporter: [['list'], ['html', { open: 'never' }], ['json', { outputFile: 'test-results/e2e-results.json' }]],
  webServer: { command: 'npm start', url: baseURL, env: { PORT: port, BASE_PATH: basePath }, reuseExistingServer: false, timeout: 30000 },
});

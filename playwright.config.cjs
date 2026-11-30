const { defineConfig } = require('@playwright/test');
const port = process.env.TEST_PORT || '3000';
const baseURL = `http://127.0.0.1:${port}`;

module.exports = defineConfig({
  testDir: './tests/e2e',
  use: { baseURL, browserName: 'chromium', trace: 'retain-on-failure' },
  reporter: [['list'], ['html', { open: 'never' }]],
  webServer: { command: 'npm start', url: baseURL, env: { PORT: port }, reuseExistingServer: false, timeout: 30000 },
});

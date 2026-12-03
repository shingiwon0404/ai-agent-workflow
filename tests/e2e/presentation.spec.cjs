const { test, expect } = require('@playwright/test');

test('presentation page is served next to the app with undecided team, presenter and date', async ({ page }) => {
  await page.goto('./presentation.html');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('최종 프로젝트 발표 자료');
  for (const label of ['팀명', '발표자', '발표일']) await expect(page.getByRole('row', { name: new RegExp(`^${label}`) })).toContainText('미정');
  await expect(page.getByText('아직 수행하지 않았습니다')).toBeVisible();
  await page.getByRole('link', { name: '8. 남은 한계' }).click();
  await expect(page.getByRole('heading', { name: /8\. 남은 한계/ })).toBeInViewport();
  await page.getByRole('link', { name: '서비스 열기 →' }).click();
  await expect(page.getByLabel('새 할 일')).toBeVisible();
});

test('presentation page does not change the service paths', async ({ page, request }) => {
  const app = await page.goto('./');
  expect(app.ok()).toBe(true);
  await expect(page.getByLabel('새 할 일')).toBeVisible();
  for (const asset of ['styles.css', 'app.js', 'tasks.js']) expect((await request.get(`./${asset}`)).ok()).toBe(true);
  expect((await request.get('./presentation.html', { failOnStatusCode: false })).headers()['content-type']).toContain('text/html');
  if (process.env.TEST_BASE_PATH) expect((await request.get('/presentation.html', { failOnStatusCode: false })).status()).toBe(404);
  expect((await request.get('./presentation.txt', { failOnStatusCode: false })).status()).toBe(404);
});

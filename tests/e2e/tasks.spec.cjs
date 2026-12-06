const { test, expect } = require('@playwright/test');

test('Pages mount loads styled relative assets and rejects origin-root assets', async ({ page, request }) => {
  const stylesheet = page.waitForResponse(response => response.url().endsWith('/styles.css'));
  await page.goto('./');
  expect((await stylesheet).ok()).toBe(true);
  await expect(page.locator('.board')).toHaveCSS('border-radius', '20px');
  await expect(page).toHaveTitle('AI 워크플로우');
  const brand = page.getByRole('link', { name: 'AI 워크플로우 홈', exact: true });
  await expect(brand).toBeVisible();
  await expect(brand).toContainText('AI 워크플로우', { useInnerText: true });
  const homeUrl = page.url();
  await page.evaluate(() => { window.location.hash = 'home-link-check'; });
  await expect(page).toHaveURL(/#home-link-check$/);
  await brand.click();
  await expect(page).toHaveURL(homeUrl);
  await expect(page.getByLabel('새 할 일')).toBeVisible();
  if (process.env.TEST_BASE_PATH) {
    expect((await request.get('/styles.css')).status()).toBe(404);
    expect(await page.evaluate(() => [...document.scripts].filter(s => s.src).every(s => s.src.includes('/ai-agent-workflow/')))).toBe(true);
  }
});

test('adds, persists and removes a task', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByText('아직 적어둔 일이 없어요.')).toBeVisible();
  await page.getByLabel('새 할 일').fill('프로젝트 정리하기');
  await page.getByRole('button', { name: /추가/ }).click();
  await expect(page.getByRole('checkbox', { name: '프로젝트 정리하기' })).not.toBeChecked();
  await expect(page.locator('#task-count')).toHaveText('1개');
  await page.reload();
  await expect(page.getByRole('checkbox', { name: '프로젝트 정리하기' })).not.toBeChecked();
  await page.getByRole('button', { name: '프로젝트 정리하기 삭제' }).click();
  await expect(page.getByText('아직 적어둔 일이 없어요.')).toBeVisible();
});

test('backs up corrupt data before saving a recovered list', async ({ page }) => {
  await page.goto('./');
  await page.evaluate(() => localStorage.setItem('small-steps.tasks.v1', '{oops'));
  await page.reload();
  await expect(page.getByRole('status')).toContainText('손상');
  await expect(page.locator('#task-count')).toHaveText('0개');
  await page.getByLabel('새 할 일').fill('복구 후 작업');
  await page.getByRole('button', { name: /추가/ }).click();
  await expect(page.getByRole('status')).toContainText('백업했어요');
  const stored = await page.evaluate(() => ({
    original: localStorage.getItem('small-steps.tasks.v1'),
    backups: Object.keys(localStorage).filter(k => k.startsWith('small-steps.tasks.v1.recovery.')).map(k => localStorage.getItem(k)),
  }));
  expect(stored.backups).toEqual(['{oops']);
  expect(JSON.parse(stored.original)[0].title).toBe('복구 후 작업');
  await page.reload();
  await expect(page.getByRole('checkbox', { name: '복구 후 작업' })).toBeVisible();
});

test('preserves corrupt original when backup fails and retries backup before saving', async ({ page }) => {
  await page.goto('./');
  await page.evaluate(() => localStorage.setItem('small-steps.tasks.v1', '{oops'));
  await page.reload();
  await page.evaluate(() => {
    window.originalSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.includes('.recovery.')) throw new Error('quota');
      window.originalSetItem.call(this, key, value);
    };
  });
  await page.getByLabel('새 할 일').fill('메모리 작업');
  await page.getByRole('button', { name: /추가/ }).click();
  await expect(page.getByRole('status')).toContainText('원본은 유지');
  await expect(page.getByRole('checkbox', { name: '메모리 작업' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('small-steps.tasks.v1'))).toBe('{oops');
  await page.evaluate(() => { Storage.prototype.setItem = window.originalSetItem; });
  await page.getByRole('checkbox', { name: '메모리 작업' }).check();
  await expect(page.getByRole('status')).toContainText('백업했어요');
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.includes('.recovery.')).map(k => localStorage.getItem(k)))).toEqual(['{oops']);
  await page.reload();
  await expect(page.getByRole('checkbox', { name: '메모리 작업' })).toBeChecked();
});

test('partially recovers duplicate and invalid items without losing the original backup', async ({ page }) => {
  await page.goto('./');
  const raw = JSON.stringify([{ id: 'a', title: '유효 항목' }, { id: 'a', title: '중복 항목' }, { id: 'b', title: '' }]);
  await page.evaluate(value => localStorage.setItem('small-steps.tasks.v1', value), raw);
  await page.reload();
  await expect(page.locator('#task-count')).toHaveText('1개');
  await expect(page.getByRole('status')).toContainText('손상');
  await expect(page.locator('#remaining-count')).toHaveText('남은 일 1개');
  await page.getByRole('checkbox', { name: '유효 항목' }).check();
  await expect(page.locator('#task-count')).toHaveText('1개');
  await expect(page.locator('#remaining-count')).toHaveText('남은 일 0개');
  const backups = await page.evaluate(() => Object.keys(localStorage).filter(k => k.includes('.recovery.')).map(k => localStorage.getItem(k)));
  expect(backups).toEqual([raw]);
});

test('does not overwrite unreadable stored data and keeps the read warning visible', async ({ page }) => {
  await page.goto('./');
  const raw = JSON.stringify([{ id: 'a', title: '기존 항목' }]);
  await page.evaluate(value => localStorage.setItem('small-steps.tasks.v1', value), raw);
  await page.addInitScript(() => {
    window.originalGetItem = Storage.prototype.getItem;
    Storage.prototype.getItem = function () { throw new Error('blocked'); };
  });
  await page.reload();
  await expect(page.getByRole('status')).toContainText('저장 공간을 사용할 수 없어');
  await page.getByLabel('새 할 일').fill('메모리에서만 작업');
  await page.getByRole('button', { name: /추가/ }).click();
  await expect(page.getByRole('status')).toContainText('저장 공간을 사용할 수 없어');
  expect(await page.evaluate(() => window.originalGetItem.call(localStorage, 'small-steps.tasks.v1'))).toBe(raw);
});

test('warns on failed writes while keeping memory tasks usable', async ({ page }) => {
  await page.goto('./');
  await page.evaluate(() => { Storage.prototype.setItem = function () { throw new Error('quota'); }; });
  await page.getByLabel('새 할 일').fill('저장 실패 작업');
  await page.getByRole('button', { name: /추가/ }).click();
  await expect(page.getByRole('status')).toContainText('저장하지 못');
  await expect(page.getByRole('checkbox', { name: '저장 실패 작업' })).toBeVisible();
  await expect(page.locator('#remaining-count')).toHaveText('남은 일 1개');
  await page.getByRole('checkbox', { name: '저장 실패 작업' }).check();
  await expect(page.locator('#remaining-count')).toHaveText('남은 일 0개');
  await expect(page.getByRole('status')).toContainText('저장하지 못');
});

test('keeps the backup and original when the recovered list write fails', async ({ page }) => {
  await page.goto('./');
  await page.evaluate(() => localStorage.setItem('small-steps.tasks.v1', '{oops'));
  await page.reload();
  await page.evaluate(() => {
    window.originalSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'small-steps.tasks.v1') throw new Error('quota');
      window.originalSetItem.call(this, key, value);
    };
  });
  await page.getByLabel('새 할 일').fill('복구 저장 재시도');
  await page.getByRole('button', { name: /추가/ }).click();
  await expect(page.getByRole('status')).toContainText('저장하지 못');
  expect(await page.evaluate(() => localStorage.getItem('small-steps.tasks.v1'))).toBe('{oops');
  await page.evaluate(() => { Storage.prototype.setItem = window.originalSetItem; });
  await page.getByRole('checkbox', { name: '복구 저장 재시도' }).check();
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.includes('.recovery.')).length)).toBe(1);
  await page.reload();
  await expect(page.getByRole('checkbox', { name: '복구 저장 재시도' })).toBeChecked();
});

test('accepts 100 characters and keeps a 375px mobile screen within its width', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('./');
  await page.getByLabel('새 할 일').fill('x'.repeat(100));
  await page.getByRole('button', { name: /추가/ }).click();
  await expect(page.locator('#task-count')).toHaveText('1개');
  await expect(page.locator('#remaining-count')).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('rejects a blank task and displays user text as text', async ({ page }) => {
  await page.goto('./');
  await page.getByLabel('새 할 일').fill('   ');
  await page.getByRole('button', { name: /추가/ }).click();
  await expect(page.getByRole('status')).toContainText('1자 이상');
  await page.getByLabel('새 할 일').fill('<img src=x>');
  await page.getByRole('button', { name: /추가/ }).click();
  await expect(page.getByText('<img src=x>')).toBeVisible();
  await expect(page.locator('#task-list img')).toHaveCount(0);
});

test('toggles a legacy task with the keyboard and persists both states', async ({ page }) => {
  await page.goto('./');
  await page.evaluate(() => {
    localStorage.setItem('small-steps.tasks.v1', JSON.stringify([
      { id: 'legacy', title: '이전 할 일' },
    ]));
  });
  await page.reload();

  const checkbox = page.getByRole('checkbox', { name: '이전 할 일' });
  const title = page.getByText('이전 할 일', { exact: true });
  await expect(checkbox).not.toBeChecked();

  await page.getByRole('button', { name: /추가/ }).focus();
  await page.keyboard.press('Tab');
  await expect(checkbox).toBeFocused();
  await expect(checkbox).toHaveCSS('outline-width', '2px');
  await expect(checkbox).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Space');
  await expect(checkbox).toBeFocused();
  await expect(checkbox).toBeChecked();
  await expect(title).toHaveCSS('text-decoration-line', 'line-through');
  await page.reload();
  await expect(checkbox).toBeChecked();

  await checkbox.press('Space');
  await expect(title).toHaveCSS('text-decoration-line', 'none');
  await page.reload();
  await expect(checkbox).not.toBeChecked();

  await checkbox.check();
  await page.getByRole('button', { name: '이전 할 일 삭제' }).click();
  await page.reload();
  await expect(checkbox).toHaveCount(0);
  await expect(page.getByText('아직 적어둔 일이 없어요.')).toBeVisible();
});

test('updates total and remaining counts across edits and reload', async ({ page }) => {
  const expectCounts = async (total, remaining) => {
    await expect(page.locator('#task-count')).toHaveText(`${total}개`);
    await expect(page.locator('#remaining-count')).toHaveText(`남은 일 ${remaining}개`);
  };

  await page.goto('./');
  await expectCounts(0, 0);
  await page.getByLabel('새 할 일').fill('첫 번째 할 일');
  await page.getByRole('button', { name: /추가/ }).click();
  await expectCounts(1, 1);
  await page.getByLabel('새 할 일').fill('두 번째 할 일');
  await page.getByRole('button', { name: /추가/ }).click();
  await expectCounts(2, 2);

  const first = page.getByRole('checkbox', { name: '첫 번째 할 일' });
  await first.focus();
  await page.keyboard.press('Space');
  await expectCounts(2, 1);
  await expect(first).toBeFocused();
  await page.keyboard.press('Space');
  await expectCounts(2, 2);
  await expect(first).toBeFocused();
  await page.keyboard.press('Space');
  await page.reload();
  await expectCounts(2, 1);
  await expect(first).toBeChecked();

  await page.getByRole('button', { name: '첫 번째 할 일 삭제' }).click();
  await expectCounts(1, 1);
  await page.getByRole('button', { name: '두 번째 할 일 삭제' }).click();
  await expectCounts(0, 0);
});

test('updates the header completion rate across task changes and reload', async ({ page }) => {
  await page.goto('./');
  const rate = page.getByRole('heading', { name: /^나의 할 일/ }).locator('#completion-rate');
  const add = async (title) => {
    await page.getByLabel('새 할 일').fill(title);
    await page.getByRole('button', { name: /추가/ }).click();
  };

  await expect(rate).toHaveText('완료율 0%');
  await add('첫 번째 할 일');
  await add('두 번째 할 일');

  const first = page.getByRole('checkbox', { name: '첫 번째 할 일' });
  await first.check();
  await expect(rate).toHaveText('완료율 50%');
  await page.getByRole('checkbox', { name: '두 번째 할 일' }).check();
  await expect(rate).toHaveText('완료율 100%');
  await page.reload();
  await expect(rate).toHaveText('완료율 100%');

  await first.uncheck();
  await expect(rate).toHaveText('완료율 50%');
  await add('세 번째 할 일');
  await expect(rate).toHaveText('완료율 33%');
  await page.getByRole('button', { name: '세 번째 할 일 삭제' }).click();
  await expect(rate).toHaveText('완료율 50%');
  await page.getByRole('button', { name: '두 번째 할 일 삭제' }).click();
  await expect(rate).toHaveText('완료율 0%');
});

test('filters tasks while preserving order, totals and saved completion', async ({ page }) => {
  await page.goto('./');
  const view = page.getByRole('combobox', { name: '할 일 보기' });
  const titles = page.locator('#task-list .task-title');
  const input = page.getByLabel('새 할 일');
  await expect(view.locator('option')).toHaveText(['전체', '진행중', '완료']);
  await expect(view).toHaveValue('all');

  for (const title of ['문서 작성', '메일 확인', '회의 준비']) {
    await input.fill(title);
    await input.press('Enter');
  }
  await page.getByRole('checkbox', { name: '메일 확인' }).check();

  const readStorage = () => page.evaluate(() => ({ ...localStorage }));
  const saved = await readStorage();
  for (const [value, visible] of [
    ['active', ['문서 작성', '회의 준비']],
    ['completed', ['메일 확인']],
    ['all', ['문서 작성', '메일 확인', '회의 준비']],
  ]) {
    await view.selectOption(value);
    await expect(titles).toHaveText(visible);
    await expect(page.locator('#task-count')).toHaveText('3개');
    await expect(page.locator('#remaining-count')).toHaveText('남은 일 2개');
    await expect(page.locator('#completion-rate')).toHaveText('완료율 33%');
    expect(await readStorage()).toEqual(saved);
  }

  await view.selectOption('completed');
  await page.reload();
  await expect(view).toHaveValue('all');
  await expect(titles).toHaveText(['문서 작성', '메일 확인', '회의 준비']);
  await expect(page.getByRole('checkbox', { name: '메일 확인' })).toBeChecked();
  expect(await readStorage()).toEqual(saved);
});

test('updates filtered results and focus after adding, toggling and deleting', async ({ page }) => {
  await page.goto('./');
  const view = page.getByRole('combobox', { name: '할 일 보기' });
  const input = page.getByLabel('새 할 일');
  const first = page.getByRole('checkbox', { name: '문서 작성' });
  const second = page.getByRole('checkbox', { name: '메일 확인' });
  const noMatches = page.getByText('조건에 맞는 할 일이 없어요.');
  const empty = page.getByText('아직 적어둔 일이 없어요.');

  await input.fill('문서 작성');
  await input.press('Enter');
  await first.press('Space');
  await expect(first).toBeChecked();
  await expect(first).toBeFocused();

  await view.selectOption('completed');
  await input.fill('메일 확인');
  await input.press('Enter');
  await expect(input).toBeFocused();
  await expect(view).toHaveValue('completed');
  await expect(first).toBeVisible();
  await expect(second).toHaveCount(0);
  await expect(page.locator('#task-count')).toHaveText('2개');
  await expect(page.locator('#remaining-count')).toHaveText('남은 일 1개');
  await expect(page.locator('#completion-rate')).toHaveText('완료율 50%');

  await first.press('Space');
  await expect(first).toHaveCount(0);
  await expect(view).toBeFocused();
  await expect(noMatches).toBeVisible();
  await expect(empty).toBeHidden();

  await view.selectOption('active');
  await first.press('Space');
  await expect(first).toHaveCount(0);
  await expect(second).toBeVisible();
  await expect(view).toBeFocused();

  await page.getByRole('button', { name: '메일 확인 삭제' }).click();
  await expect(view).toHaveValue('active');
  await expect(noMatches).toBeVisible();
  await expect(empty).toBeHidden();

  await view.selectOption('completed');
  await page.getByRole('button', { name: '문서 작성 삭제' }).click();
  await expect(view).toHaveValue('completed');
  await expect(empty).toBeVisible();
  await expect(noMatches).toBeHidden();
});

const fs = require('node:fs');
const path = require('node:path');

const page = fs.readFileSync(path.join(__dirname, '../../public/index.html'), 'utf8');
const brand = page.match(/<a\b([^>]*\bclass="brand"[^>]*)>([\s\S]*?)<\/a>/);

test('home has the exact browser tab title', () => {
  expect(page.match(/<title>([^<]*)<\/title>/)?.[1]).toBe('AI 워크플로우');
});

test('home brand displays the app name alongside the decorative arrow', () => {
  const name = brand?.[2].replace(/<span class="brand-mark">[^<]*<\/span>/, '').trim();
  expect(name).toBe('AI 워크플로우');
});

test('home brand link labels the app and its home destination', () => {
  expect(brand?.[1].match(/\saria-label="([^"]*)"/)?.[1]).toBe('AI 워크플로우 홈');
});

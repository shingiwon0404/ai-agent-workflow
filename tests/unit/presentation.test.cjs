const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const page = read('public/presentation.html');
const repoUrl = 'https://github.com/shingiwon0404/ai-agent-workflow/';
const hrefs = [...page.matchAll(/href="([^"]+)"/g)].map(match => match[1]);
const text = page.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('team, presenter and date are explicitly undecided and delivery is not claimed', () => {
  for (const label of ['팀명', '발표자', '발표일']) expect(page).toMatch(new RegExp(`<td>${label}</td><td><span class="tbd">미정</span></td>`));
  expect(text).toContain('아직 수행하지 않았습니다');
  expect(text).not.toMatch(/발표를 (완료|마쳤)/);
  expect(text).toContain('별도 후속 이슈(아직 생성하지 않았으며 소유자가 만듭니다)');
  expect(text).not.toContain('main은 PR로만');
  expect(text).toContain('CODEOWNERS');
});

test('page is self-contained and every link resolves', () => {
  expect(page).not.toMatch(/<script/i);
  expect(page).not.toMatch(/<link[^>]+stylesheet/i);
  expect(page).not.toMatch(/(src|href)="\/(?!\/)/);
  const ids = new Set([...page.matchAll(/ id="([^"]+)"/g)].map(match => match[1]));
  expect(hrefs.length).toBeGreaterThan(10);
  for (const href of hrefs) {
    if (href.startsWith('#')) expect(ids.has(href.slice(1))).toBe(true);
    else if (href.startsWith(repoUrl)) {
      const blob = href.match(/blob\/main\/(.+)$/);
      if (blob) expect(fs.existsSync(path.join(root, blob[1]))).toBe(true);
      else expect(href).toMatch(/\/(issues|pull)\/\d+$/);
    } else expect(href).toBe('./');
  }
  expect(fs.existsSync(path.join(root, 'public/index.html'))).toBe(true);
});

test('quoted measurements and cases exist in the recorded documents', () => {
  const docs = ['DEMO', 'HARDENING_RESULTS', 'FINAL_PROJECT', 'TASKS'].map(name => read(`docs/${name}.md`)).join('\n');
  for (const value of ['1시간 37분 27초', '2분 5초', '2분 12초', 'Unit 46개', 'E2E 10개', 'Unit 95', 'E2E 12', '11/11', '#32']) expect(docs).toContain(value);
  const results = page.match(/<section id="results"[\s\S]*?<\/section>/)[0].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const rendered = results.match(/\d+시간|\d+분|\d+초|(?:Unit|E2E) \d+개?|\d+\/\d+/g);
  expect(rendered.length).toBeGreaterThanOrEqual(10);
  for (const value of rendered) expect(docs).toContain(value);
  for (const check of ['Unit tests', 'E2E tests', 'Issue linkage', 'Spec first', 'Review gate']) expect(page).toContain(check);
  expect(page).toContain('필수 검사 5개');
  expect(page).toContain('승인 1개');
  expect(page).not.toMatch(/owner-only/);
});

test('TASKS and PRESENTATION keep the delivery evidence unchecked and the app routes untouched', () => {
  expect(read('docs/TASKS.md')).toMatch(/- \[ ] 발표 자료 준비 완료, 실제 발표 수행은 미정 — #21/);
  expect(read('docs/PRESENTATION.md')).toMatch(/- \[ \] 실제 발표 자료\/영상\/발표일과 발표자 기록 — 별도 후속 이슈\(아직 미생성, 소유자가 만든다\)/);
  const server = read('server.cjs');
  for (const route of ["'/'", "'/app.js'", "'/tasks.js'", "'/styles.css'", "'/presentation.html'"]) expect(server).toContain(`${route}: [`);
  expect((server.match(/^ {2}'\/[^']*': \[/gm) || []).length).toBe(5);
});

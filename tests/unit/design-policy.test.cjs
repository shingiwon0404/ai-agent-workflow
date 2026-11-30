const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { validateDesign, validateImplementation } = require('../../automation/design-policy.cjs');

let cwd, startSha;
const expected = 'a'.repeat(64);
const spec = `# Design\nIssue: #3\nRequirements-SHA256: ${expected}\nRun: 100-1\n\n` +
  '## Goal\nProvide a reliable completion workflow for every task.\n\n' +
  '## Acceptance criteria\n- Completion persists after reloading the browser.\n\n' +
  '## Design\nPersist boolean completion and render an accessible checkbox.\n\n' +
  '## Test plan\nUnit tests validate state. E2E tests validate reload and keyboard input.\n';
const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
function write(file, text) {
  const target = path.join(cwd, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
}
function commit() {
  git('add', '-A');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'test');
  return git('rev-parse', 'HEAD').trim();
}
const design = () => validateDesign({ cwd, startSha, issue: 3, expected, runKey: '100-1' });
beforeEach(() => {
  cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'workflow-git-test-'));
  git('init', '-q', '-b', 'main'); git('config', 'core.autocrlf', 'false');
  write('public/app.js', 'initial code\n'); startSha = commit();
});
afterEach(() => {
  // Only delete the fresh, resolved test repository created in the system temp directory.
  const resolved = fs.realpathSync(cwd);
  if (path.dirname(resolved).toLowerCase() !== fs.realpathSync(os.tmpdir()).toLowerCase() || !path.basename(resolved).startsWith('workflow-git-test-')) {
    throw new Error('Refusing cleanup outside the test temp directory.');
  }
  fs.rmSync(resolved, { recursive: true, force: true });
});

test('a design commit precedes implementation in a real Git repository', () => {
  write('docs/specs/issue-3.md', spec);
  expect(design()).toBe('docs/specs/issue-3.md');
  const designSha = commit();
  write('public/app.js', 'implemented code\n');
  expect(() => validateImplementation({ cwd, designSha, baseSha: startSha, issue: 3 })).not.toThrow();
  const implementationSha = commit();
  expect(git('rev-parse', `${implementationSha}^`).trim()).toBe(designSha);
});

test('demo-only changes and code-before-design cannot bypass the gate', () => {
  write('docs/DEMO.md', 'A demonstration record');
  expect(design).toThrow('Only the issue spec');
  fs.unlinkSync(path.join(cwd, 'docs/DEMO.md'));
  write('docs/specs/issue-3.md', spec);
  write('public/app.js', 'premature implementation');
  expect(design).toThrow('Only the issue spec');
});

test('an old committed spec cannot satisfy a new retry', () => {
  write('docs/specs/issue-3.md', spec); startSha = commit();
  expect(design).toThrow('current run');
  write('docs/specs/issue-3.md', spec.replace('Run: 100-1', 'Run: 99-1'));
  expect(design).toThrow('Run: 100-1');
});

test('wrong requirements identity, missing sections and missing E2E plans are rejected', () => {
  write('docs/specs/issue-3.md', spec.replace(expected, 'b'.repeat(64)));
  expect(design).toThrow('Requirements-SHA256');
  write('docs/specs/issue-3.md', spec.replace('## Design', '## Notes'));
  expect(design).toThrow('Design section');
  write('docs/specs/issue-3.md', spec.replace('E2E', 'Browser'));
  expect(design).toThrow('Unit and E2E');
});

test('implementation cannot edit the frozen spec or change automation', () => {
  write('docs/specs/issue-3.md', spec); design(); const designSha = commit();
  write('docs/specs/issue-3.md', spec + 'Changed design\n');
  expect(() => validateImplementation({ cwd, designSha, baseSha: startSha, issue: 3 })).toThrow('stay unchanged');
  write('docs/specs/issue-3.md', spec);
  write('automation/publish.cjs', 'altered policy');
  expect(() => validateImplementation({ cwd, designSha, baseSha: startSha, issue: 3 })).toThrow('maintenance PR');
});

test('agent-created commits fail in both phases', () => {
  write('docs/specs/issue-3.md', spec); commit();
  expect(design).toThrow('must not create commits');
  const designSha = git('rev-parse', 'HEAD').trim();
  write('public/app.js', 'code'); commit();
  expect(() => validateImplementation({ cwd, designSha, baseSha: startSha, issue: 3 })).toThrow('must not create commits');
});

test('the trusted command entry point validates both phases and rejects unknown modes', () => {
  const checker = path.resolve(__dirname, '../../automation/design-policy.cjs');
  write('docs/specs/issue-3.md', spec);
  const options = { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: {
    ...process.env, START_SHA: startSha, ISSUE_NUMBER: '3', EXPECTED_FINGERPRINT: expected, RUN_KEY: '100-1', BASE_SHA: startSha,
  } };
  expect(execFileSync(process.execPath, [checker, 'design'], options)).toContain('passed');
  const designSha = commit(); options.env.DESIGN_SHA = designSha;
  write('public/app.js', 'implemented code');
  expect(execFileSync(process.execPath, [checker, 'implementation'], options)).toContain('passed');
  expect(() => execFileSync(process.execPath, [checker, 'unknown'], options)).toThrow();
});

test('a retry restores the issue branch, merges main and verifies its bundle SHA', () => {
  git('checkout', '-qb', 'ai/issue-3');
  write('public/feature.js', 'feature work'); const featureSha = commit();
  git('checkout', '-q', 'main'); write('public/app.js', 'new main code'); const mainSha = commit();
  git('checkout', '-q', 'ai/issue-3');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'merge', '--no-edit', 'main');
  git('merge-base', '--is-ancestor', featureSha, 'HEAD');
  git('merge-base', '--is-ancestor', mainSha, 'HEAD');
  const testedSha = git('rev-parse', 'HEAD').trim();
  const bundle = path.join(cwd, '.git', 'issue.bundle');
  git('bundle', 'create', bundle, 'refs/heads/ai/issue-3');
  expect(() => git('bundle', 'verify', bundle)).not.toThrow();
  expect(git('bundle', 'list-heads', bundle).split(' ')[0]).toBe(testedSha);
  fs.writeFileSync(bundle, 'invalid bundle');
  expect(() => git('bundle', 'verify', bundle)).toThrow();
});

test('a conflicting main merge fails instead of replacing issue work', () => {
  git('checkout', '-qb', 'ai/issue-3'); write('public/app.js', 'issue content\n'); const issueSha = commit();
  git('checkout', '-q', 'main'); write('public/app.js', 'different main content\n'); commit();
  git('checkout', '-q', 'ai/issue-3');
  expect(() => git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'merge', '--no-edit', 'main')).toThrow();
  expect(git('rev-parse', 'HEAD').trim()).toBe(issueSha);
  expect(git('diff', '--name-only', '--diff-filter=U').trim()).toBe('public/app.js');
});

const { resolvePull, issueNumbers } = require('../../automation/pr-policy.cjs');
const { assertSpec, assertDesignOrder, validateVerdict, reviewState, testsPassed, finalize } = require('../../automation/pr-governance.cjs');
const { fingerprint } = require('../../automation/issue-state.cjs');
const { createHash } = require('node:crypto');
const context = { repo: { owner: 'team', repo: 'app' }, payload: { repository: { default_branch: 'main' } }, serverUrl: 'https://github.com', runId: 42 };
const pull = { number: 4, state: 'open', body: 'Closes #3', user: { login: 'author' }, base: { ref: 'main' }, head: { sha: 'a'.repeat(40), repo: { full_name: 'team/app' } } };
const spec = `Issue: #3\nRequirements-SHA256: ${'b'.repeat(64)}\n\n## Goal\nProvide a reliable task completion workflow.\n\n## Acceptance criteria\n- Preserve stored completion state on reload.\n\n## Design\nRender accessible controls and preserve task state.\n\n## Test plan\nUnit tests validate state. E2E tests validate reload and keyboard.\n`;
const commit = (...files) => ({ files: files.map(filename => ({ filename, status: 'modified' })) });

test('dispatch resolves live PR metadata and rejects mismatched SHA, target or fork', async () => {
  const github = { rest: { pulls: { get: jest.fn().mockResolvedValue({ data: pull }) } } };
  await expect(resolvePull({ github, context, number: 4, expectedSha: pull.head.sha })).resolves.toBe(pull);
  await expect(resolvePull({ github, context, number: 4, expectedSha: 'old' })).rejects.toThrow('expected SHA');
  github.rest.pulls.get.mockResolvedValue({ data: { ...pull, base: { ref: 'other' } } });
  await expect(resolvePull({ github, context, number: 4 })).rejects.toThrow('default branch');
  github.rest.pulls.get.mockResolvedValue({ data: { ...pull, head: { ...pull.head, repo: { full_name: 'other/app' } } } });
  await expect(resolvePull({ github, context, number: 4 })).rejects.toThrow('External PR');
});

test('comments and fenced samples do not count as work-issue links', () => {
  expect(issueNumbers('<!-- Closes #8 -->\n```\nFixes #9\n```\nResolves #3')).toEqual([3]);
});

test('a spec must match current requirements and include substantive testing plans', () => {
  expect(() => assertSpec(spec, 3, 'b'.repeat(64))).not.toThrow();
  expect(() => assertSpec(spec, 3, 'c'.repeat(64))).toThrow('stale');
  expect(() => assertSpec(spec.replace('E2E', 'Browser'), 3, 'b'.repeat(64))).toThrow('Unit and E2E');
});

test('manual changes must have a separate design commit before any implementation', () => {
  const target = 'docs/specs/issue-3.md';
  expect(() => assertDesignOrder([commit(target), commit('server.cjs')], target)).not.toThrow();
  expect(() => assertDesignOrder([commit(target)], target)).not.toThrow();
  expect(() => assertDesignOrder([commit('server.cjs'), commit(target)], target)).toThrow('precede');
  expect(() => assertDesignOrder([commit(target, '.github/workflows/ci.yml')], target)).toThrow('docs-only');
  expect(() => assertDesignOrder([commit(target), commit('server.cjs'), commit(target), commit('server.cjs')], target)).not.toThrow();
  expect(() => assertDesignOrder([commit('README.md')], target)).toThrow('No design commit');
});

test('invalid verdicts and approvals containing blocking findings are rejected', () => {
  const good = { approved: true, summary: 'Spec and implementation match; no blocking defects found.', findings: [] };
  expect(validateVerdict(good)).toBe(good);
  expect(() => validateVerdict({ ...good, approved: 'true' })).toThrow('Invalid');
  expect(() => validateVerdict({ ...good, findings: [{ file: 'app.js', line: 3, severity: 'high', reason: 'Data loss' }] })).toThrow('blocking');
});

test('current-head collaborator approval is required and change requests block an AI pass', async () => {
  const reviews = [{ user: { login: 'author' }, state: 'APPROVED', commit_id: pull.head.sha }, { user: { login: 'reviewer' }, state: 'APPROVED', commit_id: 'old' }];
  const github = { rest: { pulls: { listReviews: jest.fn() }, repos: { getCollaboratorPermissionLevel: jest.fn().mockResolvedValue({ data: { permission: 'write' } }) } }, paginate: jest.fn().mockResolvedValue(reviews) };
  await expect(reviewState({ github, context, pull })).resolves.toEqual({ approved: false, changesRequested: false });
  reviews[1].commit_id = pull.head.sha;
  await expect(reviewState({ github, context, pull })).resolves.toEqual({ approved: true, changesRequested: false });
  reviews.push({ user: { login: 'reviewer' }, state: 'CHANGES_REQUESTED', commit_id: pull.head.sha });
  await expect(reviewState({ github, context, pull })).resolves.toEqual({ approved: false, changesRequested: true });
});

test('the reviewer waits for real GitHub Actions Unit and E2E checks', async () => {
  const checks = ['Unit tests', 'E2E tests'].map(name => ({ name, conclusion: 'success', app: { slug: 'github-actions' } }));
  const github = { rest: { checks: { listForRef: jest.fn() } }, paginate: jest.fn().mockResolvedValue(checks) };
  await expect(testsPassed({ github, context, sha: pull.head.sha })).resolves.toBe(true);
  checks[1].conclusion = 'failure';
  await expect(testsPassed({ github, context, sha: pull.head.sha })).resolves.toBe(false);
});

test('review publication rejects requirements edited while the reviewer was running', async () => {
  const original = { title: 'Task', body: 'Original requirement', state: 'open' };
  const identity = createHash('sha256').update(JSON.stringify([pull.head.sha, pull.body, [fingerprint(original)]])).digest('hex');
  const github = { rest: { pulls: { get: jest.fn().mockResolvedValue({ data: pull }) }, issues: { get: jest.fn().mockResolvedValue({ data: { ...original, body: 'Changed' } }) }, repos: { createCommitStatus: jest.fn().mockResolvedValue({}) } } };
  const snapshot = { number: 4, sha: pull.head.sha, body: pull.body, identity, specs: [{ number: 3 }] };
  await expect(finalize({ github, context, snapshot, verdict: { approved: true } })).rejects.toThrow('identity changed');
  expect(github.rest.repos.createCommitStatus).toHaveBeenCalledWith(expect.objectContaining({ context: 'Review gate', state: 'failure' }));
});

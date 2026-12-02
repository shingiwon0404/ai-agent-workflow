const fs = require('node:fs');
const path = require('node:path');
const yaml = require('js-yaml');
const { collect, toMarkdown } = require('../../automation/evidence.cjs');
const root = path.resolve(__dirname, '../..');
const context = { repo: { owner: 'team', repo: 'app' }, payload: { repository: { default_branch: 'main' } } };

function pull(number, extra = {}) {
  return { number, title: `PR ${number}`, user: { login: 'bot' }, merged_at: `2026-12-0${number}T00:00:00Z`, merge_commit_sha: `merge${number}`,
    body: `Closes #${number + 100}`, head: { sha: `head${number}` }, ...extra };
}

function fake({ pulls, commits = {}, files = {}, checkRuns = {}, statuses = {}, reviews = {}, pagesRuns = [], failing = [] }) {
  const rest = {
    pulls: { list: 'pulls.list', listCommits: 'pulls.listCommits', listReviews: 'pulls.listReviews' },
    repos: {
      getCommit: jest.fn(async ({ ref }) => ({ data: { files: (files[ref] || []).map(f => typeof f === 'string' ? { filename: f, status: 'added' } : f) } })),
      getCombinedStatusForRef: jest.fn(async ({ ref }) => {
        if (failing.includes('statuses')) throw new Error('boom');
        return { data: { statuses: statuses[ref] || [] } };
      }),
    },
    checks: { listForRef: jest.fn(async ({ ref }) => ({ data: { check_runs: checkRuns[ref] || [] } })) },
    actions: { listWorkflowRuns: 'actions.listWorkflowRuns', getWorkflowRun: jest.fn(async ({ run_id }) => ({ data: { path: run_id === 500 ? '.github/workflows/ci.yml' : '.github/workflows/other.yml' } })) },
  };
  const paginate = jest.fn(async (method, params) => {
    if (method === 'pulls.list') return pulls;
    if (method === 'pulls.listCommits') return (commits[params.pull_number] || []).map(sha => ({ sha }));
    if (method === 'pulls.listReviews') return reviews[params.pull_number] || [];
    if (method === 'actions.listWorkflowRuns') { if (failing.includes('pages')) throw new Error('no pages'); return pagesRuns; }
    throw new Error(`unexpected ${method}`);
  });
  return { rest, paginate };
}

const ciRun = { app: { slug: 'github-actions' }, details_url: 'https://github.com/team/app/actions/runs/500/job/1' };
const green = [{ ...ciRun, id: 1, name: 'Unit tests', conclusion: 'success', html_url: 'https://x/u1' }, { ...ciRun, id: 2, name: 'E2E tests', conclusion: 'success', html_url: 'https://x/e1' }];
const gateStatuses = [{ context: 'Issue linkage', state: 'success' }, { context: 'Spec first', state: 'success' }, { context: 'Review gate', state: 'success' }];

test('a spec-first PR is reported with its issues, CI, gates, approval and Pages run', async () => {
  const github = fake({
    pulls: [pull(1), pull(2, { merged_at: null }), pull(3)],
    commits: { 1: ['s1', 'i1'], 3: ['i3', 's3'] },
    files: { s1: ['docs/specs/issue-101.md'], i1: ['app.js', 'docs/TASKS.md'], i3: ['app.js'], s3: ['docs/specs/issue-103.md'] },
    checkRuns: { head1: green, head3: [{ ...ciRun, id: 1, name: 'Unit tests', conclusion: 'failure' }] },
    statuses: { head1: gateStatuses },
    reviews: { 1: [{ user: { login: 'owner' }, state: 'APPROVED', commit_id: 'head1', html_url: 'https://x/r1' }, { user: { login: 'owner' }, state: 'COMMENTED', commit_id: 'head1' }, { user: { login: 'old' }, state: 'APPROVED', commit_id: 'older' }] },
    pagesRuns: [{ id: 9, head_sha: 'merge1', conclusion: 'success' }],
  });
  const report = await collect({ github, context });
  expect(report.entries.map(e => e.number)).toEqual([3, 1]);
  const first = report.entries.find(e => e.number === 1);
  expect(first).toMatchObject({ issues: [101], spec_order: 'spec-first', ci: { unit: 'success', e2e: 'success' },
    gates: { issueLinkage: 'success', specFirst: 'success', reviewGate: 'success' }, approvals: [{ login: 'owner', url: 'https://x/r1' }], pages: { run: 9, conclusion: 'success' },
    spec_commit: 's1', implementation_commit: 'i1' });
  expect(first.ci).toMatchObject({ unit_url: 'https://x/u1', e2e_url: 'https://x/e1' });
  const late = report.entries.find(e => e.number === 3);
  expect(late).toMatchObject({ spec_order: 'spec-late', ci: { unit: 'failure', e2e: 'unknown' }, approvals: 'unknown', pages: 'unknown' });
});

test('a later changes-requested review or an approval on another commit is not reported as approval', async () => {
  const github = fake({ pulls: [pull(6), pull(7)], reviews: {
    6: [{ user: { login: 'a' }, state: 'APPROVED', commit_id: 'head6' }, { user: { login: 'a' }, state: 'CHANGES_REQUESTED', commit_id: 'older' }],
    7: [{ user: { login: 'b' }, state: 'APPROVED', commit_id: 'older' }] } });
  const entries = (await collect({ github, context })).entries;
  expect(entries.map(e => e.approvals)).toEqual(['unknown', 'unknown']);
});

test('markdown links the sources', async () => {
  const github = fake({ pulls: [pull(8, { html_url: 'https://x/pr8' })], commits: { 8: ['s'] }, files: { s: ['docs/specs/issue-108.md'] }, checkRuns: { head8: green },
    reviews: { 8: [{ user: { login: 'o' }, state: 'APPROVED', commit_id: 'head8', html_url: 'https://x/rev' }] } });
  const text = toMarkdown(await collect({ github, context }));
  for (const part of ['[#8](https://x/pr8)', '[Unit success](https://x/u1)', '[o](https://x/rev)', '[#108](https://github.com/team/app/issues/108)', '[s](https://github.com/team/app/commit/s)']) expect(text).toContain(part);
});

test('a deleted spec does not count, and an unreadable file list is unknown', async () => {
  const github = fake({ pulls: [pull(11), pull(12)], commits: { 11: ['a'], 12: ['b'] },
    files: { a: [{ filename: 'docs/specs/issue-111.md', status: 'removed' }, 'app.js'] } });
  github.rest.repos.getCommit.mockImplementation(async ({ ref }) => ref === 'b' ? { data: {} } : { data: { files: [{ filename: 'docs/specs/issue-111.md', status: 'removed' }, { filename: 'app.js', status: 'added' }] } });
  const entries = (await collect({ github, context })).entries;
  expect(entries.find(e => e.number === 11).spec_order).toBe('no-spec-commit');
  expect(entries.find(e => e.number === 12).spec_order).toBe('unknown');
});

test('every merged PR is reported, not just the latest hundred', async () => {
  const pulls = Array.from({ length: 120 }, (_, i) => pull(i + 1, { merged_at: '2026-12-01T00:00:00Z' }));
  const { entries } = await collect({ github: fake({ pulls }), context });
  expect(entries).toHaveLength(120);
});

test('a same-named check from another workflow or app is not reported as CI', async () => {
  const other = { id: 9, name: 'Unit tests', conclusion: 'success', app: { slug: 'github-actions' }, details_url: 'https://github.com/team/app/actions/runs/777/job/2' };
  const stranger = { id: 10, name: 'E2E tests', conclusion: 'success', app: { slug: 'some-app' }, details_url: 'https://x/y' };
  const failed = { ...ciRun, id: 3, name: 'Unit tests', conclusion: 'failure' };
  const github = fake({ pulls: [pull(13)], checkRuns: { head13: [failed, other, stranger] } });
  const [entry] = (await collect({ github, context })).entries;
  expect(entry.ci).toMatchObject({ unit: 'failure', e2e: 'unknown' });
});

test('an unresolvable workflow for a newer same-named check makes that result unknown', async () => {
  const older = { ...ciRun, id: 1, name: 'Unit tests', conclusion: 'success' };
  const newer = { id: 5, name: 'Unit tests', conclusion: 'failure', app: { slug: 'github-actions' }, details_url: 'https://github.com/team/app/actions/runs/888/job/3' };
  const github = fake({ pulls: [pull(15)], checkRuns: { head15: [older, newer] } });
  github.rest.actions.getWorkflowRun.mockImplementation(async ({ run_id }) => { if (run_id === 888) throw new Error('lookup failed'); return { data: { path: '.github/workflows/ci.yml' } }; });
  const [entry] = (await collect({ github, context })).entries;
  expect(entry.ci.unit).toBe('unknown');
});

test('titles from GitHub data are rendered as literal text', async () => {
  const title = 'x [link](http://evil) https://example.com www.example.com `code` *b*';
  const text = toMarkdown(await collect({ github: fake({ pulls: [pull(16, { title })] }), context }));
  expect(text).toContain('| #16 | `` x [link](http://evil) https://example.com www.example.com `code` *b* `` |');
  expect(text.split('\n').filter(l => l.includes('x [link')).length).toBe(1);
});

test('a check whose workflow cannot be identified is unknown, not an older pass', async () => {
  const older = { ...ciRun, id: 1, name: 'Unit tests', conclusion: 'success' };
  for (const [number, newer, path] of [
    [17, { id: 5, name: 'Unit tests', conclusion: 'failure', app: { slug: 'github-actions' } }, '.github/workflows/ci.yml'],
    [18, { id: 5, name: 'Unit tests', conclusion: 'failure', app: { slug: 'github-actions' }, details_url: 'https://github.com/team/app/actions/runs/888/job/3' }, ''],
  ]) {
    const github = fake({ pulls: [pull(number)], checkRuns: { [`head${number}`]: [older, newer] } });
    github.rest.actions.getWorkflowRun.mockImplementation(async ({ run_id }) => ({ data: { path: run_id === 888 ? path : '.github/workflows/ci.yml' } }));
    const [entry] = (await collect({ github, context })).entries;
    expect(entry.ci.unit).toBe('unknown');
  }
});

test('a spec without any implementation commit is reported explicitly', async () => {
  const github = fake({ pulls: [pull(14)], commits: { 14: ['s'] }, files: { s: ['docs/specs/issue-114.md'] } });
  const [entry] = (await collect({ github, context })).entries;
  expect(entry.spec_order).toBe('no-implementation-commit');
});

test('a spec for a different issue does not count, and a PR without commits is unknown', async () => {
  const github = fake({ pulls: [pull(9), pull(10)], commits: { 9: ['a', 'b'] }, files: { a: ['docs/specs/issue-999.md'], b: ['app.js'] } });
  const entries = (await collect({ github, context })).entries;
  expect(entries.find(e => e.number === 9).spec_order).toBe('no-spec-commit');
  expect(entries.find(e => e.number === 10)).toMatchObject({ spec_order: 'unknown', spec_commit: null });
});

test('data that cannot be read is reported as unknown, never guessed', async () => {
  const github = fake({ pulls: [pull(4)], commits: { 4: ['x'] }, files: { x: ['app.js'] }, failing: ['statuses', 'pages'] });
  const [entry] = (await collect({ github, context })).entries;
  expect(entry).toMatchObject({ spec_order: 'no-spec-commit', gates: 'unknown', pages: 'unknown' });
});

test('markdown keeps table cells safe and states unknown values', async () => {
  const github = fake({ pulls: [pull(5, { title: 'bad | title\nnext' })], failing: ['statuses'] });
  const text = toMarkdown(await collect({ github, context }));
  expect(text).toContain('| #5 | ` bad title next ` |');
  expect(text).toContain('unknown');
  expect(text.split('\n').filter(l => l.startsWith('| #5')).length).toBe(1);
});

test('the evidence workflow is manual, read-only and runs the default-branch module', () => {
  const workflow = yaml.load(fs.readFileSync(path.join(root, '.github/workflows/evidence.yml'), 'utf8'));
  expect(Object.keys(workflow.on)).toEqual(['workflow_dispatch']);
  expect(workflow.permissions).toEqual({ contents: 'read', 'pull-requests': 'read', actions: 'read', issues: 'read', checks: 'read', statuses: 'read' });
  const steps = workflow.jobs.report.steps;
  expect(steps[0].with).toMatchObject({ ref: '${{ github.event.repository.default_branch }}', 'persist-credentials': false });
  const script = steps.find(s => s.with?.script).with.script;
  expect(script).toContain("require('./automation/evidence.cjs')");
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  expect(() => new AsyncFunction('require', 'github', 'context', 'core', script)).not.toThrow();
  const upload = steps.find(s => s.uses?.startsWith('actions/upload-artifact'));
  expect(upload.with.path).toBe('evidence');
  expect(upload.with['retention-days']).toBe(14);
});

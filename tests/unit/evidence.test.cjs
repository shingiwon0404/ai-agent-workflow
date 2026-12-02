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
      getCommit: jest.fn(async ({ ref }) => ({ data: { files: (files[ref] || []).map(filename => ({ filename })) } })),
      getCombinedStatusForRef: jest.fn(async ({ ref }) => {
        if (failing.includes('statuses')) throw new Error('boom');
        return { data: { statuses: statuses[ref] || [] } };
      }),
    },
    checks: { listForRef: jest.fn(async ({ ref }) => ({ data: { check_runs: checkRuns[ref] || [] } })) },
    actions: { listWorkflowRuns: 'actions.listWorkflowRuns' },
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

const green = [{ id: 1, name: 'Unit tests', conclusion: 'success' }, { id: 2, name: 'E2E tests', conclusion: 'success' }];
const gateStatuses = [{ context: 'Issue linkage', state: 'success' }, { context: 'Spec first', state: 'success' }, { context: 'Review gate', state: 'success' }];

test('a spec-first PR is reported with its issues, CI, gates, approval and Pages run', async () => {
  const github = fake({
    pulls: [pull(1), pull(2, { merged_at: null }), pull(3)],
    commits: { 1: ['s1', 'i1'], 3: ['i3', 's3'] },
    files: { s1: ['docs/specs/issue-101.md'], i1: ['app.js', 'docs/TASKS.md'], i3: ['app.js'], s3: ['docs/specs/issue-103.md'] },
    checkRuns: { head1: green, head3: [{ id: 1, name: 'Unit tests', conclusion: 'failure' }] },
    statuses: { head1: gateStatuses },
    reviews: { 1: [{ user: { login: 'owner' }, state: 'APPROVED', commit_id: 'head1' }, { user: { login: 'old' }, state: 'APPROVED', commit_id: 'older' }] },
    pagesRuns: [{ id: 9, head_sha: 'merge1', conclusion: 'success' }],
  });
  const report = await collect({ github, context });
  expect(report.entries.map(e => e.number)).toEqual([3, 1]);
  const first = report.entries.find(e => e.number === 1);
  expect(first).toMatchObject({ issues: [101], spec_order: 'spec-first', ci: { unit: 'success', e2e: 'success' },
    gates: { issueLinkage: 'success', specFirst: 'success', reviewGate: 'success' }, approvals: ['owner'], pages: { run: 9, conclusion: 'success' } });
  const late = report.entries.find(e => e.number === 3);
  expect(late).toMatchObject({ spec_order: 'spec-late', ci: { unit: 'failure', e2e: 'unknown' }, approvals: [], pages: 'none' });
});

test('data that cannot be read is reported as unknown, never guessed', async () => {
  const github = fake({ pulls: [pull(4)], commits: { 4: ['x'] }, files: { x: ['app.js'] }, failing: ['statuses', 'pages'] });
  const [entry] = (await collect({ github, context })).entries;
  expect(entry).toMatchObject({ spec_order: 'no-spec-commit', gates: 'unknown', pages: 'unknown' });
});

test('markdown keeps table cells safe and states unknown values', async () => {
  const github = fake({ pulls: [pull(5, { title: 'bad | title\nnext' })], failing: ['statuses'] });
  const text = toMarkdown(await collect({ github, context }));
  expect(text).toContain('| #5 | bad title next |');
  expect(text).toContain('unknown');
  expect(text.split('\n').filter(l => l.startsWith('| #5')).length).toBe(1);
});

test('the evidence workflow is manual, read-only and runs the default-branch module', () => {
  const workflow = yaml.load(fs.readFileSync(path.join(root, '.github/workflows/evidence.yml'), 'utf8'));
  expect(Object.keys(workflow.on)).toEqual(['workflow_dispatch']);
  expect(workflow.permissions).toEqual({ contents: 'read', 'pull-requests': 'read', actions: 'read', issues: 'read' });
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

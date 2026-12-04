const zlib = require('node:zlib');
const { issueNumbers, assertSpec, validVerdict, status, validate, cached, discover, prepare, publish, ciState, trustedReviewRun } = require('../../automation/review.cjs');
const { evaluate, unitTests, e2eTests, strictJSON } = require('../../automation/harness-evidence.cjs');
const { readZipJson } = require('../../automation/artifact-json.cjs');
const { inspectCI } = require('../../automation/ci-policy.cjs');
const { fingerprint } = require('../../automation/issue-state.cjs');
const context = { repo: { owner: 'team', repo: 'app' }, payload: { repository: { default_branch: 'main' } }, serverUrl: 'https://github.com', runId: 7 };
const pull = { number: 4, state: 'open', body: 'Closes #3', base: { ref: 'main', sha: 'base' }, head: { sha: 'head', repo: { full_name: 'team/app' } } };
const issue = { number: 3, state: 'open', title: 'Task feature', body: 'Concrete observable task requirements' };
const spec = `Issue: #3\nRequirements-SHA256: ${fingerprint(issue)}\n\n## Goal\nProvide reliable task state and clear feedback.\n\n## Acceptance criteria\n- Persist the completed task after a browser reload.\n\n## Design\nUse accessible controls and pure state functions.\n\n## Test plan\nUnit validates state transitions; E2E validates actual reload behavior.\n`;

function zip(name, value) {
  const text = Buffer.from(JSON.stringify(value)), data = zlib.deflateRawSync(text), file = Buffer.from(name);
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(text.length, 22); local.writeUInt16LE(file.length, 26);
  const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50); central.writeUInt16LE(8, 10); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(text.length, 24); central.writeUInt16LE(file.length, 28);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + file.length, 12); end.writeUInt32LE(30 + file.length + data.length, 16);
  return Buffer.concat([local, file, data, central, file, end]);
}

function zipMany(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, value] of Object.entries(entries)) {
    const text = Buffer.from(JSON.stringify(value)), data = zlib.deflateRawSync(text), file = Buffer.from(name);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(text.length, 22); local.writeUInt16LE(file.length, 26);
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50); central.writeUInt16LE(8, 10); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(text.length, 24); central.writeUInt16LE(file.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, file, data); centrals.push(central, file);
    offset += 30 + file.length + data.length;
  }
  const directory = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(Object.keys(entries).length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

const SHA = 'a'.repeat(40), BASE = 'b'.repeat(40);
const evidence = () => ({
  sha: SHA, base: BASE,
  unit: { exitCode: 0, success: true, numTotalTests: 2, numPassedTests: 2, numFailedTests: 0, tests: [{ key: 'tests/unit/a.test.cjs::one', passed: true }, { key: 'tests/unit/a.test.cjs::two', passed: true }] },
  e2e: { exitCode: 0, stats: { expected: 1, unexpected: 0, flaky: 0, skipped: 0 }, tests: [{ key: 'tasks.spec.cjs::adds', passed: true }] },
  baseline: { unit: ['tests/unit/a.test.cjs::one'], e2e: ['tasks.spec.cjs::adds'] },
});

test('issue links ignore HTML comments and code samples', () => {
  expect(issueNumbers('<!-- Closes #8 -->\n```\nFixes #9\n```\nResolves #3')).toEqual([3]);
});

test('specs require current metadata, meaningful sections and both test plans', () => {
  expect(() => assertSpec(spec, 3, fingerprint(issue))).not.toThrow();
  expect(() => assertSpec(spec, 3, 'a'.repeat(64))).toThrow('stale');
  expect(() => assertSpec(spec.replace('E2E', 'Browser'), 3, fingerprint(issue))).toThrow('Unit/E2E');
});

test('ZIP reader reads a named JSON without extracting arbitrary files', () => {
  expect(readZipJson(zip('unit-results.json', { success: true }), 'unit-results.json')).toEqual({ success: true });
  expect(() => readZipJson(zip('../unit-results.json', {}), 'unit-results.json')).toThrow('Missing');
  expect(() => readZipJson(Buffer.from('broken'), 'unit-results.json')).toThrow('Invalid');
});

test('harness evidence is bound to the reviewed head and current base', () => {
  expect(evaluate(evidence(), { sha: SHA, base: BASE })).toMatchObject({ ok: true, unit: 2, e2e: 1 });
  expect(evaluate(evidence(), { sha: SHA, base: 'c'.repeat(40) }).ok).toBe(false);
  expect(evaluate(evidence(), { sha: 'c'.repeat(40), base: BASE }).ok).toBe(false);
  expect(evaluate(undefined, { sha: SHA, base: BASE }).ok).toBe(false);
});

test('harness evidence requires every executed case to pass and existing tests to remain', () => {
  const failed = evidence(); failed.unit.tests[1].passed = false;
  expect(evaluate(failed, { sha: SHA, base: BASE }).ok).toBe(false);
  const crashed = evidence(); crashed.e2e.exitCode = 1;
  expect(evaluate(crashed, { sha: SHA, base: BASE }).ok).toBe(false);
  const empty = evidence(); empty.e2e = { exitCode: 0, stats: { expected: 0, unexpected: 0, flaky: 0, skipped: 1 }, tests: [] };
  expect(evaluate(empty, { sha: SHA, base: BASE }).ok).toBe(false);
  const removed = evidence(); removed.baseline.unit.push('tests/unit/a.test.cjs::deleted');
  expect(evaluate(removed, { sha: SHA, base: BASE })).toMatchObject({ ok: false, reason: expect.stringContaining('owner approval') });
  expect(evaluate(removed, { sha: SHA, base: BASE, ownerApproved: true })).toMatchObject({ ok: true, missing: ['tests/unit/a.test.cjs::deleted'] });
});

test('raw reports must be exactly one JSON document and suite load failures do not pass', () => {
  expect(() => strictJSON('{"a":1}{"b":2}', 'Unit')).toThrow('exactly one');
  const path = require('node:path'), root = path.resolve('/w');
  expect(unitTests({ testResults: [{ name: path.join(root, 'tests/unit/a.test.cjs'), status: 'failed', assertionResults: [{ fullName: 'one', status: 'passed' }] }] }, root))
    .toEqual([{ key: 'tests/unit/a.test.cjs::one', passed: false }]);
  const report = { suites: [{ title: 'tasks.spec.cjs', specs: [{ file: 'tasks.spec.cjs', title: 'adds', ok: true, tests: [{ status: 'expected' }] }],
    suites: [{ title: 'group', specs: [{ file: 'tasks.spec.cjs', title: 'skips', ok: true, tests: [{ status: 'skipped' }] }] }] }] };
  expect(e2eTests(report)).toEqual([{ key: 'tasks.spec.cjs::adds', passed: true }, { key: 'tasks.spec.cjs::group > skips', passed: false }]);
});

test('duplicate status writes are suppressed while changed outcomes are recorded', async () => {
  const github = { rest: { repos: { getCombinedStatusForRef: jest.fn().mockResolvedValue({ data: { statuses: [{ context: 'Review gate', state: 'success', description: 'same', creator: { login: 'github-actions[bot]' } }] } }), createCommitStatus: jest.fn() } } };
  await status(github, context, 'head', 'Review gate', 'success', 'same');
  expect(github.rest.repos.createCommitStatus).not.toHaveBeenCalled();
  await status(github, context, 'head', 'Review gate', 'failure', 'changed');
  expect(github.rest.repos.createCommitStatus).toHaveBeenCalledWith(expect.objectContaining({ state: 'failure' }));
});

test('structured verdict cannot approve a blocking finding', () => {
  const verdict = { approved: true, summary: 'Requirements, implementation and assertions match with no blocking defect.', findings: [] };
  expect(validVerdict(verdict)).toBe(verdict);
  expect(() => validVerdict({ ...verdict, approved: 'true' })).toThrow('structured');
  expect(() => validVerdict({ ...verdict, findings: [{ severity: 'high', reason: 'Data loss' }] })).toThrow('Blocking');
});

function validator() {
  const rest = { pulls: { get: jest.fn().mockResolvedValue({ data: pull }), listCommits: jest.fn() }, issues: { get: jest.fn().mockResolvedValue({ data: issue }) }, repos: {
    getCommit: jest.fn(async ({ ref }) => ({ data: { files: [{ filename: ref === 'design' ? 'docs/specs/issue-3.md' : 'public/app.js', status: 'modified' }] } })),
    getContent: jest.fn().mockResolvedValue({ data: { type: 'file', encoding: 'base64', content: Buffer.from(spec).toString('base64') } }),
    getBranch: jest.fn().mockResolvedValue({ data: { commit: { sha: BASE } } }),
    compareCommits: jest.fn().mockResolvedValue({ data: { behind_by: 0 } }),
  } };
  return { rest, paginate: jest.fn().mockResolvedValue([{ sha: 'design' }, { sha: 'code' }]) };
}

test('validates separate substantive design before implementation and rejects closed work', async () => {
  const github = validator();
  const result = await validate({ github, context, number: 4, sha: 'head' });
  expect(result.specs[0].number).toBe(3);
  expect(result.base).toBe(BASE);
  github.rest.repos.getBranch.mockResolvedValue({ data: { commit: { sha: 'c'.repeat(40) } } });
  const advanced = await validate({ github, context, number: 4, sha: 'head' });
  expect(advanced.identity).not.toBe(result.identity);
  github.rest.repos.getBranch.mockResolvedValue({ data: { commit: { sha: BASE } } });
  github.rest.issues.get.mockResolvedValue({ data: { ...issue, state: 'closed' } });
  await expect(validate({ github, context, number: 4, sha: 'head' })).rejects.toThrow('open');
});

test('an executable file in a design commit and an early placeholder are rejected', async () => {
  const github = validator();
  github.rest.repos.getCommit.mockResolvedValue({ data: { files: [{ filename: 'docs/specs/issue-3.md', status: 'modified' }, { filename: 'docs/execute.cjs', status: 'added' }] } });
  await expect(validate({ github, context, number: 4, sha: 'head' })).rejects.toThrow('precede');
  const clean = validator();
  clean.rest.repos.getContent.mockImplementation(async ({ ref }) => ({ data: { type: 'file', encoding: 'base64', content: Buffer.from(ref === 'design' ? '# Placeholder' : spec).toString('base64') } }));
  await expect(validate({ github: clean, context, number: 4, sha: 'head' })).rejects.toThrow('identity');
});

test('CI completion and issue changes select the current affected PRs', async () => {
  const github = { rest: { pulls: { list: jest.fn() } }, paginate: jest.fn().mockResolvedValue([pull, { ...pull, number: 5, head: { sha: 'other', repo: { full_name: 'team/app' } } }]) };
  const core = { setOutput: jest.fn() };
  await expect(discover({ github, context: { ...context, payload: { ...context.payload, workflow_run: { head_sha: 'head' } } }, core })).resolves.toEqual([{ number: 4, sha: 'head' }]);
});

test('expired original verdict cannot keep an unchanged PR permanently green', async () => {
  const artifact = { id: 10, name: 'pr-review-4-7-1', expired: true };
  const github = { rest: { repos: { listCommitStatusesForRef: jest.fn() }, actions: { getWorkflowRun: jest.fn().mockResolvedValue({ data: { id: 7, run_attempt: 1 } }), listWorkflowRunArtifacts: jest.fn().mockResolvedValue({ data: { artifacts: [artifact] } }) } }, paginate: jest.fn().mockResolvedValue([{ context: 'Review gate', state: 'success', creator: { login: 'github-actions[bot]' }, description: 'AI:identity', target_url: 'https://github.com/team/app/actions/runs/7' }]) };
  await expect(cached(github, context, pull, 'identity')).resolves.toBeNull();
});

function gateGithub(gate) {
  const github = validator();
  github.rest.repos.getCombinedStatusForRef = jest.fn().mockResolvedValue({ data: { statuses: gate ? [gate] : [] } });
  github.rest.repos.createCommitStatus = jest.fn();
  github.rest.pulls.listReviews = jest.fn();
  github.rest.actions = ciActions();
  return github;
}

const unitCi = () => ({ success: true, numTotalTests: 2, numPassedTests: 2, numFailedTests: 0, testResults: [{ assertionResults: [{ status: 'passed' }, { status: 'passed' }] }] });
const e2eCi = () => ({ stats: { expected: 1, unexpected: 0 } });
function ciActions(state = {}) {
  state.runs ??= [{ id: 20, workflow_id: 9, head_sha: 'head', path: '.github/workflows/ci.yml', event: 'pull_request', status: 'completed', conclusion: 'success' }];
  state.jobs ??= [{ name: 'Unit tests', conclusion: 'success' }, { name: 'E2E tests', conclusion: 'success' }];
  state.reports ??= { unit: unitCi(), e2e: e2eCi() };
  state.expired ??= false;
  const actions = {
    getWorkflow: jest.fn().mockResolvedValue({ data: { id: 9 } }),
    listWorkflowRuns: jest.fn(), listJobsForWorkflowRun: jest.fn(),
    listWorkflowRunArtifacts: jest.fn(async ({ run_id }) => ({ data: { artifacts: [{ id: 31, name: `unit-report-${run_id}`, expired: state.expired }, { id: 32, name: `e2e-report-${run_id}`, expired: state.expired }] } })),
    downloadArtifact: jest.fn(async ({ artifact_id }) => ({ status: 200, data: artifact_id === 31 ? zip('unit-results.json', state.reports.unit) : zip('e2e-results.json', state.reports.e2e) })),
  };
  actions.state = state;
  return actions;
}
const ciPaginate = (actions, other = async () => []) => async (method, params) =>
  method === actions.listWorkflowRuns ? actions.state.runs : method === actions.listJobsForWorkflowRun ? actions.state.jobs : other(method, params);

test('mandatory CI is the latest official ci.yml run with both jobs and reports passing', async () => {
  const actions = ciActions();
  const github = { rest: { actions }, paginate: jest.fn(ciPaginate(actions)) };
  await expect(ciState(github, context, 'head')).resolves.toBe('success');
  actions.state.runs = [{ ...actions.state.runs[0], status: 'in_progress', conclusion: null }];
  await expect(ciState(github, context, 'head')).resolves.toBe('pending');
  actions.state.runs = [{ ...actions.state.runs[0], id: 19, status: 'completed', conclusion: 'success' }, { ...actions.state.runs[0], id: 21, status: 'completed', conclusion: 'failure' }];
  await expect(ciState(github, context, 'head')).resolves.toBe('failure');
  actions.state.runs = [{ ...actions.state.runs[0], id: 22, path: '.github/workflows/other.yml' }];
  await expect(ciState(github, context, 'head')).resolves.toBe('pending');
  actions.state.runs = [{ ...actions.state.runs[0], id: 23, path: '.github/workflows/ci.yml', conclusion: 'success', status: 'completed' }];
  actions.state.jobs = [{ name: 'Unit tests', conclusion: 'success' }];
  await expect(ciState(github, context, 'head')).resolves.toBe('failure');
  actions.state.jobs = [{ name: 'Unit tests', conclusion: 'success' }, { name: 'E2E tests', conclusion: 'success' }];
  actions.state.reports.e2e = { stats: { expected: 0, unexpected: 0 } };
  await expect(ciState(github, context, 'head')).resolves.toBe('failure');
  actions.state.expired = true;
  await expect(ciState(github, context, 'head')).resolves.toBe('success');
  // Reports that GitHub has already removed from the listing do not block an unchanged, passing PR.
  actions.listWorkflowRunArtifacts.mockResolvedValue({ data: { artifacts: [] } });
  await expect(ciState(github, context, 'head')).resolves.toBe('success');
  // ...but a fresh run that is missing a report (or both) never passes.
  actions.state.runs = [{ ...actions.state.runs[0], created_at: new Date().toISOString() }];
  await expect(ciState(github, context, 'head')).resolves.toBe('failure');
  actions.listWorkflowRunArtifacts.mockResolvedValue({ data: { artifacts: [{ id: 31, name: `unit-report-${actions.state.runs[0].id}`, expired: false }] } });
  await expect(ciState(github, context, 'head')).resolves.toBe('failure');
});

test('each CI report is read from the attempt of the job that succeeded, including partial reruns', async () => {
  const actions = ciActions({ jobs: [{ name: 'Unit tests', conclusion: 'success', run_attempt: 1 }, { name: 'E2E tests', conclusion: 'success', run_attempt: 2 }] });
  const github = { rest: { actions }, paginate: jest.fn(ciPaginate(actions)) };
  const named = () => ({ data: { artifacts: [
    { id: 31, name: 'unit-report-20-1', expired: false }, { id: 32, name: 'e2e-report-20-2', expired: false },
    { id: 33, name: 'e2e-report-20-1', expired: false }] } });
  actions.listWorkflowRunArtifacts.mockImplementation(async () => named());
  actions.state.runs[0].created_at = new Date().toISOString();
  actions.state.runs[0].run_attempt = 2;
  await expect(ciState(github, context, 'head')).resolves.toBe('success');
  // A failing report from the successful attempt blocks, while an older failed attempt's report is ignored.
  actions.state.reports.e2e = { stats: { expected: 0, unexpected: 1 } };
  await expect(ciState(github, context, 'head')).resolves.toBe('failure');
  // Missing the attempt-specific report of a fresh run fails even if another attempt's report exists.
  actions.state.reports.e2e = e2eCi();
  actions.listWorkflowRunArtifacts.mockImplementation(async () => ({ data: { artifacts: [{ id: 31, name: 'unit-report-20-1', expired: false }, { id: 33, name: 'e2e-report-20-1', expired: false }] } }));
  await expect(ciState(github, context, 'head')).resolves.toBe('failure');
});

test('a partial rerun is judged from every attempt, as the real API omits untouched jobs for the latest filter', async () => {
  const attempts = [
    { name: 'Unit tests', conclusion: 'success', run_attempt: 1 },
    { name: 'E2E tests', conclusion: 'failure', run_attempt: 1 },
    { name: 'E2E tests', conclusion: 'success', run_attempt: 2 }];
  const actions = ciActions({ jobs: attempts });
  // Mimic GitHub: filter 'latest' returns only jobs of the newest attempt, 'all' returns every attempt.
  const paginate = jest.fn(async (method, params) => {
    if (method !== actions.listJobsForWorkflowRun) return ciPaginate(actions)(method, params);
    const jobs = actions.state.jobs;
    const newest = Math.max(...jobs.map(j => j.run_attempt));
    return params.filter === 'all' ? jobs : jobs.filter(j => j.run_attempt === newest);
  });
  const github = { rest: { actions }, paginate };
  actions.state.runs[0].created_at = new Date().toISOString();
  actions.state.runs[0].run_attempt = 2;
  actions.listWorkflowRunArtifacts.mockImplementation(async () => ({ data: { artifacts: [
    { id: 31, name: 'unit-report-20-1', expired: false }, { id: 32, name: 'e2e-report-20-2', expired: false }] } }));
  await expect(ciState(github, context, 'head')).resolves.toBe('success');
  // The most recent execution of a job decides: a later failed attempt overrides an earlier success.
  actions.state.jobs = [...attempts, { name: 'Unit tests', conclusion: 'failure', run_attempt: 3 }];
  await expect(ciState(github, context, 'head')).resolves.toBe('failure');
});

test('only default-branch review workflow runs can supply a cached verdict', async () => {
  const repo = { full_name: 'team/app' };
  const ok = { repository: repo, path: '.github/workflows/pr-review.yml', event: 'pull_request_target', head_branch: 'feature' };
  expect(trustedReviewRun(ok, context)).toBe(true);
  expect(trustedReviewRun({ ...ok, path: '.github/workflows/ci.yml' }, context)).toBe(false);
  expect(trustedReviewRun({ ...ok, event: 'pull_request' }, context)).toBe(false);
  expect(trustedReviewRun({ ...ok, event: 'push' }, context)).toBe(false);
  expect(trustedReviewRun({ ...ok, event: 'push', head_branch: 'main' }, context)).toBe(true);
  expect(trustedReviewRun({ ...ok, path: '.github/workflows/issue-agent.yml', event: 'workflow_dispatch', head_branch: 'maintenance/x' }, context)).toBe(false);
  expect(trustedReviewRun({ ...ok, repository: { full_name: 'fork/app' } }, context)).toBe(false);
  const artifacts = [{ id: 10, name: 'pr-review-4-7-1', expired: false }];
  const github = { rest: { repos: { listCommitStatusesForRef: jest.fn() }, actions: {
    getWorkflowRun: jest.fn().mockResolvedValue({ data: { id: 7, run_attempt: 1, ...ok, path: '.github/workflows/ci.yml' } }),
    listWorkflowRunArtifacts: jest.fn().mockResolvedValue({ data: { artifacts } }), downloadArtifact: jest.fn() } },
    paginate: jest.fn().mockResolvedValue([{ context: 'Review gate', state: 'success', creator: { login: 'github-actions[bot]' }, description: 'AI:identity', target_url: 'https://github.com/team/app/actions/runs/7' }]) };
  await expect(cached(github, context, pull, 'identity', { base: BASE })).resolves.toBeNull();
  expect(github.rest.actions.downloadArtifact).not.toHaveBeenCalled();
  github.rest.actions.getWorkflowRun.mockResolvedValue({ data: { id: 7, run_attempt: 1, ...ok } });
  await expect(cached(github, context, pull, 'identity', { base: BASE })).resolves.toBeNull();
  expect(github.rest.actions.downloadArtifact).not.toHaveBeenCalled();
});

test('a reused verdict also requires that run’s passing harness evidence for the same head/base', async () => {
  const verdict = { approved: true, summary: 'Requirements, implementation and assertions match with no blocking defect.', findings: [] };
  const run = { id: 7, run_attempt: 1, repository: { full_name: 'team/app' }, path: '.github/workflows/pr-review.yml', event: 'schedule' };
  const files = { 10: { 'snapshot.json': { identity: 'identity', number: 4, sha: 'head', base: BASE }, 'verdict.json': verdict }, 11: { 'evidence.json': { ...evidence(), sha: 'head' } } };
  const github = { rest: { repos: { listCommitStatusesForRef: jest.fn() }, actions: {
    getWorkflowRun: jest.fn().mockResolvedValue({ data: run }),
    listWorkflowRunArtifacts: jest.fn().mockResolvedValue({ data: { artifacts: [{ id: 10, name: 'pr-review-4-7-1', expired: false }, { id: 11, name: 'pr-tests-4-7-1', expired: false }] } }),
    downloadArtifact: jest.fn(async ({ artifact_id }) => ({ status: 200, data: zipMany(files[artifact_id]) })) } },
    paginate: jest.fn().mockResolvedValue([{ context: 'Review gate', state: 'success', creator: { login: 'github-actions[bot]' }, description: 'AI:identity', target_url: 'https://github.com/team/app/actions/runs/7' }]) };
  await expect(cached(github, context, pull, 'identity', { base: BASE })).resolves.toMatchObject({ verdict: { approved: true } });
  files[11]['evidence.json'].unit.exitCode = 1;
  await expect(cached(github, context, pull, 'identity', { base: BASE })).resolves.toBeNull();
  files[11]['evidence.json'].unit.exitCode = 0;
  await expect(cached(github, context, pull, 'identity', { base: 'c'.repeat(40) })).resolves.toBeNull();
});

test('review waits for, and fails on, mandatory CI before running the harness or AI review', async () => {
  const github = gateGithub();
  const core = { setOutput: jest.fn() };
  const actions = github.rest.actions;
  actions.state.runs = [{ ...actions.state.runs[0], status: 'in_progress', conclusion: null }];
  github.paginate.mockImplementation(ciPaginate(actions, async method => method === github.rest.pulls.listReviews ? [] : [{ sha: 'design' }, { sha: 'code' }]));
  await prepare({ github, context, core, number: 4, sha: 'head', directory: 'unused' });
  expect(core.setOutput).not.toHaveBeenCalled();
  expect(github.rest.repos.createCommitStatus).toHaveBeenLastCalledWith(expect.objectContaining({ context: 'Review gate', state: 'pending', description: 'Waiting for mandatory Unit/E2E CI.' }));
  actions.state.runs = [{ ...actions.state.runs[0], status: 'completed', conclusion: 'failure' }];
  await prepare({ github, context, core, number: 4, sha: 'head', directory: 'unused' });
  expect(github.rest.repos.createCommitStatus).toHaveBeenLastCalledWith(expect.objectContaining({ context: 'Review gate', state: 'failure', description: 'Mandatory Unit/E2E CI failed.' }));
});

test('approval-blocked latest PR CI stays pending over an older successful dispatch and passes after its rerun', async () => {
  const actions = ciActions();
  const dispatch = { ...actions.state.runs[0], event: 'workflow_dispatch' };
  const approval = { ...dispatch, id: 21, event: 'pull_request', conclusion: 'action_required', run_attempt: 1 };
  actions.state.runs = [dispatch, approval];
  const github = { rest: { actions }, paginate: jest.fn(ciPaginate(actions)) };
  await expect(inspectCI(github, context, 'head')).resolves.toMatchObject({ state: 'pending', reason: 'approval_required', runId: 21, runAttempt: 1 });
  expect(github.paginate.mock.calls.some(([method]) => method === actions.listJobsForWorkflowRun)).toBe(false);
  expect(actions.listWorkflowRunArtifacts).not.toHaveBeenCalled();
  actions.state.runs[1] = { ...approval, status: 'in_progress', conclusion: null, run_attempt: 2 };
  await expect(inspectCI(github, context, 'head')).resolves.toMatchObject({ state: 'pending', runId: 21, runAttempt: 2 });
  actions.state.runs[1] = { ...approval, conclusion: 'success', run_attempt: 2 };
  await expect(inspectCI(github, context, 'head')).resolves.toMatchObject({ state: 'success', runId: 21, runAttempt: 2 });
});

test.each(['failure', 'cancelled', 'timed_out', 'skipped', 'neutral'])('unsuccessful terminal CI %s cannot pass the shared policy', async conclusion => {
  const actions = ciActions();
  actions.state.runs[0].conclusion = conclusion;
  const github = { rest: { actions }, paginate: jest.fn(ciPaginate(actions)) };
  await expect(inspectCI(github, context, 'head')).resolves.toMatchObject({ state: 'failure', reason: conclusion });
  expect(actions.listWorkflowRunArtifacts).not.toHaveBeenCalled();
});

test('official CI selection binds workflow path, head and optional branch', async () => {
  const actions = ciActions();
  const ours = { ...actions.state.runs[0], head_branch: 'feature', path: '.github/workflows/ci.yml@refs/heads/feature' };
  actions.state.runs = [ours,
    { ...ours, id: 21, head_branch: 'other', conclusion: 'failure' },
    { ...ours, id: 22, head_sha: 'other', conclusion: 'failure' },
    { ...ours, id: 23, workflow_id: 99, conclusion: 'failure' },
    { ...ours, id: 24, path: '.github/workflows/ci.yml-fake', conclusion: 'failure' },
    { ...ours, id: 25, event: 'workflow_call', conclusion: 'failure' }];
  const github = { rest: { actions }, paginate: jest.fn(ciPaginate(actions)) };
  await expect(inspectCI(github, context, 'head', { branch: 'feature' })).resolves.toMatchObject({ state: 'success', runId: 20 });
  expect(github.paginate).toHaveBeenCalledWith(actions.listWorkflowRuns, expect.objectContaining({ head_sha: 'head', branch: 'feature' }));
});

test('prepare reports approval waiting without starting harness or AI work', async () => {
  const github = gateGithub(), core = { setOutput: jest.fn() }, actions = github.rest.actions;
  actions.state.runs[0].conclusion = 'action_required';
  github.paginate.mockImplementation(ciPaginate(actions, async method => method === github.rest.pulls.listReviews ? [] : [{ sha: 'design' }, { sha: 'code' }]));
  await prepare({ github, context, core, number: 4, sha: 'head', directory: 'unused' });
  expect(core.setOutput).not.toHaveBeenCalled();
  expect(actions.listWorkflowRunArtifacts).not.toHaveBeenCalled();
  expect(github.rest.repos.createCommitStatus).toHaveBeenLastCalledWith(expect.objectContaining({ context: 'Review gate', state: 'pending', description: expect.stringContaining('approval required') }));
});

test.each([
  ['approval', { conclusion: 'action_required' }, 'approval_required'],
  ['same-ID rerun', { status: 'in_progress', conclusion: null, run_attempt: 2 }, 'in_progress'],
  ['a completed new attempt', { conclusion: 'success', run_attempt: 2 }, 'changed'],
])('CI is refreshed after report reads discover %s', async (_, change, reason) => {
  const actions = ciActions();
  const initial = { ...actions.state.runs[0] };
  const download = actions.downloadArtifact.getMockImplementation();
  actions.downloadArtifact.mockImplementation(async params => {
    const result = await download(params);
    if (params.artifact_id === 32) actions.state.runs = [{ ...initial, ...change }];
    return result;
  });
  const github = { rest: { actions }, paginate: jest.fn(ciPaginate(actions)) };
  await expect(inspectCI(github, context, 'head')).resolves.toMatchObject({ state: 'pending', reason });
  expect(actions.downloadArtifact).toHaveBeenCalledTimes(2);
});

test('publication checks CI after asynchronous tooling lookups can start a rerun', async () => {
  const github = gateGithub(), actions = github.rest.actions;
  github.paginate.mockImplementation(ciPaginate(actions, async method => method === github.rest.pulls.listReviews ? [] : [{ sha: 'design' }, { sha: 'code' }]));
  const { identity } = await validate({ github, context, number: 4, sha: 'head' });
  const read = github.rest.repos.getContent.getMockImplementation();
  github.rest.repos.getContent.mockImplementation(async params => {
    if (params.path === 'package.json') {
      actions.state.runs[0] = { ...actions.state.runs[0], status: 'in_progress', conclusion: null, run_attempt: 2 };
      return { data: { sha: 'unchanged' } };
    }
    return read(params);
  });
  await publish({ github, context, snapshot: { number: 4, sha: 'head', base: BASE, identity },
    verdict: { approved: true, summary: 'Requirements, implementation and assertions match with no blocking defect.', findings: [] }, evidence: { ...evidence(), sha: 'head' } });
  expect(github.rest.repos.createCommitStatus).toHaveBeenLastCalledWith(expect.objectContaining({ context: 'Review gate', state: 'pending' }));
  expect(github.rest.repos.createCommitStatus.mock.calls.some(([s]) => s.context === 'Review gate' && s.state === 'success')).toBe(false);
});

test.each([
  ['approval during cache validation', { conclusion: 'action_required' }, 'pending'],
  ['rerun during cache validation', { status: 'in_progress', conclusion: null, run_attempt: 2 }, 'pending'],
  ['approval during cached status lookup', { conclusion: 'action_required', atStatus: true }, 'pending'],
  ['unchanged passing CI', {}, 'success'],
  ['unchanged rejected verdict with passing CI', { rejected: true }, 'failure'],
])('cached approval rechecks %s before restoring success', async (_, change, expected) => {
  const github = gateGithub(), actions = github.rest.actions, core = { setOutput: jest.fn() };
  github.paginate.mockImplementation(ciPaginate(actions, async method => method === github.rest.pulls.listReviews ? [] : [{ sha: 'design' }, { sha: 'code' }]));
  const { identity } = await validate({ github, context, number: 4, sha: 'head' });
  github.rest.repos.listCommitStatusesForRef = jest.fn();
  const verdict = { approved: !change.rejected, summary: 'Requirements, implementation and assertions match with no blocking defect.', findings: [] };
  const prior = { context: 'Review gate', state: change.rejected ? 'failure' : 'success', creator: { login: 'github-actions[bot]' }, description: `${change.rejected ? 'Rejected' : 'AI'}:${identity}`, target_url: 'https://github.com/team/app/actions/runs/7' };
  if (change.atStatus) {
    let lookups = 0;
    github.rest.repos.getCombinedStatusForRef.mockImplementation(async () => {
      if (++lookups === 4) actions.state.runs[0] = { ...actions.state.runs[0], conclusion: change.conclusion };
      return { data: { statuses: [] } };
    });
  }
  const files = { 10: { 'snapshot.json': { identity, number: 4, sha: 'head', base: BASE }, 'verdict.json': verdict }, 11: { 'evidence.json': { ...evidence(), sha: 'head' } } };
  const listArtifacts = actions.listWorkflowRunArtifacts.getMockImplementation(), download = actions.downloadArtifact.getMockImplementation();
  actions.getWorkflowRun = jest.fn().mockResolvedValue({ data: { id: 7, run_attempt: 1, repository: { full_name: 'team/app' }, path: '.github/workflows/pr-review.yml', event: 'schedule' } });
  actions.listWorkflowRunArtifacts.mockImplementation(async params => params.run_id === 7 ? { data: { artifacts: [
    { id: 10, name: 'pr-review-4-7-1', expired: false }, { id: 11, name: 'pr-tests-4-7-1', expired: false },
  ] } } : listArtifacts(params));
  actions.downloadArtifact.mockImplementation(async params => {
    if (!files[params.artifact_id]) return download(params);
    if (params.artifact_id === 11 && !change.atStatus) actions.state.runs[0] = { ...actions.state.runs[0], ...change };
    return { status: 200, data: zipMany(files[params.artifact_id]) };
  });
  github.paginate.mockImplementation(ciPaginate(actions, async method => method === github.rest.repos.listCommitStatusesForRef ? [prior] : method === github.rest.pulls.listReviews ? [] : [{ sha: 'design' }, { sha: 'code' }]));
  await prepare({ github, context, core, number: 4, sha: 'head', directory: 'unused' });
  expect(actions.downloadArtifact).toHaveBeenCalledWith(expect.objectContaining({ artifact_id: 11 }));
  expect(core.setOutput).not.toHaveBeenCalled();
  expect(github.rest.repos.createCommitStatus).toHaveBeenLastCalledWith(expect.objectContaining({ context: 'Review gate', state: expected }));
  if (expected === 'pending') expect(github.rest.repos.createCommitStatus.mock.calls.some(([s]) => s.context === 'Review gate' && s.state === 'success')).toBe(false);
});

test('fresh review rechecks CI after the diff read before enabling harness or AI', async () => {
  const github = gateGithub(), actions = github.rest.actions, core = { setOutput: jest.fn() };
  github.paginate.mockImplementation(ciPaginate(actions, async method => method === github.rest.pulls.listReviews ? [] : [{ sha: 'design' }, { sha: 'code' }]));
  const compare = github.rest.repos.compareCommits.getMockImplementation();
  github.rest.repos.compareCommits.mockImplementation(async params => {
    if (params.mediaType?.format !== 'diff') return compare(params);
    actions.state.runs[0] = { ...actions.state.runs[0], conclusion: 'action_required' };
    return { data: 'diff --git a/public/app.js b/public/app.js' };
  });
  await prepare({ github, context, core, number: 4, sha: 'head', directory: 'unused' });
  expect(core.setOutput).not.toHaveBeenCalled();
  expect(github.rest.repos.createCommitStatus).toHaveBeenLastCalledWith(expect.objectContaining({ context: 'Review gate', state: 'pending', description: expect.stringContaining('approval required') }));
});

test('successful publication rechecks CI after the final status lookup and does not announce approval if it changed', async () => {
  const github = gateGithub(), actions = github.rest.actions;
  github.paginate.mockImplementation(ciPaginate(actions, async method => method === github.rest.pulls.listReviews ? [] : [{ sha: 'design' }, { sha: 'code' }]));
  const { identity } = await validate({ github, context, number: 4, sha: 'head' });
  github.rest.repos.getCombinedStatusForRef.mockImplementation(async () => {
    actions.state.runs[0] = { ...actions.state.runs[0], conclusion: 'action_required' };
    return { data: { statuses: [] } };
  });
  github.rest.issues.createComment = jest.fn();
  await publish({ github, context, snapshot: { number: 4, sha: 'head', base: BASE, identity },
    verdict: { approved: true, summary: 'Requirements, implementation and assertions match with no blocking defect.', findings: [] }, evidence: { ...evidence(), sha: 'head' } });
  expect(github.rest.repos.createCommitStatus).toHaveBeenLastCalledWith(expect.objectContaining({ context: 'Review gate', state: 'pending' }));
  expect(github.rest.issues.createComment).not.toHaveBeenCalled();
});

test.each(['required jobs', 'missing reports', 'failed reports', 'artifact error'])('old %s cannot fail a new pending attempt', async phase => {
  const actions = ciActions();
  actions.state.runs[0].created_at = new Date().toISOString();
  const startRerun = () => { actions.state.runs[0] = { ...actions.state.runs[0], status: 'in_progress', conclusion: null, run_attempt: 2 }; };
  const paginate = ciPaginate(actions), download = actions.downloadArtifact.getMockImplementation();
  const github = { rest: { actions }, paginate: jest.fn(async (method, params) => {
    if (phase === 'required jobs' && method === actions.listJobsForWorkflowRun) { startRerun(); return []; }
    return paginate(method, params);
  }) };
  if (phase === 'missing reports') actions.listWorkflowRunArtifacts.mockImplementation(async () => { startRerun(); return { data: { artifacts: [] } }; });
  if (['failed reports', 'artifact error'].includes(phase)) actions.downloadArtifact.mockImplementation(async params => {
    if (params.artifact_id !== 32) return download(params);
    startRerun();
    if (phase === 'artifact error') throw new Error('Old attempt artifact disappeared');
    return { status: 200, data: zip('e2e-results.json', { stats: { expected: 0, unexpected: 1 } }) };
  });
  await expect(inspectCI(github, context, 'head')).resolves.toMatchObject({ state: 'pending', reason: 'in_progress', runAttempt: 2 });
});

test('artifact verification errors still fail closed when the current CI attempt did not change', async () => {
  const actions = ciActions();
  actions.downloadArtifact.mockRejectedValue(new Error('Malformed current report'));
  const github = { rest: { actions }, paginate: jest.fn(ciPaginate(actions)) };
  await expect(inspectCI(github, context, 'head')).resolves.toMatchObject({ state: 'failure', reason: 'verification_error' });
});

test.each([
  ['a pending rerun', { status: 'in_progress', conclusion: null, run_attempt: 2 }],
  ['a successful rerun awaiting review', { status: 'completed', conclusion: 'success', run_attempt: 2 }],
])('CI-derived failure status rechecks %s during its final status lookup', async (_, change) => {
  const github = gateGithub(), actions = github.rest.actions, core = { setOutput: jest.fn() };
  actions.state.runs[0].conclusion = 'failure';
  let calls = 0;
  github.rest.repos.getCombinedStatusForRef.mockImplementation(async () => {
    if (++calls === 4) actions.state.runs[0] = { ...actions.state.runs[0], ...change };
    return { data: { statuses: [] } };
  });
  github.paginate.mockImplementation(ciPaginate(actions, async method => method === github.rest.pulls.listReviews ? [] : [{ sha: 'design' }, { sha: 'code' }]));
  await prepare({ github, context, core, number: 4, sha: 'head', directory: 'unused' });
  expect(core.setOutput).not.toHaveBeenCalled();
  expect(github.rest.repos.createCommitStatus).toHaveBeenLastCalledWith(expect.objectContaining({ context: 'Review gate', state: 'pending' }));
});

test.each([
  ['approval', { status: 'completed', conclusion: 'action_required' }],
  ['rerun', { status: 'in_progress', conclusion: null, run_attempt: 2 }],
])('publication stays pending if CI starts waiting for %s after a valid review', async (_, state) => {
  const github = gateGithub(), actions = github.rest.actions;
  actions.state.runs[0] = { ...actions.state.runs[0], ...state };
  github.paginate.mockImplementation(ciPaginate(actions, async method => method === github.rest.pulls.listReviews ? [] : [{ sha: 'design' }, { sha: 'code' }]));
  const { identity } = await validate({ github, context, number: 4, sha: 'head' });
  const snapshot = { number: 4, sha: 'head', base: BASE, identity };
  const verdict = { approved: true, summary: 'Requirements, implementation and assertions match with no blocking defect.', findings: [] };
  await publish({ github, context, snapshot, verdict, evidence: { ...evidence(), sha: 'head' } });
  expect(github.rest.repos.createCommitStatus).toHaveBeenLastCalledWith(expect.objectContaining({ context: 'Review gate', state: 'pending' }));
  expect(github.rest.repos.createCommitStatus.mock.calls.some(([s]) => s.context === 'Review gate' && s.state === 'success')).toBe(false);
});

test('a stale success is invalidated before fallible checks and errors leave a blocking status', async () => {
  const github = gateGithub({ context: 'Review gate', state: 'success', description: 'AI:old-identity', creator: { login: 'github-actions[bot]' } });
  github.paginate.mockImplementation(async method => {
    if (method === github.rest.pulls.listReviews) throw Object.assign(new Error('API unavailable'), { status: 502 });
    return [{ sha: 'design' }, { sha: 'code' }];
  });
  await expect(prepare({ github, context, core: { setOutput: jest.fn() }, number: 4, sha: 'head', directory: 'unused' })).rejects.toThrow('API unavailable');
  const gate = github.rest.repos.createCommitStatus.mock.calls.map(c => c[0]).filter(c => c.context === 'Review gate');
  expect(gate[0]).toMatchObject({ state: 'pending', description: expect.stringMatching(/^Rechecking:/) });
  expect(gate.at(-1)).toMatchObject({ state: 'failure', description: expect.stringContaining('API unavailable') });
});

test('a head that does not contain the current main tip is never reviewed or approved', async () => {
  const github = gateGithub();
  github.rest.repos.compareCommits.mockResolvedValue({ data: { behind_by: 2 } });
  const core = { setOutput: jest.fn() };
  await prepare({ github, context, core, number: 4, sha: 'head', directory: 'unused' });
  expect(core.setOutput).not.toHaveBeenCalled();
  expect(github.rest.repos.createCommitStatus).toHaveBeenLastCalledWith(expect.objectContaining({ context: 'Review gate', state: 'pending', description: expect.stringContaining('Update the branch') }));
});

test('publication fails closed for missing evidence and for a changed base', async () => {
  const github = gateGithub();
  github.paginate.mockImplementation(async method => method === github.rest.pulls.listReviews ? [] : [{ sha: 'design' }, { sha: 'code' }]);
  const { identity } = await validate({ github, context, number: 4, sha: 'head' });
  const snapshot = { number: 4, sha: 'head', base: BASE, identity };
  const verdict = { approved: true, summary: 'Requirements, implementation and assertions match with no blocking defect.', findings: [] };
  await publish({ github, context, snapshot, verdict });
  expect(github.rest.repos.createCommitStatus).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'failure', description: 'Trusted harness produced no evidence.' }));
  github.rest.repos.getBranch.mockResolvedValue({ data: { commit: { sha: 'c'.repeat(40) } } });
  await publish({ github, context, snapshot, verdict, evidence: { ...evidence(), sha: 'head' } });
  expect(github.rest.repos.createCommitStatus).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'failure', description: 'Review metadata/base/requirements changed.' }));
});

test('publication rechecks owner approval for tooling changes after the review ran', async () => {
  const github = gateGithub();
  const actions = github.rest.actions;
  const specData = (await github.rest.repos.getContent({})).data;
  github.rest.repos.getContent.mockImplementation(async ({ path, ref }) => (
    ['package.json', 'package-lock.json', '.npmrc', '.github/workflows/ci.yml'].includes(path) ? { data: { sha: ref === 'head' ? 'changed' : 'base' } } : { data: specData }));
  github.paginate.mockImplementation(ciPaginate(actions, async method => method === github.rest.pulls.listReviews ? [] : [{ sha: 'design' }, { sha: 'code' }]));
  const { identity } = await validate({ github, context, number: 4, sha: 'head' });
  const snapshot = { number: 4, sha: 'head', base: BASE, identity };
  const verdict = { approved: true, summary: 'Requirements, implementation and assertions match with no blocking defect.', findings: [] };
  await publish({ github, context, snapshot, verdict, evidence: { ...evidence(), sha: 'head' } });
  expect(github.rest.repos.createCommitStatus).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'failure', description: expect.stringContaining('need owner approval') }));
});

test('dependency configuration including a new .npmrc counts as a tooling change', async () => {
  const { toolingChanged } = require('../../automation/review.cjs');
  const files = { main: { 'package.json': 'p', 'package-lock.json': 'l', '.github/workflows/ci.yml': 'c' }, head: { 'package.json': 'p', 'package-lock.json': 'l', '.github/workflows/ci.yml': 'c' } };
  const github = { rest: { repos: { getContent: jest.fn(async ({ path, ref }) => {
    const sha = files[ref === 'main' ? 'main' : 'head'][path];
    if (!sha) throw Object.assign(new Error('Not Found'), { status: 404 });
    return { data: { sha } };
  }) } } };
  await expect(toolingChanged(github, context, pull)).resolves.toBe(false);
  files.head['.npmrc'] = 'registry';
  await expect(toolingChanged(github, context, pull)).resolves.toBe(true);
});

test('the reviewer prompt names the checks and CODEOWNERS approval as the boundary, not owner-only updates', () => {
  const text = require('node:fs').readFileSync(require('node:path').join(__dirname, '../../automation/review.cjs'), 'utf8');
  expect(text).not.toMatch(/owner-only/i);
  expect(text).toContain('required checks (Unit tests, E2E tests, Issue linkage, Spec first, Review gate) plus one native CODEOWNERS approval');
});

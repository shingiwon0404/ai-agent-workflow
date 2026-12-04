const fs = require('node:fs');
const path = require('node:path');
const yaml = require('js-yaml');
const { wake } = require('../../automation/wake-review.cjs');
const root = path.resolve(__dirname, '../..');
const workflow = yaml.load(fs.readFileSync(path.join(root, '.github/workflows/issue-agent.yml'), 'utf8'));
const SHA = 'a'.repeat(40);
const context = { repo: { owner: 'team', repo: 'app' }, runId: 7, payload: { repository: { default_branch: 'main' } } };
const START = '2026-01-01T00:00:00Z';
const pull = (over = {}) => ({ number: 5, state: 'open', base: { ref: 'main' }, head: { ref: 'ai/issue-3', repo: { full_name: 'team/app' } }, ...over });
function setup({ pulls = [pull()], runs = [[{ id: 9, head_sha: SHA, status: 'completed', head_branch: 'ai/issue-3', created_at: '2026-01-01T00:05:00Z' }]], officialRuns, sha = SHA } = {}) {
  let call = 0, officialCall = 0, latestOwn = [];
  const github = { rest: {
    actions: {
      listWorkflowRuns: jest.fn().mockImplementation(async () => ({ data: { workflow_runs: latestOwn = runs[Math.min(call++, runs.length - 1)].map(r => ({ conclusion: r.status === 'completed' ? 'success' : null, ...r })) } })),
      getWorkflow: jest.fn().mockResolvedValue({ data: { id: 77 } }),
      listJobsForWorkflowRun: jest.fn(),
      listWorkflowRunArtifacts: jest.fn(async ({ run_id }) => ({ data: { artifacts: [
        { name: `unit-report-${run_id}`, expired: true }, { name: `e2e-report-${run_id}`, expired: true },
      ] } })),
      createWorkflowDispatch: jest.fn().mockResolvedValue({}),
    },
    pulls: { list: jest.fn().mockResolvedValue({ data: pulls }), get: jest.fn().mockResolvedValue({ data: pulls[0] }) },
    git: { getRef: jest.fn().mockResolvedValue({ data: { object: { sha } } }) },
  } };
  github.paginate = jest.fn(async method => {
    if (method === github.rest.actions.listWorkflowRuns) {
      const selected = officialRuns ? [...latestOwn, ...officialRuns[Math.min(officialCall++, officialRuns.length - 1)]] : latestOwn;
      const merged = new Map();
      for (const r of selected) merged.set(r.id, { workflow_id: 77, path: '.github/workflows/ci.yml', event: 'workflow_dispatch', conclusion: 'success', ...merged.get(r.id), ...r });
      return [...merged.values()];
    }
    if (method === github.rest.actions.listJobsForWorkflowRun) return [{ name: 'Unit tests', conclusion: 'success' }, { name: 'E2E tests', conclusion: 'success' }];
    throw new Error('Unexpected paginated method');
  });
  return { github, core: { notice: jest.fn() }, sleep: jest.fn().mockResolvedValue(), ownRuns: () => latestOwn };
}
const run = (env, extra = {}) => wake({ github: env.github, context, core: env.core, branch: 'ai/issue-3', sha: SHA, sleep: env.sleep, since: START, intervalMs: 1, timeoutMs: 60000, ...extra });

test('dispatches the review on main with the PR number and tested SHA once CI completed', async () => {
  const env = setup();
  await run(env);
  expect(env.github.rest.actions.listWorkflowRuns).toHaveBeenCalledWith(expect.objectContaining({ workflow_id: 'ci.yml', head_sha: SHA, event: 'workflow_dispatch' }));
  expect(env.github.rest.actions.createWorkflowDispatch).toHaveBeenCalledWith({ owner: 'team', repo: 'app', workflow_id: 'pr-review.yml', ref: 'main', inputs: { pull_number: '5', expected_sha: SHA } });
});

test('waits while CI is queued or in progress and ignores older or other-SHA runs', async () => {
  const stale = { id: 99, head_branch: 'ai/issue-3', head_sha: SHA, status: 'completed', created_at: '2025-12-31T00:00:00Z' };
  const other = { id: 98, head_branch: 'ai/issue-3', head_sha: 'b'.repeat(40), status: 'completed', created_at: '2026-01-01T00:06:00Z' };
  const pending = { id: 9, head_branch: 'ai/issue-3', head_sha: SHA, status: 'in_progress', created_at: '2026-01-01T00:05:00Z' };
  const env = setup({ runs: [[stale, other], [pending, stale], [{ ...pending, status: 'completed' }, stale]] });
  await run(env);
  expect(env.sleep).toHaveBeenCalledTimes(3);
  expect(env.github.rest.actions.createWorkflowDispatch).toHaveBeenCalledTimes(1);
});

test('uses the supplied PR number for release branches', async () => {
  const env = setup();
  await run(env, { number: '5' });
  expect(env.github.rest.pulls.get).toHaveBeenCalledWith({ owner: 'team', repo: 'app', pull_number: 5 });
  expect(env.github.rest.pulls.list).not.toHaveBeenCalled();
  expect(env.github.rest.actions.createWorkflowDispatch).toHaveBeenCalled();
});

test.each([
  ['no open PR', { pulls: [] }],
  ['a PR from a fork', { pulls: [pull({ head: { ref: 'ai/issue-3', repo: { full_name: 'fork/app' } } })] }],
  ['a closed PR', { pulls: [pull({ state: 'closed' })] }],
  ['a PR not targeting main', { pulls: [pull({ base: { ref: 'dev' } })] }],
  ['a branch that moved after the tested commit', { sha: 'c'.repeat(40) }],
])('does not dispatch for %s', async (_, options) => {
  const env = setup(options);
  await run(env);
  expect(env.github.rest.actions.createWorkflowDispatch).not.toHaveBeenCalled();
  expect(env.core.notice).toHaveBeenCalledWith(expect.stringContaining('skipped'));
});

test('gives up quietly when CI never completes within the limit', async () => {
  const env = setup({ runs: [[]] });
  await run(env, { timeoutMs: 0 });
  expect(env.github.rest.actions.createWorkflowDispatch).not.toHaveBeenCalled();
  expect(env.core.notice).toHaveBeenCalledWith(expect.stringContaining('scheduled review'));
});

test('requires a branch and a full SHA and propagates dispatch failures', async () => {
  await expect(run(setup(), { sha: 'abc' })).rejects.toThrow('exact SHA');
  const env = setup();
  env.github.rest.actions.createWorkflowDispatch.mockRejectedValue(new Error('dispatch unavailable'));
  await expect(run(env)).rejects.toThrow('dispatch unavailable');
});

test('workflow wires both wake jobs to default-branch code with minimal permissions', () => {
  expect(workflow.jobs.publish.outputs.dispatched).toContain("steps.dispatch.outputs.stopped != 'true'");
  for (const [name, needs] of [['wake_review', ['implement', 'publish']], ['release_wake', 'release_pr']]) {
    const job = workflow.jobs[name];
    expect(job.needs).toEqual(needs);
    expect(job.permissions).toEqual({ actions: 'write', contents: 'read', 'pull-requests': 'read' });
    expect(job.steps[0].with.ref).toBe('${{ github.event.repository.default_branch }}');
    expect(job.steps[0].with['persist-credentials']).toBe(false);
    expect(job.steps[1].with.script).toContain("automation/wake-review.cjs");
  }
  expect(workflow.jobs.wake_review.if).toContain("needs.publish.outputs.dispatched == 'true'");
});

test('ignores a same-SHA completed dispatch on another branch', async () => {
  const foreign = { id: 50, head_branch: 'other', head_sha: SHA, status: 'completed', created_at: '2026-01-01T00:04:00Z' };
  const ours = { id: 9, head_branch: 'ai/issue-3', head_sha: SHA, status: 'in_progress', created_at: '2026-01-01T00:05:00Z' };
  const env = setup({ runs: [[foreign, ours], [foreign, { ...ours, status: 'completed' }]] });
  await run(env);
  expect(env.sleep).toHaveBeenCalledTimes(2);
  expect(env.github.rest.actions.createWorkflowDispatch).toHaveBeenCalledTimes(1);
});

test('revalidates the PR and branch right before dispatching and skips a deleted branch quietly', async () => {
  const closed = setup();
  closed.github.rest.pulls.list.mockResolvedValueOnce({ data: [pull()] }).mockResolvedValueOnce({ data: [] });
  await run(closed);
  expect(closed.github.rest.actions.createWorkflowDispatch).not.toHaveBeenCalled();
  const deleted = setup();
  deleted.github.rest.git.getRef.mockRejectedValue(Object.assign(new Error('Not Found'), { status: 404 }));
  await run(deleted);
  expect(deleted.github.rest.actions.createWorkflowDispatch).not.toHaveBeenCalled();
  expect(deleted.core.notice).toHaveBeenCalledWith(expect.stringContaining('deleted'));
  const broken = setup();
  broken.github.rest.git.getRef.mockRejectedValue(Object.assign(new Error('boom'), { status: 500 }));
  await expect(run(broken)).rejects.toThrow('boom');
});

test('waits for every overlapping same-branch dispatch and for the completed set to be stable', async () => {
  const mk = (id, status) => ({ id, head_branch: 'ai/issue-3', head_sha: SHA, status, created_at: '2026-01-01T00:05:00Z' });
  const env = setup({ runs: [[mk(8, 'completed')], [mk(8, 'completed'), mk(9, 'queued')], [mk(8, 'completed'), mk(9, 'completed')]] });
  await run(env);
  expect(env.github.rest.actions.listWorkflowRuns).toHaveBeenCalledTimes(5);
  expect(env.github.rest.actions.createWorkflowDispatch).toHaveBeenCalledTimes(1);
});

test('does not dispatch when CI only completed after the time limit', async () => {
  const env = setup();
  await run(env, { timeoutMs: 0 });
  expect(env.github.rest.actions.createWorkflowDispatch).not.toHaveBeenCalled();
});

test('requires the CI dispatch time and ignores same-branch runs created before it', async () => {
  await expect(run(setup(), { since: undefined })).rejects.toThrow('dispatch time');
  const before = { id: 8, head_branch: 'ai/issue-3', head_sha: SHA, status: 'completed', created_at: '2026-01-01T00:00:00Z' };
  const ours = { id: 9, head_branch: 'ai/issue-3', head_sha: SHA, status: 'in_progress', created_at: '2026-01-01T00:01:00Z' };
  const env = setup({ runs: [[before], [before, ours], [before, { ...ours, status: 'completed' }]] });
  await run(env, { since: '2026-01-01T00:00:30Z' });
  expect(env.sleep).toHaveBeenCalledTimes(3);
  expect(env.github.rest.actions.createWorkflowDispatch).toHaveBeenCalledTimes(1);
});

test('does not dispatch when the time limit passes during the final confirmation', async () => {
  let calls = 0;
  const spy = jest.spyOn(Date, 'now').mockImplementation(() => (++calls <= 4 ? 0 : 5000));
  try {
    const env = setup();
    await run(env, { timeoutMs: 1000 });
    expect(env.github.rest.actions.createWorkflowDispatch).not.toHaveBeenCalled();
    expect(env.core.notice).toHaveBeenCalledWith(expect.stringContaining('skipped'));
  } finally { spy.mockRestore(); }
});

test('workflow passes the instant of the CI dispatch to the wake jobs', () => {
  expect(workflow.jobs.publish.outputs.dispatched_at).toContain('steps.dispatch.outputs.at');
  expect(workflow.jobs.release_pr.outputs.dispatched_at).toContain('steps.publish.outputs.at');
  expect(workflow.jobs.wake_review.steps[1].env.DISPATCHED_AT).toContain('needs.publish.outputs.dispatched_at');
  expect(workflow.jobs.release_wake.steps[1].env.DISPATCHED_AT).toContain('needs.release_pr.outputs.dispatched_at');
});

test('does not dispatch when the deadline passes during the final branch lookup', async () => {
  let now = 0, lookups = 0;
  const spy = jest.spyOn(Date, 'now').mockImplementation(() => now);
  try {
    const env = setup();
    env.github.rest.git.getRef.mockImplementation(async () => { if (++lookups >= 3) now = 5000; return { data: { object: { sha: SHA } } }; });
    await run(env, { timeoutMs: 1000 });
    expect(lookups).toBe(3);
    expect(env.github.rest.actions.createWorkflowDispatch).not.toHaveBeenCalled();
  } finally { spy.mockRestore(); }
});

test('a run created before the dispatch instant never qualifies, even by a second', async () => {
  const early = { id: 8, head_branch: 'ai/issue-3', head_sha: SHA, status: 'completed', created_at: '2026-01-01T00:00:29Z' };
  const env = setup({ runs: [[early]] });
  await run(env, { since: '2026-01-01T00:00:30Z', timeoutMs: 1000 });
  expect(env.github.rest.actions.createWorkflowDispatch).not.toHaveBeenCalled();
});

test('accepts a run reported at whole-second precision within the dispatch second and filters runs by branch', async () => {
  const sameSecond = { id: 9, head_branch: 'ai/issue-3', head_sha: SHA, status: 'completed', created_at: '2026-01-01T00:00:30Z' };
  const env = setup({ runs: [[sameSecond]] });
  await run(env, { since: '2026-01-01T00:00:30.400Z' });
  expect(env.github.rest.actions.createWorkflowDispatch).toHaveBeenCalledTimes(1);
  expect(env.github.rest.actions.listWorkflowRuns).toHaveBeenCalledWith(expect.objectContaining({ branch: 'ai/issue-3', per_page: 100 }));
});

const official = (id, over = {}) => ({ id, head_sha: SHA, head_branch: 'ai/issue-3', event: 'pull_request', status: 'completed', conclusion: 'success', run_attempt: 1, ...over });

test('waits for the newer PR CI approval and the same-ID rerun after an older dispatch succeeded', async () => {
  const dispatch = official(9, { event: 'workflow_dispatch' });
  const approval = official(10, { conclusion: 'action_required' });
  const queued = { ...approval, run_attempt: 2, status: 'queued', conclusion: null };
  const running = { ...queued, status: 'in_progress' };
  const passed = { ...running, status: 'completed', conclusion: 'success' };
  const env = setup({ officialRuns: [[dispatch, approval], [dispatch, queued], [dispatch, running], [dispatch, passed]] });
  env.sleep.mockImplementation(async () => {
    expect(env.github.rest.actions.createWorkflowDispatch).not.toHaveBeenCalled();
  });
  await run(env);
  expect(env.sleep).toHaveBeenCalledTimes(4);
  expect(env.github.rest.actions.createWorkflowDispatch).toHaveBeenCalledTimes(1);
  expect(env.github.paginate).toHaveBeenCalledWith(env.github.rest.actions.listWorkflowRuns, expect.objectContaining({ workflow_id: 77, head_sha: SHA, branch: 'ai/issue-3' }));
});

test('a rerun attempt change resets stable confirmation even with the same run ID and successful result', async () => {
  const first = official(10), rerun = { ...first, run_attempt: 2 };
  const env = setup({ officialRuns: [[first], [rerun]] });
  await run(env);
  expect(env.sleep).toHaveBeenCalledTimes(2);
  expect(env.github.rest.actions.createWorkflowDispatch).toHaveBeenCalledTimes(1);
});

test.each(['failure', 'cancelled', 'timed_out'])('dispatches a reevaluation after a %s rerun so the review records failure', async conclusion => {
  const env = setup({ officialRuns: [[official(10, { conclusion, run_attempt: 2 })]] });
  await run(env);
  expect(env.github.rest.actions.createWorkflowDispatch).toHaveBeenCalledTimes(1);
  // Wake-up starts verification; it never creates a successful gate or a PR approval itself.
  expect(env.github.rest.actions.listWorkflowRunArtifacts).not.toHaveBeenCalled();
});

test('resumes waiting when the final CI inspection discovers a new approval-blocked run', async () => {
  const first = official(10), approval = official(11, { conclusion: 'action_required' }), passed = { ...approval, conclusion: 'success', run_attempt: 2 };
  const env = setup({ officialRuns: [[first], [first], [first], [first], [approval], [approval], [passed]] });
  env.sleep.mockImplementation(async () => expect(env.github.rest.actions.createWorkflowDispatch).not.toHaveBeenCalled());
  await run(env);
  expect(env.sleep).toHaveBeenCalledTimes(3);
  expect(env.github.rest.actions.createWorkflowDispatch).toHaveBeenCalledTimes(1);
});

test('waits when its own dispatch requires approval even if another official CI passed', async () => {
  const approval = { ...official(9), event: 'workflow_dispatch', conclusion: 'action_required', created_at: '2026-01-01T00:05:00Z' };
  const passed = { ...approval, run_attempt: 2, conclusion: 'success' };
  const env = setup({ runs: [[approval], [passed]], officialRuns: [[official(10)]] });
  await run(env);
  expect(env.sleep).toHaveBeenCalledTimes(2);
  expect(env.github.rest.actions.createWorkflowDispatch).toHaveBeenCalledTimes(1);
});

test('a branch moving during approval waiting stops the old-SHA review', async () => {
  const env = setup({ officialRuns: [[official(10, { conclusion: 'action_required' })]] });
  env.sleep.mockImplementation(async () => env.github.rest.git.getRef.mockResolvedValue({ data: { object: { sha: 'b'.repeat(40) } } }));
  await run(env);
  expect(env.github.rest.actions.createWorkflowDispatch).not.toHaveBeenCalled();
  expect(env.core.notice).toHaveBeenCalledWith(expect.stringContaining('branch moved'));
});

test('the deadline also applies when the final CI API lookup takes too long', async () => {
  let now = 0, lookups = 0;
  const spy = jest.spyOn(Date, 'now').mockImplementation(() => now);
  try {
    const env = setup();
    const inspect = env.github.rest.actions.getWorkflow.getMockImplementation();
    env.github.rest.actions.getWorkflow.mockImplementation(async () => {
      if (++lookups === 3) now = 5000;
      return inspect();
    });
    await run(env, { timeoutMs: 1000 });
    expect(env.github.rest.actions.createWorkflowDispatch).not.toHaveBeenCalled();
    expect(env.core.notice).toHaveBeenCalledWith(expect.stringContaining('time limit'));
  } finally { spy.mockRestore(); }
});

test('rechecks the branch after the final CI report lookup before dispatch', async () => {
  const env = setup();
  let lookups = 0;
  const inspect = env.github.rest.actions.getWorkflow.getMockImplementation();
  env.github.rest.actions.getWorkflow.mockImplementation(async () => {
    if (++lookups === 3) env.github.rest.git.getRef.mockResolvedValue({ data: { object: { sha: 'c'.repeat(40) } } });
    return inspect();
  });
  await run(env);
  expect(lookups).toBe(3);
  expect(env.github.rest.actions.createWorkflowDispatch).not.toHaveBeenCalled();
});

test('refreshes overlapping dispatch attempts during final confirmation even when latest official CI is unchanged', async () => {
  const mk = (id, over = {}) => ({ ...official(id, { event: 'workflow_dispatch', ...over }), created_at: '2026-01-01T00:05:00Z' });
  const original = [mk(8), mk(9)];
  const rerunning = [mk(8, { run_attempt: 2, status: 'in_progress', conclusion: null }), mk(9)];
  const completed = [mk(8, { run_attempt: 2 }), mk(9)];
  const env = setup({ runs: [original, original, rerunning, rerunning, completed], officialRuns: [[official(10)]] });
  env.sleep.mockImplementation(async () => expect(env.github.rest.actions.createWorkflowDispatch).not.toHaveBeenCalled());
  await run(env);
  expect(env.sleep).toHaveBeenCalledTimes(4);
  expect(env.github.rest.actions.createWorkflowDispatch).toHaveBeenCalledTimes(1);
});

test.each(['dispatch set', 'PR', 'branch'])('rechecks official CI when it changes during the final %s guard', async guard => {
  let latest = official(10), changed = false, guardCalls = 0;
  const env = setup();
  const paginate = env.github.paginate.getMockImplementation();
  env.github.paginate.mockImplementation(async (method, params) => method === env.github.rest.actions.listWorkflowRuns
    ? [...env.ownRuns(), latest].map(r => ({ workflow_id: 77, path: '.github/workflows/ci.yml', event: 'workflow_dispatch', ...r })) : paginate(method, params));
  const startRerun = () => { changed = true; latest = { ...latest, status: 'in_progress', conclusion: null, run_attempt: 2 }; };
  if (guard === 'PR') env.github.rest.pulls.list.mockImplementation(async () => { if (++guardCalls === 2) startRerun(); return { data: [pull()] }; });
  if (guard === 'branch') env.github.rest.git.getRef.mockImplementation(async () => { if (++guardCalls === 3) startRerun(); return { data: { object: { sha: SHA } } }; });
  if (guard === 'dispatch set') {
    const list = env.github.rest.actions.listWorkflowRuns.getMockImplementation();
    env.github.rest.actions.listWorkflowRuns.mockImplementation(async params => { if (++guardCalls === 3) startRerun(); return list(params); });
  }
  env.sleep.mockImplementation(async () => {
    expect(env.github.rest.actions.createWorkflowDispatch).not.toHaveBeenCalled();
    if (changed) latest = { ...latest, status: 'completed', conclusion: 'success' };
  });
  await run(env);
  expect(changed).toBe(true);
  expect(env.sleep).toHaveBeenCalledTimes(3);
  expect(env.github.rest.actions.createWorkflowDispatch).toHaveBeenCalledTimes(1);
});

test('the last CI snapshot also catches an older overlapping rerun starting during that final read', async () => {
  const mk = (id, over = {}) => ({ ...official(id, { event: 'workflow_dispatch', ...over }), created_at: '2026-01-01T00:05:00Z' });
  let rows = [mk(8), mk(9)], queries = 0, changed = false;
  const env = setup();
  const paginate = env.github.paginate.getMockImplementation();
  env.github.rest.actions.listWorkflowRuns.mockImplementation(async () => ({ data: { workflow_runs: rows } }));
  env.github.paginate.mockImplementation(async (method, params) => {
    if (method !== env.github.rest.actions.listWorkflowRuns) return paginate(method, params);
    if (++queries === 7) { changed = true; rows = [mk(8, { run_attempt: 2, status: 'in_progress', conclusion: null }), mk(9)]; }
    return [...rows, official(10)].map(r => ({ workflow_id: 77, path: '.github/workflows/ci.yml', ...r }));
  });
  env.sleep.mockImplementation(async () => {
    expect(env.github.rest.actions.createWorkflowDispatch).not.toHaveBeenCalled();
    if (changed) rows = [mk(8, { run_attempt: 2 }), mk(9)];
  });
  await run(env);
  expect(changed).toBe(true);
  expect(env.sleep).toHaveBeenCalledTimes(3);
  expect(env.github.rest.actions.createWorkflowDispatch).toHaveBeenCalledTimes(1);
});

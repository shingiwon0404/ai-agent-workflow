const fs = require('node:fs');
const path = require('node:path');
const yaml = require('js-yaml');
const { fingerprint } = require('../../automation/issue-state.cjs');
const root = path.resolve(__dirname, '../..');
const workflow = yaml.load(fs.readFileSync(path.join(root, '.github/workflows/issue-agent.yml'), 'utf8'));
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const context = { repo: { owner: 'team', repo: 'app' } };
const issue = { state: 'open', title: 'Task feature', body: 'A stable requirement' };
const execute = (step, github, core) => new AsyncFunction('require', 'github', 'context', 'core', step.with.script)(
  name => require(path.join(root, name)), github, context, core);
const oldEnv = {};
beforeEach(() => {
  for (const key of ['ISSUE_NUMBER', 'EXPECTED_FINGERPRINT', 'BRANCH', 'EXPECTED_SHA']) oldEnv[key] = process.env[key];
  process.env.ISSUE_NUMBER = '3'; process.env.EXPECTED_FINGERPRINT = fingerprint(issue);
  process.env.BRANCH = 'ai/issue-3'; process.env.EXPECTED_SHA = 'tested-sha';
});
afterEach(() => {
  for (const [key, value] of Object.entries(oldEnv)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});

test('both workflow files parse and all inline GitHub scripts compile', () => {
  const ci = yaml.load(fs.readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8'));
  for (const configuration of [workflow, ci]) for (const job of Object.values(configuration.jobs)) for (const step of job.steps || []) {
    if (step.with?.script) expect(() => new AsyncFunction('require', 'github', 'context', 'core', step.with.script)).not.toThrow();
  }
  const steps = workflow.jobs.design.steps;
  const design = steps.findIndex(s => s.with?.['prompt-file']?.includes('design-prompt'));
  const commit = steps.findIndex(s => s.id === 'design');
  expect(design).toBeLessThan(commit);
  expect(workflow.jobs.implement.needs).toBe('design');
  expect(workflow.jobs.implement.steps.some(s => s.with?.['prompt-file']?.includes('issue-design/issue-prompt.txt'))).toBe(true);
});

test('irreversible drop-sudo permits only one Codex invocation in each fresh job', () => {
  for (const job of Object.values(workflow.jobs)) {
    const calls = (job.steps || []).filter(step => step.uses?.startsWith('openai/codex-action@'));
    expect(calls.length).toBeLessThanOrEqual(1);
    for (const call of calls) {
      expect(call.with['permission-profile']).toBe(':workspace');
      expect(call.with['safety-strategy']).not.toBe('unsafe');
    }
  }
  expect(workflow.jobs.design.outputs.sha).toBe('${{ steps.design.outputs.sha }}');
  const upload = workflow.jobs.design.steps.find(s => s.name === 'Upload the verified design');
  const download = workflow.jobs.implement.steps.find(s => s.name === 'Download the verified design');
  expect(download.with.name).toBe(upload.with.name);
  expect(workflow.jobs.implement.steps.find(s => s.name?.startsWith('Verify design bundle')).run).toContain('test "$(git rev-parse HEAD)" = "$DESIGN_SHA"');
});

test('the real branch guard script emits allowed=false for a cancelled issue', async () => {
  const step = workflow.jobs.push.steps.find(s => s.id === 'current');
  const core = { setOutput: jest.fn() };
  const github = { rest: { issues: { get: jest.fn().mockResolvedValue({ data: { ...issue, state: 'closed' } }),
    listComments: jest.fn(), createComment: jest.fn().mockResolvedValue({}) } }, paginate: jest.fn().mockResolvedValue([]) };
  await execute(step, github, core);
  expect(core.setOutput).toHaveBeenCalledWith('allowed', 'false');
  expect(github.rest.issues.createComment).toHaveBeenCalledWith(expect.objectContaining({ body: expect.stringContaining('cancelled') }));
});

function dispatchGithub(data = issue, sha = 'tested-sha') {
  return { rest: { issues: { get: jest.fn().mockResolvedValue({ data }), listComments: jest.fn(), createComment: jest.fn().mockResolvedValue({}) },
    pulls: { list: jest.fn() },
    git: { getRef: jest.fn().mockResolvedValue({ data: { object: { sha } } }) },
    actions: { createWorkflowDispatch: jest.fn().mockResolvedValue({}) } }, paginate: jest.fn().mockResolvedValue([{ number: 4, head: { sha } }]) };
}
const dispatchStep = workflow.jobs.publish.steps.find(s => s.id === 'dispatch');

test('the real dispatch script stops after requirements change', async () => {
  const github = dispatchGithub({ ...issue, body: 'Changed requirements' });
  const core = { setOutput: jest.fn() };
  await execute(dispatchStep, github, core);
  expect(github.rest.actions.createWorkflowDispatch).not.toHaveBeenCalled();
  expect(core.setOutput).toHaveBeenCalledWith('stopped', 'true');
});

test('dispatch refuses an untested SHA and propagates API failures', async () => {
  const changed = dispatchGithub(issue, 'different-sha');
  await expect(execute(dispatchStep, changed, { setOutput: jest.fn() })).rejects.toThrow('branch changed');
  expect(changed.rest.actions.createWorkflowDispatch).not.toHaveBeenCalled();
  const unavailable = dispatchGithub();
  unavailable.rest.actions.createWorkflowDispatch.mockRejectedValue(new Error('dispatch unavailable'));
  await expect(execute(dispatchStep, unavailable, { setOutput: jest.fn() })).rejects.toThrow('dispatch unavailable');
});

test('dispatch runs CI for an unchanged issue and the verified branch', async () => {
  const github = dispatchGithub();
  await execute(dispatchStep, github, { setOutput: jest.fn() });
  expect(github.rest.actions.createWorkflowDispatch).toHaveBeenCalledWith({ ...context.repo, workflow_id: 'ci.yml', ref: 'ai/issue-3', inputs: { pull_number: '4', expected_sha: 'tested-sha' } });
});

test('dispatch rejects a PR that no longer matches the tested SHA', async () => {
  const github = dispatchGithub();
  github.paginate.mockResolvedValue([{ number: 4, head: { sha: 'changed' } }]);
  await expect(execute(dispatchStep, github, { setOutput: jest.fn() })).rejects.toThrow('No open PR');
  expect(github.rest.actions.createWorkflowDispatch).not.toHaveBeenCalled();
});

test('all workflows compile and privileged review jobs use trusted code', () => {
  for (const file of fs.readdirSync(path.join(root, '.github/workflows'))) {
    const configuration = yaml.load(fs.readFileSync(path.join(root, '.github/workflows', file), 'utf8'));
    for (const job of Object.values(configuration.jobs)) for (const step of job.steps || []) {
      if (step.with?.script) expect(() => new AsyncFunction('require', 'github', 'context', 'core', step.with.script)).not.toThrow();
    }
  }
  const review = yaml.load(fs.readFileSync(path.join(root, '.github/workflows/governance-run.yml'), 'utf8'));
  expect(review.jobs.review.permissions).toEqual({ contents: 'read' });
  expect(review.jobs.review.steps.find(s => s.uses?.startsWith('openai/codex-action')).with['permission-profile']).toBe(':read-only');
  expect(review.jobs.review.steps.find(s => s.uses?.startsWith('openai/codex-action')).with['codex-args'] || '').not.toContain('--skip-git-repo-check');
  expect(review.jobs.publish.steps[0].with.ref).toContain('github.event.repository.default_branch');
  const governance = yaml.load(fs.readFileSync(path.join(root, '.github/workflows/pr-governance.yml'), 'utf8'));
  expect(governance.on.pull_request_review).toBeUndefined();
  const bootstrap = yaml.load(fs.readFileSync(path.join(root, '.github/workflows/bootstrap-review.yml'), 'utf8'));
  expect(bootstrap.jobs.inspect.permissions.statuses).toBe('read');
  expect(bootstrap.jobs.review.steps.some(s => s.run?.includes('git init'))).toBe(true);
  expect(review.jobs.review.steps.some(s => s.run?.includes('git init'))).toBe(true);
  expect(bootstrap.jobs.publish.steps.some(s => s.uses?.startsWith('actions/checkout'))).toBe(false);
  expect(bootstrap.jobs.publish.steps.find(s => s.with?.script).with.script).not.toContain("require('./automation/");
});

test('dispatch cannot attach successful tests to a different checkout SHA', async () => {
  const ci = yaml.load(fs.readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8'));
  const step = ci.jobs.unit.steps.find(s => s.name === 'Bind dispatch checkout to its run SHA');
  const run = inputs => new AsyncFunction('context', step.with.script)({ sha: 'tested', ref: 'refs/heads/candidate', payload: { inputs, repository: { default_branch: 'main' } } });
  await expect(run({ pull_number: '4', expected_sha: 'other' })).rejects.toThrow('run SHA');
  await expect(run({ pull_number: '4' })).rejects.toThrow('together');
  await expect(run({})).rejects.toThrow('registered PR');
  await expect(run({ pull_number: '4', expected_sha: 'tested' })).resolves.toBeUndefined();
  expect(ci.jobs.unit.steps.find(s => s.uses?.startsWith('actions/checkout')).with.ref).toBe('${{ github.sha }}');
});

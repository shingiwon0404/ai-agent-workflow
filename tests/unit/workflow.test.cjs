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
  for (const configuration of [workflow, ci]) for (const job of Object.values(configuration.jobs)) for (const step of job.steps) {
    if (step.with?.script) expect(() => new AsyncFunction('require', 'github', 'context', 'core', step.with.script)).not.toThrow();
  }
  const steps = workflow.jobs.implement.steps;
  const design = steps.findIndex(s => s.with?.['prompt-file']?.includes('design-prompt'));
  const commit = steps.findIndex(s => s.id === 'design');
  const implementation = steps.findIndex(s => s.with?.['prompt-file']?.includes('issue-prompt'));
  expect(design).toBeLessThan(commit); expect(commit).toBeLessThan(implementation);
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
    git: { getRef: jest.fn().mockResolvedValue({ data: { object: { sha } } }) },
    actions: { createWorkflowDispatch: jest.fn().mockResolvedValue({}) } }, paginate: jest.fn().mockResolvedValue([]) };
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
  expect(github.rest.actions.createWorkflowDispatch).toHaveBeenCalledWith({ ...context.repo, workflow_id: 'ci.yml', ref: 'ai/issue-3' });
});

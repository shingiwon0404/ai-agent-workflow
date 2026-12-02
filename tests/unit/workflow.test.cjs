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

test('automatic review privileges run only trusted code and the reviewer is read-only', () => {
  for (const file of fs.readdirSync(path.join(root, '.github/workflows'))) {
    const configuration = yaml.load(fs.readFileSync(path.join(root, '.github/workflows', file), 'utf8'));
    for (const job of Object.values(configuration.jobs)) for (const step of job.steps || []) if (step.with?.script) expect(() => new AsyncFunction('require', 'github', 'context', 'core', step.with.script)).not.toThrow();
  }
  const review = yaml.load(fs.readFileSync(path.join(root, '.github/workflows/review-one.yml'), 'utf8'));
  expect(review.jobs.review.permissions).toEqual({ contents: 'read' });
  expect(review.jobs.review.steps.find(s => s.uses?.startsWith('openai/codex-action')).with['permission-profile']).toBe(':read-only');
  for (const name of ['prepare', 'publish']) expect(review.jobs[name].steps[0].with.ref).toBe('${{ github.event.repository.default_branch }}');
  // Stage 1 installs the review code inertly; the trigger workflow arrives in the activation PR.
  const triggerFile = path.join(root, '.github/workflows/pr-review.yml');
  if (fs.existsSync(triggerFile)) {
    const trigger = yaml.load(fs.readFileSync(triggerFile, 'utf8'));
    expect(trigger.on.pull_request_target.types).toContain('edited');
    expect(trigger.on.workflow_run.workflows).toContain('CI');
    expect(trigger.on.pull_request_review).toBeUndefined();
    expect(trigger.on.push.branches).toEqual(['main']);
  }
});

test('official CI tests the reviewed PR head, not the synthetic merge commit', () => {
  const ci = yaml.load(fs.readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8'));
  for (const job of Object.values(ci.jobs)) {
    const checkout = job.steps.find(s => s.uses?.startsWith('actions/checkout'));
    expect(checkout.with.ref).toBe('${{ github.event.pull_request.head.sha || github.sha }}');
  }
});

test('CI report artifacts are attempt-specific and activation wiring is in place', () => {
  const ci = yaml.load(fs.readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8'));
  const names = Object.values(ci.jobs).flatMap(job => job.steps.filter(s => s.uses?.startsWith('actions/upload-artifact')).map(s => s.with.name));
  expect(names.length).toBeGreaterThan(0);
  for (const name of names) expect(name).toMatch(/\$\{\{ github\.run_id \}\}-\$\{\{ github\.run_attempt \}\}$/);
  const trigger = yaml.load(fs.readFileSync(path.join(root, '.github/workflows/pr-review.yml'), 'utf8'));
  expect(trigger.jobs.validate.uses).toBe('./.github/workflows/review-one.yml');
  expect(workflow.jobs.release_review.uses).toBe('./.github/workflows/review-one.yml');
  expect(workflow.jobs.release_review.needs).toBe('release_pr');
});

test('candidate code runs only in the read-only trusted harness job before the AI review', () => {
  const review = yaml.load(fs.readFileSync(path.join(root, '.github/workflows/review-one.yml'), 'utf8'));
  const tests = review.jobs.tests;
  expect(tests.permissions).toEqual({ contents: 'read' });
  expect(JSON.stringify(tests)).not.toMatch(/secrets\./);
  // The trusted tree is pinned to the exact base the evidence is labelled with, not the moving default branch.
  expect(tests.steps[0].with).toMatchObject({ ref: '${{ needs.prepare.outputs.base }}', path: 'trusted', 'persist-credentials': false });
  expect(fs.readFileSync(path.join(root, 'automation/test-harness.sh'), 'utf8')).toContain('git -C "$TRUSTED" rev-parse HEAD)" = "$BASE"');
  expect(tests.steps[1].with).toMatchObject({ ref: '${{ inputs.sha }}', path: 'candidate', 'persist-credentials': false });
  expect(tests.steps.find(s => s.uses?.startsWith('actions/setup-node')).with.cache).toBeUndefined();
  expect(tests.steps.find(s => s.run?.includes('test-harness.sh')).run).toMatch(/^bash trusted\/automation\/test-harness\.sh /);
  expect(review.jobs.review.needs).toEqual(['prepare', 'tests']);
  expect(review.jobs.review.if).toContain("needs.tests.result == 'success'");
  expect(review.jobs.publish.needs).toContain('tests');
  const script = fs.readFileSync(path.join(root, 'automation/test-harness.sh'), 'utf8');
  expect(script).toContain('merge-base --is-ancestor "$BASE" "$SHA"');
  expect(script).toContain('sudo -u harness env -i');
  expect(script).toContain('npm ci --ignore-scripts');
  // Candidate dependency configuration is only consumed inside the unprivileged boundary.
  expect(script).toMatch(/cd "\$RUN\/candidate" && timeout 900 sudo -u harness env -i .* npm ci --ignore-scripts/);
  expect(script).not.toMatch(/candidate.*as_root npm/);
  expect(script).toContain('--config "$RUN/config/jest.config.cjs"');
  // The Playwright reporting process loads only trusted code; the candidate app is a separate unprivileged server.
  expect(script).toMatch(/E2E=\$\(run e2e as_trusted env "HARNESS_APP=\$RUN\/candidate" HARNESS_EXTERNAL_SERVER=1/);
  expect(script).toContain('sudo -u harness env -i "PATH=$PATH" "HOME=$SCRATCH" "PORT=$PORT" "BASE_PATH=$BASE_PATH" node server.cjs');
  expect(fs.readFileSync(path.join(root, 'automation/harness/playwright.config.cjs'), 'utf8')).toContain("testDir: path.join(root, 'tests/e2e')");
});

test('irreversible drop-sudo permits only one Codex invocation in each fresh job', () => {
  for (const job of Object.values(workflow.jobs)) {
    const calls = (job.steps || []).filter(step => step.uses?.startsWith('openai/codex-action@'));
    expect(calls.length).toBeLessThanOrEqual(1);
    for (const call of calls) {
      expect(call.with['permission-profile']).toBe(call.with['working-directory']?.includes('release-review') ? ':read-only' : ':workspace');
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

test('the release PR body names the real protection and does not claim owner-only main updates', () => {
  const text = fs.readFileSync(path.join(root, '.github/workflows/issue-agent.yml'), 'utf8');
  expect(text).not.toMatch(/owner-only/i);
  expect(text).toContain('Required checks and one native CODEOWNERS approval remain enforced, and the owner merges personally.');
});

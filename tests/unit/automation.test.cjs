const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
jest.mock('../../automation/comments.cjs', () => ({ status: jest.fn() }));
const { status } = require('../../automation/comments.cjs');
const prepare = require('../../automation/prepare.cjs');
const publish = require('../../automation/publish.cjs');
const { fingerprint } = require('../../automation/issue-state.cjs');

const context = {
  repo: { owner: 'team', repo: 'example' },
  actor: 'writer',
  payload: { issue: { number: 3 }, repository: { default_branch: 'main' } },
  serverUrl: 'https://github.com',
  runId: 100,
};
const validBody = '### Goal\nLet users mark a task complete.\n\n### Acceptance criteria\n- The completed state remains after reload.';
let core;

beforeEach(() => {
  jest.clearAllMocks();
  core = { setOutput: jest.fn(), notice: jest.fn() };
  process.env.ISSUE_NUMBER = '3'; process.env.BRANCH = 'ai/issue-3';
  process.env.UNIT_RESULT = 'success'; process.env.E2E_RESULT = 'success';
  process.env.EXPECTED_SHA = 'a'.repeat(40);
  process.env.EXPECTED_FINGERPRINT = fingerprint({ title: 'Feature', body: validBody });
});

function prepareGithub(body, permission = 'write') {
  return {
    rest: {
      issues: { get: jest.fn().mockResolvedValue({ data: { state: 'open', user: { login: 'writer' }, title: 'Test', body } }) },
      repos: { getCollaboratorPermissionLevel: jest.fn().mockResolvedValue({ data: { permission } }) },
      pulls: { list: jest.fn() },
    },
    paginate: jest.fn().mockResolvedValue([]),
  };
}

test('incomplete requirements get a request for information and never start the agent', async () => {
  const github = prepareGithub('### Goal\nshort');
  await prepare({ github, context, core });
  expect(status).toHaveBeenCalledWith(github, context, 3, expect.stringContaining('More information'));
  expect(core.setOutput).not.toHaveBeenCalledWith('ready', 'true');
});

test('manual maintenance is routed without invoking the coding agent', async () => {
  const github = prepareGithub('## Scope\nMaintain workflow policies.\n\nAgent: manual');
  await prepare({ github, context, core });
  expect(core.setOutput).not.toHaveBeenCalledWith('ready', 'true');
  expect(github.rest.repos.getCollaboratorPermissionLevel).not.toHaveBeenCalled();
});

test('an issue without write access cannot start the agent', async () => {
  const github = prepareGithub(validBody, 'read');
  await prepare({ github, context, core });
  expect(core.setOutput).not.toHaveBeenCalledWith('ready', 'true');
  expect(status).not.toHaveBeenCalled();
});

test('complete requirements prepare a predictable branch and prompt', async () => {
  const github = prepareGithub(validBody);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'issue-prompt-'));
  const previous = process.env.RUNNER_TEMP;
  process.env.RUNNER_TEMP = temp;
  try {
    await prepare({ github, context, core });
    expect(core.setOutput).toHaveBeenCalledWith('branch', 'ai/issue-3');
    expect(core.setOutput).toHaveBeenCalledWith('ready', 'true');
    expect(fs.readFileSync(path.join(temp, 'issue-prompt.txt'), 'utf8')).toContain(validBody);
    expect(fs.readFileSync(path.join(temp, 'design-prompt.txt'), 'utf8')).toContain('DESIGN PHASE ONLY');
    expect(core.setOutput).toHaveBeenCalledWith('fingerprint', fingerprint({ title: 'Test', body: validBody }));
  } finally {
    if (previous === undefined) delete process.env.RUNNER_TEMP; else process.env.RUNNER_TEMP = previous;
    const prompt = path.join(temp, 'issue-prompt.txt');
    if (fs.existsSync(prompt)) fs.unlinkSync(prompt);
    fs.unlinkSync(path.join(temp, 'design-prompt.txt'));
    fs.rmdirSync(temp);
  }
});

test('a failed test creates a draft PR', async () => {
  const create = jest.fn().mockResolvedValue({ data: { html_url: 'https://github.com/team/example/pull/4' } });
  const github = {
    rest: { issues: { get: jest.fn().mockResolvedValue({ data: { title: 'Feature', body: validBody, state: 'open' } }) }, pulls: { list: jest.fn(), create } },
    paginate: jest.fn().mockResolvedValue([]),
  };
  process.env.ISSUE_NUMBER = '3'; process.env.BRANCH = 'ai/issue-3';
  process.env.UNIT_RESULT = 'failure'; process.env.E2E_RESULT = 'success';
  await publish({ github, context, core });
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ head: 'ai/issue-3', draft: true, body: expect.stringContaining('Unit tests: **failure**') }));
});

test('a retry updates the existing PR and marks it ready after tests pass', async () => {
  const update = jest.fn().mockResolvedValue({ data: { number: 4, node_id: 'node', draft: true, html_url: 'https://github.com/team/example/pull/4' } });
  const create = jest.fn();
  const github = {
    rest: { issues: { get: jest.fn().mockResolvedValue({ data: { title: 'Feature', body: validBody, state: 'open' } }) }, pulls: { list: jest.fn(), update, create } },
    paginate: jest.fn().mockResolvedValue([{ number: 4, merged_at: null, state: 'open' }]),
    graphql: jest.fn().mockResolvedValue({}),
  };
  process.env.ISSUE_NUMBER = '3'; process.env.BRANCH = 'ai/issue-3';
  process.env.UNIT_RESULT = 'success'; process.env.E2E_RESULT = 'success';
  await publish({ github, context, core });
  expect(create).not.toHaveBeenCalled();
  expect(update).toHaveBeenCalledWith(expect.objectContaining({ pull_number: 4 }));
  expect(github.graphql).toHaveBeenCalledWith(expect.stringContaining('markPullRequestReadyForReview'), { id: 'node' });
});

test.each(['closed', 'merged'])('prepare rejects a previously %s PR', async kind => {
  const github = prepareGithub(validBody);
  github.paginate.mockResolvedValue([{ state: 'closed', merged_at: kind === 'merged' ? '2026-11-27' : null }]);
  await prepare({ github, context, core });
  expect(core.setOutput).not.toHaveBeenCalledWith('ready', 'true');
  expect(status).toHaveBeenCalled();
});

test('an actor with read access cannot start another writer issue', async () => {
  const github = prepareGithub(validBody);
  github.rest.repos.getCollaboratorPermissionLevel.mockResolvedValueOnce({ data: { permission: 'write' } })
    .mockResolvedValueOnce({ data: { permission: 'read' } });
  await prepare({ github, context, core });
  expect(core.setOutput).not.toHaveBeenCalledWith('ready', 'true');
});

test('a missing collaborator is denied while other API errors propagate', async () => {
  const github = prepareGithub(validBody);
  github.rest.repos.getCollaboratorPermissionLevel.mockRejectedValue({ status: 404 });
  await prepare({ github, context, core });
  expect(core.setOutput).not.toHaveBeenCalledWith('ready', 'true');
  github.rest.repos.getCollaboratorPermissionLevel.mockRejectedValue(new Error('API outage'));
  await expect(prepare({ github, context, core })).rejects.toThrow('API outage');
});

test.each(['closed', 'changed'])('publishing stops when the issue is %s after testing', async kind => {
  const github = prepareGithub(validBody);
  github.rest.issues.get.mockResolvedValue({ data: { title: 'Feature', body: kind === 'changed' ? 'new requirement' : validBody, state: kind === 'closed' ? 'closed' : 'open' } });
  github.rest.pulls.create = jest.fn();
  await publish({ github, context, core });
  expect(github.rest.pulls.create).not.toHaveBeenCalled();
  expect(core.setOutput).toHaveBeenCalledWith('stopped', 'true');
});

test.each(['closed', 'merged'])('publishing never reopens or duplicates a %s PR', async kind => {
  const github = prepareGithub(validBody);
  github.rest.issues.get.mockResolvedValue({ data: { title: 'Feature', body: validBody, state: 'open' } });
  github.paginate.mockResolvedValue([{ state: 'closed', merged_at: kind === 'merged' ? '2026-11-27' : null }]);
  github.rest.pulls.create = jest.fn(); github.rest.pulls.update = jest.fn();
  await publish({ github, context, core });
  expect(github.rest.pulls.create).not.toHaveBeenCalled();
  expect(github.rest.pulls.update).not.toHaveBeenCalled();
  expect(core.setOutput).toHaveBeenCalledWith('stopped', 'true');
});

test('a ready PR becomes a draft when retry tests fail', async () => {
  const github = prepareGithub(validBody);
  github.rest.issues.get.mockResolvedValue({ data: { title: 'Feature', body: validBody, state: 'open' } });
  github.paginate.mockResolvedValue([{ number: 4, state: 'open', merged_at: null }]);
  github.rest.pulls.update = jest.fn().mockResolvedValue({ data: { node_id: 'node', draft: false, html_url: 'mock://pr' } });
  github.graphql = jest.fn().mockResolvedValue({});
  process.env.UNIT_RESULT = 'failure'; process.env.E2E_RESULT = 'success';
  await publish({ github, context, core });
  expect(github.graphql).toHaveBeenCalledWith(expect.stringContaining('convertPullRequestToDraft'), { id: 'node' });
  expect(github.rest.pulls.update.mock.calls[0][0]).not.toHaveProperty('state');
});

test('publication fails closed if its requirements identity is missing', async () => {
  delete process.env.EXPECTED_FINGERPRINT;
  await expect(publish({ github: prepareGithub(validBody), context, core })).rejects.toThrow('fingerprint');
});

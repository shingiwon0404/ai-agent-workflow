const { resolvePull, requireIssueLink } = require('../../automation/pr-policy.cjs');
const context = { repo: { owner: 'team', repo: 'app' }, sha: 'head', ref: 'refs/heads/branch', payload: { repository: { default_branch: 'main' }, inputs: {} } };
const pull = { number: 4, state: 'open', head: { sha: 'head' }, body: 'Closes #3' };

test('legacy branch dispatch finds the single current open PR and validates its issue', async () => {
  const github = { rest: { pulls: { list: jest.fn(), get: jest.fn().mockResolvedValue({ data: pull }) }, issues: { get: jest.fn().mockResolvedValue({ data: { state: 'open' } }) } }, paginate: jest.fn().mockResolvedValue([pull]) };
  const current = await resolvePull({ github, context });
  await expect(requireIssueLink({ github, context, pull: current })).resolves.toEqual([3]);
  github.paginate.mockResolvedValue([]);
  await expect(resolvePull({ github, context })).rejects.toThrow('one registered PR');
});

test('dispatch cannot bind checks to a different SHA or incomplete PR input', async () => {
  await expect(resolvePull({ github: {}, context: { ...context, payload: { ...context.payload, inputs: { pull_number: '4' } } } })).rejects.toThrow('together');
  await expect(resolvePull({ github: {}, context: { ...context, payload: { ...context.payload, inputs: { pull_number: '4', expected_sha: 'other' } } } })).rejects.toThrow('run SHA');
});

test('closed work cannot be linked into an eligible PR', async () => {
  const github = { rest: { issues: { get: jest.fn().mockResolvedValue({ data: { state: 'closed' } }) } } };
  await expect(requireIssueLink({ github, context, pull })).rejects.toThrow('closed');
});

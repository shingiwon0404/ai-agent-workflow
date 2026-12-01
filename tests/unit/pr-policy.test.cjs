const { requireIssueLink } = require('../../automation/pr-policy.cjs');
const context = body => ({ repo: { owner: 'team', repo: 'app' }, payload: { pull_request: { body } } });

test('manual PRs must refer to registered work issues', async () => {
  const github = { rest: { issues: { get: jest.fn().mockResolvedValue({ data: { state: 'open' } }) } } };
  await expect(requireIssueLink({ github, context: context('Closes #10\nFixes #10\nResolves #11') })).resolves.toEqual([10, 11]);
  expect(github.rest.issues.get).toHaveBeenCalledTimes(2);
});

test.each(['No issue link', 'Closes #0', 'Closes other/repo#10'])('invalid or absent issue links fail the required Unit job: %s', async body => {
  await expect(requireIssueLink({ github: {}, context: context(body) })).rejects.toThrow('Every PR must link');
});

test('PR references and unavailable issues are rejected', async () => {
  const github = { rest: { issues: { get: jest.fn().mockResolvedValue({ data: { pull_request: {} } }) } } };
  await expect(requireIssueLink({ github, context: context('Closes #10') })).rejects.toThrow('not a registered work issue');
  github.rest.issues.get.mockRejectedValue(new Error('Issue not found'));
  await expect(requireIssueLink({ github, context: context('Closes #10') })).rejects.toThrow('Issue not found');
});

test('closed or cancelled work cannot pass PR governance', async () => {
  const github = { rest: { issues: { get: jest.fn().mockResolvedValue({ data: { state: 'closed' } }) } } };
  await expect(requireIssueLink({ github, context: context('Closes #10') })).rejects.toThrow('closed or cancelled');
});

const { status } = require('../../automation/comments.cjs');
const context = { repo: { owner: 'team', repo: 'app' } };

test('status updates its bot comment without overwriting user comments', async () => {
  const updateComment = jest.fn().mockResolvedValue({});
  const github = { paginate: jest.fn().mockResolvedValue([
    { id: 1, user: { login: 'writer' }, body: '<!-- ai-agent-workflow-status --> human text' },
    { id: 2, user: { login: 'github-actions[bot]' }, body: '<!-- ai-agent-workflow-status --> old' },
  ]), rest: { issues: { listComments: jest.fn(), updateComment } } };
  await status(github, context, 3, 'new status');
  expect(updateComment).toHaveBeenCalledWith(expect.objectContaining({ comment_id: 2, body: expect.stringContaining('new status') }));
});

test('status creates a comment when there is no prior bot marker', async () => {
  const createComment = jest.fn().mockResolvedValue({});
  const github = { paginate: jest.fn().mockResolvedValue([]), rest: { issues: { listComments: jest.fn(), createComment } } };
  await status(github, context, 3, 'new status');
  expect(createComment).toHaveBeenCalledWith(expect.objectContaining({ issue_number: 3, body: expect.stringContaining('<!-- ai-agent-workflow-status -->') }));
});

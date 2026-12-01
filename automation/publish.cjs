const { currentIssue } = require('./issue-state.cjs');
const { status } = require('./comments.cjs');

module.exports = async ({ github, context, core }) => {
  const { owner, repo } = context.repo;
  const number = Number(process.env.ISSUE_NUMBER);
  const branch = process.env.BRANCH;
  const unit = process.env.UNIT_RESULT;
  const e2e = process.env.E2E_RESULT;
  const passed = unit === 'success' && e2e === 'success';
  const sha = process.env.EXPECTED_SHA;
  if (!/^[a-f0-9]{40}$/.test(sha || '')) throw new Error('The tested commit SHA is required.');
  const runUrl = `${context.serverUrl}/${owner}/${repo}/actions/runs/${context.runId}`;
  const check = await currentIssue({ github, context, number, expected: process.env.EXPECTED_FINGERPRINT });
  if (!check.allowed) {
    core.setOutput('stopped', 'true');
    await status(github, context, number, check.reason);
    return;
  }
  const issue = check.issue;
  const body = [
    `Closes #${number}`,
    '',
    '## Automated validation',
    `- Tested commit: \`${sha}\``,
    `- [Committed issue design](${context.serverUrl}/${owner}/${repo}/blob/${sha}/docs/specs/issue-${number}.md)`,
    `- Unit tests: **${unit}**`,
    `- E2E tests: **${e2e}**`,
    `- [Workflow run and test logs](${runUrl})`,
    `- [Independent CI runs](${context.serverUrl}/${owner}/${repo}/actions/workflows/ci.yml)`,
    '',
    passed ? 'Please review the design, implementation and tests before merging.' : 'This PR is a draft because at least one test job did not pass.',
  ].join('\n');
  const matches = await github.paginate(github.rest.pulls.list, { owner, repo, state: 'all', head: `${owner}:${branch}`, base: context.payload.repository.default_branch, per_page: 100 });
  if (matches.some(item => item.merged_at || item.state === 'closed')) {
    core.setOutput('stopped', 'true');
    await status(github, context, number, 'The prior PR was closed or merged. Open a new issue for further work.');
    return;
  }
  let pull = matches.find((item) => item.state === 'open');
  if (pull) {
    pull = (await github.rest.pulls.update({ owner, repo, pull_number: pull.number, title: `AI: ${issue.title}`.slice(0, 256), body })).data;
    if (!passed && !pull.draft) {
      await github.graphql('mutation($id: ID!) { convertPullRequestToDraft(input: {pullRequestId: $id}) { pullRequest { id } } }', { id: pull.node_id });
    } else if (passed && pull.draft) {
      await github.graphql('mutation($id: ID!) { markPullRequestReadyForReview(input: {pullRequestId: $id}) { pullRequest { id } } }', { id: pull.node_id });
    }
  } else {
    pull = (await github.rest.pulls.create({ owner, repo, title: `AI: ${issue.title}`.slice(0, 256), body, head: branch, base: context.payload.repository.default_branch, draft: !passed })).data;
  }
  core.setOutput('url', pull.html_url);
};

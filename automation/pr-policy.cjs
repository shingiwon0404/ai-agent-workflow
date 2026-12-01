function issueNumbers(body) {
  const visible = String(body || '').replace(/<!--[\s\S]*?-->/g, '').replace(/```[\s\S]*?```/g, '');
  return [...new Set([...visible.matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#([1-9]\d*)\b/gi)].map(match => Number(match[1])))];
}

async function resolvePull({ github, context, number, expectedSha }) {
  number = Number(number || context.payload.pull_request?.number || context.payload.inputs?.pull_number);
  if (!Number.isSafeInteger(number) || number <= 0) throw new Error('A registered PR number is required.');
  const { data: pull } = await github.rest.pulls.get({ ...context.repo, pull_number: number });
  if (pull.state !== 'open') throw new Error('Only open PRs may be validated.');
  if (pull.base.ref !== context.payload.repository.default_branch) throw new Error('PR must target the default branch.');
  if (pull.head.repo?.full_name !== `${context.repo.owner}/${context.repo.repo}`) throw new Error('External PRs require a separate trusted review process.');
  if (expectedSha && pull.head.sha !== expectedSha) throw new Error('PR head differs from the expected SHA.');
  return pull;
}

async function requireIssueLink({ github, context, pull }) {
  const body = (pull || context.payload.pull_request)?.body || '';
  const numbers = issueNumbers(body);
  if (!numbers.length) throw new Error('Every PR must link a registered issue with Closes #N, Fixes #N or Resolves #N.');
  for (const number of numbers) {
    if (!Number.isSafeInteger(number)) throw new Error('Invalid issue reference.');
    const { data: issue } = await github.rest.issues.get({ ...context.repo, issue_number: number });
    if (issue.pull_request) throw new Error(`#${number} is a PR, not a registered work issue.`);
    if (issue.state !== 'open') throw new Error(`#${number} is closed or cancelled; register an open work issue.`);
  }
  return numbers;
}

module.exports = { requireIssueLink, issueNumbers, resolvePull };

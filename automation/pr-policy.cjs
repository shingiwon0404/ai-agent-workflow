async function requireIssueLink({ github, context }) {
  const body = context.payload.pull_request?.body || '';
  const numbers = [...new Set([...body.matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#([1-9]\d*)\b/gi)].map(match => Number(match[1])))];
  if (!numbers.length) throw new Error('Every PR must link a registered issue with Closes #N, Fixes #N or Resolves #N.');
  for (const number of numbers) {
    if (!Number.isSafeInteger(number)) throw new Error('Invalid issue reference.');
    const { data: issue } = await github.rest.issues.get({ ...context.repo, issue_number: number });
    if (issue.pull_request) throw new Error(`#${number} is a PR, not a registered work issue.`);
  }
  return numbers;
}

module.exports = { requireIssueLink };

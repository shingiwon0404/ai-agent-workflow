const { createHash } = require('node:crypto');

function fingerprint(issue) {
  return createHash('sha256').update(JSON.stringify([issue.title || '', issue.body || ''])).digest('hex');
}

async function currentIssue({ github, context, number, expected }) {
  if (!/^[a-f0-9]{64}$/.test(expected || '')) throw new Error('A requirements fingerprint is required.');
  const { data: issue } = await github.rest.issues.get({ ...context.repo, issue_number: number });
  if (issue.pull_request || issue.state !== 'open') return { allowed: false, reason: 'The issue was closed or cancelled.', issue };
  if (fingerprint(issue) !== expected) return { allowed: false, reason: 'Requirements changed during this run. The next run must use the latest issue.', issue };
  return { allowed: true, issue };
}

module.exports = { fingerprint, currentIssue };

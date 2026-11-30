// Copied outside the agent workspace before Codex runs. No local module dependencies.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}

function changedPaths(cwd, ref) {
  return [...new Set((git(cwd, 'diff', '--name-only', '-z', ref, '--') +
    git(cwd, 'ls-files', '--others', '--exclude-standard', '-z')).split('\0').filter(Boolean))];
}

function specPath(issue) {
  if (!Number.isSafeInteger(Number(issue)) || Number(issue) <= 0) throw new Error('Invalid issue number.');
  return `docs/specs/issue-${Number(issue)}.md`;
}

function assertHead(cwd, expected) {
  if (git(cwd, 'rev-parse', 'HEAD').trim() !== expected) throw new Error('The agent must not create commits.');
}

function assertSafe(paths) {
  if (paths.some(p => p.startsWith('.github/') || p.startsWith('automation/'))) {
    throw new Error('Workflow and automation changes require a separate maintenance PR.');
  }
}

function validateDesign({ cwd, startSha, issue, expected, runKey }) {
  assertHead(cwd, startSha);
  const spec = specPath(issue);
  const paths = changedPaths(cwd, startSha);
  const allowed = new Set([spec, ...['PRD', 'TRD', 'USER_FLOW', 'DATA_DESIGN', 'DESIGN_SYSTEM'].map(n => `docs/${n}.md`)]);
  if (paths.some(p => !allowed.has(p))) throw new Error('Only the issue spec and design documents may change before implementation.');
  if (!paths.includes(spec)) throw new Error('The current run must update its issue spec.');
  const content = fs.readFileSync(path.join(cwd, spec), 'utf8');
  if (!/^[a-f0-9]{64}$/.test(expected || '') || !/^\d+-\d+$/.test(runKey || '')) throw new Error('Missing run identity.');
  for (const line of [`Issue: #${Number(issue)}`, `Requirements-SHA256: ${expected}`, `Run: ${runKey}`]) {
    if (!content.split(/\r?\n/).includes(line)) throw new Error(`Spec must contain ${line}`);
  }
  for (const heading of ['Goal', 'Acceptance criteria', 'Design', 'Test plan']) {
    const section = content.match(new RegExp(`^## ${heading}\\r?\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, 'm'));
    if (!section || section[1].replace(/\s/g, '').length < 20) throw new Error(`Spec needs a substantive ${heading} section.`);
  }
  const plan = content.split('## Test plan')[1] || '';
  if (!/\bUnit\b/i.test(plan) || !/\bE2E\b/i.test(plan)) throw new Error('Test plan must cover Unit and E2E tests.');
  return spec;
}

function validateImplementation({ cwd, designSha, baseSha, issue }) {
  assertHead(cwd, designSha);
  const spec = specPath(issue);
  const normalize = text => text.replace(/\r\n/g, '\n');
  if (normalize(fs.readFileSync(path.join(cwd, spec), 'utf8')) !== normalize(git(cwd, 'show', `${designSha}:${spec}`))) {
    throw new Error('The committed design spec must stay unchanged during implementation.');
  }
  assertSafe(changedPaths(cwd, designSha));
  assertSafe(changedPaths(cwd, baseSha));
}

module.exports = { validateDesign, validateImplementation };

if (require.main === module) {
  try {
    const options = { cwd: process.cwd(), startSha: process.env.START_SHA, designSha: process.env.DESIGN_SHA,
      baseSha: process.env.BASE_SHA, issue: process.env.ISSUE_NUMBER, expected: process.env.EXPECTED_FINGERPRINT, runKey: process.env.RUN_KEY };
    if (process.argv[2] === 'design') validateDesign(options);
    else if (process.argv[2] === 'implementation') validateImplementation(options);
    else throw new Error('Unknown policy phase.');
    console.log('Design policy passed.');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}

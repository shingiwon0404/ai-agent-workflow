'use strict';
const { issueNumbers } = require('./review.cjs');

const SPEC = /^docs\/specs\/issue-\d+\.md$/;
const UNKNOWN = 'unknown';

// Evidence is read-only: every value comes from GitHub data, and anything that cannot be read is
// reported as "unknown" instead of being inferred.
async function attempt(read) {
  try { return await read(); } catch { return UNKNOWN; }
}

async function specOrder(github, context, pull) {
  const refs = await github.paginate(github.rest.pulls.listCommits, { ...context.repo, pull_number: pull.number, per_page: 100 });
  let spec = -1, implementation = -1;
  for (const [index, ref] of refs.entries()) {
    const commit = (await github.rest.repos.getCommit({ ...context.repo, ref: ref.sha })).data;
    const files = (commit.files || []).map(f => f.filename);
    if (spec < 0 && files.some(f => SPEC.test(f))) spec = index;
    if (implementation < 0 && files.some(f => !f.startsWith('docs/'))) implementation = index;
  }
  if (spec < 0) return 'no-spec-commit';
  return implementation < 0 || spec < implementation ? 'spec-first' : 'spec-late';
}

async function checks(github, context, sha) {
  const { data } = await github.rest.checks.listForRef({ ...context.repo, ref: sha, per_page: 100 });
  const result = name => data.check_runs.filter(c => c.name === name).sort((a, b) => b.id - a.id)[0]?.conclusion || UNKNOWN;
  return { unit: result('Unit tests'), e2e: result('E2E tests') };
}

async function gates(github, context, sha) {
  const { data } = await github.rest.repos.getCombinedStatusForRef({ ...context.repo, ref: sha, per_page: 100 });
  const state = name => data.statuses.find(s => s.context === name)?.state || UNKNOWN;
  return { issueLinkage: state('Issue linkage'), specFirst: state('Spec first'), reviewGate: state('Review gate') };
}

async function approvals(github, context, pull) {
  const reviews = await github.paginate(github.rest.pulls.listReviews, { ...context.repo, pull_number: pull.number, per_page: 100 });
  const latest = new Map();
  for (const review of reviews) if (review.commit_id === pull.head.sha) latest.set(review.user?.login, review.state);
  return [...latest].filter(([, state]) => state === 'APPROVED').map(([login]) => login).sort();
}

async function collect({ github, context, limit = 100 }) {
  const base = context.payload?.repository?.default_branch || 'main';
  const pulls = (await github.paginate(github.rest.pulls.list, { ...context.repo, state: 'closed', base, per_page: 100 }))
    .filter(p => p.merged_at).sort((a, b) => b.number - a.number).slice(0, limit);
  const pagesRuns = await attempt(() => github.paginate(github.rest.actions.listWorkflowRuns, { ...context.repo, workflow_id: 'pages.yml', branch: base, per_page: 100 }));
  const entries = [];
  for (const pull of pulls) {
    const pages = Array.isArray(pagesRuns) ? pagesRuns.filter(r => r.head_sha === pull.merge_commit_sha).sort((a, b) => b.id - a.id)[0] : null;
    entries.push({
      number: pull.number, title: pull.title, author: pull.user?.login || UNKNOWN, merged_at: pull.merged_at, merge_commit: pull.merge_commit_sha,
      issues: issueNumbers(pull.body), head: pull.head.sha,
      spec_order: await attempt(() => specOrder(github, context, pull)),
      ci: await attempt(() => checks(github, context, pull.head.sha)),
      gates: await attempt(() => gates(github, context, pull.head.sha)),
      approvals: await attempt(() => approvals(github, context, pull)),
      pages: pagesRuns === UNKNOWN ? UNKNOWN : pages ? { run: pages.id, conclusion: pages.conclusion || UNKNOWN } : 'none',
    });
  }
  return { generated_at: new Date().toISOString(), repository: `${context.repo.owner}/${context.repo.repo}`, base, entries };
}

const cell = value => String(value ?? UNKNOWN).replace(/[\r\n|\s]+/g, ' ').trim() || UNKNOWN;
const ci = value => value === UNKNOWN ? UNKNOWN : `${value.unit}/${value.e2e}`;
const gate = value => value === UNKNOWN ? UNKNOWN : `${value.issueLinkage}/${value.specFirst}/${value.reviewGate}`;
const pages = value => typeof value === 'object' ? `${value.conclusion} (#${value.run})` : value;

function toMarkdown(report) {
  const rows = report.entries.map(e => `| #${e.number} | ${cell(e.title)} | ${e.issues.map(n => `#${n}`).join(', ') || 'none'} | ${cell(e.spec_order)} | ${cell(ci(e.ci))} | ${cell(gate(e.gates))} | ${cell(Array.isArray(e.approvals) ? e.approvals.join(', ') || 'none' : e.approvals)} | ${cell(e.merged_at)} | ${cell(pages(e.pages))} |`);
  return [`# Evidence report — ${cell(report.repository)}`, '', `Generated ${cell(report.generated_at)} from GitHub data for merged pull requests into \`${cell(report.base)}\`. Values shown as \`unknown\` could not be read.`, '',
    '| PR | Title | Issues | Spec order | Unit/E2E | Linkage/Spec/Review | Approvals | Merged | Pages |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- |', ...rows, ''].join('\n');
}

module.exports = { collect, toMarkdown, specOrder };

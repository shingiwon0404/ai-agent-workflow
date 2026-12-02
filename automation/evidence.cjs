'use strict';
const { issueNumbers } = require('./review.cjs');

const SPEC = /^docs\/specs\/issue-\d+\.md$/;
const UNKNOWN = 'unknown';

// Evidence is read-only: every value comes from GitHub data, and anything that cannot be read is
// reported as "unknown" instead of being inferred.
async function attempt(read) {
  try { return await read(); } catch { return UNKNOWN; }
}

// Every page of a commit's file list is read; a missing list throws so the ordering is reported as
// unknown instead of being decided from incomplete data.
async function commitFiles(github, context, sha) {
  const perPage = 100, files = [];
  for (let page = 1; page <= 30; page++) {
    const data = (await github.rest.repos.getCommit({ ...context.repo, ref: sha, per_page: perPage, page })).data;
    if (!Array.isArray(data.files)) throw new Error(`no file list for ${sha}`);
    files.push(...data.files);
    if (data.files.length < perPage) return files;
  }
  throw new Error(`too many files in ${sha}`);
}

async function specOrder(github, context, pull) {
  const refs = await github.paginate(github.rest.pulls.listCommits, { ...context.repo, pull_number: pull.number, per_page: 100 });
  if (!refs.length) return null;
  const linked = new Set(issueNumbers(pull.body));
  const ownSpec = f => SPEC.test(f) && linked.has(Number(f.match(/issue-(\d+)\.md$/)[1]));
  let spec = -1, implementation = -1;
  for (const [index, ref] of refs.entries()) {
    const files = await commitFiles(github, context, ref.sha);
    if (spec < 0 && files.some(f => f.status !== 'removed' && ownSpec(f.filename))) spec = index;
    if (implementation < 0 && files.some(f => !f.filename.startsWith('docs/'))) implementation = index;
  }
  const sha = index => index < 0 ? null : refs[index].sha;
  const order = spec < 0 ? 'no-spec-commit' : implementation < 0 ? 'no-implementation-commit' : spec < implementation ? 'spec-first' : 'spec-late';
  return { order, spec_commit: sha(spec), implementation_commit: sha(implementation) };
}

async function specFields(github, context, pull) {
  const result = await attempt(() => specOrder(github, context, pull));
  return result === UNKNOWN || !result ? { spec_order: UNKNOWN, spec_commit: null, implementation_commit: null }
    : { spec_order: result.order, spec_commit: result.spec_commit, implementation_commit: result.implementation_commit };
}

async function checks(github, context, sha) {
  const { data } = await github.rest.checks.listForRef({ ...context.repo, ref: sha, per_page: 100 });
  // Only jobs of the default-branch ci.yml workflow count; a same-named check from another workflow or
  // app must not be reported as the CI result.
  const paths = new Map();
  const fromCi = async check => {
    if (check.app?.slug !== 'github-actions') return false;
    const id = String(check.details_url || '').match(/\/actions\/runs\/(\d+)/)?.[1];
    if (!id) return UNKNOWN;
    if (!paths.has(id)) paths.set(id, await attempt(async () => (await github.rest.actions.getWorkflowRun({ ...context.repo, run_id: Number(id) })).data.path || UNKNOWN));
    const path = paths.get(id);
    return !path || path === UNKNOWN ? UNKNOWN : path === '.github/workflows/ci.yml';
  };
  // A candidate whose workflow cannot be resolved might be the real newest CI job, so the result is
  // unknown rather than an older passing check.
  const latest = async name => {
    for (const check of data.check_runs.filter(c => c.name === name).sort((a, b) => b.id - a.id)) {
      const verdict = await fromCi(check);
      if (verdict === UNKNOWN) return undefined;
      if (verdict) return check;
    }
    return undefined;
  };
  const unit = await latest('Unit tests'), e2e = await latest('E2E tests');
  return { unit: unit?.conclusion || UNKNOWN, e2e: e2e?.conclusion || UNKNOWN, unit_url: unit?.html_url || null, e2e_url: e2e?.html_url || null };
}

async function gates(github, context, sha) {
  const { data } = await github.rest.repos.getCombinedStatusForRef({ ...context.repo, ref: sha, per_page: 100 });
  const state = name => data.statuses.find(s => s.context === name)?.state || UNKNOWN;
  return { issueLinkage: state('Issue linkage'), specFirst: state('Spec first'), reviewGate: state('Review gate') };
}

async function approvals(github, context, pull) {
  const reviews = await github.paginate(github.rest.pulls.listReviews, { ...context.repo, pull_number: pull.number, per_page: 100 });
  // A reviewer's standing verdict is their latest APPROVED / CHANGES_REQUESTED / DISMISSED review;
  // plain comments do not revoke an approval. It counts only when given for the merged head commit.
  const standing = new Map();
  for (const review of reviews) {
    if (['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(review.state)) standing.set(review.user?.login, review);
  }
  const found = [...standing.values()].filter(r => r.state === 'APPROVED' && r.commit_id === pull.head.sha)
    .map(r => ({ login: r.user?.login || UNKNOWN, url: r.html_url || null })).sort((a, b) => a.login.localeCompare(b.login));
  return found.length ? found : UNKNOWN;
}

async function collect({ github, context }) {
  const base = context.payload?.repository?.default_branch || 'main';
  const pulls = (await github.paginate(github.rest.pulls.list, { ...context.repo, state: 'closed', base, per_page: 100 }))
    .filter(p => p.merged_at).sort((a, b) => b.number - a.number);
  const pagesRuns = await attempt(() => github.paginate(github.rest.actions.listWorkflowRuns, { ...context.repo, workflow_id: 'pages.yml', branch: base, per_page: 100 }));
  const entries = [];
  for (const pull of pulls) {
    const pages = Array.isArray(pagesRuns) ? pagesRuns.filter(r => r.head_sha === pull.merge_commit_sha).sort((a, b) => b.id - a.id)[0] : null;
    entries.push({
      number: pull.number, url: pull.html_url || null, title: pull.title, author: pull.user?.login || UNKNOWN, merged_at: pull.merged_at, merge_commit: pull.merge_commit_sha,
      issues: issueNumbers(pull.body), head: pull.head.sha,
      ...(await specFields(github, context, pull)),
      ci: await attempt(() => checks(github, context, pull.head.sha)),
      gates: await attempt(() => gates(github, context, pull.head.sha)),
      approvals: await attempt(() => approvals(github, context, pull)),
      pages: pagesRuns === UNKNOWN ? UNKNOWN : pages ? { run: pages.id, conclusion: pages.conclusion || UNKNOWN, url: pages.html_url || null } : UNKNOWN,
    });
  }
  return { generated_at: new Date().toISOString(), repository: `${context.repo.owner}/${context.repo.repo}`, base, entries };
}

const cell = value => String(value ?? UNKNOWN).replace(/[\r\n|\s]+/g, ' ').trim() || UNKNOWN;
// A code span is the only form that stops Markdown syntax, HTML and bare-URL autolinks from rendering.
const literal = value => {
  const text = cell(value);
  const fence = '`'.repeat(Math.max(0, ...(text.match(/`+/g) || []).map(run => run.length)) + 1);
  return `${fence} ${text} ${fence}`;
};
const link = (text, url) => url ? `[${cell(text)}](${cell(url).replace(/[()\s]/g, '')})` : cell(text);
const ci = value => value === UNKNOWN ? UNKNOWN : `${link(`Unit ${value.unit}`, value.unit_url)} / ${link(`E2E ${value.e2e}`, value.e2e_url)}`;
const gate = value => value === UNKNOWN ? UNKNOWN : `${value.issueLinkage}/${value.specFirst}/${value.reviewGate}`;
const pages = value => typeof value === 'object' ? link(`${value.conclusion} (#${value.run})`, value.url) : cell(value);
const commitLink = (repo, sha) => link(sha.slice(0, 7), `https://github.com/${repo}/commit/${sha}`);
const issueCell = (repo, issues) => issues.map(n => link(`#${n}`, `https://github.com/${repo}/issues/${n}`)).join(', ') || 'none';
const specCell = (repo, e) => e.spec_order === UNKNOWN || !e.spec_commit ? cell(e.spec_order)
  : `${cell(e.spec_order)} (spec ${commitLink(repo, e.spec_commit)}${e.implementation_commit ? ` → impl ${commitLink(repo, e.implementation_commit)}` : ''})`;
const approvalCell = value => Array.isArray(value) ? value.map(a => link(a.login, a.url)).join(', ') : cell(value);

function toMarkdown(report) {
  const rows = report.entries.map(e => `| ${link(`#${e.number}`, e.url)} | ${literal(e.title)} | ${issueCell(report.repository, e.issues)} | ${specCell(report.repository, e)} | ${ci(e.ci)} | ${cell(gate(e.gates))} | ${approvalCell(e.approvals)} | ${cell(e.merged_at)} | ${pages(e.pages)} |`);
  return [`# Evidence report — ${cell(report.repository)}`, '', `Generated ${cell(report.generated_at)} from GitHub data for merged pull requests into \`${cell(report.base)}\`. Values shown as \`unknown\` could not be read or had no matching record.`, '',
    '| PR | Title | Issues | Spec order | Unit/E2E | Linkage/Spec/Review | Approvals | Merged | Pages |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- |', ...rows, ''].join('\n');
}

module.exports = { collect, toMarkdown, specOrder };

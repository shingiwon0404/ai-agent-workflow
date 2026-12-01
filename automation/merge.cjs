// Local owner-authorized merge controller. Git credentials stay local and are never sent to Actions.
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const zlib = require('node:zlib');
const { resolvePull, requireIssueLink } = require('./pr-policy.cjs');
const { validateSpecFirst, testsPassed, reviewState, validateVerdict } = require('./pr-governance.cjs');
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function readZipJson(zip, filename) {
  if (zip.length > 10000000) throw new Error('Review artifact exceeds the read limit.');
  let end = zip.length - 22;
  while (end >= Math.max(0, zip.length - 65558) && zip.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0 || zip.readUInt32LE(end) !== 0x06054b50) throw new Error('Invalid review ZIP.');
  const count = zip.readUInt16LE(end + 10);
  if (count > 2000) throw new Error('Too many artifact entries.');
  let offset = zip.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(offset) !== 0x02014b50) throw new Error('Invalid ZIP directory.');
    const method = zip.readUInt16LE(offset + 10), compressed = zip.readUInt32LE(offset + 20), size = zip.readUInt32LE(offset + 24);
    const nameLength = zip.readUInt16LE(offset + 28), extraLength = zip.readUInt16LE(offset + 30), commentLength = zip.readUInt16LE(offset + 32);
    const name = zip.subarray(offset + 46, offset + 46 + nameLength).toString('utf8');
    if (name === filename) {
      if (size > 2000000) throw new Error('Review JSON exceeds the read limit.');
      const local = zip.readUInt32LE(offset + 42);
      if (zip.readUInt32LE(local) !== 0x04034b50) throw new Error('Invalid ZIP entry.');
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + compressed);
      const text = method === 0 ? data : method === 8 ? zlib.inflateRawSync(data, { maxOutputLength: 2000000 }) : null;
      if (!text || text.length !== size) throw new Error('Unsupported or incomplete artifact entry.');
      return JSON.parse(text.toString('utf8'));
    }
    offset += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error(`Missing review artifact entry: ${filename}`);
}

function trustedRun(run, branch, bootstrapSha) {
  if (run.conclusion !== 'success') return false;
  if (run.path?.startsWith('.github/workflows/pr-governance.yml')) {
    return ['pull_request_target', 'workflow_run', 'issues', 'schedule'].includes(run.event) || (run.event === 'workflow_dispatch' && run.head_branch === branch);
  }
  return bootstrapSha && run.path?.startsWith('.github/workflows/issue-agent.yml') && run.event === 'workflow_dispatch' && run.head_sha === bootstrapSha && run.head_branch === 'maintenance/issue-18-governance-pages';
}

function reviewMatches(snapshot, verdict, pull, specs) {
  validateVerdict(verdict);
  return verdict.approved && snapshot.number === pull.number && snapshot.sha === pull.head.sha && snapshot.baseSha === pull.base.sha && snapshot.body === pull.body && snapshot.identity === hash([pull.head.sha, pull.base.sha, pull.body, specs.map(s => s.fingerprint)]);
}

function ownerUpdateRestriction(rule, userId, branch) {
  return rule.enforcement === 'active' && rule.target === 'branch' && rule.conditions?.ref_name?.include?.includes(`refs/heads/${branch}`) && !rule.conditions?.ref_name?.exclude?.length && rule.rules?.some(r => r.type === 'update') && rule.bypass_actors?.length === 1 && rule.bypass_actors[0].actor_type === 'User' && rule.bypass_actors[0].actor_id === userId && rule.bypass_actors[0].bypass_mode === 'pull_request';
}

function client(api, repository) {
  const get = route => async p => ({ data: await api('GET', route(p)) });
  const q = p => `page=${p.page || 1}&per_page=${p.per_page || 100}`;
  const enc = encodeURIComponent;
  const rest = {
    pulls: { get: get(p => `/pulls/${p.pull_number}`), listCommits: get(p => `/pulls/${p.pull_number}/commits?${q(p)}`), listReviews: get(p => `/pulls/${p.pull_number}/reviews?${q(p)}`) },
    issues: { get: get(p => `/issues/${p.issue_number}`) },
    repos: { getContent: get(p => `/contents/${p.path.split('/').map(enc).join('/')}?ref=${enc(p.ref)}`), getCommit: get(p => `/commits/${enc(p.ref)}`), getCollaboratorPermissionLevel: get(p => `/collaborators/${enc(p.username)}/permission`) },
    checks: { listForRef: get(p => `/commits/${enc(p.ref)}/check-runs?${q(p)}`) },
    actions: { getWorkflow: get(p => `/actions/workflows/${enc(p.workflow_id)}`), listWorkflowRuns: get(p => `/actions/workflows/${enc(p.workflow_id)}/runs?head_sha=${enc(p.head_sha)}&${q(p)}`), listJobsForWorkflowRun: get(p => `/actions/runs/${p.run_id}/jobs?filter=latest&${q(p)}`) },
  };
  return { rest, paginate: async (method, parameters) => {
    const all = [];
    for (let page = 1; page <= 20; page++) {
      const { data } = await method({ ...parameters, page, per_page: 100 });
      const entries = Array.isArray(data) ? data : data.check_runs || data.workflow_runs || data.jobs;
      if (!Array.isArray(entries)) throw new Error('Unexpected paginated GitHub response.');
      all.push(...entries);
      if (entries.length < 100) return all;
    }
    throw new Error(`Pagination exceeded the safe limit for ${repository}.`);
  } };
}

async function findProof(api, pull, specs, branch, bootstrapSha) {
  const statuses = await api('GET', `/commits/${pull.head.sha}/statuses?per_page=100`);
  for (const status of statuses) {
    if (status.context !== 'Review gate' || status.state !== 'success' || status.creator?.login !== 'github-actions[bot]') continue;
    const runId = status.target_url?.match(/\/actions\/runs\/(\d+)$/)?.[1];
    if (!runId) continue;
    const run = await api('GET', `/actions/runs/${runId}`);
    if (!trustedRun(run, branch, bootstrapSha)) continue;
    const { artifacts } = await api('GET', `/actions/runs/${runId}/artifacts?per_page=100`);
    const input = artifacts.find(a => !a.expired && (a.name === `review-input-${pull.number}-${run.id}-${run.run_attempt}` || a.name === `bootstrap-input-${run.id}`));
    const output = artifacts.find(a => !a.expired && (a.name === `review-verdict-${pull.number}-${run.id}-${run.run_attempt}` || a.name === `bootstrap-verdict-${run.id}`));
    if (!input || !output) continue; // Cached-status runs have no new verdict; inspect the original source run.
    const snapshot = readZipJson(await api('GET', `/actions/artifacts/${input.id}/zip`, undefined, true), 'snapshot.json');
    const verdict = readZipJson(await api('GET', `/actions/artifacts/${output.id}/zip`, undefined, true), output.name.startsWith('bootstrap-') ? 'bootstrap-verdict.json' : 'review-verdict.json');
    if (reviewMatches(snapshot, verdict, pull, specs)) return { run, snapshot, verdict };
  }
  return null;
}

async function merge({ api, github, owner, repo, number, expectedSha, approve = false, dryRun = false }) {
  const me = await api('GET', 'https://api.github.com/user');
  if (me.login !== owner) throw new Error('The local repository-owner credential is required.');
  const repository = await api('GET', '');
  let ownerOnly = false;
  for (const summary of await api('GET', '/rulesets')) {
    if (ownerUpdateRestriction(await api('GET', `/rulesets/${summary.id}`), me.id, repository.default_branch)) ownerOnly = true;
  }
  if (!ownerOnly) throw new Error('Native main updates must be restricted to the owner through PRs.');
  const protection = await api('GET', `/branches/${repository.default_branch}/protection`);
  if (!protection.enforce_admins?.enabled || !protection.required_status_checks?.strict || !protection.required_pull_request_reviews?.require_code_owner_reviews || protection.required_pull_request_reviews.required_approving_review_count < 1) throw new Error('Native owner-review protection is not enabled.');
  const context = { repo: { owner, repo }, payload: { repository }, serverUrl: 'https://github.com' };
  const pull = await resolvePull({ github, context, number, expectedSha });
  const numbers = await requireIssueLink({ github, context, pull });
  const specs = await validateSpecFirst({ github, context, pull, numbers });
  let bootstrapSha;
  try { bootstrapSha = (await api('GET', '/actions/variables/GOVERNANCE_BOOTSTRAP_SHA')).value; } catch (error) { if (error.status !== 404) throw error; }
  let hasOwners = true;
  try { await api('GET', `/contents/.github/CODEOWNERS?ref=${repository.default_branch}`); } catch (error) { if (error.status === 404) hasOwners = false; else throw error; }
  const bootstrap = !hasOwners && number === 22 && bootstrapSha === pull.head.sha;
  if (!hasOwners && !bootstrap) throw new Error('Default-branch CODEOWNERS is required.');
  const state = await reviewState({ github, context, pull });
  if (state.changesRequested) throw new Error('A current reviewer requested changes.');
  const reviews = await github.paginate(github.rest.pulls.listReviews, { ...context.repo, pull_number: number, per_page: 100 });
  const ownerReview = reviews.filter(r => r.user.login === owner && ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(r.state)).at(-1);
  const agentApproval = /Owner-authorized local agent/i.test(ownerReview?.body || '');
  const currentIdentity = hash([pull.head.sha, pull.base.sha, pull.body, specs.map(s => s.fingerprint)]);
  const marker = ownerReview?.body?.match(/Metadata identity: ([a-f0-9]{64})/)?.[1];
  const ownerApproved = ownerReview?.state === 'APPROVED' && ownerReview.commit_id === pull.head.sha && (!agentApproval || marker === currentIdentity);
  if (!await testsPassed({ github, context, sha: pull.head.sha, trustedRef: bootstrap ? bootstrapSha : repository.default_branch, allowWorkflowChange: ownerApproved && !agentApproval })) throw new Error('Canonical tested-commit evidence is missing.');
  const proof = await findProof(api, pull, specs, repository.default_branch, bootstrap ? bootstrapSha : undefined);
  if ((!ownerApproved || agentApproval) && !proof) throw new Error('No native owner approval or trusted independent-review artifact matches current metadata.');
  if (bootstrap && !reviews.some(r => r.user.login === 'github-actions[bot]' && r.state === 'APPROVED' && r.commit_id === pull.head.sha)) throw new Error('Initial independent agent approval is missing.');
  if (!bootstrap && !ownerApproved && (!approve || pull.user.login === owner)) throw new Error('Submit an owner approval for a bot-authored PR, or obtain a separate owner review.');
  if (dryRun) return { ready: true, sha: pull.head.sha, proof: proof?.run.html_url, ownerApprovalRequired: !bootstrap && !ownerApproved };
  let submittedReview;
  if (!bootstrap && !ownerApproved) submittedReview = await api('POST', `/pulls/${number}/reviews`, { commit_id: pull.head.sha, event: 'APPROVE', body: `Owner-authorized local agent revalidated current issues, substantive design commits, canonical CI and the independent review artifact: ${proof.run.html_url}\nThis is agent review using the owner's local authorization; it is not a claim that a person reviewed the PR.\nMetadata identity: ${proof.snapshot.identity}` });
  // Recheck mutable metadata immediately before the SHA-bound native merge call.
  const fresh = await resolvePull({ github, context, number, expectedSha: pull.head.sha });
  const freshSpecs = await validateSpecFirst({ github, context, pull: fresh, numbers: await requireIssueLink({ github, context, pull: fresh }) });
  const changed = hash([fresh.base.sha, fresh.body, freshSpecs.map(s => s.fingerprint)]) !== hash([pull.base.sha, pull.body, specs.map(s => s.fingerprint)]);
  if (changed || (await reviewState({ github, context, pull: fresh })).changesRequested) {
    if (submittedReview) await api('PUT', `/pulls/${number}/reviews/${submittedReview.id}/dismissals`, { message: 'Metadata or review state changed during owner-authorized approval.' });
    throw new Error('Merge-time metadata/review validation failed.');
  }
  const result = await api('PUT', `/pulls/${number}/merge`, { sha: fresh.head.sha, merge_method: 'merge' });
  if (!result.merged) throw new Error(result.message || 'Native merge was rejected.');
  return { merged: true, sha: result.sha, review: submittedReview?.html_url, proof: proof?.run.html_url };
}

async function main() {
  const [owner, repo, value, expectedSha, ...flags] = process.argv.slice(2);
  const number = Number(value);
  if (!/^[A-Za-z0-9_.-]+$/.test(owner || '') || !/^[A-Za-z0-9_.-]+$/.test(repo || '') || !Number.isSafeInteger(number) || number < 1 || !/^[a-f0-9]{40}$/.test(expectedSha || '')) throw new Error('Usage: node automation/merge.cjs OWNER REPO PR SHA [--approve] [--dry-run]');
  const credential = Object.fromEntries(execFileSync('git', ['credential', 'fill'], { input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8' }).trim().split(/\r?\n/).map(line => { const index = line.indexOf('='); return [line.slice(0, index), line.slice(index + 1)]; }));
  if (!credential.password) throw new Error('Check the existing local GitHub login.');
  const base = `https://api.github.com/repos/${owner}/${repo}`;
  const api = async (method, route, body, binary = false) => {
    const url = route.startsWith('https://api.github.com/') ? route : base + route;
    const response = await fetch(url, { method, headers: { Authorization: `Bearer ${credential.password}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'Small-Steps-Owner-Merge', ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    if (!response.ok) { const error = new Error(`GitHub ${response.status}: ${(await response.json()).message}`); error.status = response.status; throw error; }
    return binary ? Buffer.from(await response.arrayBuffer()) : response.status === 204 ? null : response.json();
  };
  console.log(JSON.stringify(await merge({ api, github: client(api, `${owner}/${repo}`), owner, repo, number, expectedSha, approve: flags.includes('--approve'), dryRun: flags.includes('--dry-run') })));
}

module.exports = { readZipJson, trustedRun, reviewMatches, ownerUpdateRestriction, merge, client };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });

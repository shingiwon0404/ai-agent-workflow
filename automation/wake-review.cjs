// Runs default-branch code only. GitHub starts no workflow_run for CI runs whose actor is
// github-actions[bot], so the bot that dispatched CI dispatches the review after that CI completes.
const { classifyRun, inspectCI, currentCI, sameRun } = require('./ci-policy.cjs');
const defaultSleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function wake({ github, context, core, branch, sha, number, since, sleep = defaultSleep, intervalMs = 30000, timeoutMs = 40 * 60000 }) {
  const main = context.payload.repository.default_branch;
  const notice = message => core.notice(`Review wake-up skipped: ${message}`);
  if (!branch || !/^[a-f0-9]{40}$/.test(sha || '')) throw new Error('Branch and exact SHA required.');
  // Only runs created at or after the instant this agent dispatched its CI qualify, so earlier or
  // unrelated dispatches of the same branch and SHA can never stand in for the agent's own run.
  // GitHub reports run creation at whole-second precision, so compare from the start of the dispatch second.
  const started = Math.floor(Date.parse(since) / 1000) * 1000;
  if (!Number.isFinite(started)) throw new Error('The CI dispatch time is required.');
  const findPull = async () => {
    const pull = number
      ? (await github.rest.pulls.get({ ...context.repo, pull_number: Number(number) })).data
      : (await github.rest.pulls.list({ ...context.repo, head: `${context.repo.owner}:${branch}`, base: main, state: 'open', per_page: 2 })).data[0];
    return pull?.state === 'open' && pull.base.ref === main && pull.head.ref === branch && pull.head.repo?.full_name === `${context.repo.owner}/${context.repo.repo}` ? pull : null;
  };
  // A deleted branch is a quiet skip, not a failed job.
  const headSha = async () => {
    try { return (await github.rest.git.getRef({ ...context.repo, ref: `heads/${branch}` })).data.object.sha; }
    catch (e) { if (e.status === 404) return null; throw e; }
  };
  if (!await findPull()) return notice('no open same-repository PR for the branch.');
  const deadline = Date.now() + timeoutMs;
  // The dispatch API returns no run id, so every matching run created since this agent started must be
  // settled (approval-required is pending even if GitHub says completed). Also wait for the latest official
  // PR/dispatch/push CI used by the review itself, not just the agent's own successful dispatch.
  // Confirm IDs AND attempts twice, because approval/rerun reuses the original run ID.
  const identity = ci => [ci.runId, ci.runAttempt, ci.state, ci.reason];
  const correlatedRuns = async () => (await github.rest.actions.listWorkflowRuns({ ...context.repo, workflow_id: 'ci.yml', head_sha: sha, branch, event: 'workflow_dispatch', per_page: 100 })).data.workflow_runs
    .filter(r => r.head_sha === sha && r.head_branch === branch && new Date(r.created_at).getTime() >= started);
  const settled = runs => runs.length > 0 && runs.every(r => classifyRun(r).state !== 'pending');
  const runIdentity = runs => runs.map(r => [r.id, r.run_attempt ?? 1, r.status, r.conclusion]).sort((a, b) => a[0] - b[0]);
  let confirmed = '';
  for (;;) {
    if (Date.now() >= deadline) return notice('CI did not complete within the time limit; the scheduled review will pick it up.');
    if (await headSha() !== sha) return notice('the branch moved or was deleted after the tested commit.');
    const runs = await correlatedRuns();
    const ownDone = settled(runs);
    const ci = ownDone ? await inspectCI(github, context, sha, { branch }) : null;
    const done = ownDone && ci.state !== 'pending';
    const seen = done ? JSON.stringify([runIdentity(runs), identity(ci)]) : '';
    if (done && seen === confirmed) {
      if (Date.now() >= deadline) return notice('CI completed after the time limit; the scheduled review will pick it up.');
      // Revalidate CI first, then the PR/branch so an expensive report read cannot stale the branch guard.
      const finalCI = await inspectCI(github, context, sha, { branch });
      const finalRuns = await correlatedRuns();
      if (Date.now() >= deadline) return notice('CI confirmation exceeded the time limit; the scheduled review will pick it up.');
      const current = await findPull(), head = await headSha();
      if (!current || head !== sha || Date.now() >= deadline) return notice('the PR closed or the branch changed while waiting for CI.');
      // After ALL guard reads, recheck official CI without another expensive evidence read.
      const dispatchCI = await currentCI(github, context, sha, { branch, workflowId: finalCI.workflowId, includeRuns: true });
      // The last official-CI response also contains overlapping dispatches: do not compare two stale snapshots.
      const dispatchRuns = dispatchCI.runs.filter(r => r.workflow_id === dispatchCI.workflowId && r.path?.split('@')[0] === '.github/workflows/ci.yml'
        && r.event === 'workflow_dispatch' && r.head_sha === sha && r.head_branch === branch && new Date(r.created_at).getTime() >= started);
      if (Date.now() >= deadline) return notice('CI confirmation exceeded the time limit; the scheduled review will pick it up.');
      if (dispatchCI.state !== 'pending' && sameRun(dispatchCI, finalCI) && finalCI.state !== 'pending' && settled(dispatchRuns)
        && JSON.stringify([runIdentity(finalRuns), identity(finalCI)]) === seen && JSON.stringify(runIdentity(dispatchRuns)) === JSON.stringify(runIdentity(finalRuns))) {
        await github.rest.actions.createWorkflowDispatch({ ...context.repo, workflow_id: 'pr-review.yml', ref: main, inputs: { pull_number: String(current.number), expected_sha: sha } });
        core.notice(`Dispatched the automatic review for PR #${current.number} at ${sha.slice(0, 7)}.`);
        return;
      }
      // Approval/rerun changed the checked state. Resume bounded waiting instead of publishing stale work.
      confirmed = '';
      await sleep(intervalMs);
      continue;
    }
    confirmed = seen;
    await sleep(intervalMs);
  }
}

module.exports = { wake };

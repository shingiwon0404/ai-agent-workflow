// Runs default-branch code only. GitHub starts no workflow_run for CI runs whose actor is
// github-actions[bot], so the bot that dispatched CI dispatches the review after that CI completes.
const defaultSleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function wake({ github, context, core, branch, sha, number, sleep = defaultSleep, intervalMs = 30000, timeoutMs = 40 * 60000 }) {
  const main = context.payload.repository.default_branch;
  const notice = message => core.notice(`Review wake-up skipped: ${message}`);
  if (!branch || !/^[a-f0-9]{40}$/.test(sha || '')) throw new Error('Branch and exact SHA required.');
  const started = new Date((await github.rest.actions.getWorkflowRun({ ...context.repo, run_id: context.runId })).data.run_started_at).getTime();
  const pull = number
    ? (await github.rest.pulls.get({ ...context.repo, pull_number: Number(number) })).data
    : (await github.rest.pulls.list({ ...context.repo, head: `${context.repo.owner}:${branch}`, base: main, state: 'open', per_page: 2 })).data[0];
  if (!pull || pull.state !== 'open' || pull.base.ref !== main || pull.head.ref !== branch || pull.head.repo?.full_name !== `${context.repo.owner}/${context.repo.repo}`) return notice('no open same-repository PR for the branch.');
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const ref = await github.rest.git.getRef({ ...context.repo, ref: `heads/${branch}` });
    if (ref.data.object.sha !== sha) return notice('the branch moved after the tested commit.');
    const runs = (await github.rest.actions.listWorkflowRuns({ ...context.repo, workflow_id: 'ci.yml', head_sha: sha, event: 'workflow_dispatch', per_page: 20 })).data.workflow_runs;
    const ci = runs.filter(r => r.head_sha === sha && new Date(r.created_at).getTime() >= started).sort((a, b) => b.id - a.id)[0];
    if (ci?.status === 'completed') break;
    if (Date.now() >= deadline) return notice('CI did not complete in time; the scheduled review will pick it up.');
    await sleep(intervalMs);
  }
  await github.rest.actions.createWorkflowDispatch({ ...context.repo, workflow_id: 'pr-review.yml', ref: main, inputs: { pull_number: String(pull.number), expected_sha: sha } });
  core.notice(`Dispatched the automatic review for PR #${pull.number} at ${sha.slice(0, 7)}.`);
}

module.exports = { wake };

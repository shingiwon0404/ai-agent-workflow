// Privileged consumers load this policy from the trusted default branch only.
const { artifactJSON } = require('./artifact-json.cjs');

function ciReportsPassed(unit, e2e) {
  const cases = unit?.testResults?.flatMap(s => s.assertionResults || []) || [];
  return unit?.success === true && unit.numFailedTests === 0 && unit.numTotalTests > 0 && unit.numPassedTests === unit.numTotalTests && cases.length === unit.numTotalTests && cases.every(a => a.status === 'passed')
    && e2e?.stats?.expected > 0 && e2e.stats.unexpected === 0;
}

function classifyRun(run) {
  if (!run) return { state: 'pending', reason: 'missing', description: 'Waiting for mandatory Unit/E2E CI.' };
  // GitHub marks a bot PR's approval-blocked attempt completed, although no tests ran.
  if (run.conclusion === 'action_required') return { state: 'pending', reason: 'approval_required', description: 'CI execution approval required. Approve the latest CI run.' };
  if (run.status !== 'completed') return { state: 'pending', reason: 'in_progress', description: 'Waiting for mandatory Unit/E2E CI.' };
  if (run.conclusion !== 'success') return {
    state: 'failure', reason: run.conclusion || 'unsuccessful',
    description: ['cancelled', 'timed_out'].includes(run.conclusion) ? `Mandatory Unit/E2E CI ${run.conclusion}.` : 'Mandatory Unit/E2E CI failed.',
  };
  return { state: 'success', reason: 'passed', description: 'Mandatory Unit/E2E CI passed.' };
}

function latestOfficialRun(runs, workflowId, sha, branch) {
  return runs.filter(r => r.head_sha === sha && r.workflow_id === workflowId && r.path?.split('@')[0] === '.github/workflows/ci.yml'
    && ['pull_request', 'workflow_dispatch', 'push'].includes(r.event) && (!branch || r.head_branch === branch))
    .sort((a, b) => b.id - a.id)[0];
}

async function inspectCI(github, context, sha, { branch } = {}) {
  const workflow = (await github.rest.actions.getWorkflow({ ...context.repo, workflow_id: 'ci.yml' })).data;
  const readLatest = async () => latestOfficialRun(await github.paginate(github.rest.actions.listWorkflowRuns, { ...context.repo, workflow_id: workflow.id, head_sha: sha, ...(branch ? { branch } : {}), per_page: 100 }), workflow.id, sha, branch);
  const describe = run => ({ ...classifyRun(run), runId: run?.id ?? null, runAttempt: run ? run.run_attempt ?? 1 : null });
  const latest = await readLatest();
  const result = describe(latest);
  if (result.state !== 'success') return result;
  const fail = (reason, description) => ({ ...result, state: 'failure', reason, description });

  // Partial reruns omit untouched jobs with filter=latest. Each job's most recent attempt decides.
  const all = await github.paginate(github.rest.actions.listJobsForWorkflowRun, { ...context.repo, run_id: latest.id, filter: 'all', per_page: 100 });
  const jobs = [];
  for (const job of all) {
    const index = jobs.findIndex(j => j.name === job.name);
    if (index < 0) jobs.push(job);
    else if ((job.run_attempt ?? 0) > (jobs[index].run_attempt ?? 0)) jobs[index] = job;
  }
  for (const name of ['Unit tests', 'E2E tests']) if (jobs.find(j => j.name === name)?.conclusion !== 'success') {
    return fail('required_jobs', `Mandatory CI job missing or unsuccessful: ${name}.`);
  }
  const { data } = await github.rest.actions.listWorkflowRunArtifacts({ ...context.repo, run_id: latest.id, per_page: 100 });
  const report = (prefix, job) => {
    const attempt = jobs.find(j => j.name === job).run_attempt ?? latest.run_attempt;
    return data.artifacts.find(a => a.name === `${prefix}-${latest.id}-${attempt}`) || data.artifacts.find(a => a.name === `${prefix}-${latest.id}`);
  };
  const unit = report('unit-report', 'Unit tests'), e2e = report('e2e-report', 'E2E tests');
  // Keep the retention policy: fresh runs need both reports; aged/expired reports are backed by the fresh harness.
  const aged = Date.now() - new Date(latest.created_at || 0).getTime() > 14 * 24 * 3600 * 1000;
  const present = unit && e2e && !unit.expired && !e2e.expired;
  if (!present && !aged && !(unit?.expired && e2e?.expired)) return fail('missing_reports', 'Mandatory CI test reports missing for the successful attempts.');
  if (present && !ciReportsPassed(await artifactJSON(github, context, unit, 'unit-results.json'), await artifactJSON(github, context, e2e, 'e2e-results.json'))) {
    return fail('failed_reports', 'Mandatory CI test reports did not pass.');
  }
  // Job/report downloads are asynchronous. A rerun or newer run can invalidate the evidence meanwhile.
  const refreshed = await readLatest(), current = describe(refreshed);
  if (current.state !== 'success') return current;
  if (current.runId !== result.runId || current.runAttempt !== result.runAttempt) {
    return { ...current, state: 'pending', reason: 'changed', description: 'CI changed during verification. Waiting for fresh test evidence.' };
  }
  return current;
}

module.exports = { classifyRun, latestOfficialRun, inspectCI, ciReportsPassed };

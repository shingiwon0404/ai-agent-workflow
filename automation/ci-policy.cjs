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

// Run metadata only; dispatch uses this after its guard reads and full evidence validation.
async function currentCI(github, context, sha, { branch, workflowId, includeRuns = false } = {}) {
  const id = workflowId ?? (await github.rest.actions.getWorkflow({ ...context.repo, workflow_id: 'ci.yml' })).data.id;
  const runs = await github.paginate(github.rest.actions.listWorkflowRuns, { ...context.repo, workflow_id: id, head_sha: sha, ...(branch ? { branch } : {}), per_page: 100 });
  const run = latestOfficialRun(runs, id, sha, branch);
  return { ...classifyRun(run), workflowId: id, runId: run?.id ?? null, runAttempt: run ? run.run_attempt ?? 1 : null,
    runStatus: run?.status ?? null, runConclusion: run?.conclusion ?? null, createdAt: run?.created_at ?? 0, ...(includeRuns ? { runs } : {}) };
}

function sameRun(a, b) {
  return a.runId === b.runId && a.runAttempt === b.runAttempt && a.runStatus === b.runStatus && a.runConclusion === b.runConclusion;
}

async function inspectCI(github, context, sha, { branch } = {}) {
  const result = await currentCI(github, context, sha, { branch });
  if (result.state !== 'success') return result;
  const fail = (reason, description) => ({ ...result, state: 'failure', reason, description });
  const refresh = async decision => {
    const current = await currentCI(github, context, sha, { branch, workflowId: result.workflowId });
    if (current.state !== 'success') return current;
    if (!sameRun(current, result)) return { ...current, state: 'pending', reason: 'changed', description: 'CI changed during verification. Waiting for fresh test evidence.' };
    return decision;
  };

  try {
    // Partial reruns omit untouched jobs with filter=latest. Each job's most recent attempt decides.
    const all = await github.paginate(github.rest.actions.listJobsForWorkflowRun, { ...context.repo, run_id: result.runId, filter: 'all', per_page: 100 });
    const jobs = [];
    for (const job of all) {
      const index = jobs.findIndex(j => j.name === job.name);
      if (index < 0) jobs.push(job);
      else if ((job.run_attempt ?? 0) > (jobs[index].run_attempt ?? 0)) jobs[index] = job;
    }
    for (const name of ['Unit tests', 'E2E tests']) if (jobs.find(j => j.name === name)?.conclusion !== 'success') {
      return await refresh(fail('required_jobs', `Mandatory CI job missing or unsuccessful: ${name}.`));
    }
    const { data } = await github.rest.actions.listWorkflowRunArtifacts({ ...context.repo, run_id: result.runId, per_page: 100 });
    const report = (prefix, job) => {
      const attempt = jobs.find(j => j.name === job).run_attempt ?? result.runAttempt;
      return data.artifacts.find(a => a.name === `${prefix}-${result.runId}-${attempt}`) || data.artifacts.find(a => a.name === `${prefix}-${result.runId}`);
    };
    const unit = report('unit-report', 'Unit tests'), e2e = report('e2e-report', 'E2E tests');
    // Keep the retention policy: fresh runs need both reports; aged/expired reports are backed by the fresh harness.
    const aged = Date.now() - new Date(result.createdAt).getTime() > 14 * 24 * 3600 * 1000;
    const present = unit && e2e && !unit.expired && !e2e.expired;
    if (!present && !aged && !(unit?.expired && e2e?.expired)) return await refresh(fail('missing_reports', 'Mandatory CI test reports missing for the successful attempts.'));
    if (present && !ciReportsPassed(await artifactJSON(github, context, unit, 'unit-results.json'), await artifactJSON(github, context, e2e, 'e2e-results.json'))) {
      return await refresh(fail('failed_reports', 'Mandatory CI test reports did not pass.'));
    }
    // Job/report downloads are asynchronous. A rerun or newer run can invalidate the evidence meanwhile.
    return await refresh(result);
  } catch {
    // A vanished/malformed old report must not classify a new pending attempt as failed.
    return await refresh(fail('verification_error', 'Mandatory CI evidence verification failed.'));
  }
}

module.exports = { classifyRun, latestOfficialRun, currentCI, sameRun, inspectCI, ciReportsPassed };

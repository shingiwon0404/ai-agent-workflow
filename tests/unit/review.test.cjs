const zlib = require('node:zlib');
const { issueNumbers, assertSpec, reportsPassed, validVerdict, status, validate, cached, testEvidence, discover } = require('../../automation/review.cjs');
const { readZipJson } = require('../../automation/artifact-json.cjs');
const { fingerprint } = require('../../automation/issue-state.cjs');
const context = { repo: { owner: 'team', repo: 'app' }, payload: { repository: { default_branch: 'main' } }, serverUrl: 'https://github.com', runId: 7 };
const pull = { number: 4, state: 'open', body: 'Closes #3', base: { ref: 'main', sha: 'base' }, head: { sha: 'head', repo: { full_name: 'team/app' } } };
const issue = { number: 3, state: 'open', title: 'Task feature', body: 'Concrete observable task requirements' };
const spec = `Issue: #3\nRequirements-SHA256: ${fingerprint(issue)}\n\n## Goal\nProvide reliable task state and clear feedback.\n\n## Acceptance criteria\n- Persist the completed task after a browser reload.\n\n## Design\nUse accessible controls and pure state functions.\n\n## Test plan\nUnit validates state transitions; E2E validates actual reload behavior.\n`;

function zip(name, value) {
  const text = Buffer.from(JSON.stringify(value)), data = zlib.deflateRawSync(text), file = Buffer.from(name);
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(text.length, 22); local.writeUInt16LE(file.length, 26);
  const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50); central.writeUInt16LE(8, 10); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(text.length, 24); central.writeUInt16LE(file.length, 28);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + file.length, 12); end.writeUInt32LE(30 + file.length + data.length, 16);
  return Buffer.concat([local, file, data, central, file, end]);
}

const unitReport = () => ({ success: true, numTotalTests: 49, numPassedTests: 49, numFailedTests: 0, testResults: [{ assertionResults: Array.from({ length: 49 }, () => ({ status: 'passed', numPassingAsserts: 1 })) }] });
const e2eReport = () => ({ stats: { expected: 12, unexpected: 0, skipped: 0 } });

test('issue links ignore HTML comments and code samples', () => {
  expect(issueNumbers('<!-- Closes #8 -->\n```\nFixes #9\n```\nResolves #3')).toEqual([3]);
});

test('specs require current metadata, meaningful sections and both test plans', () => {
  expect(() => assertSpec(spec, 3, fingerprint(issue))).not.toThrow();
  expect(() => assertSpec(spec, 3, 'a'.repeat(64))).toThrow('stale');
  expect(() => assertSpec(spec.replace('E2E', 'Browser'), 3, fingerprint(issue))).toThrow('Unit/E2E');
});

test('ZIP reader reads a named JSON without extracting arbitrary files', () => {
  expect(readZipJson(zip('unit-results.json', { success: true }), 'unit-results.json')).toEqual({ success: true });
  expect(() => readZipJson(zip('../unit-results.json', {}), 'unit-results.json')).toThrow('Missing');
  expect(() => readZipJson(Buffer.from('broken'), 'unit-results.json')).toThrow('Invalid');
});

test('real executed case results are required without relying on Circus assertion-count fields', () => {
  expect(reportsPassed(unitReport(), e2eReport())).toBe(true);
  const empty = unitReport(); empty.testResults[0].assertionResults.forEach(a => { a.numPassingAsserts = 0; });
  expect(reportsPassed(empty, e2eReport())).toBe(true);
  empty.testResults[0].assertionResults=[];
  expect(reportsPassed(empty, e2eReport())).toBe(false);
  expect(reportsPassed(unitReport(), { stats: { expected: 0, unexpected: 0, skipped: 12 } })).toBe(false);
  const failed = unitReport(); failed.numFailedTests = 1;
  expect(reportsPassed(failed, e2eReport())).toBe(false);
});

test('duplicate status writes are suppressed while changed outcomes are recorded', async () => {
  const github = { rest: { repos: { getCombinedStatusForRef: jest.fn().mockResolvedValue({ data: { statuses: [{ context: 'Review gate', state: 'success', description: 'same', creator: { login: 'github-actions[bot]' } }] } }), createCommitStatus: jest.fn() } } };
  await status(github, context, 'head', 'Review gate', 'success', 'same');
  expect(github.rest.repos.createCommitStatus).not.toHaveBeenCalled();
  await status(github, context, 'head', 'Review gate', 'failure', 'changed');
  expect(github.rest.repos.createCommitStatus).toHaveBeenCalledWith(expect.objectContaining({ state: 'failure' }));
});

test('structured verdict cannot approve a blocking finding', () => {
  const verdict = { approved: true, summary: 'Requirements, implementation and assertions match with no blocking defect.', findings: [] };
  expect(validVerdict(verdict)).toBe(verdict);
  expect(() => validVerdict({ ...verdict, approved: 'true' })).toThrow('structured');
  expect(() => validVerdict({ ...verdict, findings: [{ severity: 'high', reason: 'Data loss' }] })).toThrow('Blocking');
});

function validator() {
  const rest = { pulls: { get: jest.fn().mockResolvedValue({ data: pull }), listCommits: jest.fn() }, issues: { get: jest.fn().mockResolvedValue({ data: issue }) }, repos: {
    getCommit: jest.fn(async ({ ref }) => ({ data: { files: [{ filename: ref === 'design' ? 'docs/specs/issue-3.md' : 'public/app.js', status: 'modified' }] } })),
    getContent: jest.fn().mockResolvedValue({ data: { type: 'file', encoding: 'base64', content: Buffer.from(spec).toString('base64') } }),
  } };
  return { rest, paginate: jest.fn().mockResolvedValue([{ sha: 'design' }, { sha: 'code' }]) };
}

test('validates separate substantive design before implementation and rejects closed work', async () => {
  const github = validator();
  const result = await validate({ github, context, number: 4, sha: 'head' });
  expect(result.specs[0].number).toBe(3);
  github.rest.issues.get.mockResolvedValue({ data: { ...issue, state: 'closed' } });
  await expect(validate({ github, context, number: 4, sha: 'head' })).rejects.toThrow('open');
});

test('an executable file in a design commit and an early placeholder are rejected', async () => {
  const github = validator();
  github.rest.repos.getCommit.mockResolvedValue({ data: { files: [{ filename: 'docs/specs/issue-3.md', status: 'modified' }, { filename: 'docs/execute.cjs', status: 'added' }] } });
  await expect(validate({ github, context, number: 4, sha: 'head' })).rejects.toThrow('precede');
  const clean = validator();
  clean.rest.repos.getContent.mockImplementation(async ({ ref }) => ({ data: { type: 'file', encoding: 'base64', content: Buffer.from(ref === 'design' ? '# Placeholder' : spec).toString('base64') } }));
  await expect(validate({ github: clean, context, number: 4, sha: 'head' })).rejects.toThrow('identity');
});

test('CI completion and issue changes select the current affected PRs', async () => {
  const github = { rest: { pulls: { list: jest.fn() } }, paginate: jest.fn().mockResolvedValue([pull, { ...pull, number: 5, head: { sha: 'other', repo: { full_name: 'team/app' } } }]) };
  const core = { setOutput: jest.fn() };
  await expect(discover({ github, context: { ...context, payload: { ...context.payload, workflow_run: { head_sha: 'head' } } }, core })).resolves.toEqual([{ number: 4, sha: 'head' }]);
});

test('expired original verdict cannot keep an unchanged PR permanently green', async () => {
  const artifact = { id: 10, name: 'pr-review-4-7-1', expired: true };
  const github = { rest: { repos: { listCommitStatusesForRef: jest.fn() }, actions: { getWorkflowRun: jest.fn().mockResolvedValue({ data: { id: 7, run_attempt: 1 } }), listWorkflowRunArtifacts: jest.fn().mockResolvedValue({ data: { artifacts: [artifact] } }) } }, paginate: jest.fn().mockResolvedValue([{ context: 'Review gate', state: 'success', creator: { login: 'github-actions[bot]' }, description: 'AI:identity', target_url: 'https://github.com/team/app/actions/runs/7' }]) };
  await expect(cached(github, context, pull, 'identity')).resolves.toBeNull();
});

test('formal CI identity and uploaded reports are both required for the test gate', async () => {
  const rest = { repos: { getContent: jest.fn().mockResolvedValue({ data: { sha: 'canonical' } }) }, actions: {
    getWorkflow: jest.fn().mockResolvedValue({ data: { id: 9 } }), listWorkflowRuns: jest.fn(),
    listWorkflowRunArtifacts: jest.fn().mockResolvedValue({ data: { artifacts: [{ id: 1, name: 'unit-report-7', expired: false }, { id: 2, name: 'e2e-report-7', expired: false }] } }),
    downloadArtifact: jest.fn(async ({ artifact_id }) => ({ status: 200, data: artifact_id === 1 ? zip('unit-results.json', unitReport()) : zip('e2e-results.json', e2eReport()) })),
  } };
  const runs = [{ id: 7, workflow_id: 9, head_sha: 'head', conclusion: 'success', path: '.github/workflows/ci.yml', html_url: 'ci-run' }];
  const github = { rest, paginate: jest.fn().mockResolvedValue(runs) };
  await expect(testEvidence(github, context, pull, false)).resolves.toEqual({ run: 'ci-run', unit: 49, e2e: 12 });
  rest.actions.listWorkflowRunArtifacts.mockResolvedValue({ data: { artifacts: [] } });
  await expect(testEvidence(github, context, pull, false)).resolves.toBeNull();
});

test('a newer failed official run cannot reuse old successful CI reports', async () => {
  const rest={repos:{getContent:jest.fn().mockResolvedValue({data:{sha:'canonical'}})},actions:{getWorkflow:jest.fn().mockResolvedValue({data:{id:9}}),listWorkflowRuns:jest.fn(),listWorkflowRunArtifacts:jest.fn()}};
  const runs=[{id:8,workflow_id:9,head_sha:'head',conclusion:'failure',path:'.github/workflows/ci.yml',updated_at:'2026-12-02T00:00:00Z'},{id:7,workflow_id:9,head_sha:'head',conclusion:'success',path:'.github/workflows/ci.yml',updated_at:'2026-12-01T00:00:00Z'}];
  const github={rest,paginate:jest.fn().mockResolvedValue(runs)};
  await expect(testEvidence(github,context,pull,false)).resolves.toBeNull();
  expect(rest.actions.listWorkflowRunArtifacts).not.toHaveBeenCalled();
});

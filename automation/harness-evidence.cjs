// Trusted evidence builder/evaluator for the isolated review test harness.
// Raw reports are read from files the unprivileged candidate user cannot write.
const fs = require('node:fs');
const path = require('node:path');

function strictJSON(text, label) {
  try { return JSON.parse(text); } catch { throw new Error(`${label} output is not exactly one JSON report.`); }
}

const relative = (root, file) => path.relative(root, file).split(path.sep).join('/');

function unitTests(report, root) {
  if (!Array.isArray(report?.testResults)) throw new Error('Unit report has no suite results.');
  return report.testResults.flatMap(suite => {
    const file = relative(root, suite.name);
    if (!Array.isArray(suite.assertionResults)) throw new Error('Unit report suite has no case results.');
    // A suite that failed to load (syntax error, thrown setup) has no passing cases.
    return suite.assertionResults.map(a => ({ key: `${file}::${a.fullName}`, passed: a.status === 'passed' && suite.status === 'passed' }));
  });
}

function e2eTests(report) {
  if (!Array.isArray(report?.suites)) throw new Error('E2E report has no suites.');
  const out = [];
  const walk = (suite, titles) => {
    for (const spec of suite.specs || []) out.push({
      key: `${spec.file}::${[...titles, spec.title].join(' > ')}`,
      passed: spec.ok === true && Array.isArray(spec.tests) && spec.tests.length > 0 && spec.tests.every(t => t.status === 'expected'),
    });
    for (const child of suite.suites || []) walk(child, [...titles, child.title]);
  };
  // Top-level suites are files; their title is already part of the key through spec.file.
  for (const file of report.suites) walk(file, []);
  return out;
}

function build({ directory, sha, base, candidateRoot, trustedRoot }) {
  const read = name => fs.readFileSync(path.join(directory, name), 'utf8');
  const codes = strictJSON(read('exit-codes.json'), 'Exit code');
  const unit = strictJSON(read('unit.json'), 'Unit');
  const e2e = strictJSON(read('e2e.json'), 'E2E');
  const baselineUnit = strictJSON(read('baseline-unit.json'), 'Baseline unit');
  const baselineE2e = strictJSON(read('baseline-e2e.json'), 'Baseline E2E');
  if (codes.baselineUnit !== 0 || codes.baselineE2e !== 0) throw new Error('Trusted baseline inventory failed.');
  return {
    sha, base,
    unit: { exitCode: codes.unit, success: unit.success, numTotalTests: unit.numTotalTests, numPassedTests: unit.numPassedTests, numFailedTests: unit.numFailedTests, tests: unitTests(unit, candidateRoot) },
    e2e: { exitCode: codes.e2e, stats: { expected: e2e.stats?.expected, unexpected: e2e.stats?.unexpected, flaky: e2e.stats?.flaky, skipped: e2e.stats?.skipped }, tests: e2eTests(e2e) },
    baseline: { unit: unitTests(baselineUnit, trustedRoot).map(t => t.key), e2e: e2eTests(baselineE2e).map(t => t.key) },
  };
}

function evaluate(evidence, { sha, base, ownerApproved }) {
  const fail = reason => ({ ok: false, reason });
  if (!evidence || evidence.sha !== sha || evidence.base !== base) return fail('Harness evidence does not match the reviewed head/base.');
  const { unit, e2e, baseline } = evidence;
  if (unit?.exitCode !== 0 || e2e?.exitCode !== 0) return fail('Trusted harness Unit/E2E run failed.');
  if (!Array.isArray(unit.tests) || !Array.isArray(e2e.tests) || !Array.isArray(baseline?.unit) || !Array.isArray(baseline?.e2e)) return fail('Harness evidence is incomplete.');
  if (unit.success !== true || unit.numFailedTests !== 0 || !(unit.numTotalTests > 0) || unit.numPassedTests !== unit.numTotalTests || unit.tests.length !== unit.numTotalTests || !unit.tests.every(t => t.passed)) return fail('Unit cases did not all execute and pass.');
  if (!(e2e.stats?.expected > 0) || e2e.stats.unexpected !== 0 || e2e.stats.flaky !== 0 || !e2e.tests.length || !e2e.tests.every(t => t.passed)) return fail('E2E cases did not all execute and pass.');
  const passed = new Set([...unit.tests, ...e2e.tests].filter(t => t.passed).map(t => t.key));
  const missing = [...baseline.unit, ...baseline.e2e].filter(key => !passed.has(key));
  if (missing.length && !ownerApproved) return fail(`Existing tests missing or not passing (owner approval required): ${missing.slice(0, 3).join('; ')}`);
  return { ok: true, unit: unit.tests.length, e2e: e2e.tests.length, missing };
}

if (require.main === module) {
  const [directory] = process.argv.slice(2);
  const evidence = build({ directory, sha: process.env.SHA, base: process.env.BASE, candidateRoot: process.env.CANDIDATE_ROOT, trustedRoot: process.env.TRUSTED_ROOT });
  fs.writeFileSync(path.join(directory, 'evidence.json'), JSON.stringify(evidence));
  const result = evaluate(evidence, { sha: process.env.SHA, base: process.env.BASE, ownerApproved: true });
  console.log(JSON.stringify({ ok: result.ok, reason: result.reason, unit: result.unit, e2e: result.e2e, missingBaseline: result.missing?.length }));
  if (!result.ok) process.exitCode = 1;
}

module.exports = { strictJSON, unitTests, e2eTests, build, evaluate };

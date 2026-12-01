const zlib = require('node:zlib');
const { createHash } = require('node:crypto');
const { readZipJson, trustedRun, reviewMatches, ownerUpdateRestriction } = require('../../automation/merge.cjs');

function zipJSON(name, value) {
  const raw = Buffer.from(JSON.stringify(value)), compressed = zlib.deflateRawSync(raw), filename = Buffer.from(name);
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50); local.writeUInt16LE(8, 8); local.writeUInt32LE(compressed.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(filename.length, 26);
  const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50); central.writeUInt16LE(8, 10); central.writeUInt32LE(compressed.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(filename.length, 28);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + filename.length, 12); end.writeUInt32LE(30 + filename.length + compressed.length, 16);
  return Buffer.concat([local, filename, compressed, central, filename, end]);
}

test('reads only the named JSON entry without extracting arbitrary artifact paths', () => {
  expect(readZipJson(zipJSON('snapshot.json', { sha: 'abc' }), 'snapshot.json')).toEqual({ sha: 'abc' });
  expect(() => readZipJson(zipJSON('../snapshot.json', {}), 'snapshot.json')).toThrow('Missing');
  expect(() => readZipJson(Buffer.from('invalid'), 'snapshot.json')).toThrow('Invalid');
});

test('candidate workflow dispatch and PR review refs cannot impersonate trusted review runs', () => {
  const run = { path: '.github/workflows/pr-governance.yml', conclusion: 'success', event: 'workflow_dispatch', head_branch: 'candidate' };
  expect(trustedRun(run, 'main')).toBe(false);
  expect(trustedRun({ ...run, head_branch: 'main' }, 'main')).toBe(true);
  expect(trustedRun({ ...run, event: 'pull_request_review' }, 'main')).toBe(false);
  expect(trustedRun({ ...run, event: 'pull_request_target' }, 'main')).toBe(true);
});

test('a review artifact cannot approve a different PR, commit or edited issue metadata', () => {
  const pull = { number: 7, base: { sha: 'base' }, head: { sha: 'abc' }, body: 'Closes #3' }, specs = [{ fingerprint: 'requirements' }];
  const identity = createHash('sha256').update(JSON.stringify(['abc', 'base', pull.body, ['requirements']])).digest('hex');
  const snapshot = { number: 7, sha: 'abc', baseSha: 'base', body: pull.body, identity };
  const verdict = { approved: true, summary: 'The specified implementation and tests have no blocking defects.', findings: [] };
  expect(reviewMatches(snapshot, verdict, pull, specs)).toBe(true);
  expect(reviewMatches({ ...snapshot, number: 8 }, verdict, pull, specs)).toBe(false);
  expect(reviewMatches(snapshot, verdict, { ...pull, body: 'Closes #4' }, specs)).toBe(false);
  expect(reviewMatches(snapshot, verdict, { ...pull, base: { sha: 'new-base' } }, specs)).toBe(false);
});

test('native update enforcement accepts only the exact owner user through PRs', () => {
  const rule = { target: 'branch', enforcement: 'active', conditions: { ref_name: { include: ['refs/heads/main'], exclude: [] } }, rules: [{ type: 'update' }], bypass_actors: [{ actor_type: 'User', actor_id: 123, bypass_mode: 'pull_request' }] };
  expect(ownerUpdateRestriction(rule, 123, 'main')).toBe(true);
  expect(ownerUpdateRestriction({ ...rule, bypass_actors: [{ actor_type: 'Integration', actor_id: 15368, bypass_mode: 'always' }] }, 123, 'main')).toBe(false);
  expect(ownerUpdateRestriction(rule, 999, 'main')).toBe(false);
});

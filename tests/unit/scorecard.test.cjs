const { buildScorecard, markdown } = require('../../automation/scorecard.cjs');

test('evidence distinguishes measured timings, open work and unknown presentation/cost', () => {
  const result = buildScorecard({ repository: 'team/app', generatedAt: '2026-12-01T00:00:00Z', pages: { html_url: 'https://team.github.io/app/' },
    issues: [{ number: 3, created_at: '2026-12-01T00:00:00Z', title: 'Task', state: 'open', html_url: 'issue' }],
    pulls: [{ number: 4, title: 'Task', body: 'Closes #3', created_at: '2026-12-01T00:03:12Z', html_url: 'pull', head: { sha: 'abc' }, state: 'open', merged_at: null }], runs: [] });
  expect(result.pulls[0].issueToPRSeconds).toBe(192);
  expect(result.pulls[0].mergedAt).toBeNull();
  expect(result.project.presentationDelivered).toBe(false);
  expect(result.cost).toMatch('unmeasured');
  expect(result.pulls[0].designLinks[0]).toContain('/blob/abc/docs/specs/issue-3.md');
  expect(markdown(result)).toContain('미정');
});

const fs = require('node:fs');
const path = require('node:path');
const { issueNumbers } = require('./pr-policy.cjs');

function buildScorecard({ repository, issues, pulls, runs, pages, generatedAt }) {
  const records = pulls.map(pull => {
    const linked = issueNumbers(pull.body);
    const created = linked.map(number => issues.find(issue => issue.number === number)?.created_at).filter(Boolean).sort()[0];
    const runIds = [...String(pull.body || '').matchAll(/\/actions\/runs\/(\d+)/g)].map(m => Number(m[1]));
    const agent = runs.find(run => run.name === 'Issue agent' && runIds.includes(run.id));
    return {
      number: pull.number, title: pull.title, url: pull.html_url, issues: linked, state: pull.state, mergedAt: pull.merged_at,
      head: pull.head.sha, createdAt: pull.created_at, draft: pull.draft,
      issueToPRSeconds: created ? Math.round((Date.parse(pull.created_at) - Date.parse(created)) / 1000) : null,
      commits: (pull.commits || []).map(c => ({ sha: c.sha, message: c.commit.message, date: c.commit.committer.date })),
      reviews: (pull.reviews || []).map(r => ({ reviewer: r.user.login, state: r.state, head: r.commit_id, date: r.submitted_at })),
      ci: runs.filter(r => r.name === 'CI' && r.head_sha === pull.head.sha).map(r => ({ url: r.html_url, event: r.event, conclusion: r.conclusion, createdAt: r.created_at, updatedAt: r.updated_at })),
      agentRun: agent ? { url: agent.html_url, conclusion: agent.conclusion, createdAt: agent.created_at, attribution: 'explicit PR run link' } : null,
      designLinks: linked.map(n => `https://github.com/${repository}/blob/${pull.head.sha}/docs/specs/issue-${n}.md`),
    };
  });
  return { generatedAt, repository, pages, deployments: runs.filter(r => r.name === 'Publish GitHub Pages').map(r => ({url:r.html_url, testedCommit:r.head_sha, conclusion:r.conclusion, createdAt:r.created_at, updatedAt:r.updated_at})), project: { name: '한 걸음', team: '미정', presenter: '미정', presentationDate: '미정', presentationDelivered: false }, issues: issues.map(i => ({ number: i.number, title: i.title, state: i.state, url: i.html_url, createdAt: i.created_at, closedAt: i.closed_at, assignees: (i.assignees || []).map(a => a.login) })), pulls: records, cost: 'unmeasured: billing data not available' };
}

function markdown(scorecard) {
  const safe = value => String(value ?? '미측정').replace(/[|\r\n]/g, ' ');
  return [`# 한 걸음 프로젝트 실행 증빙`, '', `생성: ${scorecard.generatedAt}`, `저장소: https://github.com/${scorecard.repository}`, `서비스: ${scorecard.pages?.html_url || '배포 상태 확인 필요'}`, '',
    '팀·발표자·발표일: 미정. 실제 발표 수행: 미완료. 비용: 미측정.', '',
    '| PR | 이슈 | 상태 | 이슈→PR(초) | 설계/구현 커밋 | 리뷰 | CI |', '| --- | --- | --- | --- | --- | --- | --- |',
    ...scorecard.pulls.map(p => `| [#${p.number}](${p.url}) | ${p.issues.map(n => `#${n}`).join(', ')} | ${p.mergedAt ? 'merged' : p.state}${p.draft ? ' draft' : ''} | ${safe(p.issueToPRSeconds)} | ${p.commits.map(c => `[${c.sha.slice(0, 7)}](https://github.com/${scorecard.repository}/commit/${c.sha})`).join(', ')} | ${p.reviews.map(r => `${safe(r.reviewer)} ${r.state}`).join(', ') || '없음'} | ${p.ci.map(c => `[${c.event}: ${c.conclusion || 'pending'}](${c.url})`).join(', ') || '확인 필요'} |`), '',
    'JSON에는 현재 상태와 고정 SHA spec 링크를 포함한다. 이슈→PR 시간에는 대기 시간이 포함된다. 코딩 실행은 PR 본문의 명시적인 실행 링크로 연결한다. 테스트 개수와 비용은 API만으로 추정하지 않는다.', ''].join('\n');
}

async function exportScorecard({ github, context, directory, now = new Date().toISOString() }) {
  const all = await github.paginate(github.rest.issues.listForRepo, { ...context.repo, state: 'all', per_page: 100 });
  const issues = all.filter(issue => !issue.pull_request);
  const pulls = await github.paginate(github.rest.pulls.list, { ...context.repo, state: 'all', per_page: 100 });
  for (const pull of pulls) {
    pull.commits = await github.paginate(github.rest.pulls.listCommits, { ...context.repo, pull_number: pull.number, per_page: 100 });
    pull.reviews = await github.paginate(github.rest.pulls.listReviews, { ...context.repo, pull_number: pull.number, per_page: 100 });
  }
  const runs = await github.paginate(github.rest.actions.listWorkflowRunsForRepo, { ...context.repo, per_page: 100 });
  let pages = null;
  try { pages = (await github.rest.repos.getPages({ ...context.repo })).data; } catch (error) { if (error.status !== 404) throw error; }
  const result = buildScorecard({ repository: `${context.repo.owner}/${context.repo.repo}`, issues, pulls, runs, pages, generatedAt: now });
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, 'scorecard.json'), JSON.stringify(result, null, 2));
  fs.writeFileSync(path.join(directory, 'scorecard.md'), markdown(result));
  return result;
}

module.exports = { buildScorecard, markdown, exportScorecard };

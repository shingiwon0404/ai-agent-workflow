function issueNumbers(body) {
  const visible=String(body||'').replace(/<!--[\s\S]*?-->/g,'').replace(/```[\s\S]*?```/g,'');
  return [...new Set([...visible.matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#([1-9]\d*)\b/gi)].map(match=>Number(match[1])))];
}

async function resolvePull({github,context}) {
  const inputs=context.payload.inputs||{};
  if(Boolean(inputs.pull_number)!==Boolean(inputs.expected_sha)) throw new Error('Dispatch PR number and SHA must be supplied together.');
  if(inputs.expected_sha&&inputs.expected_sha!==context.sha) throw new Error('Dispatch SHA must equal the checked-out run SHA.');
  let number=context.payload.pull_request?.number||Number(inputs.pull_number);
  if(!number&&context.ref!==`refs/heads/${context.payload.repository.default_branch}`){
    const branch=context.ref.replace('refs/heads/','');
    const pulls=await github.paginate(github.rest.pulls.list,{...context.repo,state:'open',head:`${context.repo.owner}:${branch}`,per_page:100});
    const matches=pulls.filter(p=>p.head.sha===context.sha);
    if(matches.length!==1) throw new Error('Branch dispatch must match one registered PR.');
    number=matches[0].number;
  }
  if(!number) return null;
  if(!Number.isSafeInteger(Number(number))||Number(number)<1) throw new Error('Positive PR number required.');
  const pull=(await github.rest.pulls.get({...context.repo,pull_number:Number(number)})).data;
  const expected=context.payload.pull_request?.head.sha||inputs.expected_sha||context.sha;
  if(pull.state!=='open'||pull.head.sha!==expected) throw new Error('Open PR head changed.');
  return pull;
}

async function requireIssueLink({ github, context, pull }) {
  const body = (pull||context.payload.pull_request)?.body || '';
  const numbers = issueNumbers(body);
  if (!numbers.length) throw new Error('Every PR must link a registered issue with Closes #N, Fixes #N or Resolves #N.');
  for (const number of numbers) {
    if (!Number.isSafeInteger(number)) throw new Error('Invalid issue reference.');
    const { data: issue } = await github.rest.issues.get({ ...context.repo, issue_number: number });
    if (issue.pull_request) throw new Error(`#${number} is a PR, not a registered work issue.`);
    if (issue.state !== 'open') throw new Error('Linked issue is closed or cancelled.');
  }
  return numbers;
}

module.exports = { requireIssueLink, resolvePull, issueNumbers };

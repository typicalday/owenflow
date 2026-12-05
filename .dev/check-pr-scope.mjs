import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const shaPattern = /^[a-f0-9]{40}$/u;
const stepPattern = /^examples\/(?:[A-Za-z0-9_-]+\/)+steps\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.ts$/u;
const fileStatuses = new Set(['added', 'removed', 'modified', 'renamed', 'copied', 'changed', 'unchanged']);
const decisiveReviews = new Set(['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED']);
const positiveId = (value) => Number.isSafeInteger(value) && value > 0;

function need(condition, message) {
  if (!condition) throw new Error(message);
}

function readPolicy(policy) {
  const { delegatedPaths, stepTasks, platformApproverIds } = policy;
  need(Array.isArray(delegatedPaths) && delegatedPaths.every((path) => stepPattern.test(path)),
    'Trusted policy has an invalid delegatedPaths list.');
  need(Array.isArray(platformApproverIds) && platformApproverIds.every(positiveId),
    'Trusted policy has an invalid platformApproverIds list.');
  need(Array.isArray(stepTasks) && stepTasks.every((task) => task && positiveId(task.pullRequest) &&
    positiveId(task.authorId) && delegatedPaths.includes(task.path)), 'Trusted policy has an invalid stepTasks list.');
  const tasks = new Map(stepTasks.map((task) => [task.pullRequest, task]));
  need(tasks.size === stepTasks.length, 'Trusted policy designates a pull request more than once.');
  return { delegated: new Set(delegatedPaths), approvers: new Set(platformApproverIds), tasks };
}

function verifyPull(pull, { base, head, number, repository }) {
  need(pull?.state === 'open' && pull.number === number && pull.base?.ref === 'main' &&
    pull.base?.repo?.full_name?.toLowerCase() === repository.toLowerCase() &&
    pull.base?.sha === base && pull.head?.sha === head && positiveId(pull.user?.id),
  'PR identity, base, or head changed. Check the latest PR event before merging.');
  need(positiveId(pull.changed_files) && pull.changed_files <= 3000,
    'GitHub cannot provide a complete file list for this PR. Split the change and rerun the check.');
}

async function listPages(get, path, maximum, expectedCount) {
  const items = [];
  for (let page = 1; page <= maximum / 100; page += 1) {
    const data = await get(`${path}?per_page=100&page=${page}`);
    need(Array.isArray(data) && data.length <= 100, 'GitHub returned an invalid page of PR metadata.');
    items.push(...data);
    if (expectedCount !== undefined && items.length === expectedCount) return items;
    if (data.length < 100 || expectedCount !== undefined && items.length > expectedCount) break;
  }
  need(expectedCount === undefined && items.length < maximum, 'GitHub did not provide complete PR metadata.');
  return items;
}

function existingStepPaths(files) {
  const seen = new Set();
  const paths = [];
  for (const file of files) {
    need(typeof file?.filename === 'string' && !seen.has(file.filename) && fileStatuses.has(file.status),
      'GitHub returned missing, duplicate, or unsupported PR file metadata.');
    seen.add(file.filename);
    if (file.status === 'renamed') {
      need(typeof file.previous_filename === 'string', 'GitHub did not report a renamed file’s original path.');
      if (stepPattern.test(file.previous_filename)) paths.push(file.previous_filename);
    } else if (!['added', 'copied', 'unchanged'].includes(file.status) && stepPattern.test(file.filename)) {
      paths.push(file.filename);
    }
  }
  return paths;
}

async function isRegularFile(get, repoPath, commit, path) {
  need(shaPattern.test(commit), 'GitHub did not identify a full Git commit SHA.');
  const object = await get(`${repoPath}/git/commits/${commit}`);
  need(object?.sha === commit && shaPattern.test(object.tree?.sha), 'GitHub did not provide the requested commit tree.');
  let tree = object.tree.sha;
  const components = path.split('/');
  for (const [index, component] of components.entries()) {
    const data = await get(`${repoPath}/git/trees/${tree}`);
    need(data?.sha === tree && data.truncated === false && Array.isArray(data.tree),
      'GitHub did not provide a complete Git tree.');
    const entry = data.tree.find(({ path: name }) => name === component);
    if (index === components.length - 1) return entry?.type === 'blob' && entry.mode === '100644';
    if (entry?.type !== 'tree' || entry.mode !== '040000' || !shaPattern.test(entry.sha)) return false;
    tree = entry.sha;
  }
  return false;
}

function platformReview(reviews, approvers, author, head) {
  const latest = new Map();
  for (const review of reviews) {
    if (review.user?.type === 'User' && review.user.id !== author && approvers.has(review.user.id) &&
        decisiveReviews.has(review.state)) latest.set(review.user.id, review);
  }
  return [...latest.values()].find((review) => review.state === 'APPROVED' && review.commit_id === head &&
    positiveId(review.id) && review.body?.trim() === `Owenflow platform scope approved for ${head}`);
}

export async function decidePullRequestScope({ get, repository, number, base, head, policy }) {
  need(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u.test(repository) && positiveId(number) &&
    shaPattern.test(base) && shaPattern.test(head), 'Expected an open PR event with exact base and head commit SHAs.');
  const context = { repository, number, base, head };
  const { delegated, approvers, tasks } = readPolicy(policy);
  const repoPath = `/repos/${repository}`;
  const pullPath = `${repoPath}/pulls/${number}`;
  const pull = await get(pullPath);
  verifyPull(pull, context);
  const files = await listPages(get, `${pullPath}/files`, 3000, pull.changed_files);
  const existing = existingStepPaths(files);
  const task = tasks.get(number);
  let decision;

  if (task || existing.length > 0) {
    if (task) need(task.authorId === pull.user.id, 'This PR author does not match its trusted step-task assignment.');
    const file = files[0];
    const narrow = files.length === 1 && file.status === 'modified' &&
      delegated.has(file.filename) && (!task || file.filename === task.path);
    if (narrow) {
      const comparison = await get(`${repoPath}/compare/${base}...${head}?per_page=1`);
      const mergeBase = comparison?.merge_base_commit?.sha;
      need(typeof mergeBase === 'string' && shaPattern.test(mergeBase), 'GitHub did not report the PR merge base.');
      const [before, after] = await Promise.all([
        isRegularFile(get, repoPath, mergeBase, file.filename),
        isRegularFile(get, repoPath, head, file.filename),
      ]);
      if (before && after) decision = { kind: 'step-only', path: file.filename };
    }
    if (!decision) {
      if (task) throw new Error(`Designated step task may only modify its existing regular file ${task.path}.`);
      need(approvers.size > 0,
        'This PR widens an existing step change. Split the step-only edit from platform changes. No platform reviewers are configured.');
      const reviews = await listPages(get, `${pullPath}/reviews`, 3000);
      const approval = platformReview(reviews, approvers, pull.user.id, head);
      need(approval, `An independent trusted reviewer must approve this head with the review text: Owenflow platform scope approved for ${head}`);
      decision = { kind: 'approved-platform-change', reviewerId: approval.user.id, reviewId: approval.id };
    }
  } else {
    decision = { kind: 'standard-branch-review' };
  }

  const latest = await get(pullPath);
  verifyPull(latest, context);
  need(latest.changed_files === pull.changed_files && latest.user.id === pull.user.id,
    'PR metadata changed during verification. Rerun the check for the latest PR event.');
  return decision;
}

async function run() {
  need(process.env.GITHUB_EVENT_NAME === 'pull_request_target' && process.env.GH_TOKEN,
    'This gate requires a pull_request_target event and the read-only GitHub Actions token.');
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const { number, pull_request: pull } = event;
  const base = pull?.base?.sha;
  const head = pull?.head?.sha;
  const repository = process.env.GITHUB_REPOSITORY;
  const checkout = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  need(checkout === base && event.repository?.full_name === repository,
    'The scope gate must run from the exact trusted base checkout of the target repository.');
  const policy = JSON.parse(readFileSync(new URL('./pr-scope-policy.json', import.meta.url), 'utf8'));
  const get = async (path) => {
    const response = await fetch(`https://api.github.com${path}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${process.env.GH_TOKEN}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
    need(response.ok, `GitHub PR metadata request failed with HTTP ${response.status}.`);
    return response.json();
  };
  const decision = await decidePullRequestScope({ get, repository, number, base, head, policy });
  console.log(`PR #${number} at ${head}: ${JSON.stringify(decision)}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run().catch((error) => {
    console.error(`Trusted PR scope: ${error.message}`);
    process.exitCode = 1;
  });
}

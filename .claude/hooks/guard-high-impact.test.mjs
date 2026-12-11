// Run: node --test .claude/hooks/guard-high-impact.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { decide } from './guard-high-impact.mjs';

const HOOK = fileURLToPath(new URL('./guard-high-impact.mjs', import.meta.url));
const bash = (command, opts = {}) => decide({ tool_name: 'Bash', tool_input: { command }, cwd: opts.cwd || '/repo' }, opts);
const decision = (command, opts) => bash(command, opts)?.decision ?? 'none';
const onBranch = (b) => ({ getBranch: () => b });

test('routine development commands pass through with no decision', () => {
  for (const c of [
    'npm test',
    'npm run lint',
    'npm run build',
    'npx vitest run test/auth.test.js',
    'npx prisma generate',
    'git status --porcelain',
    'git diff main...HEAD',
    'git log --oneline -5',
    'git restore --staged README.md',
    'git checkout -b feature/x',
    'cat server/.env.example',
    'git check-ignore -v server/.env',
    'ls -la server/.env',
    'rm -rf client/dist',
    'rm -rf "C:\\Users\\me\\AppData\\Local\\Temp\\scratch\\out"',
    'gh pr view 12',
    'gh run view 123 --log-failed',
    'npm run attendance:clear-test-data -- --dry-run',
    'cd mobile && npm start',
    'ls server/.env*',
    'grep -rnE "secret" server/src client/src',
    'grep -n KEY server/src/index.js',
  ]) {
    assert.equal(decision(c, onBranch('feature/x')), 'none', c);
  }
});

test('reading or staging real secrets and DB files is denied', () => {
  for (const c of [
    'cat server/.env',
    'type server\\.env',
    'Get-Content client/.env.local',
    'grep GEMINI server/.env',
    'git add server/.env',
    'echo KEY=1 >> mobile/.env',
    'sqlite3 server/prisma/dev.db .tables',
    'cp server/prisma/dev.db.backup /tmp/x.db',
    'cat server/.env*',
  ]) {
    assert.equal(decision(c), 'deny', c);
  }
  const grep = (input) => decide({ tool_name: 'Grep', tool_input: { pattern: '.', ...input } })?.decision ?? 'none';
  assert.equal(grep({ path: 'server/.env' }), 'deny');
  assert.equal(grep({ path: 'server', glob: '.env*' }), 'deny');
  assert.equal(grep({ path: 'server', glob: '*.js' }), 'none');
  assert.equal(grep({ path: 'server/.env.example' }), 'none');
  assert.equal(decide({ tool_name: 'Read', tool_input: { file_path: 'C:\\repo\\server\\.env' } })?.decision, 'deny');
  assert.equal(decide({ tool_name: 'Read', tool_input: { file_path: '/repo/server/prisma/dev-RAJEEV.db' } })?.decision, 'deny');
  assert.equal(decide({ tool_name: 'Read', tool_input: { file_path: '/repo/server/.env.example' } }), null);
  assert.equal(decide({ tool_name: 'Edit', tool_input: { file_path: '/repo/server/src/index.js' } }), null);
});

test('git push always asks; force-push to main is denied', () => {
  assert.equal(decision('git push origin feature/x', onBranch('feature/x')), 'ask');
  assert.equal(decision('git -C server push', onBranch('feature/x')), 'ask');
  assert.equal(decision('git push --force origin feature/x', onBranch('feature/x')), 'ask');
  assert.equal(decision('git push --force origin main', onBranch('feature/x')), 'deny');
  assert.equal(decision('git push origin +HEAD:main', onBranch('feature/x')), 'deny');
  assert.equal(decision('git push -f', onBranch('main')), 'deny');
});

test('commits ask only on main/master; --no-verify always asks', () => {
  assert.equal(decision('git commit -m "feat: x"', onBranch('feature/x')), 'none');
  assert.equal(decision('git commit -m "feat: x"', onBranch('main')), 'ask');
  assert.equal(decision('git commit --no-verify -m x', onBranch('feature/x')), 'ask');
  assert.equal(decision('git commit -m x', onBranch(null)), 'none');
});

test('history rewrites and work-discarding git commands ask', () => {
  for (const c of [
    'git merge main',
    'git rebase main',
    'git reset --hard HEAD~1',
    'git clean -fd',
    'git checkout -- .',
    'git restore .',
    'git stash drop',
    'git branch -D old',
    'git config core.hooksPath /dev/null',
  ]) {
    assert.equal(decision(c, onBranch('feature/x')), 'ask', c);
  }
});

test('database, dependency, deploy and GitHub write actions ask', () => {
  for (const c of [
    'npx prisma migrate dev --name add_x',
    'npx prisma migrate reset',
    'prisma db push --accept-data-loss',
    'npm run migrate',
    'npm run seed',
    'node src/seed.js',
    'npm run assistant:prune-events',
    'npm install lodash',
    'npm i -D vitest',
    'npm audit fix',
    'npm --prefix server install lodash',
    'npx --yes prisma migrate reset',
    'grep -rn GEMINI server',
    'grep -r KEY .',
    'railway up',
    'vercel --prod',
    'eas build -p android',
    'gh pr create --fill',
    'gh pr merge 12 --squash',
    'gh api -X POST repos/o/r/issues',
    'rm -rf server/src',
    'Remove-Item -Recurse -Force server\\src',
  ]) {
    assert.equal(decision(c, onBranch('feature/x')), 'ask', c);
  }
  assert.equal(decision('npm start', { cwd: '/repo/server', ...onBranch('feature/x') }), 'ask');
  assert.equal(decision('cd server && npm start', onBranch('feature/x')), 'ask');
});

test('publishing and catastrophic deletes are denied', () => {
  for (const c of ['npm publish', 'rm -rf /', 'rm -rf ~', 'rm -rf .', 'rm -rf .git', 'rm -rf server/prisma', 'Remove-Item -Recurse C:\\']) {
    assert.equal(decision(c), 'deny', c);
  }
});

test('the strongest decision wins across chained commands', () => {
  assert.equal(decision('npm test && git push', onBranch('feature/x')), 'ask');
  assert.equal(decision('git push; cat server/.env', onBranch('feature/x')), 'deny');
  assert.equal(decision('FOO=1 git push', onBranch('feature/x')), 'ask');
});

test('M1: read-only gh repo commands pass; gh repo writes ask', () => {
  assert.equal(decision('gh repo view --json defaultBranchRef'), 'none');
  assert.equal(decision('gh repo list TeachMitra-AI'), 'none');
  for (const c of ['gh repo create x --private', 'gh repo delete o/r', 'gh repo edit --visibility public', 'gh repo fork', 'gh repo sync', 'gh repo rename y', 'gh repo archive', 'gh repo']) {
    assert.equal(decision(c), 'ask', c);
  }
});

test('M2: secret paths passed through --flag=value or env assignments are denied', () => {
  for (const c of [
    'node --env-file=.env src/index.js',
    'node --env-file=../../../server/.env src/index.js',
    'node --env-file-if-exists=server/.env src/index.js',
    'DOTENV_CONFIG_PATH=C:/repo/server/.env node -r dotenv/config src/index.js',
    'DOTENV_CONFIG_PATH=.env node -r dotenv/config src/index.js',
    'node -r dotenv/config src/index.js dotenv_config_path=server/.env',
    'DATABASE_URL=file:./prisma/dev.db node src/index.js',
    'DATABASE_URL=file:C:/repo/server/prisma/dev.db npx prisma studio',
    '$env:DOTENV_CONFIG_PATH = "C:\\repo\\server\\.env"; node -r dotenv/config src/index.js',
  ]) {
    assert.equal(decision(c), 'deny', c);
  }
  // Templates and non-secret assignments stay allowed.
  assert.equal(decision('node --env-file=.env.example scripts/check.js'), 'none');
  assert.equal(decision('PORT=3111 node src/index.js'), 'none');
  assert.equal(decision('VITE_API_BASE=http://localhost:3111/api npm run build'), 'none');
  assert.equal(decision('DATABASE_URL="file:./.m10-prune-check.db" npm run assistant:prune-events -- --dry-run'), 'none');
});

test('M3: npm ci asks unless it runs in a task worktree whose lockfile matches origin/main', () => {
  const wt = '/repo/.claude/worktrees/fix-x';
  const matches = { lockfileMatchesBase: () => true };
  const differs = { lockfileMatchesBase: () => false };
  assert.equal(decision('npm ci', { cwd: '/repo/server', ...matches }), 'ask', 'main checkout always asks');
  assert.equal(decision('npm ci', { cwd: `${wt}/server`, ...matches }), 'none');
  assert.equal(decision('cd server && npm ci', { cwd: wt, ...matches }), 'none');
  assert.equal(decision('npm --prefix server ci', { cwd: wt, ...matches }), 'none');
  assert.equal(decision('npm ci', { cwd: `${wt}/server`, ...differs }), 'ask', 'changed lockfile asks');
  assert.equal(decision('npm clean-install', { cwd: `${wt}/client`, ...differs }), 'ask');
  assert.equal(decision('npm cit', { cwd: '/repo/client', ...matches }), 'ask');
  assert.equal(decision('npm ci'), 'ask', 'unknown directory asks');
  // The check is given the directory npm will install into.
  const seen = [];
  decision('cd client && npm ci', { cwd: wt, lockfileMatchesBase: (d) => (seen.push(d), true) });
  assert.match(seen[0].replace(/\\/g, '/'), /\.claude\/worktrees\/fix-x\/client$/);
  // npm install still always asks, worktree or not.
  assert.equal(decision('npm install', { cwd: `${wt}/server`, ...matches }), 'ask');
});

test('M4: changing the guard, its settings or trusted scripts asks; reading and running them does not', () => {
  const file = (tool, p) => decide({ tool_name: tool, tool_input: { file_path: p } })?.decision ?? 'none';
  for (const p of [
    '/repo/.claude/hooks/guard-high-impact.mjs',
    'C:\\repo\\.claude\\hooks\\guard-high-impact.test.mjs',
    '/repo/.claude/settings.json',
    '/repo/.claude/settings.local.json',
    '/repo/.claude/scripts/dev-stack.mjs',
  ]) {
    assert.equal(file('Edit', p), 'ask', p);
    assert.equal(file('Write', p), 'ask', p);
    assert.equal(file('Read', p), 'none', p);
  }
  assert.equal(file('Edit', '/repo/.claude/skills/local-test/SKILL.md'), 'none');
  assert.equal(file('Write', '/repo/.claude/work/HANDOFF-2026-12-11-001.md'), 'none');
  for (const c of [
    'cp /tmp/x .claude/settings.json',
    'Set-Content .claude\\settings.local.json "{}"',
    'echo {} > .claude/settings.json',
    'echo {} >.claude/settings.json',
    "sed -i 's/ask/allow/' .claude/hooks/guard-high-impact.mjs",
    'rm .claude/hooks/guard-high-impact.mjs',
    'Remove-Item .claude\\scripts\\dev-stack.mjs',
    'mv .claude/scripts/dev-stack.mjs /tmp/',
  ]) {
    assert.equal(decision(c), 'ask', c);
  }
  for (const c of [
    'node --test .claude/hooks/guard-high-impact.test.mjs',
    'node .claude/scripts/validate-guidance.mjs',
    'cat .claude/settings.json',
    'git diff .claude/hooks/guard-high-impact.mjs',
  ]) {
    assert.equal(decision(c), 'none', c);
  }
});

test('gh api: GET/HEAD and inline GraphQL queries pass; anything that writes asks', () => {
  for (const c of [
    'gh api repos/o/r/issues/5 -H "Accept: application/vnd.github.full+json"',
    'gh api --paginate repos/o/r/issues/5/comments -H "Accept: application/vnd.github.full+json"',
    'gh api -X GET search/issues -f q="repo:o/r is:open"',
    'gh api --method GET search/issues -f q=x',
    'gh api --method=get search/issues -f q=x',
    'gh api -XGET search/issues -f q=x',
    'gh api -X HEAD repos/o/r',
    'gh api repos/o/r/pulls/3/comments --jq ".[].body" --paginate',
    'gh api -H graphql repos/o/r',
    "gh api graphql -f query='query { viewer { login } }'",
    "gh api graphql -F owner=o -F name=r -f query='query($owner:String!,$name:String!){repository(owner:$owner,name:$name){id}}'",
    "gh api /graphql --paginate -f query='{ viewer { login } }'",
  ]) {
    assert.equal(decision(c), 'none', c);
  }
  for (const c of [
    'gh api repos/o/r/issues/5/comments -f body=hello', // a parameter switches gh to POST
    'gh api repos/o/r/issues -F title=x',
    'gh api repos/o/r/labels --raw-field name=bug',
    'gh api repos/o/r/labels --raw-field=name=bug',
    'gh api repos/o/r/issues/5/comments --field body=@note.md',
    'gh api repos/o/r/issues/5/comments -fbody=hi',
    'gh api repos/o/r/rulesets --input rules.json', // a body switches gh to POST
    'gh api repos/o/r/issues --input -',
    'gh api repos/o/r/issues --input=body.json',
    'gh api -X POST repos/o/r/issues -f title=x',
    'gh api --method=DELETE repos/o/r/issues/comments/1',
    'gh api -XDELETE repos/o/r/issues/comments/1',
    'gh api -Xpatch repos/o/r/issues/5 -f state=closed',
    'gh api --method PUT repos/o/r/subscription',
    "gh api graphql -f query='mutation { addStar(input:{starrableId:\"x\"}) { clientMutationId } }'",
    "gh api graphql -f query='Mutation { x }'",
    'gh api graphql -F query=@mutation.graphql',
    'gh api graphql -F query=@-',
    'gh api graphql --input query.json',
    'gh api graphql -F owner=o',
  ]) {
    assert.equal(decision(c), 'ask', c);
  }
  // The secret check still runs first: a parameter or body that names a real .env file is denied, not just asked.
  assert.equal(decision('gh api repos/o/r/issues -F body=@server/.env'), 'deny');
  assert.equal(decision('gh api repos/o/r/issues --input server/.env'), 'deny');
});

test('gh command groups: listed reads pass; every other subcommand asks', () => {
  for (const c of [
    'gh issue view 5 --comments',
    'gh issue list --state open',
    'gh issue -R o/r view 5',
    'gh issue status',
    'gh pr view 12 --json files,commits,reviews',
    'gh pr list',
    'gh pr diff 12',
    'gh pr checks 12',
    'gh pr status',
    'gh repo view --json defaultBranchRef',
    'gh release list',
    'gh release view v1.0',
    'gh label list',
    'gh gist list',
    'gh workflow list',
    'gh workflow view ci.yml',
    'gh cache list',
    'gh alias list',
    'gh extension list',
    'gh ruleset list',
    'gh project list',
    'gh run view 123 --log-failed',
    'gh run list',
    'gh search issues bug',
    'gh auth status',
  ]) {
    assert.equal(decision(c), 'none', c);
  }
  for (const c of [
    'gh issue create --title x',
    'gh issue comment 5 --body x',
    'gh issue reopen 5',
    'gh issue lock 5',
    'gh issue transfer 5 o/other',
    'gh issue pin 5',
    'gh issue -R o/r close 5',
    'gh pr create --fill',
    'gh pr reopen 5',
    'gh pr merge 12 --squash',
    'gh pr checkout 12',
    'gh pr update-branch 12',
    'gh release create v1',
    'gh release delete v1',
    'gh label create bug',
    'gh gist create notes.md --public',
    'gh workflow run ci.yml',
    'gh workflow disable ci.yml',
    'gh cache delete --all',
    "gh alias set wipe 'api -X DELETE repos/o/r'",
    'gh extension install owner/gh-x',
    'gh ruleset delete 1',
    'gh project create --title x',
    'gh run rerun 123',
    'gh secret list',
    'gh variable set X',
    'gh issue',
  ]) {
    assert.equal(decision(c), 'ask', c);
  }
});

test('dev-stack launcher: routine commands pass; real DB and agent-DB reset ask', () => {
  for (const sub of ['status', 'stop', 'db-init', 'start', 'start --checkout .claude/worktrees/fix-x --api-port 3112']) {
    assert.equal(decision(`node .claude/scripts/dev-stack.mjs ${sub}`), 'none', sub);
  }
  assert.equal(decision('node C:\\repo\\.claude\\scripts\\dev-stack.mjs start'), 'none');
  assert.equal(decision('node .claude/scripts/dev-stack.mjs start --real-db'), 'ask');
  assert.equal(decision('node .claude/scripts/dev-stack.mjs db-reset --checkout .claude/worktrees/fix-x'), 'ask');
  assert.equal(decision('node .claude/scripts/dev-stack.mjs start && git push', onBranch('feature/x')), 'ask');
});

test('CLI prints a PreToolUse decision, and fails open on bad input', () => {
  const run = (input) => spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8' });

  const denied = run(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'cat server/.env' }, cwd: '.' }));
  assert.equal(denied.status, 0);
  const out = JSON.parse(denied.stdout);
  assert.equal(out.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /agent-safety\.md/);

  const allowed = run(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'npm test' }, cwd: '.' }));
  assert.equal(allowed.status, 0);
  assert.equal(allowed.stdout, '');

  const withBom = run(String.fromCharCode(0xfeff) + JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git push' }, cwd: '.' }));
  assert.equal(JSON.parse(withBom.stdout).hookSpecificOutput.permissionDecision, 'ask', 'a UTF-8 BOM must not fail open');

  const garbage = run('not json');
  assert.equal(garbage.status, 0);
  assert.equal(garbage.stdout, '');
});

// Run: node --test .claude/scripts/dev-stack.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  OUTBOUND_KEYS, StackError, agentDbPath, assetFromHtml, buildClientEnv, buildServerEnv, classifyCheckout, commandLine,
  isOurProcess, mainRootFrom, parseArgs, realDbPath, sqliteUrl, stopRecorded,
} from './dev-stack.mjs';

const SCRIPT = fileURLToPath(new URL('./dev-stack.mjs', import.meta.url));
const MAIN = mainRootFrom(path.dirname(SCRIPT));
const FAKE_FILE_ENV = {
  GEMINI_API_KEY: 'fake-gemini-key-for-tests',
  JWT_SECRET: 'fake-jwt-secret-for-tests-at-least-32-chars',
  DATABASE_URL: 'file:./dev.db',
  NODE_ENV: 'development',
  PORT: '3000',
  CORS_ORIGINS: 'https://example.com',
  BREVO_API_KEY: 'fake-brevo',
  EXPO_ACCESS_TOKEN: 'fake-expo',
  DEMO_BOOKING_ADMIN_EMAIL: 'admin@example.com',
  MOBILE_PUSH_ENABLED: 'true',
  SLIDES_ENABLED: 'true',
};
const serverEnv = (over = {}) =>
  buildServerEnv({
    baseEnv: { PATH: '/bin', DATABASE_URL: 'file:/prod.db', NODE_ENV: 'production', BREVO_API_KEY: 'parent' },
    fileEnv: FAKE_FILE_ENV,
    databaseUrl: 'file:/repo/.claude/work/db/main.db',
    apiPort: 3111,
    webOrigin: 'http://localhost:5199',
    ...over,
  });

test('server env: DATABASE_URL, NODE_ENV, PORT and CORS come only from the launcher', () => {
  const env = serverEnv();
  assert.equal(env.DATABASE_URL, 'file:/repo/.claude/work/db/main.db', 'neither .env nor the caller can choose the database');
  assert.equal(env.NODE_ENV, 'development');
  assert.equal(env.PORT, '3111');
  assert.equal(env.CORS_ORIGINS, 'http://localhost:5199');
  assert.equal(env.PATH, '/bin', 'the rest of the caller environment is kept');
  assert.equal(env.GEMINI_API_KEY, 'fake-gemini-key-for-tests', 'app secrets are passed to the child');
  assert.equal(env.SLIDES_ENABLED, 'true', 'feature flags from .env are kept');
});

test('server env: email and push are disabled, and stay disabled against a dotenv in the working directory', () => {
  const env = serverEnv();
  for (const k of OUTBOUND_KEYS) {
    assert.ok(Object.hasOwn(env, k), `${k} must be present (empty) so the server's dotenv.config() cannot refill it`);
    assert.equal(env[k], '', k);
  }
  assert.equal(env.MOBILE_PUSH_ENABLED, 'false');
});

test('server env: a production .env is refused', () => {
  assert.throws(() => serverEnv({ fileEnv: { ...FAKE_FILE_ENV, NODE_ENV: 'production' } }), StackError);
  assert.throws(() => serverEnv({ fileEnv: { ...FAKE_FILE_ENV, NODE_ENV: ' Production ' } }), StackError);
});

test('client env: only public VITE_* values, with the API base pinned to the test server', () => {
  const env = buildClientEnv({
    baseEnv: { PATH: '/bin', VITE_API_BASE: 'https://prod.example.com/api', VITE_STALE: '1' },
    fileEnv: { VITE_SLIDES_ENABLED: 'true', VITE_API_BASE: 'https://prod.example.com/api', GEMINI_API_KEY: 'x', vite_lower: 'x' },
    apiPort: 3111,
  });
  assert.equal(env.VITE_API_BASE, 'http://localhost:3111/api');
  assert.equal(env.VITE_SLIDES_ENABLED, 'true');
  assert.equal(env.GEMINI_API_KEY, undefined, 'a server secret never reaches the client build');
  assert.equal(env.vite_lower, undefined);
  assert.equal(env.VITE_STALE, undefined, 'stray VITE_* values from the caller are dropped');
  assert.equal(env.PATH, '/bin');
});

test('checkout: only the main checkout or a direct child of .claude/worktrees', () => {
  const main = path.resolve('/repo');
  assert.deepEqual(classifyCheckout(main, main), { slug: 'main' });
  assert.deepEqual(classifyCheckout(path.join(main, '.claude', 'worktrees', 'fix-x'), main), { slug: 'fix-x' });
  for (const bad of [
    path.resolve('/elsewhere'),
    path.join(main, 'server'),
    path.join(main, '.claude', 'worktrees'),
    path.join(main, '.claude', 'worktrees', 'a', 'b'),
    path.join(main, '.claude', 'worktrees', '..bad'),
  ]) {
    assert.throws(() => classifyCheckout(bad, main), StackError, bad);
  }
});

test('agent DB lives under .claude/work/db, outside server/prisma', () => {
  const file = agentDbPath(path.resolve('/repo'), 'fix-x');
  assert.equal(file, path.join(path.resolve('/repo'), '.claude', 'work', 'db', 'fix-x.db'));
  assert.ok(!/[\\/]prisma[\\/]/.test(file));
  assert.match(sqliteUrl(file), /^file:[^\\]*fix-x\.db$/, 'a forward-slash file: URL');
});

test('--real-db accepts only a SQLite file directly inside server/prisma', () => {
  const main = path.resolve('/repo');
  assert.equal(realDbPath({ DATABASE_URL: 'file:./dev.db' }, main), path.join(main, 'server', 'prisma', 'dev.db'));
  for (const url of ['postgresql://u:p@prod.example.com/db', '', 'file:../../other.db', 'file:./sub/dev.db', 'file:./dev.sqlite', 'file:/etc/passwd']) {
    assert.throws(() => realDbPath({ DATABASE_URL: url }, main), StackError, url);
  }
});

test('arguments are validated', () => {
  assert.equal(parseArgs(['status']).apiPort, 3111);
  assert.equal(parseArgs(['start', '--real-db']).realDb, true);
  for (const bad of [[], ['deploy'], ['start', '--api-port', '80'], ['start', '--api-port', 'x'], ['start', '--api-port', '5199'], ['stop', '--real-db'], ['status', '--force'], ['status', '--checkout']]) {
    assert.throws(() => parseArgs(bad), StackError, bad.join(' '));
  }
});

test('assetFromHtml finds the entry bundle', () => {
  assert.equal(assetFromHtml('<script type="module" crossorigin src="/assets/index-AbC_12-x.js"></script>'), '/assets/index-AbC_12-x.js');
  assert.equal(assetFromHtml('<html></html>'), null);
});

test('isOurProcess matches the exact script, case- and slash-insensitively on Windows', () => {
  const script = path.join(path.resolve('/repo'), '.claude', 'worktrees', 'fix-x', 'server', 'src', 'index.js');
  assert.ok(isOurProcess(`"node.exe" ${script}`, script));
  assert.ok(!isOurProcess(`node ${path.join(path.resolve('/repo'), 'server', 'src', 'index.js')}`, script), 'the main checkout is not the worktree');
  assert.ok(!isOurProcess('', script));
  if (process.platform === 'win32') assert.ok(isOurProcess(`node ${script.toUpperCase().replace(/\\/g, '/')}`, script));
});

test('stopRecorded kills only recorded processes whose command line still matches', () => {
  const killed = [];
  const deps = {
    isAlive: (pid) => pid !== 3,
    commandLine: (pid) => (pid === 1 ? 'node /wt/server/src/index.js' : 'chrome.exe --type=renderer'),
    kill: (pid) => killed.push(pid),
  };
  const lines = stopRecorded(
    {
      processes: {
        api: { pid: 1, script: '/wt/server/src/index.js' },
        web: { pid: 2, script: '/wt/client/node_modules/vite/bin/vite.js' }, // pid reused by another program
        gone: { pid: 3, script: '/x' },
        bogus: { pid: -1, script: '/x' },
      },
    },
    deps
  );
  assert.deepEqual(killed, [1]);
  assert.match(lines.join('\n'), /pid 2 is no longer the process this script started; left running/);
  assert.match(lines.join('\n'), /pid 3 already stopped/);
});

test('stopRecorded against real processes: a foreign PID survives, ours is stopped', async () => {
  const keep = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore' });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-stack-test-'));
  const script = path.join(dir, 'fake-server.js');
  fs.writeFileSync(script, 'setInterval(()=>{},1000)');
  const live = spawn(process.execPath, [script], { stdio: 'ignore' });
  try {
    await new Promise((r) => setTimeout(r, 300));
    const isAlive = (pid) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    const lines = stopRecorded(
      { processes: { api: { pid: live.pid, script }, web: { pid: keep.pid, script } } },
      { isAlive, commandLine, kill: (pid) => process.kill(pid) }
    );
    await new Promise((r) => setTimeout(r, 500));
    assert.ok(!isAlive(live.pid), 'our process is stopped');
    assert.ok(isAlive(keep.pid), 'a process running a different command is left alone');
    assert.match(lines.join('\n'), new RegExp(`web: pid ${keep.pid} is no longer`));
  } finally {
    keep.kill();
    live.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI: start refuses a port held by another process, before reading any .env', async () => {
  const blocker = net.createServer().listen(0, '127.0.0.1');
  await new Promise((r) => blocker.once('listening', r));
  const port = blocker.address().port;
  try {
    const r = spawnSync(process.execPath, [SCRIPT, 'start', '--checkout', MAIN, '--api-port', String(port), '--web-port', '5198'], { encoding: 'utf8', timeout: 60000 });
    if (/node_modules is missing/.test(r.stderr)) return; // a checkout without installs cannot reach the port check
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, new RegExp(`port ${port} is already in use`));
    assert.doesNotMatch(r.stdout + r.stderr, /server env:/, 'it failed before loading the environment');
  } finally {
    blocker.close();
  }
});

test('CLI: a checkout outside the repo or its worktrees is refused', () => {
  const r = spawnSync(process.execPath, [SCRIPT, 'status', '--checkout', os.tmpdir()], { encoding: 'utf8', timeout: 30000 });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /dev-stack: /);
});

test('the launcher source never prints environment values', () => {
  const src = fs.readFileSync(SCRIPT, 'utf8');
  for (const m of src.matchAll(/console\.(log|error)\(([^;]*)\);/g)) {
    assert.doesNotMatch(m[2], /fileEnv\[|serverEnv|clientEnv|env\[|process\.env\./, `prints an env value: ${m[0]}`);
  }
});

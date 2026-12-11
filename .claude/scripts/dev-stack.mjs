#!/usr/bin/env node
// Trusted local launcher for /local-test: runs the API and the built web app of one checkout (the main checkout or a
// .claude/worktrees/<name> worktree) on dedicated ports, against a disposable per-checkout agent database.
//
//   node .claude/scripts/dev-stack.mjs status   [--checkout <path>]
//   node .claude/scripts/dev-stack.mjs db-init  [--checkout <path>]          create the agent DB if it does not exist
//   node .claude/scripts/dev-stack.mjs db-reset [--checkout <path>]          delete and recreate it (the guard asks)
//   node .claude/scripts/dev-stack.mjs start    [--checkout <path>] [--api-port 3111] [--web-port 5199] [--real-db]
//   node .claude/scripts/dev-stack.mjs stop     [--checkout <path>]
//
// Security properties (each one is covered by dev-stack.test.mjs):
// - Secrets: the main checkout's server/.env is parsed in this process and handed to the child process's environment.
//   Values are never printed, logged, copied or written to disk. Only a count of variables is reported.
// - Database: DATABASE_URL always comes from this script, never from .env or the caller. By default it is the
//   checkout's agent DB under .claude/work/db/. --real-db (the guard asks) uses the main checkout's local SQLite file,
//   only if .env names a file: URL inside server/prisma/, and never migrates it. Any other database is refused.
// - Outbound: email (Brevo), the demo-booking admin email and mobile push are switched off, so tests reach nobody.
// - Processes: it stops only PIDs it recorded, and only while their command line is still the exact script it started.
//   It refuses to start on a port that something else is listening on.
// - Checkout: only the main checkout or a direct child of .claude/worktrees/ of the same repository is accepted.
// No dependencies beyond the main checkout's server/node_modules/dotenv (for the parser). No network except localhost.

import { execFileSync, spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export const DEFAULT_API_PORT = 3111;
export const DEFAULT_WEB_PORT = 5199;
const IS_WIN = process.platform === 'win32';
const SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
// Never handed to a test server: they would let it email or notify real people.
export const OUTBOUND_KEYS = ['BREVO_API_KEY', 'EXPO_ACCESS_TOKEN', 'DEMO_BOOKING_ADMIN_EMAIL'];
// Set only by this script, whatever the caller's environment or .env says.
const CONTROLLED_KEYS = ['DATABASE_URL', 'NODE_ENV', 'PORT', 'CORS_ORIGINS', 'DOTENV_CONFIG_PATH', 'MOBILE_PUSH_ENABLED'];
// Code that a running stack was built from. A change after start means the stack is stale.
const FINGERPRINT_PATHS = [
  'server/src', 'server/prisma/schema.prisma', 'server/prisma/migrations',
  'client/src', 'client/index.html', 'client/public', 'client/vite.config.ts',
];

export class StackError extends Error {}

// ---------- pure helpers (unit-tested) ----------

export const samePath = (a, b) => {
  const n = (p) => path.resolve(p).replace(/[\\/]+$/, '');
  return IS_WIN ? n(a).toLowerCase() === n(b).toLowerCase() : n(a) === n(b);
};

/** Accept only the main checkout or <main>/.claude/worktrees/<slug>. Returns { slug } or throws. */
export function classifyCheckout(checkoutRoot, mainRoot) {
  if (samePath(checkoutRoot, mainRoot)) return { slug: 'main' };
  const worktrees = path.join(mainRoot, '.claude', 'worktrees');
  if (samePath(path.dirname(path.resolve(checkoutRoot)), worktrees)) {
    const slug = path.basename(path.resolve(checkoutRoot));
    if (!SLUG.test(slug)) throw new StackError(`worktree folder name "${slug}" is not a safe slug`);
    return { slug };
  }
  throw new StackError('only the main checkout or a .claude/worktrees/<name> worktree can be started');
}

/** The process environment for the API server. fileEnv is the parsed main server/.env. */
export function buildServerEnv({ baseEnv, fileEnv, databaseUrl, apiPort, webOrigin }) {
  if (String(fileEnv.NODE_ENV || '').trim().toLowerCase() === 'production') {
    throw new StackError('the main server/.env sets NODE_ENV=production; refusing to start a test server from it');
  }
  const env = { ...baseEnv };
  for (const k of Object.keys(env)) if (CONTROLLED_KEYS.includes(k) || OUTBOUND_KEYS.includes(k)) delete env[k];
  for (const [k, v] of Object.entries(fileEnv)) {
    if (!CONTROLLED_KEYS.includes(k) && !OUTBOUND_KEYS.includes(k)) env[k] = v;
  }
  env.DATABASE_URL = databaseUrl;
  env.NODE_ENV = 'development';
  env.PORT = String(apiPort);
  env.CORS_ORIGINS = webOrigin;
  env.MOBILE_PUSH_ENABLED = 'false';
  // Present but empty, not absent: the server's own dotenv.config() fills in absent keys from a server/.env in its
  // working directory (the main checkout has one), but never overrides a key that is already set.
  for (const k of OUTBOUND_KEYS) env[k] = '';
  return env;
}

/** The environment for the client build: only public VITE_* values, with the API base pinned to the test server. */
export function buildClientEnv({ baseEnv, fileEnv, apiPort }) {
  const env = {};
  for (const [k, v] of Object.entries(baseEnv)) if (!k.startsWith('VITE_')) env[k] = v;
  for (const [k, v] of Object.entries(fileEnv)) if (/^VITE_[A-Z0-9_]+$/.test(k)) env[k] = v;
  env.VITE_API_BASE = `http://localhost:${apiPort}/api`;
  return env;
}

export const agentDbPath = (mainRoot, slug) => path.join(mainRoot, '.claude', 'work', 'db', `${slug}.db`);
export const sqliteUrl = (file) => `file:${file.split(path.sep).join('/')}`;

/** --real-db: the main checkout's own SQLite file, and nothing else. */
export function realDbPath(fileEnv, mainRoot) {
  const url = String(fileEnv.DATABASE_URL || '').trim();
  if (!url.startsWith('file:')) throw new StackError('--real-db needs a local SQLite file: URL in server/.env; any other database is refused');
  const prismaDir = path.join(mainRoot, 'server', 'prisma');
  const file = path.resolve(prismaDir, url.slice('file:'.length).replace(/\?.*$/, ''));
  if (!samePath(path.dirname(file), prismaDir) || !file.endsWith('.db')) {
    throw new StackError('--real-db accepts only a .db file directly inside server/prisma/');
  }
  return file;
}

export function parsePort(value, name) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1024 || n > 65535) throw new StackError(`${name} must be an integer from 1024 to 65535`);
  return n;
}

export function parseArgs(argv) {
  const [command, ...rest] = argv;
  const opts = { command, checkout: null, apiPort: DEFAULT_API_PORT, webPort: DEFAULT_WEB_PORT, realDb: false };
  if (!['status', 'db-init', 'db-reset', 'start', 'stop'].includes(command)) {
    throw new StackError('usage: dev-stack.mjs <status|db-init|db-reset|start|stop> [--checkout <path>] [--api-port N] [--web-port N] [--real-db]');
  }
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === '--checkout') opts.checkout = rest[++i];
    else if (a === '--api-port') opts.apiPort = parsePort(rest[++i], '--api-port');
    else if (a === '--web-port') opts.webPort = parsePort(rest[++i], '--web-port');
    else if (a === '--real-db' && command === 'start') opts.realDb = true;
    else throw new StackError(`unknown or misplaced option: ${a}`);
  }
  if (command === 'start' && opts.apiPort === opts.webPort) throw new StackError('--api-port and --web-port must differ');
  if (opts.checkout === undefined) throw new StackError('--checkout needs a path');
  return opts;
}

const norm = (s) => (IS_WIN ? String(s).replace(/\//g, '\\').toLowerCase() : String(s));

/** A recorded process is ours only while its command line still runs the exact script we started. */
export function isOurProcess(commandLine, expectedScript) {
  return !!commandLine && norm(commandLine).includes(norm(expectedScript));
}

export const assetFromHtml = (html) => (String(html).match(/\/assets\/index-[A-Za-z0-9_-]+\.js/) || [null])[0];

/**
 * Stop the recorded processes, never anything else. deps: { isAlive, commandLine, kill }.
 * Returns one line per process.
 */
export function stopRecorded(state, deps) {
  const lines = [];
  for (const [name, proc] of Object.entries(state.processes || {})) {
    if (!proc || !Number.isInteger(proc.pid) || proc.pid <= 0) continue;
    if (!deps.isAlive(proc.pid)) {
      lines.push(`${name}: pid ${proc.pid} already stopped`);
      continue;
    }
    if (!isOurProcess(deps.commandLine(proc.pid), proc.script)) {
      lines.push(`${name}: pid ${proc.pid} is no longer the process this script started; left running`);
      continue;
    }
    deps.kill(proc.pid);
    lines.push(`${name}: stopped pid ${proc.pid}`);
  }
  return lines;
}

// ---------- system helpers ----------

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15000 }).trim();
}

export function mainRootFrom(dir) {
  return path.dirname(git(dir, ['rev-parse', '--path-format=absolute', '--git-common-dir']));
}

function resolveCheckout(arg, mainRoot) {
  const candidate = path.resolve(arg || mainRoot);
  if (!fs.existsSync(candidate)) throw new StackError(`checkout not found: ${candidate}`);
  const abs = fs.realpathSync(candidate);
  const top = git(abs, ['rev-parse', '--show-toplevel']);
  if (!samePath(top, abs)) throw new StackError('--checkout must be the top folder of a checkout');
  if (!samePath(mainRootFrom(abs), mainRoot)) throw new StackError('--checkout belongs to a different repository');
  return { root: abs, ...classifyCheckout(abs, mainRoot) };
}

function readDotenv(mainRoot, workspace) {
  const file = path.join(mainRoot, workspace, '.env');
  if (!fs.existsSync(file)) return {};
  const { parse } = createRequire(path.join(mainRoot, 'server', 'package.json'))('dotenv');
  return parse(fs.readFileSync(file));
}

function fingerprint(root) {
  const h = crypto.createHash('sha256');
  h.update(git(root, ['rev-parse', 'HEAD']));
  h.update(execFileSync('git', ['diff', 'HEAD', '--binary', '--', ...FINGERPRINT_PATHS], { cwd: root, maxBuffer: 256 * 1024 * 1024 }));
  const untracked = git(root, ['ls-files', '--others', '--exclude-standard', '--', ...FINGERPRINT_PATHS]).split('\n').filter(Boolean);
  for (const f of untracked.sort()) {
    h.update(f);
    h.update(fs.readFileSync(path.join(root, f)));
  }
  return h.digest('hex').slice(0, 16);
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

function powershell(command) {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { encoding: 'utf8', timeout: 15000 });
  return (r.stdout || '').trim();
}

export function commandLine(pid) {
  if (!Number.isInteger(pid)) return '';
  if (IS_WIN) return powershell(`(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`);
  try {
    return fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').replace(/\0/g, ' ');
  } catch {
    const r = spawnSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' });
    return (r.stdout || '').trim();
  }
}

/** PIDs listening on the port (Windows only; elsewhere null = unknown). */
function listenerPids(port) {
  if (!IS_WIN) return null;
  const out = powershell(`Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique`);
  return out.split(/\s+/).filter(Boolean).map(Number);
}

function portInUse(port) {
  const probe = (host) =>
    new Promise((resolve) => {
      const s = net.connect({ host, port });
      s.setTimeout(800);
      s.once('connect', () => (s.destroy(), resolve(true)));
      s.once('timeout', () => (s.destroy(), resolve(false)));
      s.once('error', () => resolve(false));
    });
  return Promise.all([probe('127.0.0.1'), probe('::1')]).then((r) => r.some(Boolean));
}

async function httpGet(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
    return { status: res.status, body: await res.text() };
  } catch {
    return { status: 0, body: '' };
  }
}

async function waitFor(check, seconds) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    if (await check()) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

function killAndWait(pid) {
  try {
    process.kill(pid);
  } catch {
    /* already gone */
  }
  const end = Date.now() + 10000;
  const pause = new Int32Array(new SharedArrayBuffer(4));
  while (isAlive(pid) && Date.now() < end) Atomics.wait(pause, 0, 0, 200);
}

const statePath = (mainRoot, slug) => path.join(mainRoot, '.claude', 'work', 'run', `${slug}.json`);
const logPath = (mainRoot, slug, name) => path.join(mainRoot, '.claude', 'work', 'run', `${slug}-${name}.log`);

function readState(mainRoot, slug) {
  try {
    return JSON.parse(fs.readFileSync(statePath(mainRoot, slug), 'utf8'));
  } catch {
    return null;
  }
}

function run(label, cmd, args, { cwd, env, log, shell = false }) {
  const fd = fs.openSync(log, 'a');
  fs.writeSync(fd, `\n--- ${new Date().toISOString()} ${label}\n`);
  const r = spawnSync(cmd, args, { cwd, env, stdio: ['ignore', fd, fd], shell, windowsHide: true, timeout: 10 * 60 * 1000 });
  fs.closeSync(fd);
  if (r.status !== 0) throw new StackError(`${label} failed (exit ${r.status ?? r.signal}); see ${log}`);
}

function requireModules(root) {
  for (const [ws, entry] of [['server', 'node_modules/prisma/build/index.js'], ['client', 'node_modules/vite/bin/vite.js']]) {
    if (!fs.existsSync(path.join(root, ws, entry))) {
      throw new StackError(`${ws}/node_modules is missing in this checkout; run \`npm ci\` in ${path.join(root, ws)} first`);
    }
  }
}

// ---------- commands ----------

function prismaEnv(mainRoot, dbFile) {
  const env = { ...process.env };
  for (const k of CONTROLLED_KEYS) delete env[k];
  env.DATABASE_URL = sqliteUrl(dbFile);
  env.NODE_ENV = 'development';
  return env;
}

function migrateStatusClean(root, env, log) {
  const prisma = path.join(root, 'server', 'node_modules', 'prisma', 'build', 'index.js');
  const fd = fs.openSync(log, 'a');
  const r = spawnSync(process.execPath, [prisma, 'migrate', 'status'], { cwd: path.join(root, 'server'), env, stdio: ['ignore', fd, fd], windowsHide: true, timeout: 120000 });
  fs.closeSync(fd);
  return r.status === 0;
}

function dbInit(mainRoot, co, { reset = false } = {}) {
  requireModules(co.root);
  const file = agentDbPath(mainRoot, co.slug);
  const log = logPath(mainRoot, co.slug, 'db');
  if (reset) {
    const st = readState(mainRoot, co.slug);
    if (st && Object.values(st.processes || {}).some((p) => isAlive(p.pid))) throw new StackError('stop the stack before db-reset');
    for (const f of [file, `${file}-journal`]) fs.rmSync(f, { force: true });
  } else if (fs.existsSync(file)) {
    console.log(`agent DB already exists: ${file} (db-reset recreates it; the guard asks first)`);
    return file;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Built under a temporary name and renamed only after migrate and seed both succeed, so a failure never leaves a
  // half-built DB that a later start would take for a ready one.
  const tmp = `${file}.tmp-${process.pid}`;
  const env = prismaEnv(mainRoot, tmp);
  const server = path.join(co.root, 'server');
  try {
    ensurePrismaClient(co.root, env, log);
    run('prisma migrate deploy (agent DB)', process.execPath, [path.join(server, 'node_modules', 'prisma', 'build', 'index.js'), 'migrate', 'deploy'], { cwd: server, env, log });
    run('seed demo accounts (agent DB)', process.execPath, ['src/seed.js'], { cwd: server, env, log });
    fs.renameSync(tmp, file);
  } finally {
    for (const f of [tmp, `${tmp}-journal`]) fs.rmSync(f, { force: true });
  }
  console.log(`agent DB ready: ${file} (migrated and seeded with @example.com demo accounts)`);
  return file;
}

// npm 11 can skip install scripts, leaving @prisma/client as a stub; a generated client has its schema copied in.
function ensurePrismaClient(root, env, log) {
  const server = path.join(root, 'server');
  if (fs.existsSync(path.join(server, 'node_modules', '.prisma', 'client', 'schema.prisma'))) return;
  run('prisma generate', process.execPath, [path.join(server, 'node_modules', 'prisma', 'build', 'index.js'), 'generate'], { cwd: server, env, log });
}

async function start(mainRoot, co, opts) {
  requireModules(co.root);
  const existing = readState(mainRoot, co.slug);
  if (existing && Object.entries(existing.processes || {}).some(([, p]) => isAlive(p.pid) && isOurProcess(commandLine(p.pid), p.script))) {
    throw new StackError(`a stack for "${co.slug}" is already running; use status, or stop it first`);
  }
  for (const port of [opts.apiPort, opts.webPort]) {
    if (await portInUse(port)) {
      const owners = listenerPids(port);
      throw new StackError(`port ${port} is already in use${owners?.length ? ` by pid ${owners.join(', ')}` : ''}, (not by a stack of this checkout); stop that process or choose another port`);
    }
  }

  const fileEnv = readDotenv(mainRoot, 'server');
  if (!Object.keys(fileEnv).length) throw new StackError('the main checkout has no server/.env (see server/.env.example)');
  const dbFile = opts.realDb ? realDbPath(fileEnv, mainRoot) : agentDbPath(mainRoot, co.slug);
  if (opts.realDb && !fs.existsSync(dbFile)) throw new StackError('--real-db: the database file in server/.env does not exist');
  if (!opts.realDb && !fs.existsSync(dbFile)) dbInit(mainRoot, co);

  const server = path.join(co.root, 'server');
  const client = path.join(co.root, 'client');
  const dbLog = logPath(mainRoot, co.slug, 'db');
  ensurePrismaClient(co.root, prismaEnv(mainRoot, dbFile), dbLog);
  if (!migrateStatusClean(co.root, prismaEnv(mainRoot, dbFile), dbLog)) {
    throw new StackError(
      opts.realDb
        ? 'this checkout has migrations your real database lacks; applying them is your decision (.claude/rules/prisma.md). Not started.'
        : `the agent DB is behind this checkout's migrations; run db-reset (the guard asks) to recreate it. See ${dbLog}`
    );
  }

  const webOrigin = `http://localhost:${opts.webPort}`;
  const serverEnv = buildServerEnv({ baseEnv: process.env, fileEnv, databaseUrl: sqliteUrl(dbFile), apiPort: opts.apiPort, webOrigin });
  const clientEnv = buildClientEnv({ baseEnv: process.env, fileEnv: readDotenv(mainRoot, 'client'), apiPort: opts.apiPort });
  const fp = fingerprint(co.root);

  // npm is a .cmd shim on Windows, which Node runs only through a shell. The command is a fixed string.
  run('client build', 'npm run build', [], { cwd: client, env: clientEnv, log: logPath(mainRoot, co.slug, 'build'), shell: true });
  const expectedAsset = assetFromHtml(fs.readFileSync(path.join(client, 'dist', 'index.html'), 'utf8'));

  const apiScript = path.join(server, 'src', 'index.js');
  const webScript = path.join(client, 'node_modules', 'vite', 'bin', 'vite.js');
  const launch = (script, args, cwd, env, name) => {
    const fd = fs.openSync(logPath(mainRoot, co.slug, name), 'a');
    const child = spawn(process.execPath, [script, ...args], { cwd, env, detached: true, stdio: ['ignore', fd, fd], windowsHide: true });
    child.unref();
    fs.closeSync(fd);
    return child.pid;
  };
  const state = {
    slug: co.slug,
    checkout: co.root,
    branch: git(co.root, ['rev-parse', '--abbrev-ref', 'HEAD']),
    head: git(co.root, ['rev-parse', 'HEAD']),
    fingerprint: fp,
    database: opts.realDb ? 'real' : 'agent',
    databaseFile: dbFile,
    startedAt: new Date().toISOString(),
    apiUrl: `http://localhost:${opts.apiPort}/api`,
    webUrl: `${webOrigin}/`,
    expectedAsset,
    processes: {},
  };
  const save = () => fs.writeFileSync(statePath(mainRoot, co.slug), JSON.stringify(state, null, 2));
  state.processes.api = { pid: launch(apiScript, [], server, serverEnv, 'api'), port: opts.apiPort, script: apiScript };
  save();
  state.processes.web = {
    pid: launch(webScript, ['preview', '--port', String(opts.webPort), '--strictPort', '--host', 'localhost'], client, clientEnv, 'web'),
    port: opts.webPort,
    script: webScript,
  };
  save();

  const apiUp = await waitFor(async () => (await httpGet(`${state.apiUrl}/health`)).status === 200, 60);
  const webUp = await waitFor(async () => (await httpGet(state.webUrl)).status === 200, 60);
  if (!apiUp || !webUp) {
    console.log(stopRecorded(state, { isAlive, commandLine, kill: killAndWait }).join('\n'));
    fs.rmSync(statePath(mainRoot, co.slug), { force: true });
    throw new StackError(`${!apiUp ? 'API' : 'web app'} did not become healthy within 60 s; see ${logPath(mainRoot, co.slug, !apiUp ? 'api' : 'web')}`);
  }
  console.log(`server env: ${Object.keys(fileEnv).length} variables from the main server/.env (values not shown; email and push disabled)`);
  return status(mainRoot, co);
}

async function status(mainRoot, co) {
  const st = readState(mainRoot, co.slug);
  if (!st) {
    console.log(`no stack recorded for "${co.slug}"`);
    return false;
  }
  const checks = [];
  const add = (ok, what) => checks.push({ ok, what });
  for (const [name, p] of Object.entries(st.processes)) {
    const alive = isAlive(p.pid);
    add(alive && isOurProcess(commandLine(p.pid), p.script), `${name} pid ${p.pid} is running ${p.script}`);
    const owners = listenerPids(p.port);
    if (owners) add(owners.includes(p.pid), `${name} port ${p.port} is served by pid ${p.pid}${owners.length ? ` (listeners: ${owners.join(', ')})` : ' (no listener)'}`);
  }
  add((await httpGet(`${st.apiUrl}/health`)).status === 200, `API health ${st.apiUrl}/health returns 200`);
  const page = await httpGet(st.webUrl);
  const served = assetFromHtml(page.body);
  add(page.status === 200 && served === st.expectedAsset, `web app ${st.webUrl} serves ${st.expectedAsset} (got ${served || 'nothing'})`);
  let fresh = false;
  try {
    fresh = git(co.root, ['rev-parse', 'HEAD']) === st.head && fingerprint(co.root) === st.fingerprint;
  } catch {
    /* checkout gone */
  }
  add(fresh, 'code in the checkout is unchanged since start (otherwise stop and start again)');

  console.log(`stack "${st.slug}" · branch ${st.branch} · ${st.head.slice(0, 8)} · checkout ${st.checkout}`);
  console.log(`database: ${st.database === 'real' ? 'REAL local database' : 'agent DB'} ${st.databaseFile}`);
  console.log(`web: ${st.webUrl}   api: ${st.apiUrl}   expected bundle: ${st.expectedAsset}`);
  if (st.database === 'agent') console.log('sign-in: seeded demo accounts from server/src/seed.js (e.g. teacher@example.com)');
  for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.what}`);
  const ok = checks.every((c) => c.ok);
  console.log(ok ? 'STATUS: OK' : 'STATUS: NOT OK');
  return ok;
}

function stop(mainRoot, co) {
  const st = readState(mainRoot, co.slug);
  if (!st) {
    console.log(`no stack recorded for "${co.slug}"; nothing stopped`);
    return true;
  }
  console.log(stopRecorded(st, { isAlive, commandLine, kill: killAndWait }).join('\n'));
  fs.rmSync(statePath(mainRoot, co.slug), { force: true });
  return true;
}

async function main(argv) {
  const opts = parseArgs(argv);
  const mainRoot = mainRootFrom(path.dirname(fileURLToPath(import.meta.url)));
  const co = resolveCheckout(opts.checkout, mainRoot);
  fs.mkdirSync(path.dirname(statePath(mainRoot, co.slug)), { recursive: true });
  switch (opts.command) {
    case 'status':
      return status(mainRoot, co);
    case 'db-init':
      return !!dbInit(mainRoot, co);
    case 'db-reset':
      return !!dbInit(mainRoot, co, { reset: true });
    case 'start':
      return start(mainRoot, co, opts);
    case 'stop':
      return stop(mainRoot, co);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2))
    .then((ok) => process.exit(ok ? 0 : 1))
    .catch((e) => {
      console.error(`dev-stack: ${e instanceof StackError ? e.message : e.stack || e}`);
      process.exit(1);
    });
}

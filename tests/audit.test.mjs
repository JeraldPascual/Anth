import { afterEach, beforeEach, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { acquireLock, atomicJson, processAlive, processIdentity, processIdentityAlive, PROJECT_LOCK_RECOVERY_HINT, readJson } from '../lib/local.mjs';
import { git, stateDirectory, workingTree } from '../lib/project.mjs';
import { acceptRun, projectStatus, runManaged } from '../lib/run.mjs';

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let fixture;
beforeEach(() => {
  const base = mkdtempSync(join(tmpdir(), 'Anth audit ')), root = join(base, 'project with spaces');
  mkdirSync(root);
  git(root, ['init', '--initial-branch=main']);
  mkdirSync(join(base, 'empty-hooks'));
  git(root, ['config', 'core.hooksPath', join(base, 'empty-hooks')]);
  writeFileSync(join(root, 'src.cjs'), 'exports.value = 0;\n');
  writeFileSync(join(root, 'check.cjs'), "process.exit(require('./src.cjs').value===1?0:1);\n");
  const config = { version: 1, projectId: crypto.randomUUID(), checksApproved: true, signingRequired: false,
    protectedPaths: ['.anth-project.json', 'check.cjs'],
    checks: [{ id: 'value', command: process.execPath, args: ['check.cjs'], cwd: '.', timeoutMs: 20000, required: true }] };
  atomicJson(join(root, '.anth-project.json'), config);
  git(root, ['add', '.']);
  const commit = message => git(root, ['-c', 'user.name=Anth fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '--no-verify', '-m', message]);
  commit('Disposable audit baseline');
  const queue = join(base, 'tasks.json');
  atomicJson(queue, { version: 1, tasks: [{ id: 'fix', title: 'Fix value', acceptance: ['value equals 1'], paths: ['src.cjs'], checks: ['value'], dependsOn: [] }] });
  fixture = { base, root, queue, config, commit, children: [] };
});

function killOnly(pid) {
  if (processAlive(pid) === false) return;
  if (process.platform === 'win32') spawnSync(join(process.env.SystemRoot, 'System32/taskkill.exe'), ['/PID', String(pid), '/F'], { windowsHide: true, stdio: 'ignore' });
  else process.kill(pid, 'SIGKILL');
}
async function until(predicate, label, timeout = 12000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 40));
  }
  throw new Error(`Timed out: ${label}`);
}
afterEach(async () => {
  for (const pid of fixture.children) { killOnly(pid); await until(() => processAlive(pid) === false, 'fixture process cleanup'); }
  const path = relative(resolve(tmpdir()), resolve(fixture.base));
  if (!path || path.startsWith('..') || isAbsolute(path)) throw new Error('Unsafe cleanup path.');
  rmSync(fixture.base, { recursive: true, force: true });
});

const options = () => ({ project: fixture.root, tasks: fixture.queue, approve: true, allowDirty: true, branch: 'fix/audit', totalTimeoutMs: 60000 });
const stateFile = () => join(stateDirectory(fixture.root), 'run.json');
function fix() { writeFileSync(join(fixture.root, 'src.cjs'), 'exports.value = 1;\n'); }
async function healthy() { return runManaged(options(), async () => { fix(); return { status: 'responded' }; }); }

test('audit A: an unauthorized same-branch commit cannot become verified', async () => {
  const original = workingTree(fixture.root);
  const report = await runManaged(options(), async () => {
    fix(); git(fixture.root, ['add', 'src.cjs']); fixture.commit('Unauthorized agent commit');
    return { status: 'responded' };
  });
  expect(report.status).not.toBe('needs_review');
  expect(readJson(stateFile()).safetyBlock).toBe(true);
  expect(git(fixture.root, ['rev-parse', 'HEAD'])).not.toBe(original.commit);
  expect(() => acceptRun(fixture.root, true)).toThrow();
});

test('audit A: staged and index-only changes block completion without resetting user work', async () => {
  const before = workingTree(fixture.root);
  const report = await runManaged(options(), async () => {
    fix(); git(fixture.root, ['update-index', '--chmod=+x', 'src.cjs']);
    return { status: 'responded' };
  });
  expect(report.status).not.toBe('needs_review');
  expect(workingTree(fixture.root).indexHash).not.toBe(before.indexHash);
  expect(git(fixture.root, ['ls-files', '--stage', 'src.cjs'])).toContain('100755');
  expect(readFileSync(join(fixture.root, 'src.cjs'), 'utf8')).toContain('value = 1');
});

test('audit A: staging an allowed source edit still violates the approved Git baseline', async () => {
  const report = await runManaged(options(), async () => {
    fix(); git(fixture.root, ['add', 'src.cjs']); return { status: 'responded' };
  });
  expect(report.status).not.toBe('needs_review');
  expect(git(fixture.root, ['diff', '--cached', '--name-only'])).toBe('src.cjs');
  expect(() => acceptRun(fixture.root, true)).toThrow();
});

test('audit A: resume refuses a commit made before an agent interruption', async () => {
  await expect(runManaged(options(), async () => {
    fix(); git(fixture.root, ['add', 'src.cjs']); fixture.commit('Unauthorized interrupted commit');
    throw new Error('Interrupted after commit');
  })).rejects.toThrow('Interrupted after commit');
  const before = readFileSync(stateFile());
  await expect(runManaged({ project: fixture.root, resume: true }, async () => { throw new Error('Must not invoke'); })).rejects.toThrow('HEAD/index');
  expect(readFileSync(stateFile())).toEqual(before);
});

test('audit A: preserve preexisting staged work and invalidate later index drift', async () => {
  writeFileSync(join(fixture.root, 'notes.txt'), 'Preexisting staged work\n');
  git(fixture.root, ['add', 'notes.txt']);
  const staged = workingTree(fixture.root).indexHash;
  expect((await healthy()).status).toBe('needs_review');
  expect(workingTree(fixture.root).indexHash).toBe(staged);
  expect(acceptRun(fixture.root, true).humanAcceptance).toBe('accepted');
  git(fixture.root, ['reset', '--', 'notes.txt']);
  expect(projectStatus(fixture.root).status).toBe('stale');
  expect(projectStatus(fixture.root).humanAcceptance).toBe('stale');
  expect(() => acceptRun(fixture.root, true)).toThrow();
  expect(readFileSync(join(fixture.root, 'notes.txt'), 'utf8')).toContain('Preexisting');
});

test('audit A: a manual commit needs a new approved verification run, not inferred permission', async () => {
  await healthy();
  git(fixture.root, ['add', 'src.cjs']); fixture.commit('Owner fixture commit after execution');
  expect(projectStatus(fixture.root).status).toBe('stale');
  const queue = readJson(fixture.queue); queue.tasks[0].allowNoChange = true; atomicJson(fixture.queue, queue);
  const report = await runManaged(options(), async () => ({ status: 'responded' }));
  expect(report.status).toBe('needs_review');
  expect(report.humanAcceptance).toBe('pending');
});

for (const phase of ['task', 'final']) {
  test(`audit A: ${phase} checks cannot silently mutate the Git index`, async () => {
    const directory = stateDirectory(fixture.root); mkdirSync(directory, { recursive: true });
    const counter = join(directory, 'scope-check-count');
    writeFileSync(join(fixture.root, 'check.cjs'), `const fs=require('fs');const {spawnSync}=require('child_process');const p=${JSON.stringify(counter)};const n=fs.existsSync(p)?Number(fs.readFileSync(p,'utf8'))+1:1;fs.writeFileSync(p,String(n));if(n===${phase === 'task' ? 1 : 2})spawnSync('git',['update-index','--chmod=+x','src.cjs']);process.exit(require('./src.cjs').value===1?0:1);\n`);
    const report = await healthy();
    expect(report.status).not.toBe('needs_review');
    expect(() => acceptRun(fixture.root, true)).toThrow();
    expect(git(fixture.root, ['ls-files', '--stage', 'src.cjs'])).toContain('100755');
  });
}

test('audit B: missing persisted check results cannot be accepted', async () => {
  expect((await healthy()).status).toBe('needs_review');
  const state = readJson(stateFile());
  delete state.finalEvidence.results; state.tasks[0].evidence.results = [];
  atomicJson(stateFile(), state);
  const bytes = readFileSync(stateFile());
  expect(projectStatus(fixture.root).status).not.toBe('needs_review');
  expect(() => acceptRun(fixture.root, true)).toThrow();
  expect(readFileSync(stateFile())).toEqual(bytes);
});

test('audit B: incomplete, repeated, failed and revision-mismatched evidence stays stale', async () => {
  await healthy(); acceptRun(fixture.root, true);
  const original = readJson(stateFile());
  const mutations = [
    state => { delete state.tasks[0].evidence; },
    state => { state.finalEvidence.results = []; },
    state => { state.finalEvidence.results.push({ ...state.finalEvidence.results[0] }); },
    state => { state.tasks[0].evidence.results[0].id = 'unapproved'; },
    state => { state.finalEvidence.results[0].status = 'failed'; state.finalEvidence.results[0].exitCode = 1; },
    state => { state.tasks[0].evidence.results[0].exitCode = 1; },
    state => { state.tasks[0].evidence.results[0].required = false; },
    state => { state.finalEvidence.contractHash = '0'.repeat(64); },
    state => { state.finalEvidence.fingerprint = '0'.repeat(64); },
    state => { state.tasks[0].evidence.fingerprint = '0'.repeat(64); },
  ];
  for (const mutate of mutations) {
    const state = structuredClone(original); mutate(state); atomicJson(stateFile(), state);
    const bytes = readFileSync(stateFile());
    expect(projectStatus(fixture.root).status).toBe('stale');
    expect(projectStatus(fixture.root).humanAcceptance).toBe('stale');
    expect(() => acceptRun(fixture.root, true)).toThrow();
    expect(readFileSync(stateFile())).toEqual(bytes);
  }
});

test('audit B: explicit resume preserves invalid bytes and rechecks without a model call', async () => {
  await healthy(); acceptRun(fixture.root, true);
  const state = readJson(stateFile()); delete state.finalEvidence.results; state.tasks[0].evidence.results = [];
  atomicJson(stateFile(), state); const bytes = readFileSync(stateFile());
  const report = await runManaged({ project: fixture.root, resume: true }, async () => { throw new Error('Must not invoke'); });
  expect(report.status).toBe('needs_review'); expect(report.humanAcceptance).toBe('pending');
  const archive = readdirSync(stateDirectory(fixture.root)).find(name => name.startsWith('run-evidence-invalid-'));
  expect(readFileSync(join(stateDirectory(fixture.root), archive))).toEqual(bytes);
  expect(readJson(stateFile()).finalEvidence.results[0].exitCode).toBe(0);
});

test('audit A/B: legacy snapshots are readable but cannot silently assume an index baseline', async () => {
  await healthy();
  const state = readJson(stateFile()); delete state.baseline.indexHash; delete state.checkpoint.indexHash;
  atomicJson(stateFile(), state); const bytes = readFileSync(stateFile());
  expect(projectStatus(fixture.root).status).toBe('stale');
  expect(() => acceptRun(fixture.root, true)).toThrow();
  await expect(runManaged({ project: fixture.root, resume: true }, async () => ({ status: 'responded' }))).rejects.toThrow('legacy index');
  expect(readFileSync(stateFile())).toEqual(bytes);
});

async function crashVerifier(phase) {
  const directory = stateDirectory(fixture.root); mkdirSync(directory, { recursive: true });
  const marker = join(directory, 'verifier-pid.json'), counter = join(directory, 'check-count');
  const hangAt = phase === 'final' ? 2 : 1;
  writeFileSync(join(fixture.root, 'check.cjs'), `const fs=require('fs');const counter=${JSON.stringify(counter)};const n=fs.existsSync(counter)?Number(fs.readFileSync(counter,'utf8'))+1:1;fs.writeFileSync(counter,String(n));if(n===${hangAt}){const tmp=${JSON.stringify(marker + '.tmp')};fs.writeFileSync(tmp,JSON.stringify({pid:process.pid}));fs.renameSync(tmp,${JSON.stringify(marker)});setInterval(()=>{},1000);}else process.exit(require('./src.cjs').value===1?0:1);\n`);
  if (phase === 'resume') await expect(runManaged(options(), async () => { fix(); throw new Error('Interrupted before checks'); })).rejects.toThrow();
  const driver = join(fixture.base, 'controller.mjs');
  const runModule = pathToFileURL(join(repository, 'lib/run.mjs')).href;
  writeFileSync(driver, `import {writeFileSync} from 'node:fs';import {runManaged} from ${JSON.stringify(runModule)};await runManaged(${JSON.stringify(phase === 'resume' ? { project: fixture.root, resume: true } : options())},async()=>{writeFileSync(${JSON.stringify(join(fixture.root, 'src.cjs'))},'exports.value = 1;\\n');return {status:'responded'};});\n`);
  const child = phase === 'standalone'
    ? spawn(process.execPath, [join(repository, 'anth.mjs'), 'verify', '--project', fixture.root], { windowsHide: true, stdio: 'ignore' })
    : spawn(process.execPath, [driver], { windowsHide: true, stdio: 'ignore' });
  fixture.children.push(child.pid);
  await until(() => existsSync(marker), 'verifier starts');
  const verifier = readJson(marker).pid; fixture.children.push(verifier);
  await new Promise(resolve => setTimeout(resolve, 400));
  killOnly(child.pid);
  await until(() => processAlive(child.pid) === false, 'controller terminated');
  return { verifier, directory };
}

test('audit C: controller death during verification reports interruption and blocks a second writer', async () => {
  const { verifier, directory } = await crashVerifier('initial');
  const before = readFileSync(stateFile()), lock = readFileSync(join(directory, 'run.lock'));
  expect(projectStatus(fixture.root).status).toBe('interrupted');
  expect(readJson(stateFile()).childPid).toBe(verifier);
  if (processAlive(verifier)) {
    await expect(runManaged({ project: fixture.root, resume: true, clearStaleLock: true }, async () => { throw new Error('Must not invoke'); })).rejects.toThrow();
    expect(readFileSync(stateFile())).toEqual(before);
    expect(readFileSync(join(directory, 'run.lock'))).toEqual(lock);
  }
  killOnly(verifier); await until(() => processAlive(verifier) === false, 'verifier cleanup before resume');
  const recovered = await runManaged({ project: fixture.root, resume: true, clearStaleLock: true }, async () => { throw new Error('Must not invoke'); });
  expect(recovered.status).toBe('needs_review');
});

for (const phase of ['final', 'resume', 'standalone']) {
  test(`audit C: abrupt ${phase} verification termination retains process identity and recovers`, async () => {
    const { verifier, directory } = await crashVerifier(phase);
    expect(projectStatus(fixture.root).status).toBe('interrupted');
    expect(readJson(join(directory, 'verification-process.json')).child.pid).toBe(verifier);
    if (phase !== 'standalone') expect(readJson(stateFile()).childPid).toBe(verifier);
    killOnly(verifier); await until(() => processAlive(verifier) === false, 'verifier cleanup before recovery');
    if (phase === 'standalone') {
      fix();
      const result = spawnSync(process.execPath, [join(repository, 'anth.mjs'), 'verify', '--project', fixture.root, '--clear-stale-lock'], { encoding: 'utf8', windowsHide: true, timeout: 15000 });
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout).status).toBe('passed');
    } else {
      const result = await runManaged({ project: fixture.root, resume: true, clearStaleLock: true }, async () => { throw new Error('Must not invoke'); });
      expect(result.status).toBe('needs_review');
    }
  });
}

test('audit C: a live or uncertain recorded verifier blocks every writer before lock reclamation', async () => {
  await healthy();
  const child = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore', windowsHide: true });
  fixture.children.push(child.pid);
  const directory = stateDirectory(fixture.root);
  atomicJson(join(directory, 'verification-process.json'), { version: 1, controller: { pid: 2147483647, startToken: null }, child: processIdentity(child.pid), checkId: 'value' });
  atomicJson(join(directory, 'run.lock'), { version: 1, pid: 2147483647, token: 'fixture-stale-owner' });
  const state = readFileSync(stateFile()), lock = readFileSync(join(directory, 'run.lock'));
  for (const args of [{ project: fixture.root, resume: true, clearStaleLock: true }, { ...options(), clearStaleLock: true }]) {
    await expect(runManaged(args, async () => { throw new Error('Must not invoke'); })).rejects.toThrow('verifier process');
  }
  expect(() => acceptRun(fixture.root, true)).toThrow('verifier process');
  const result = spawnSync(process.execPath, [join(repository, 'anth.mjs'), 'verify', '--project', fixture.root, '--clear-stale-lock'], { encoding: 'utf8', windowsHide: true, timeout: 10000 });
  expect(result.status).toBe(1); expect(result.stderr).toContain('verifier process');
  expect(readFileSync(stateFile())).toEqual(state); expect(readFileSync(join(directory, 'run.lock'))).toEqual(lock);
  expect(processAlive(child.pid)).toBe(true);
});

test('audit C: process identities never confirm a reused or unknown PID as the original owner', () => {
  const identity = processIdentity();
  expect(processIdentityAlive(identity)).toBe(true);
  expect(processIdentityAlive({ pid: process.pid, startToken: null })).toBeNull();
  expect(processIdentityAlive({ ...identity, instanceToken: 'different', startToken: 'wrong-start' })).not.toBe(true);
  expect(processIdentityAlive({ pid: 2147483647, startToken: null })).toBe(false);
});

test('audit C: cancellation during a native verifier clears confirmed child ownership', async () => {
  const directory = stateDirectory(fixture.root); mkdirSync(directory, { recursive: true });
  const marker = join(directory, 'canceled-verifier.json');
  writeFileSync(join(fixture.root, 'check.cjs'), `require('fs').writeFileSync(${JSON.stringify(marker)},JSON.stringify({pid:process.pid}));setInterval(()=>{},1000);\n`);
  const cancellation = new AbortController();
  const running = runManaged({ ...options(), signal: cancellation.signal }, async () => { fix(); return { status: 'responded' }; });
  running.catch(() => {});
  try {
    await until(() => existsSync(marker) && readJson(stateFile()).childPid === readJson(marker).pid, 'persisted verifier before cancellation');
    const pid = readJson(marker).pid; fixture.children.push(pid);
    cancellation.abort();
    const report = await running;
    expect(report.status).toBe('canceled');
    expect(readJson(stateFile()).childPid).toBeNull();
    expect(readJson(join(directory, 'verification-process.json')).child).toBeNull();
    await until(() => processAlive(pid) === false, 'canceled verifier exits');
    expect(existsSync(join(directory, 'run.lock'))).toBe(false);
  } finally { cancellation.abort(); await running.catch(() => {}); }
});

test('audit C: an existing lock error names the owner and the recovery command', () => {
  const directory = stateDirectory(fixture.root); mkdirSync(directory, { recursive: true });
  atomicJson(join(directory, 'run.lock'), { version: 1, pid: 4242, token: 'fixture-owner', startedAt: '2026-12-28T00:00:00.000Z' });
  expect(() => acquireLock(join(directory, 'run.lock'), false, PROJECT_LOCK_RECOVERY_HINT)).toThrow('owner PID 4242, started 2026-12-28T00:00:00.000Z');
  expect(() => acquireLock(join(directory, 'run.lock'), false, PROJECT_LOCK_RECOVERY_HINT)).toThrow('anth verify --project <dir> --clear-stale-lock');
  expect(() => acquireLock(join(directory, 'run.lock'), false, PROJECT_LOCK_RECOVERY_HINT)).toThrow('anth resume --project <dir> --clear-stale-lock');
});

test('audit C: the default lock recovery hint is the repair command for the personal lock', () => {
  const directory = stateDirectory(fixture.root); mkdirSync(directory, { recursive: true });
  atomicJson(join(directory, 'lock'), { version: 1, pid: 4243, token: 'fixture-owner', startedAt: '2026-12-28T00:00:00.000Z' });
  expect(() => acquireLock(join(directory, 'lock'))).toThrow('owner PID 4243, started 2026-12-28T00:00:00.000Z');
  expect(() => acquireLock(join(directory, 'lock'))).toThrow('anth repair --clear-stale-lock');
  expect(() => acquireLock(join(directory, 'lock'))).not.toThrow('anth verify');
});

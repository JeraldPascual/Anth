import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { isAbsolute, join, posix, resolve } from 'node:path';
import { atomicJson, hash, hashFile, inspect, plainPath, processIdentity, processIdentityAlive, readJson } from './local.mjs';
import { redact, runProcess } from './process.mjs';

export const configName = '.anth-project.json';
export const AUTO_PROTECTED = /(^|\/)(tests?|__tests__)\/|\.(test|spec)\.|(^|\/)\.env\.example$/;
const BRANCH_PATTERN = /^(fix|feature|feat)\/[a-zA-Z0-9/_-]+$/;

export function isValidBranchName(branch) {
  return typeof branch === 'string' && BRANCH_PATTERN.test(branch) && !branch.includes('..') && !branch.endsWith('/');
}

const normalizePath = value => process.platform === 'win32' ? value.toLowerCase() : value;

export function pathMatchesAllowed(candidate, allowed) {
  const path = normalizePath(candidate);
  const target = normalizePath(allowed);
  return target.endsWith('/') ? path.startsWith(target) : path === target;
}

export function pathMatchesProtected(candidate, guarded) {
  const path = normalizePath(candidate);
  const target = normalizePath(guarded);
  if (target.endsWith('/')) return path.startsWith(target);
  return path === target || path.startsWith(`${target}/`);
}

export function pathsOverlap(declared, guarded) {
  const a = normalizePath(declared);
  const b = normalizePath(guarded);
  if (a === b) return true;
  const aDir = a.endsWith('/') ? a : `${a}/`;
  const bDir = b.endsWith('/') ? b : `${b}/`;
  return b.startsWith(aDir) || a.startsWith(bDir);
}

export function git(root, args) {
  const result = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) throw new Error(`Git command failed: ${args[0]}. Check repository state.`);
  return result.stdout.trim();
}

export function safeRelative(value, allowDot = false) {
  if (allowDot && value === '.') return;
  if (typeof value !== 'string' || !value || isAbsolute(value) || value.includes('\\')
    || value.includes(':') || value.split('/').some(part => !part || part === '.' || part === '..')
    || /(^|\/)(\.git|\.env(?:\..*)?|\.ssh|auth\.json|credentials(?:\.json)?)(\/|$)/i.test(value)) {
    throw new Error(`Unsafe project-relative path: ${value}`);
  }
}

export function projectRoot(directory) {
  plainPath(directory);
  return realpathSync.native(resolve(directory));
}

export function loadProject(directory) {
  const root = projectRoot(directory);
  const path = join(root, configName);
  plainPath(path);
  const config = readJson(path);
  if (config.version !== 1 || typeof config.projectId !== 'string' || !config.projectId
    || typeof config.checksApproved !== 'boolean' || ![null, true, false].includes(config.signingRequired) || !Array.isArray(config.checks)
    || !Array.isArray(config.protectedPaths)) throw new Error('Invalid project configuration.');
  const ids = new Set();
  for (const check of config.checks) {
    if (!check || !/^[a-z0-9_-]+$/i.test(check.id) || ids.has(check.id)
      || typeof check.command !== 'string' || !check.command || !Array.isArray(check.args)
      || check.args.some(argument => typeof argument !== 'string')
      || !Number.isInteger(check.timeoutMs) || check.timeoutMs < 1 || check.timeoutMs > 3_600_000
      || typeof check.required !== 'boolean') throw new Error('Invalid verification command contract.');
    safeRelative(check.cwd, true);
    const cwd = resolve(root, check.cwd);
    plainPath(cwd);
    if (!inspect(cwd)?.isDirectory()) throw new Error('Verification working directory does not exist.');
    ids.add(check.id);
  }
  for (const path of config.protectedPaths) safeRelative(path);
  return { root, config, contractHash: hash(readFileSync(path)) };
}

export const LARGE_REPO_WARN_THRESHOLD = 10_000;

export function countWorkingTreeFiles(root) {
  const result = spawnSync('git', ['-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    encoding: 'buffer',
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  });
  if (result.status !== 0 || !result.stdout) return null;
  let count = 0;
  let hasBytes = false;
  for (let i = 0; i < result.stdout.length; i++) {
    if (result.stdout[i] === 0) {
      if (hasBytes) { count++; hasBytes = false; }
    } else {
      hasBytes = true;
    }
  }
  if (hasBytes) count++;
  return count;
}

export function largeRepoWarning(root, threshold = LARGE_REPO_WARN_THRESHOLD) {
  const count = countWorkingTreeFiles(root);
  if (count === null || count <= threshold) return { count, warning: null };
  return {
    count,
    warning: `Large repository detected (${count.toLocaleString('en-US')} files > ${threshold.toLocaleString('en-US')} threshold); Anth hashes every tracked/untracked file during fingerprinting, which may be slow.`,
  };
}

export function initialize(directory, dryRun, approveChecks = false, { largeRepoThreshold = LARGE_REPO_WARN_THRESHOLD } = {}) {
  const root = projectRoot(git(projectRoot(directory), ['rev-parse', '--show-toplevel']));
  const path = join(root, configName);
  plainPath(path);
  if (existsSync(path)) {
    const project = loadProject(root);
    if (approveChecks && !dryRun) atomicJson(path, { ...project.config, checksApproved: true });
    console.log(approveChecks ? dryRun ? 'Dry run: would approve existing checks; no files changed.' : 'Existing command contract approved; other fields preserved.' : 'Project configuration already exists; preserved.');
    return;
  }
  let checks = [];
  const lockfiles = [
    { file: 'bun.lock', runner: 'bun' },
    { file: 'bun.lockb', runner: 'bun' },
    { file: 'pnpm-lock.yaml', runner: 'pnpm' },
    { file: 'yarn.lock', runner: 'yarn' },
    { file: 'package-lock.json', runner: 'npm' },
  ];
  const detectedLockfiles = lockfiles.filter(({ file }) => existsSync(join(root, file)));
  const runner = detectedLockfiles[0]?.runner ?? 'bun';
  const packagePath = join(root, 'package.json');
  if (existsSync(packagePath)) {
    const packageJson = readJson(packagePath);
    for (const name of ['test', 'lint', 'typecheck', 'build']) {
      if (typeof packageJson.scripts?.[name] === 'string') {
        checks.push({ id: name, command: runner, args: ['run', name], cwd: '.', timeoutMs: 120_000, required: true });
      }
    }
  }
  if (checks.length === 0 && readdirSync(root).some(name => /\.(test|spec)\.[cm]?js$/.test(name))) {
    checks = [{ id: 'test', command: 'bun', args: ['test'], cwd: '.', timeoutMs: 120_000, required: true }];
  }
  const config = {
    version: 1, projectId: crypto.randomUUID(), checksApproved: approveChecks, signingRequired: null,
    protectedPaths: [configName, ...(['package.json', ...detectedLockfiles.map(({ file }) => file)].filter(name => existsSync(join(root, name))))],
    checks,
  };
  const { count, warning } = largeRepoWarning(root, largeRepoThreshold);
  const output = {
    create: configName,
    proposedChecks: checks,
    checksApproved: approveChecks,
    ...(warning ? { trackedFiles: count, warnings: [warning] } : {}),
  };
  console.log(JSON.stringify(output, null, 2));
  if (!dryRun) atomicJson(path, config);
}

export function workingTree(root) {
  const branch = git(root, ['symbolic-ref', '--short', 'HEAD']);
  const head = spawnSync('git', ['-C', root, 'rev-parse', '--verify', 'HEAD'], { encoding: 'utf8', windowsHide: true });
  const commit = head.status === 0 ? head.stdout.trim() : null;
  const result = spawnSync('git', ['-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error('Cannot enumerate the working tree.');
  const paths = [...new Set(result.stdout.split('\0').filter(Boolean))].sort();
  const files = Object.create(null);
  const verifiedDirs = new Set();
  plainPath(root, verifiedDirs);
  for (const path of paths) {
    // Fingerprinting a tracked template does not authorize tasks to edit it.
    const trackedExample = /(^|\/)\.env\.example$/.test(path)
      && git(root, ['ls-files', '--cached', '-z', '--', path]).split('\0').includes(path);
    safeRelative(trackedExample ? posix.dirname(path) : path, trackedExample);
    const fullPath = join(root, path);
    plainPath(fullPath, verifiedDirs);
    const item = inspect(fullPath);
    if (item && !item.isFile()) throw new Error(`Unsupported working-tree entry: ${path}`);
    files[path] = item ? hashFile(fullPath, item.size) : null;
  }
  const indexHash = hash(git(root, ['ls-files', '--stage', '-v', '-z']));
  return { branch, commit, indexHash, files, fingerprint: hash(JSON.stringify({ branch, commit, indexHash, files })) };
}

export function gitStateMatches(expected, actual) {
  return typeof expected.indexHash === 'string' && expected.commit === actual.commit && expected.indexHash === actual.indexHash;
}

export function evidenceValid(project, evidence, checkIds, fingerprint) {
  const expected = [...new Set(checkIds)];
  if (!evidence || evidence.status !== 'passed' || evidence.contractHash !== project.contractHash
    || evidence.sourceChangedDuringChecks !== false || !/^[a-f0-9]{64}$/.test(evidence.fingerprint ?? '')
    || (fingerprint && evidence.fingerprint !== fingerprint) || !Number.isFinite(Date.parse(evidence.finishedAt))
    || !Array.isArray(evidence.results) || evidence.results.length !== expected.length) return false;
  const seen = new Set();
  return expected.length > 0 && evidence.results.every(result => {
    const check = project.config.checks.find(check => check.id === result?.id);
    if (!check || !expected.includes(result.id) || seen.has(result.id) || result.required !== check.required) return false;
    seen.add(result.id);
    if (!['passed', 'failed', 'error', 'timeout', 'canceled', 'not_run'].includes(result.status)) return false;
    if (result.status === 'passed' && result.exitCode !== 0) return false;
    if (result.status === 'failed' && (!Number.isInteger(result.exitCode) || result.exitCode === 0)) return false;
    if (check.required && (result.status !== 'passed' || result.exitCode !== 0)) return false;
    return true;
  }) && expected.some(id => project.config.checks.find(check => check.id === id)?.required);
}

export function stateDirectory(root) {
  const gitDirectory = git(root, ['rev-parse', '--absolute-git-dir']);
  const directory = join(gitDirectory, 'anth');
  plainPath(directory);
  return directory;
}

export function verificationProcess(directory) {
  const path = join(directory, 'verification-process.json'); plainPath(path);
  if (!existsSync(path)) return null;
  const record = readJson(path);
  if (record.version !== 1 || !record.controller || (record.child !== null && (!record.child || !Number.isInteger(record.child.pid)))) {
    throw new Error('Invalid verifier process record; preserve and reconcile it.');
  }
  return record;
}

export function assertNoOwnedProcess(directory) {
  const record = verificationProcess(directory);
  if (record?.cleanupUnconfirmed) throw new Error('Verifier cleanup is unconfirmed; preserve the record and reconcile it before another writer.');
  if (record?.child && processIdentityAlive(record.child) !== false) throw new Error('Previous verifier process is alive or unknown; inspect and clean up before another writer.');
  const path = join(directory, 'run.json');
  if (existsSync(path)) {
    const state = readJson(path);
    if (state.childPid && processIdentityAlive(state.childProcess ?? { pid: state.childPid }) !== false) throw new Error('Previous agent may still be alive; refusing a second writer.');
  }
}

export function changedPaths(before, after) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(path => before[path] !== after[path]);
}

export async function verify(project, checkIds, { timeoutMs = 300_000, signal, onStart = () => {}, onSpawn, onComplete, expectedFingerprint } = {}) {
  if (project.config.checksApproved !== true) throw new Error('Review commands and set checksApproved to true before execution.');
  const checks = checkIds.map(id => {
    const check = project.config.checks.find(check => check.id === id);
    if (!check) throw new Error(`Unknown check: ${id}`);
    return check;
  });
  if (checks.length === 0) throw new Error('No verification commands selected.');
  if (!checks.some(check => check.required)) throw new Error('At least one required check is needed for a passing verification.');
  const directory = stateDirectory(project.root);
  assertNoOwnedProcess(directory);
  const before = workingTree(project.root);
  if (expectedFingerprint && before.fingerprint !== expectedFingerprint) throw new Error('Working tree changed outside the recorded checkpoint before verification.');
  const results = [];
  let cleanupUnconfirmed = false;
  const deadline = Date.now() + timeoutMs;
  for (const check of checks) {
    if (cleanupUnconfirmed || signal?.aborted || Date.now() >= deadline) {
      results.push({ id: check.id, required: check.required, status: 'not_run' });
      continue;
    }
    onStart(check.id);
    const checkTimeoutMs = Math.min(check.timeoutMs, deadline - Date.now());
    if (signal?.aborted || checkTimeoutMs <= 0) {
      onComplete?.({ cleanupError: null });
      results.push({ id: check.id, required: check.required, status: 'not_run' });
      continue;
    }
    const observed = await runProcess(check.command, check.args, {
      cwd: resolve(project.root, check.cwd), timeoutMs: checkTimeoutMs, signal,
      onSpawn: pid => {
        const child = processIdentity(pid);
        atomicJson(join(directory, 'verification-process.json'), { version: 1, controller: processIdentity(), child, checkId: check.id });
        onSpawn?.(pid, child);
      },
    });
    cleanupUnconfirmed = !!observed.cleanupError;
    if (!observed.cleanupError) atomicJson(join(directory, 'verification-process.json'), { version: 1, controller: processIdentity(), child: null, checkId: check.id, finishedAt: new Date().toISOString() });
    else atomicJson(join(directory, 'verification-process.json'), { ...verificationProcess(directory), cleanupUnconfirmed: true });
    onComplete?.(observed);
    const status = observed.canceled ? 'canceled' : observed.timedOut ? 'timeout'
      : observed.error || observed.cleanupError ? 'error' : observed.code === 0 ? 'passed' : 'failed';
    results.push({
      id: check.id, required: check.required, status, exitCode: observed.code, durationMs: observed.durationMs,
      output: redact((observed.stdout + '\n' + observed.stderr).slice(-4000)),
      cleanupError: observed.cleanupError,
    });
  }
  const after = workingTree(project.root);
  const unchanged = before.fingerprint === after.fingerprint;
  return {
    status: unchanged && results.every(check => !check.required || check.status === 'passed') ? 'passed' : 'failed',
    contractHash: project.contractHash, fingerprint: after.fingerprint, sourceChangedDuringChecks: !unchanged,
    results, finishedAt: new Date().toISOString(),
  };
}

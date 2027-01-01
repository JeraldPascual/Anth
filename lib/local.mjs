import { closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const STREAM_HASH_THRESHOLD = 4 * 1024 * 1024;
const HASH_CHUNK_BYTES = 256 * 1024;

export const hash = bytes => createHash('sha256').update(bytes).digest('hex');

export function hashFile(path, size = null) {
  const bytesSize = size ?? inspect(path)?.size ?? 0;
  if (bytesSize <= STREAM_HASH_THRESHOLD) return hash(readFileSync(path));
  const hasher = createHash('sha256');
  const buffer = Buffer.allocUnsafe(HASH_CHUNK_BYTES);
  const descriptor = openSync(path, 'r');
  try {
    let bytesRead;
    while ((bytesRead = readSync(descriptor, buffer, 0, buffer.length, null)) > 0) {
      hasher.update(bytesRead === buffer.length ? buffer : buffer.subarray(0, bytesRead));
    }
  } finally {
    closeSync(descriptor);
  }
  return hasher.digest('hex');
}

export function inspect(path) {
  try { return lstatSync(path); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

export function plainPath(path, verifiedDirs = null) {
  let current = resolve(path);
  const checkedDirs = verifiedDirs ? [] : null;
  while (true) {
    if (verifiedDirs?.has(current)) break;
    const item = inspect(current);
    if (item?.isSymbolicLink()) throw new Error(`Linked path refused: ${current}`);
    if (checkedDirs && item?.isDirectory()) checkedDirs.push(current);
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  if (checkedDirs) for (const dir of checkedDirs) verifiedDirs.add(dir);
}

export function readJson(path) {
  try { return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')); }
  catch { throw new Error(`Invalid or unreadable JSON: ${path}. Preserve it before recovery.`); }
}

export function atomicJson(path, value) {
  plainPath(path);
  mkdirSync(dirname(path), { recursive: true });
  const pending = `${path}.${randomUUID()}.pending`;
  const descriptor = openSync(pending, 'wx');
  try {
    writeFileSync(descriptor, JSON.stringify(value, null, 2) + '\n');
    fsyncSync(descriptor);
  } finally { closeSync(descriptor); }
  renameSync(pending, path);
}

export function processAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  try { process.kill(pid, 0); return true; }
  catch (error) { return error.code === 'ESRCH' ? false : null; }
}

let ownIdentity;
function processStartToken(pid) {
  if (process.platform === 'win32') {
    const shell = join(process.env.SystemRoot ?? 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
    const result = spawnSync(shell, ['-NoProfile', '-NonInteractive', '-Command', `[System.Diagnostics.Process]::GetProcessById(${pid}).StartTime.ToUniversalTime().Ticks`], { encoding: 'utf8', timeout: 5000, windowsHide: true });
    if (result.status === 0 && /^\d+$/.test(result.stdout.trim())) return result.stdout.trim();
  } else if (process.platform === 'linux') {
    try { const stat = readFileSync(`/proc/${pid}/stat`, 'utf8'); return stat.slice(stat.lastIndexOf(')') + 2).split(/\s+/)[19]; } catch {}
  }
  return null;
}

export function processIdentity(pid = process.pid) {
  if (pid === process.pid) return ownIdentity ??= { pid, startToken: processStartToken(pid), instanceToken: randomUUID() };
  // Child PIDs are conservative: a live reused/unknown PID always blocks recovery.
  return { pid, startToken: null, observedAt: new Date().toISOString() };
}

export function processIdentityAlive(identity) {
  if (!identity || !Number.isInteger(identity.pid) || identity.pid <= 0) return null;
  const alive = processAlive(identity.pid);
  if (alive !== true) return alive;
  if (identity.pid === process.pid && identity.instanceToken && identity.instanceToken === processIdentity().instanceToken) return true;
  if (!identity.startToken) return null;
  const observed = processStartToken(identity.pid);
  return observed ? observed === identity.startToken : null;
}

export const PROJECT_LOCK_RECOVERY_HINT = '`anth verify --project <dir> --clear-stale-lock` or `anth resume --project <dir> --clear-stale-lock`';

export function acquireLock(path, clearStale = false, recoveryHint = '`anth repair --clear-stale-lock`') {
  plainPath(path);
  mkdirSync(dirname(path), { recursive: true });
  if (clearStale && existsSync(path)) {
    const reclaimPath = `${path}.reclaim`;
    plainPath(reclaimPath);
    let reclaim;
    try { reclaim = openSync(reclaimPath, 'wx'); }
    catch { throw new Error('Another recovery is active, or its reclamation lock needs inspection.'); }
    try {
      const owner = readJson(path);
      if (owner.version !== 1 || processIdentityAlive(owner.identity ?? { pid: owner.pid }) !== false) {
        throw new Error('Lock owner is alive or unknown; refusing to remove the lock.');
      }
      unlinkSync(path);
    } finally { closeSync(reclaim); unlinkSync(reclaimPath); }
  }
  let descriptor;
  try { descriptor = openSync(path, 'wx'); }
  catch (error) {
    if (error.code === 'EEXIST') {
      let owner = '';
      try {
        const lock = readJson(path);
        const pid = Number.isInteger(lock.pid) ? `owner PID ${lock.pid}` : '';
        const started = typeof lock.startedAt === 'string' ? `started ${lock.startedAt}` : '';
        owner = [pid, started].filter(Boolean).join(', ');
      } catch {}
      throw new Error(`Anth lock exists${owner ? ` (${owner})` : ''}. Inspect its owner; if it is stale, clear it with ${recoveryHint}.`);
    }
    throw error;
  }
  const owner = { version: 1, pid: process.pid, identity: processIdentity(), token: randomUUID(), startedAt: new Date().toISOString() };
  try { writeFileSync(descriptor, JSON.stringify(owner)); }
  catch (error) { closeSync(descriptor); unlinkSync(path); throw error; }
  return () => {
    closeSync(descriptor);
    const current = readJson(path);
    if (current.token !== owner.token) throw new Error('Lock ownership changed; lock preserved.');
    unlinkSync(path);
  };
}

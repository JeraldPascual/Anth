import { afterEach, beforeEach, expect, test } from 'bun:test';
import {
  appendFileSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync,
  mkdtempSync, readFileSync, readdirSync, realpathSync, rmdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let fixture;

beforeEach(() => {
  const root = mkdtempSync(join(tmpdir(), 'Anth safety '));
  const source = join(root, 'source with spaces');
  mkdirSync(source);
  copyFileSync(join(repositoryRoot, 'anth.mjs'), join(source, 'anth.mjs'));
  cpSync(join(repositoryRoot, 'shared'), join(source, 'shared'), { recursive: true });
  cpSync(join(repositoryRoot, 'lib'), join(source, 'lib'), { recursive: true });
  copyFileSync(join(repositoryRoot, 'README.md'), join(source, 'README.md'));
  cpSync(join(repositoryRoot, 'docs'), join(source, 'docs'), { recursive: true });
  fixture = { root, source, destination: join(root, 'user with spaces') };
});

afterEach(() => {
  const cleanupPath = resolve(fixture.root);
  const relativePath = relative(resolve(tmpdir()), cleanupPath);
  if (!relativePath || relativePath.startsWith('..') || isAbsolute(relativePath)) {
    throw new Error('Unsafe test cleanup path.');
  }
  rmSync(cleanupPath, { recursive: true, force: true });
});

function run(command, flags = [], environment = {}) {
  return spawnSync(process.execPath, [
    join(fixture.source, 'anth.mjs'), command, '--destination', fixture.destination, ...flags,
  ], {
    cwd: fixture.root,
    env: { ...process.env, ...environment },
    encoding: 'utf8',
    timeout: 10_000,
  });
}

function succeed(command, flags = [], environment = {}) {
  const result = run(command, flags, environment);
  if (result.error || result.status !== 0) {
    throw new Error(`${command} failed: ${result.error?.message ?? result.stderr}`);
  }
  return result.stdout;
}

function destinationPath(relativePath) {
  return join(fixture.destination, relativePath);
}

function manifest() {
  return JSON.parse(readFileSync(destinationPath('.anth/manifest.json'), 'utf8'));
}

function fingerprint(content) {
  return createHash('sha256').update(content).digest('hex');
}

function snapshot(directory = fixture.destination) {
  if (!existsSync(directory)) return null;
  return readdirSync(directory).sort().map(name => {
    const path = join(directory, name);
    const item = lstatSync(path);
    if (item.isSymbolicLink()) return { name, type: 'link' };
    if (item.isDirectory()) return { name, children: snapshot(path) };
    return { name, bytes: readFileSync(path).toString('base64'), modified: item.mtimeMs };
  });
}

function backupFiles(directory = destinationPath('.anth/backups')) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory).flatMap(name => {
    const path = join(directory, name);
    return lstatSync(path).isDirectory() ? backupFiles(path) : [path];
  });
}

function expectConflict(command, message, flags = []) {
  const before = snapshot();
  const result = run(command, flags);
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain(message);
  expect(snapshot()).toEqual(before);
}

test('dry runs, doctor, and invalid commands do not create the destination', () => {
  succeed('install', ['--dry-run']);
  succeed('uninstall', ['--dry-run']);
  succeed('doctor', [], { PATH: '' });
  expect(run('update').stderr).toContain('Nothing installed');
  expect(run('install', ['--unknown']).stderr).toContain('Unknown option');
  expect(run('install', ['--destination']).stderr).toContain('requires a directory');
  expect(existsSync(fixture.destination)).toBe(false);
});

test('installs seven owned files with startup references; repeats are unchanged and missing files recover', () => {
  succeed('install');
  const installed = manifest();
  expect(installed.version).toBe(1);
  expect(installed.files).toHaveLength(7);
  for (const entry of installed.files) {
    expect(fingerprint(readFileSync(destinationPath(entry.path)))).toBe(entry.hash);
  }
  const startup = readFileSync(destinationPath('.agents/skills/anth/SKILL.md'), 'utf8');
  expect(startup).toContain('name: anth');
  expect(startup).toContain(realpathSync.native(join(fixture.source, 'README.md')).replaceAll('\\', '/'));
  expect(existsSync(destinationPath('.agents/skills/anth-handoff'))).toBe(false);

  const before = snapshot();
  succeed('install');
  succeed('update');
  succeed('uninstall', ['--dry-run']);
  expect(snapshot()).toEqual(before);

  const copilotPath = destinationPath('.copilot/instructions/anth.instructions.md');
  unlinkSync(copilotPath);
  succeed('update');
  expect(existsSync(copilotPath)).toBe(true);
});

test('owned launchers work from another directory and local changes block removal', () => {
  succeed('install');
  const command = destinationPath('.anth/bin/anth.cmd');
  if (process.platform === 'win32') {
    const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `& '${command.replaceAll("'", "''")}' --version`], { cwd: fixture.root, encoding: 'utf8', timeout: 10000, windowsHide: true });
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('Anth 0.1.0-local');
    const bash = 'C:/Program Files/Git/bin/bash.exe';
    if (existsSync(bash)) {
      const shell = spawnSync(bash, ['-c', '"$1" --version', 'anth', destinationPath('.anth/bin/anth').replaceAll('\\', '/')], { cwd: fixture.root, encoding: 'utf8', timeout: 10000, windowsHide: true });
      expect(shell.status).toBe(0);
      expect(shell.stdout.trim()).toBe('Anth 0.1.0-local');
    }
  }
  appendFileSync(command, 'rem Local change\r\n');
  expectConflict('uninstall', 'Local modification conflict');
});

test('local edits stop update and uninstall before any other target changes', () => {
  succeed('install');
  appendFileSync(join(fixture.source, 'shared/preferences.md'), '\nSource update.\n');
  const before = snapshot();
  succeed('update', ['--dry-run']);
  expect(snapshot()).toEqual(before);
  appendFileSync(destinationPath('.codex/AGENTS.md'), '\nLocal edit.\n');
  expectConflict('update', 'Local modification conflict');
  expectConflict('uninstall', 'Local modification conflict');
});

test('a relocated checkout updates references with backups and keeps personal policy separate', () => {
  succeed('install');
  const startupPath = destinationPath('.agents/skills/anth/SKILL.md');
  const original = readFileSync(startupPath);
  const unmanaged = destinationPath('.copilot/instructions/personal.md');
  writeFileSync(unmanaged, 'Keep personal instructions.');
  const defaultPolicy = JSON.parse(succeed('policy'));
  expect(defaultPolicy.allowElevated).toBe(false);
  expect(defaultPolicy.defaultExecution).toBe('supervised');
  succeed('policy', ['--allow-elevated', '--execution', 'unsandboxed']);
  const policyPath = destinationPath('.anth/execution.json');
  const policy = readFileSync(policyPath);

  const movedSource = join(fixture.root, 'new checkout with spaces');
  cpSync(fixture.source, movedSource, { recursive: true });
  fixture.source = movedSource;
  const before = snapshot();
  succeed('update', ['--dry-run']);
  expect(snapshot()).toEqual(before);
  succeed('update');
  expect(readFileSync(startupPath, 'utf8')).toContain(realpathSync.native(join(movedSource, 'README.md')).replaceAll('\\', '/'));
  expect(backupFiles().some(path => readFileSync(path).equals(original))).toBe(true);
  const updated = snapshot();
  succeed('update');
  expect(snapshot()).toEqual(updated);

  succeed('uninstall');
  expect(existsSync(startupPath)).toBe(false);
  expect(readFileSync(unmanaged, 'utf8')).toBe('Keep personal instructions.');
  expect(readFileSync(policyPath)).toEqual(policy);
  expect(manifest().files).toHaveLength(0);
});

test('source updates back up original bytes; recovery and uninstall preserve unrelated files', () => {
  succeed('install');
  const installedFileCount = manifest().files.length;
  const codexPath = destinationPath('.codex/AGENTS.md');
  const original = readFileSync(codexPath);
  const unmanagedPath = destinationPath('.copilot/instructions/personal.md');
  writeFileSync(unmanagedPath, 'Keep this personal file.');
  appendFileSync(join(fixture.source, 'shared/preferences.md'), '\nSource update.\n');
  succeed('update');

  const backups = backupFiles();
  expect(backups).toHaveLength(3);
  const codexBackup = backups.find(path => path.endsWith(`${sep}AGENTS.md`));
  expect(readFileSync(codexBackup)).toEqual(original);
  const recoveryPath = join(fixture.root, 'recovered.md');
  copyFileSync(codexBackup, recoveryPath);
  expect(readFileSync(recoveryPath)).toEqual(original);
  expect(readFileSync(codexPath, 'utf8')).toContain('Source update.');

  succeed('uninstall');
  succeed('uninstall');
  expect(existsSync(codexPath)).toBe(false);
  expect(readFileSync(unmanagedPath, 'utf8')).toBe('Keep this personal file.');
  expect(manifest().files).toHaveLength(0);
  expect(backupFiles()).toHaveLength(backups.length + installedFileCount);
});

test('existing unmanaged files are not adopted, even when their content matches', () => {
  succeed('install');
  const existing = manifest();
  existing.files = existing.files.filter(entry => entry.path !== '.codex/AGENTS.md');
  writeFileSync(destinationPath('.anth/manifest.json'), JSON.stringify(existing));
  expectConflict('install', 'Unmanaged file conflict');
});

test('updates the old PowerShell manifest and retires only unchanged owned handoff files', () => {
  const oldPaths = [
    '.codex/AGENTS.md', '.copilot/instructions/anth.instructions.md',
    '.agents/skills/anth-handoff/SKILL.md', '.copilot/skills/anth-handoff/SKILL.md',
  ];
  const files = oldPaths.map(path => {
    const fullPath = destinationPath(path);
    mkdirSync(dirname(fullPath), { recursive: true });
    writeFileSync(fullPath, 'Old managed content.');
    return { path, hash: fingerprint(readFileSync(fullPath)) };
  });
  mkdirSync(destinationPath('.anth'));
  writeFileSync(destinationPath('.anth/manifest.json'), '\uFEFF' + JSON.stringify({ version: 1, files }));
  const before = snapshot();
  succeed('update', ['--dry-run']);
  expect(snapshot()).toEqual(before);

  const editedPath = destinationPath(oldPaths[3]);
  appendFileSync(editedPath, 'Local edit.');
  expectConflict('update', 'Local modification conflict');
  writeFileSync(editedPath, 'Old managed content.');
  succeed('update');
  expect(manifest().files).toHaveLength(7);
  expect(backupFiles()).toHaveLength(4);
  expect(existsSync(destinationPath(oldPaths[2]))).toBe(false);
  expect(existsSync(editedPath)).toBe(false);

  const unmanagedRetiredPath = destinationPath(oldPaths[2]);
  writeFileSync(unmanagedRetiredPath, 'Unmanaged old skill.');
  succeed('update');
  succeed('uninstall');
  expect(readFileSync(unmanagedRetiredPath, 'utf8')).toBe('Unmanaged old skill.');
});

test('rejects unsafe or malformed manifests without changing unrelated data', () => {
  succeed('install');
  const outsidePath = join(fixture.root, 'outside.txt');
  writeFileSync(outsidePath, 'Outside the installation.');
  const validEntry = manifest().files[0];
  const cases = [
    { version: 2, files: [] },
    { version: 1, files: [{ path: '../outside.txt', hash: 'a'.repeat(64) }] },
    { version: 1, files: [validEntry, validEntry] },
    { version: 1, files: [{ ...validEntry, hash: 'invalid' }] },
    { version: 1, files: {} },
  ];
  for (const invalid of cases) {
    writeFileSync(destinationPath('.anth/manifest.json'), JSON.stringify(invalid));
    expectConflict('uninstall', 'manifest');
    expect(readFileSync(outsidePath, 'utf8')).toBe('Outside the installation.');
  }
  writeFileSync(destinationPath('.anth/manifest.json'), '{ invalid JSON');
  expectConflict('uninstall', 'Invalid manifest JSON');
});

test('a held lock prevents mutation and is not removed by another invocation', () => {
  succeed('install');
  appendFileSync(join(fixture.source, 'shared/preferences.md'), '\nSource update.\n');
  writeFileSync(destinationPath('.anth/lock'), 'Another operation.');
  expectConflict('update', 'lock exists');
  expect(readFileSync(destinationPath('.anth/lock'), 'utf8')).toBe('Another operation.');
});

test('invalid state path types are rejected before any target or backup changes', () => {
  succeed('install');
  appendFileSync(join(fixture.source, 'shared/preferences.md'), '\nSource update.\n');
  for (const name of ['manifest.previous.json', 'manifest.pending.json', 'manifest.json', 'lock']) {
    const path = destinationPath(`.anth/${name}`);
    const previous = existsSync(path) ? readFileSync(path) : null;
    if (previous) unlinkSync(path);
    mkdirSync(path);
    for (const command of ['install', 'update', 'uninstall']) {
      expectConflict(command, 'Expected a state file');
      expectConflict(command, 'Expected a state file', ['--dry-run']);
    }
    rmdirSync(path);
    if (previous) writeFileSync(path, previous);
  }
  const backups = destinationPath('.anth/backups');
  if (existsSync(backups)) rmSync(backups, { recursive: true });
  writeFileSync(backups, 'Not a directory.');
  expectConflict('update', 'Expected a state directory');
  unlinkSync(backups);
  succeed('update');
  expect(readFileSync(destinationPath('.codex/AGENTS.md'), 'utf8')).toContain('Source update.');
});

test('refuses junctions in configuration paths and preserves their targets', () => {
  const outsideDirectory = join(fixture.root, 'outside config');
  mkdirSync(outsideDirectory);
  mkdirSync(fixture.destination);
  const linkPath = destinationPath('.codex');
  symlinkSync(outsideDirectory, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
  try {
    expectConflict('install', 'Linked path refused');
    expect(readdirSync(outsideDirectory)).toEqual([]);
  } finally {
    unlinkSync(linkPath);
  }
});

test('an interrupted update repairs known bytes and rejects unexpected edits', () => {
  succeed('install');
  const originalManifest = readFileSync(destinationPath('.anth/manifest.json'));
  const originalBytes = readFileSync(destinationPath('.codex/AGENTS.md'));
  appendFileSync(join(fixture.source, 'shared/preferences.md'), '\nUpdated source.\n');
  const installer = join(fixture.source, 'anth.mjs');
  const originalCode = readFileSync(installer, 'utf8');
  writeFileSync(installer, originalCode.replace('      saveManifest(stateDirectory, installation.files);', '      saveManifest(stateDirectory, installation.files); process.exit(73);'));
  expect(run('update').status).toBe(73);
  expect(run('update').stderr).toContain('Interrupted installer operation');
  const afterCrash = readFileSync(destinationPath('.codex/AGENTS.md'));
  writeFileSync(destinationPath('.codex/AGENTS.md'), 'Unexpected user edit.');
  expectConflict('repair', 'Recovery conflict', ['--dry-run']);
  expect(readFileSync(destinationPath('.codex/AGENTS.md'), 'utf8')).toBe('Unexpected user edit.');
  writeFileSync(destinationPath('.codex/AGENTS.md'), afterCrash);
  const crashManifest = readFileSync(destinationPath('.anth/manifest.json'));
  writeFileSync(destinationPath('.anth/manifest.json'), Buffer.concat([crashManifest, Buffer.from(' ')]));
  expectConflict('repair', 'ownership manifest changed unexpectedly', ['--dry-run']);
  writeFileSync(destinationPath('.anth/manifest.json'), crashManifest);
  const beforePreview = snapshot();
  succeed('repair', ['--dry-run']);
  expect(snapshot()).toEqual(beforePreview);
  succeed('repair', ['--clear-stale-lock']);
  expect(readFileSync(destinationPath('.codex/AGENTS.md'))).toEqual(originalBytes);
  expect(readFileSync(destinationPath('.anth/manifest.json'))).toEqual(originalManifest);
  expect(existsSync(destinationPath('.anth/operation.json'))).toBe(false);
  writeFileSync(installer, originalCode);
  succeed('update');
});

test('repair cannot clear a live lock, and can roll back a partial first install', () => {
  const installer = join(fixture.source, 'anth.mjs');
  const originalCode = readFileSync(installer, 'utf8');
  writeFileSync(installer, originalCode.replace('      saveManifest(stateDirectory, installation.files);', '      process.exit(73);'));
  expect(run('install').status).toBe(73);
  const lockPath = destinationPath('.anth/lock');
  const staleOwner = readFileSync(lockPath);
  writeFileSync(lockPath, JSON.stringify({ version: 1, pid: process.pid, token: 'live' }));
  expectConflict('repair', 'Lock owner is alive', ['--clear-stale-lock']);
  writeFileSync(lockPath, staleOwner);
  succeed('repair', ['--clear-stale-lock']);
  expect(existsSync(destinationPath('.codex/AGENTS.md'))).toBe(false);
  expect(existsSync(destinationPath('.agents/skills/anth/SKILL.md'))).toBe(false);
  expect(existsSync(destinationPath('.anth/manifest.json'))).toBe(false);
  writeFileSync(installer, originalCode);
  succeed('install');
});

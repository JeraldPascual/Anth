import {
  constants, copyFileSync, existsSync, lstatSync, mkdirSync,
  readFileSync, renameSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { homedir, release } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { acquireLock, atomicJson, readJson } from './lib/local.mjs';
import { elevated } from './lib/process.mjs';
import { readPolicy } from './lib/policy.mjs';

const repositoryRoot = dirname(fileURLToPath(import.meta.url));
const retiredPaths = [
  '.agents/skills/anth-handoff/SKILL.md',
  '.copilot/skills/anth-handoff/SKILL.md',
];

function parseArguments(argumentsList) {
  const [command = 'doctor', ...flags] = argumentsList;
  if (command === '--version') return { command: 'version' };
  if (['--help', '-h', 'help'].includes(command)) return { command: 'help' };
  if (!['doctor', 'install', 'update', 'uninstall', 'repair'].includes(command)) {
    throw new Error(`Unknown command: ${command}. Use --help for usage.`);
  }

  let destination = homedir();
  let dryRun = false;
  let clearStaleLock = false;
  if (flags.includes('--help') || flags.includes('-h')) return { command: 'help' };
  for (let index = 0; index < flags.length; index++) {
    const flag = flags[index];
    if (flag === '--dry-run') {
      dryRun = true;
    } else if (flag === '--clear-stale-lock' && command === 'repair') {
      clearStaleLock = true;
    } else if (flag === '--destination') {
      const value = flags[++index];
      if (!value || value.startsWith('--')) {
        throw new Error('--destination requires a directory.');
      }
      destination = value;
    } else {
      throw new Error(`Unknown option: ${flag}`);
    }
  }
  return { command, destination: resolve(destination), dryRun, clearStaleLock };
}

function inspectPath(path) {
  try {
    return lstatSync(path);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function assertUnlinkedPath(path) {
  let currentPath = resolve(path);
  while (true) {
    if (inspectPath(currentPath)?.isSymbolicLink()) {
      throw new Error(`Linked path refused: ${currentPath}`);
    }
    const parentPath = dirname(currentPath);
    if (parentPath === currentPath) return;
    currentPath = parentPath;
  }
}

function assertStateLayout(stateDirectory) {
  const directories = [stateDirectory, join(stateDirectory, 'backups'), join(stateDirectory, 'staging')];
  const files = ['manifest.json', 'manifest.pending.json', 'manifest.previous.json', 'operation.json', 'lock', 'lock.reclaim'];
  for (const path of directories) {
    assertUnlinkedPath(path);
    if (inspectPath(path) && !inspectPath(path).isDirectory()) {
      throw new Error(`Expected a state directory: ${path}`);
    }
  }
  for (const name of files) {
    const path = join(stateDirectory, name);
    assertUnlinkedPath(path);
    if (inspectPath(path) && !inspectPath(path).isFile()) {
      throw new Error(`Expected a state file: ${path}`);
    }
  }
}

function contentHash(content) {
  return createHash('sha256').update(content).digest('hex');
}

function fileHash(path) {
  const item = inspectPath(path);
  if (!item) return null;
  if (!item.isFile()) throw new Error(`Expected a file: ${path}`);
  return contentHash(readFileSync(path));
}

function checkoutReferences() {
  const markdownPath = relativePath => join(repositoryRoot, relativePath).replaceAll('\\', '/');
  return '\n\n## Anth checkout references\n\n'
    + `- [README](<${markdownPath('README.md')}>)\n`
    + `- [Workflow](<${markdownPath('docs/workflow.md')}>)\n`
    + `- [Skill sources](<${markdownPath('docs/skills.md')}>)\n`
    + `- [Restore skills](<${markdownPath('docs/restore-skills.md')}>)\n`
    + '\nRead these when using Anth, setting up skills, or needing the detailed workflow. '
    + 'A source link does not install a skill. If this checkout moves, update Anth from its new location.\n';
}

function loadDesiredFiles() {
  const references = checkoutReferences();
  const entryPoint = join(repositoryRoot, 'anth.mjs');
  const shellPath = entryPoint.replaceAll('\\', '/').replaceAll("'", "'\\''");
  const commandPath = entryPoint.replaceAll('%', '%%');
  const preferences = readFileSync(join(repositoryRoot, 'shared/preferences.md'), 'utf8') + references;
  const startupSkill = readFileSync(join(repositoryRoot, 'shared/skills/anth/SKILL.md'), 'utf8') + references;
  return new Map([
    ['.codex/AGENTS.md', Buffer.from(preferences)],
    ['.copilot/instructions/anth.instructions.md', Buffer.from(`---\napplyTo: '**'\n---\n\n${preferences}`)],
    ['.agents/skills/anth/SKILL.md', Buffer.from(startupSkill)],
    ['.copilot/skills/anth/SKILL.md', Buffer.from(startupSkill)],
    ['.gemini/config/rules/anth.md', Buffer.from(`---\ntrigger: always_on\n---\n\n${preferences}`)],
    ['.anth/bin/anth', Buffer.from(`#!/bin/sh\nexec bun '${shellPath}' "$@"\n`)],
    ['.anth/bin/anth.cmd', Buffer.from(`@echo off\r\nsetlocal DisableDelayedExpansion\r\nbun "${commandPath}" %*\r\nexit /b %errorlevel%\r\n`)],
  ]);
}

function readManifest(manifestPath, allowedPaths) {
  if (!inspectPath(manifestPath)) return { files: new Map(), hash: null };
  const bytes = readFileSync(manifestPath);
  let manifest;
  try {
    manifest = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('Invalid manifest JSON. Inspect the local manifest before retrying.');
  }
  if (manifest?.version !== 1 || !Array.isArray(manifest.files)) {
    throw new Error('Invalid manifest format or unsupported version.');
  }

  const installedFiles = new Map();
  for (const entry of manifest.files) {
    const isAllowedPath = typeof entry?.path === 'string' && allowedPaths.has(entry.path);
    const isValidHash = typeof entry?.hash === 'string' && /^[a-f0-9]{64}$/.test(entry.hash);
    if (!isAllowedPath || !isValidHash || installedFiles.has(entry.path)) {
      throw new Error('Invalid manifest entry; refusing changes.');
    }
    installedFiles.set(entry.path, { path: entry.path, hash: entry.hash });
  }
  return { files: installedFiles, hash: contentHash(bytes) };
}

function repairOperation(destinationRoot, stateDirectory, allowedPaths, dryRun) {
  const journalPath = join(stateDirectory, 'operation.json');
  if (!existsSync(journalPath)) {
    console.log('No interrupted installer operation.');
    return;
  }
  const intent = readJson(journalPath);
  if (intent.version !== 1 || !/^[a-f0-9-]{36}$/.test(intent.id) || !Array.isArray(intent.changes)) {
    throw new Error('Invalid recovery record; preserve it for manual inspection.');
  }
  const seen = new Set();
  for (const change of intent.changes) {
    if (!allowedPaths.has(change.path) || seen.has(change.path)
      || ![change.before, change.after].every(value => value === null || /^[a-f0-9]{64}$/.test(value))) {
      throw new Error('Invalid recovery entry.');
    }
    seen.add(change.path);
    const target = join(destinationRoot, change.path);
    assertUnlinkedPath(target);
    const current = fileHash(target);
    if (current !== change.before && current !== change.after) {
      throw new Error(`Recovery conflict: ${target}. Unexpected edits preserved.`);
    }
    if (change.before !== null) {
      const backup = join(stateDirectory, 'backups', intent.id, change.path);
      assertUnlinkedPath(backup);
      if (fileHash(backup) !== change.before) throw new Error('Recovery backup is missing or invalid.');
    }
    assertUnlinkedPath(join(stateDirectory, 'staging', intent.id, 'restore', change.path));
  }
  let originalManifest = null;
  let originalEntries = [];
  if (intent.manifestBefore !== null) {
    if (typeof intent.manifestBefore !== 'string') throw new Error('Invalid recovery manifest.');
    originalManifest = Buffer.from(intent.manifestBefore, 'base64');
    if (contentHash(originalManifest) !== intent.manifestHash) throw new Error('Recovery manifest hash mismatch.');
    const original = JSON.parse(originalManifest.toString('utf8').replace(/^\uFEFF/, ''));
    if (original.version !== 1 || !Array.isArray(original.files)
      || original.files.some(entry => !allowedPaths.has(entry.path) || !/^[a-f0-9]{64}$/.test(entry.hash))
      || new Set(original.files.map(entry => entry.path)).size !== original.files.length) {
      throw new Error('Invalid original ownership record.');
    }
    originalEntries = original.files;
  }
  const expectedManifests = new Set([intent.manifestHash]);
  const entries = new Map(originalEntries.map(entry => [entry.path, entry]));
  for (const change of intent.changes) {
    if (change.after === null) entries.delete(change.path);
    else entries.set(change.path, { path: change.path, hash: change.after });
    const files = [...entries.values()].sort((left, right) => left.path.localeCompare(right.path));
    expectedManifests.add(contentHash(JSON.stringify({ version: 1, files }, null, 2) + '\n'));
  }
  if (!expectedManifests.has(fileHash(join(stateDirectory, 'manifest.json')))) {
    throw new Error('Recovery conflict: ownership manifest changed unexpectedly; preserve it for review.');
  }
  console.log(`Rollback interrupted installer operation ${intent.id}.`);
  if (dryRun) return;
  for (const change of intent.changes) {
    const target = join(destinationRoot, change.path);
    if (fileHash(target) === change.before) continue;
    if (change.before === null) unlinkSync(target);
    else {
      const restored = join(stateDirectory, 'staging', intent.id, 'restore', change.path);
      mkdirSync(dirname(restored), { recursive: true });
      copyFileSync(join(stateDirectory, 'backups', intent.id, change.path), restored);
      mkdirSync(dirname(target), { recursive: true });
      renameSync(restored, target);
    }
  }
  const manifestPath = join(stateDirectory, 'manifest.json');
  if (originalManifest) {
    const pending = join(stateDirectory, 'manifest.pending.json');
    writeFileSync(pending, originalManifest);
    renameSync(pending, manifestPath);
  } else if (existsSync(manifestPath)) unlinkSync(manifestPath);
  unlinkSync(journalPath);
  console.log('Original ownership restored; backups retained. Retry install/update when ready.');
}

function planChanges(command, destinationRoot, desiredFiles, installedFiles) {
  const relativePaths = [...new Set([...desiredFiles.keys(), ...installedFiles.keys()])].sort();
  const plan = [];

  for (const relativePath of relativePaths) {
    const destinationPath = join(destinationRoot, relativePath);
    assertUnlinkedPath(destinationPath);
    const previousHash = fileHash(destinationPath);
    const installed = installedFiles.get(relativePath);
    let action;

    if (installed) {
      if (previousHash !== null && previousHash !== installed.hash) {
        throw new Error(`Local modification conflict: ${destinationPath}. Preserve your edits and restore the recorded version.`);
      }
      const shouldRemove = command === 'uninstall' || !desiredFiles.has(relativePath);
      if (shouldRemove) {
        action = previousHash === null ? 'forget' : 'remove';
      } else if (previousHash === contentHash(desiredFiles.get(relativePath))) {
        action = 'keep';
      } else {
        action = 'replace';
      }
    } else {
      if (command === 'uninstall') continue;
      if (previousHash !== null) throw new Error(`Unmanaged file conflict: ${destinationPath}`);
      action = 'create';
    }
    plan.push({ relativePath, destinationPath, action, previousHash });
  }
  return plan;
}

function saveManifest(stateDirectory, installedFiles) {
  const manifestPath = join(stateDirectory, 'manifest.json');
  const pendingPath = join(stateDirectory, 'manifest.pending.json');
  const previousPath = join(stateDirectory, 'manifest.previous.json');
  const files = [...installedFiles.values()].sort((left, right) => left.path.localeCompare(right.path));
  writeFileSync(pendingPath, JSON.stringify({ version: 1, files }, null, 2) + '\n');
  if (existsSync(manifestPath)) copyFileSync(manifestPath, previousPath);
  renameSync(pendingPath, manifestPath);
}

function applyChanges(plan, desiredFiles, stateDirectory, installation) {
  const manifestPath = join(stateDirectory, 'manifest.json');
  const lockPath = join(stateDirectory, 'lock');
  mkdirSync(stateDirectory, { recursive: true });
  const release = acquireLock(lockPath);

  try {
    if (fileHash(manifestPath) !== installation.hash) {
      throw new Error('Manifest changed during planning; retry after the other operation finishes.');
    }
    for (const change of plan) {
      assertUnlinkedPath(change.destinationPath);
      if (fileHash(change.destinationPath) !== change.previousHash) {
        throw new Error(`File changed during planning: ${change.destinationPath}`);
      }
    }

    const id = randomUUID();
    const changes = [];
    for (const change of plan) {
      if (change.action === 'keep') continue;
      if (change.previousHash !== null) {
        const backupPath = join(stateDirectory, 'backups', id, change.relativePath);
        mkdirSync(dirname(backupPath), { recursive: true });
        copyFileSync(change.destinationPath, backupPath, constants.COPYFILE_EXCL);
        if (fileHash(backupPath) !== change.previousHash) throw new Error('Backup verification failed.');
        console.log(`Backup: ${backupPath}`);
      }
      const content = desiredFiles.get(change.relativePath);
      const removing = change.action === 'remove' || change.action === 'forget';
      if (!removing) {
        const staged = join(stateDirectory, 'staging', id, change.relativePath);
        mkdirSync(dirname(staged), { recursive: true });
        writeFileSync(staged, content, { flag: 'wx' });
      }
      changes.push({ path: change.relativePath, before: change.previousHash, after: removing ? null : contentHash(content) });
    }
    const journalPath = join(stateDirectory, 'operation.json');
    atomicJson(journalPath, {
      version: 1, id, changes, manifestHash: installation.hash,
      manifestBefore: installation.hash === null ? null : readFileSync(manifestPath).toString('base64'),
    });
    for (const change of plan) {
      if (change.action === 'keep') continue;
      if (change.action === 'remove' || change.action === 'forget') {
        if (change.action === 'remove') unlinkSync(change.destinationPath);
        installation.files.delete(change.relativePath);
      } else {
        const content = desiredFiles.get(change.relativePath);
        mkdirSync(dirname(change.destinationPath), { recursive: true });
        renameSync(join(stateDirectory, 'staging', id, change.relativePath), change.destinationPath);
        installation.files.set(change.relativePath, { path: change.relativePath, hash: contentHash(content) });
      }
      saveManifest(stateDirectory, installation.files);
    }
    unlinkSync(journalPath);
  } catch (error) {
    throw new Error(`${error.message} If an operation record remains, use repair --dry-run, then repair.`);
  } finally {
    release();
  }
}

function findExecutable(name) {
  const extensions = process.platform === 'win32'
    ? (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';') : [''];
  for (const directory of (process.env.PATH || '').split(delimiter).filter(Boolean)) {
    for (const extension of extensions) {
      const candidate = join(directory.replace(/^"|"$/g, ''), name + extension);
      if (inspectPath(candidate)?.isFile()) return candidate;
    }
  }
  return null;
}

function doctor(destinationRoot) {
  console.log(`Runtime: Bun ${process.versions.bun ?? 'unknown'}; OS: ${process.platform} ${release()}`);
  console.log(`Repository: ${repositoryRoot}`);
  console.log(`Destination: ${destinationRoot} (private; do not publish diagnostic paths)`);
  const policy = readPolicy(destinationRoot);
  console.log(`Elevated terminal: ${elevated()}`);
  console.log(`Local elevated execution opt-in: ${policy.allowElevated}; default mode: ${policy.defaultExecution}`);
  for (const name of ['bun', 'agy', 'code', 'code-insiders', 'codex', 'copilot', 'antigravity', 'git']) {
    const executable = findExecutable(name);
    console.log(executable ? `${name} found: ${executable} (presence only)` : `${name} not on PATH (optional)`);
  }
  const agy = findExecutable('agy');
  if (agy) {
    const version = spawnSync(agy, ['--version'], { encoding: 'utf8', timeout: 5000, windowsHide: true });
    const help = spawnSync(agy, ['--help'], { encoding: 'utf8', timeout: 5000, windowsHide: true });
    if (version.status === 0 && /^[\d.\s-]+$/.test(version.stdout)) console.log(`AGY version: ${version.stdout.trim()}`);
    const flags = ['--print', '--output-format', '--print-timeout', '--conversation', '--settings', '--no-server'];
    const helpText = `${help.stdout ?? ''}\n${help.stderr ?? ''}`;
    console.log(`AGY declared flags: ${help.status === 0 ? flags.filter(flag => helpText.includes(flag)).join(', ') : 'help unavailable'}`);
    console.log('AGY live loading, account access, permissions and sandboxing are not proved by help output.');
  }
  for (const path of ['.anth/manifest.json', '.codex/AGENTS.md', '.codex/AGENTS.override.md',
    '.codex/config.toml', '.agents/skills/anth/SKILL.md', '.copilot/instructions',
    '.copilot/skills/anth/SKILL.md', '.gemini/config/rules/anth.md', '.gemini/config/mcp_config.json']) {
    console.log(`${path} exists: ${existsSync(join(destinationRoot, path))}`);
  }
  console.log('No configuration values or conversations inspected. See docs/compatibility.md for limitations.');
}

function main() {
  const { command, destination, dryRun, clearStaleLock } = parseArguments(process.argv.slice(2));
  if (command === 'version') { console.log('Anth 0.1.0-local'); return; }
  if (command === 'help') {
    console.log('Installer: bun anth.mjs <doctor|install|update|uninstall|repair> [--dry-run] [--destination <directory>]');
    console.log('Projects:  bun anth.mjs <init|plan|spawn|verify|run|resume|status|report|accept> [--project <directory>]');
    console.log('Report: --format json|markdown|csv (metadata events and metrics; default report preserves the status JSON)');
    console.log('Version: bun anth.mjs --version');
    console.log('Run: --tasks <queue.json> --approve [--branch fix/name] [--execution supervised|unsandboxed] [--model <id>] [--trace [off|on-failure|always]]');
    console.log('Policy: bun anth.mjs policy [--allow-elevated|--disallow-elevated] [--execution supervised|unsandboxed] [--dry-run] [--destination <directory>]');
    return;
  }
  if (command === 'doctor') return doctor(destination);

  const desiredFiles = loadDesiredFiles();
  const stateDirectory = join(destination, '.anth');
  assertStateLayout(stateDirectory);
  const allowedPaths = new Set([...desiredFiles.keys(), ...retiredPaths]);
  if (command === 'repair') {
    if (dryRun) return repairOperation(destination, stateDirectory, allowedPaths, true);
    const release = acquireLock(join(stateDirectory, 'lock'), clearStaleLock);
    try { repairOperation(destination, stateDirectory, allowedPaths, false); }
    finally { release(); }
    return;
  }
  if (existsSync(join(stateDirectory, 'operation.json'))) {
    throw new Error('Interrupted installer operation. Run repair --dry-run before retrying.');
  }
  const installation = readManifest(join(stateDirectory, 'manifest.json'), allowedPaths);
  if (command === 'update' && installation.hash === null) throw new Error('Nothing installed. Run install first.');

  const plan = planChanges(command, destination, desiredFiles, installation.files);
  for (const change of plan) console.log(`${change.action}: ${change.destinationPath}`);
  if (dryRun) {
    console.log('Dry run: no files or directories changed.');
    return;
  }
  if (plan.every(change => change.action === 'keep')) {
    console.log('Already up to date.');
    return;
  }
  applyChanges(plan, desiredFiles, stateDirectory, installation);
  console.log('Done. Backups and the local manifest remain in .anth; no settings files were merged.');
  if (command !== 'uninstall') console.log('Optional short command: add your .anth/bin directory to your user PATH; Anth does not change PATH or shell profiles.');
}

try {
  if (process.argv[2] === 'policy') {
    (await import('./lib/policy.mjs')).policyCommand(process.argv.slice(3));
  } else if (['init', 'plan', 'spawn', 'verify', 'run', 'resume', 'status', 'report', 'accept'].includes(process.argv[2])) {
    await (await import('./lib/commands.mjs')).projectCommand(process.argv.slice(2));
  } else main();
} catch (error) {
  console.error(`Anth: ${error.message}`);
  process.exitCode = 1;
}

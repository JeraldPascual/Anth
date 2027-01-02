import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { defaultWorktreePath, planSpawn, spawnWorktree } from '../lib/spawn.mjs';
import { stateDirectory } from '../lib/project.mjs';
import { runManaged } from '../lib/run.mjs';

const anthEntry = resolve(import.meta.dir, '..', 'anth.mjs');
const tempDirs = [];

function createFixtureProject() {
  const container = realpathSync.native(mkdtempSync(join(tmpdir(), 'anth-spawn-')));
  const root = join(container, 'repo');
  mkdirSync(root, { recursive: true });
  tempDirs.push(container);

  const runGit = (...args) => {
    const result = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', windowsHide: true });
    if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
    return result.stdout.trim();
  };

  runGit('init', '-b', 'main');
  runGit('config', 'user.email', 'test@example.com');
  runGit('config', 'user.name', 'Anth Test');

  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(join(root, 'src', 'app.mjs'), 'export const value = 1;\n');
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'fixture', scripts: { test: 'bun -e "process.exit(0)"' } }, null, 2));
  const config = {
    version: 1,
    projectId: crypto.randomUUID(),
    checksApproved: true,
    signingRequired: false,
    protectedPaths: ['.anth-project.json', 'package.json'],
    checks: [{ id: 'test', command: 'bun', args: ['-e', 'process.exit(0)'], cwd: '.', timeoutMs: 30_000, required: true }],
  };
  writeFileSync(join(root, '.anth-project.json'), JSON.stringify(config, null, 2));
  runGit('add', '.');
  runGit('commit', '-m', 'init fixture');
  return { container, root, runGit };
}

function runCli(...args) {
  return spawnSync('bun', [anthEntry, ...args], { encoding: 'utf8', windowsHide: true });
}

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop();
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('anth spawn worktree wrapper', () => {
  test('dry-run previews sibling worktree path and requires --approve to create', () => {
    const { root } = createFixtureProject();
    const expected = defaultWorktreePath(root, 'feature/alpha');

    const preview = runCli('spawn', '--project', root, '--branch', 'feature/alpha', '--dry-run');
    expect(preview.status).toBe(0);
    const body = JSON.parse(preview.stdout);
    expect(body.action).toBe('preview');
    expect(body.branch).toBe('feature/alpha');
    expect(body.worktree).toBe(expected);
    expect(existsSync(expected)).toBe(false);

    const refused = runCli('spawn', '--project', root, '--branch', 'feature/alpha');
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain('--approve');
    expect(existsSync(expected)).toBe(false);
  });

  test('creates an isolated worktree without touching main checkout branch, dirty edits, or Anth state', async () => {
    const { root, runGit } = createFixtureProject();
    const queuePath = join(dirname(root), 'tasks.json');
    writeFileSync(queuePath, JSON.stringify({
      version: 1,
      tasks: [{
        id: 'update-app',
        title: 'Update exported value to 2',
        acceptance: ['value equals 2'],
        paths: ['src/app.mjs'],
        checks: ['test'],
        dependsOn: [],
      }],
    }, null, 2));

    // Leave an uncommitted edit in main checkout
    writeFileSync(join(root, 'src', 'app.mjs'), 'export const value = 999;\n');

    const receipt = spawnWorktree({
      projectDir: root,
      branch: 'feature/isolated',
      tasksPath: queuePath,
      approve: true,
    });

    expect(receipt.created).toBe(true);
    expect(existsSync(receipt.worktree)).toBe(true);
    expect(receipt.hasContract).toBe(true);

    // State directories must be distinct between main checkout and linked worktree
    const mainState = stateDirectory(root);
    const wtState = stateDirectory(receipt.worktree);
    expect(wtState).not.toBe(mainState);

    // Run a managed queue with a fake agent inside the spawned worktree
    const status = await runManaged(
      { project: receipt.worktree, tasks: queuePath, branch: 'feature/isolated', approve: true },
      async ({ root: wtRoot }) => {
        writeFileSync(join(wtRoot, 'src', 'app.mjs'), 'export const value = 2;\n');
        return { status: 'responded', durationMs: 10, usage: { total_tokens: 10 } };
      },
    );

    expect(status.status).toBe('needs_review');
    expect(readFileSync(join(receipt.worktree, 'src', 'app.mjs'), 'utf8')).toBe('export const value = 2;\n');
    // Main checkout dirty file and branch remain completely untouched
    expect(readFileSync(join(root, 'src', 'app.mjs'), 'utf8')).toBe('export const value = 999;\n');
    expect(runGit('symbolic-ref', '--short', 'HEAD')).toBe('main');
    expect(existsSync(join(mainState, 'run.json'))).toBe(false);
    expect(existsSync(join(wtState, 'run.json'))).toBe(true);
  });

  test('rejects invalid branches, worktree inside checkout, existing branch/path, and invalid base', () => {
    const { root } = createFixtureProject();

    expect(() => planSpawn({ projectDir: root, branch: 'main' })).toThrow(/--branch/);
    expect(() => planSpawn({ projectDir: root, branch: 'feature/../bad' })).toThrow(/--branch/);
    expect(() => planSpawn({ projectDir: root, branch: 'feature/inside', worktreePath: join(root, 'nested') })).toThrow(/outside the main checkout/i);
    expect(() => planSpawn({ projectDir: root, branch: 'feature/badbase', base: 'nonexistent-ref' })).toThrow(/base ref/i);

    const created = spawnWorktree({ projectDir: root, branch: 'feature/dup', approve: true });
    expect(existsSync(created.worktree)).toBe(true);
    expect(() => planSpawn({ projectDir: root, branch: 'feature/dup' })).toThrow(/already exists/i);
    expect(() => planSpawn({ projectDir: root, branch: 'feature/other', worktreePath: created.worktree })).toThrow(/already exists/i);
  });

  test('requires --tasks with --run, supports --trace with --run, and exposes spawn --help', () => {
    const { root } = createFixtureProject();
    const queuePath = join(dirname(root), 'tasks.json');
    writeFileSync(queuePath, JSON.stringify({
      version: 1,
      tasks: [{
        id: 'update-app',
        title: 'Update exported value to 2',
        acceptance: ['value equals 2'],
        paths: ['src/app.mjs'],
        checks: ['test'],
        dependsOn: [],
      }],
    }, null, 2));
    expect(() => planSpawn({ projectDir: root, branch: 'feature/norun', run: true })).toThrow(/--tasks/);

    const withTrace = runCli('spawn', '--project', root, '--branch', 'feature/traced', '--tasks', queuePath, '--run', '--trace', 'always', '--dry-run');
    expect(withTrace.status).toBe(0);
    expect(JSON.parse(withTrace.stdout).runQueue).toBe(queuePath);

    const traceWithoutRun = runCli('spawn', '--project', root, '--branch', 'feature/notrace', '--trace', '--dry-run');
    expect(traceWithoutRun.status).toBe(1);
    expect(traceWithoutRun.stderr).toContain('--trace is supported by run and spawn --run');

    const help = runCli('spawn', '--help');
    expect(help.status).toBe(0);
    expect(help.stdout).toContain('bun anth.mjs spawn');
    expect(help.stdout).toContain('--worktree');
    expect(help.stdout).toContain('--link-deps');
    expect(help.stdout).toContain('--trace');
    expect(help.stdout).toContain('--approve');
  });

  test('--link-deps previews, requires source node_modules, links deps, and rejects other commands', () => {
    const { root, runGit } = createFixtureProject();
    writeFileSync(join(root, '.gitignore'), 'node_modules/\n');
    runGit('add', '.gitignore');
    runGit('commit', '-m', 'ignore node_modules');

    // Fails cleanly when source node_modules does not exist
    expect(() => planSpawn({ projectDir: root, branch: 'feature/no-deps', linkDeps: true }))
      .toThrow(/node_modules/i);

    const badFlag = runCli('status', '--project', root, '--link-deps');
    expect(badFlag.status).toBe(1);
    expect(badFlag.stderr).toContain('--link-deps');

    // Add fake node_modules with a marker file
    const depsDir = join(root, 'node_modules');
    mkdirSync(join(depsDir, 'example-pkg'), { recursive: true });
    writeFileSync(join(depsDir, 'example-pkg', 'index.js'), 'export const ok = true;\n');

    const preview = runCli('spawn', '--project', root, '--branch', 'feature/with-deps', '--link-deps', '--dry-run');
    expect(preview.status).toBe(0);
    const body = JSON.parse(preview.stdout);
    expect(body.linkDeps.enabled).toBe(true);
    expect(body.linkDeps.source).toBe(realpathSync.native(depsDir));
    expect(body.linkDeps.type).toBe(process.platform === 'win32' ? 'junction' : 'dir');
    expect(existsSync(body.worktree)).toBe(false);

    const created = spawnWorktree({ projectDir: root, branch: 'feature/with-deps', linkDeps: true, approve: true });
    expect(created.linkedDeps?.enabled).toBe(true);
    const linkedPath = join(created.worktree, 'node_modules');
    expect(lstatSync(linkedPath).isSymbolicLink()).toBe(true);
    expect(readFileSync(join(linkedPath, 'example-pkg', 'index.js'), 'utf8')).toBe('export const ok = true;\n');
  });
});

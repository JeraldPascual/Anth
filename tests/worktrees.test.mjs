import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { atomicJson, processIdentity } from '../lib/local.mjs';
import { stateDirectory } from '../lib/project.mjs';
import { acceptRun, runManaged } from '../lib/run.mjs';
import { cleanWorktree, listWorktrees, spawnWorktree } from '../lib/spawn.mjs';

const anthEntry = resolve(import.meta.dir, '..', 'anth.mjs');
const tempDirs = [];

function createFixtureProject() {
  const container = realpathSync.native(mkdtempSync(join(tmpdir(), 'anth-wt-lifecycle-')));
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
  runGit('config', 'commit.gpgsign', 'false');

  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(join(root, 'src', 'app.mjs'), 'export const value = 1;\n');
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'fixture', scripts: { test: 'bun -e "process.exit(0)"' } }, null, 2));
  atomicJson(join(root, '.anth-project.json'), {
    version: 1,
    projectId: crypto.randomUUID(),
    checksApproved: true,
    signingRequired: false,
    protectedPaths: ['.anth-project.json', 'package.json'],
    checks: [{ id: 'test', command: process.execPath, args: ['-e', 'process.exit(0)'], cwd: '.', timeoutMs: 30_000, required: true }],
  });
  runGit('add', '.');
  runGit('commit', '--no-verify', '-m', 'init fixture');

  const queuePath = join(dirname(root), 'tasks.json');
  atomicJson(queuePath, {
    version: 1,
    tasks: [{
      id: 'update-app',
      title: 'Update exported value to 2',
      acceptance: ['value equals 2'],
      paths: ['src/app.mjs'],
      checks: ['test'],
      dependsOn: [],
    }],
  });

  return { container, root, queuePath, runGit };
}

function runCli(...args) {
  return spawnSync(process.execPath, [anthEntry, ...args], { encoding: 'utf8', windowsHide: true });
}

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop();
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('anth worktrees and clean lifecycle', () => {
  test('listWorktrees reports main and linked worktrees with dirty and Anth run status read-only', async () => {
    const { root, queuePath } = createFixtureProject();
    const spawned = spawnWorktree({ projectDir: root, branch: 'feature/list-demo', approve: true });

    const run = await runManaged(
      { project: spawned.worktree, tasks: queuePath, branch: 'feature/list-demo', approve: true },
      async ({ root: wtRoot }) => {
        writeFileSync(join(wtRoot, 'src', 'app.mjs'), 'export const value = 2;\n');
        return { status: 'responded', durationMs: 5, usage: { total_tokens: 10 } };
      },
    );
    expect(run.status).toBe('needs_review');

    const listing = listWorktrees({ projectDir: root });
    expect(listing.projectRoot).toBe(root);
    expect(listing.count).toBe(2);

    const mainEntry = listing.worktrees.find(item => item.isMain);
    const linkedEntry = listing.worktrees.find(item => !item.isMain);
    expect(mainEntry.path).toBe(root);
    expect(mainEntry.branch).toBe('main');
    expect(mainEntry.dirty).toBe(false);
    expect(mainEntry.anth.status).toBe('no_run');

    expect(linkedEntry.path).toBe(spawned.worktree);
    expect(linkedEntry.branch).toBe('feature/list-demo');
    expect(linkedEntry.exists).toBe(true);
    expect(linkedEntry.dirty).toBe(true);
    expect(linkedEntry.anth.status).toBe('needs_review');
    expect(linkedEntry.anth.humanAcceptance).toBe('pending');
    expect(linkedEntry.anth.runId).toBe(run.runId);
    expect(existsSync(join(stateDirectory(root), 'run.lock'))).toBe(false);
    expect(existsSync(join(stateDirectory(spawned.worktree), 'run.lock'))).toBe(false);

    const cli = runCli('worktrees', '--project', root);
    expect(cli.status).toBe(0);
    const cliData = JSON.parse(cli.stdout);
    expect(cliData.count).toBe(2);
  });

  test('cleanWorktree previews safely, blocks main/dirty/unaccepted/live processes, and removes clean accepted worktrees while preserving branches', async () => {
    const { root, queuePath, runGit } = createFixtureProject();
    const spawned = spawnWorktree({ projectDir: root, branch: 'feature/clean-demo', approve: true });

    // Refuses removing the main checkout even with --force and --approve
    expect(() => cleanWorktree({ projectDir: root, worktreePath: root, approve: true, force: true }))
      .toThrow(/main/i);

    // Run a task -> dirty & pending acceptance
    const run = await runManaged(
      { project: spawned.worktree, tasks: queuePath, branch: 'feature/clean-demo', approve: true },
      async ({ root: wtRoot }) => {
        writeFileSync(join(wtRoot, 'src', 'app.mjs'), 'export const value = 2;\n');
        return { status: 'responded', durationMs: 5, usage: { total_tokens: 10 } };
      },
    );
    expect(run.status).toBe('needs_review');

    // Dry-run preview touches nothing and surfaces blockers
    const preview = cleanWorktree({ projectDir: root, branch: 'feature/clean-demo', dryRun: true });
    expect(preview.action).toBe('preview');
    expect(preview.worktree).toBe(spawned.worktree);
    expect(preview.dirty).toBe(true);
    expect(preview.removable).toBe(false);
    expect(preview.blockers).toContain('dirty_working_tree');
    expect(preview.blockers).toContain('unaccepted_run');
    expect(preview.branchPreserved).toBe(true);
    expect(existsSync(spawned.worktree)).toBe(true);

    // Without --approve is refused
    expect(() => cleanWorktree({ projectDir: root, branch: 'feature/clean-demo' })).toThrow(/--approve/);

    // With --approve but without --force is refused while dirty/unaccepted
    expect(() => cleanWorktree({ projectDir: root, branch: 'feature/clean-demo', approve: true }))
      .toThrow(/dirty|unaccepted|force/i);
    expect(existsSync(spawned.worktree)).toBe(true);

    // Live owned verifier process blocks removal EVEN WITH --force
    const wtStateDir = stateDirectory(spawned.worktree);
    atomicJson(join(wtStateDir, 'verification-process.json'), {
      version: 1,
      controller: processIdentity(),
      child: processIdentity(),
      checkId: 'test',
    });
    const livePreview = cleanWorktree({ projectDir: root, branch: 'feature/clean-demo', dryRun: true, force: true });
    expect(livePreview.removable).toBe(false);
    expect(livePreview.hardBlockers).toContain('owned_process_active');
    expect(() => cleanWorktree({ projectDir: root, branch: 'feature/clean-demo', approve: true, force: true }))
      .toThrow(/active|process|verifier/i);
    expect(existsSync(spawned.worktree)).toBe(true);

    // Clear the live verifier record, accept run, and commit edits so worktree is clean + accepted
    rmSync(join(wtStateDir, 'verification-process.json'), { force: true });
    const accepted = acceptRun(spawned.worktree, true);
    expect(accepted.humanAcceptance).toBe('accepted');

    // Still dirty because edits aren't committed yet -> --force removes it cleanly while preserving branch
    const removed = cleanWorktree({ projectDir: root, branch: 'feature/clean-demo', approve: true, force: true });
    expect(removed.removed).toBe(true);
    expect(removed.worktree).toBe(spawned.worktree);
    expect(removed.branch).toBe('feature/clean-demo');
    expect(removed.branchPreserved).toBe(true);
    expect(removed.forced).toBe(true);
    expect(existsSync(spawned.worktree)).toBe(false);

    // Branch still exists in Git
    expect(runGit('show-ref', '--verify', '--quiet', 'refs/heads/feature/clean-demo')).toBe('');
  });

  test('cleanWorktree removes a clean no_run worktree via CLI without --force and exposes help', () => {
    const { root } = createFixtureProject();
    const spawned = spawnWorktree({ projectDir: root, branch: 'feature/clean-cli', approve: true });

    const dry = runCli('clean', '--project', root, '--branch', 'feature/clean-cli', '--dry-run');
    expect(dry.status).toBe(0);
    const dryJson = JSON.parse(dry.stdout);
    expect(dryJson.action).toBe('preview');
    expect(dryJson.removable).toBe(true);
    expect(dryJson.blockers).toEqual([]);
    expect(existsSync(spawned.worktree)).toBe(true);

    const applied = runCli('clean', '--project', root, '--branch', 'feature/clean-cli', '--approve');
    expect(applied.status).toBe(0);
    const appliedJson = JSON.parse(applied.stdout);
    expect(appliedJson.removed).toBe(true);
    expect(appliedJson.branchPreserved).toBe(true);
    expect(existsSync(spawned.worktree)).toBe(false);

    // --force is rejected on non-clean commands
    const badForce = runCli('status', '--project', root, '--force');
    expect(badForce.status).toBe(1);
    expect(badForce.stderr).toContain('--force');

    const wtHelp = runCli('worktrees', '--help');
    expect(wtHelp.status).toBe(0);
    expect(wtHelp.stdout).toContain('bun anth.mjs worktrees');

    const cleanHelp = runCli('clean', '--help');
    expect(cleanHelp.status).toBe(0);
    expect(cleanHelp.stdout).toContain('bun anth.mjs clean');
    expect(cleanHelp.stdout).toContain('--force');
    expect(cleanHelp.stdout).toContain('--approve');

    const rootHelp = runCli('--help');
    expect(rootHelp.status).toBe(0);
    expect(rootHelp.stdout).toContain('worktrees');
    expect(rootHelp.stdout).toContain('clean');
  });

  test('listWorktrees and cleanWorktree work on a Git root without .anth-project.json', () => {
    const { root, runGit } = createFixtureProject();
    rmSync(join(root, '.anth-project.json'));
    runGit('add', '-u');
    runGit('commit', '--no-verify', '-m', 'remove contract from main');

    const wtPath = join(dirname(root), 'repo-uninit-wt');
    runGit('worktree', 'add', '-b', 'feature/uninit-wt', wtPath, 'HEAD');

    const listing = listWorktrees({ projectDir: root });
    expect(listing.projectRoot).toBe(root);
    expect(listing.count).toBe(2);
    const linked = listing.worktrees.find(item => !item.isMain);
    expect(linked.anth.status).toBe('uninitialized');

    const preview = cleanWorktree({ projectDir: root, branch: 'feature/uninit-wt', dryRun: true });
    expect(preview.removable).toBe(true);
    expect(preview.blockers).toEqual([]);

    const removed = cleanWorktree({ projectDir: root, branch: 'feature/uninit-wt', approve: true });
    expect(removed.removed).toBe(true);
    expect(removed.branchPreserved).toBe(true);
    expect(existsSync(wtPath)).toBe(false);
  });

  test('cleanWorktree unlinks owned node_modules link without touching main deps and skips unrelated links', () => {
    const { container, root, runGit } = createFixtureProject();
    writeFileSync(join(root, '.gitignore'), 'node_modules/\n');
    runGit('add', '.gitignore');
    runGit('commit', '--no-verify', '-m', 'ignore node_modules');

    const mainDeps = join(root, 'node_modules');
    mkdirSync(join(mainDeps, 'marker'), { recursive: true });
    writeFileSync(join(mainDeps, 'marker', 'keep.txt'), 'keep-me\n');

    const spawned = spawnWorktree({ projectDir: root, branch: 'feature/clean-deps', linkDeps: true, approve: true });
    expect(existsSync(spawned.worktree)).toBe(true);

    const removed = cleanWorktree({ projectDir: root, branch: 'feature/clean-deps', approve: true });
    expect(removed.removed).toBe(true);
    expect(removed.unlinkedDeps?.unlinked).toBe(true);
    expect(existsSync(spawned.worktree)).toBe(false);
    // Main checkout node_modules and its contents must remain untouched
    expect(readFileSync(join(mainDeps, 'marker', 'keep.txt'), 'utf8')).toBe('keep-me\n');

    // External symlink target must NOT be unlinked by cleanWorktree
    const externalDeps = join(container, 'external-deps');
    mkdirSync(externalDeps, { recursive: true });
    writeFileSync(join(externalDeps, 'ext.txt'), 'external\n');
    const extWt = spawnWorktree({ projectDir: root, branch: 'feature/ext-link', approve: true });
    symlinkSync(externalDeps, join(extWt.worktree, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
    const extRemoved = cleanWorktree({ projectDir: root, branch: 'feature/ext-link', approve: true, force: true });
    expect(extRemoved.removed).toBe(true);
    expect(extRemoved.unlinkedDeps).toEqual({ unlinked: false, reason: 'external_target' });
    expect(readFileSync(join(externalDeps, 'ext.txt'), 'utf8')).toBe('external\n');
  });
});

import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { acceptRun, runManaged } from '../lib/run.mjs';

const repoRoot = resolve(import.meta.dir, '..');
const tempDirs = [];

function createFixtureProject() {
  const container = realpathSync.native(mkdtempSync(join(tmpdir(), 'anth-docs-hint-')));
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
  writeFileSync(join(root, 'README.md'), '# Fixture\n');
  writeFileSync(join(root, '.anth-project.json'), JSON.stringify({
    version: 1,
    projectId: crypto.randomUUID(),
    checksApproved: true,
    signingRequired: false,
    protectedPaths: ['.anth-project.json'],
    checks: [{ id: 'test', command: 'bun', args: ['-e', 'process.exit(0)'], cwd: '.', timeoutMs: 30_000, required: true }],
  }, null, 2));
  runGit('add', '.');
  runGit('commit', '-m', 'init fixture');
  return root;
}

afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop(), { recursive: true, force: true });
});

describe('docs drift suggestion', () => {
  test('shared preferences and startup skill include non-mutating doc sync suggestion', () => {
    const prefs = readFileSync(join(repoRoot, 'shared', 'preferences.md'), 'utf8');
    const skill = readFileSync(join(repoRoot, 'shared', 'skills', 'anth', 'SKILL.md'), 'utf8');
    for (const content of [prefs, skill]) {
      expect(content).toContain('README.md');
      expect(content).toContain('AGENTS.md');
      expect(content).toContain('docs/architecture.md');
      expect(content).toContain('docs/HANDOFF.md');
      expect(content.toLowerCase()).toContain('suggest');
    }
  });

  test('status and accept include docsHint only when source changed without doc updates', async () => {
    const root = createFixtureProject();
    const queueCodeOnly = join(dirname(root), 'tasks-code.json');
    writeFileSync(queueCodeOnly, JSON.stringify({
      version: 1,
      tasks: [{
        id: 'code-only',
        title: 'Update source only',
        acceptance: ['value becomes 2'],
        paths: ['src/app.mjs'],
        checks: ['test'],
        dependsOn: [],
      }],
    }, null, 2));

    const codeStatus = await runManaged(
      { project: root, tasks: queueCodeOnly, branch: 'fix/code-only', approve: true },
      async ({ root: wt }) => {
        writeFileSync(join(wt, 'src', 'app.mjs'), 'export const value = 2;\n');
        return { status: 'responded', durationMs: 5 };
      },
    );
    expect(codeStatus.status).toBe('needs_review');
    expect(codeStatus.docsHint).toContain('README.md');

    const accepted = acceptRun(root, true);
    expect(accepted.humanAcceptance).toBe('accepted');
    expect(accepted.docsHint).toContain('README.md');

    // Run that includes a doc update omits docsHint
    const queueWithDocs = join(dirname(root), 'tasks-docs.json');
    writeFileSync(queueWithDocs, JSON.stringify({
      version: 1,
      tasks: [{
        id: 'with-docs',
        title: 'Update source and README',
        acceptance: ['value becomes 3 and README updated'],
        paths: ['src/app.mjs', 'README.md'],
        checks: ['test'],
        dependsOn: [],
      }],
    }, null, 2));

    const docsStatus = await runManaged(
      { project: root, tasks: queueWithDocs, branch: 'fix/code-only', approve: true, allowDirty: true },
      async ({ root: wt }) => {
        writeFileSync(join(wt, 'src', 'app.mjs'), 'export const value = 3;\n');
        writeFileSync(join(wt, 'README.md'), '# Fixture updated\n');
        return { status: 'responded', durationMs: 5 };
      },
    );
    expect(docsStatus.status).toBe('needs_review');
    expect(docsStatus.docsHint).toBeUndefined();
  });
});

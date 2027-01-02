import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { atomicJson } from '../lib/local.mjs';
import { stateDirectory } from '../lib/project.mjs';
import { formatReflectText, reflectProject } from '../lib/reflect.mjs';
import { writeTrace } from '../lib/traces.mjs';

const anthEntry = resolve(import.meta.dir, '..', 'anth.mjs');
const tempDirs = [];

function createFixtureRepo({ withAgents = true, withHandoff = false, withContract = true, withRuleTable = false } = {}) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'anth-reflect-')));
  tempDirs.push(root);
  const runGit = (...args) => {
    const res = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', windowsHide: true });
    if (res.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${res.stderr}`);
  };
  runGit('init', '-b', 'main');
  runGit('config', 'user.email', 'test@example.com');
  runGit('config', 'user.name', 'Anth Test');
  runGit('config', 'commit.gpgsign', 'false');

  if (withAgents) {
    const body = withRuleTable
      ? '# AGENTS\n\n| Rule | Enforced by |\n| --- | --- |\n| No em dashes | tests/crew.test.mjs |\n'
      : '# AGENTS\n\nProject notes.\n';
    writeFileSync(join(root, 'AGENTS.md'), body);
  }
  if (withHandoff) {
    mkdirSync(join(root, 'docs'), { recursive: true });
    writeFileSync(join(root, 'docs', 'HANDOFF.md'), '# Handoff\n');
  }
  if (withContract) {
    atomicJson(join(root, '.anth-project.json'), {
      version: 1,
      projectId: crypto.randomUUID(),
      checksApproved: true,
      signingRequired: false,
      protectedPaths: ['.anth-project.json'],
      checks: [{ id: 'test', command: process.execPath, args: ['-e', 'process.exit(0)'], cwd: '.', timeoutMs: 30_000, required: true }],
    });
  }
  writeFileSync(join(root, 'index.js'), 'export const x = 1;\n');
  runGit('add', '.');
  runGit('commit', '--no-verify', '-m', 'init');
  return root;
}

function runCli(...args) {
  return spawnSync(process.execPath, [anthEntry, ...args], { encoding: 'utf8', windowsHide: true });
}

afterEach(() => {
  while (tempDirs.length) {
    rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

describe('anth reflect brainmaxxing trace reflector', () => {
  test('handles empty trace state and reports post-compaction readiness without acquiring locks', () => {
    const root = createFixtureRepo({ withAgents: true, withHandoff: true, withContract: true, withRuleTable: true });
    const report = reflectProject({ projectDir: root });
    expect(report.readOnly).toBe(true);
    expect(report.scannedRuns).toBe(0);
    expect(report.scannedTraces).toBe(0);
    expect(report.postCompactReadiness.ready).toBe(true);
    expect(report.postCompactReadiness.files).toEqual({ agentsMd: true, handoffMd: true, projectContract: true });
    expect(report.postCompactReadiness.hasRuleTable).toBe(true);
    expect(report.postCompactReadiness.currentRun.status).toBe('no_run');
    expect(report.structuralChecks).toEqual([]);
    expect(report.ruleCandidates).toEqual([]);
    expect(report.oneOffs).toEqual([]);
    expect(existsSync(join(stateDirectory(root), 'run.lock'))).toBe(false);

    const text = formatReflectText(report);
    expect(text).toContain('Post-compaction readiness: READY');
    expect(text).toContain('Read-only report: no files were modified.');
    expect(text).not.toMatch(/[—–]/);
  });

  test('works on uninitialized Git repos and classifies recurring failures vs one-offs', () => {
    const root = createFixtureRepo({ withAgents: false, withHandoff: false, withContract: false });
    const dir = stateDirectory(root);
    const run1 = crypto.randomUUID();
    const run2 = crypto.randomUUID();

    // Run 1: interactive next lint config issue (1x -> immediate structural) + repeated test error + tool denial
    writeTrace(dir, run1, {
      invocation: 1, taskId: 'fix-a', attempt: 1, phase: 'task', role: 'frontend',
      trigger: 'check_failed', outcome: 'correcting',
      stream: { toolCalls: 2, deniedTools: 1, steps: [{ index: 1, kind: 'tool', name: 'run_command', denied: true }] },
      scope: { changedFiles: ['src/a.ts'], outOfScope: ['src/other.ts'], headChanged: true, indexChanged: false },
      checks: [
        { id: 'lint', status: 'failed', exitCode: 1, output: '? How would you like to configure ESLint?' },
        { id: 'test', status: 'failed', exitCode: 1, output: 'AssertionError: expected null for 2026-02-30' },
      ],
    });

    // Run 2: same test error (2x -> promotes to structural) + same outOfScope (2x) + timeout + 1x transient check failure
    writeTrace(dir, run2, {
      invocation: 1, taskId: 'fix-b', attempt: 1, phase: 'task', role: 'backend',
      trigger: 'attempt_timeout', outcome: 'blocked',
      scope: { changedFiles: [], outOfScope: ['src/other.ts'], headChanged: false, indexChanged: false },
      checks: [
        { id: 'test', status: 'failed', exitCode: 1, output: 'AssertionError: expected null for 2026-02-30' },
        { id: 'typecheck', status: 'failed', exitCode: 1, output: 'TS2322: transient mismatch' },
      ],
    });

    const report = reflectProject({ projectDir: root });
    expect(report.scannedRuns).toBe(2);
    expect(report.scannedTraces).toBe(2);
    expect(report.postCompactReadiness.ready).toBe(false);
    expect(report.postCompactReadiness.files.agentsMd).toBe(false);
    expect(report.postCompactReadiness.files.projectContract).toBe(false);

    const kinds = report.structuralChecks.map(item => item.kind);
    expect(kinds).toContain('check_failure');
    expect(kinds).toContain('tool_denied');
    expect(kinds).toContain('timeout');
    expect(kinds).toContain('out_of_scope');

    // Interactive lint error promoted immediately even at 1x
    const lintCheck = report.structuralChecks.find(item => item.kind === 'check_failure' && item.checkId === 'lint');
    expect(lintCheck.count).toBe(1);
    expect(lintCheck.proposal).toContain('non-interactive');

    // Repeated test error promoted at 2x
    const testCheck = report.structuralChecks.find(item => item.kind === 'check_failure' && item.checkId === 'test');
    expect(testCheck.count).toBe(2);
    expect(testCheck.runs).toBe(2);

    // Git drift promoted to Rule | Enforced by candidate
    expect(report.ruleCandidates.some(item => item.kind === 'git_drift')).toBe(true);

    // Single typecheck failure stayed in oneOffs
    expect(report.oneOffs.some(item => item.kind === 'check_failure' && item.checkId === 'typecheck')).toBe(true);
    expect(existsSync(join(dir, 'run.lock'))).toBe(false);
  });

  test('CLI reflect supports text, json, --limit, --help, rejects bad flags, and refuses symlinked traces', () => {
    const root = createFixtureRepo({ withAgents: true, withContract: true });

    const jsonCli = runCli('reflect', '--project', root, '--limit', '5', '--format', 'json');
    expect(jsonCli.status).toBe(0);
    const parsed = JSON.parse(jsonCli.stdout);
    expect(parsed.readOnly).toBe(true);
    expect(parsed.postCompactReadiness.ready).toBe(true);

    const textCli = runCli('reflect', '--project', root);
    expect(textCli.status).toBe(0);
    expect(textCli.stdout).toContain('Anth Archivist Reflection');
    expect(textCli.stdout).not.toMatch(/[—–]/);

    const badLimit = runCli('reflect', '--project', root, '--limit', '0');
    expect(badLimit.status).toBe(1);
    expect(badLimit.stderr).toContain('--limit');

    const misusedLimit = runCli('status', '--project', root, '--limit', '5');
    expect(misusedLimit.status).toBe(1);
    expect(misusedLimit.stderr).toContain('--limit is supported only by reflect');

    const help = runCli('reflect', '--help');
    expect(help.status).toBe(0);
    expect(help.stdout).toContain('bun anth.mjs reflect');

    // Symlinked traces root is refused
    const external = mkdtempSync(join(tmpdir(), 'anth-reflect-ext-'));
    tempDirs.push(external);
    const dir = stateDirectory(root);
    mkdirSync(dir, { recursive: true });
    symlinkSync(external, join(dir, 'traces'), process.platform === 'win32' ? 'junction' : 'dir');
    expect(() => reflectProject({ projectDir: root })).toThrow(/symlink|junction|link/i);
  });
});

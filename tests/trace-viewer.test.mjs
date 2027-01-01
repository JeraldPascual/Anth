import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { atomicJson } from '../lib/local.mjs';
import { stateDirectory } from '../lib/project.mjs';
import { runManaged } from '../lib/run.mjs';
import { formatTraceText, readTrace, writeTrace } from '../lib/traces.mjs';

const anthEntry = resolve(import.meta.dir, '..', 'anth.mjs');
const tempDirs = [];

function createFixtureProject() {
  const container = realpathSync.native(mkdtempSync(join(tmpdir(), 'anth-trace-viewer-')));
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
  writeFileSync(join(root, 'src', 'app.mjs'), 'export const value = 0;\n');
  writeFileSync(join(root, 'check.cjs'), "const v = require('fs').readFileSync('src/app.mjs','utf8'); if (!v.includes('= 1')) { console.error('expected value 1'); process.exit(1); }\n");
  atomicJson(join(root, '.anth-project.json'), {
    version: 1,
    projectId: crypto.randomUUID(),
    checksApproved: true,
    signingRequired: false,
    protectedPaths: ['.anth-project.json', 'check.cjs'],
    checks: [{ id: 'test', command: process.execPath, args: ['check.cjs'], cwd: '.', timeoutMs: 20_000, required: true }],
  });
  runGit('add', '.');
  runGit('commit', '--no-verify', '-m', 'init fixture');

  const queuePath = join(dirname(root), 'tasks.json');
  atomicJson(queuePath, {
    version: 1,
    tasks: [{
      id: 'fix-app',
      title: 'Set value to 1',
      acceptance: ['value equals 1'],
      paths: ['src/app.mjs'],
      checks: ['test'],
      dependsOn: [],
    }],
  });

  return { container, root, queuePath };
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

describe('anth trace viewer and headless check hint', () => {
  test('readTrace handles no_run and no_traces cleanly without acquiring locks', async () => {
    const { root, queuePath } = createFixtureProject();

    const noRun = readTrace({ projectDir: root });
    expect(noRun.found).toBe(false);
    expect(noRun.reason).toBe('no_run');
    expect(formatTraceText(noRun)).toContain('no_run');

    // Run with trace off -> run exists, zero traces
    const status = await runManaged(
      { project: root, tasks: queuePath, branch: 'fix/no-traces', approve: true, trace: 'off' },
      async ({ root: wtRoot }) => {
        writeFileSync(join(wtRoot, 'src', 'app.mjs'), 'export const value = 1;\n');
        return { status: 'responded', durationMs: 5 };
      },
    );
    expect(status.status).toBe('needs_review');

    const noTraces = readTrace({ projectDir: root });
    expect(noTraces.found).toBe(false);
    expect(noTraces.reason).toBe('no_traces');
    expect(noTraces.runId).toBe(status.runId);
    expect(formatTraceText(noTraces)).toContain('no_traces');
    expect(existsSync(join(stateDirectory(root), 'run.lock'))).toBe(false);
  });

  test('readTrace selects latest or explicit file, rejects traversal, and formatTraceText renders steps, denials, scope, and checks', () => {
    const { root } = createFixtureProject();
    const dir = stateDirectory(root);
    const runId = crypto.randomUUID();

    const first = writeTrace(dir, runId, {
      invocation: 1,
      taskId: 'fix-app',
      attempt: 1,
      phase: 'task',
      trigger: 'check_failed',
      outcome: 'correcting',
      model: 'gemini-helium-medium',
      branch: 'fix/viewer',
      agent: { status: 'responded', reason: null, durationMs: 1200, diagnostic: '' },
      stream: {
        eventCount: 4,
        truncatedEvents: 0,
        toolCalls: 2,
        deniedTools: 1,
        textChars: 0,
        textPreview: null,
        steps: [
          { index: 1, kind: 'tool', name: 'edit_file', target: 'src/app.mjs', denied: false, error: null },
          { index: 2, kind: 'tool', name: 'run_command', target: 'git push', denied: true, error: 'blocked by hook' },
        ],
      },
      scope: { changedFiles: ['src/app.mjs'], outOfScope: [], headChanged: false, indexChanged: false },
      checks: [{ id: 'test', required: true, status: 'failed', exitCode: 1, durationMs: 40, output: 'expected value 1' }],
    });
    expect(first.ok).toBe(true);

    const second = writeTrace(dir, runId, {
      invocation: 2,
      taskId: 'fix-app',
      attempt: 2,
      phase: 'task',
      trigger: 'always',
      outcome: 'verified',
      model: 'gemini-helium-medium',
      branch: 'fix/viewer',
      agent: { status: 'responded', reason: null, durationMs: 800, diagnostic: '' },
      stream: { eventCount: 2, truncatedEvents: 0, toolCalls: 1, deniedTools: 0, textChars: 0, textPreview: null, steps: [{ index: 1, kind: 'tool', name: 'edit_file', target: 'src/app.mjs', denied: false, error: null }] },
      scope: { changedFiles: ['src/app.mjs'], outOfScope: [], headChanged: false, indexChanged: false },
      checks: [{ id: 'test', required: true, status: 'passed', exitCode: 0, durationMs: 35, output: '' }],
    });
    expect(second.ok).toBe(true);

    // Default picks the latest file (002-...)
    const latest = readTrace({ projectDir: root, runId });
    expect(latest.found).toBe(true);
    expect(latest.file).toContain('002-fix-app-a2.json');
    expect(latest.availableFiles).toHaveLength(2);
    expect(latest.trace.attempt).toBe(2);

    // Explicit --file picks the first file
    const explicit = readTrace({ projectDir: root, runId, file: '001-fix-app-a1.json' });
    expect(explicit.found).toBe(true);
    expect(explicit.trace.attempt).toBe(1);

    const text = formatTraceText(explicit);
    expect(text).toContain(runId);
    expect(text).toContain('fix-app');
    expect(text).toContain('check_failed');
    expect(text).toContain('edit_file');
    expect(text).toContain('git push');
    expect(text).toContain('DENIED');
    expect(text).toContain('expected value 1');

    // Rejects path traversal and invalid runId
    expect(() => readTrace({ projectDir: root, runId, file: '../run.json' })).toThrow(/invalid|trace/i);
    expect(() => readTrace({ projectDir: root, runId: 'not-a-uuid' })).toThrow(/invalid/i);
  });

  test('CLI trace command supports text/json/last/file, rejects misused flags, and runManaged prompt includes targeted-check hint', async () => {
    const { root, queuePath } = createFixtureProject();
    let capturedPrompt = '';

    const status = await runManaged(
      { project: root, tasks: queuePath, branch: 'fix/trace-cli', approve: true, trace: 'always' },
      async ({ root: wtRoot, prompt }) => {
        capturedPrompt = prompt;
        writeFileSync(join(wtRoot, 'src', 'app.mjs'), 'export const value = 1;\n');
        return { status: 'responded', durationMs: 10 };
      },
    );
    expect(status.status).toBe('needs_review');

    // Headless prompt tells the agent to stick to fast targeted checks and let Anth run the full suite
    expect(capturedPrompt.toLowerCase()).toMatch(/targeted|full.*suite|controller.*independently/);
    expect(capturedPrompt.toLowerCase()).toContain('targeted');

    const textCli = runCli('trace', '--project', root, '--last');
    expect(textCli.status).toBe(0);
    expect(textCli.stdout).toContain(status.runId);

    const jsonCli = runCli('trace', '--project', root, '--format', 'json');
    expect(jsonCli.status).toBe(0);
    const parsed = JSON.parse(jsonCli.stdout);
    expect(parsed.found).toBe(true);
    expect(parsed.runId).toBe(status.runId);

    const badFormat = runCli('trace', '--project', root, '--format', 'csv');
    expect(badFormat.status).toBe(1);
    expect(badFormat.stderr).toContain('--format');

    const misusedFlag = runCli('status', '--project', root, '--last');
    expect(misusedFlag.status).toBe(1);
    expect(misusedFlag.stderr).toContain('--last');

    const help = runCli('trace', '--help');
    expect(help.status).toBe(0);
    expect(help.stdout).toContain('bun anth.mjs trace');
    expect(help.stdout).toContain('--format');

    const rootHelp = runCli('--help');
    expect(rootHelp.status).toBe(0);
    expect(rootHelp.stdout).toContain('trace');
  });
});

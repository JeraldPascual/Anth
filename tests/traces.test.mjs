import { afterEach, beforeEach, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeAgentStream, filterAgentEvents } from '../lib/agy.mjs';
import { atomicJson, readJson } from '../lib/local.mjs';
import { configName, git, stateDirectory } from '../lib/project.mjs';
import { executionReport, formatExecutionReport } from '../lib/report.mjs';
import { acceptRun, projectStatus, runManaged } from '../lib/run.mjs';
import { createTraceCollector, parseTraceMode, summarizeTraces, writeTrace } from '../lib/traces.mjs';

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let fixture;

beforeEach(() => {
  const base = mkdtempSync(join(tmpdir(), 'Anth trace '));
  const root = join(base, 'project with spaces');
  mkdirSync(root);
  git(root, ['init', '--initial-branch=main']);
  mkdirSync(join(base, 'empty-hooks'));
  git(root, ['config', 'core.hooksPath', join(base, 'empty-hooks')]);
  writeFileSync(join(root, 'src.cjs'), 'exports.value = 0;\n');
  writeFileSync(join(root, 'check.cjs'), "const v=require('./src.cjs').value;if(v!==1){console.error('expected 1, got '+v+' secret=sk-proj-1234567890abcdef12345');process.exit(1);}\n");
  const config = {
    version: 1,
    projectId: crypto.randomUUID(),
    checksApproved: true,
    signingRequired: false,
    protectedPaths: [configName, 'check.cjs'],
    checks: [{ id: 'value', command: process.execPath, args: ['check.cjs'], cwd: '.', timeoutMs: 20000, required: true }],
  };
  atomicJson(join(root, configName), config);
  git(root, ['add', '.']);
  git(root, ['-c', 'user.name=Anth fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '--no-verify', '-m', 'Baseline']);
  const queue = join(base, 'tasks.json');
  atomicJson(queue, {
    version: 1,
    tasks: [{ id: 'fix', title: 'Fix value', acceptance: ['value equals 1'], paths: ['src.cjs'], checks: ['value'], dependsOn: [] }],
  });
  fixture = { base, root, queue, config };
});

afterEach(() => {
  const rel = relative(resolve(tmpdir()), resolve(fixture.base));
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new Error('Unsafe cleanup path.');
  rmSync(fixture.base, { recursive: true, force: true });
});

const options = (extra = {}) => ({
  project: fixture.root,
  tasks: fixture.queue,
  approve: true,
  branch: 'fix/trace',
  totalTimeoutMs: 60000,
  ...extra,
});

function fix() {
  writeFileSync(join(fixture.root, 'src.cjs'), 'exports.value = 1;\n');
}

test('trace mode parser and CLI validation reject invalid modes or unsupported commands', () => {
  expect(parseTraceMode(undefined)).toBe('on-failure');
  expect(parseTraceMode(true)).toBe('always');
  expect(parseTraceMode('off')).toBe('off');
  expect(parseTraceMode('on-failure')).toBe('on-failure');
  expect(parseTraceMode('always')).toBe('always');
  expect(() => parseTraceMode('verbose')).toThrow('Unknown trace mode');

  const help = spawnSync(process.execPath, [join(repository, 'anth.mjs'), 'run', '--help'], { encoding: 'utf8', windowsHide: true });
  expect(help.status).toBe(0);
  expect(help.stdout).toContain('--trace [off|on-failure|always]');

  const badMode = spawnSync(process.execPath, [join(repository, 'anth.mjs'), 'run', '--project', fixture.root, '--tasks', fixture.queue, '--approve', '--trace', 'nope'], { encoding: 'utf8', windowsHide: true });
  expect(badMode.status).toBe(1);
  expect(badMode.stderr).toContain('Unknown trace mode');

  const wrongCmd = spawnSync(process.execPath, [join(repository, 'anth.mjs'), 'status', '--project', fixture.root, '--trace'], { encoding: 'utf8', windowsHide: true });
  expect(wrongCmd.status).toBe(1);
  expect(wrongCmd.stderr).toContain('--trace is supported by run');
});

test('filterAgentEvents collects redacted tool calls and denials without polluting stdout or failing on collector errors', () => {
  const collector = createTraceCollector();
  const events = [
    { event: 'step_update', step_update: { text_delta: 'Checking auth api_key=supersecret123 ' } },
    { event: 'step_update', step_update: { tool_info: { name: 'read_file', parameters: { Path: 'shared/skills/anth/SKILL.md', token: 'ghp_1234567890abcdefghij' } } } },
    { event: 'step_update', step_update: { tool_info: { name: 'run_command', parameters: { CommandLine: 'git push' }, error: { type: 'TOOL_ERROR', message: 'blocked by pre-tool hook' } } } },
    { event: 'result', result: { status: 'SUCCESS', conversation_id: 'conv-1', usage: { total_tokens: 42 } } },
  ];
  const bytes = Buffer.from(events.map(JSON.stringify).join('\n') + '\n');
  const filter = filterAgentEvents({ onTraceEvent: collector.record });
  const stdout = filter(bytes) + filter(null);

  expect(stdout).not.toContain('SKILL.md');
  expect(stdout).not.toContain('supersecret123');
  const decoded = decodeAgentStream({ code: 0, stdout, stderr: '' });
  expect(decoded.status).toBe('blocked');
  expect(decoded.reason).toBe('permission_denied');

  const snap = collector.snapshot();
  expect(snap.eventCount).toBe(4);
  expect(snap.toolCalls).toBe(2);
  expect(snap.deniedTools).toBe(1);
  expect(snap.textPreview).toContain('[redacted]');
  expect(snap.textPreview).not.toContain('supersecret123');
  expect(snap.steps[0]).toMatchObject({ kind: 'tool', name: 'read_file', target: 'shared/skills/anth/SKILL.md', denied: false });
  expect(snap.steps[1]).toMatchObject({ kind: 'tool', name: 'run_command', target: 'git push', denied: true });

  const resilient = filterAgentEvents({ onTraceEvent: () => { throw new Error('collector failure'); } });
  const resilientOut = resilient(Buffer.from(JSON.stringify(events[3]) + '\n')) + resilient(null);
  expect(decodeAgentStream({ code: 0, stdout: resilientOut, stderr: '' }).status).toBe('responded');
});

test('trace collector deduplicates start/finish tool_info updates without collapsing distinct calls', () => {
  const collector = createTraceCollector();
  // Keyed start + finish updates for one call (e.g. step_index or call_id)
  collector.record({ event: 'step_update', step_update: { step_index: 1, status: 'RUNNING', tool_info: { name: 'read_file', parameters: { Path: 'AGENTS.md' } } } });
  collector.record({ event: 'step_update', step_update: { step_index: 1, status: 'DONE', tool_info: { name: 'read_file', parameters: { Path: 'AGENTS.md' }, output: 'contents' } } });
  // Unkeyed start + finish pair (AGY 1.6.4 stream shape), followed by a genuinely separate second identical call
  collector.record({ event: 'step_update', step_update: { tool_info: { name: 'run_command', parameters: { CommandLine: 'bun test' } } } });
  collector.record({ event: 'step_update', step_update: { tool_info: { name: 'run_command', parameters: { CommandLine: 'bun test' }, output: 'fail' } } });
  collector.record({ event: 'step_update', step_update: { tool_info: { name: 'run_command', parameters: { CommandLine: 'bun test' } } } });
  collector.record({ event: 'step_update', step_update: { tool_info: { name: 'run_command', parameters: { CommandLine: 'bun test' }, error: { type: 'TOOL_ERROR', message: 'denied by hook' } } } });

  const snap = collector.snapshot();
  expect(snap.eventCount).toBe(6);
  expect(snap.toolCalls).toBe(3);
  expect(snap.deniedTools).toBe(1);
  expect(snap.steps).toHaveLength(3);
  expect(snap.steps[0]).toEqual({ index: 1, kind: 'tool', name: 'read_file', target: 'AGENTS.md', denied: false, error: null });
  expect(snap.steps[1]).toEqual({ index: 2, kind: 'tool', name: 'run_command', target: 'bun test', denied: false, error: null });
  expect(snap.steps[2]).toEqual({ index: 3, kind: 'tool', name: 'run_command', target: 'bun test', denied: true, error: 'TOOL_ERROR denied by hook' });
});

test('default on-failure mode writes zero traces on clean pass and captures only failed attempts on correction', async () => {
  const clean = await runManaged(options(), async ({ onTraceEvent }) => {
    expect(typeof onTraceEvent).toBe('function');
    onTraceEvent({ event: 'step_update', step_update: { tool_info: { name: 'edit_file', parameters: { Path: 'src.cjs' } } } });
    fix();
    return { status: 'responded', usage: { total_tokens: 10 } };
  });
  expect(clean.status).toBe('needs_review');
  expect(clean.traceMode).toBe('on-failure');
  expect(existsSync(join(stateDirectory(fixture.root), 'traces'))).toBe(false);
  const cleanReport = executionReport(fixture.root);
  expect(cleanReport.traces).toMatchObject({ mode: 'on-failure', capturedCount: 0, totalBytes: 0, problem: null, entries: [] });

  writeFileSync(join(fixture.root, 'src.cjs'), 'exports.value = 0;\n');
  let calls = 0;
  const corrected = await runManaged(options({ branch: 'fix/trace-corr', allowDirty: true }), async ({ onTraceEvent }) => {
    calls++;
    onTraceEvent({ event: 'step_update', step_update: { tool_info: { name: 'read_file', parameters: { Path: 'src.cjs' } } } });
    writeFileSync(join(fixture.root, 'src.cjs'), calls === 1 ? 'exports.value = 2;\n' : 'exports.value = 1;\n');
    return { status: 'responded', usage: { total_tokens: 15 } };
  });
  expect(corrected.status).toBe('needs_review');
  expect(calls).toBe(2);

  const report = executionReport(fixture.root);
  expect(report.traces.mode).toBe('on-failure');
  expect(report.traces.capturedCount).toBe(1);
  expect(report.traces.problem).toBeNull();
  expect(report.traces.entries[0]).toMatchObject({
    invocation: 1,
    taskId: 'fix',
    attempt: 1,
    phase: 'task',
    trigger: 'check_failed',
    outcome: 'correcting',
    toolCalls: 1,
    deniedTools: 0,
  });

  // Report stays strictly metadata-only: no absolute paths, raw secrets, or raw check outputs
  const serialized = JSON.stringify(report);
  expect(serialized).not.toContain(fixture.root.replaceAll('\\', '\\\\'));
  expect(serialized).not.toContain('expected 1, got');
  expect(serialized).not.toContain('sk-proj-');

  // Local trace file retains redacted check failure output and tool step
  const tracePath = join(stateDirectory(fixture.root), report.traces.entries[0].relativeFile);
  const traceData = readJson(tracePath);
  expect(traceData.checks[0].outputTail).toContain('expected 1, got 2');
  expect(traceData.checks[0].outputTail).toContain('[redacted]');
  expect(traceData.checks[0].outputTail).not.toContain('sk-proj-');
  expect(traceData.stream.steps[0].name).toBe('read_file');

  const markdown = formatExecutionReport(report, 'markdown');
  expect(markdown).toContain('Traces: mode on-failure; 1 captured');
  expect(markdown).toContain('| 1 | fix | 1 | task | check_failed | correcting | 1 | 0 |');
});

test('trace always mode captures passing attempts and final verification, while off mode captures nothing', async () => {
  const alwaysRun = await runManaged(options({ trace: 'always' }), async ({ onTraceEvent }) => {
    onTraceEvent({ event: 'step_update', step_update: { tool_info: { name: 'edit_file', parameters: { Path: 'src.cjs' } } } });
    fix();
    return { status: 'responded', usage: { total_tokens: 12 } };
  });
  expect(alwaysRun.status).toBe('needs_review');
  expect(alwaysRun.traceMode).toBe('always');
  const alwaysReport = executionReport(fixture.root);
  expect(alwaysReport.traces.mode).toBe('always');
  expect(alwaysReport.traces.capturedCount).toBe(2);
  expect(alwaysReport.traces.entries.map(e => `${e.phase}:${e.trigger}`)).toEqual(['task:always', 'final:always']);

  writeFileSync(join(fixture.root, 'src.cjs'), 'exports.value = 0;\n');
  const offRun = await runManaged(options({ branch: 'fix/trace-off', allowDirty: true, trace: 'off', maxAttempts: 1 }), async ({ onTraceEvent }) => {
    expect(onTraceEvent).toBeUndefined();
    writeFileSync(join(fixture.root, 'src.cjs'), 'exports.value = 2;\n');
    return { status: 'responded' };
  });
  expect(offRun.status).toBe('blocked');
  expect(offRun.traceMode).toBe('off');
  const offReport = executionReport(fixture.root);
  expect(offReport.traces).toMatchObject({ mode: 'off', capturedCount: 0, totalBytes: 0, problem: null, entries: [] });
});

test('scope violation and hard trace size cap are recorded and truncated safely', async () => {
  const blocked = await runManaged(options({ trace: 'on-failure' }), async () => {
    writeFileSync(join(fixture.root, 'unrelated.txt'), 'out of scope\n');
    return { status: 'responded' };
  });
  expect(blocked.status).toBe('blocked');
  const report = executionReport(fixture.root);
  expect(report.traces.capturedCount).toBe(1);
  expect(report.traces.entries[0].trigger).toBe('scope_or_contract_changed');
  const traceData = readJson(join(stateDirectory(fixture.root), report.traces.entries[0].relativeFile));
  expect(traceData.scope.outOfScope).toContain('unrelated.txt');

  // Verify 256 KiB hard cap on oversized synthetic trace writes
  const dir = stateDirectory(fixture.root);
  const bigSteps = Array.from({ length: 200 }, (_, i) => ({
    index: i + 1, kind: 'tool', name: 'read_file', target: 'x'.repeat(256), denied: false, error: 'e'.repeat(512),
  }));
  const bigChecks = Array.from({ length: 120 }, (_, i) => ({
    id: `c${i}`, required: true, status: 'failed', exitCode: 1, durationMs: 5, output: 'z'.repeat(4000),
  }));
  const written = writeTrace(dir, blocked.runId, {
    invocation: 2, taskId: 'fix', attempt: 2, phase: 'task', trigger: 'check_failed', outcome: 'failed',
    stream: { eventCount: 200, truncatedEvents: 0, toolCalls: 200, deniedTools: 0, textChars: 50000, textPreview: 't'.repeat(2048), steps: bigSteps },
    checks: bigChecks,
  });
  expect(written.ok).toBe(true);
  expect(written.bytes).toBeLessThanOrEqual(256 * 1024);
  const saved = readJson(join(dir, written.relativeFile));
  expect(saved.truncated).toBe(true);
});

test('obstructed or corrupt traces never block verification or human acceptance and resume preserves trace mode', async () => {
  const dir = stateDirectory(fixture.root);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'traces'), 'Unmanaged file; preserve it.');

  const result = await runManaged(options({ trace: 'always' }), async () => {
    fix();
    return { status: 'responded', usage: { total_tokens: 5 } };
  });
  expect(result.status).toBe('needs_review');
  expect(readFileSync(join(dir, 'traces'), 'utf8')).toBe('Unmanaged file; preserve it.');
  const report = executionReport(fixture.root);
  expect(report.summary.eventWarning).toBe('trace_archive_unavailable');
  expect(report.traces.problem).toBe('invalid_or_unreadable');
  expect(acceptRun(fixture.root, true).humanAcceptance).toBe('accepted');

  // Remove blocker and verify corrupt trace file degrades gracefully in summarizeTraces
  rmSync(join(dir, 'traces'));
  mkdirSync(join(dir, 'traces', result.runId), { recursive: true });
  writeFileSync(join(dir, 'traces', result.runId, '001-fix-a1.json'), '{corrupt');
  expect(summarizeTraces(dir, result.runId, 'always').problem).toBe('invalid_or_unreadable');
  expect(projectStatus(fixture.root).humanAcceptance).toBe('accepted');

  // Resume preserves originally approved trace mode and appends sequentially without overwriting
  writeFileSync(join(fixture.root, 'src.cjs'), 'exports.value = 0;\n');
  let attempt = 0;
  const first = await runManaged(options({ branch: 'fix/trace-resume', allowDirty: true, trace: 'always', maxAttempts: 2, maxInvocations: 1 }), async () => {
    attempt++;
    writeFileSync(join(fixture.root, 'src.cjs'), 'exports.value = 2;\n');
    return { status: 'responded' };
  });
  expect(first.status).toBe('blocked');
  const tracesDir = join(dir, 'traces', first.runId);
  const beforeFiles = readdirSync(tracesDir).sort();
  expect(beforeFiles).toEqual(['001-fix-a1.json']);

  const resumed = await runManaged({ project: fixture.root, resume: true, trace: 'off' }, async () => {
    attempt++;
    fix();
    return { status: 'responded' };
  });
  expect(resumed.status).toBe('blocked');
  expect(resumed.traceMode).toBe('always');
  expect(readdirSync(tracesDir).sort()).toEqual(beforeFiles);
});

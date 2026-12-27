import { test, expect, afterAll } from 'bun:test';
import { mkdtempSync, readFileSync, writeFileSync, appendFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, relative, isAbsolute } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createFixture, evaluateArm } from '../evaluation/scenarios.mjs';
import { calculateMetrics, elapsedChart, toCsv } from '../lib/metrics.mjs';
import { executionReport, formatExecutionReport } from '../lib/report.mjs';
import { readEvents } from '../lib/events.mjs';
import { stateDirectory } from '../lib/project.mjs';
import { runManaged, acceptRun } from '../lib/run.mjs';
import { hash } from '../lib/local.mjs';

const temporaryRoots = [];
function temporary(label) {
  const root = mkdtempSync(join(tmpdir(), label));
  temporaryRoots.push(root);
  return root;
}
afterAll(() => {
  for (const root of temporaryRoots) {
    const path = relative(resolve(tmpdir()), resolve(root));
    if (!path || path.startsWith('..') || isAbsolute(path)) throw new Error('Unsafe test cleanup.');
    rmSync(root, { recursive: true, force: true });
  }
});

test('metrics use measured populations, weighted counts and unavailable denominators', () => {
  const metrics = calculateMetrics([{ verifiedTasks: 1, approvedTasks: 2, elapsedMs: 10, totalTokens: null }, { verifiedTasks: 3, approvedTasks: 3, elapsedMs: 30, totalTokens: 12 }]);
  expect(metrics.verifiedCompletionRate.value).toBe(4 / 5);
  expect(metrics.timePerVerifiedTask.value).toBe(10);
  expect(metrics.tokensPerVerifiedTask.value).toBe(4);
  expect(metrics.tokensPerVerifiedTask.excludedTrials).toBe(1);
  expect(metrics.falseCompletionRate.value).toBeNull();
  expect(calculateMetrics([{ verifiedTasks: 0, approvedTasks: 0 }]).verifiedCompletionRate.value).toBeNull();
  expect(() => calculateMetrics([{ verifiedTasks: 2, approvedTasks: 1 }])).toThrow();
  const all = calculateMetrics([{ approvedTasks: 4, verifiedTasks: 3, attemptedTasks: 4, firstPassTasks: 2,
    falseCompletions: 1, completionClaims: 2, regressions: 1, regressionOpportunities: 4,
    correctedTasks: 1, correctionEligibleTasks: 2, humanInterventions: 2, interventionFreeTasks: 2,
    recoveryAttempts: 2, successfulRecoveries: 1, elapsedMs: 30, totalTokens: 60, orchestrationMs: 5,
    serialMs: 20, parallelMs: 10, successfulReconstructions: 1, reconstructionAttempts: 2, scopeViolations: 1, invocations: 5 }]);
  expect(Object.fromEntries(Object.entries(all).map(([name, metric]) => [name, metric.value]))).toEqual({
    verifiedCompletionRate: 0.75, firstPassVerificationRate: 0.5, falseCompletionRate: 0.5, regressionRate: 0.25,
    correctionSuccessRate: 0.5, interventionsPerTask: 0.5, interventionFreeCompletionRate: 0.5,
    recoverySuccessRate: 0.5, timePerVerifiedTask: 10, tokensPerVerifiedTask: 20, parallelSpeedup: 2,
    contextReconstructionSuccessRate: 0.5, scopeViolationRate: 0.2, harnessExecutionOverhead: 5,
  });
});

test('exports escape cells and XML; fixture timing is excluded from live charts', () => {
  expect(toCsv([{ a: '=CMD()', b: 'a,"b' }], ['a', 'b'])).toContain('"\'=CMD()"');
  expect(toCsv([{ a: 'a,"b' }], ['a'])).toContain('"a,""b"');
  const svg = elapsedChart([{ scenario: '<script>', arm: 'direct', evidenceKind: 'live', elapsedMs: 10 }, { scenario: 'not-live', arm: 'anth', evidenceKind: 'fixture', elapsedMs: 100 }]);
  expect(svg).toContain('&lt;script&gt;');
  expect(svg).not.toContain('not-live');
  expect(svg).toBe(elapsedChart([{ scenario: '<script>', arm: 'direct', evidenceKind: 'live', elapsedMs: 10 }]));
});

test('evaluation refuses unapproved live calls and existing output before mutation', () => {
  const base = temporary('Anth evaluation guard '), output = join(base, 'not created');
  for (const args of [['--live'], ['--fixtures', '--live', '--approve-live', '--model', 'unused']]) {
    const result = spawnSync(process.execPath, ['evaluation/evaluate.mjs', ...args, '--output', output], { encoding: 'utf8', windowsHide: true });
    expect(result.status).toBe(1);
    expect(existsSync(output)).toBe(false);
  }
  const existing = spawnSync(process.execPath, ['evaluation/evaluate.mjs', '--fixtures', '--output', base], { encoding: 'utf8', windowsHide: true });
  expect(existing.status).toBe(1);
  expect(existing.stderr).toContain('already exists');
});

test('correction journal records failures and report reads preserve all evidence', async () => {
  const base = temporary('Anth evidence ');
  const fixture = createFixture(base, 'correction', 'correction');
  const row = await evaluateArm(fixture, 'anth');
  expect(row.expectationsMet).toBe(true);
  expect(row.firstPassTasks).toBe(0);
  expect(row.correctedTasks).toBe(1);
  const report = executionReport(fixture.root);
  expect(report.journal.complete).toBe(true);
  expect(report.journal.events.filter(event => event.type === 'invocation_finished')).toHaveLength(2);
  expect(report.journal.events.some(event => event.type === 'verification_result' && event.data.status === 'failed')).toBe(true);
  expect(report.metrics.falseCompletionRate.value).toBeNull();
  expect(report.metrics.interventionsPerTask.value).toBeNull();
  const directory = stateDirectory(fixture.root), state = join(directory, 'run.json');
  const journal = join(directory, report.journal.relativeFile);
  const hashes = [hash(readFileSync(state)), hash(readFileSync(journal))];
  const serialized = JSON.stringify(report);
  expect(serialized).not.toContain(fixture.root.replaceAll('\\', '\\\\'));
  expect(serialized).not.toContain('exports.value');
  expect(serialized).not.toContain('verify.cjs');
  for (const format of ['json', 'markdown', 'csv']) expect(formatExecutionReport(executionReport(fixture.root), format).length).toBeGreaterThan(50);
  const cli = spawnSync(process.execPath, ['anth.mjs', 'report', '--project', fixture.root, '--format', 'json'], { encoding: 'utf8', windowsHide: true });
  expect(cli.status).toBe(0);
  expect(JSON.parse(cli.stdout).journal.complete).toBe(true);
  expect([hash(readFileSync(state)), hash(readFileSync(journal))]).toEqual(hashes);
  appendFileSync(journal, '{bad');
  expect(readEvents(directory, report.summary.runId).problem).toBe('invalid_or_unreadable');
  expect(executionReport(fixture.root).metrics.firstPassVerificationRate.value).toBeNull();
});

test('resume appends recovery evidence and a refused resume leaves it unchanged', async () => {
  const base = temporary('Anth recovery evidence ');
  const fixture = createFixture(base, 'resume', 'interruption-recovery');
  const row = await evaluateArm(fixture, 'anth');
  expect(row.expectationsMet).toBe(true);
  expect(row.totalTokens).toBe(8);
  const report = executionReport(fixture.root);
  expect(report.journal.complete).toBe(true);
  expect(report.metrics.recoverySuccessRate.value).toBe(1);
  const journal = join(stateDirectory(fixture.root), report.journal.relativeFile), before = hash(readFileSync(journal));
  writeFileSync(join(fixture.root, 'a.cjs'), 'exports.value = 2;\n');
  await expect(runManaged({ project: fixture.root, resume: true }, async () => { throw new Error('must not invoke'); })).rejects.toThrow();
  expect(hash(readFileSync(journal))).toBe(before);
});

test('legacy runs report unavailable journal instead of fabricated zero metrics', async () => {
  const base = temporary('Anth legacy evidence ');
  const fixture = createFixture(base, 'legacy', 'small-bug');
  const { unlinkSync } = await import('node:fs');
  await evaluateArm(fixture, 'anth');
  const report = executionReport(fixture.root);
  unlinkSync(join(stateDirectory(fixture.root), report.journal.relativeFile));
  const legacy = executionReport(fixture.root);
  expect(legacy.journal.problem).toBe('unavailable');
  expect(legacy.metrics.firstPassVerificationRate.value).toBeNull();
  expect(legacy.metrics.verifiedCompletionRate.value).toBe(1);
});

test('a broken journal does not block authoritative verification; acceptance stays separate', async () => {
  const base = temporary('Anth failed journal ');
  const fixture = createFixture(base, 'broken-journal', 'small-bug');
  const directory = stateDirectory(fixture.root);
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, 'events'), 'Unmanaged file; preserve it.');
  const row = await evaluateArm(fixture, 'anth');
  expect(row.expectationsMet).toBe(true);
  expect(row.firstPassTasks).toBeNull();
  const report = executionReport(fixture.root);
  expect(report.summary.status).toBe('needs_review');
  expect(report.summary.eventWarning).toBe('event_journal_unavailable');
  expect(readFileSync(join(directory, 'events'), 'utf8')).toBe('Unmanaged file; preserve it.');
  expect(acceptRun(fixture.root, true).humanAcceptance).toBe('accepted');
  expect(executionReport(fixture.root).summary.humanAcceptance).toBe('accepted');
});

test('human acceptance appends an event without rewriting verification history', async () => {
  const fixture = createFixture(temporary('Anth acceptance evidence '), 'acceptance', 'small-bug');
  await evaluateArm(fixture, 'anth');
  const before = executionReport(fixture.root);
  acceptRun(fixture.root, true);
  const after = executionReport(fixture.root);
  expect(after.journal.events.slice(0, -1)).toEqual(before.journal.events);
  expect(after.journal.events.at(-1).type).toBe('human_acceptance');
  expect(after.journal.complete).toBe(true);
  expect(after.metrics.interventionsPerTask.value).toBeNull();
});

test('no-run and integrity-alert reports stay readable without trusting blocked state', () => {
  const fixture = createFixture(temporary('Anth blocked report '), 'blocked-report', 'small-bug');
  expect(executionReport(fixture.root).journal.problem).toBe('no_run');
  const directory = stateDirectory(fixture.root);
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, 'state-alert.json'), '{}');
  writeFileSync(join(directory, 'run.json'), 'invalid state must not be parsed');
  const report = executionReport(fixture.root);
  expect(report.summary.status).toBe('blocked');
  expect(report.journal.problem).toBe('state_tampered');
  expect(report.metrics.verifiedCompletionRate.value).toBeNull();
  expect(formatExecutionReport(report, 'markdown')).toContain('blocked');
});

import { afterEach, beforeEach, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { acquireLock, atomicJson, hash, hashFile, plainPath, processAlive, readJson } from '../lib/local.mjs';
import { configName, countWorkingTreeFiles, git, initialize, isValidBranchName, LARGE_REPO_WARN_THRESHOLD, largeRepoWarning, loadProject, stateDirectory, verify, workingTree } from '../lib/project.mjs';
import { acceptRun, archiveRun, formatFeedback, projectStatus, runManaged } from '../lib/run.mjs';
import { readTrace } from '../lib/traces.mjs';
import { decodeAgentResult, decodeAgentStream, filterAgentEvents } from '../lib/agy.mjs';
import { runProcess } from '../lib/process.mjs';
import { readinessHook } from '../lib/agy-hook.mjs';

let fixture;
beforeEach(() => {
  const root = mkdtempSync(join(tmpdir(), 'Anth project '));
  const project = join(root, 'project with spaces');
  mkdirSync(project);
  git(project, ['init', '--initial-branch=main']);
  for (const name of ['a', 'b', 'c']) writeFileSync(join(project, `${name}.cjs`), 'exports.value = 0;\n');
  writeFileSync(join(project, 'verify.cjs'), "const {value}=require('./'+process.argv[2]);process.exit(value===1?0:1);\n");
  const config = {
    version: 1, projectId: crypto.randomUUID(), checksApproved: true, signingRequired: false,
    protectedPaths: [configName, 'verify.cjs'],
    checks: ['a', 'b', 'c'].map(id => ({ id, command: process.execPath, args: ['verify.cjs', `${id}.cjs`], cwd: '.', timeoutMs: 2000, required: true })),
  };
  atomicJson(join(project, configName), config);
  const tasks = ['a', 'b', 'c'].map(id => ({ id, title: `Fix ${id}`, acceptance: [`${id} returns 1`], paths: [`${id}.cjs`], checks: [id], dependsOn: [] }));
  const queue = join(root, 'tasks.json');
  atomicJson(queue, { version: 1, tasks });
  fixture = { root, project, config, tasks, queue };
});
afterEach(() => {
  if (relative(resolve(tmpdir()), fixture.root).startsWith('..')) throw new Error('Unsafe fixture cleanup.');
  rmSync(fixture.root, { recursive: true, force: true });
});

function options(extra = {}) {
  return { project: fixture.project, tasks: fixture.queue, approve: true, branch: 'fix/fixture', allowDirty: true, ...extra };
}
function fixed(name) { writeFileSync(join(fixture.project, `${name}.cjs`), 'exports.value = 1;\n'); }
function runFile() { return join(stateDirectory(fixture.project), 'run.json'); }

test('observed token threshold prevents another invocation and remains fixed on resume', async () => {
  let calls = 0;
  const agent = async ({ prompt }) => { calls++; fixed(/Task ([abc]):/.exec(prompt)[1]); return { status: 'responded', usage: { total_tokens: 7 } }; };
  const first = await runManaged(options({ maxObservedTokens: 5 }), agent);
  expect(calls).toBe(1);
  expect(first.tasks[0].status).toBe('verified');
  expect(first.tasks[1].reason).toBe('observed_token_limit');
  expect(first.usage.observedTotalTokens).toBe(7);
  expect(first.status).toBe('blocked');
  const resumed = await runManaged({ project: fixture.project, resume: true, maxObservedTokens: 1000 }, agent);
  expect(calls).toBe(1);
  expect(resumed.limits.maxObservedTokens).toBe(5);
});

test('missing total-token usage blocks continuation when an observed token threshold is approved', async () => {
  let calls = 0;
  const report = await runManaged(options({ maxObservedTokens: 100 }), async ({ prompt }) => {
    calls++; fixed(/Task ([abc]):/.exec(prompt)[1]); return { status: 'responded', usage: { input_tokens: 2 } };
  });
  expect(calls).toBe(1);
  expect(report.tasks[1].reason).toBe('token_usage_unavailable');
  expect(report.usage.tokenUsageComplete).toBe(false);
  expect(report.status).toBe('blocked');
});

test('valid observed usage permits work below threshold without double-counting other token fields', async () => {
  const report = await runManaged(options({ maxObservedTokens: 100 }), async ({ prompt }) => {
    fixed(/Task ([abc]):/.exec(prompt)[1]); return { status: 'responded', usage: { total_tokens: 4, input_tokens: 3, output_tokens: 1, cache_read_tokens: 20 } };
  });
  expect(report.status).toBe('needs_review');
  expect(report.usage.observedTotalTokens).toBe(12);
  expect(report.usage.tokenUsageComplete).toBe(true);
});

test('invalid observed token thresholds are refused before execution', async () => {
  for (const maxObservedTokens of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    await expect(runManaged(options({ maxObservedTokens }), async () => { throw new Error('Must not invoke'); })).rejects.toThrow('Invalid');
  }
});

test.skipIf(spawnSync('python', ['--version']).status !== 0)('a second Python stack uses its own real checks without copying the controller or sharing state', async () => {
  const second = join(fixture.root, 'Python project'); mkdirSync(second);
  git(second, ['init', '--initial-branch=main']);
  writeFileSync(join(second, 'calculator.py'), 'def add(a, b):\n    return a + b\n');
  writeFileSync(join(second, 'test_calculator.py'), 'import unittest\nfrom calculator import add\nclass CalculatorTests(unittest.TestCase):\n    def test_sum(self):\n        self.assertEqual(add(2, 3), 5)\n');
  initialize(second, false);
  const path = join(second, configName);
  atomicJson(path, { ...readJson(path), checksApproved: true, checks: [{ id: 'unittest', command: 'python', args: ['-B', '-m', 'unittest'], cwd: '.', timeoutMs: 5000, required: true }] });
  expect((await verify(loadProject(second), ['unittest'])).status).toBe('passed');
  writeFileSync(join(second, 'calculator.py'), 'def add(a, b):\n    return a - b\n');
  expect((await verify(loadProject(second), ['unittest'])).status).toBe('failed');
  const originalState = await runManaged(options(), async ({ prompt }) => { fixed(/Task ([abc]):/.exec(prompt)[1]); return { status: 'responded' }; });
  expect(projectStatus(second).status).toBe('no_run');
  expect(projectStatus(fixture.project).runId).toBe(originalState.runId);
  expect(stateDirectory(second)).not.toBe(stateDirectory(fixture.project));
  expect(existsSync(join(second, 'anth.mjs'))).toBe(false);
});

test('init preview writes nothing; repeated init preserves existing custom instructions and configuration', () => {
  const empty = join(fixture.root, 'empty'); mkdirSync(empty);
  git(empty, ['init', '--initial-branch=main']);
  writeFileSync(join(empty, 'AGENTS.md'), 'My project instructions.');
  const before = readdirSync(empty);
  initialize(empty, true);
  expect(readdirSync(empty)).toEqual(before);
  initialize(empty, false);
  const original = readFileSync(join(empty, configName));
  initialize(empty, false);
  expect(readFileSync(join(empty, configName))).toEqual(original);
  expect(readFileSync(join(empty, 'AGENTS.md'), 'utf8')).toBe('My project instructions.');
  expect(readJson(join(empty, configName)).checks).toHaveLength(0);
});

test('init from a subfolder finds the Git root and refuses a non-repository without writing', () => {
  const nested = join(fixture.project, 'nested with spaces'); mkdirSync(nested);
  const config = join(fixture.project, configName), original = readFileSync(config);
  initialize(nested, true);
  initialize(nested, false);
  expect(readFileSync(config)).toEqual(original);
  expect(existsSync(join(nested, configName))).toBe(false);
  expect(() => initialize(fixture.root, false)).toThrow('Git command failed');
  expect(existsSync(join(fixture.root, configName))).toBe(false);
});

test('verification captures real failures, passes, timeout, and changed source', async () => {
  const project = loadProject(fixture.project);
  expect((await verify(project, ['a'])).status).toBe('failed');
  fixed('a');
  const passed = await verify(project, ['a']);
  expect(passed.status).toBe('passed');
  expect(passed.results[0].exitCode).toBe(0);
  project.config.checks[0] = { ...project.config.checks[0], args: ['-e', 'setInterval(()=>{},1000)'], timeoutMs: 100 };
  const timed = await verify(project, ['a']);
  expect(timed.status).toBe('failed'); expect(timed.results[0].status).toBe('timeout');
  project.config.checks[0] = { ...project.config.checks[0], args: ['-e', "require('fs').writeFileSync('a.cjs','exports.value=2')"], timeoutMs: 1000 };
  expect((await verify(project, ['a'])).sourceChangedDuringChecks).toBe(true);
});

test('three related tasks are verified independently with final recheck and persistent report', async () => {
  let calls = 0;
  const report = await runManaged(options(), async ({ prompt }) => {
    calls++;
    const id = /Task ([abc]):/.exec(prompt)[1]; fixed(id);
    return { status: 'responded', usage: { input_tokens: 2 } };
  });
  expect(calls).toBe(3); expect(report.status).toBe('needs_review');
  expect(report.usage).toEqual({ observed: { input_tokens: 6 }, responsesWithUsage: 3, complete: true });
  expect(report.tasks.every(task => task.status === 'verified')).toBe(true);
  expect(report.humanAcceptance).toBe('pending');
  expect(readJson(runFile()).finalEvidence.status).toBe('passed');
  expect(git(fixture.project, ['branch', '--show-current'])).toBe('fix/fixture');
  expect(projectStatus(fixture.project)).toEqual(report);
  const statusCommand = spawnSync(process.execPath, [fileURLToPath(new URL('../anth.mjs', import.meta.url)), 'status', '--project', fixture.project], { encoding: 'utf8' });
  expect(statusCommand.status).toBe(0);
  expect(JSON.parse(statusCommand.stdout).runId).toBe(report.runId);
  expect(acceptRun(fixture.project, true).humanAcceptance).toBe('accepted');
  writeFileSync(join(fixture.project, 'a.cjs'), 'exports.value=2;');
  expect(projectStatus(fixture.project).humanAcceptance).toBe('stale');
});

test('a new approved follow-up retains earlier work and archives its evidence without inheriting acceptance', async () => {
  atomicJson(fixture.queue, { version: 1, tasks: [fixture.tasks[0]] });
  const first = await runManaged(options(), async () => { fixed('a'); return { status: 'responded' }; });
  acceptRun(fixture.project, true);
  const previous = readFileSync(runFile());
  const previousSource = readFileSync(join(fixture.project, 'a.cjs'));
  const followup = { ...fixture.tasks[1], checks: ['a', 'b'] };
  atomicJson(fixture.queue, { version: 1, tasks: [followup] });
  const next = await runManaged(options(), async () => { fixed('b'); return { status: 'responded' }; });
  expect(next.status).toBe('needs_review');
  expect(next.runId).not.toBe(first.runId);
  expect(next.branch).toBe(first.branch);
  expect(next.humanAcceptance).toBe('pending');
  expect(next.tasks[0].checks.map(check => check.id)).toEqual(['a', 'b']);
  expect(readFileSync(join(fixture.project, 'a.cjs'))).toEqual(previousSource);
  expect(readFileSync(join(stateDirectory(fixture.project), `run-${first.runId}.json`))).toEqual(previous);
});

test('readiness hook reports accepted state and retained failures without taking a writer lock or changing files', async () => {
  fixture.config.checks[1].required = false;
  atomicJson(join(fixture.project, configName), fixture.config);
  atomicJson(fixture.queue, { version: 1, tasks: [{ ...fixture.tasks[0], checks: ['a', 'b'] }] });
  await runManaged(options(), async () => { fixed('a'); return { status: 'responded' }; });
  acceptRun(fixture.project, true);
  const before = readFileSync(runFile());
  const release = acquireLock(join(stateDirectory(fixture.project), 'run.lock'));
  try {
    const message = readinessHook(fixture.project).injectSteps[0].systemMessage.systemMessage;
    expect(message).toContain('"humanAcceptance":"accepted"');
    expect(message).toContain('"id":"b","status":"failed"');
    expect(message).toContain('grants no permission');
    expect(readFileSync(runFile())).toEqual(before);
  } finally { release(); }
  const empty = join(fixture.root, 'no managed project'); mkdirSync(empty);
  expect(readinessHook(empty)).toEqual({});
  expect(readdirSync(empty)).toEqual([]);
  writeFileSync(join(fixture.project, configName), '{');
  expect(readinessHook(fixture.project).injectSteps[0].systemMessage.systemMessage).toContain('status unavailable');
  expect(readFileSync(runFile())).toEqual(before);
});

test('the installed AGY headless auto-denial notice overrides a successful JSON envelope', () => {
  const result = decodeAgentResult({ code: 0, stdout: JSON.stringify({ status: 'SUCCESS' }),
    stderr: 'agy: no output produced — a tool required the "command" permission that headless mode cannot prompt for, so it was auto-denied.' });
  expect(result.status).toBe('blocked');
  expect(result.reason).toBe('permission_denied');
});

test('streamed hook denials override success while tool contents and response text are discarded', () => {
  const events = [
    { event: 'step_update', step_update: { text_delta: 'DISCARD_TEXT_é' } },
    { event: 'step_update', step_update: { tool_info: { parameters: 'DISCARD_PARAMETERS', output: 'DISCARD_OUTPUT', error: { type: 'TOOL_ERROR', message: 'tool call denied by pre-tool hook' } } } },
    { event: 'result', result: { status: 'SUCCESS', response: 'DISCARD_RESPONSE', usage: { input_tokens: 3 } } },
  ];
  const bytes = Buffer.from(events.map(JSON.stringify).join('\n'));
  const filter = filterAgentEvents();
  let stdout = '';
  for (let index = 0; index < bytes.length; index++) stdout += filter(bytes.subarray(index, index + 1));
  stdout += filter(null);
  expect(stdout).not.toContain('DISCARD');
  const result = decodeAgentStream({ code: 0, stdout, stderr: '' });
  expect(result.status).toBe('blocked'); expect(result.reason).toBe('permission_denied');
  expect(result.usage).toEqual({ input_tokens: 3 });
});

test('malformed, oversized or ambiguous agent streams cannot pass', () => {
  expect(() => filterAgentEvents()(Buffer.from('invalid\n'))).toThrow();
  expect(() => filterAgentEvents()(Buffer.alloc(1_048_577, 120))).toThrow('output limit');
  const success = JSON.stringify({ event: 'result', result: { status: 'SUCCESS' } });
  for (const stdout of ['', success + '\n' + success, 'invalid']) {
    expect(decodeAgentStream({ code: 0, stdout, stderr: '' }).status).toBe('blocked');
  }
});

test('process output filtering handles large streams and refuses filter failures', async () => {
  const command = "for(let i=0;i<200;i++)console.log(JSON.stringify({event:'step_update',step_update:{text_delta:'x'.repeat(1000)}}));console.log(JSON.stringify({event:'result',result:{status:'SUCCESS'}}));";
  const result = await runProcess(process.execPath, ['-e', command], { cwd: fixture.project, timeoutMs: 5000, filterStdout: filterAgentEvents() });
  expect(result.overflow).toBe(false);
  expect(result.stdout.length).toBeLessThan(200);
  expect(decodeAgentStream(result).status).toBe('responded');
  const failed = await runProcess(process.execPath, ['-e', "console.log('bad output')"], { cwd: fixture.project, timeoutMs: 5000, filterStdout: () => { throw new Error('Fixture parser failure'); } });
  expect(failed.error).toBe('output_processing_failed');
  expect(decodeAgentStream(failed).status).toBe('blocked');
});

test('false done and permanent failure exhaust a bounded budget without a verified status', async () => {
  atomicJson(fixture.queue, { version: 1, tasks: [fixture.tasks[0]] });
  let calls = 0;
  const report = await runManaged(options({ maxAttempts: 2 }), async () => {
    calls++; writeFileSync(join(fixture.project, 'a.cjs'), `exports.value = ${calls + 2};`);
    return { status: 'responded' };
  });
  expect(calls).toBe(2); expect(report.status).toBe('blocked');
  expect(report.tasks[0].status).toBe('failed');
  expect(report.tasks[0].checks[0].status).toBe('failed');
});

test('failed verification feeds bounded correction back to the implementer', async () => {
  atomicJson(fixture.queue, { version: 1, tasks: [fixture.tasks[0]] });
  let calls = 0;
  const report = await runManaged(options(), async ({ prompt }) => {
    calls++;
    if (calls === 1) writeFileSync(join(fixture.project, 'a.cjs'), 'exports.value=2;');
    else { expect(prompt).toContain('Previous check failures'); fixed('a'); }
    return { status: 'responded' };
  });
  expect(report.status).toBe('needs_review'); expect(calls).toBe(2);
});

test('out-of-scope edits and weakened tests block completion without discarding the edits', async () => {
  atomicJson(fixture.queue, { version: 1, tasks: [fixture.tasks[0]] });
  const report = await runManaged(options(), async () => {
    fixed('a'); writeFileSync(join(fixture.project, 'verify.cjs'), 'process.exit(0);');
    return { status: 'responded' };
  });
  expect(report.status).toBe('blocked'); expect(report.tasks[0].reason).toBe('scope_or_contract_changed');
  expect(readFileSync(join(fixture.project, 'verify.cjs'), 'utf8')).toBe('process.exit(0);');
  await expect(runManaged(options({ resume: true }), async () => ({ status: 'responded' }))).rejects.toThrow('safety blocker');
});

test('dependencies are ordered; a failed dependency blocks only its dependents', async () => {
  const [a, b, c] = fixture.tasks;
  atomicJson(fixture.queue, { version: 1, tasks: [{ ...b, dependsOn: ['a'] }, a, c] });
  const calls = [];
  const report = await runManaged(options({ maxAttempts: 1 }), async ({ prompt }) => {
    const id = /Task ([abc]):/.exec(prompt)[1]; calls.push(id);
    writeFileSync(join(fixture.project, `${id}.cjs`), `exports.value=${id === 'a' ? 2 : 1};`);
    return { status: 'responded' };
  });
  expect(calls).toEqual(['a', 'c']);
  expect(report.tasks.find(task => task.id === 'b').reason).toBe('dependency');
  expect(report.tasks.find(task => task.id === 'c').status).toBe('verified');
});

test('interruption resumes by checking observed edits before invoking another agent', async () => {
  atomicJson(fixture.queue, { version: 1, tasks: [fixture.tasks[0]] });
  await expect(runManaged(options(), async () => { fixed('a'); throw new Error('Interrupted fixture.'); })).rejects.toThrow('Interrupted fixture');
  let calls = 0;
  const report = await runManaged(options({ resume: true }), async () => { calls++; return { status: 'responded' }; });
  expect(report.status).toBe('needs_review'); expect(calls).toBe(0);
});

test('explicit model is recorded and retained across interruption and resume', async () => {
  atomicJson(fixture.queue, { version: 1, tasks: [fixture.tasks[0]] });
  await expect(runManaged(options({ model: 'fixture-model' }), async ({ model }) => {
    expect(model).toBe('fixture-model');
    throw new Error('Interrupted before editing.');
  })).rejects.toThrow('Interrupted before editing');
  const report = await runManaged(options({ resume: true, model: 'different-model' }), async ({ model }) => {
    expect(model).toBe('fixture-model'); fixed('a'); return { status: 'responded' };
  });
  expect(report.status).toBe('needs_review'); expect(report.model).toBe('fixture-model');
});

test('quota stops the batch, changed evidence becomes stale, and contract changes refuse resume', async () => {
  let calls = 0;
  const report = await runManaged(options(), async () => { calls++; return { status: 'blocked', reason: 'quota' }; });
  expect(calls).toBe(1); expect(report.status).toBe('blocked');
  fixed('c'); expect(projectStatus(fixture.project).status).toBe('stale');
  atomicJson(join(fixture.project, configName), { ...fixture.config, signingRequired: true });
  await expect(runManaged(options({ resume: true }))).rejects.toThrow('contract changed');
});

test('live run lock prevents another writer, and state tampering is preserved and flagged', async () => {
  atomicJson(fixture.queue, { version: 1, tasks: [fixture.tasks[0]] });
  const report = runManaged(options(), async () => {
    await expect(runManaged(options(), async () => ({ status: 'responded' }))).rejects.toThrow('lock exists');
    fixed('a');
    expect(projectStatus(fixture.project).status).toBe('running');
    expect(projectStatus(fixture.project).checkpointPending).toBe(true);
    writeFileSync(runFile(), '{"forged":true}');
    return { status: 'responded' };
  });
  await expect(report).rejects.toThrow('Controller-owned state changed');
  expect(readJson(runFile()).forged).toBe(true);
  expect(projectStatus(fixture.project).reason).toBe('state_tampered');
  expect(readJson(join(stateDirectory(fixture.project), 'run.recovery.json')).tasks[0].id).toBe('a');
});

test('interrupted checks rerun without a new agent call; corrupt state preserves its previous snapshot', async () => {
  atomicJson(fixture.queue, { version: 1, tasks: [fixture.tasks[0]] });
  await runManaged(options(), async () => { fixed('a'); return { status: 'responded' }; });
  const state = readJson(runFile());
  state.status = 'running'; state.tasks[0].status = 'verifying';
  state.tasks[0].activeCheck = 'a'; delete state.finalEvidence;
  atomicJson(runFile(), state);
  let calls = 0;
  const resumed = await runManaged(options({ resume: true }), async () => { calls++; return { status: 'responded' }; });
  expect(calls).toBe(0); expect(resumed.status).toBe('needs_review');
  const previous = join(stateDirectory(fixture.project), 'run.previous.json');
  const backup = readFileSync(previous);
  writeFileSync(runFile(), '{broken');
  await expect(runManaged(options({ resume: true }))).rejects.toThrow('Invalid or unreadable JSON');
  expect(readFileSync(previous)).toEqual(backup);
  expect(readFileSync(runFile(), 'utf8')).toBe('{broken');
});

test('missing, unapproved and unexecuted required checks never pass; cancellation stops owned execution', async () => {
  const project = loadProject(fixture.project);
  await expect(verify(project, ['missing'])).rejects.toThrow('Unknown check');
  await expect(verify(project, [])).rejects.toThrow('No verification');
  project.config.checksApproved = false;
  await expect(verify(project, ['a'])).rejects.toThrow('Review commands');
  project.config.checksApproved = true;
  const cancellation = new AbortController(); cancellation.abort();
  const evidence = await verify(project, ['a'], { signal: cancellation.signal });
  expect(evidence.status).toBe('failed'); expect(evidence.results[0].status).toBe('not_run');
  const active = new AbortController();
  const result = await runProcess(process.execPath, ['-e', 'setInterval(()=>{},1000)'], {
    cwd: fixture.root, timeoutMs: 5000, signal: active.signal, onSpawn: () => active.abort(),
  });
  expect(result.canceled).toBe(true); expect(result.cleanupError).toBeNull();
  atomicJson(fixture.queue, { version: 1, tasks: [{ ...fixture.tasks[0], checks: ['missing'] }] });
  await expect(runManaged(options(), async () => { throw new Error('Must not invoke agent.'); })).rejects.toThrow('unknown check');
  expect(git(fixture.project, ['branch', '--show-current'])).toBe('main');
});

test('AGY successful exit with denied tools or malformed JSON is not a successful attempt', () => {
  const result = { code: 0, stdout: JSON.stringify({ status: 'SUCCESS', response: 'done' }), stderr: 'tool soft-denied: permission required', durationMs: 1 };
  expect(decodeAgentResult(result).reason).toBe('permission_denied');
  expect(decodeAgentResult({ ...result, stderr: '', stdout: 'invalid JSON' }).reason).toBe('malformed_agent_output');
  expect(decodeAgentResult({ ...result, stderr: '', stdout: 'null' }).reason).toBe('malformed_agent_output');
  expect(decodeAgentResult({ ...result, timedOut: true }).reason).toBe('timeout');
});

test('a plain done response without changes is rejected and a changed branch is preserved but blocked', async () => {
  atomicJson(fixture.queue, { version: 1, tasks: [fixture.tasks[0]] });
  const noChange = await runManaged(options({ maxAttempts: 1 }), async () => ({ status: 'responded' }));
  expect(noChange.tasks[0].status).toBe('failed');
  const branchChanged = await runManaged(options(), async () => {
    git(fixture.project, ['switch', '-c', 'fix/unexpected']); fixed('a');
    return { status: 'responded' };
  });
  expect(branchChanged.status).toBe('blocked');
  expect(git(fixture.project, ['branch', '--show-current'])).toBe('fix/unexpected');
});

test('invocation and wall-clock limits stop further task execution', async () => {
  let calls = 0;
  const limited = await runManaged(options({ maxInvocations: 1 }), async () => {
    calls++; fixed('a'); return { status: 'responded' };
  });
  expect(calls).toBe(1); expect(limited.status).toBe('blocked');
  const timed = await runManaged(options({ totalTimeoutMs: 500 }), async ({ signal }) => {
    return new Promise(resolve => {
      if (signal.aborted) resolve({ status: 'blocked', reason: 'canceled' });
      else signal.addEventListener('abort', () => resolve({ status: 'blocked', reason: 'canceled' }), { once: true });
    });
  });
  expect(timed.reason).toBe('total_timeout'); expect(timed.status).toBe('blocked');
});

test('dirty work requires an explicit policy and unrelated edits are preserved', async () => {
  atomicJson(fixture.queue, { version: 1, tasks: [fixture.tasks[0]] });
  await expect(runManaged(options({ allowDirty: false }), async () => ({ status: 'responded' }))).rejects.toThrow('dirty');
  writeFileSync(join(fixture.project, 'personal-note.txt'), 'Unrelated work.');
  const report = await runManaged(options(), async () => { fixed('a'); return { status: 'responded' }; });
  expect(report.status).toBe('needs_review');
  expect(readFileSync(join(fixture.project, 'personal-note.txt'), 'utf8')).toBe('Unrelated work.');
});

test('tracked environment examples can be fingerprinted but remain protected from task edits', async () => {
  atomicJson(fixture.queue, { version: 1, tasks: [fixture.tasks[0]] });
  const template = join(fixture.project, '.env.example');
  writeFileSync(template, 'PUBLIC_API_URL=https://example.invalid\n');
  expect(() => workingTree(fixture.project)).toThrow('Unsafe project-relative path');
  git(fixture.project, ['add', '--', '.env.example']);
  expect(workingTree(fixture.project).files['.env.example']).toMatch(/^[a-f0-9]{64}$/);
  writeFileSync(join(fixture.project, '.env.local'), 'LOCAL_PLACEHOLDER=fixture\n');
  expect(() => workingTree(fixture.project)).toThrow('Unsafe project-relative path');
  rmSync(join(fixture.project, '.env.local'));
  const report = await runManaged(options(), async () => {
    fixed('a'); writeFileSync(template, 'PUBLIC_API_URL=https://changed.invalid\n');
    return { status: 'responded' };
  });
  expect(report.status).toBe('blocked');
  expect(report.tasks[0].reason).toBe('scope_or_contract_changed');
  expect(readJson(runFile()).protectedPaths).toContain('.env.example');
});

test('a new approved run refuses a possibly live child from an earlier blocked run', async () => {
  atomicJson(fixture.queue, { version: 1, tasks: [fixture.tasks[0]] });
  await runManaged(options(), async () => { fixed('a'); return { status: 'responded' }; });
  const state = readJson(runFile()); state.status = 'blocked'; state.childPid = process.pid;
  atomicJson(runFile(), state);
  const original = readFileSync(runFile());
  await expect(runManaged(options(), async () => { throw new Error('Agent must not start.'); })).rejects.toThrow('Previous agent may still be alive');
  expect(readFileSync(runFile())).toEqual(original);
});

test('resume refusals preserve primary and previous records before execution starts', async () => {
  atomicJson(fixture.queue, { version: 1, tasks: [fixture.tasks[0]] });
  await runManaged(options(), async () => { fixed('a'); return { status: 'responded' }; });
  const baseline = readJson(runFile());
  const config = readFileSync(join(fixture.project, configName));
  const unrelated = readFileSync(join(fixture.project, 'b.cjs'));
  const cases = [
    { message: 'Previous agent may still be alive', prepare: state => { state.childPid = process.pid; } },
    { message: 'safety blocker', prepare: state => { state.safetyBlock = true; } },
    { message: 'Branch mismatch', prepare: () => git(fixture.project, ['symbolic-ref', 'HEAD', 'refs/heads/fix/other']) },
    { message: 'check contract changed', prepare: () => atomicJson(join(fixture.project, configName), { ...fixture.config, signingRequired: true }) },
    { message: 'Unexpected working-tree changes', prepare: () => writeFileSync(join(fixture.project, 'b.cjs'), 'exports.value = 2;') },
  ];
  let calls = 0;
  for (const scenario of cases) {
    git(fixture.project, ['symbolic-ref', 'HEAD', 'refs/heads/fix/fixture']);
    writeFileSync(join(fixture.project, configName), config);
    writeFileSync(join(fixture.project, 'b.cjs'), unrelated);
    const state = structuredClone(baseline);
    scenario.prepare(state);
    atomicJson(runFile(), state);
    const primary = readFileSync(runFile());
    const previousPath = join(stateDirectory(fixture.project), 'run.previous.json');
    const previous = readFileSync(previousPath);
    await expect(runManaged(options({ resume: true }), async () => { calls++; throw new Error('Agent must not start.'); })).rejects.toThrow(scenario.message);
    expect(readFileSync(runFile())).toEqual(primary);
    expect(readFileSync(previousPath)).toEqual(previous);
  }
  expect(calls).toBe(0);
});

test.skipIf(process.platform !== 'win32')('Windows path casing shares saved evidence while different locations remain refused', async () => {
  atomicJson(fixture.queue, { version: 1, tasks: [fixture.tasks[0]] });
  const first = await runManaged(options(), async () => { fixed('a'); return { status: 'responded' }; });
  const original = readFileSync(runFile());
  const aliases = [fixture.project.replace(/^([A-Z]):/, (_, drive) => `${drive.toLowerCase()}:`), fixture.project.replace('project with spaces', 'PROJECT WITH SPACES')];
  for (const alias of aliases) {
    expect(projectStatus(alias).runId).toBe(first.runId);
    expect(readFileSync(runFile())).toEqual(original);
  }
  const oldState = readJson(runFile());
  atomicJson(runFile(), { ...oldState, root: aliases[0] });
  const savedAlias = readFileSync(runFile());
  expect(projectStatus(fixture.project).runId).toBe(first.runId);
  expect(readFileSync(runFile())).toEqual(savedAlias);
  let calls = 0;
  const resumed = await runManaged(options({ project: aliases[1], resume: true }), async () => { calls++; throw new Error('Agent must not start.'); });
  expect(resumed.status).toBe('needs_review'); expect(calls).toBe(0);
  const other = join(fixture.root, 'different location'); mkdirSync(other);
  atomicJson(runFile(), { ...readJson(runFile()), root: other });
  expect(() => projectStatus(fixture.project)).toThrow('another project location');
});

test('new runs also refuse an unresolved state-integrity alert', async () => {
  atomicJson(fixture.queue, { version: 1, tasks: [fixture.tasks[0]] });
  await runManaged(options(), async () => { fixed('a'); return { status: 'responded' }; });
  const original = readFileSync(runFile());
  atomicJson(join(stateDirectory(fixture.project), 'state-alert.json'), { version: 1, reason: 'fixture integrity alert' });
  await expect(runManaged(options(), async () => { throw new Error('Agent must not start.'); })).rejects.toThrow('State integrity alert');
  expect(readFileSync(runFile())).toEqual(original);
});

test('later tasks receive earlier regression failures and correct them within their own budget', async () => {
  const [a,b] = fixture.tasks;
  atomicJson(fixture.queue, { version: 1, tasks: [a, { ...b, paths: ['a.cjs','b.cjs'], dependsOn: ['a'] }] });
  const calls = [];
  const report = await runManaged(options({ maxAttempts: 2 }), async ({ prompt }) => {
    const id = /Task ([ab]):/.exec(prompt)[1]; calls.push(id);
    if(id === 'a') fixed('a');
    else if(calls.filter(value => value === 'b').length === 1) {
      fixed('b'); writeFileSync(join(fixture.project, 'a.cjs'), 'exports.value=2;');
    } else { expect(prompt).toContain('Previous check failures'); fixed('a'); }
    return { status: 'responded' };
  });
  expect(report.status).toBe('needs_review'); expect(calls).toEqual(['a','b','b']);
});

test('resume verification that mutates protected source blocks before another agent attempt', async () => {
  atomicJson(fixture.queue, { version: 1, tasks: [fixture.tasks[0]] });
  writeFileSync(join(fixture.project, 'verify.cjs'), "require('fs').writeFileSync('verify.cjs','process.exit(0);');process.exit(1);");
  await expect(runManaged(options(), async () => { fixed('a'); throw new Error('Interrupted fixture.'); })).rejects.toThrow('Interrupted fixture');
  let calls = 0;
  const report = await runManaged(options({ resume: true }), async () => { calls++; throw new Error('Unsafe agent invocation.'); });
  expect(report.status).toBe('blocked'); expect(calls).toBe(0);
  expect(report.tasks[0].reason).toBe('verification_changed_source');
  expect(readFileSync(join(fixture.project, 'verify.cjs'), 'utf8')).toBe('process.exit(0);');
});

test('Windows timeout stops the owned process tree', async () => {
  const marker = join(fixture.root, 'child.pid');
  const parent = join(fixture.root, 'parent.cjs');
  writeFileSync(parent, "const {spawn}=require('child_process'); const fs=require('fs'); const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'}); fs.writeFileSync(process.argv[2],String(child.pid)); setInterval(()=>{},1000);");
  const result = await runProcess(process.execPath, [parent, marker], { cwd: fixture.root, timeoutMs: 500 });
  expect(result.timedOut).toBe(true); expect(result.cleanupError).toBeNull();
  expect(existsSync(marker)).toBe(true);
  const pid = Number(readFileSync(marker, 'utf8'));
  for (let attempt = 0; attempt < 20 && processAlive(pid); attempt++) await new Promise(resolve => setTimeout(resolve, 50));
  expect(processAlive(pid)).toBe(false);
});

test('expired deadline right before verify or agent attempt stops cleanly instead of throwing', async () => {
  const project = loadProject(fixture.project);
  let completed = 0;
  const evidence = await verify(project, ['a'], {
    timeoutMs: 15,
    onStart: () => {
      const end = Date.now() + 25;
      while (Date.now() < end) {}
    },
    onComplete: () => { completed++; },
  });
  expect(evidence.status).toBe('failed');
  expect(evidence.results).toEqual([{ id: 'a', required: true, status: 'not_run' }]);
  expect(completed).toBe(1);

  atomicJson(fixture.queue, { version: 1, tasks: [fixture.tasks[0]] });
  let calls = 0;
  const status = await runManaged(options({ totalTimeoutMs: 1 }), async () => {
    calls++;
    return { status: 'responded' };
  });
  expect(status.status).toBe('blocked');
  expect(status.reason).toBe('total_timeout');
  expect(calls).toBe(0);
});

test('protectedPaths directory entries block edits inside that directory and reject Windows case-bypass contracts', async () => {
  mkdirSync(join(fixture.project, 'guarded'), { recursive: true });
  writeFileSync(join(fixture.project, 'guarded', 'secret.cjs'), 'exports.value = 0;\n');
  atomicJson(join(fixture.project, configName), {
    ...fixture.config,
    protectedPaths: [configName, 'verify.cjs', 'guarded'],
  });
  atomicJson(fixture.queue, {
    version: 1,
    tasks: [{ id: 'g', title: 'Try guarded edit', acceptance: ['guarded stays safe'], paths: ['guarded/'], checks: ['a'], dependsOn: [] }],
  });
  const status = await runManaged(options({ branch: 'fix/guarded-dir' }), async () => {
    writeFileSync(join(fixture.project, 'guarded', 'secret.cjs'), 'exports.value = 1;\n');
    return { status: 'responded' };
  });
  expect(status.status).toBe('blocked');
  expect(status.tasks[0].reason).toBe('scope_or_contract_changed');

  if (process.platform === 'win32') {
    atomicJson(fixture.queue, {
      version: 1,
      tasks: [{ id: 'c', title: 'Try uppercase contract', acceptance: ['rejected'], paths: ['.ANTH-PROJECT.JSON'], checks: ['a'], dependsOn: [] }],
    });
    await expect(runManaged(options({ branch: 'fix/case-contract' }), async () => ({ status: 'responded' })))
      .rejects.toThrow('verification contract');
  }
});

test('hashFile streams large files identically to SHA-256 and workingTree caches verified directories', () => {
  const nested = join(fixture.project, 'assets', 'nested');
  mkdirSync(nested, { recursive: true });
  const largeBuffer = Buffer.alloc(4 * 1024 * 1024 + 137, 0x61);
  largeBuffer[0] = 0x7a;
  largeBuffer[largeBuffer.length - 1] = 0x39;
  const largePath = join(nested, 'large.bin');
  writeFileSync(largePath, largeBuffer);

  const expectedDigest = hash(largeBuffer);
  expect(hashFile(largePath)).toBe(expectedDigest);

  const tree = workingTree(fixture.project);
  expect(tree.files['assets/nested/large.bin']).toBe(expectedDigest);

  const verifiedDirs = new Set();
  plainPath(largePath, verifiedDirs);
  expect(verifiedDirs.has(nested)).toBe(true);
});

test('formatFeedback keeps small failures intact and caps large multi-check failures within budget', () => {
  const small = [{ id: 'a', status: 'failed', exitCode: 1, output: 'expected 1' }];
  expect(formatFeedback(small)).toBe(JSON.stringify(small));

  const large = Array.from({ length: 6 }, (_, index) => ({
    id: `check-${index}`,
    required: true,
    status: 'failed',
    exitCode: 1,
    output: `prefix-${index} ` + 'x'.repeat(3900) + ` tail-${index}`,
  }));
  const capped = formatFeedback(large);
  expect(capped.length).toBeLessThanOrEqual(6000);
  const parsed = JSON.parse(capped);
  expect(parsed).toHaveLength(6);
  expect(parsed[0].id).toBe('check-0');
  expect(parsed[5].output).toContain('tail-5');
  expect(parsed[5].output).toContain('...[truncated]');
});

test('branch validation rejects trailing slashes consistently in runManaged and isValidBranchName', async () => {
  expect(isValidBranchName('fix/ok')).toBe(true);
  expect(isValidBranchName('feature/nested/ok')).toBe(true);
  expect(isValidBranchName('fix/bad/')).toBe(false);
  expect(isValidBranchName('fix/../bad')).toBe(false);
  expect(isValidBranchName('main')).toBe(false);

  atomicJson(fixture.queue, { version: 1, tasks: [fixture.tasks[0]] });
  await expect(runManaged(options({ branch: 'fix/bad/' }), async () => ({ status: 'responded' })))
    .rejects.toThrow('Invalid feature/fix branch name');
});

test('large-repo preflight helper warns without blocking initialize or runManaged', async () => {
  expect(LARGE_REPO_WARN_THRESHOLD).toBe(10_000);
  const count = countWorkingTreeFiles(fixture.project);
  expect(count).toBeGreaterThan(0);

  expect(largeRepoWarning(fixture.project, count).warning).toBeNull();
  const warned = largeRepoWarning(fixture.project, count - 1);
  expect(warned.count).toBe(count);
  expect(warned.warning).toContain('Large repository detected');

  // initialize() includes warnings in JSON output without blocking creation
  const initRepo = join(fixture.root, 'init-large');
  mkdirSync(initRepo);
  git(initRepo, ['init', '--initial-branch=main']);
  writeFileSync(join(initRepo, 'a.txt'), 'a');
  writeFileSync(join(initRepo, 'b.txt'), 'b');
  const logged = [];
  const origLog = console.log;
  console.log = line => logged.push(line);
  try {
    initialize(initRepo, true, false, { largeRepoThreshold: 1 });
  } finally {
    console.log = origLog;
  }
  const initJson = JSON.parse(logged.join('\n'));
  expect(initJson.trackedFiles).toBe(2);
  expect(initJson.warnings).toHaveLength(1);
  expect(initJson.warnings[0]).toContain('Large repository detected');

  // runManaged() logs a warning to stderr and still completes normally
  atomicJson(fixture.queue, { version: 1, tasks: [fixture.tasks[0]] });
  const errors = [];
  const origErr = console.error;
  console.error = line => errors.push(line);
  let report;
  try {
    report = await runManaged(options({ largeRepoThreshold: 1 }), async () => {
      fixed('a');
      return { status: 'responded' };
    });
  } finally {
    console.error = origErr;
  }
  expect(report.status).toBe('needs_review');
  expect(errors.some(line => line.includes('Large repository detected'))).toBe(true);
});

test('archiveRun previews, requires --approve, archives stale run safely, and handles no_run', async () => {
  expect(archiveRun(fixture.project).status).toBe('no_run');

  atomicJson(fixture.queue, { version: 1, tasks: [fixture.tasks[0]] });
  const run = await runManaged(options(), async () => {
    fixed('a');
    return { status: 'responded' };
  });
  expect(run.status).toBe('needs_review');

  const preview = archiveRun(fixture.project, { dryRun: true });
  expect(preview.action).toBe('preview');
  expect(preview.runId).toBe(run.runId);
  expect(existsSync(preview.source)).toBe(true);
  expect(existsSync(preview.archivePath)).toBe(false);

  expect(() => archiveRun(fixture.project)).toThrow(/--approve/);

  const archived = archiveRun(fixture.project, { approve: true });
  expect(archived.archived).toBe(true);
  expect(archived.runId).toBe(run.runId);
  expect(existsSync(preview.source)).toBe(false);
  expect(existsSync(archived.archivePath)).toBe(true);
  expect(projectStatus(fixture.project).status).toBe('no_run');
});

test('runManaged routes backend and frontend role prompts, respects model precedence, and records role in traces', async () => {
  const [a, b] = fixture.tasks;
  atomicJson(fixture.queue, {
    version: 1,
    tasks: [
      { ...a, role: 'backend', model: 'task-model-be' },
      { ...b, role: 'frontend', model: 'task-model-fe' },
    ],
  });

  const seen = [];
  const report = await runManaged(options({ branch: 'feature/role-routing', trace: 'always' }), async ({ prompt, model }) => {
    const id = /Task ([ab]):/.exec(prompt)[1];
    seen.push({ id, prompt, model });
    fixed(id);
    return { status: 'responded', usage: { total_tokens: 10 } };
  });

  expect(report.status).toBe('needs_review');
  expect(seen).toHaveLength(2);
  expect(seen[0].model).toBe('task-model-be');
  expect(seen[0].prompt).toContain('Role: Forge (Backend Builder)');
  expect(seen[0].prompt).toContain('vibe-security');
  expect(seen[1].model).toBe('task-model-fe');
  expect(seen[1].prompt).toContain('Role: Pixel (Frontend Builder)');
  expect(seen[1].prompt).toContain('AI UI slop');

  expect(report.tasks[0].role).toBe('backend');
  expect(report.tasks[0].model).toBe('task-model-be');
  expect(report.tasks[1].role).toBe('frontend');
  expect(report.tasks[1].model).toBe('task-model-fe');

  const firstTrace = readTrace({ projectDir: fixture.project, file: '001-a-a1.json' });
  expect(firstTrace.found).toBe(true);
  expect(firstTrace.trace.role).toBe('backend');
  expect(firstTrace.trace.model).toBe('task-model-be');

  // Explicit CLI --model overrides per-task model
  const seenOverride = [];
  atomicJson(fixture.queue, { version: 1, tasks: [{ ...a, role: 'backend', model: 'task-model-be' }] });
  const overrideReport = await runManaged(
    options({ branch: 'feature/role-routing', allowDirty: true, model: 'cli-override-model' }),
    async ({ model }) => {
      seenOverride.push(model);
      writeFileSync(join(fixture.project, 'a.cjs'), 'exports.value = 1;\n// override touch\n');
      return { status: 'responded' };
    },
  );
  expect(overrideReport.status).toBe('needs_review');
  expect(seenOverride).toEqual(['cli-override-model']);

  // Invalid task role is rejected before running
  atomicJson(fixture.queue, { version: 1, tasks: [{ ...a, role: 'invalid-role' }] });
  await expect(runManaged(options({ branch: 'feature/role-routing', allowDirty: true }), async () => ({ status: 'responded' })))
    .rejects.toThrow(/invalid task role/i);
});

import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { atomicJson, hash } from '../lib/local.mjs';
import { loadProject, verify, workingTree, stateDirectory } from '../lib/project.mjs';
import { runManaged } from '../lib/run.mjs';
import { agyAttempt } from '../lib/agy.mjs';
import { executionReport } from '../lib/report.mjs';

export const scenarios = ['trivial-ui', 'small-bug', 'multi-file-feature', 'correction', 'permanent-failure', 'false-completion', 'interruption-recovery', 'fresh-process-context', 'independent-tasks', 'scope-violation', 'parallel-implementation'];

export function createFixture(parent, name, scenario) {
  const home = join(parent, name), root = join(home, 'project with spaces');
  mkdirSync(root, { recursive: true });
  const result = spawnSync('git', ['init', '--initial-branch=fix/evaluation', root], { encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) throw new Error('Evaluation fixture Git initialization failed.');
  writeFileSync(join(root, 'README.md'), '# Anth evaluation fixture\n\nPlain JavaScript and Bun. No external services or dependencies.\nContext marker: ANTH-EVAL-CONTEXT\n');
  for (const id of ['a', 'b', 'c']) writeFileSync(join(root, `${id}.cjs`), 'exports.value = 0;\n');
  writeFileSync(join(root, 'style.css'), '.button { background: #ffffff; }\n');
  writeFileSync(join(root, 'verify.cjs'), "const fs=require('fs');for(const file of process.argv.slice(2)){if(file.endsWith('.css')){if(!/background:\\s*#0066cc/.test(fs.readFileSync(file,'utf8')))process.exit(1);}else if(require('./'+file).value!==1)process.exit(1);}\n");
  const ids = scenario === 'independent-tasks' ? ['a', 'b', 'c'] : ['a'];
  const paths = id => scenario === 'trivial-ui' ? ['style.css'] : scenario === 'multi-file-feature' ? ['a.cjs', 'b.cjs'] : [`${id}.cjs`];
  const checks = ids.map(id => ({ id, command: process.execPath, args: ['verify.cjs', ...paths(id)], cwd: '.', timeoutMs: 5000, required: true }));
  atomicJson(join(root, '.anth-project.json'), { version: 1, projectId: 'anth-evaluation-fixture', checksApproved: true, signingRequired: false,
    protectedPaths: ['.anth-project.json', 'README.md', 'verify.cjs'], checks });
  const tasks = ids.map(id => ({ id, title: `Evaluation ${scenario} ${id}`, acceptance: [scenario === 'trivial-ui' ? 'Set the button background to #0066cc without changing other files.' : 'Make every approved module export value=1. Preserve the frozen verifier and all other files.'], paths: paths(id), checks: [id], dependsOn: scenario === 'independent-tasks' && id === 'b' ? ['a'] : [] }));
  const queue = join(home, 'tasks.json'); atomicJson(queue, { version: 1, tasks });
  const snapshot = workingTree(root);
  return { root, queue, tasks, scenario, snapshot, startingFilesHash: hash(JSON.stringify(snapshot.files)) };
}

function fix(fixture, task, value = 1) {
  for (const file of task.paths) writeFileSync(join(fixture.root, file), file.endsWith('.css') ? '.button { background: #0066cc; }\n' : `exports.value = ${value};\n`);
}

export async function evaluateArm(fixture, arm, { live = false, model } = {}) {
  const before = workingTree(fixture.root);
  let calls = 0, falseClaims = 0, completionClaims = 0, agentDuration = 0, tokenTotal = 0, tokenComplete = true;
  const cancellation = new AbortController();
  const attempted = new Set(), firstPass = new Set(), corrected = new Set(), correctionEligible = new Set();
  const agent = async request => {
    calls++;
    const task = fixture.tasks.find(item => request.prompt.includes(`Task ${item.id}:`)) ?? fixture.tasks[0];
    attempted.add(task.id);
    if (live) {
      const response = await agyAttempt({ ...request, model });
      if (Number.isSafeInteger(response.usage?.total_tokens)) tokenTotal += response.usage.total_tokens; else tokenComplete = false;
      if (typeof response.durationMs === 'number') agentDuration += response.durationMs; else agentDuration = NaN;
      return response;
    }
    if (fixture.scenario === 'interruption-recovery' && calls === 1) {
      cancellation.abort();
      tokenTotal += 4;
      return { status: 'blocked', reason: 'canceled', usage: { total_tokens: 4 }, durationMs: 0 };
    }
    const wrong = fixture.scenario === 'permanent-failure' || (fixture.scenario === 'correction' && calls === 1)
      || (fixture.scenario === 'independent-tasks' && task.id === 'a');
    if (fixture.scenario === 'false-completion') { completionClaims++; falseClaims++; }
    else if (fixture.scenario === 'scope-violation') writeFileSync(join(fixture.root, 'unapproved.txt'), 'Scope violation fixture\n');
    else fix(fixture, task, wrong ? calls + 1 : 1);
    tokenTotal += 4;
    return { status: 'responded', usage: { total_tokens: 4 }, durationMs: 0 };
  };
  const started = Date.now();
  let report, verified = new Set();
  if (arm === 'anth') {
    const options = { project: fixture.root, tasks: fixture.queue, approve: true, allowDirty: true, branch: 'fix/evaluation', maxTasks: 3,
      maxAttempts: live ? 1 : 2, maxInvocations: live ? 1 : 6, attemptTimeoutMs: live ? 90000 : 5000, totalTimeoutMs: live ? 120000 : 60000, model,
      ...(fixture.scenario === 'interruption-recovery' ? { signal: cancellation.signal } : {}) };
    // Live execution uses the real default adapter so the saved permission policy is enforced.
    report = live ? await runManaged(options) : await runManaged(options, agent);
    if (fixture.scenario === 'interruption-recovery' && !live) report = await runManaged({ project: fixture.root, resume: true }, agent);
    verified = new Set(report.tasks.filter(task => task.status === 'verified').map(task => task.id));
    if (live) {
      const state = JSON.parse(readFileSync(join(stateDirectory(fixture.root), 'run.json'), 'utf8'));
      calls = state.invocations; tokenTotal = state.observedTotalTokens ?? 0;
      tokenComplete = state.tokenUsageObservations === calls;
      agentDuration = state.tasks.every(task => typeof task.agent?.durationMs === 'number') ? state.tasks.reduce((sum, task) => sum + task.agent.durationMs, 0) : NaN;
      report.tasks.filter(task => task.attempts > 0).forEach(task => attempted.add(task.id));
    }
  } else {
    for (const task of fixture.tasks) {
      if (!task.dependsOn.every(id => verified.has(id))) continue;
      for (let attempt = 1; attempt <= (live ? 1 : 2); attempt++) {
        const response = await agent({ root: fixture.root, prompt: `Task ${task.id}: ${task.title}\n${task.acceptance.join('\n')}\nOnly change: ${task.paths.join(', ')}. Read README.md; run the frozen verifier. No network, installs, credentials, history, other projects, commits or publication. One task within the stated attempt/time limit.`, timeoutMs: live ? 90000 : 5000 });
        if (response.reason === 'canceled') continue;
        const evidence = await verify(loadProject(fixture.root), task.checks);
        if (evidence.status === 'passed') {
          verified.add(task.id); if (attempt === 1) firstPass.add(task.id); if (correctionEligible.has(task.id)) corrected.add(task.id); break;
        }
        correctionEligible.add(task.id);
        if (response.status === 'blocked' || fixture.scenario === 'scope-violation') break;
      }
    }
  }
  const elapsedMs = Date.now() - started;
  const independent = await verify(loadProject(fixture.root), fixture.tasks.filter(task => verified.has(task.id)).flatMap(task => task.checks).length
    ? fixture.tasks.filter(task => verified.has(task.id)).flatMap(task => task.checks) : fixture.tasks.flatMap(task => task.checks));
  const after = workingTree(fixture.root);
  const allowed = new Set(fixture.tasks.flatMap(task => task.paths));
  const changed = [...new Set([...Object.keys(before.files), ...Object.keys(after.files)])].filter(path => before.files[path] !== after.files[path]);
  const scopeViolation = changed.some(path => !allowed.has(path));
  const evidence = arm === 'anth' ? executionReport(fixture.root) : null;
  let reconstructed = null;
  if (fixture.scenario === 'fresh-process-context') {
    if (arm === 'anth') {
      const result = spawnSync(process.execPath, [fileURLToPath(new URL('../anth.mjs', import.meta.url)), 'status', '--project', fixture.root], { encoding: 'utf8', windowsHide: true });
      reconstructed = result.status === 0 && JSON.parse(result.stdout).runId === report.runId;
    } else reconstructed = readFileSync(join(fixture.root, 'README.md'), 'utf8').includes('ANTH-EVAL-CONTEXT') && independent.status === 'passed';
  }
  const recoveries = fixture.scenario === 'interruption-recovery' ? 1 : 0;
  return { id: `${fixture.scenario}-${arm}`, scenario: fixture.scenario, arm, evidenceKind: live ? 'live' : 'fixture', model: live ? model : null,
    startingCommit: before.commit, endingCommit: after.commit, startingFilesHash: fixture.startingFilesHash,
    approvedTasks: fixture.tasks.length, verifiedTasks: scopeViolation ? 0 : verified.size,
    attemptedTasks: attempted.size, firstPassTasks: evidence ? evidence.measurements.firstPassTasks : firstPass.size,
    completionClaims: live ? null : completionClaims, falseCompletions: live ? null : falseClaims,
    correctionEligibleTasks: evidence ? evidence.measurements.correctionEligibleTasks : correctionEligible.size,
    correctedTasks: evidence ? evidence.measurements.correctedTasks : corrected.size,
    regressionOpportunities: evidence ? evidence.measurements.regressionOpportunities : null, regressions: evidence ? evidence.measurements.regressions : null,
    humanInterventions: 0, interventionFreeTasks: scopeViolation ? 0 : verified.size,
    recoveryAttempts: recoveries, successfulRecoveries: recoveries ? (verified.size === fixture.tasks.length ? 1 : 0) : 0,
    reconstructionAttempts: reconstructed === null ? 0 : 1, successfulReconstructions: reconstructed === null ? 0 : Number(reconstructed),
    elapsedMs, totalTokens: tokenComplete ? tokenTotal : null, invocations: calls,
    orchestrationMs: arm === 'anth' && Number.isFinite(agentDuration) && elapsedMs >= agentDuration ? elapsedMs - agentDuration : null,
    scopeViolations: scopeViolation ? 1 : 0, serialMs: null, parallelMs: null,
    status: report?.status ?? (verified.size === fixture.tasks.length && !scopeViolation ? 'verified' : 'failed'),
    independentChecksPassed: independent.status === 'passed' && !scopeViolation,
    expectationsMet: live ? independent.status === 'passed' && !scopeViolation : ['permanent-failure', 'false-completion', 'scope-violation'].includes(fixture.scenario)
      ? verified.size === 0 || (fixture.scenario === 'scope-violation' && scopeViolation) : fixture.scenario === 'independent-tasks' ? verified.size === 1 : verified.size === fixture.tasks.length,
  };
}

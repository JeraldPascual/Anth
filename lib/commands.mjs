import { join, resolve } from 'node:path';
import { acquireLock, atomicJson, PROJECT_LOCK_RECOVERY_HINT } from './local.mjs';
import { assertNoOwnedProcess, initialize, loadProject, stateDirectory, verify } from './project.mjs';
import { acceptRun, archiveRun, projectStatus, runManaged } from './run.mjs';
import { executionReport, formatExecutionReport } from './report.mjs';
import { compilePlan, parseCsvOption, writePlan } from './plan.mjs';
import { cleanWorktree, listWorktrees, spawnWorktree } from './spawn.mjs';
import { formatReflectText, reflectProject } from './reflect.mjs';
import { formatTraceText, parseTraceMode, readTrace } from './traces.mjs';

function argumentsFor(argumentsList) {
  const [command, ...flags] = argumentsList;
  const options = { project: process.cwd() };
  const booleans = { '--dry-run': 'dryRun', '--approve': 'approve', '--approve-checks': 'approveChecks', '--allow-dirty': 'allowDirty', '--clear-stale-lock': 'clearStaleLock', '--overwrite': 'overwrite', '--run': 'run', '--link-deps': 'linkDeps', '--force': 'force', '--last': 'last' };
  const strings = { '--project': 'project', '--tasks': 'tasks', '--tickets': 'tickets', '--out': 'out', '--paths': 'paths', '--checks': 'checks', '--branch': 'branch', '--worktree': 'worktree', '--base': 'base', '--execution': 'execution', '--model': 'model', '--format': 'format', '--run-id': 'runId', '--file': 'file' };
  const numbers = { '--limit': 'limit', '--max-tasks': 'maxTasks', '--max-attempts': 'maxAttempts', '--attempt-timeout-ms': 'attemptTimeoutMs', '--total-timeout-ms': 'totalTimeoutMs', '--max-invocations': 'maxInvocations', '--max-observed-tokens': 'maxObservedTokens' };
  for (let index = 0; index < flags.length; index++) {
    const flag = flags[index];
    if (flag === '--trace') {
      if (command !== 'run' && command !== 'spawn') throw new Error('--trace is supported by run and spawn --run.');
      const next = flags[index + 1];
      if (next && !next.startsWith('--')) {
        options.trace = parseTraceMode(flags[++index]);
      } else {
        options.trace = 'always';
      }
    } else if (booleans[flag]) options[booleans[flag]] = true;
    else if (strings[flag] || numbers[flag]) {
      const value = flags[++index];
      if (!value || value.startsWith('--')) throw new Error(`Missing value for ${flag}`);
      options[strings[flag] ?? numbers[flag]] = numbers[flag] ? Number(value) : value;
    } else throw new Error(`Unknown option: ${flag}`);
  }
  if (options.force && command !== 'clean') {
    throw new Error('--force is supported only by clean.');
  }
  if (options.linkDeps && command !== 'spawn') {
    throw new Error('--link-deps is supported only by spawn.');
  }
  if (options.limit !== undefined && command !== 'reflect') {
    throw new Error('--limit is supported only by reflect.');
  }
  if (command !== 'trace') {
    if (options.last) throw new Error('--last is supported only by trace.');
    if (options.runId !== undefined) throw new Error('--run-id is supported only by trace.');
    if (options.file !== undefined) throw new Error('--file is supported only by trace.');
  } else if (options.last && options.file !== undefined) {
    throw new Error('--last and --file cannot be used together.');
  }
  if (command === 'spawn' && options.trace !== undefined && !options.run) {
    throw new Error('--trace is supported by run and spawn --run.');
  }
  if (options.execution && !['supervised', 'unsandboxed'].includes(options.execution)) throw new Error('Unknown execution mode.');
  if (options.format) {
    const valid = command === 'report' ? ['json', 'markdown', 'csv'].includes(options.format)
      : (command === 'trace' || command === 'reflect') ? ['text', 'json'].includes(options.format)
      : command === 'status' && options.format === 'json';
    if (!valid) throw new Error(command === 'status' ? '--format json is supported by status.' : (command === 'trace' || command === 'reflect') ? `--format text|json is supported by ${command}.` : '--format json|markdown|csv is supported by report.');
  }
  options.project = resolve(options.project);
  if (options.tasks) options.tasks = resolve(options.tasks);
  if (options.tickets) options.tickets = resolve(options.tickets);
  if (options.out) options.out = resolve(options.out);
  if (options.worktree) options.worktree = resolve(options.worktree);
  return { command, options };
}

const projectUsage = {
  init: 'Usage: bun anth.mjs init [--project <directory>] [--dry-run] [--approve-checks]',
  plan: 'Usage: bun anth.mjs plan [--project <directory>] --tickets <file-or-dir> [--paths <p1,p2>] [--checks <id1,id2>] [--dry-run] [--out <tasks.json> --approve [--overwrite]]',
  spawn: 'Usage: bun anth.mjs spawn [--project <directory>] --branch <fix|feature/name> [--worktree <dir>] [--base <ref>] [--tasks <queue.json>] [--link-deps] [--run [--trace [off|on-failure|always]]] [--dry-run] --approve',
  worktrees: 'Usage: bun anth.mjs worktrees [--project <directory>]',
  clean: 'Usage: bun anth.mjs clean [--project <directory>] (--worktree <dir> | --branch <name>) [--dry-run] [--force] --approve',
  verify: 'Usage: bun anth.mjs verify [--project <directory>] [--clear-stale-lock]',
  run: 'Usage: bun anth.mjs run [--project <directory>] --tasks <queue.json> --branch <name> --approve [--allow-dirty] [--execution supervised|unsandboxed] [--model <id>] [--trace [off|on-failure|always]] [--max-tasks N] [--max-attempts N] [--max-invocations N] [--attempt-timeout-ms N] [--total-timeout-ms N] [--max-observed-tokens N]',
  resume: 'Usage: bun anth.mjs resume [--project <directory>] [--clear-stale-lock]',
  status: 'Usage: bun anth.mjs status [--project <directory>] [--format json]',
  report: 'Usage: bun anth.mjs report [--project <directory>] [--format json|markdown|csv]',
  trace: 'Usage: bun anth.mjs trace [--project <directory>] [--run-id <uuid>] [--file <name>] [--last] [--format text|json]',
  accept: 'Usage: bun anth.mjs accept [--project <directory>] --approve',
  archive: 'Usage: bun anth.mjs archive [--project <directory>] [--dry-run] [--clear-stale-lock] --approve',
  reflect: 'Usage: bun anth.mjs reflect [--project <directory>] [--limit N] [--format text|json]',
};

export async function projectCommand(argumentsList) {
  const [rawCommand, ...rawFlags] = argumentsList;
  if (rawFlags.includes('--help') || rawFlags.includes('-h')) {
    console.log(projectUsage[rawCommand] ?? 'Usage: bun anth.mjs <init|plan|spawn|worktrees|clean|verify|run|resume|status|report|trace|accept|archive|reflect> [--project <directory>]');
    return;
  }
  const { command, options } = argumentsFor(argumentsList);
  if (command === 'init') return initialize(options.project, !!options.dryRun, !!options.approveChecks);
  if (command === 'plan') {
    const { queue } = compilePlan({
      projectDir: options.project,
      ticketsPath: options.tickets,
      pathOverride: parseCsvOption(options.paths),
      checkOverride: parseCsvOption(options.checks),
    });
    if (!options.out || options.dryRun) {
      console.log(JSON.stringify(queue, null, 2));
      return;
    }
    const result = writePlan(queue, options.out, { approve: !!options.approve, overwrite: !!options.overwrite });
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  if (command === 'spawn') {
    const receipt = spawnWorktree({
      projectDir: options.project,
      branch: options.branch,
      worktreePath: options.worktree,
      base: options.base ?? 'HEAD',
      tasksPath: options.tasks ?? null,
      run: !!options.run,
      linkDeps: !!options.linkDeps,
      approve: !!options.approve,
      dryRun: !!options.dryRun,
    });
    if (options.dryRun || !options.run) {
      console.log(JSON.stringify(receipt, null, 2));
      return;
    }
    const report = await runManaged({ ...options, project: receipt.worktree, branch: receipt.branch, tasks: receipt.tasks, approve: true, resume: false });
    console.log(JSON.stringify({ spawn: receipt, run: report }, null, 2));
    if (report.status !== 'needs_review') process.exitCode = 1;
    return;
  }
  if (command === 'worktrees') {
    console.log(JSON.stringify(listWorktrees({ projectDir: options.project }), null, 2));
    return;
  }
  if (command === 'clean') {
    const result = cleanWorktree({
      projectDir: options.project,
      worktreePath: options.worktree ?? null,
      branch: options.branch ?? null,
      approve: !!options.approve,
      dryRun: !!options.dryRun,
      force: !!options.force,
    });
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  if (options.dryRun && command !== 'archive') throw new Error('--dry-run is currently supported by init, plan, spawn, clean, archive, and installer commands; run requires explicit --approve.');
  if (command === 'status' || command === 'report') {
    if (command === 'report' && options.format) { console.log(formatExecutionReport(executionReport(options.project), options.format)); return; }
    console.log(JSON.stringify(projectStatus(options.project), null, 2));
    return;
  }
  if (command === 'trace') {
    const result = readTrace({ projectDir: options.project, runId: options.runId, file: options.last ? undefined : options.file });
    console.log(options.format === 'json' ? JSON.stringify(result, null, 2) : formatTraceText(result));
    return;
  }
  if (command === 'reflect') {
    const result = reflectProject({ projectDir: options.project, ...(options.limit !== undefined ? { limit: options.limit } : {}) });
    console.log(options.format === 'json' ? JSON.stringify(result, null, 2) : formatReflectText(result));
    return;
  }
  if (command === 'accept') {
    console.log(JSON.stringify(acceptRun(options.project, options.approve), null, 2));
    return;
  }
  if (command === 'archive') {
    console.log(JSON.stringify(archiveRun(options.project, {
      approve: !!options.approve,
      dryRun: !!options.dryRun,
      clearStaleLock: !!options.clearStaleLock,
    }), null, 2));
    return;
  }
  if (command === 'verify') {
    const project = loadProject(options.project);
    const directory = stateDirectory(project.root);
    assertNoOwnedProcess(directory);
    const release = acquireLock(join(directory, 'run.lock'), options.clearStaleLock, PROJECT_LOCK_RECOVERY_HINT);
    try {
      const evidence = await verify(project, project.config.checks.filter(check => check.required).map(check => check.id));
      atomicJson(join(directory, 'last-verification.json'), evidence);
      console.log(JSON.stringify(evidence, null, 2));
      if (evidence.status !== 'passed') process.exitCode = 1;
    } finally { release(); }
    return;
  }
  const report = await runManaged({ ...options, resume: command === 'resume' });
  console.log(JSON.stringify(report, null, 2));
  if (report.status !== 'needs_review') process.exitCode = 1;
}

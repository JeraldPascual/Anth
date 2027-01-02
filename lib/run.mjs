import { constants, copyFileSync, existsSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { acquireLock, atomicJson, hash, plainPath, processIdentity, processIdentityAlive, PROJECT_LOCK_RECOVERY_HINT, readJson } from './local.mjs';
import { agyAttempt } from './agy.mjs';
import { defaultPolicy, executionContext } from './policy.mjs';
import { observeRun, recordAcceptance } from './events.mjs';
import { createTraceCollector, DEFAULT_TRACE_MODE, parseTraceMode, TRACE_MODES, writeTrace } from './traces.mjs';
import { isValidTaskModel, TASK_ROLES, taskPromptGuidance } from './crew.mjs';
import { assertNoOwnedProcess, AUTO_PROTECTED, changedPaths, configName, evidenceValid, git, gitStateMatches, isValidBranchName, largeRepoWarning, loadProject, pathMatchesAllowed, pathMatchesProtected, pathsOverlap, projectRoot, safeRelative, stateDirectory, verificationProcess, verify, workingTree } from './project.mjs';

export function validateTasks(queue, project) {
  if (queue.version !== 1 || !Array.isArray(queue.tasks) || !queue.tasks.length) throw new Error('Invalid task queue.');
  const ids = new Set();
  for (const task of queue.tasks) {
    if (!/^[a-z0-9_-]+$/i.test(task.id) || ids.has(task.id) || typeof task.title !== 'string'
      || !Array.isArray(task.acceptance) || !task.acceptance.length || task.acceptance.some(item => typeof item !== 'string' || !item)
      || !Array.isArray(task.paths) || !task.paths.length || !Array.isArray(task.checks)
      || !task.checks.length || !Array.isArray(task.dependsOn)) throw new Error('Invalid task definition.');
    task.paths.forEach(path => safeRelative(path.endsWith('/') ? path.slice(0, -1) : path));
    if (task.paths.some(path => pathsOverlap(path, configName))) throw new Error('Tasks cannot modify their verification contract.');
    if (task.role !== undefined && (typeof task.role !== 'string' || !TASK_ROLES.includes(task.role))) {
      throw new Error(`Invalid task role. Use ${TASK_ROLES.join(', ')}.`);
    }
    if (task.model !== undefined && !isValidTaskModel(task.model)) {
      throw new Error('Invalid task model identifier.');
    }
    if (task.checks.some(id => !project.config.checks.some(check => check.id === id))) throw new Error('Task references an unknown check.');
    if (!task.checks.some(id => project.config.checks.find(check => check.id === id)?.required)) throw new Error('Each task needs at least one required check.');
    ids.add(task.id);
  }
  const done = new Set();
  const ordered = [];
  while (done.size < queue.tasks.length) {
    const ready = queue.tasks.filter(task => !done.has(task.id) && task.dependsOn.every(id => done.has(id)));
    if (!ready.length) throw new Error('Task dependencies contain a cycle or unknown task.');
    ready.forEach(task => { done.add(task.id); ordered.push(task); });
  }
  return ordered;
}

function readState(path) {
  const state = readJson(path);
  const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
  const snapshot = value => value && typeof value.branch === 'string' && digest(value.fingerprint)
    && (value.indexHash === undefined || digest(value.indexHash))
    && value.files && typeof value.files === 'object' && !Array.isArray(value.files)
    && Object.values(value.files).every(value => value === null || digest(value));
  const limits = state?.approval?.limits;
  if (state?.version !== 1 || typeof state.id !== 'string' || typeof state.root !== 'string'
    || typeof state.projectId !== 'string' || typeof state.branch !== 'string' || !digest(state.contractHash)
    || !Number.isFinite(Date.parse(state.startedAt)) || !Number.isInteger(state.invocations) || state.invocations < 0
    || !['pending', 'running', 'needs_review', 'blocked', 'failed', 'canceled'].includes(state.status)
    || !['supervised', 'unsandboxed'].includes(state.approval?.execution)
    || (state.approval.model != null && (typeof state.approval.model !== 'string' || !state.approval.model))
    || (state.approval.trace !== undefined && !TRACE_MODES.includes(state.approval.trace))
    || !limits || ['maxTasks', 'maxAttempts', 'attemptTimeoutMs', 'totalTimeoutMs', 'maxInvocations'].some(key => !Number.isInteger(limits[key]) || limits[key] <= 0)
    || (limits.maxObservedTokens !== undefined && (!Number.isSafeInteger(limits.maxObservedTokens) || limits.maxObservedTokens <= 0
      || !Number.isSafeInteger(state.observedTotalTokens ?? 0) || (state.observedTotalTokens ?? 0) < 0
      || !Number.isSafeInteger(state.tokenUsageObservations ?? 0) || (state.tokenUsageObservations ?? 0) < 0
      || (state.tokenUsageObservations ?? 0) > state.invocations))
    || !snapshot(state.baseline) || !snapshot(state.checkpoint) || !Array.isArray(state.protectedPaths)
    || !Array.isArray(state.tasks) || !state.tasks.length || state.tasks.some(task => !task
      || typeof task.id !== 'string' || typeof task.title !== 'string' || !Array.isArray(task.acceptance)
      || !Array.isArray(task.paths) || !Array.isArray(task.checks) || !Array.isArray(task.dependsOn)
      || !Number.isInteger(task.attempts) || task.attempts < 0
      || !['pending', 'running', 'verifying', 'verified', 'correcting', 'failed', 'blocked', 'canceled'].includes(task.status))) {
    throw new Error('Invalid run state. Preserve it; no automatic reset is available.');
  }
  return state;
}

function taskEvidenceValid(project, state, task, index) {
  const earlier = state.tasks.slice(0, index).filter(other => other.status === 'verified' || other.evidence?.status === 'passed');
  return typeof task.verifiedFingerprint === 'string'
    && evidenceValid(project, task.evidence, [...earlier.flatMap(other => other.checks), ...task.checks], task.verifiedFingerprint);
}

function completedEvidenceValid(project, state, fingerprint) {
  return state.tasks.every((task, index) => task.status === 'verified' && taskEvidenceValid(project, state, task, index))
    && evidenceValid(project, state.finalEvidence, state.tasks.flatMap(task => task.checks), fingerprint);
}

function scopeProblems(before, after, task, protectedPaths) {
  const changed = changedPaths(before, after);
  return changed.filter(path => protectedPaths.some(guarded => pathMatchesProtected(path, guarded))
    || !task.paths.some(allowed => pathMatchesAllowed(path, allowed)));
}

const MAX_FEEDBACK_CHARS = 6000;

export function formatFeedback(feedback, maxChars = MAX_FEEDBACK_CHARS) {
  if (!Array.isArray(feedback) || !feedback.length) return '';
  const raw = JSON.stringify(feedback);
  if (raw.length <= maxChars) return raw;
  const perItemOutput = Math.max(120, Math.floor((maxChars - feedback.length * 140) / feedback.length));
  const compact = feedback.map(item => ({
    ...(item.id !== undefined ? { id: item.id } : {}),
    status: item.status,
    ...(item.exitCode !== undefined ? { exitCode: item.exitCode } : {}),
    ...(typeof item.output === 'string' && item.output
      ? { output: item.output.length > perItemOutput ? `...[truncated]\n${item.output.slice(-perItemOutput)}` : item.output }
      : {}),
  }));
  const serialized = JSON.stringify(compact);
  if (serialized.length <= maxChars) return serialized;
  return `${serialized.slice(0, Math.max(0, maxChars - 15))}...[truncated]`;
}

function promptFor(state, task, feedback) {
  const formattedFeedback = formatFeedback(feedback);
  const roleLines = taskPromptGuidance(task.role);
  return [
    'Work only on this approved task in the current repository. Read project instructions and inspect the existing diff first.',
    `Task ${task.id}: ${task.title}`, `Acceptance: ${JSON.stringify(task.acceptance)}`,
    ...roleLines,
    `Allowed project paths: ${JSON.stringify(task.paths)}`,
    `Protected verification files: ${JSON.stringify(state.protectedPaths)}`,
    'Do not modify verification definitions, weaken tests, change branch, commit, push, merge, install tools, change permissions, or access credentials.',
    'Use available skills when relevant. Missing optional skills do not authorize installation. Implement only this task.',
    'If you run checks, run only fast targeted checks for your changes; leave the full test suite to the Anth controller.',
    'The Anth controller will run the approved checks independently. Your done response is not verification.',
    formattedFeedback ? `Previous check failures: ${formattedFeedback}` : '',
  ].filter(Boolean).join('\n');
}

export function projectStatus(directory) {
  const project = loadProject(directory);
  const privateDirectory = stateDirectory(project.root), path = join(privateDirectory, 'run.json');
  if (existsSync(join(privateDirectory, 'state-alert.json'))) {
    return { status: 'blocked', reason: 'state_tampered', next: 'Inspect the preserved run state and alert; automatic resume is refused.' };
  }
  const verifier = verificationProcess(privateDirectory);
  const orphanedVerifier = verifier?.child && processIdentityAlive(verifier.controller) !== true;
  if (!existsSync(path)) return verifier?.child
    ? { status: orphanedVerifier ? 'interrupted' : 'verifying', reason: orphanedVerifier ? 'verification_interrupted' : null, projectId: project.config.projectId, childPid: verifier.child.pid, childState: processIdentityAlive(verifier.child), next: 'Inspect the verifier and its controller before restarting verification.' }
    : { status: 'no_run', projectId: project.config.projectId };
  const state = readState(path);
  if (state.projectId !== project.config.projectId || projectRoot(state.root) !== project.root) throw new Error('Run state belongs to another project location; preserve and reconcile it.');
  const current = workingTree(project.root);
  const taskMismatch = state.tasks.some((task, index) => task.status === 'verified' && !taskEvidenceValid(project, state, task, index));
  const evidenceMismatch = taskMismatch || (state.status === 'needs_review' && !completedEvidenceValid(project, state, current.fingerprint));
  const stale = evidenceMismatch || !gitStateMatches(state.baseline, current) || state.contractHash !== project.contractHash || state.checkpoint.fingerprint !== current.fingerprint;
  const interrupted = (state.status === 'running' && processIdentityAlive(state.controller) !== true) || orphanedVerifier;
  const active = !interrupted && state.status === 'running' && (state.activeCheck || state.tasks.some(task => ['running', 'verifying'].includes(task.status)));
  const acceptance = !state.ownerAcceptance ? 'pending'
    : stale || state.ownerAcceptance.fingerprint !== current.fingerprint ? 'stale' : state.ownerAcceptance.status;
  const changedFiles = changedPaths(state.baseline.files, current.files);
  const status = interrupted ? 'interrupted' : stale && !active ? 'stale' : state.status;
  const docFile = /(^|\/)(README|AGENTS|CLAUDE|HANDOFF)\.md$|^docs\//i;
  const docsHint = status === 'needs_review' && changedFiles.length > 0 && !changedFiles.some(file => docFile.test(file))
    ? 'Source changed with no doc updates — consider syncing README.md, AGENTS.md, or architecture docs.'
    : null;
  return {
    runId: state.id, status, evidenceStale: stale,
    evidenceProblem: evidenceMismatch ? 'verification_evidence_invalid' : !state.baseline.indexHash ? 'legacy_git_snapshot' : null,
    childPid: state.childPid ?? verifier?.child?.pid ?? null,
    checkpointPending: active && state.checkpoint.fingerprint !== current.fingerprint, execution: state.approval.execution,
    model: state.approval.model ?? null,
    traceMode: state.approval.trace ?? 'off',
    branch: state.branch, currentBranch: current.branch, commit: current.commit, baselineCommit: state.baseline.commit,
    changedFiles,
    ...(docsHint ? { docsHint } : {}),
    isolation: 'unsandboxed; no OS containment claimed',
    elevation: state.approval.elevation ?? null,
    humanAcceptance: acceptance,
    tasks: state.tasks.map(task => ({ id: task.id, title: task.title, ...(task.role ? { role: task.role } : {}), ...(task.model ? { model: task.model } : {}), acceptance: task.acceptance, status: task.status === 'verified' && (stale || (task.evidence?.fingerprint !== current.fingerprint && state.finalEvidence?.fingerprint !== current.fingerprint)) ? 'stale' : task.status, attempts: task.attempts, reason: task.reason ?? null,
      checks: Array.isArray(task.evidence?.results) ? task.evidence.results.filter(check => check && typeof check.id === 'string').map(check => ({ id: check.id, status: check.status, exitCode: check.exitCode })) : [] })),
    limits: state.approval.limits, invocations: state.invocations, reason: state.reason ?? state.error ?? null,
    elapsedMs: Math.max(0, Date.parse(state.finishedAt ?? new Date().toISOString()) - Date.parse(state.startedAt)),
    usage: { observed: state.usage ?? {}, responsesWithUsage: state.usageObservations ?? 0, complete: state.usageObservations === state.invocations,
      ...(state.approval.limits.maxObservedTokens === undefined ? {} : {
        observedTotalTokens: state.observedTotalTokens ?? 0,
        tokenUsageComplete: state.tokenUsageObservations === state.invocations,
      }) },
    next: interrupted ? 'Controller is dead or unconfirmed; inspect owned processes and reconcile the stale lock before resuming.'
      : active ? 'Running; current edits await controller reconciliation and verification.'
      : stale ? 'Inspect unexpected changes before resuming.' : state.status === 'needs_review' ? 'Inspect git diff and accept or request a focused follow-up.' : 'Resume only within the recorded approval.',
  };
}

export function acceptRun(directory, approved) {
  if (!approved) throw new Error('accept requires --approve after inspecting the diff and checks.');
  const project = loadProject(directory);
  const directoryPath = stateDirectory(project.root);
  assertNoOwnedProcess(directoryPath);
  const release = acquireLock(join(directoryPath, 'run.lock'), false, PROJECT_LOCK_RECOVERY_HINT);
  try {
    const report = projectStatus(project.root);
    if (report.status !== 'needs_review') throw new Error('Only a currently verified run can be accepted.');
    const path = join(directoryPath, 'run.json');
    const state = readState(path);
    state.ownerAcceptance = { status: 'accepted', at: new Date().toISOString(), fingerprint: state.checkpoint.fingerprint };
    atomicJson(path, state);
    recordAcceptance(directoryPath, state);
    return projectStatus(project.root);
  } finally { release(); }
}

export function archiveRun(directory, { approve = false, dryRun = false, clearStaleLock = false } = {}) {
  const project = loadProject(directory);
  const directoryPath = stateDirectory(project.root);
  assertNoOwnedProcess(directoryPath);
  const path = join(directoryPath, 'run.json');
  if (!existsSync(path)) {
    return { archived: false, status: 'no_run', projectId: project.config.projectId };
  }
  const state = readState(path);
  if (state.childPid && processIdentityAlive(state.childProcess ?? { pid: state.childPid }) !== false) {
    throw new Error('Previous agent may still be alive; refusing to archive active run.');
  }
  if (state.status === 'running' && processIdentityAlive(state.controller) !== false) {
    throw new Error('Run controller appears active; refusing to archive an active run.');
  }
  const baseArchive = join(directoryPath, `run-${state.id}.json`);
  const archivePath = existsSync(baseArchive) ? join(directoryPath, `run-${state.id}-${Date.now()}.json`) : baseArchive;
  if (dryRun) {
    return {
      action: 'preview',
      projectId: project.config.projectId,
      runId: state.id,
      status: state.status,
      branch: state.branch,
      source: path,
      archivePath,
    };
  }
  if (!approve) {
    throw new Error('archive requires explicit --approve after reviewing --dry-run.');
  }
  const release = acquireLock(join(directoryPath, 'run.lock'), clearStaleLock, PROJECT_LOCK_RECOVERY_HINT);
  try {
    plainPath(path);
    plainPath(archivePath);
    renameSync(path, archivePath);
    return {
      archived: true,
      projectId: project.config.projectId,
      runId: state.id,
      status: state.status,
      branch: state.branch,
      archivePath,
      next: 'no_run',
    };
  } finally {
    release();
  }
}

export async function runManaged(options, agent = agyAttempt) {
  const project = loadProject(options.project);
  if (!project.config.checksApproved) throw new Error('Approve the project check contract first.');
  const authorize = () => agent === agyAttempt ? executionContext(options.execution)
    : { execution: options.execution ?? defaultPolicy.defaultExecution, elevated: null, allowElevated: false, policyApprovedAt: null };
  const directory = stateDirectory(project.root);
  const path = join(directory, 'run.json');
  if (existsSync(join(directory, 'state-alert.json'))) throw new Error('State integrity alert requires manual reconciliation.');
  assertNoOwnedProcess(directory);
  if (existsSync(path)) {
    const previous = readState(path);
    if (previous.childPid && processIdentityAlive(previous.childProcess ?? { pid: previous.childPid }) !== false) throw new Error('Previous agent may still be alive; refusing a second writer.');
  }
  const release = acquireLock(join(directory, 'run.lock'), options.clearStaleLock, PROJECT_LOCK_RECOVERY_HINT);
  const cancellation = new AbortController();
  const stop = () => cancellation.abort('user_canceled');
  options.signal?.addEventListener('abort', stop, { once: true });
  if (options.signal?.aborted) stop();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  let state;
  let timer;
  let persistedHash;
  let stateTampered = false;
  let observe;
  const save = () => {
    if (persistedHash && (!existsSync(path) || hash(readFileSync(path)) !== persistedHash)) {
      stateTampered = true;
      throw new Error('Controller-owned state changed during the managed run.');
    }
    if (existsSync(path)) atomicJson(join(directory, 'run.previous.json'), readState(path));
    atomicJson(path, state);
    persistedHash = hash(readFileSync(path));
    const warning = observe?.(state);
    if (warning) {
      state.observabilityWarning = warning;
      atomicJson(path, state);
      persistedHash = hash(readFileSync(path));
    }
  };
  try {
    if (existsSync(join(directory, 'state-alert.json'))) throw new Error('State integrity alert requires manual reconciliation.');
    if (options.resume) {
      state = readState(path);
      if (state.safetyBlock) throw new Error('This run has a scope/state safety blocker; inspect and explicitly approve a new run after reconciliation.');
      if (state.childPid && processIdentityAlive(state.childProcess ?? { pid: state.childPid }) !== false) throw new Error('Previous agent may still be alive; refusing a second writer.');
      if (projectRoot(state.root) !== project.root || state.contractHash !== project.contractHash) throw new Error('Project identity or check contract changed.');
      const current = workingTree(project.root);
      if (current.branch !== state.branch) throw new Error('Branch mismatch; no automatic switch on resume.');
      if (!gitStateMatches(state.baseline, current)) throw new Error('Git HEAD/index changed or legacy index evidence is missing; preserve and reconcile with a new approved run.');
      const invalidEvidence = state.tasks.some((task, index) => task.status === 'verified' && !taskEvidenceValid(project, state, task, index))
        || (state.status === 'needs_review' && !completedEvidenceValid(project, state, current.fingerprint));
      const interruptedCheck = state.tasks.find(task => task.status === 'verifying');
      if (interruptedCheck) {
        interruptedCheck.status = 'pending';
        interruptedCheck.resumeVerification = true;
        delete interruptedCheck.evidence;
        delete interruptedCheck.activeCheck;
      }
      if (current.fingerprint !== state.checkpoint.fingerprint) {
        const active = interruptedCheck ?? state.tasks.find(task => task.status === 'running');
        if (!active || scopeProblems(state.checkpoint.files, current.files, active, state.protectedPaths).length) {
          throw new Error('Unexpected working-tree changes; preserve and reconcile before resuming.');
        }
        active.status = 'pending';
        active.reason = 'interrupted; verification required';
        active.resumeVerification = true;
        state.checkpoint = current;
      }
      if (invalidEvidence) {
        const preserved = join(directory, `run-evidence-invalid-${crypto.randomUUID()}.json`);
        plainPath(preserved); copyFileSync(path, preserved, constants.COPYFILE_EXCL);
        state.tasks.forEach(task => { task.status = 'pending'; task.resumeVerification = true; delete task.evidence; });
        delete state.finalEvidence; delete state.ownerAcceptance;
      }
      state.childPid = null; delete state.childProcess; delete state.activeCheck;
      state.approval.elevation = { ...authorize(), execution: state.approval.execution };
      delete state.error;
      delete state.reason;
      delete state.finishedAt;
    } else {
      if (existsSync(path)) {
        const previous = readState(path);
        if (previous.childPid && processIdentityAlive(previous.childProcess ?? { pid: previous.childPid }) !== false) throw new Error('Previous agent may still be alive; refusing a second writer.');
        if (!['needs_review', 'failed', 'blocked', 'canceled'].includes(previous.status)) throw new Error('An unfinished run exists; resume it instead.');
      }
      if (!options.approve) throw new Error('run requires --approve for the task file, contract, branch, mode, and limits.');
      if (!options.tasks) throw new Error('run requires --tasks <queue.json>.');
      plainPath(options.tasks);
      const tasks = validateTasks(readJson(options.tasks), project);
      const limits = { maxTasks: options.maxTasks ?? 3, maxAttempts: options.maxAttempts ?? 3, attemptTimeoutMs: options.attemptTimeoutMs ?? 300_000, totalTimeoutMs: options.totalTimeoutMs ?? 1_800_000, maxInvocations: options.maxInvocations ?? 9 };
      if (options.maxObservedTokens !== undefined) limits.maxObservedTokens = options.maxObservedTokens;
      if (Object.values(limits).some(value => !Number.isInteger(value) || value <= 0) || tasks.length > limits.maxTasks) throw new Error('Invalid or exceeded run limits.');
      if (limits.maxObservedTokens !== undefined && !Number.isSafeInteger(limits.maxObservedTokens)) throw new Error('Invalid observed token threshold.');
      if (tasks.length > 1 && !options.branch) throw new Error('A batch needs an explicitly approved related-work --branch.');
      const context = authorize();
      const sizeCheck = largeRepoWarning(project.root, options.largeRepoThreshold);
      if (sizeCheck.warning) console.error(`Anth warning: ${sizeCheck.warning}`);
      const original = workingTree(project.root);
      const dirty = git(project.root, ['status', '--porcelain', '--untracked-files=all']);
      if (dirty && !options.allowDirty) throw new Error('Working tree is dirty. Preserve it; use explicit --allow-dirty only after reviewing the existing diff.');
      const branch = options.branch ?? `fix/anth-${tasks[0].id}`;
      if (!isValidBranchName(branch)) throw new Error('Invalid feature/fix branch name.');
      if (original.branch !== branch) git(project.root, ['switch', '-c', branch]);
      const checkpoint = workingTree(project.root);
      const protectedPaths = [...new Set([...project.config.protectedPaths, ...Object.keys(checkpoint.files).filter(path => AUTO_PROTECTED.test(path))])];
      const trace = parseTraceMode(options.trace, DEFAULT_TRACE_MODE);
      state = {
        version: 1, id: crypto.randomUUID(), projectId: project.config.projectId, root: project.root,
        branch, contractHash: project.contractHash, queueHash: hash(readFileSync(options.tasks)),
        approval: { at: new Date().toISOString(), execution: context.execution, model: options.model ?? null, trace, elevation: context, limits, signingRequired: project.config.signingRequired, allowedDirty: !!options.allowDirty },
        status: 'pending', startedAt: new Date().toISOString(), invocations: 0, childPid: null,
        observedTotalTokens: 0, tokenUsageObservations: 0,
        baseline: checkpoint, checkpoint, protectedPaths,
        tasks: tasks.map(task => ({ ...task, status: 'pending', attempts: 0 })),
      };
      if (existsSync(path)) {
        const previous = readState(path);
        atomicJson(join(directory, `run-${previous.id}.json`), previous);
      }
    }
    state.controller = processIdentity();
    observe = observeRun(directory, project.config.checks, { provider: agent === agyAttempt ? 'agy' : 'custom', resumed: !!options.resume });
    save();
    const remaining = state.approval.limits.totalTimeoutMs - (Date.now() - Date.parse(state.startedAt));
    if (remaining <= 0) { state.status = 'blocked'; state.reason = 'total_timeout'; state.finishedAt = new Date().toISOString(); save(); return projectStatus(project.root); }
    timer = setTimeout(() => cancellation.abort('total_timeout'), remaining);
    const deadline = Date.now() + remaining;
    const verificationOptions = (task, phase) => ({
      timeoutMs: Math.max(1, deadline - Date.now()), signal: cancellation.signal, expectedFingerprint: state.checkpoint.fingerprint,
      onStart: id => { state.activeCheck = { id, phase }; if (task) task.activeCheck = id; save(); },
      onSpawn: (pid, identity) => { state.childPid = pid; state.childProcess = identity; save(); },
      onComplete: result => { if (!result.cleanupError) { state.childPid = null; delete state.childProcess; } delete state.activeCheck; save(); },
    });
    state.status = 'running';
    const limits = state.approval.limits;
    const traceMode = state.approval.trace ?? 'off';
    const recordTrace = payload => {
      if (traceMode === 'off') return;
      if (traceMode === 'on-failure' && payload.trigger === 'always') return;
      const outcome = writeTrace(directory, state.id, {
        model: state.approval.model ?? null,
        ...payload,
        execution: state.approval.execution,
        branch: state.branch,
      });
      if (!outcome.ok && !state.observabilityWarning) {
        state.observabilityWarning = outcome.warning;
        save();
      }
    };
    for (const task of state.tasks) {
      if (task.status === 'verified') continue;
      if (!task.dependsOn.every(id => state.tasks.find(other => other.id === id)?.status === 'verified')) {
        task.status = 'blocked'; task.reason = 'dependency'; save(); continue;
      }
      const checks = [...new Set([...state.tasks.filter(other => other.status === 'verified').flatMap(other => other.checks), ...task.checks])];
      let feedback;
      if (task.resumeVerification && !cancellation.signal.aborted) {
        task.status = 'verifying'; save();
        task.evidence = await verify(project, checks, verificationOptions(task, 'resume'));
        delete task.resumeVerification; delete task.activeCheck;
        state.checkpoint = workingTree(project.root);
        if (task.evidence.sourceChangedDuringChecks) {
          task.status = 'blocked'; task.reason = 'verification_changed_source'; state.safetyBlock = true; save();
          recordTrace({ invocation: state.invocations, taskId: task.id, attempt: task.attempts, phase: 'resume', trigger: 'verification_changed_source', outcome: task.status, checks: task.evidence.results });
          break;
        }
        if (task.evidence.status === 'passed') {
          task.status = 'verified'; task.verifiedFingerprint = task.evidence.fingerprint; save();
          recordTrace({ invocation: state.invocations, taskId: task.id, attempt: task.attempts, phase: 'resume', trigger: 'always', outcome: task.status, checks: task.evidence.results });
          continue;
        }
        task.status = 'pending'; feedback = task.evidence.results; save();
        recordTrace({ invocation: state.invocations, taskId: task.id, attempt: task.attempts, phase: 'resume', trigger: 'check_failed', outcome: task.status, checks: task.evidence.results });
      }
      while (task.attempts < limits.maxAttempts && state.invocations < limits.maxInvocations && !cancellation.signal.aborted) {
        if (Date.now() >= deadline) break;
        if (limits.maxObservedTokens !== undefined && state.invocations > 0) {
          const reason = state.tokenUsageObservations !== state.invocations ? 'token_usage_unavailable'
            : state.observedTotalTokens >= limits.maxObservedTokens ? 'observed_token_limit' : null;
          if (reason) { task.status = 'blocked'; task.reason = reason; save(); break; }
        }
        if (loadProject(project.root).contractHash !== state.contractHash) throw new Error('Verification contract changed.');
        const before = workingTree(project.root);
        if (before.fingerprint !== state.checkpoint.fingerprint) throw new Error('Working tree changed outside the recorded checkpoint.');
        if (deadline - Date.now() <= 0) { cancellation.abort('total_timeout'); break; }
        task.attempts++; state.invocations++; task.status = 'running'; task.reason = null; save();
        const attemptBudgetMs = Math.min(limits.attemptTimeoutMs, deadline - Date.now());
        if (attemptBudgetMs <= 0) { cancellation.abort('total_timeout'); break; }
        const collector = traceMode === 'off' ? null : createTraceCollector();
        const attemptModel = state.approval.model ?? task.model ?? undefined;
        const traceContext = { role: task.role ?? null, model: attemptModel ?? null };
        const response = await agent({
          root: project.root, prompt: promptFor(state, task, feedback), execution: state.approval.execution,
          model: attemptModel,
          timeoutMs: attemptBudgetMs, signal: cancellation.signal,
          onSpawn: pid => { state.childPid = pid; state.childProcess = processIdentity(pid); save(); },
          onTraceEvent: collector?.record,
        });
        if (!existsSync(path) || hash(readFileSync(path)) !== persistedHash) {
          stateTampered = true;
          throw new Error('Controller-owned state changed during the agent attempt.');
        }
        if (response.reason !== 'cleanup_unconfirmed') { state.childPid = null; delete state.childProcess; }
        const after = workingTree(project.root);
        const changed = changedPaths(before.files, after.files);
        const scope = scopeProblems(before.files, after.files, task, state.protectedPaths);
        const scopeInfo = { changedFiles: changed, outOfScope: scope, headChanged: before.commit !== after.commit, indexChanged: before.indexHash !== after.indexHash };
        if (after.branch !== state.branch || !gitStateMatches(before, after) || scope.length || loadProject(project.root).contractHash !== state.contractHash) {
          task.status = 'blocked'; task.reason = 'scope_or_contract_changed'; task.outOfScope = scope; state.safetyBlock = true; state.checkpoint = after; save();
          recordTrace({ ...traceContext, invocation: state.invocations, taskId: task.id, attempt: task.attempts, phase: 'task', trigger: 'scope_or_contract_changed', outcome: task.status, agent: response, stream: collector?.snapshot(), scope: scopeInfo });
          break;
        }
        state.checkpoint = after;
        task.agent = response;
        const totalTokens = response.usage?.total_tokens;
        const observedTotal = (state.observedTotalTokens ?? 0) + totalTokens;
        if (Number.isSafeInteger(totalTokens) && totalTokens >= 0 && Number.isSafeInteger(observedTotal)) {
          state.observedTotalTokens = observedTotal;
          state.tokenUsageObservations = (state.tokenUsageObservations ?? 0) + 1;
        }
        if (response.usage && Object.keys(response.usage).length) {
          state.usage ??= {};
          for (const [key, value] of Object.entries(response.usage)) {
            if (Number.isFinite(value) && value >= 0) state.usage[key] = (state.usage[key] ?? 0) + value;
          }
          state.usageObservations = (state.usageObservations ?? 0) + 1;
        }
        if (response.status !== 'responded') {
          task.status = 'blocked'; task.reason = response.reason; save();
          recordTrace({ ...traceContext, invocation: state.invocations, taskId: task.id, attempt: task.attempts, phase: 'task', trigger: response.reason ?? 'agent_blocked', outcome: task.status, agent: response, stream: collector?.snapshot(), scope: scopeInfo });
          break;
        }
        if (changed.length === 0 && task.allowNoChange !== true) {
          task.status = 'correcting'; task.reason = 'no_changes'; feedback = [{ status: 'failed', output: 'No implementation changes observed.' }]; save();
          recordTrace({ ...traceContext, invocation: state.invocations, taskId: task.id, attempt: task.attempts, phase: 'task', trigger: 'no_changes', outcome: task.status, agent: response, stream: collector?.snapshot(), scope: scopeInfo });
          continue;
        }
        task.status = 'verifying'; save();
        task.evidence = await verify(project, checks, verificationOptions(task, 'task'));
        delete task.activeCheck;
        state.checkpoint = workingTree(project.root);
        if (scopeProblems(after.files, state.checkpoint.files, task, state.protectedPaths).length || task.evidence.sourceChangedDuringChecks) {
          task.status = 'blocked'; task.reason = 'verification_changed_source'; state.safetyBlock = true; save();
          recordTrace({ ...traceContext, invocation: state.invocations, taskId: task.id, attempt: task.attempts, phase: 'task', trigger: 'verification_changed_source', outcome: task.status, agent: response, stream: collector?.snapshot(), scope: scopeInfo, checks: task.evidence.results });
          break;
        }
        if (task.evidence.status === 'passed') {
          task.status = 'verified'; task.verifiedFingerprint = task.evidence.fingerprint; task.reason = null; save();
          recordTrace({ ...traceContext, invocation: state.invocations, taskId: task.id, attempt: task.attempts, phase: 'task', trigger: 'always', outcome: task.status, agent: response, stream: collector?.snapshot(), scope: scopeInfo, checks: task.evidence.results });
          break;
        }
        task.status = 'correcting'; feedback = task.evidence.results.filter(check => check.status !== 'passed'); save();
        recordTrace({ ...traceContext, invocation: state.invocations, taskId: task.id, attempt: task.attempts, phase: 'task', trigger: 'check_failed', outcome: task.status, agent: response, stream: collector?.snapshot(), scope: scopeInfo, checks: task.evidence.results });
      }
      if (task.status === 'correcting' || task.status === 'pending' || task.status === 'running') {
        task.status = cancellation.signal.aborted ? 'canceled' : 'failed'; task.reason = cancellation.signal.reason ?? 'execution_limit'; save();
      }
      if (cancellation.signal.aborted || state.safetyBlock || task.agent?.status === 'blocked'
        || task.reason === 'token_usage_unavailable' || task.reason === 'observed_token_limit') break;
    }
    // Later tasks can change behavior verified earlier; recheck before reporting completion.
    if (state.tasks.every(task => task.status === 'verified') && !cancellation.signal.aborted && Date.now() < deadline) {
      const checks = [...new Set(state.tasks.flatMap(task => task.checks))];
      state.finalEvidence = await verify(project, checks, verificationOptions(null, 'final'));
      state.checkpoint = workingTree(project.root);
      if (state.finalEvidence.status !== 'passed') {
        state.tasks.forEach(task => { task.status = 'blocked'; task.reason = 'final_verification_failed'; });
        recordTrace({ invocation: state.invocations, taskId: null, attempt: null, phase: 'final', trigger: 'final_verification_failed', outcome: 'blocked', checks: state.finalEvidence.results });
      } else {
        recordTrace({ invocation: state.invocations, taskId: null, attempt: null, phase: 'final', trigger: 'always', outcome: 'passed', checks: state.finalEvidence.results });
      }
    }
    state.reason = cancellation.signal.reason ?? state.tasks.find(task => task.reason === 'token_usage_unavailable' || task.reason === 'observed_token_limit')?.reason ?? null;
    state.status = cancellation.signal.aborted ? (state.reason === 'total_timeout' ? 'blocked' : 'canceled') : state.tasks.every(task => task.status === 'verified') && state.finalEvidence?.status === 'passed' ? 'needs_review' : 'blocked';
    state.finishedAt = new Date().toISOString();
    save();
    return projectStatus(project.root);
  } catch (error) {
    if (persistedHash && (!existsSync(path) || hash(readFileSync(path)) !== persistedHash)) stateTampered = true;
    if (stateTampered) {
      atomicJson(join(directory, 'run.recovery.json'), state);
      atomicJson(join(directory, 'state-alert.json'), { version: 1, runId: state.id, error: error.message, at: new Date().toISOString() });
    }
    else if (state && persistedHash) { state.status = 'blocked'; state.error = error.message; state.finishedAt = new Date().toISOString(); atomicJson(path, state); observe?.(state); }
    throw error;
  } finally {
    clearTimeout(timer);
    process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop);
    options.signal?.removeEventListener('abort', stop);
    release();
  }
}

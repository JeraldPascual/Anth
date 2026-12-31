import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { hash, plainPath } from './local.mjs';
import { redact } from './process.mjs';

const types = new Set(['run_started', 'run_resumed', 'run_finished', 'task_state', 'invocation_started', 'invocation_finished', 'verification_started', 'verification_result', 'human_acceptance']);
const fields = new Set(['provider', 'model', 'commit', 'fingerprint', 'status', 'from', 'to', 'attempt', 'invocation', 'taskCount', 'durationMs', 'exitCode', 'required', 'checkId', 'command', 'commandHash', 'argumentCount', 'phase', 'reason', 'totalTokens', 'regressionEligible', 'regression', 'elevated', 'execution', 'allowElevated', 'snapshot', 'traceMode']);
const reasons = new Set(['quota', 'authentication', 'permission_denied', 'timeout', 'total_timeout', 'canceled', 'user_canceled', 'scope_or_contract_changed', 'verification_changed_source', 'no_changes', 'execution_limit', 'dependency', 'token_usage_unavailable', 'observed_token_limit', 'final_verification_failed', 'cleanup_unconfirmed']);
const failure = value => value == null ? null : reasons.has(value) ? value : 'other';

function eventPath(directory, runId) {
  if (!/^[a-f0-9-]{36}$/i.test(runId)) throw new Error('Invalid event run identifier.');
  const path = join(directory, 'events', `${runId}.jsonl`);
  plainPath(path);
  return path;
}

function cleanData(data) {
  return Object.fromEntries(Object.entries(data).filter(([key, value]) => fields.has(key)
    && (value === null || typeof value === 'boolean' || typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))))
    .map(([key, value]) => [key, typeof value === 'string' ? redact(value).slice(0, 512) : value]));
}

export function readEvents(directory, runId) {
  const events = [];
  try {
    const path = eventPath(directory, runId);
    if (!existsSync(path)) return { events, problem: 'unavailable' };
    if (statSync(path).size > 16 * 1024 * 1024) return { events, problem: 'size_limit' };
    const bytes = readFileSync(path);
    const text = bytes.toString('utf8');
    for (const line of text.split('\n').filter(Boolean)) {
      const item = JSON.parse(line);
      if (item.schemaVersion !== 1 || item.runId !== runId || !types.has(item.type)
        || item.sequence !== events.length + 1 || !Number.isFinite(Date.parse(item.timestamp))
        || (item.taskId !== null && typeof item.taskId !== 'string') || !item.data || typeof item.data !== 'object') throw new Error('Invalid event.');
      events.push({ schemaVersion: 1, sequence: item.sequence, runId, taskId: item.taskId === null ? null : redact(item.taskId), type: item.type, timestamp: item.timestamp, data: cleanData(item.data) });
    }
    return { events, problem: text.endsWith('\n') ? null : 'truncated' };
  } catch { return { events, problem: 'invalid_or_unreadable' }; }
}

function writer(directory, runId) {
  let sequence;
  return (type, taskId, data, timestamp = new Date().toISOString()) => {
    const path = eventPath(directory, runId);
    if (sequence === undefined) {
      const journal = readEvents(directory, runId);
      if (journal.problem && journal.problem !== 'unavailable') throw new Error('Existing event journal needs inspection.');
      sequence = journal.events.length;
    }
    mkdirSync(join(directory, 'events'), { recursive: true });
    appendFileSync(path, JSON.stringify({ schemaVersion: 1, sequence: sequence + 1, runId, taskId: taskId == null ? null : redact(taskId), type, timestamp, data: cleanData(data) }) + '\n');
    sequence++;
  };
}

export function observeRun(directory, checks, { provider, resumed = false } = {}) {
  let previous, append, disabled = false;
  const results = (state, evidence, taskId, phase, attempt) => {
    for (const result of evidence.results) {
      const check = checks.find(item => item.id === result.id);
      const eligible = state.tasks.some(task => task.id !== taskId && task.status === 'verified' && task.checks.includes(result.id));
      append('verification_result', taskId, { phase, attempt, checkId: result.id, status: result.status, required: result.required,
        exitCode: result.exitCode ?? null, durationMs: result.durationMs ?? null,
        command: check ? basename(check.command.replaceAll('\\', '/')) : null,
        commandHash: check ? hash(JSON.stringify(check)) : null, argumentCount: check?.args.length ?? null,
        regressionEligible: eligible, regression: eligible && result.required && result.status !== 'passed' }, evidence.finishedAt);
    }
  };
  return state => {
    if (disabled) return null;
    try {
      if (!append) {
        append = writer(directory, state.id);
        append(resumed ? 'run_resumed' : 'run_started', null, { provider, model: state.approval.model ?? null,
          commit: state.baseline.commit, fingerprint: state.checkpoint.fingerprint, taskCount: state.tasks.length,
          elevated: state.approval.elevation.elevated, execution: state.approval.execution, allowElevated: state.approval.elevation.allowElevated,
          traceMode: state.approval.trace ?? 'off' });
      }
      for (const task of state.tasks) {
        const old = previous?.tasks.find(item => item.id === task.id);
        if (!old || old.status !== task.status) append('task_state', task.id, { from: old?.status ?? null, to: task.status, attempt: task.attempts, reason: failure(task.reason), snapshot: !previous && resumed });
        if (old && task.attempts > old.attempts) append('invocation_started', task.id, { attempt: task.attempts, invocation: state.invocations, provider, model: state.approval.model ?? null });
        if (task.agent && task.agent !== old?.agent && (!resumed || previous)) append('invocation_finished', task.id, {
          attempt: task.attempts, status: task.agent.status, reason: failure(task.agent.reason), durationMs: task.agent.durationMs ?? null,
          totalTokens: Number.isSafeInteger(task.agent.usage?.total_tokens) && task.agent.usage.total_tokens >= 0 ? task.agent.usage.total_tokens : null });
        if (task.activeCheck && task.activeCheck !== old?.activeCheck) append('verification_started', task.id, { checkId: task.activeCheck, attempt: task.attempts, phase: 'task' });
        if (task.evidence && task.evidence !== old?.evidence && (!resumed || previous)) results(state, task.evidence, task.id, 'task', task.attempts);
      }
      if (state.finalEvidence && state.finalEvidence !== previous?.finalEvidence && (!resumed || previous)) results(state, state.finalEvidence, null, 'final', null);
      if (state.finishedAt && state.finishedAt !== previous?.finishedAt) append('run_finished', null, {
        status: state.status, reason: failure(state.reason ?? state.error ?? state.tasks.find(task => ['blocked', 'failed', 'canceled'].includes(task.status))?.reason), commit: state.checkpoint.commit,
        fingerprint: state.checkpoint.fingerprint, durationMs: Math.max(0, Date.parse(state.finishedAt) - Date.parse(state.startedAt)) }, state.finishedAt);
      previous = { finishedAt: state.finishedAt, finalEvidence: state.finalEvidence, tasks: state.tasks.map(task => ({ id: task.id, status: task.status, attempts: task.attempts, agent: task.agent, activeCheck: task.activeCheck, evidence: task.evidence })) };
      return null;
    } catch {
      disabled = true;
      console.error('Anth: execution event journal unavailable; run state remains authoritative.');
      return 'event_journal_unavailable';
    }
  };
}

export function recordAcceptance(directory, state) {
  try { writer(directory, state.id)('human_acceptance', null, { status: 'accepted', fingerprint: state.checkpoint.fingerprint }, state.ownerAcceptance.at); }
  catch { console.error('Anth: acceptance saved, but its event journal is unavailable.'); }
}

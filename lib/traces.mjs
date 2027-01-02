import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { atomicJson, hash, inspect, plainPath, readJson } from './local.mjs';
import { redact } from './process.mjs';
import { loadProject, stateDirectory } from './project.mjs';

export const TRACE_MODES = ['off', 'on-failure', 'always'];
export const DEFAULT_TRACE_MODE = 'on-failure';

const MAX_STEPS = 200;
const MAX_TEXT_PREVIEW = 2048;
const MAX_TARGET_PREVIEW = 256;
const MAX_ERROR_PREVIEW = 512;
const MAX_CHECK_OUTPUT = 4000;
const MAX_STDERR_TAIL = 1000;
const MAX_TRACE_BYTES = 256 * 1024;
const MAX_TOTAL_SCAN_BYTES = 16 * 1024 * 1024;

export const permissionFailure = error => /denied|requires approval|not authorized|blocked by .*hook/i.test(
  typeof error === 'string' ? error : `${error?.type ?? ''} ${error?.message ?? ''}`,
);

export function parseTraceMode(value, fallback = DEFAULT_TRACE_MODE) {
  if (value === undefined || value === null) return fallback;
  if (value === true) return 'always';
  if (typeof value === 'string' && TRACE_MODES.includes(value)) return value;
  throw new Error('Unknown trace mode. Use off, on-failure, or always.');
}

function cleanText(value, limit) {
  if (value == null) return null;
  const text = typeof value === 'string' ? value : (() => { try { return JSON.stringify(value); } catch { return String(value); } })();
  return redact(text).slice(0, limit);
}

function extractTarget(toolInfo) {
  if (!toolInfo || typeof toolInfo !== 'object') return null;
  const params = toolInfo.parameters ?? toolInfo.args ?? toolInfo.input;
  if (params && typeof params === 'object' && !Array.isArray(params)) {
    for (const key of ['Path', 'path', 'file_path', 'filePath', 'AbsolutePath', 'TargetFile', 'CommandLine', 'command', 'url', 'query', 'Pattern', 'pattern']) {
      if (typeof params[key] === 'string' && params[key].trim()) return cleanText(params[key], MAX_TARGET_PREVIEW);
    }
    const keys = Object.keys(params);
    if (keys.length) return cleanText(params, MAX_TARGET_PREVIEW);
  }
  if (typeof params === 'string' && params.trim()) return cleanText(params, MAX_TARGET_PREVIEW);
  for (const key of ['target', 'path', 'command']) {
    if (typeof toolInfo[key] === 'string' && toolInfo[key].trim()) return cleanText(toolInfo[key], MAX_TARGET_PREVIEW);
  }
  return null;
}

export function createTraceCollector() {
  let eventCount = 0;
  let truncatedEvents = 0;
  let toolCalls = 0;
  let deniedTools = 0;
  let textChars = 0;
  let textPreview = '';
  const steps = [];
  const toolStepByKey = new Map();

  return {
    record(event) {
      try {
        if (!event || typeof event !== 'object') return;
        eventCount++;
        if (event.event === 'step_update' && event.step_update && typeof event.step_update === 'object') {
          const step = event.step_update;
          const delta = typeof step.text_delta === 'string' ? step.text_delta : typeof step.text === 'string' ? step.text : null;
          if (delta) {
            textChars += delta.length;
            if (textPreview.length < MAX_TEXT_PREVIEW) {
              const room = MAX_TEXT_PREVIEW - textPreview.length;
              textPreview += redact(delta).slice(0, room);
            }
          }
          if (step.tool_info && typeof step.tool_info === 'object') {
            const name = cleanText(step.tool_info.name ?? step.tool_info.tool_name ?? step.tool_info.type ?? 'unknown', 128);
            const target = extractTarget(step.tool_info);
            const denied = permissionFailure(step.tool_info.error);
            const error = step.tool_info.error ? cleanText(
              typeof step.tool_info.error === 'string' ? step.tool_info.error : `${step.tool_info.error.type ?? ''} ${step.tool_info.error.message ?? ''}`.trim(),
              MAX_ERROR_PREVIEW,
            ) : null;
            const rawKey = step.step_index ?? step.index ?? step.id ?? step.tool_info.call_id ?? step.tool_info.id ?? null;
            const key = rawKey != null ? String(rawKey) : null;
            const statusText = String(step.status ?? step.tool_info.status ?? '').toLowerCase();
            const hasOutput = step.tool_info.output != null || step.tool_info.result != null;
            const looksCompleted = hasOutput || error != null || /done|complete|finish|error|fail|denied/.test(statusText);

            let existing = key !== null ? toolStepByKey.get(key) : null;
            if (!existing && key === null && steps.length > 0) {
              const last = steps[steps.length - 1];
              if (last.kind === 'tool' && !last._completed && last.name === name && last.target === target
                && (looksCompleted || !last._seenSecond)) {
                existing = last;
              }
            }

            if (existing) {
              if (target && !existing.target) existing.target = target;
              if (denied && !existing.denied) { existing.denied = true; deniedTools++; }
              if (error) existing.error = error;
              existing._seenSecond = true;
              if (looksCompleted || key === null) existing._completed = true;
            } else {
              toolCalls++;
              if (denied) deniedTools++;
              if (steps.length < MAX_STEPS) {
                const entry = {
                  index: steps.length + 1,
                  kind: 'tool',
                  name,
                  target,
                  denied,
                  error,
                  _completed: looksCompleted,
                  _seenSecond: false,
                };
                steps.push(entry);
                if (key !== null) toolStepByKey.set(key, entry);
              } else {
                truncatedEvents++;
              }
            }
          }
        } else if (event.event === 'result' && event.result && typeof event.result === 'object') {
          if (steps.length < MAX_STEPS) {
            steps.push({
              index: steps.length + 1,
              kind: 'result',
              status: cleanText(event.result.status ?? null, 64),
              error: event.result.error ? cleanText(event.result.error, MAX_ERROR_PREVIEW) : null,
            });
          } else {
            truncatedEvents++;
          }
        }
      } catch {
        truncatedEvents++;
      }
    },
    snapshot() {
      return {
        eventCount,
        truncatedEvents,
        toolCalls,
        deniedTools,
        textChars,
        textPreview: textPreview || null,
        steps: steps.map(({ _completed, _seenSecond, ...publicStep }) => ({ ...publicStep })),
      };
    },
  };
}

function assertValidRunId(runId) {
  if (typeof runId !== 'string' || !/^[a-f0-9-]{36}$/i.test(runId)) throw new Error('Invalid trace run identifier.');
}

function assertValidTraceFile(file) {
  if (typeof file !== 'string' || !file || file.includes('/') || file.includes('\\') || file.includes('..')
    || !file.endsWith('.json') || file.includes('.pending') || !/^[a-z0-9._-]+$/i.test(file)) {
    throw new Error('Invalid trace file name.');
  }
}

function tracesRoot(directory) {
  const path = join(directory, 'traces');
  plainPath(path);
  return path;
}

function runTracesDir(directory, runId) {
  assertValidRunId(runId);
  const root = tracesRoot(directory);
  const dir = join(root, runId);
  plainPath(dir);
  return { root, dir };
}

function nextSequence(dir) {
  if (!existsSync(dir)) return 1;
  let max = 0;
  for (const name of readdirSync(dir)) {
    const match = /^(\d{3,})-/.exec(name);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return max + 1;
}

function traceFileName(sequence, { phase, taskId, attempt }) {
  const prefix = String(sequence).padStart(3, '0');
  if (phase === 'final') return `${prefix}-final.json`;
  if (typeof taskId !== 'string' || !/^[a-z0-9_-]+$/i.test(taskId)) throw new Error('Invalid trace task identifier.');
  const suffix = phase === 'resume' ? '-resume' : '';
  return `${prefix}-${taskId}-a${Number.isInteger(attempt) && attempt >= 0 ? attempt : 0}${suffix}.json`;
}

function sanitizeRecord(runId, record) {
  const stream = record.stream ?? {
    eventCount: 0, truncatedEvents: 0, toolCalls: 0, deniedTools: 0, textChars: 0, textPreview: null, steps: [],
  };
  const payload = {
    schemaVersion: 1,
    runId,
    invocation: Number.isInteger(record.invocation) ? record.invocation : null,
    taskId: record.taskId == null ? null : cleanText(record.taskId, 128),
    attempt: Number.isInteger(record.attempt) ? record.attempt : null,
    phase: record.phase ?? 'task',
    trigger: cleanText(record.trigger ?? 'unknown', 64),
    outcome: cleanText(record.outcome ?? 'unknown', 64),
    recordedAt: record.recordedAt ?? new Date().toISOString(),
    role: record.role == null ? null : cleanText(record.role, 64),
    model: record.model == null ? null : cleanText(record.model, 128),
    execution: record.execution ?? null,
    branch: record.branch == null ? null : cleanText(record.branch, 256),
    agent: record.agent ? {
      status: cleanText(record.agent.status ?? null, 64),
      reason: cleanText(record.agent.reason ?? null, 64),
      durationMs: Number.isFinite(record.agent.durationMs) ? record.agent.durationMs : null,
      conversationId: cleanText(record.agent.conversationId ?? null, 128),
      usage: record.agent.usage && typeof record.agent.usage === 'object' ? record.agent.usage : null,
      stderrTail: record.agent.diagnostic ? cleanText(record.agent.diagnostic, MAX_STDERR_TAIL) : null,
    } : null,
    stream: {
      eventCount: stream.eventCount ?? 0,
      truncatedEvents: stream.truncatedEvents ?? 0,
      toolCalls: stream.toolCalls ?? 0,
      deniedTools: stream.deniedTools ?? 0,
      textChars: stream.textChars ?? 0,
      textPreview: stream.textPreview ? cleanText(stream.textPreview, MAX_TEXT_PREVIEW) : null,
      steps: Array.isArray(stream.steps) ? stream.steps.slice(0, MAX_STEPS) : [],
    },
    scope: record.scope ? {
      changedFiles: Array.isArray(record.scope.changedFiles) ? record.scope.changedFiles.map(item => cleanText(item, 256)) : [],
      outOfScope: Array.isArray(record.scope.outOfScope) ? record.scope.outOfScope.map(item => cleanText(item, 256)) : [],
      headChanged: !!record.scope.headChanged,
      indexChanged: !!record.scope.indexChanged,
    } : null,
    checks: Array.isArray(record.checks) ? record.checks.map(check => ({
      id: cleanText(check.id ?? null, 128),
      required: typeof check.required === 'boolean' ? check.required : null,
      status: cleanText(check.status ?? null, 64),
      exitCode: Number.isInteger(check.exitCode) ? check.exitCode : null,
      durationMs: Number.isFinite(check.durationMs) ? check.durationMs : null,
      outputTail: check.output ? cleanText(check.output, MAX_CHECK_OUTPUT) : null,
    })) : [],
    truncated: (stream.truncatedEvents ?? 0) > 0,
  };

  const sizeOf = value => Buffer.byteLength(JSON.stringify(value, null, 2) + '\n', 'utf8');
  if (sizeOf(payload) > MAX_TRACE_BYTES) {
    payload.truncated = true;
    for (const check of payload.checks) {
      if (check.outputTail) check.outputTail = check.outputTail.slice(-1024);
    }
    if (payload.stream.textPreview) payload.stream.textPreview = payload.stream.textPreview.slice(0, 512);
    while (payload.stream.steps.length > 0 && sizeOf(payload) > MAX_TRACE_BYTES) {
      payload.stream.steps.pop();
      payload.stream.truncatedEvents++;
    }
    while (payload.checks.length > 0 && sizeOf(payload) > MAX_TRACE_BYTES) {
      payload.checks.pop();
    }
  }
  return payload;
}

export function writeTrace(directory, runId, record) {
  try {
    const { root, dir } = runTracesDir(directory, runId);
    const rootInfo = inspect(root);
    if (rootInfo && !rootInfo.isDirectory()) throw new Error('Trace root is not a directory.');
    const dirInfo = inspect(dir);
    if (dirInfo && !dirInfo.isDirectory()) throw new Error('Run trace path is not a directory.');
    mkdirSync(dir, { recursive: true });
    const sequence = nextSequence(dir);
    const fileName = traceFileName(sequence, record);
    const fullPath = join(dir, fileName);
    plainPath(fullPath);
    const payload = sanitizeRecord(runId, record);
    atomicJson(fullPath, payload);
    const bytes = readFileSync(fullPath);
    return {
      ok: true,
      relativeFile: `traces/${runId}/${fileName}`,
      sha256: hash(bytes),
      bytes: bytes.length,
    };
  } catch {
    console.error('Anth: trace archive unavailable; run state remains authoritative.');
    return { ok: false, warning: 'trace_archive_unavailable' };
  }
}

export function summarizeTraces(directory, runId, mode = 'off') {
  const relativeDir = runId ? `traces/${runId}` : null;
  const entries = [];
  let totalBytes = 0;
  try {
    const { root, dir } = runTracesDir(directory, runId);
    const rootInfo = inspect(root);
    if (!rootInfo) return { mode, relativeDir, capturedCount: 0, totalBytes: 0, problem: null, entries };
    if (!rootInfo.isDirectory()) return { mode, relativeDir, capturedCount: 0, totalBytes: 0, problem: 'invalid_or_unreadable', entries };
    const dirInfo = inspect(dir);
    if (!dirInfo) return { mode, relativeDir, capturedCount: 0, totalBytes: 0, problem: null, entries };
    if (!dirInfo.isDirectory()) return { mode, relativeDir, capturedCount: 0, totalBytes: 0, problem: 'invalid_or_unreadable', entries };

    const files = readdirSync(dir).filter(name => name.endsWith('.json') && !name.includes('.pending')).sort();
    for (const fileName of files) {
      const fullPath = join(dir, fileName);
      plainPath(fullPath);
      const info = statSync(fullPath);
      if (!info.isFile()) return { mode, relativeDir, capturedCount: entries.length, totalBytes, problem: 'invalid_or_unreadable', entries };
      if (totalBytes + info.size > MAX_TOTAL_SCAN_BYTES) {
        return { mode, relativeDir, capturedCount: entries.length, totalBytes, problem: 'size_limit', entries };
      }
      const bytes = readFileSync(fullPath);
      const item = JSON.parse(bytes.toString('utf8'));
      if (item?.schemaVersion !== 1 || item.runId !== runId || !Number.isFinite(Date.parse(item.recordedAt))) {
        return { mode, relativeDir, capturedCount: entries.length, totalBytes, problem: 'invalid_or_unreadable', entries };
      }
      totalBytes += bytes.length;
      entries.push({
        invocation: Number.isInteger(item.invocation) ? item.invocation : null,
        taskId: item.taskId == null ? null : cleanText(item.taskId, 128),
        attempt: Number.isInteger(item.attempt) ? item.attempt : null,
        phase: cleanText(item.phase ?? 'task', 32),
        trigger: cleanText(item.trigger ?? 'unknown', 64),
        outcome: cleanText(item.outcome ?? 'unknown', 64),
        relativeFile: `traces/${runId}/${fileName}`,
        sha256: hash(bytes),
        bytes: bytes.length,
        toolCalls: Number.isInteger(item.stream?.toolCalls) ? item.stream.toolCalls : 0,
        deniedTools: Number.isInteger(item.stream?.deniedTools) ? item.stream.deniedTools : 0,
        truncated: item.truncated === true,
        recordedAt: item.recordedAt,
      });
    }
    return { mode, relativeDir, capturedCount: entries.length, totalBytes, problem: null, entries };
  } catch {
    return { mode, relativeDir, capturedCount: entries.length, totalBytes, problem: 'invalid_or_unreadable', entries };
  }
}

export function readTrace({ projectDir, runId, file } = {}) {
  const project = loadProject(projectDir);
  const directory = stateDirectory(project.root);
  let selectedRunId = runId;
  if (selectedRunId === undefined || selectedRunId === null) {
    const runPath = join(directory, 'run.json');
    plainPath(runPath);
    if (!existsSync(runPath)) {
      return { found: false, reason: 'no_run', runId: null, file: null, relativeFile: null, availableFiles: [], trace: null };
    }
    const state = readJson(runPath);
    selectedRunId = state?.id;
  }
  assertValidRunId(selectedRunId);
  const { root, dir } = runTracesDir(directory, selectedRunId);
  const rootInfo = inspect(root);
  if (!rootInfo) {
    return { found: false, reason: 'no_traces', runId: selectedRunId, file: null, relativeFile: null, availableFiles: [], trace: null };
  }
  if (!rootInfo.isDirectory()) throw new Error('Trace root is not a directory.');
  const dirInfo = inspect(dir);
  if (!dirInfo) {
    return { found: false, reason: 'no_traces', runId: selectedRunId, file: null, relativeFile: null, availableFiles: [], trace: null };
  }
  if (!dirInfo.isDirectory()) throw new Error('Run trace path is not a directory.');

  const availableFiles = readdirSync(dir).filter(name => name.endsWith('.json') && !name.includes('.pending')).sort();
  if (!availableFiles.length) {
    return { found: false, reason: 'no_traces', runId: selectedRunId, file: null, relativeFile: null, availableFiles: [], trace: null };
  }

  let selectedFile;
  if (file !== undefined && file !== null) {
    assertValidTraceFile(file);
    if (!availableFiles.includes(file)) throw new Error(`Trace file not found: ${file}`);
    selectedFile = file;
  } else {
    selectedFile = availableFiles[availableFiles.length - 1];
  }

  const fullPath = join(dir, selectedFile);
  plainPath(fullPath);
  const info = statSync(fullPath);
  if (!info.isFile()) throw new Error(`Invalid trace file: ${selectedFile}`);
  const trace = readJson(fullPath);
  return {
    found: true,
    runId: selectedRunId,
    file: selectedFile,
    relativeFile: `traces/${selectedRunId}/${selectedFile}`,
    availableFiles,
    trace,
  };
}

export function formatTraceText(result) {
  if (!result || !result.found) {
    const reason = result?.reason ?? 'no_traces';
    const runSuffix = result?.runId ? ` (run ${result.runId})` : '';
    return `No trace available: ${reason}${runSuffix}`;
  }
  const trace = result.trace ?? {};
  const lines = [
    `Run: ${result.runId}`,
    `File: ${result.relativeFile ?? result.file} (${result.availableFiles?.length ?? 1} available)`,
    `Task: ${trace.taskId ?? '(final)'} | Attempt: ${trace.attempt ?? '-'} | Phase: ${trace.phase ?? '-'}`,
    `Trigger: ${trace.trigger ?? '-'} | Outcome: ${trace.outcome ?? '-'} | Model: ${trace.model ?? 'default'}${trace.role ? ` | Role: ${trace.role}` : ''}`,
  ];

  const agent = trace.agent;
  const stream = trace.stream ?? {};
  const duration = Number.isFinite(agent?.durationMs) ? `${agent.durationMs}ms` : '-';
  lines.push('');
  lines.push(`Agent: ${agent?.status ?? '-'}${agent?.reason ? ` (${agent.reason})` : ''} | Duration: ${duration} | Tools: ${stream.toolCalls ?? 0} | Denied: ${stream.deniedTools ?? 0}`);
  if (agent?.stderrTail) {
    lines.push(`Stderr tail: ${agent.stderrTail}`);
  }

  const scope = trace.scope;
  lines.push('');
  if (scope) {
    const changed = Array.isArray(scope.changedFiles) && scope.changedFiles.length ? scope.changedFiles.join(', ') : '(none)';
    const outOfScope = Array.isArray(scope.outOfScope) && scope.outOfScope.length ? scope.outOfScope.join(', ') : '(none)';
    lines.push(`Scope changed: ${changed}`);
    lines.push(`Out of scope: ${outOfScope}${scope.headChanged ? ' [HEAD changed]' : ''}${scope.indexChanged ? ' [index changed]' : ''}`);
  } else {
    lines.push('Scope: (not recorded)');
  }

  const steps = Array.isArray(stream.steps) ? stream.steps : [];
  lines.push('');
  lines.push(`Steps (${steps.length}):`);
  if (!steps.length) {
    lines.push('  (none)');
  } else {
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      const num = step.index ?? i + 1;
      if (step.kind === 'result') {
        const err = step.error ? ` — error: ${step.error}` : '';
        lines.push(`  ${num}. [result] ${step.status ?? '-'}${err}`);
      } else {
        const denied = step.denied ? ' [DENIED]' : '';
        const target = step.target ? ` ${step.target}` : '';
        const err = step.error ? ` — error: ${step.error}` : '';
        lines.push(`  ${num}. ${step.name ?? 'tool'}${target}${denied}${err}`);
      }
    }
  }

  const checks = Array.isArray(trace.checks) ? trace.checks : [];
  lines.push('');
  lines.push(`Checks (${checks.length}):`);
  if (!checks.length) {
    lines.push('  (none)');
  } else {
    for (const check of checks) {
      const code = Number.isInteger(check.exitCode) ? ` (exit ${check.exitCode})` : '';
      const ms = Number.isFinite(check.durationMs) ? ` ${check.durationMs}ms` : '';
      lines.push(`  - ${check.id ?? 'check'}: ${check.status ?? '-'}${code}${ms}`);
      if (check.outputTail) {
        lines.push(`    ${check.outputTail.trimEnd().replaceAll('\n', '\n    ')}`);
      }
    }
  }

  return lines.join('\n');
}

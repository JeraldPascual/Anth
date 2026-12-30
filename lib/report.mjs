import { join } from 'node:path';
import { readJson } from './local.mjs';
import { stateDirectory, loadProject } from './project.mjs';
import { projectStatus } from './run.mjs';
import { readEvents } from './events.mjs';
import { summarizeTraces } from './traces.mjs';
import { calculateMetrics, trialFromRun, toCsv } from './metrics.mjs';
import { redact } from './process.mjs';

export function executionReport(root) {
  const project = loadProject(root), status = projectStatus(root);
  if (!status.runId || status.reason === 'state_tampered') return {
    schemaVersion: 1, summary: status, journal: { problem: status.reason ?? 'no_run', complete: false, events: [] },
    traces: { mode: null, relativeDir: null, capturedCount: 0, totalBytes: 0, problem: status.reason ?? 'no_run', entries: [] },
    metrics: calculateMetrics([]),
  };
  const directory = stateDirectory(project.root);
  const state = readJson(join(directory, 'run.json'));
  const journal = readEvents(directory, state.id);
  const traceMode = state.approval.trace ?? 'off';
  const traces = summarizeTraces(directory, state.id, traceMode);
  const trial = trialFromRun(state, status, journal);
  return { schemaVersion: 1, summary: {
    runId: state.id, status: status.status, humanAcceptance: status.humanAcceptance, evidenceStale: status.evidenceStale,
    evidenceProblem: status.evidenceProblem,
    model: state.approval.model ?? null, startingCommit: state.baseline.commit, endingCommit: state.checkpoint.commit,
    execution: state.approval.execution, elevation: state.approval.elevation.elevated,
    traceMode,
    eventWarning: state.observabilityWarning ?? null,
    tasks: status.tasks.map(task => ({ id: redact(task.id), status: task.status, attempts: task.attempts, checks: task.checks })),
  }, journal: { ...journal, complete: trial.journalComplete, relativeFile: `events/${state.id}.jsonl` }, traces, metrics: calculateMetrics([trial]), measurements: trial };
}

const md = value => String(value ?? 'unavailable').replaceAll('|', '\\|').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replace(/[\r\n]/g, ' ');
export function formatExecutionReport(report, format) {
  if (format === 'json') return JSON.stringify(report, null, 2);
  if (format === 'csv') return toCsv(report.journal.events.map(event => ({ sequence: event.sequence, type: event.type, timestamp: event.timestamp, taskId: event.taskId, status: event.data.status ?? event.data.to, checkId: event.data.checkId, durationMs: event.data.durationMs })), ['sequence', 'type', 'timestamp', 'taskId', 'status', 'checkId', 'durationMs']);
  const traces = report.traces ?? { mode: 'off', relativeDir: null, capturedCount: 0, totalBytes: 0, problem: null, entries: [] };
  const traceLine = traces.problem
    ? `Traces: mode ${md(traces.mode)}; ${md(traces.problem)}.`
    : `Traces: mode ${md(traces.mode)}; ${traces.capturedCount} captured (${traces.totalBytes} bytes)${traces.relativeDir ? ` under ${md(traces.relativeDir)}` : ''}. Raw trace contents stay local.`;
  const traceTable = traces.entries.length > 0
    ? `\n\n| Invocation | Task | Attempt | Phase | Trigger | Outcome | Tool calls | Denied | File |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- |\n${traces.entries.map(entry => `| ${md(entry.invocation)} | ${md(entry.taskId)} | ${md(entry.attempt)} | ${md(entry.phase)} | ${md(entry.trigger)} | ${md(entry.outcome)} | ${entry.toolCalls} | ${entry.deniedTools} | ${md(entry.relativeFile)} |`).join('\n')}`
    : '';
  return `# Anth execution evidence\n\nRun: ${md(report.summary.runId)}. Status: ${md(report.summary.status)}. Acceptance: ${md(report.summary.humanAcceptance)}.\n\nEvent coverage: ${report.journal.complete ? 'complete through recorded finish' : md(report.journal.problem ?? 'partial')}. No raw conversations, command arguments or check output are included.\n\n${traceLine}\n\n| Metric | Value | Measured / excluded trials |\n| --- | --- | --- |\n${Object.entries(report.metrics).map(([name, metric]) => `| ${name} | ${md(metric.value)} ${metric.unit} | ${metric.measuredTrials} / ${metric.excludedTrials} |`).join('\n')}\n\n| Sequence | Timestamp | Event | Task | Status |\n| --- | --- | --- |\n${report.journal.events.map(event => `| ${event.sequence} | ${event.timestamp} | ${event.type} | ${md(event.taskId)} | ${md(event.data.status ?? event.data.to)} |`).join('\n')}${traceTable}\n`;
}

import { join } from 'node:path';
import { readJson } from './local.mjs';
import { stateDirectory, loadProject } from './project.mjs';
import { projectStatus } from './run.mjs';
import { readEvents } from './events.mjs';
import { calculateMetrics, trialFromRun, toCsv } from './metrics.mjs';
import { redact } from './process.mjs';

export function executionReport(root) {
  const project = loadProject(root), status = projectStatus(root);
  if (!status.runId || status.reason === 'state_tampered') return {
    schemaVersion: 1, summary: status, journal: { problem: status.reason ?? 'no_run', complete: false, events: [] }, metrics: calculateMetrics([]),
  };
  const directory = stateDirectory(project.root);
  const state = readJson(join(directory, 'run.json'));
  const journal = readEvents(directory, state.id);
  const trial = trialFromRun(state, status, journal);
  return { schemaVersion: 1, summary: {
    runId: state.id, status: status.status, humanAcceptance: status.humanAcceptance, evidenceStale: status.evidenceStale,
    evidenceProblem: status.evidenceProblem,
    model: state.approval.model ?? null, startingCommit: state.baseline.commit, endingCommit: state.checkpoint.commit,
    execution: state.approval.execution, elevation: state.approval.elevation.elevated,
    eventWarning: state.observabilityWarning ?? null,
    tasks: status.tasks.map(task => ({ id: redact(task.id), status: task.status, attempts: task.attempts, checks: task.checks })),
  }, journal: { ...journal, complete: trial.journalComplete, relativeFile: `events/${state.id}.jsonl` }, metrics: calculateMetrics([trial]), measurements: trial };
}

const md = value => String(value ?? 'unavailable').replaceAll('|', '\\|').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replace(/[\r\n]/g, ' ');
export function formatExecutionReport(report, format) {
  if (format === 'json') return JSON.stringify(report, null, 2);
  if (format === 'csv') return toCsv(report.journal.events.map(event => ({ sequence: event.sequence, type: event.type, timestamp: event.timestamp, taskId: event.taskId, status: event.data.status ?? event.data.to, checkId: event.data.checkId, durationMs: event.data.durationMs })), ['sequence', 'type', 'timestamp', 'taskId', 'status', 'checkId', 'durationMs']);
  return `# Anth execution evidence\n\nRun: ${md(report.summary.runId)}. Status: ${md(report.summary.status)}. Acceptance: ${md(report.summary.humanAcceptance)}.\n\nEvent coverage: ${report.journal.complete ? 'complete through recorded finish' : md(report.journal.problem ?? 'partial')}. No raw conversations, command arguments or check output are included.\n\n| Metric | Value | Measured / excluded trials |\n| --- | --- | --- |\n${Object.entries(report.metrics).map(([name, metric]) => `| ${name} | ${md(metric.value)} ${metric.unit} | ${metric.measuredTrials} / ${metric.excludedTrials} |`).join('\n')}\n\n| Sequence | Timestamp | Event | Task | Status |\n| --- | --- | --- | --- | --- |\n${report.journal.events.map(event => `| ${event.sequence} | ${event.timestamp} | ${event.type} | ${md(event.taskId)} | ${md(event.data.status ?? event.data.to)} |`).join('\n')}\n`;
}

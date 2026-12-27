const definitions = {
  verifiedCompletionRate: ['verifiedTasks', 'approvedTasks', 'ratio'],
  firstPassVerificationRate: ['firstPassTasks', 'attemptedTasks', 'ratio'],
  falseCompletionRate: ['falseCompletions', 'completionClaims', 'ratio'],
  regressionRate: ['regressions', 'regressionOpportunities', 'ratio'],
  correctionSuccessRate: ['correctedTasks', 'correctionEligibleTasks', 'ratio'],
  interventionsPerTask: ['humanInterventions', 'approvedTasks', 'interventions/task'],
  interventionFreeCompletionRate: ['interventionFreeTasks', 'approvedTasks', 'ratio'],
  recoverySuccessRate: ['successfulRecoveries', 'recoveryAttempts', 'ratio'],
  timePerVerifiedTask: ['elapsedMs', 'verifiedTasks', 'ms/task'],
  tokensPerVerifiedTask: ['totalTokens', 'verifiedTasks', 'tokens/task'],
  parallelSpeedup: ['serialMs', 'parallelMs', 'speedup'],
  contextReconstructionSuccessRate: ['successfulReconstructions', 'reconstructionAttempts', 'ratio'],
  scopeViolationRate: ['scopeViolations', 'invocations', 'ratio'],
};
const known = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;

export function calculateMetrics(trials) {
  const metrics = {};
  for (const [name, [numerator, denominator, unit]] of Object.entries(definitions)) {
    const measured = trials.filter(trial => known(trial[numerator]) && known(trial[denominator]));
    if (unit === 'ratio' && measured.some(trial => trial[numerator] > trial[denominator])) throw new Error(`Invalid ${name} counts.`);
    const n = measured.reduce((sum, trial) => sum + trial[numerator], 0);
    const d = measured.reduce((sum, trial) => sum + trial[denominator], 0);
    metrics[name] = { value: d > 0 ? n / d : null, numerator: measured.length ? n : null, denominator: measured.length ? d : null,
      measuredTrials: measured.length, excludedTrials: trials.length - measured.length, unit };
  }
  const measured = trials.filter(trial => known(trial.orchestrationMs));
  const n = measured.reduce((sum, trial) => sum + trial.orchestrationMs, 0);
  metrics.harnessExecutionOverhead = { value: measured.length ? n / measured.length : null, numerator: measured.length ? n : null,
    denominator: measured.length || null, measuredTrials: measured.length, excludedTrials: trials.length - measured.length, unit: 'ms/run, including verification and persistence' };
  return metrics;
}

export function groupMetrics(trials) {
  return Object.fromEntries([...new Set(trials.map(trial => `${trial.evidenceKind}/${trial.arm}`))].map(key => [key,
    calculateMetrics(trials.filter(trial => `${trial.evidenceKind}/${trial.arm}` === key))]));
}

export function trialFromRun(state, summary, journal) {
  const events = journal.events;
  const last = events.findLast(event => event.type === 'run_finished');
  const complete = !journal.problem && events.some(event => event.type === 'run_started')
    && last?.timestamp === state.finishedAt && last.data.fingerprint === state.checkpoint.fingerprint;
  const unique = (type, predicate) => new Set(events.filter(event => event.type === type && predicate(event)).map(event => event.taskId));
  const corrected = unique('task_state', event => event.data.to === 'correcting');
  const verified = unique('task_state', event => event.data.to === 'verified' && !event.data.snapshot);
  const calls = events.filter(event => event.type === 'invocation_finished');
  const agentTime = complete && calls.length === state.invocations && calls.every(event => known(event.data.durationMs))
    ? calls.reduce((sum, event) => sum + event.data.durationMs, 0) : null;
  const elapsed = state.finishedAt ? Date.parse(state.finishedAt) - Date.parse(state.startedAt) : null;
  const resumes = events.filter(event => event.type === 'run_resumed');
  const ends = resumes.map(event => events.find(next => next.sequence > event.sequence && (next.type === 'run_finished' || next.type === 'run_resumed')));
  const regressionChecks = events.filter(event => event.type === 'verification_result' && event.data.required && event.data.regressionEligible);
  return {
    id: state.id, arm: 'anth', evidenceKind: 'run', journalComplete: complete,
    approvedTasks: state.tasks.length, verifiedTasks: summary.evidenceStale ? null : state.tasks.filter(task => task.status === 'verified').length,
    attemptedTasks: state.tasks.filter(task => task.attempts > 0).length,
    firstPassTasks: complete ? unique('task_state', event => event.data.to === 'verified' && event.data.attempt === 1 && !event.data.snapshot).size : null,
    falseCompletions: null, completionClaims: null, humanInterventions: null, interventionFreeTasks: null,
    correctionEligibleTasks: complete ? corrected.size : null,
    correctedTasks: complete ? [...corrected].filter(id => verified.has(id)).length : null,
    regressions: complete ? regressionChecks.filter(event => event.data.regression).length : null,
    regressionOpportunities: complete ? regressionChecks.length : null,
    recoveryAttempts: complete ? resumes.length : null,
    successfulRecoveries: complete && ends.every(event => event?.type === 'run_finished') ? ends.filter(event => event.data.status === 'needs_review').length : null,
    elapsedMs: elapsed, invocations: state.invocations,
    totalTokens: state.invocations > 0 && state.tokenUsageObservations === state.invocations ? state.observedTotalTokens : null,
    orchestrationMs: agentTime !== null && elapsed >= agentTime ? elapsed - agentTime : null,
    serialMs: null, parallelMs: null, successfulReconstructions: null, reconstructionAttempts: null,
    scopeViolations: complete ? unique('task_state', event => event.data.reason === 'scope_or_contract_changed').size : null,
  };
}

export function toCsv(rows, columns) {
  const cell = value => {
    let text = value == null ? '' : String(value);
    if (/^[\s]*[=+@-]/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  };
  return [columns, ...rows.map(row => columns.map(column => row[column]))].map(row => row.map(cell).join(',')).join('\n') + '\n';
}

const xml = text => String(text).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character]);
export function elapsedChart(trials) {
  const rows = trials.filter(trial => trial.evidenceKind === 'live' && known(trial.elapsedMs));
  const maximum = Math.max(1, ...rows.map(trial => trial.elapsedMs));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="840" height="${96 + rows.length * 38}" role="img" aria-labelledby="title desc">\n<title id="title">Observed elapsed time</title><desc id="desc">Small recorded live cases, milliseconds. Not a general performance benchmark.</desc>\n<rect width="100%" height="100%" fill="white"/><g font-family="system-ui,sans-serif" font-size="13" fill="#172033"><text x="20" y="28" font-size="18">Recorded live cases — elapsed milliseconds</text>\n${rows.map((trial, index) => `<text x="20" y="${65 + index * 38}">${xml(trial.scenario)} / ${xml(trial.arm)}</text><rect x="290" y="${49 + index * 38}" width="${(trial.elapsedMs / maximum * 410).toFixed(2)}" height="22" fill="${trial.arm === 'anth' ? '#285ab5' : '#596577'}"/><text x="715" y="${65 + index * 38}">${trial.elapsedMs.toFixed(0)}</text>`).join('\n')}\n<text x="20" y="${80 + rows.length * 38}">Both arms already loaded personal Anth preferences. See evaluation limitations.</text></g></svg>\n`;
}

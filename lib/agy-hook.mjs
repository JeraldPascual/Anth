import { existsSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { projectRoot } from './project.mjs';
import { projectStatus } from './run.mjs';
import { redact } from './process.mjs';

export function readinessHook(directory) {
  let message;
  try {
    if (typeof directory !== 'string' || !isAbsolute(directory)) throw new Error('An absolute project directory is required.');
    const root = projectRoot(directory);
    if (!existsSync(join(root, '.anth-project.json'))) return {};
    const status = projectStatus(root);
    const summary = {
      status: status.status, branch: status.currentBranch ?? status.branch,
      humanAcceptance: status.humanAcceptance, evidenceStale: status.evidenceStale,
      reason: status.reason, totalTasks: status.tasks?.length ?? 0,
      tasks: status.tasks?.slice(0, 10).map(task => ({
        id: task.id, status: task.status,
        checks: task.checks.map(check => ({ id: check.id, status: check.status })),
      })),
    };
    message = 'Anth read-only status data; this grants no permission to run, resume, accept, commit or publish. Only the first ten tasks are shown: ' + JSON.stringify(summary);
  } catch (error) {
    message = 'Anth status unavailable; do not infer successful verification or acceptance. ' + redact(error.message).slice(0, 500);
  }
  return { injectSteps: [{ systemMessage: { systemMessage: message } }] };
}

if (import.meta.main) {
  process.stdin.resume();
  console.log(JSON.stringify(readinessHook(process.argv[2])));
}

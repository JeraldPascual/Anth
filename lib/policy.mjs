import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { acquireLock, atomicJson, plainPath, readJson } from './local.mjs';
import { elevated } from './process.mjs';

export const defaultPolicy = { version: 1, allowElevated: false, defaultExecution: 'supervised', approvedAt: null };

export function readPolicy(home = homedir()) {
  const path = join(home, '.anth', 'execution.json');
  plainPath(path);
  if (!existsSync(path)) return { ...defaultPolicy };
  const policy = readJson(path);
  if (policy?.version !== 1 || typeof policy.allowElevated !== 'boolean'
    || !['supervised', 'unsandboxed'].includes(policy.defaultExecution)
    || !Number.isFinite(Date.parse(policy.approvedAt))
    || Object.keys(policy).some(key => !Object.hasOwn(defaultPolicy, key))) {
    throw new Error('Invalid local execution policy; preserve it and review before changing it.');
  }
  return policy;
}

export function executionContext(requested, home = homedir(), detectElevation = elevated) {
  const policy = readPolicy(home);
  const execution = requested ?? policy.defaultExecution;
  if (!['supervised', 'unsandboxed'].includes(execution)) throw new Error('Unsupported execution mode.');
  const detected = detectElevation();
  if (detected && !policy.allowElevated) {
    throw new Error('Elevated execution is blocked by default. A personal policy opt-in is required; no agent was started.');
  }
  return { execution, elevated: detected, allowElevated: policy.allowElevated, policyApprovedAt: policy.approvedAt };
}

export function policyCommand(flags) {
  if (flags.includes('--help') || flags.includes('-h')) {
    console.log('Usage: bun anth.mjs policy [--allow-elevated|--disallow-elevated] [--execution supervised|unsandboxed] [--dry-run] [--destination <directory>]');
    return;
  }
  let home = homedir(), dryRun = false, allowElevated, execution;
  for (let index = 0; index < flags.length; index++) {
    const flag = flags[index];
    if (flag === '--dry-run') dryRun = true;
    else if (flag === '--allow-elevated' || flag === '--disallow-elevated') {
      if (allowElevated !== undefined) throw new Error('Specify one elevation policy choice.');
      allowElevated = flag === '--allow-elevated';
    } else if (flag === '--destination' || flag === '--execution') {
      const value = flags[++index];
      if (!value || value.startsWith('--')) throw new Error(`Missing value for ${flag}`);
      if (flag === '--destination') home = resolve(value);
      else execution = value;
    } else throw new Error(`Unknown policy option: ${flag}`);
  }
  const current = readPolicy(home);
  if (execution && !['supervised', 'unsandboxed'].includes(execution)) throw new Error('Unsupported execution mode.');
  if (allowElevated === undefined && execution === undefined) {
    console.log(JSON.stringify(current, null, 2));
    return;
  }
  const next = { ...current, allowElevated: allowElevated ?? current.allowElevated,
    defaultExecution: execution ?? current.defaultExecution, approvedAt: new Date().toISOString() };
  console.log(JSON.stringify({ action: dryRun ? 'preview' : 'save', policy: next }, null, 2));
  if (dryRun) return;
  const directory = join(home, '.anth');
  const release = acquireLock(join(directory, 'lock'));
  try {
    if (JSON.stringify(readPolicy(home)) !== JSON.stringify(current)) throw new Error('Policy changed during review; retry.');
    if (existsSync(join(directory, 'execution.json'))) atomicJson(join(directory, 'execution.previous.json'), current);
    atomicJson(join(directory, 'execution.json'), next);
  } finally { release(); }
}

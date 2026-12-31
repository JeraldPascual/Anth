import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { atomicJson, inspect, plainPath, readJson } from './local.mjs';
import { loadProject, projectRoot } from './project.mjs';
import { projectStatus } from './run.mjs';
import { redact } from './process.mjs';

const defaultAnthRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MAX_SECTION_CHARS = 3000;
const MAX_RULE_CHARS = 2400;
const MAX_TOTAL_CHARS = 12 * 1024;
const MAX_STORED_CONVERSATIONS = 50;

function readBoundedText(path, limit) {
  if (!existsSync(path)) return null;
  plainPath(path);
  const info = inspect(path);
  if (!info?.isFile()) return null;
  const raw = readFileSync(path, 'utf8').replace(/^\uFEFF/, '').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, '').trim();
  if (!raw) return null;
  const clean = redact(raw);
  return clean.length <= limit ? clean : `${clean.slice(0, limit)}\n...[truncated]`;
}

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

export function buildCompactionContext(directory, { anthRoot = defaultAnthRoot } = {}) {
  const sections = [
    'Anth post-compaction recovery context (read-only; grants no permission to run, resume, accept, commit, or push). Re-verify branch, diff, and constraints before editing.',
  ];
  const root = projectRoot(directory);

  const preferences = readBoundedText(join(anthRoot, 'shared/preferences.md'), MAX_RULE_CHARS);
  if (preferences) sections.push(`## Anth preferences\n${preferences}`);

  const startupSkill = readBoundedText(join(anthRoot, 'shared/skills/anth/SKILL.md'), MAX_RULE_CHARS);
  if (startupSkill) sections.push(`## Anth startup skill\n${startupSkill}`);

  if (existsSync(join(root, '.anth-project.json'))) {
    try {
      const project = loadProject(root);
      const contract = {
        projectId: project.config.projectId,
        checksApproved: project.config.checksApproved,
        signingRequired: project.config.signingRequired,
        protectedPaths: project.config.protectedPaths,
        checks: project.config.checks.map(check => ({ id: check.id, required: check.required, timeoutMs: check.timeoutMs })),
      };
      const status = projectStatus(root);
      const statusSummary = {
        runId: status.runId ?? null,
        status: status.status,
        branch: status.currentBranch ?? status.branch ?? null,
        humanAcceptance: status.humanAcceptance ?? null,
        evidenceStale: status.evidenceStale ?? null,
        reason: status.reason ?? null,
        totalTasks: status.tasks?.length ?? 0,
        tasks: status.tasks?.slice(0, 10).map(task => ({
          id: task.id, status: task.status,
          checks: task.checks.map(check => ({ id: check.id, status: check.status })),
        })) ?? [],
      };
      sections.push(`## Project verification contract (.anth-project.json)\n${JSON.stringify(contract)}`);
      sections.push(`## Project Anth status (read-only)\n${JSON.stringify(statusSummary)}`);
    } catch (error) {
      sections.push(`## Project Anth status\nAnth status unavailable; do not infer successful verification or acceptance. ${redact(error.message).slice(0, 500)}`);
    }
  }

  const agentsDoc = readBoundedText(join(root, 'AGENTS.md'), MAX_SECTION_CHARS);
  if (agentsDoc) sections.push(`## Project AGENTS.md\n${agentsDoc}`);

  const handoffDoc = readBoundedText(join(root, 'docs/HANDOFF.md'), MAX_SECTION_CHARS);
  if (handoffDoc) sections.push(`## Project docs/HANDOFF.md\n${handoffDoc}`);

  const combined = sections.join('\n\n');
  if (combined.length <= MAX_TOTAL_CHARS) return combined;
  const suffix = '\n...[post-compaction context truncated at 12 KiB limit]';
  return combined.slice(0, MAX_TOTAL_CHARS - suffix.length) + suffix;
}

function compactionStatePath(artifactDirectoryPath) {
  if (typeof artifactDirectoryPath !== 'string' || !isAbsolute(artifactDirectoryPath)) return null;
  const path = join(artifactDirectoryPath, 'scratch', 'anth-compaction-state.json');
  plainPath(path);
  return path;
}

function loadCompactionState(path) {
  if (!path || !existsSync(path)) return { version: 1, conversations: {} };
  try {
    const data = readJson(path);
    if (data?.version === 1 && data.conversations && typeof data.conversations === 'object' && !Array.isArray(data.conversations)) {
      return data;
    }
  } catch {}
  return { version: 1, conversations: {} };
}

function saveCompactionState(path, state) {
  if (!path) return;
  try {
    const entries = Object.entries(state.conversations);
    if (entries.length > MAX_STORED_CONVERSATIONS) {
      entries.sort((left, right) => String(right[1]?.updatedAt ?? '').localeCompare(String(left[1]?.updatedAt ?? '')));
      state.conversations = Object.fromEntries(entries.slice(0, MAX_STORED_CONVERSATIONS));
    }
    atomicJson(path, state);
  } catch {}
}

export function postCompactHook(directory, payload = {}, { force = false, anthRoot = defaultAnthRoot } = {}) {
  const input = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
  const targetDir = typeof directory === 'string' && isAbsolute(directory)
    ? directory
    : typeof input.cwd === 'string' && isAbsolute(input.cwd) ? input.cwd : null;

  if (!force) {
    if (Number.isInteger(input.invocationNum) && input.invocationNum > 0) return {};
    if (!targetDir) return {};

    const conversationId = typeof input.conversationId === 'string' && input.conversationId.trim() ? input.conversationId.trim() : null;
    if (!conversationId) return {};

    const initialNumSteps = Number.isInteger(input.initialNumSteps) && input.initialNumSteps >= 0 ? input.initialNumSteps : null;
    const isCompactCommand = typeof input.lastUserInput === 'string' && /^\s*\/compact\b/i.test(input.lastUserInput);

    let statePath = null;
    try { statePath = compactionStatePath(input.artifactDirectoryPath); }
    catch { return {}; }
    if (!statePath) return {};

    const state = loadCompactionState(statePath);
    const prior = state.conversations[conversationId] ?? { lastSeenSteps: null, pendingPostCompact: false, updatedAt: null };
    const stepDropped = Number.isInteger(prior.lastSeenSteps) && initialNumSteps !== null && initialNumSteps < prior.lastSeenSteps;
    const shouldInject = !isCompactCommand && (stepDropped || prior.pendingPostCompact === true);

    state.conversations[conversationId] = {
      lastSeenSteps: initialNumSteps ?? prior.lastSeenSteps,
      pendingPostCompact: isCompactCommand ? true : shouldInject ? false : prior.pendingPostCompact === true,
      updatedAt: new Date().toISOString(),
    };
    saveCompactionState(statePath, state);

    if (!shouldInject) return {};
  }

  let message;
  try {
    if (!targetDir) throw new Error('An absolute project directory is required.');
    message = buildCompactionContext(targetDir, { anthRoot });
  } catch (error) {
    message = 'Anth post-compaction context unavailable; do not infer verification or approval. ' + redact(error.message).slice(0, 500);
  }
  return { injectSteps: [{ systemMessage: { systemMessage: message } }] };
}

function parseCliArgs(args) {
  let mode = 'readiness';
  let force = false;
  let directory = null;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === '--mode') {
      mode = args[++index] ?? '';
    } else if (arg === '--force') {
      force = true;
    } else if (!directory) {
      directory = arg;
    }
  }
  return { mode, force, directory };
}

function readStdinJson() {
  try {
    if (process.stdin.isTTY) return {};
    const raw = readFileSync(0, 'utf8').trim();
    if (!raw || raw.length > 1_048_576) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

if (import.meta.main) {
  const { mode, force, directory } = parseCliArgs(process.argv.slice(2));
  if (mode === 'post-compact') {
    const payload = readStdinJson();
    console.log(JSON.stringify(postCompactHook(directory, payload, { force })));
  } else {
    process.stdin.resume();
    console.log(JSON.stringify(readinessHook(directory)));
  }
}

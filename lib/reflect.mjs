import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { inspect, plainPath, readJson } from './local.mjs';
import { configName, git, projectRoot, stateDirectory } from './project.mjs';

const DEFAULT_RUN_LIMIT = 20;
const MAX_RUN_LIMIT = 100;
const MAX_TOTAL_SCAN_BYTES = 16 * 1024 * 1024;
const UUID_RE = /^[a-f0-9-]{36}$/i;
const INTERACTIVE_OR_CONFIG_RE = /how would you like to configure|not recognized as an internal or external command|command not found|enoent|missing script|cannot find module/i;

function safeFileCheck(fullPath) {
  try {
    plainPath(fullPath);
    return inspect(fullPath)?.isFile() === true;
  } catch {
    return false;
  }
}

function detectRuleTable(agentsPath) {
  if (!safeFileCheck(agentsPath)) return false;
  try {
    const text = readFileSync(agentsPath, 'utf8');
    return /\|\s*rule\s*\|\s*enforced\s+by\s*\|/i.test(text);
  } catch {
    return false;
  }
}

function readCurrentRunSummary(stateDir) {
  const runPath = join(stateDir, 'run.json');
  if (!safeFileCheck(runPath)) {
    return { exists: false, runId: null, status: 'no_run', branch: null };
  }
  try {
    const state = readJson(runPath);
    return {
      exists: true,
      runId: typeof state?.id === 'string' ? state.id : null,
      status: typeof state?.status === 'string' ? state.status : 'unknown',
      branch: typeof state?.branch === 'string' ? state.branch : null,
    };
  } catch {
    return { exists: true, runId: null, status: 'unreadable', branch: null };
  }
}

function normalizeCheckSignature(outputTail) {
  if (typeof outputTail !== 'string' || !outputTail.trim()) return 'check failed without output';
  const lines = outputTail
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line && !/^(\(node:\d+\)|reparsing as es module|to eliminate this warning|\(use `node)/i.test(line));
  const picked = lines.find(line => /error|fail|assert|configure|missing|cannot find|not found|denied/i.test(line)) ?? lines[0] ?? 'check failed';
  return picked.replace(/\s+/g, ' ').slice(0, 140);
}

function collectTraceFiles(stateDir, limit) {
  const tracesDir = join(stateDir, 'traces');
  if (!existsSync(tracesDir)) {
    return { scannedRuns: 0, scannedTraces: 0, scannedBytes: 0, truncated: false, traces: [] };
  }
  plainPath(tracesDir);
  if (!inspect(tracesDir)?.isDirectory()) {
    throw new Error('Trace root is not a directory.');
  }

  const runDirs = [];
  for (const name of readdirSync(tracesDir)) {
    if (!UUID_RE.test(name)) continue;
    const fullDir = join(tracesDir, name);
    plainPath(fullDir);
    const info = inspect(fullDir);
    if (!info?.isDirectory()) continue;
    const files = readdirSync(fullDir)
      .filter(file => file.endsWith('.json') && !file.includes('.pending'))
      .sort();
    if (!files.length) continue;
    let latestMtime = 0;
    for (const file of files) {
      const fullFile = join(fullDir, file);
      plainPath(fullFile);
      const fileStat = statSync(fullFile);
      if (fileStat.isFile() && fileStat.mtimeMs > latestMtime) latestMtime = fileStat.mtimeMs;
    }
    runDirs.push({ runId: name, fullDir, files, latestMtime });
  }

  runDirs.sort((a, b) => b.latestMtime - a.latestMtime || a.runId.localeCompare(b.runId));
  const selected = runDirs.slice(0, limit);

  const traces = [];
  let scannedBytes = 0;
  let truncated = runDirs.length > selected.length;

  for (const run of selected) {
    for (const file of run.files) {
      const fullFile = join(run.fullDir, file);
      plainPath(fullFile);
      const info = statSync(fullFile);
      if (!info.isFile()) continue;
      if (scannedBytes + info.size > MAX_TOTAL_SCAN_BYTES) {
        truncated = true;
        return { scannedRuns: selected.length, scannedTraces: traces.length, scannedBytes, truncated, traces };
      }
      try {
        const raw = readFileSync(fullFile, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed?.schemaVersion === 1) {
          scannedBytes += Buffer.byteLength(raw, 'utf8');
          traces.push({ runId: run.runId, file, trace: parsed });
        }
      } catch {
        // Skip unreadable individual trace files without crashing reflection.
      }
    }
  }

  return { scannedRuns: selected.length, scannedTraces: traces.length, scannedBytes, truncated, traces };
}

function addCount(map, key, meta) {
  const existing = map.get(key);
  if (existing) {
    existing.count++;
    if (meta.runId) existing.runs.add(meta.runId);
    if (meta.role) existing.roles.add(meta.role);
  } else {
    map.set(key, {
      ...meta,
      count: 1,
      runs: new Set(meta.runId ? [meta.runId] : []),
      roles: new Set(meta.role ? [meta.role] : []),
    });
  }
}

export function reflectProject({ projectDir, limit = DEFAULT_RUN_LIMIT } = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_RUN_LIMIT) {
    throw new Error(`--limit must be an integer between 1 and ${MAX_RUN_LIMIT}.`);
  }

  const root = projectRoot(git(projectRoot(projectDir), ['rev-parse', '--show-toplevel']));
  const stateDir = stateDirectory(root);

  const agentsPath = join(root, 'AGENTS.md');
  const handoffPath = join(root, 'docs', 'HANDOFF.md');
  const contractPath = join(root, configName);

  const files = {
    agentsMd: safeFileCheck(agentsPath),
    handoffMd: safeFileCheck(handoffPath),
    projectContract: safeFileCheck(contractPath),
  };

  const postCompactReadiness = {
    ready: files.agentsMd && files.projectContract,
    files,
    hasRuleTable: detectRuleTable(agentsPath),
    currentRun: readCurrentRunSummary(stateDir),
  };

  const scan = collectTraceFiles(stateDir, limit);

  const checkFailures = new Map();
  const outOfScopePaths = new Map();
  const deniedTools = new Map();
  const timeoutFailures = new Map();
  const noChangeEvents = new Map();
  let gitDriftCount = 0;
  const gitDriftRuns = new Set();

  for (const { runId, trace } of scan.traces) {
    const role = trace.role ?? null;

    if (Array.isArray(trace.checks)) {
      for (const check of trace.checks) {
        if (!check || check.status === 'passed') continue;
        const id = check.id ?? 'unknown-check';
        const sig = normalizeCheckSignature(check.outputTail);
        const interactiveOrConfig = INTERACTIVE_OR_CONFIG_RE.test(check.outputTail ?? '');
        const key = `${id}::${sig}`;
        addCount(checkFailures, key, { checkId: id, signature: sig, interactiveOrConfig, runId, role });
      }
    }

    if (trace.scope) {
      if (trace.scope.headChanged || trace.scope.indexChanged) {
        gitDriftCount++;
        gitDriftRuns.add(runId);
      }
      if (Array.isArray(trace.scope.outOfScope)) {
        for (const path of trace.scope.outOfScope) {
          addCount(outOfScopePaths, path, { path, runId, role });
        }
      }
    }

    if (Array.isArray(trace.stream?.steps)) {
      for (const step of trace.stream.steps) {
        if (step?.denied) {
          const name = step.name ?? 'unknown-tool';
          addCount(deniedTools, name, { tool: name, runId, role });
        }
      }
    }

    if (trace.trigger === 'attempt_timeout' || trace.trigger === 'cleanup_unconfirmed' || trace.trigger === 'total_timeout') {
      addCount(timeoutFailures, trace.trigger, { trigger: trace.trigger, runId, role });
    }

    if (trace.trigger === 'no_changes') {
      addCount(noChangeEvents, trace.taskId ?? 'unknown-task', { taskId: trace.taskId ?? 'unknown-task', runId, role });
    }
  }

  const structuralChecks = [];
  const ruleCandidates = [];
  const oneOffs = [];

  for (const item of checkFailures.values()) {
    const entry = {
      kind: 'check_failure',
      checkId: item.checkId,
      count: item.count,
      runs: item.runs.size,
      roles: [...item.roles],
      evidence: item.signature,
      proposal: item.interactiveOrConfig
        ? `Fix non-interactive check "${item.checkId}" in .anth-project.json or add the missing project config file so it never prompts or fails on setup.`
        : `Add a fast targeted regression test or lint check for repeated "${item.checkId}" failure: ${item.signature}`,
    };
    if (item.interactiveOrConfig || item.count >= 2) structuralChecks.push(entry);
    else oneOffs.push(entry);
  }

  for (const item of deniedTools.values()) {
    structuralChecks.push({
      kind: 'tool_denied',
      tool: item.tool,
      count: item.count,
      runs: item.runs.size,
      roles: [...item.roles],
      evidence: `Tool "${item.tool}" was denied ${item.count} time(s).`,
      proposal: `Verify local execution policy (anth policy) or update task instructions so "${item.tool}" is either authorized or avoided.`,
    });
  }

  for (const item of timeoutFailures.values()) {
    structuralChecks.push({
      kind: 'timeout',
      trigger: item.trigger,
      count: item.count,
      runs: item.runs.size,
      roles: [...item.roles],
      evidence: `Observed "${item.trigger}" ${item.count} time(s).`,
      proposal: 'Run only fast targeted checks inside agent attempts (leave the full suite to Anth) or raise attempt/check timeouts in .anth-project.json.',
    });
  }

  for (const item of outOfScopePaths.values()) {
    const entry = {
      kind: 'out_of_scope',
      path: item.path,
      count: item.count,
      runs: item.runs.size,
      roles: [...item.roles],
      evidence: `Out-of-scope edit attempted on "${item.path}" (${item.count}x).`,
      proposal: `Decide whether "${item.path}" belongs in ticket allowed paths or needs a clearer module boundary.`,
    };
    if (item.count >= 2) structuralChecks.push(entry);
    else oneOffs.push(entry);
  }

  if (gitDriftCount > 0) {
    ruleCandidates.push({
      kind: 'git_drift',
      count: gitDriftCount,
      runs: gitDriftRuns.size,
      rule: 'Never commit, stage, or switch branches inside a managed attempt.',
      enforcedBy: 'Anth gitStateMatches check (blocks run automatically)',
    });
  }

  for (const item of noChangeEvents.values()) {
    if (item.count >= 2) {
      ruleCandidates.push({
        kind: 'no_changes',
        taskId: item.taskId,
        count: item.count,
        runs: item.runs.size,
        rule: `Re-read the failing check output and allowed paths before finishing task "${item.taskId}".`,
        enforcedBy: 'Anth no_changes correction loop',
      });
    } else {
      oneOffs.push({
        kind: 'no_changes',
        taskId: item.taskId,
        count: item.count,
        runs: item.runs.size,
        evidence: `Single no-change attempt on "${item.taskId}".`,
        proposal: 'No permanent rule needed for a single occurrence.',
      });
    }
  }

  structuralChecks.sort((a, b) => b.count - a.count);
  ruleCandidates.sort((a, b) => b.count - a.count);
  oneOffs.sort((a, b) => b.count - a.count);

  return {
    readOnly: true,
    scannedRuns: scan.scannedRuns,
    scannedTraces: scan.scannedTraces,
    scannedBytes: scan.scannedBytes,
    truncated: scan.truncated,
    postCompactReadiness,
    structuralChecks,
    ruleCandidates,
    oneOffs,
  };
}

export function formatReflectText(report) {
  const lines = [];
  lines.push(`Anth Archivist Reflection (read-only)`);
  lines.push(`Scanned: ${report.scannedRuns} run(s), ${report.scannedTraces} trace file(s)${report.truncated ? ' (truncated at scan limit)' : ''}`);
  lines.push('');

  const pc = report.postCompactReadiness;
  lines.push(`Post-compaction readiness: ${pc.ready ? 'READY' : 'INCOMPLETE'}`);
  lines.push(`  AGENTS.md: ${pc.files.agentsMd ? 'present' : 'missing'}${pc.hasRuleTable ? ' (has Rule | Enforced by table)' : ''}`);
  lines.push(`  docs/HANDOFF.md: ${pc.files.handoffMd ? 'present' : 'missing (optional)'}`);
  lines.push(`  .anth-project.json: ${pc.files.projectContract ? 'present' : 'missing'}`);
  lines.push(`  Current run: ${pc.currentRun.status}${pc.currentRun.runId ? ` (${pc.currentRun.runId})` : ''}`);
  lines.push('');

  lines.push(`Structural checks first (${report.structuralChecks.length}):`);
  if (!report.structuralChecks.length) {
    lines.push('  (none)');
  } else {
    for (const item of report.structuralChecks) {
      lines.push(`  - [${item.kind}] (${item.count}x across ${item.runs} run(s)): ${item.evidence}`);
      lines.push(`    Proposal: ${item.proposal}`);
    }
  }
  lines.push('');

  lines.push(`Rule table candidates (${report.ruleCandidates.length}):`);
  if (!report.ruleCandidates.length) {
    lines.push('  (none)');
  } else {
    for (const item of report.ruleCandidates) {
      lines.push(`  - Rule: ${item.rule}`);
      lines.push(`    Enforced by: ${item.enforcedBy} (seen ${item.count}x across ${item.runs} run(s))`);
    }
  }
  lines.push('');

  lines.push(`One-offs not promoted (${report.oneOffs.length}):`);
  if (!report.oneOffs.length) {
    lines.push('  (none)');
  } else {
    for (const item of report.oneOffs) {
      lines.push(`  - [${item.kind}] (${item.count}x): ${item.evidence}`);
    }
  }
  lines.push('');
  lines.push('Read-only report: no files were modified. Approve any check or rule edit explicitly.');
  return lines.join('\n');
}

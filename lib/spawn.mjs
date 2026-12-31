import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { inspect, plainPath, readJson } from './local.mjs';
import { configName, loadProject } from './project.mjs';

const BRANCH_PATTERN = /^(fix|feature|feat)\/[a-zA-Z0-9/_-]+$/;

function slugifyBranch(branch) {
  return String(branch)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function canonicalizePath(target) {
  const absolute = resolve(target);
  const missing = [];
  let current = absolute;
  while (!existsSync(current)) {
    const parent = dirname(current);
    if (parent === current) return absolute;
    missing.unshift(basename(current));
    current = parent;
  }
  return join(realpathSync.native(current), ...missing);
}

function isInsideOrEqual(target, root) {
  const normTarget = process.platform === 'win32' ? canonicalizePath(target).toLowerCase() : canonicalizePath(target);
  const normRoot = process.platform === 'win32' ? canonicalizePath(root).toLowerCase() : canonicalizePath(root);
  const rel = relative(normRoot, normTarget);
  return rel === '' || (!rel.startsWith('..') && !rel.includes(':'));
}

function parseWorktreeList(output) {
  const entries = [];
  let current = null;
  for (const line of output.split(/\r?\n/)) {
    if (!line.trim()) {
      if (current) entries.push(current);
      current = null;
      continue;
    }
    if (line.startsWith('worktree ')) {
      current = { path: line.slice('worktree '.length).trim(), branch: null };
    } else if (current && line.startsWith('branch refs/heads/')) {
      current.branch = line.slice('branch refs/heads/'.length).trim();
    }
  }
  if (current) entries.push(current);
  return entries;
}

export function defaultWorktreePath(root, branch) {
  return resolve(dirname(root), `${basename(root)}-${slugifyBranch(branch)}`);
}

export function planSpawn({ projectDir, branch, worktreePath, base = 'HEAD', tasksPath = null, run = false }) {
  if (!branch || !BRANCH_PATTERN.test(branch) || branch.includes('..') || branch.endsWith('/')) {
    throw new Error('spawn requires --branch matching (fix|feature|feat)/<name> without ".." or trailing "/".');
  }
  if (run && !tasksPath) {
    throw new Error('spawn --run requires --tasks <queue.json>.');
  }

  const project = loadProject(projectDir);
  const rawTarget = worktreePath ? resolve(worktreePath) : defaultWorktreePath(project.root, branch);
  plainPath(rawTarget);
  const target = canonicalizePath(rawTarget);

  if (isInsideOrEqual(target, project.root)) {
    throw new Error(`Worktree path must be outside the main checkout: ${target}`);
  }
  if (inspect(target) !== null) {
    throw new Error(`Target worktree path already exists: ${target}`);
  }

  const branchCheck = spawnSync('git', ['-C', project.root, 'show-ref', '--verify', '--quiet', `refs/heads/${branch}`], {
    encoding: 'utf8',
    windowsHide: true,
  });
  if (branchCheck.status === 0) {
    throw new Error(`Branch already exists: ${branch}. Choose a new branch name.`);
  }

  const baseCheck = spawnSync('git', ['-C', project.root, 'rev-parse', '--verify', `${base}^{commit}`], {
    encoding: 'utf8',
    windowsHide: true,
  });
  if (baseCheck.status !== 0) {
    throw new Error(`Base ref does not resolve to a commit: ${base}`);
  }
  const baseCommit = baseCheck.stdout.trim();

  const listResult = spawnSync('git', ['-C', project.root, 'worktree', 'list', '--porcelain'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  if (listResult.status !== 0) {
    throw new Error('Failed to inspect existing Git worktrees.');
  }
  const existing = parseWorktreeList(listResult.stdout);
  const normTarget = process.platform === 'win32' ? target.toLowerCase() : target;
  for (const entry of existing) {
    const entryPath = process.platform === 'win32' ? canonicalizePath(entry.path).toLowerCase() : canonicalizePath(entry.path);
    if (entryPath === normTarget) throw new Error(`Worktree path is already registered in Git: ${target}`);
    if (entry.branch === branch) throw new Error(`Branch is already checked out in another worktree: ${branch}`);
  }

  let resolvedTasks = null;
  if (tasksPath) {
    resolvedTasks = resolve(tasksPath);
    plainPath(resolvedTasks);
    const queue = readJson(resolvedTasks);
    if (queue?.version !== 1 || !Array.isArray(queue.tasks) || !queue.tasks.length) {
      throw new Error(`Invalid task queue JSON: ${resolvedTasks}`);
    }
  }

  const cleanupHint = `git -C "${project.root}" worktree remove "${target}"`;
  return {
    action: 'preview',
    sourceRoot: project.root,
    worktree: target,
    branch,
    base,
    baseCommit,
    runQueue: run ? resolvedTasks : null,
    tasks: resolvedTasks,
    stateHint: '<worktree-git-dir>/anth/ (isolated from main checkout run.lock)',
    cleanupHint,
  };
}

export function spawnWorktree({ projectDir, branch, worktreePath, base = 'HEAD', tasksPath = null, run = false, approve = false, dryRun = false }) {
  const plan = planSpawn({ projectDir, branch, worktreePath, base, tasksPath, run });
  if (dryRun) return plan;
  if (!approve) {
    throw new Error('spawn requires explicit --approve after reviewing --dry-run.');
  }

  const result = spawnSync('git', ['-C', plan.sourceRoot, 'worktree', 'add', '-b', plan.branch, plan.worktree, plan.baseCommit], {
    encoding: 'utf8',
    windowsHide: true,
  });
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim();
    throw new Error(`git worktree add failed${detail ? `: ${detail}` : '.'}`);
  }

  const hasContract = existsSync(join(plan.worktree, configName));
  if (run && !hasContract) {
    throw new Error(`Worktree created at ${plan.worktree}, but ${configName} is missing on base ${plan.baseCommit.slice(0, 7)}. Track it or remove with: ${plan.cleanupHint}`);
  }

  const next = plan.tasks
    ? `bun anth.mjs run --project "${plan.worktree}" --tasks "${plan.tasks}" --branch ${plan.branch} --approve`
    : `bun anth.mjs run --project "${plan.worktree}" --tasks <queue.json> --branch ${plan.branch} --approve`;

  return {
    created: true,
    sourceRoot: plan.sourceRoot,
    worktree: plan.worktree,
    branch: plan.branch,
    baseCommit: plan.baseCommit,
    hasContract,
    tasks: plan.tasks,
    stateHint: plan.stateHint,
    next,
    cleanupHint: plan.cleanupHint,
  };
}

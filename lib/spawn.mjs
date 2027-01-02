import { existsSync, lstatSync, realpathSync, rmdirSync, statSync, symlinkSync, unlinkSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { inspect, plainPath, readJson } from './local.mjs';
import { assertNoOwnedProcess, configName, git, isValidBranchName, loadProject, projectRoot, stateDirectory } from './project.mjs';
import { redact } from './process.mjs';
import { projectStatus } from './run.mjs';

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
      current = { path: line.slice('worktree '.length).trim(), head: null, branch: null };
    } else if (current && line.startsWith('HEAD ')) {
      current.head = line.slice('HEAD '.length).trim();
    } else if (current && line.startsWith('branch refs/heads/')) {
      current.branch = line.slice('branch refs/heads/'.length).trim();
    }
  }
  if (current) entries.push(current);
  return entries;
}

function depsLinkType() {
  return process.platform === 'win32' ? 'junction' : 'dir';
}

function unlinkNodeModulesIfOwned(worktreePath, mainPath) {
  const dest = join(worktreePath, 'node_modules');
  let stat;
  try {
    stat = lstatSync(dest);
  } catch (error) {
    if (error?.code === 'ENOENT') return { unlinked: false, reason: 'absent' };
    throw error;
  }
  if (!stat.isSymbolicLink()) return { unlinked: false, reason: 'not_symlink' };

  const mainNodeModules = join(mainPath, 'node_modules');
  if (!existsSync(mainNodeModules)) return { unlinked: false, reason: 'main_missing' };

  let resolvedDest;
  let resolvedMain;
  try {
    resolvedDest = realpathSync.native(dest);
    resolvedMain = realpathSync.native(mainNodeModules);
  } catch {
    return { unlinked: false, reason: 'unresolvable_target' };
  }
  if (normalizeCompare(resolvedDest) !== normalizeCompare(resolvedMain)) {
    return { unlinked: false, reason: 'external_target' };
  }

  if (process.platform === 'win32') rmdirSync(dest);
  else unlinkSync(dest);
  return { unlinked: true, path: dest, target: resolvedMain };
}

export function defaultWorktreePath(root, branch) {
  return resolve(dirname(root), `${basename(root)}-${slugifyBranch(branch)}`);
}

export function planSpawn({ projectDir, branch, worktreePath, base = 'HEAD', tasksPath = null, run = false, linkDeps = false }) {
  if (!isValidBranchName(branch)) {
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

  let linkDepsPlan = null;
  if (linkDeps) {
    const sourceDeps = join(project.root, 'node_modules');
    let isDir = false;
    try {
      isDir = statSync(sourceDeps).isDirectory();
    } catch {
      isDir = false;
    }
    if (!isDir) {
      throw new Error(`--link-deps requires an existing node_modules directory in ${project.root}.`);
    }
    linkDepsPlan = {
      enabled: true,
      source: realpathSync.native(sourceDeps),
      dest: join(target, 'node_modules'),
      type: depsLinkType(),
    };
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
    linkDeps: linkDepsPlan,
    stateHint: '<worktree-git-dir>/anth/ (isolated from main checkout run.lock)',
    cleanupHint,
  };
}

export function spawnWorktree({ projectDir, branch, worktreePath, base = 'HEAD', tasksPath = null, run = false, linkDeps = false, approve = false, dryRun = false }) {
  const plan = planSpawn({ projectDir, branch, worktreePath, base, tasksPath, run, linkDeps });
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

  let linkedDeps = null;
  if (plan.linkDeps) {
    if (inspect(plan.linkDeps.dest) !== null) {
      throw new Error(`Worktree created at ${plan.worktree}, but node_modules already exists there. Refusing to overwrite; remove or inspect with: ${plan.cleanupHint}`);
    }
    symlinkSync(plan.linkDeps.source, plan.linkDeps.dest, plan.linkDeps.type);
    linkedDeps = plan.linkDeps;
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
    linkedDeps,
    stateHint: plan.stateHint,
    next,
    cleanupHint: plan.cleanupHint,
  };
}

function normalizeCompare(target) {
  const canonical = canonicalizePath(target);
  return process.platform === 'win32' ? canonical.toLowerCase() : canonical;
}

function readOnlyAnthSummary(worktreePath, exists) {
  if (!exists) {
    return { status: 'missing', runId: null, humanAcceptance: null, evidenceStale: null, childPid: null, reason: 'worktree_missing' };
  }
  if (!existsSync(join(worktreePath, configName))) {
    return { status: 'uninitialized', runId: null, humanAcceptance: null, evidenceStale: null, childPid: null, reason: null };
  }
  try {
    const report = projectStatus(worktreePath);
    return {
      status: report.status ?? 'unknown',
      runId: report.runId ?? null,
      humanAcceptance: report.humanAcceptance ?? null,
      evidenceStale: report.evidenceStale ?? null,
      childPid: report.childPid ?? null,
      reason: report.reason ?? null,
    };
  } catch (error) {
    return {
      status: 'unknown',
      runId: null,
      humanAcceptance: null,
      evidenceStale: null,
      childPid: null,
      reason: redact(error.message).slice(0, 200),
    };
  }
}

export function listWorktrees({ projectDir }) {
  const root = projectRoot(git(projectRoot(projectDir), ['rev-parse', '--show-toplevel']));
  const listResult = spawnSync('git', ['-C', root, 'worktree', 'list', '--porcelain'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  if (listResult.status !== 0) {
    throw new Error('Failed to inspect existing Git worktrees.');
  }

  const entries = parseWorktreeList(listResult.stdout);
  const worktrees = entries.map((entry, index) => {
    const path = canonicalizePath(entry.path);
    const exists = existsSync(path);
    let dirty = false;
    if (exists) {
      const statusResult = spawnSync('git', ['-C', path, 'status', '--porcelain'], {
        encoding: 'utf8',
        windowsHide: true,
      });
      dirty = statusResult.status === 0 ? statusResult.stdout.trim().length > 0 : null;
    }
    return {
      path,
      branch: entry.branch,
      head: entry.head,
      isMain: index === 0,
      exists,
      dirty,
      anth: readOnlyAnthSummary(path, exists),
    };
  });

  return {
    projectRoot: root,
    count: worktrees.length,
    worktrees,
  };
}

export function cleanWorktree({ projectDir, worktreePath = null, branch = null, approve = false, dryRun = false, force = false }) {
  if (!worktreePath && !branch) {
    throw new Error('clean requires --worktree <dir> or --branch <name>.');
  }

  const listing = listWorktrees({ projectDir });
  const targetNorm = worktreePath ? normalizeCompare(worktreePath) : null;

  const target = listing.worktrees.find(entry => {
    const pathMatch = targetNorm ? normalizeCompare(entry.path) === targetNorm : true;
    const branchMatch = branch ? entry.branch === branch : true;
    return pathMatch && branchMatch;
  });

  if (!target) {
    const selector = [worktreePath ? `worktree "${worktreePath}"` : null, branch ? `branch "${branch}"` : null]
      .filter(Boolean).join(' and ');
    throw new Error(`No registered Git worktree found for ${selector}.`);
  }

  if (target.isMain) {
    throw new Error('Refusing to remove the main checkout.');
  }

  const hardBlockers = [];
  let hardBlockerMessage = null;
  if (target.exists) {
    try {
      const dir = stateDirectory(target.path);
      assertNoOwnedProcess(dir);
    } catch (error) {
      hardBlockers.push('owned_process_active');
      hardBlockerMessage = error.message;
    }
  }

  const blockers = [];
  if (target.dirty !== false) {
    blockers.push(target.dirty === true ? 'dirty_working_tree' : 'git_status_unavailable');
  }
  const anthStatus = target.anth?.status;
  const acceptance = target.anth?.humanAcceptance;
  if (anthStatus === 'blocked') {
    blockers.push('blocked_run');
  } else if (['running', 'verifying', 'pending', 'interrupted'].includes(anthStatus)) {
    blockers.push('active_run');
  } else if (['needs_review', 'stale', 'failed', 'canceled'].includes(anthStatus) && acceptance !== 'accepted') {
    blockers.push('unaccepted_run');
  } else if (anthStatus === 'unknown') {
    blockers.push('anth_status_unknown');
  }

  const removable = hardBlockers.length === 0 && (!!force || blockers.length === 0);

  if (dryRun) {
    return {
      action: 'preview',
      projectRoot: listing.projectRoot,
      worktree: target.path,
      branch: target.branch,
      head: target.head,
      exists: target.exists,
      dirty: target.dirty,
      anth: target.anth,
      removable,
      blockers,
      hardBlockers,
      forced: !!force,
      branchPreserved: true,
    };
  }

  if (hardBlockers.length > 0) {
    throw new Error(hardBlockerMessage || 'Active or unconfirmed owned Anth process blocks worktree removal.');
  }
  if (!approve) {
    throw new Error('clean requires explicit --approve after reviewing --dry-run.');
  }
  if (blockers.length > 0 && !force) {
    throw new Error(`Refusing to remove worktree ${target.path}: ${blockers.join(', ')}. Resolve issues or pass --force (branches are preserved).`);
  }

  const mainEntry = listing.worktrees.find(entry => entry.isMain) ?? { path: listing.projectRoot };
  const unlinkedDeps = target.exists ? unlinkNodeModulesIfOwned(target.path, mainEntry.path) : null;
  const args = ['-C', mainEntry.path, 'worktree', 'remove'];
  if (force) args.push('--force');
  args.push(target.path);
  const result = spawnSync('git', args, { encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim();
    throw new Error(`git worktree remove failed${detail ? `: ${detail}` : '.'}`);
  }

  return {
    removed: true,
    projectRoot: listing.projectRoot,
    worktree: target.path,
    branch: target.branch,
    forced: !!force,
    branchPreserved: true,
    unlinkedDeps,
    anth: target.anth,
    blockers,
    hardBlockers: [],
  };
}

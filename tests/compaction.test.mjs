import { afterEach, beforeEach, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCompactionContext, postCompactHook, readinessHook } from '../lib/agy-hook.mjs';
import { acquireLock, atomicJson, hash, readJson } from '../lib/local.mjs';
import { configName, git, stateDirectory } from '../lib/project.mjs';
import { runManaged } from '../lib/run.mjs';

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let fixture;

beforeEach(() => {
  const base = mkdtempSync(join(tmpdir(), 'Anth compact '));
  const root = join(base, 'project with spaces');
  const artifacts = join(base, 'artifacts');
  mkdirSync(join(root, 'docs'), { recursive: true });
  mkdirSync(artifacts, { recursive: true });
  git(root, ['init', '--initial-branch=main']);
  mkdirSync(join(base, 'empty-hooks'));
  git(root, ['config', 'core.hooksPath', join(base, 'empty-hooks')]);
  writeFileSync(join(root, 'AGENTS.md'), '# Project Rules\nKeep commits signed and never touch frozen tests.\n');
  writeFileSync(join(root, 'docs', 'HANDOFF.md'), '# Handoff\nCurrent milestone: compaction recovery.\n');
  writeFileSync(join(root, 'src.cjs'), 'exports.value = 0;\n');
  writeFileSync(join(root, 'check.cjs'), "process.exit(require('./src.cjs').value === 1 ? 0 : 1);\n");
  const config = {
    version: 1,
    projectId: crypto.randomUUID(),
    checksApproved: true,
    signingRequired: true,
    protectedPaths: [configName, 'check.cjs'],
    checks: [{ id: 'value', command: process.execPath, args: ['check.cjs'], cwd: '.', timeoutMs: 20000, required: true }],
  };
  atomicJson(join(root, configName), config);
  git(root, ['add', '.']);
  git(root, ['-c', 'user.name=Anth fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '--no-verify', '-m', 'Baseline']);
  const queue = join(base, 'tasks.json');
  atomicJson(queue, {
    version: 1,
    tasks: [{ id: 'fix', title: 'Fix value', acceptance: ['value equals 1'], paths: ['src.cjs'], checks: ['value'], dependsOn: [] }],
  });
  fixture = { base, root, artifacts, queue, config };
});

afterEach(() => {
  const rel = relative(resolve(tmpdir()), resolve(fixture.base));
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new Error('Unsafe cleanup path.');
  rmSync(fixture.base, { recursive: true, force: true });
});

test('post-compact hook template and shared prompt fallback match expected structure', () => {
  const template = readJson(join(repository, 'templates', 'agy-post-compact-hook.example.json'));
  expect(template['anth-post-compact']?.PreInvocation).toHaveLength(1);
  const handler = template['anth-post-compact'].PreInvocation[0];
  expect(handler.type).toBe('command');
  expect(handler.command).toContain('lib/agy-hook.mjs');
  expect(handler.command).toContain('--mode post-compact');
  expect(handler.timeout).toBe(15);

  const prefs = readFileSync(join(repository, 'shared', 'preferences.md'), 'utf8');
  const skill = readFileSync(join(repository, 'shared', 'skills', 'anth', 'SKILL.md'), 'utf8');
  expect(prefs).toContain('/compact');
  expect(prefs).toContain('anth status --format json');
  expect(skill).toContain('/compact');
  expect(skill).toContain('docs/HANDOFF.md');
});

test('postCompactHook detects auto-compaction trajectory drops, debounces turns, and skips mid-turn calls', () => {
  const basePayload = {
    conversationId: 'conv-auto-1',
    artifactDirectoryPath: fixture.artifacts,
    cwd: fixture.root,
    lastUserInput: 'Keep working',
  };

  // Turn 1: initial baseline recorded, no injection
  expect(postCompactHook(fixture.root, { ...basePayload, invocationNum: 0, initialNumSteps: 10 })).toEqual({});
  // Mid-turn model call: skipped immediately
  expect(postCompactHook(fixture.root, { ...basePayload, invocationNum: 1, initialNumSteps: 2 })).toEqual({});
  // Turn 2: normal trajectory growth, no injection
  expect(postCompactHook(fixture.root, { ...basePayload, invocationNum: 0, initialNumSteps: 28 })).toEqual({});

  // Turn 3: trajectory shrunk from 28 -> 4 (compaction detected!)
  const injected = postCompactHook(fixture.root, { ...basePayload, invocationNum: 0, initialNumSteps: 4 });
  expect(Object.keys(injected)).toEqual(['injectSteps']);
  expect(injected.injectSteps).toHaveLength(1);
  const message = injected.injectSteps[0].systemMessage.systemMessage;
  expect(message).toContain('Anth post-compaction recovery context');
  expect(message).toContain('Project Rules');
  expect(message).toContain('Current milestone: compaction recovery.');
  expect(message).toContain('"signingRequired":true');
  expect(message).toContain('"status":"no_run"');
  expect(message).toContain('## Anth preferences');
  expect(message).toContain('## Anth startup skill');

  // Turn 4: normal growth after compaction, debounced cleanly
  expect(postCompactHook(fixture.root, { ...basePayload, invocationNum: 0, initialNumSteps: 9 })).toEqual({});
});

test('postCompactHook detects explicit /compact command and injects once on the following turn', () => {
  const basePayload = {
    conversationId: 'conv-cmd-1',
    artifactDirectoryPath: fixture.artifacts,
    cwd: fixture.root,
  };

  expect(postCompactHook(fixture.root, { ...basePayload, invocationNum: 0, initialNumSteps: 12, lastUserInput: 'Normal prompt' })).toEqual({});
  // /compact turn itself arms pendingPostCompact and does not inject yet
  expect(postCompactHook(fixture.root, { ...basePayload, invocationNum: 0, initialNumSteps: 13, lastUserInput: ' /compact focus on tests ' })).toEqual({});
  // Next turn injects even if initialNumSteps did not decrease
  const afterCompact = postCompactHook(fixture.root, { ...basePayload, invocationNum: 0, initialNumSteps: 15, lastUserInput: 'Continue' });
  expect(afterCompact.injectSteps).toHaveLength(1);
  expect(afterCompact.injectSteps[0].systemMessage.systemMessage).toContain('Anth post-compaction recovery context');
  // Subsequent turn is debounced
  expect(postCompactHook(fixture.root, { ...basePayload, invocationNum: 0, initialNumSteps: 18, lastUserInput: 'Next step' })).toEqual({});
});

test('post-compact context redacts secrets, enforces 12 KiB cap while preserving contract/status, and handles uninitialized repos', () => {
  writeFileSync(join(fixture.root, 'AGENTS.md'), `Token sk-proj-1234567890abcdef12345 api_key=topsecret999\n${'A'.repeat(6000)}\n`);
  writeFileSync(join(fixture.root, 'docs', 'HANDOFF.md'), `${'H'.repeat(6000)}\n`);

  const text = buildCompactionContext(fixture.root);
  expect(text.length).toBeLessThanOrEqual(12 * 1024);
  expect(text).toContain('[redacted]');
  expect(text).not.toContain('sk-proj-1234567890abcdef12345');
  expect(text).not.toContain('topsecret999');
  expect(text).toContain('## Project verification contract (.anth-project.json)');
  expect(text).toContain('## Project Anth status (read-only)');
  expect(text).toContain('...[truncated]');

  // Exercise the outer 12 KiB total ceiling when contract metadata pushes combined text over 12 KiB
  const largeConfig = {
    ...fixture.config,
    protectedPaths: [configName, 'check.cjs', ...Array.from({ length: 120 }, (_, i) => `tests/frozen-fixture-${String(i).padStart(3, '0')}.test.mjs`)],
  };
  atomicJson(join(fixture.root, configName), largeConfig);
  const capped = buildCompactionContext(fixture.root);
  expect(capped.length).toBeLessThanOrEqual(12 * 1024);
  expect(capped).toContain('truncated at 12 KiB limit');

  // Uninitialized repo without .anth-project.json or docs/HANDOFF.md still works cleanly
  const plainRepo = join(fixture.base, 'plain-repo');
  mkdirSync(plainRepo);
  writeFileSync(join(plainRepo, 'AGENTS.md'), '# Plain Repo\nNo Anth config here.\n');
  const plainText = buildCompactionContext(plainRepo);
  expect(plainText).toContain('No Anth config here.');
  expect(plainText).not.toContain('.anth-project.json');
});

test('post-compact CLI works via piped stdin, supports --force and cwd fallback, preserves run.lock/state, and keeps SessionStart unchanged', async () => {
  await runManaged({ project: fixture.root, tasks: fixture.queue, approve: true, branch: 'fix/compact-run', totalTimeoutMs: 60000 }, async () => {
    writeFileSync(join(fixture.root, 'src.cjs'), 'exports.value = 1;\n');
    return { status: 'responded' };
  });

  const dir = stateDirectory(fixture.root);
  const runFile = join(dir, 'run.json');
  const runHashBefore = hash(readFileSync(runFile));
  const release = acquireLock(join(dir, 'run.lock'));
  try {
    // CLI --mode post-compact --force with cwd fallback from stdin while run.lock is held
    const cli = spawnSync(process.execPath, [join(repository, 'lib', 'agy-hook.mjs'), '--mode', 'post-compact', '--force'], {
      input: JSON.stringify({ cwd: fixture.root, conversationId: 'conv-cli', invocationNum: 0 }),
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15000,
    });
    expect(cli.status).toBe(0);
    const parsed = JSON.parse(cli.stdout);
    expect(Object.keys(parsed)).toEqual(['injectSteps']);
    const msg = parsed.injectSteps[0].systemMessage.systemMessage;
    expect(msg).toContain('"status":"needs_review"');
    expect(msg).toContain('"id":"fix"');
    expect(hash(readFileSync(runFile))).toBe(runHashBefore);

    // Fail open cleanly on invalid stdin JSON without --force
    const badStdin = spawnSync(process.execPath, [join(repository, 'lib', 'agy-hook.mjs'), '--mode', 'post-compact', fixture.root], {
      input: '{not valid json',
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15000,
    });
    expect(badStdin.status).toBe(0);
    expect(JSON.parse(badStdin.stdout)).toEqual({});

    // Existing SessionStart positional invocation remains backwards-compatible
    const sessionStart = readinessHook(fixture.root);
    expect(sessionStart.injectSteps[0].systemMessage.systemMessage).toContain('"status":"needs_review"');
    expect(existsSync(join(fixture.artifacts, 'scratch', 'anth-compaction-state.json'))).toBe(false);
  } finally {
    release();
  }
});

test('anth status supports --format json and rejects non-json formats', () => {
  const plain = spawnSync(process.execPath, [join(repository, 'anth.mjs'), 'status', '--project', fixture.root], { encoding: 'utf8', windowsHide: true });
  const explicitJson = spawnSync(process.execPath, [join(repository, 'anth.mjs'), 'status', '--project', fixture.root, '--format', 'json'], { encoding: 'utf8', windowsHide: true });
  expect(plain.status).toBe(0);
  expect(explicitJson.status).toBe(0);
  expect(JSON.parse(explicitJson.stdout)).toEqual(JSON.parse(plain.stdout));

  const badFormat = spawnSync(process.execPath, [join(repository, 'anth.mjs'), 'status', '--project', fixture.root, '--format', 'markdown'], { encoding: 'utf8', windowsHide: true });
  expect(badFormat.status).toBe(1);
  expect(badFormat.stderr).toContain('--format json is supported by status');

  const help = spawnSync(process.execPath, [join(repository, 'anth.mjs'), 'status', '--help'], { encoding: 'utf8', windowsHide: true });
  expect(help.status).toBe(0);
  expect(help.stdout).toContain('[--format json]');
});

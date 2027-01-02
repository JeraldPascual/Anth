import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { compilePlan, writePlan } from '../lib/plan.mjs';

const anthEntry = resolve(import.meta.dir, '..', 'anth.mjs');
const tempDirs = [];

function createFixtureProject({ protectedPaths = ['.anth-project.json', 'package.json'], checks, testFiles = [] } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'anth-plan-'));
  tempDirs.push(root);

  const runGit = (...args) => {
    const result = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', windowsHide: true });
    if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
    return result.stdout.trim();
  };

  runGit('init', '-b', 'main');
  runGit('config', 'user.email', 'test@example.com');
  runGit('config', 'user.name', 'Anth Test');

  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(join(root, 'src', 'alpha.mjs'), 'export const alpha = 1;\n');
  writeFileSync(join(root, 'src', 'beta.mjs'), 'export const beta = 2;\n');
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'fixture', scripts: { test: 'bun test' } }, null, 2));

  for (const rel of testFiles) {
    const full = join(root, rel);
    mkdirSync(join(full, '..'), { recursive: true });
    writeFileSync(full, 'import { test } from "bun:test";\ntest("ok", () => {});\n');
  }

  const config = {
    version: 1,
    projectId: crypto.randomUUID(),
    checksApproved: true,
    signingRequired: false,
    protectedPaths,
    checks: checks ?? [
      { id: 'test', command: 'bun', args: ['test'], cwd: '.', timeoutMs: 30_000, required: true },
      { id: 'lint', command: 'bun', args: ['--version'], cwd: '.', timeoutMs: 30_000, required: false },
    ],
  };
  writeFileSync(join(root, '.anth-project.json'), JSON.stringify(config, null, 2));
  runGit('add', '.');
  runGit('commit', '-m', 'init fixture');
  return root;
}

function runCli(...args) {
  return spawnSync('bun', [anthEntry, ...args], { encoding: 'utf8', windowsHide: true });
}

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop();
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('anth plan compiler', () => {
  test('compiles a directory of pocock:to-tickets markdown files in topological order', () => {
    const root = createFixtureProject();
    const issuesDir = join(root, '.scratch', 'demo', 'issues');
    mkdirSync(issuesDir, { recursive: true });

    // Write dependent ticket with filename that sorts AFTER blocker
    writeFileSync(join(issuesDir, '02-beta.md'), [
      '# 02: Add beta helper',
      '',
      '**What to build:** Expose beta.',
      '',
      '**Blocked by:** 01: Add alpha helper',
      '',
      '**Paths:** `src/beta.mjs`',
      '',
      '**Checks:** test, lint',
      '',
      '- [ ] Beta returns 2',
      '- [ ] Uses alpha output',
      '',
    ].join('\n'));

    writeFileSync(join(issuesDir, '01-alpha.md'), [
      '# 01: Add alpha helper',
      '',
      '**What to build:** Expose alpha.',
      '',
      '**Blocked by:** None (can start immediately)',
      '',
      '**Paths:** src/alpha.mjs',
      '',
      '- [ ] Alpha returns 1',
      '',
    ].join('\n'));

    const { queue } = compilePlan({ projectDir: root, ticketsPath: issuesDir });
    expect(queue.version).toBe(1);
    expect(queue.tasks.map(task => task.id)).toEqual(['01-alpha', '02-beta']);
    expect(queue.tasks[0]).toEqual({
      id: '01-alpha',
      title: 'Add alpha helper',
      acceptance: ['Alpha returns 1'],
      paths: ['src/alpha.mjs'],
      checks: ['test'],
      dependsOn: [],
    });
    expect(queue.tasks[1]).toEqual({
      id: '02-beta',
      title: 'Add beta helper',
      acceptance: ['Beta returns 2', 'Uses alpha output'],
      paths: ['src/beta.mjs'],
      checks: ['test', 'lint'],
      dependsOn: ['01-alpha'],
    });
  });

  test('supports single multi-ticket markdown file with H2 sections and fenced code ignored', () => {
    const root = createFixtureProject();
    const file = join(root, 'tickets.md');
    writeFileSync(file, [
      '# 01: First slice',
      '',
      '```markdown',
      '# Not a ticket heading inside fence',
      '```',
      '',
      '## Paths',
      '- `src/alpha.mjs`',
      '',
      '## Acceptance criteria',
      '- First behavior works',
      '',
      '# 02: Second slice',
      '',
      '**ID:** second-slice',
      '**Paths:** src/beta.mjs',
      '**Blocked by:** 01',
      '',
      '## Acceptance criteria',
      '- [ ] Second behavior works',
      '',
    ].join('\n'));

    const { queue } = compilePlan({ projectDir: root, ticketsPath: file });
    expect(queue.tasks.map(task => task.id)).toEqual(['first-slice', 'second-slice']);
    expect(queue.tasks[1].dependsOn).toEqual(['first-slice']);
    expect(queue.tasks[0].checks).toEqual(['test']);
  });

  test('rejects dependency cycles and unknown dependencies', () => {
    const root = createFixtureProject();
    const cycleDir = join(root, 'cycle');
    mkdirSync(cycleDir, { recursive: true });
    writeFileSync(join(cycleDir, '01-a.md'), '# 01: A\n**Blocked by:** 02\n**Paths:** src/alpha.mjs\n- [ ] A works\n');
    writeFileSync(join(cycleDir, '02-b.md'), '# 02: B\n**Blocked by:** 01\n**Paths:** src/beta.mjs\n- [ ] B works\n');
    expect(() => compilePlan({ projectDir: root, ticketsPath: cycleDir })).toThrow(/cycle/i);

    const unknownDir = join(root, 'unknown');
    mkdirSync(unknownDir, { recursive: true });
    writeFileSync(join(unknownDir, '01-a.md'), '# 01: A\n**Blocked by:** 99\n**Paths:** src/alpha.mjs\n- [ ] A works\n');
    expect(() => compilePlan({ projectDir: root, ticketsPath: unknownDir })).toThrow(/unknown dependency/i);
  });

  test('rejects missing paths, unsafe paths, protected paths, and auto-protected test files', () => {
    const root = createFixtureProject({
      protectedPaths: ['.anth-project.json', 'package.json', 'config/app.json'],
      testFiles: ['tests/unit.test.mjs'],
    });
    const dir = join(root, 'bad');
    mkdirSync(dir, { recursive: true });

    writeFileSync(join(dir, 'missing.md'), '# 01: Missing paths\n- [ ] Criterion\n');
    expect(() => compilePlan({ projectDir: root, ticketsPath: join(dir, 'missing.md') })).toThrow(/no allowed paths/i);

    writeFileSync(join(dir, 'traversal.md'), '# 01: Traversal\n**Paths:** ../secret.mjs\n- [ ] Criterion\n');
    expect(() => compilePlan({ projectDir: root, ticketsPath: join(dir, 'traversal.md') })).toThrow(/unsafe project-relative path/i);

    writeFileSync(join(dir, 'backslash.md'), '# 01: Backslash\n**Paths:** src\\alpha.mjs\n- [ ] Criterion\n');
    expect(() => compilePlan({ projectDir: root, ticketsPath: join(dir, 'backslash.md') })).toThrow(/unsafe project-relative path/i);

    writeFileSync(join(dir, 'contract.md'), '# 01: Contract\n**Paths:** .anth-project.json\n- [ ] Criterion\n');
    expect(() => compilePlan({ projectDir: root, ticketsPath: join(dir, 'contract.md') })).toThrow(/verification contract/i);

    writeFileSync(join(dir, 'protected-dir.md'), '# 01: Protected\n**Paths:** config/\n- [ ] Criterion\n');
    expect(() => compilePlan({ projectDir: root, ticketsPath: join(dir, 'protected-dir.md') })).toThrow(/protected path/i);

    writeFileSync(join(dir, 'auto-test.md'), '# 01: Test file\n**Paths:** tests/\n- [ ] Criterion\n');
    expect(() => compilePlan({ projectDir: root, ticketsPath: join(dir, 'auto-test.md') })).toThrow(/protected test\/canary file/i);

    const dirGuardedRoot = createFixtureProject({ protectedPaths: ['.anth-project.json', 'config'] });
    const dirTicket = join(dirGuardedRoot, 'dir-guarded.md');
    writeFileSync(dirTicket, '# 01: Nested inside protected dir\n**Paths:** config/app.json\n- [ ] Criterion\n');
    expect(() => compilePlan({ projectDir: dirGuardedRoot, ticketsPath: dirTicket })).toThrow(/protected path/i);

    if (process.platform === 'win32') {
      const caseTicket = join(dirGuardedRoot, 'case-guarded.md');
      writeFileSync(caseTicket, '# 01: Uppercase protected dir\n**Paths:** CONFIG/APP.JSON\n- [ ] Criterion\n');
      expect(() => compilePlan({ projectDir: dirGuardedRoot, ticketsPath: caseTicket })).toThrow(/protected path/i);

      const caseContract = join(dirGuardedRoot, 'case-contract.md');
      writeFileSync(caseContract, '# 01: Uppercase contract\n**Paths:** .ANTH-PROJECT.JSON\n- [ ] Criterion\n');
      expect(() => compilePlan({ projectDir: dirGuardedRoot, ticketsPath: caseContract })).toThrow(/verification contract/i);
    }
  });

  test('CLI preview writes nothing, --out requires --approve, and --overwrite controls replacement', () => {
    const root = createFixtureProject();
    const ticket = join(root, 'ticket.md');
    const outPath = join(root, 'tasks.json');
    writeFileSync(ticket, '# 01: Alpha task\n- [ ] Alpha stays valid\n');

    // Preview with --paths override writes nothing to disk
    const preview = runCli('plan', '--project', root, '--tickets', ticket, '--paths', 'src/alpha.mjs', '--dry-run');
    expect(preview.status).toBe(0);
    const parsed = JSON.parse(preview.stdout);
    expect(parsed.version).toBe(1);
    expect(parsed.tasks[0].paths).toEqual(['src/alpha.mjs']);
    expect(existsSync(outPath)).toBe(false);

    // Writing without --approve is refused
    const refused = runCli('plan', '--project', root, '--tickets', ticket, '--paths', 'src/alpha.mjs', '--out', outPath);
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain('--approve');
    expect(existsSync(outPath)).toBe(false);

    // Writing with --approve succeeds
    const written = runCli('plan', '--project', root, '--tickets', ticket, '--paths', 'src/alpha.mjs', '--out', outPath, '--approve');
    expect(written.status).toBe(0);
    const receipt = JSON.parse(written.stdout);
    expect(receipt.written).toBe(true);
    expect(receipt.tasks).toBe(1);
    const saved = JSON.parse(readFileSync(outPath, 'utf8'));
    expect(saved).toEqual(parsed);

    // Re-writing without --overwrite is refused
    const noOverwrite = runCli('plan', '--project', root, '--tickets', ticket, '--paths', 'src/alpha.mjs', '--out', outPath, '--approve');
    expect(noOverwrite.status).toBe(1);
    expect(noOverwrite.stderr).toContain('--overwrite');

    // Re-writing with --overwrite succeeds
    const overwritten = runCli('plan', '--project', root, '--tickets', ticket, '--paths', 'src/beta.mjs', '--out', outPath, '--approve', '--overwrite');
    expect(overwritten.status).toBe(0);
    expect(JSON.parse(readFileSync(outPath, 'utf8')).tasks[0].paths).toEqual(['src/beta.mjs']);

    // Library helper enforces --approve too
    expect(() => writePlan(saved, outPath, { approve: false })).toThrow(/--approve/);
  });

  test('validates checks against .anth-project.json and shows plan --help', () => {
    const root = createFixtureProject();
    const ticket = join(root, 'ticket.md');
    writeFileSync(ticket, '# 01: Check validation\n**Paths:** src/alpha.mjs\n**Checks:** nonexistent\n- [ ] Works\n');
    expect(() => compilePlan({ projectDir: root, ticketsPath: ticket })).toThrow(/unknown check/i);

    const help = runCli('plan', '--help');
    expect(help.status).toBe(0);
    expect(help.stdout).toContain('bun anth.mjs plan');
    expect(help.stdout).toContain('--tickets');
    expect(help.stdout).toContain('--approve');
  });

  test('parses optional Role (with aliases) and Model metadata and rejects invalid values', () => {
    const root = createFixtureProject();
    const dir = join(root, 'roles');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, '01-api.md'), [
      '# 01: Backend task',
      '**Role:** Forge',
      '**Model:** gemini-helium-medium',
      '**Paths:** src/alpha.mjs',
      '- [ ] API boundary holds',
    ].join('\n'));
    writeFileSync(join(dir, '02-ui.md'), [
      '# 02: Frontend task',
      '## Role',
      '- pixel',
      '## Model',
      'gemini-neon-medium',
      '## Paths',
      '- src/beta.mjs',
      '## Acceptance criteria',
      '- UI matches tokens',
    ].join('\n'));

    const { queue } = compilePlan({ projectDir: root, ticketsPath: dir });
    expect(queue.tasks[0].role).toBe('backend');
    expect(queue.tasks[0].model).toBe('gemini-helium-medium');
    expect(queue.tasks[1].role).toBe('frontend');
    expect(queue.tasks[1].model).toBe('gemini-neon-medium');

    const badRole = join(root, 'bad-role.md');
    writeFileSync(badRole, '# 01: Bad role\n**Role:** wizard\n**Paths:** src/alpha.mjs\n- [ ] Fails\n');
    expect(() => compilePlan({ projectDir: root, ticketsPath: badRole })).toThrow(/invalid role/i);

    const badModel = join(root, 'bad-model.md');
    writeFileSync(badModel, '# 01: Bad model\n**Model:** bad model with spaces\n**Paths:** src/alpha.mjs\n- [ ] Fails\n');
    expect(() => compilePlan({ projectDir: root, ticketsPath: badModel })).toThrow(/invalid model/i);
  });
});

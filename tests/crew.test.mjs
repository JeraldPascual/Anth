import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { CREW_PALETTE, CREW_ROLES, discoverInstalledSkills, formatCrewText, inspectCrew, resolveCrewRole } from '../lib/crew.mjs';

const repoRoot = resolve(import.meta.dir, '..');
const anthEntry = resolve(repoRoot, 'anth.mjs');
const tempDirs = [];

function createFakeHome(skills = {}) {
  const home = mkdtempSync(join(tmpdir(), 'anth-crew-home-'));
  tempDirs.push(home);
  for (const name of skills.agents ?? []) {
    const dir = join(home, '.agents', 'skills', name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${name}\n---\n`);
  }
  for (const name of skills.gemini ?? []) {
    const dir = join(home, '.gemini', 'config', 'skills', name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${name}\n---\n`);
  }
  for (const [plugin, list] of Object.entries(skills.plugins ?? {})) {
    for (const name of list) {
      const dir = join(home, '.gemini', 'config', 'plugins', plugin, 'skills', name);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${name}\n---\n`);
    }
  }
  for (const name of skills.copilot ?? []) {
    const dir = join(home, '.copilot', 'skills', name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${name}\n---\n`);
  }
  return home;
}

function runCli(...args) {
  return spawnSync(process.execPath, [anthEntry, ...args], { encoding: 'utf8', windowsHide: true });
}

afterEach(() => {
  while (tempDirs.length) {
    rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

describe('anth crew charters, visual assets, and read-only CLI', () => {
  test('defines all 7 Portfolio-themed characters with existing charter files and SVG roster art', () => {
    expect(CREW_ROLES).toHaveLength(7);
    expect(CREW_PALETTE.background).toBe('#0d0519');
    expect(CREW_PALETTE.petronas).toBe('#00dfd8');
    expect(CREW_PALETTE.violet).toBe('#a855f7');

    const expectedIds = ['planner', 'designer', 'backend', 'frontend', 'tester', 'deployer', 'archivist'];
    expect(CREW_ROLES.map(r => r.id)).toEqual(expectedIds);

    for (const role of CREW_ROLES) {
      expect(role.accentHex).toMatch(/^#[0-9a-f]{6}$/i);
      const charterPath = join(repoRoot, role.charterFile);
      expect(existsSync(charterPath)).toBe(true);
      const charter = readFileSync(charterPath, 'utf8');
      expect(charter).not.toMatch(/[—–]/);
    }

    const preferences = readFileSync(join(repoRoot, 'shared', 'preferences.md'), 'utf8');
    expect(preferences).toContain('no em dashes');
    expect(preferences).toContain('UI anti-slop');
    expect(preferences).not.toContain('`deslop`');
    expect(preferences).not.toMatch(/[—–]/);

    const startupSkill = readFileSync(join(repoRoot, 'shared', 'skills', 'anth', 'SKILL.md'), 'utf8');
    expect(startupSkill).toContain('Anth Crew');
    expect(startupSkill).toContain('crew --format json');

    const pixelCharter = readFileSync(join(repoRoot, 'shared', 'crew', 'pixel.md'), 'utf8');
    expect(pixelCharter).toContain('Refuse generic AI design slop');
    const sentinelCharter = readFileSync(join(repoRoot, 'shared', 'crew', 'sentinel.md'), 'utf8');
    expect(sentinelCharter).toContain('UI diffs');

    const svgPath = join(repoRoot, 'assets', 'crew', 'anth-crew.svg');
    expect(existsSync(svgPath)).toBe(true);
    const svg = readFileSync(svgPath, 'utf8');
    expect(svg.trim().startsWith('<svg')).toBe(true);
    expect(svg.trim().endsWith('</svg>')).toBe(true);
    for (const label of ['Planner', 'Designer', 'Forge (BE)', 'Pixel (FE)', 'Sentinel', 'Pitstop', 'Archivist']) {
      expect(svg).toContain(label);
    }
  });

  test('resolves roles by id, character name, and friendly aliases', () => {
    expect(resolveCrewRole('planner')?.id).toBe('planner');
    expect(resolveCrewRole('FORGE')?.id).toBe('backend');
    expect(resolveCrewRole('be')?.id).toBe('backend');
    expect(resolveCrewRole('pixel')?.id).toBe('frontend');
    expect(resolveCrewRole('sentinel')?.id).toBe('tester');
    expect(resolveCrewRole('review')?.id).toBe('tester');
    expect(resolveCrewRole('pitstop')?.id).toBe('deployer');
    expect(resolveCrewRole('learner')?.id).toBe('archivist');
    expect(resolveCrewRole('nonexistent')).toBeNull();
    expect(resolveCrewRole('')).toBeNull();
  });

  test('discovers local installed skills across agent, gemini, plugin, and copilot directories', () => {
    const home = createFakeHome({
      agents: ['ponytail-review', 'better-ui'],
      gemini: ['vibe-security', 'backend-rules'],
      plugins: {
        pocock: ['grill-me', 'to-spec', 'to-tickets', 'pr'],
        pstack: ['arena', 'bro', 'reflect', 'unslop'],
      },
      copilot: ['custom-helper'],
    });

    const skills = discoverInstalledSkills(home);
    expect(skills.has('ponytail-review')).toBe(true);
    expect(skills.has('vibe-security')).toBe(true);
    expect(skills.has('grill-me')).toBe(true);
    expect(skills.has('arena')).toBe(true);
    expect(skills.has('custom-helper')).toBe(true);
    expect(skills.has('not-installed')).toBe(false);

    const report = inspectCrew({ homeDir: home });
    expect(report.totalRoles).toBe(7);
    expect('homeDir' in report).toBe(false);

    const planner = report.roles.find(r => r.id === 'planner');
    expect(planner.skills.find(s => s.name === 'grill-me')?.installed).toBe(true);
    expect(planner.skills.find(s => s.name === 'grilling')?.installed).toBe(false);
    expect(planner.charterExists).toBe(true);
    expect('charter' in planner).toBe(false);

    const single = inspectCrew({ role: 'forge', homeDir: home });
    expect(single.totalRoles).toBe(1);
    expect(single.roles[0].id).toBe('backend');
    expect(single.roles[0].charter).toContain('# Forge (`backend`)');
  });

  test('CLI crew command supports text, --no-color, --format json, --role, --help, and rejects bad flags', () => {
    const home = createFakeHome({
      agents: ['ponytail-review'],
      gemini: ['vibe-security'],
      plugins: { pstack: ['unslop', 'bro'] },
    });

    const jsonRun = runCli('crew', '--format', 'json', '--destination', home);
    expect(jsonRun.status).toBe(0);
    const parsed = JSON.parse(jsonRun.stdout);
    expect(parsed.totalRoles).toBe(7);
    expect(parsed.roles.find(r => r.id === 'tester').readySkillCount).toBe(4);

    const textRun = runCli('crew', '--no-color', '--destination', home);
    expect(textRun.status).toBe(0);
    expect(textRun.stdout).toContain('ANTH // CREW ROSTER');
    expect(textRun.stdout).toContain('[◉_◉]');
    expect(textRun.stdout).toContain('Forge (BE)');
    expect(textRun.stdout).not.toContain('\x1b[');
    expect(textRun.stdout).not.toMatch(/[—–]/);

    const singleRun = runCli('crew', '--role', 'archivist', '--no-color', '--destination', home);
    expect(singleRun.status).toBe(0);
    expect(singleRun.stdout).toContain('--- Charter ---');
    expect(singleRun.stdout).toContain('Post-Compaction Recovery');

    const colored = formatCrewText(parsed, { color: true });
    expect(colored).toContain('\x1b[1;38;2;0;223;216m');

    const badRole = runCli('crew', '--role', 'unknown-bot');
    expect(badRole.status).toBe(1);
    expect(badRole.stderr).toContain('Unknown crew role');

    const badFormat = runCli('crew', '--format', 'xml');
    expect(badFormat.status).toBe(1);
    expect(badFormat.stderr).toContain('--format text|json');

    const help = runCli('crew', '--help');
    expect(help.status).toBe(0);
    expect(help.stdout).toContain('bun anth.mjs crew');

    const rootHelp = runCli('--help');
    expect(rootHelp.status).toBe(0);
    expect(rootHelp.stdout).toContain('crew');
  });
});

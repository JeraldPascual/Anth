import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspect } from './local.mjs';

const defaultRepoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const CREW_PALETTE = Object.freeze({
  background: '#0d0519',
  surface: '#140827',
  surfaceAlt: '#1e0b38',
  petronas: '#00dfd8',
  mint: '#38efad',
  luminousMint: '#5affb8',
  violet: '#a855f7',
  lavender: '#c084fc',
  deepPetronas: '#00a877',
  deepViolet: '#7e3cc9',
});

export const CREW_ROLES = Object.freeze([
  Object.freeze({
    id: 'planner',
    name: 'Planner',
    label: 'Planner',
    aliases: ['plan', 'spec', 'strategist'],
    badge: '[◉_◉]',
    stage: 'Clarify & Spec',
    accentHex: '#00dfd8',
    ansiRgb: [0, 223, 216],
    defaultModelTier: 'Neon High / XHigh',
    voice: 'Sharp, inquisitive, cuts through vague yap before anyone codes.',
    skills: ['grill-me', 'grilling', 'to-spec', 'bro'],
    anthCommands: ['status'],
    charterFile: 'shared/crew/planner.md',
    taskPromptFocus: [
      'Clarify requirements and acceptance boundaries before modifying behavior.',
    ],
  }),
  Object.freeze({
    id: 'designer',
    name: 'Designer',
    label: 'Designer',
    aliases: ['design', 'architect', 'tickets'],
    badge: '[◇_◇]',
    stage: 'Architecture & Tickets',
    accentHex: '#38efad',
    ansiRgb: [56, 239, 173],
    defaultModelTier: 'Neon High / XHigh',
    voice: 'Comparative, pragmatic, prefers clean vertical slices over abstractions.',
    skills: ['arena', 'to-tickets', 'codebase-design'],
    anthCommands: ['plan'],
    charterFile: 'shared/crew/designer.md',
    taskPromptFocus: [
      'Prefer simple module boundaries and narrow vertical slices over speculative abstractions.',
    ],
  }),
  Object.freeze({
    id: 'backend',
    name: 'Forge',
    label: 'Forge (BE)',
    aliases: ['forge', 'be', 'server', 'api'],
    badge: '[▪_▪]',
    stage: 'Backend Build',
    accentHex: '#a855f7',
    ansiRgb: [168, 85, 247],
    defaultModelTier: 'Helium Medium',
    voice: 'Disciplined, boundary-first, enforces server checks, types, and tests.',
    skills: ['implement', 'tdd', 'backend-rules', 'vibe-security', 'typescript-best-practices'],
    anthCommands: ['spawn', 'run', 'verify'],
    charterFile: 'shared/crew/forge.md',
    taskPromptFocus: [
      'Role: Forge (Backend Builder). Enforce strict input validation, path/auth/RLS boundaries, and error handling at edges.',
      'Prefer minimal dependency-free changes backed by deterministic tests; follow backend-rules and vibe-security practices when applicable.',
    ],
  }),
  Object.freeze({
    id: 'frontend',
    name: 'Pixel',
    label: 'Pixel (FE)',
    aliases: ['pixel', 'fe', 'ui'],
    badge: '[✦_✦]',
    stage: 'Frontend Build',
    accentHex: '#5affb8',
    ansiRgb: [90, 255, 184],
    defaultModelTier: 'Helium Medium',
    voice: 'Visual, accessible, faithful to design tokens, contrast, and motion rules.',
    skills: ['implement', 'frontend-rules', 'better-accessibility', 'better-layout', 'better-typography', 'better-ui', 'impeccable'],
    anthCommands: ['spawn', 'run', 'verify'],
    charterFile: 'shared/crew/pixel.md',
    taskPromptFocus: [
      'Role: Pixel (Frontend Builder). Stay faithful to existing design tokens, typography, keyboard accessibility, and reduced-motion rules.',
      'Refuse generic AI UI slop: no thin neon wireframe outlines, boxes-in-boxes, zero-offset colored glow halos, blur blobs, one-sided accent bars on rounded cards, gradient text, eyebrow kickers, or generic 3-column icon cards.',
      'Use tactile depth with real offset shadows or clean surface contrast (never both a 1px border and wide shadow), avoid raw HTML injection, and never write em dashes in UI copy.',
    ],
  }),
  Object.freeze({
    id: 'tester',
    name: 'Sentinel',
    label: 'Sentinel',
    aliases: ['sentinel', 'review', 'audit', 'auditor', 'qa'],
    badge: '[=◉=]',
    stage: 'Audit & Plain Diff',
    accentHex: '#c084fc',
    ansiRgb: [192, 132, 252],
    defaultModelTier: 'Neon Medium / High',
    voice: 'Skeptical, blunt, hunts bloat and security risks, explains diffs like /bro.',
    skills: ['ponytail-review', 'ponytail', 'vibe-security', 'unslop', 'bro'],
    anthCommands: ['verify', 'status', 'report', 'trace'],
    charterFile: 'shared/crew/sentinel.md',
    taskPromptFocus: [
      'Role: Sentinel (Tester and Auditor). Check edge cases, security boundaries, and dead code without weakening existing assertions.',
      'Run both prose unslop (plain structured diffs, zero em dashes) and UI unslop (flag thin neon wireframes, boxes-in-boxes, glow blobs, one-sided card bars, and generic AI card grids).',
    ],
  }),
  Object.freeze({
    id: 'deployer',
    name: 'Pitstop',
    label: 'Pitstop',
    aliases: ['pitstop', 'ship', 'shipper', 'pr'],
    badge: '[▸_◂]',
    stage: 'Sign, PR, CI & Clean',
    accentHex: '#00a877',
    ansiRgb: [0, 168, 119],
    defaultModelTier: 'Helium Medium',
    voice: 'Checklist-driven, calm, checks signatures, green CI, cleanup, and doc drift.',
    skills: ['pr', 'caveman-commit'],
    anthCommands: ['accept', 'worktrees', 'clean', 'archive'],
    charterFile: 'shared/crew/pitstop.md',
    taskPromptFocus: [
      'Preserve branch hygiene, signing policy, and approval boundaries; never commit or push during a managed attempt.',
    ],
  }),
  Object.freeze({
    id: 'archivist',
    name: 'Archivist',
    label: 'Archivist',
    aliases: ['learner', 'memory', 'reflect', 'brainmax'],
    badge: '[◎_◎]',
    stage: 'Memory & Learning',
    accentHex: '#7e3cc9',
    ansiRgb: [126, 60, 201],
    defaultModelTier: 'Neon Medium / High',
    voice: 'Tidy historian. Turns repeat mistakes into real checks first and short rules last.',
    skills: ['reflect', 'correct', 'recall', 'principle-encode-lessons-in-structure'],
    anthCommands: ['status', 'trace', 'report', 'reflect'],
    charterFile: 'shared/crew/archivist.md',
    taskPromptFocus: [
      'Preserve project context and encode recurring fixes in tests or checks before adding prose rules.',
    ],
  }),
]);

export const TASK_ROLES = Object.freeze(['backend', 'frontend', 'fullstack', 'review']);

const TASK_ROLE_ALIASES = Object.freeze({
  backend: 'backend',
  forge: 'backend',
  be: 'backend',
  server: 'backend',
  api: 'backend',
  frontend: 'frontend',
  pixel: 'frontend',
  fe: 'frontend',
  ui: 'frontend',
  fullstack: 'fullstack',
  'full-stack': 'fullstack',
  general: 'fullstack',
  default: 'fullstack',
  review: 'review',
  tester: 'review',
  sentinel: 'review',
  audit: 'review',
  auditor: 'review',
  qa: 'review',
});

export function normalizeTaskRole(input) {
  if (typeof input !== 'string' || !input.trim()) return null;
  return TASK_ROLE_ALIASES[input.trim().toLowerCase()] ?? null;
}

export function isValidTaskModel(input) {
  return typeof input === 'string' && input.length > 0 && input.length <= 128 && /^[a-z0-9][a-z0-9._:/-]*$/i.test(input);
}

export function taskPromptGuidance(role) {
  const normalized = normalizeTaskRole(role);
  if (!normalized || normalized === 'fullstack') return [];
  const crewId = normalized === 'review' ? 'tester' : normalized;
  const entry = CREW_ROLES.find(item => item.id === crewId);
  return entry?.taskPromptFocus ? [...entry.taskPromptFocus] : [];
}

export function resolveCrewRole(input) {
  if (typeof input !== 'string' || !input.trim()) return null;
  const query = input.trim().toLowerCase();
  return CREW_ROLES.find(role => (
    role.id === query
    || role.name.toLowerCase() === query
    || role.aliases.includes(query)
  )) ?? null;
}

function scanSkillFolder(directory, found) {
  if (!inspect(directory)?.isDirectory()) return;
  let entries;
  try {
    entries = readdirSync(directory);
  } catch {
    return;
  }
  for (const name of entries) {
    const candidate = join(directory, name);
    if (inspect(candidate)?.isDirectory() && inspect(join(candidate, 'SKILL.md'))?.isFile()) {
      found.add(name.toLowerCase());
    }
  }
}

export function discoverInstalledSkills(homeDir = homedir()) {
  const found = new Set();
  if (!homeDir || !inspect(homeDir)?.isDirectory()) return found;
  scanSkillFolder(join(homeDir, '.agents', 'skills'), found);
  scanSkillFolder(join(homeDir, '.gemini', 'config', 'skills'), found);
  scanSkillFolder(join(homeDir, '.copilot', 'skills'), found);

  const pluginsDir = join(homeDir, '.gemini', 'config', 'plugins');
  if (inspect(pluginsDir)?.isDirectory()) {
    let plugins = [];
    try {
      plugins = readdirSync(pluginsDir);
    } catch {
      plugins = [];
    }
    for (const plugin of plugins) {
      scanSkillFolder(join(pluginsDir, plugin, 'skills'), found);
    }
  }
  return found;
}

export function inspectCrew({ role = null, homeDir = homedir(), repoRoot = defaultRepoRoot } = {}) {
  let selected;
  if (role !== null && role !== undefined) {
    const matched = resolveCrewRole(role);
    if (!matched) {
      const valid = CREW_ROLES.map(item => item.id).join(', ');
      throw new Error(`Unknown crew role "${role}". Valid roles: ${valid}.`);
    }
    selected = [matched];
  } else {
    selected = CREW_ROLES;
  }

  const installedSkills = discoverInstalledSkills(homeDir);
  const singleRole = role !== null && role !== undefined;

  return {
    palette: CREW_PALETTE,
    totalRoles: selected.length,
    roles: selected.map(item => {
      const fullCharter = join(repoRoot, item.charterFile);
      const charterExists = existsSync(fullCharter);
      const skills = item.skills.map(name => ({
        name,
        installed: installedSkills.has(name.toLowerCase()),
      }));
      return {
        id: item.id,
        name: item.name,
        label: item.label,
        aliases: [...item.aliases],
        badge: item.badge,
        stage: item.stage,
        accentHex: item.accentHex,
        defaultModelTier: item.defaultModelTier,
        voice: item.voice,
        anthCommands: [...item.anthCommands],
        charterFile: item.charterFile,
        charterExists,
        skills,
        readySkillCount: skills.filter(s => s.installed).length,
        totalSkillCount: skills.length,
        ...(singleRole ? { charter: charterExists ? readFileSync(fullCharter, 'utf8') : null } : {}),
      };
    }),
  };
}

function paint(text, rgb, enabled, bold = false) {
  if (!enabled || !Array.isArray(rgb)) return text;
  const prefix = bold ? `\x1b[1;38;2;${rgb[0]};${rgb[1]};${rgb[2]}m` : `\x1b[38;2;${rgb[0]};${rgb[1]};${rgb[2]}m`;
  return `${prefix}${text}\x1b[0m`;
}

export function formatCrewText(report, { color = true } = {}) {
  const useColor = Boolean(color) && !process.env.NO_COLOR;
  const lines = [];
  const header = `ANTH // CREW ROSTER (${report.totalRoles} ${report.totalRoles === 1 ? 'character' : 'characters'} | Portfolio palette ${report.palette.background} / ${report.palette.petronas} / ${report.palette.violet})`;
  lines.push(paint(header, [0, 223, 216], useColor, true));
  lines.push('');

  for (const role of report.roles) {
    const def = CREW_ROLES.find(item => item.id === role.id);
    const rgb = def?.ansiRgb ?? [0, 223, 216];
    const title = `${paint(role.badge, rgb, useColor, true)} ${paint(role.label, rgb, useColor, true)} (${role.id}) | ${role.stage} | ${role.defaultModelTier} | ${role.accentHex}`;
    lines.push(title);
    lines.push(`  Voice: ${role.voice}`);
    const installed = role.skills.filter(s => s.installed).map(s => s.name);
    const missing = role.skills.filter(s => !s.installed).map(s => s.name);
    lines.push(`  Skills (${role.readySkillCount}/${role.totalSkillCount}): installed=[${installed.join(', ') || 'none'}] missing=[${missing.join(', ') || 'none'}]`);
    lines.push(`  Commands: ${role.anthCommands.join(', ')} | Charter: ${role.charterFile}${role.charterExists ? '' : ' (missing)'}`);
    if (typeof role.charter === 'string' && role.charter.trim()) {
      lines.push('');
      lines.push('--- Charter ---');
      lines.push(role.charter.trimEnd());
    }
    lines.push('');
  }

  return lines.join('\n').trimEnd();
}

export function crewCommand(argumentsList) {
  let role = null;
  let format = 'text';
  let noColor = false;
  let destination = homedir();

  if (argumentsList.includes('--help') || argumentsList.includes('-h')) {
    console.log('Usage: bun anth.mjs crew [--role <id>] [--format text|json] [--no-color] [--destination <home-dir>]');
    console.log(`Roles: ${CREW_ROLES.map(item => item.id).join(', ')}`);
    return;
  }

  for (let index = 0; index < argumentsList.length; index++) {
    const flag = argumentsList[index];
    if (flag === '--no-color') {
      noColor = true;
    } else if (flag === '--role') {
      const value = argumentsList[++index];
      if (!value || value.startsWith('--')) throw new Error('--role requires a character ID or alias.');
      role = value;
    } else if (flag === '--format') {
      const value = argumentsList[++index];
      if (!value || !['text', 'json'].includes(value)) throw new Error('--format text|json is supported by crew.');
      format = value;
    } else if (flag === '--destination') {
      const value = argumentsList[++index];
      if (!value || value.startsWith('--')) throw new Error('--destination requires a directory.');
      destination = resolve(value);
    } else {
      throw new Error(`Unknown option: ${flag}`);
    }
  }

  const report = inspectCrew({ role, homeDir: destination });
  if (format === 'json') {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatCrewText(report, { color: !noColor && Boolean(process.stdout.isTTY) }));
  }
}

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { atomicJson, inspect, plainPath } from './local.mjs';
import { isValidTaskModel, normalizeTaskRole, TASK_ROLES } from './crew.mjs';
import { AUTO_PROTECTED, configName, loadProject, pathsOverlap, safeRelative, workingTree } from './project.mjs';
import { validateTasks } from './run.mjs';

const NONE_PATTERN = /^(none(?:\s*\(.*\))?|n\/a|na|no blockers?|-)$/i;

function slugify(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function stripOuterCode(value) {
  const trimmed = value.trim();
  if ((trimmed.startsWith('`') && trimmed.endsWith('`'))
    || (trimmed.startsWith('"') && trimmed.endsWith('"'))
    || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function splitList(raw) {
  const items = [];
  let current = '';
  let depth = 0;
  for (const ch of raw) {
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (ch === ',' && depth === 0) {
      const cleaned = stripOuterCode(current);
      if (cleaned) items.push(cleaned);
      current = '';
    } else {
      current += ch;
    }
  }
  const tail = stripOuterCode(current);
  if (tail) items.push(tail);
  return items;
}

function splitBulletValue(line) {
  const match = line.match(/^\s*(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s+)?(.*)$/);
  return match ? match[1].trim() : null;
}

function splitMarkdownIntoTickets(markdown, sourceName) {
  const normalized = markdown.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const h1Indices = [];
  let inFence = false;
  let fenceChar = '';
  for (let i = 0; i < lines.length; i++) {
    const fence = lines[i].match(/^\s*(`{3,}|~{3,})/);
    if (fence) {
      if (!inFence) { inFence = true; fenceChar = fence[1][0]; }
      else if (fence[1][0] === fenceChar) { inFence = false; fenceChar = ''; }
      continue;
    }
    if (!inFence && /^#\s+\S/.test(lines[i])) h1Indices.push(i);
  }
  if (h1Indices.length <= 1) {
    return [{ source: sourceName, stem: basename(sourceName, extname(sourceName)), content: normalized, multi: false }];
  }
  const chunks = [];
  for (let i = 0; i < h1Indices.length; i++) {
    const start = h1Indices[i];
    const end = i + 1 < h1Indices.length ? h1Indices[i + 1] : lines.length;
    chunks.push({
      source: `${sourceName}#ticket-${i + 1}`,
      stem: null,
      content: lines.slice(start, end).join('\n'),
      multi: true,
    });
  }
  return chunks;
}

function discoverTickets(ticketsPath) {
  const resolved = resolve(ticketsPath);
  plainPath(resolved);
  const item = inspect(resolved);
  if (!item) throw new Error(`Tickets path does not exist: ${ticketsPath}`);
  if (item.isDirectory()) {
    const files = readdirSync(resolved)
      .filter(name => extname(name).toLowerCase() === '.md')
      .sort((a, b) => a.localeCompare(b));
    if (!files.length) throw new Error(`No Markdown ticket files (*.md) found in: ${ticketsPath}`);
    const tickets = [];
    for (const file of files) {
      const fullPath = join(resolved, file);
      plainPath(fullPath);
      if (!inspect(fullPath)?.isFile()) continue;
      tickets.push({
        source: file,
        stem: basename(file, extname(file)),
        content: readFileSync(fullPath, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'),
        multi: false,
      });
    }
    if (!tickets.length) throw new Error(`No readable Markdown ticket files found in: ${ticketsPath}`);
    return tickets;
  }
  if (!item.isFile()) throw new Error(`Tickets path must be a Markdown file or directory: ${ticketsPath}`);
  if (extname(resolved).toLowerCase() !== '.md') throw new Error(`Tickets file must be Markdown (*.md): ${ticketsPath}`);
  return splitMarkdownIntoTickets(readFileSync(resolved, 'utf8'), basename(resolved));
}

function parseHeading(rawHeading) {
  const trimmed = rawHeading.trim();
  const match = trimmed.match(/^(?:#\s*)?(?:(?:ticket\s+)?0*(\d+)\s*[:.)–-]\s*)(.+)$/i);
  if (match) return { number: Number(match[1]), title: match[2].trim() };
  return { number: null, title: trimmed };
}

function parseTicketChunk(chunk, index) {
  const lines = chunk.content.split('\n');
  let inFence = false;
  let fenceChar = '';
  let section = null;
  let heading = null;
  let explicitId = null;
  let allowNoChange = null;
  let rawRole = null;
  let rawModel = null;
  const acceptance = [];
  const checklist = [];
  const paths = [];
  const checks = [];
  const blockedBy = [];

  for (const line of lines) {
    const fence = line.match(/^\s*(`{3,}|~{3,})/);
    if (fence) {
      if (!inFence) { inFence = true; fenceChar = fence[1][0]; }
      else if (fence[1][0] === fenceChar) { inFence = false; fenceChar = ''; }
      continue;
    }
    if (inFence) continue;

    const h1 = line.match(/^#\s+(.+)$/);
    if (h1 && heading === null) {
      heading = parseHeading(h1[1]);
      section = null;
      continue;
    }

    const h2 = line.match(/^##\s+(.+)$/);
    if (h2) {
      const name = h2[1].trim().toLowerCase();
      if (/^acceptance(?:\s+criteria)?$/.test(name)) section = 'acceptance';
      else if (/^(?:blocked\s+by|depends\s+on|dependencies)$/.test(name)) section = 'blockedBy';
      else if (/^(?:allowed\s+)?paths$/.test(name)) section = 'paths';
      else if (/^checks$/.test(name)) section = 'checks';
      else if (/^role$/.test(name)) section = 'role';
      else if (/^model$/.test(name)) section = 'model';
      else section = 'other';
      continue;
    }

    const inline = line.match(/^\s*\*\*([^*]+?):\*\*\s*(.*)$/) ?? line.match(/^\s*\*\*([^*]+?)\*\*:\s*(.*)$/);
    if (inline) {
      const key = inline[1].trim().toLowerCase();
      const value = inline[2].trim();
      if (key === 'id' && value) explicitId = stripOuterCode(value);
      else if ((key === 'blocked by' || key === 'depends on') && value) blockedBy.push(...splitList(value));
      else if ((key === 'paths' || key === 'allowed paths') && value) paths.push(...splitList(value));
      else if (key === 'checks' && value) checks.push(...splitList(value));
      else if (key === 'role' && value) rawRole = stripOuterCode(value);
      else if (key === 'model' && value) rawModel = stripOuterCode(value);
      else if (key === 'allow no change' && value) {
        if (/^true$/i.test(value)) allowNoChange = true;
        else if (/^false$/i.test(value)) allowNoChange = false;
        else throw new Error(`Ticket "${chunk.source}" has invalid Allow no change value: ${value}`);
      }
      continue;
    }

    const checkItem = line.match(/^\s*[-*+]\s+\[[ xX]\]\s+(.+)$/);
    if (checkItem) {
      const text = checkItem[1].trim();
      if (section === 'acceptance') acceptance.push(text);
      else if (section === null || section === 'other') checklist.push(text);
      else if (section === 'paths') paths.push(stripOuterCode(text));
      else if (section === 'checks') checks.push(stripOuterCode(text));
      else if (section === 'blockedBy') blockedBy.push(stripOuterCode(text));
      continue;
    }

    const bullet = splitBulletValue(line);
    if (bullet !== null && section) {
      if (section === 'acceptance') acceptance.push(bullet);
      else if (section === 'paths') paths.push(stripOuterCode(bullet));
      else if (section === 'checks') checks.push(stripOuterCode(bullet));
      else if (section === 'blockedBy') blockedBy.push(stripOuterCode(bullet));
      else if (section === 'role' && bullet) rawRole = stripOuterCode(bullet);
      else if (section === 'model' && bullet) rawModel = stripOuterCode(bullet);
      continue;
    }

    const trimmed = line.trim();
    if (trimmed && section === 'blockedBy' && NONE_PATTERN.test(trimmed)) continue;
    if (trimmed && section === 'role' && rawRole === null) rawRole = stripOuterCode(trimmed);
    if (trimmed && section === 'model' && rawModel === null) rawModel = stripOuterCode(trimmed);
  }

  const title = heading?.title || (chunk.stem ? chunk.stem.replace(/[-_]+/g, ' ').trim() : `Ticket ${index + 1}`);
  const stemNumber = chunk.stem?.match(/^0*(\d+)[-_]/)?.[1];
  const number = heading?.number ?? (stemNumber ? Number(stemNumber) : null);
  const rawId = explicitId ?? (chunk.multi ? slugify(title) : (slugify(chunk.stem) || slugify(title))) ?? `ticket-${index + 1}`;
  const id = explicitId ? explicitId : (rawId || `ticket-${index + 1}`);
  if (!/^[a-z0-9_-]+$/i.test(id)) throw new Error(`Ticket "${chunk.source}" produced invalid task ID "${id}". Set **ID:** using only letters, digits, _ or -.`);

  const finalAcceptance = acceptance.length ? acceptance : checklist;
  if (!finalAcceptance.length) {
    throw new Error(`Ticket "${chunk.source}" (${id}) has no acceptance criteria. Add "- [ ] ..." items or an "## Acceptance criteria" section.`);
  }

  let role;
  if (rawRole !== null) {
    role = normalizeTaskRole(rawRole);
    if (!role) {
      throw new Error(`Ticket "${chunk.source}" (${id}) has invalid role "${rawRole}". Valid roles: ${TASK_ROLES.join(', ')} (or aliases forge, pixel, sentinel).`);
    }
  }
  let model;
  if (rawModel !== null) {
    if (!isValidTaskModel(rawModel)) {
      throw new Error(`Ticket "${chunk.source}" (${id}) has invalid model "${rawModel}".`);
    }
    model = rawModel;
  }

  return {
    source: chunk.source,
    stem: chunk.stem,
    number,
    id,
    title,
    acceptance: [...new Set(finalAcceptance)],
    paths: [...new Set(paths)],
    checks: [...new Set(checks)],
    rawBlockedBy: blockedBy.filter(item => item && !NONE_PATTERN.test(item)),
    ...(role ? { role } : {}),
    ...(model ? { model } : {}),
    ...(allowNoChange !== null ? { allowNoChange } : {}),
  };
}

function resolveDependency(token, tickets, currentTicket) {
  const cleaned = stripOuterCode(token).replace(/\s*\([^)]*\)\s*$/, '').trim();
  if (!cleaned || NONE_PATTERN.test(cleaned)) return null;

  const lower = cleaned.toLowerCase();
  const candidates = tickets.filter(ticket => {
    if (ticket.id.toLowerCase() === lower) return true;
    if (ticket.stem && ticket.stem.toLowerCase() === lower) return true;
    if (ticket.title.toLowerCase() === lower) return true;
    return false;
  });

  if (candidates.length === 1) return candidates[0].id;
  if (candidates.length > 1) {
    throw new Error(`Ticket "${currentTicket.source}" has ambiguous dependency "${token}". Use an exact task ID.`);
  }

  const numMatch = cleaned.match(/^(?:#\s*)?(?:ticket\s+)?0*(\d+)(?:\s*[:.)–-].*)?$/i);
  if (numMatch) {
    const targetNumber = Number(numMatch[1]);
    const byNumber = tickets.filter(ticket => ticket.number === targetNumber);
    if (byNumber.length === 1) return byNumber[0].id;
    if (byNumber.length > 1) {
      throw new Error(`Ticket "${currentTicket.source}" has ambiguous numeric dependency "${token}". Use an exact task ID.`);
    }
  }

  throw new Error(`Ticket "${currentTicket.source}" references unknown dependency "${token}".`);
}

function validateDeclaredPaths(ticket, project, autoProtectedFiles) {
  if (!ticket.paths.length) {
    throw new Error(`Ticket "${ticket.source}" (${ticket.id}) has no allowed paths. Add "**Paths:** src/file.mjs" (or "## Paths") in the ticket, or pass --paths.`);
  }
  for (const path of ticket.paths) {
    if (path === '/' || path === './') throw new Error(`Unsafe project-relative path: ${path}`);
    safeRelative(path.endsWith('/') ? path.slice(0, -1) : path);
    if (path === configName || pathsOverlap(path, configName)) {
      throw new Error(`Ticket "${ticket.source}" (${ticket.id}) cannot modify verification contract "${configName}".`);
    }
    for (const protectedPath of project.config.protectedPaths) {
      if (pathsOverlap(path, protectedPath)) {
        throw new Error(`Ticket "${ticket.source}" (${ticket.id}) path "${path}" overlaps protected path "${protectedPath}".`);
      }
    }
    for (const file of autoProtectedFiles) {
      if (pathsOverlap(path, file)) {
        throw new Error(`Ticket "${ticket.source}" (${ticket.id}) path "${path}" overlaps protected test/canary file "${file}".`);
      }
    }
  }
}

export function parseCsvOption(raw) {
  if (raw === undefined || raw === null) return null;
  const items = splitList(String(raw));
  if (!items.length) throw new Error('Expected at least one comma-separated value.');
  return [...new Set(items)];
}

export function compilePlan({ projectDir, ticketsPath, pathOverride = null, checkOverride = null }) {
  if (!ticketsPath) throw new Error('plan requires --tickets <file-or-dir>.');
  const project = loadProject(projectDir);
  const chunks = discoverTickets(ticketsPath);
  const parsed = chunks.map((chunk, index) => parseTicketChunk(chunk, index));

  const seenIds = new Set();
  for (const ticket of parsed) {
    if (seenIds.has(ticket.id)) {
      throw new Error(`Duplicate task ID "${ticket.id}" found in "${ticket.source}". Set unique **ID:** values.`);
    }
    seenIds.add(ticket.id);
  }

  const requiredChecks = project.config.checks.filter(check => check.required).map(check => check.id);
  const autoProtectedFiles = Object.keys(workingTree(project.root).files).filter(file => AUTO_PROTECTED.test(file));

  const tasks = parsed.map(ticket => {
    const dependsOn = [...new Set(
      ticket.rawBlockedBy
        .map(token => resolveDependency(token, parsed, ticket))
        .filter(Boolean),
    )];
    const paths = pathOverride ? [...pathOverride] : ticket.paths;
    const checks = checkOverride ? [...checkOverride] : (ticket.checks.length ? ticket.checks : [...requiredChecks]);
    const task = {
      id: ticket.id,
      title: ticket.title,
      acceptance: ticket.acceptance,
      paths,
      checks,
      dependsOn,
      ...(ticket.role ? { role: ticket.role } : {}),
      ...(ticket.model ? { model: ticket.model } : {}),
      ...(ticket.allowNoChange !== undefined ? { allowNoChange: ticket.allowNoChange } : {}),
    };
    validateDeclaredPaths({ ...ticket, paths }, project, autoProtectedFiles);
    return task;
  });

  const ordered = validateTasks({ version: 1, tasks }, project);
  return {
    queue: { version: 1, tasks: ordered },
    sources: parsed.map(ticket => ticket.source),
  };
}

export function writePlan(queue, outPath, { approve = false, overwrite = false } = {}) {
  if (!approve) {
    throw new Error('Writing --out requires explicit --approve after reviewing the dry-run preview.');
  }
  const resolved = resolve(outPath);
  plainPath(resolved);
  if (existsSync(resolved) && !overwrite) {
    throw new Error(`Output file already exists: ${resolved}. Pass --overwrite to replace it.`);
  }
  atomicJson(resolved, queue);
  return {
    written: true,
    output: resolved,
    tasks: queue.tasks.length,
    order: queue.tasks.map(task => task.id),
    checks: [...new Set(queue.tasks.flatMap(task => task.checks))],
  };
}

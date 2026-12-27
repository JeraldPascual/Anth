import { afterEach, beforeEach, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { executionContext, policyCommand, readPolicy } from '../lib/policy.mjs';

let home;
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'Anth policy ')); });
afterEach(() => {
  const location = relative(resolve(tmpdir()), home);
  if (!location || location.startsWith('..')) throw new Error('Unsafe cleanup.');
  rmSync(home, { recursive: true, force: true });
});

test('default denies elevation; preview writes nothing; persistent opt-in survives reads and revocation', () => {
  expect(() => executionContext(undefined, home, () => true)).toThrow('blocked by default');
  const flags = ['--destination', home, '--allow-elevated', '--execution', 'unsandboxed'];
  policyCommand([...flags, '--dry-run']);
  expect(existsSync(join(home, '.anth'))).toBe(false);
  policyCommand(flags);
  expect(executionContext(undefined, home, () => true)).toMatchObject({ execution: 'unsandboxed', elevated: true, allowElevated: true });
  expect(executionContext('supervised', home, () => true).execution).toBe('supervised');
  const initial = readPolicy(home);
  policyCommand(['--destination', home, '--disallow-elevated', '--execution', 'supervised']);
  expect(JSON.parse(readFileSync(join(home, '.anth/execution.previous.json'), 'utf8'))).toEqual(initial);
  expect(() => executionContext(undefined, home, () => true)).toThrow('blocked by default');
  expect(executionContext(undefined, home, () => false).execution).toBe('supervised');
});

test('malformed or linked local policy is refused rather than treated as authorization', () => {
  mkdirSync(join(home, '.anth'));
  const path = join(home, '.anth/execution.json');
  writeFileSync(path, '{"version":1,"allowElevated":"true"}');
  expect(() => executionContext(undefined, home, () => true)).toThrow('Invalid local execution policy');
  expect(() => policyCommand(['--destination', home, '--allow-elevated'])).toThrow('Invalid local execution policy');
  unlinkSync(path);
  const outside = join(home, 'outside'); mkdirSync(outside);
  rmSync(join(home, '.anth'), { recursive: true });
  symlinkSync(outside, join(home, '.anth'), process.platform === 'win32' ? 'junction' : 'dir');
  expect(() => readPolicy(home)).toThrow('Linked path refused');
  unlinkSync(join(home, '.anth'));
});

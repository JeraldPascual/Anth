import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';

const windowsTool = name => join(process.env.SystemRoot ?? 'C:/Windows', 'System32', name);

export function elevated() {
  if (process.platform !== 'win32') return process.getuid?.() === 0;
  const result = spawnSync(windowsTool('whoami.exe'), ['/groups'], { encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) throw new Error('Cannot establish the current process elevation.');
  return /S-1-16-(12288|16384)/.test(result.stdout);
}

export function redact(text = '') {
  return text.replace(/\b(?:sk-(?:proj-)?|gh[pousr]_|github_pat_)[A-Za-z0-9_-]{15,}/g, '[redacted]')
    .replace(/(\b(?:authorization|api[_-]?key|access[_-]?token|password)\s*[:=]\s*)[^\s,;]+/gi, '$1[redacted]');
}

export function runProcess(command, args, { cwd, timeoutMs, signal, onSpawn, filterStdout } = {}) {
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) throw new Error('A positive process timeout is required.');
  if (signal?.aborted) return Promise.resolve({ code: null, canceled: true, timedOut: false, durationMs: 0, stdout: '', stderr: '' });
  return new Promise(resolve => {
    const started = Date.now();
    const child = spawn(command, args, { cwd, shell: false, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', timedOut = false, canceled = false, overflow = false, cleanupError = null;
    let finished = false, outputError = null;
    const capture = (current, data) => {
      const combined = current + data.toString();
      if (combined.length > 65_536) overflow = true;
      return combined.slice(0, 65_536);
    };
    child.stdout.on('data', bytes => {
      try { stdout = capture(stdout, filterStdout ? filterStdout(bytes) : bytes); }
      catch { outputError = 'output_processing_failed'; stop('cancel'); }
    });
    child.stderr.on('data', bytes => { stderr = capture(stderr, bytes); });
    const stop = reason => {
      if (finished || timedOut || canceled) return;
      timedOut = reason === 'timeout'; canceled = reason === 'cancel';
      if (!child.pid) return;
      if (process.platform === 'win32') {
        const killed = spawnSync(windowsTool('taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, encoding: 'utf8' });
        if (killed.status !== 0 && child.exitCode === null) {
          cleanupError = 'Owned process-tree termination could not be confirmed.';
          child.kill();
        }
      } else {
        try { process.kill(-child.pid, 'SIGKILL'); }
        catch { child.kill('SIGKILL'); }
      }
    };
    const abort = () => stop('cancel');
    const timer = setTimeout(() => stop('timeout'), timeoutMs);
    signal?.addEventListener('abort', abort, { once: true });
    const complete = (code, error = null) => {
      if (finished) return;
      finished = true;
      if (filterStdout && !outputError) {
        try { stdout = capture(stdout, filterStdout(null)); }
        catch { outputError = 'output_processing_failed'; }
      }
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      resolve({ code, error: error ?? outputError, timedOut, canceled, overflow, cleanupError, durationMs: Date.now() - started, stdout, stderr });
    };
    child.on('error', error => complete(null, error.message));
    child.on('close', code => complete(code));
    child.on('spawn', () => {
      try { onSpawn?.(child.pid); }
      catch { stop('cancel'); }
      if (signal?.aborted) stop('cancel');
    });
  });
}

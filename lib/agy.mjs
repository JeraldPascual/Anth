import { redact, runProcess } from './process.mjs';
import { executionContext } from './policy.mjs';
import { StringDecoder } from 'node:string_decoder';

const permissionFailure = error => /denied|requires approval|not authorized|blocked by .*hook/i.test(
  typeof error === 'string' ? error : `${error?.type ?? ''} ${error?.message ?? ''}`,
);

export function filterAgentEvents() {
  const decoder = new StringDecoder('utf8');
  let pending = '';
  return bytes => {
    pending += bytes === null ? decoder.end() : decoder.write(bytes);
    let output = '';
    while (pending.includes('\n') || (bytes === null && pending.length)) {
      const end = pending.indexOf('\n');
      const line = end < 0 ? pending : pending.slice(0, end);
      pending = end < 0 ? '' : pending.slice(end + 1);
      if (line.length > 1_048_576) throw new Error('Agent event exceeds the output limit.');
      if (!line.trim()) continue;
      const event = JSON.parse(line);
      if (event?.event === 'result') {
        const result = event.result;
        output += JSON.stringify({ event: 'result', result: {
          status: result?.status, error: result?.error, conversation_id: result?.conversation_id, usage: result?.usage,
        } }) + '\n';
      } else if (event?.event === 'step_update' && permissionFailure(event.step_update?.tool_info?.error)) {
        output += JSON.stringify({ event: 'permission_denied' }) + '\n';
      }
    }
    if (pending.length > 1_048_576) throw new Error('Agent event exceeds the output limit.');
    return output;
  };
}

export function decodeAgentStream(result) {
  let events;
  try { events = result.stdout.split('\n').filter(line => line.trim()).map(JSON.parse); }
  catch { return decodeAgentResult({ ...result, stdout: '' }); }
  const terminal = events.filter(event => event?.event === 'result');
  return decodeAgentResult({ ...result,
    stdout: terminal.length === 1 ? JSON.stringify(terminal[0].result) : '',
    permissionDenied: events.some(event => event?.event === 'permission_denied'),
  });
}

export async function agyAttempt({ root, prompt, execution, model, timeoutMs, signal, onSpawn }) {
  const context = executionContext(execution);
  execution = context.execution;
  const settings = {
    agentMode: 'accept-edits',
    enableTerminalSandbox: false,
    toolPermission: 'request-review',
    permissions: { allow: [], deny: [], ask: [] },
  };
  if (execution === 'unsandboxed') settings.toolPermission = 'always-proceed';
  const result = await runProcess('agy', [
    '--no-server', '--mode', 'accept-edits', '--settings', JSON.stringify(settings),
    ...(model ? ['--model', model] : []),
    '--print', prompt, '--output-format', 'stream-json', '--print-timeout', `${Math.max(1, Math.floor(timeoutMs / 1000))}s`,
  ], { cwd: root, timeoutMs, signal, onSpawn, filterStdout: filterAgentEvents() });
  return { ...decodeAgentStream(result), elevation: context };
}

export function decodeAgentResult(result) {
  if (result.timedOut || result.canceled || result.error || result.cleanupError || result.overflow) {
    return { status: 'blocked', reason: result.cleanupError ? 'cleanup_unconfirmed' : result.canceled ? 'canceled' : result.timedOut ? 'timeout' : result.error ?? 'output_limit' };
  }
  let envelope;
  try { envelope = JSON.parse(result.stdout); }
  catch { return { status: 'blocked', reason: 'malformed_agent_output' }; }
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope) || typeof envelope.status !== 'string') {
    return { status: 'blocked', reason: 'malformed_agent_output' };
  }
  const denied = result.permissionDenied === true || /(?:soft|auto).denied|headless mode cannot prompt|permission.{0,50}(?:denied|required)|requires approval|not authorized/i.test(result.stderr);
  const category = /quota|rate.limit|resource.exhausted/i.test(result.stderr + String(envelope.error)) ? 'quota'
    : /unauthenticated|not logged|sign.in|authentication/i.test(result.stderr + String(envelope.error)) ? 'authentication' : 'agent_error';
  return {
    status: result.code === 0 && envelope.status === 'SUCCESS' && !denied ? 'responded' : 'blocked',
    reason: denied ? 'permission_denied' : envelope.status !== 'SUCCESS' || result.code !== 0 ? category : null,
    conversationId: typeof envelope.conversation_id === 'string' ? envelope.conversation_id : null,
    durationMs: result.durationMs,
    usage: envelope.usage && typeof envelope.usage === 'object'
      ? Object.fromEntries(Object.entries(envelope.usage).filter(([, value]) => Number.isFinite(value) && value >= 0)) : null,
    diagnostic: redact(result.stderr).slice(-1000),
  };
}

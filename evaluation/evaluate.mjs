import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scenarios, createFixture, evaluateArm } from './scenarios.mjs';
import { groupMetrics, toCsv, elapsedChart } from '../lib/metrics.mjs';

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const columns = ['id', 'scenario', 'arm', 'evidenceKind', 'model', 'approvedTasks', 'verifiedTasks', 'elapsedMs', 'totalTokens', 'invocations', 'status', 'expectationsMet'];

export function artifacts(trials) {
  const metrics = groupMetrics(trials);
  const markdown = '# Evaluation results\n\nGenerated from the adjacent JSON data. Blank CSV fields and unavailable values mean unmeasured, not zero.\n\n'
    + '| Scenario | Arm | Evidence | Verified / approved | Elapsed ms | Observed tokens | Outcome |\n| --- | --- | --- | --- | --- | --- | --- |\n'
    + trials.map(row => `| ${row.scenario} | ${row.arm} | ${row.evidenceKind} | ${row.verifiedTasks ?? 'unavailable'} / ${row.approvedTasks ?? 'unavailable'} | ${row.elapsedMs ?? 'unavailable'} | ${row.totalTokens ?? 'unavailable'} | ${row.status} |`).join('\n')
    + '\n\nFixture timing measures scripted controller tests, not model performance. Live samples are small, observational and confounded; direct AGY was faster in the recorded pairs. See [methodology](../docs/evaluation.md).\n';
  return { 'results.csv': toCsv(trials, columns), 'summary.md': markdown, 'elapsed.svg': elapsedChart(trials), 'metrics.json': JSON.stringify(metrics, null, 2) + '\n' };
}

async function main(args) {
  if (args.includes('--render-observed')) {
    if (args.some(arg => !['--render-observed', '--check'].includes(arg))) throw new Error('Unknown render option.');
    const directory = join(repository, 'evaluation');
    const data = JSON.parse(readFileSync(join(directory, 'observed.json'), 'utf8'));
    for (const [name, content] of Object.entries(artifacts(data.trials))) {
      const path = join(directory, name);
      if (args.includes('--check')) {
        if (!existsSync(path) || readFileSync(path, 'utf8').replaceAll('\r\n', '\n') !== content) throw new Error(`Generated artifact differs: ${name}`);
      } else writeFileSync(path, content);
    }
    console.log(args.includes('--check') ? 'Observed artifacts match their source data.' : 'Observed artifacts regenerated.');
    return;
  }
  let output, repeat = 1, live = false, fixtures = false, approved = false, model;
  for (let index = 0; index < args.length; index++) {
    if (args[index] === '--fixtures') { fixtures = true; continue; }
    if (args[index] === '--live') live = true;
    else if (args[index] === '--approve-live') approved = true;
    else if (args[index] === '--model' && args[index + 1]) model = args[++index];
    else if (args[index] === '--output' && args[index + 1]) output = resolve(args[++index]);
    else if (args[index] === '--repeat' && args[index + 1]) repeat = Number(args[++index]);
    else throw new Error('Usage: bun evaluation/evaluate.mjs --fixtures [--repeat 1..10] [--output NEW_DIRECTORY] | --live --approve-live --model ID | --render-observed [--check].');
  }
  if (!Number.isInteger(repeat) || repeat < 1 || repeat > 10) throw new Error('Repeat must be an integer from 1 to 10.');
  if (fixtures && live) throw new Error('Choose fixture or live execution, not both.');
  if (live && (!approved || !model || repeat !== 1)) throw new Error('Live evaluation requires --approve-live, --model ID and one repetition; at most four model calls.');
  if (!live && (approved || model)) throw new Error('Live options require --live.');
  output ??= join(repository, '.local', `evaluation-${Date.now()}`);
  if (existsSync(output)) throw new Error('Output already exists; choose a new directory.');
  mkdirSync(output, { recursive: true });
  const trials = [];
  for (let repetition = 1; repetition <= repeat; repetition++) {
    for (const scenario of live ? ['trivial-ui', 'small-bug'] : scenarios.filter(name => name !== 'parallel-implementation')) {
      let startingHash;
      for (const arm of repetition % 2 ? ['direct', 'anth'] : ['anth', 'direct']) {
        const fixture = createFixture(output, `${repetition}-${scenario}-${arm}`, scenario);
        startingHash ??= fixture.startingFilesHash;
        if (startingHash !== fixture.startingFilesHash) throw new Error('Pair starts from different files.');
        const row = await evaluateArm(fixture, arm, { live, model });
        trials.push({ ...row, id: `${repetition}-${row.id}`, repetition });
        console.log(`${scenario} / ${arm}: ${row.status}; expected behavior ${row.expectationsMet ? 'passed' : 'FAILED'}`);
        writeFileSync(join(output, 'results.json'), JSON.stringify({ schemaVersion: 1, trials, unavailable: ['parallel implementation: no Anth parallel writer'] }, null, 2) + '\n');
      }
    }
  }
  for (const [name, content] of Object.entries(artifacts(trials))) writeFileSync(join(output, name), content);
  console.log(`Local fixture evidence: ${output}`);
  if (trials.some(row => !row.expectationsMet)) process.exitCode = 1;
}

if (import.meta.main) main(process.argv.slice(2)).catch(error => { console.error(`Evaluation: ${error.message}`); process.exitCode = 1; });

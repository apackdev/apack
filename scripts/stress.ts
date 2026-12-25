#!/usr/bin/env node
// `npm run stress -- [--runs <n>] [--busy <k>] [command…]`: runs a command n times while k loops hold a core each, and
// fails when any run does.
//
// A check here fails for what it finds and never because of a clock, so a spec that passes only on a quiet machine is
// wrong. This shows one, and that its repair holds: on a quiet machine it passes whatever the repair did.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { holdCores } from './lib/measure.ts';
import { Refusal, runCommand } from './lib/run-steps.ts';
import { runWatched } from './lib/watched-spawn.ts';

const HELP = `npm run stress -- [--runs <n>] [--busy <k>] [command…]

Runs a command n times, 3 unless said, while k loops hold a core each, half the machine's unless said. Without a
command, every spec of the host. What each run printed is kept under node_modules/.cache/apack-stress/.`;

await runCommand(async () => {
  const [...command] = process.argv.slice(2);
  const own: Record<string, number> = { '--runs': 3, '--busy': Math.max(1, Math.floor(os.availableParallelism() / 2)) };
  while (command[0] !== undefined && command[0] in own) {
    const [flag, value] = command.splice(0, 2) as [string, string | undefined];
    if (!/^\d+$/.test(value ?? '')) throw new Refusal(`${flag} takes a number, not ${value}\n\n${HELP}`);
    own[flag] = Number(value);
  }
  if (command[0]?.startsWith('-')) {
    if (command[0] !== '--help') throw new Refusal(`There is no option ${command[0]}\n\n${HELP}`);
    console.log(HELP);
    return 0;
  }
  const [file = 'npm', ...args] = command.length > 0 ? command : ['npm', 'run', 'test:unit:host', '--', '--all'];
  const { '--runs': runs, '--busy': busy } = own as { '--runs': number; '--busy': number };
  const kept = path.resolve('node_modules/.cache/apack-stress', new Date().toISOString().replace(/[:.]/g, '-'));
  fs.mkdirSync(kept, { recursive: true });
  console.log(`${[file, ...args].join(' ')}: ${runs} times, with ${busy} of the machine's cores kept busy`);

  await using _loops = holdCores(busy);
  let failed = 0;
  for (let run = 1; run <= runs; run += 1) {
    const log = path.join(kept, `${run}.log`);
    fs.writeFileSync(log, '');
    const { code, seconds } = await runWatched([file, ...args], { output: (chunk) => fs.appendFileSync(log, chunk) });
    console.log(`  run ${run}: ${code === 0 ? 'passed' : `failed, exit ${code},`} in ${Math.round(seconds)}s  ${path.relative('', log)}`);
    if (code === 0) continue;
    failed += 1;
    console.log(stripVTControlCharacters(fs.readFileSync(log, 'utf8')).trimEnd().split('\n').slice(-40).join('\n'));
  }
  console.log(failed === 0 ? 'Every run passed' : `${failed} of ${runs} runs failed`);
  return failed === 0 ? 0 : 1;
});

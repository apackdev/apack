#!/usr/bin/env node
// Stands between the app and a real agent in a recording, and writes down what each says to the other. The app starts it by
// the name of the program (`claude.mjs`, `codex.mjs`), and it starts that: with the same arguments, in the folder of the case,
// and in the environment that the recording has for it (`tap.json`) in place of the one of whoever runs that.
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);
const folder = path.dirname(self);
const agent = path.basename(self) === 'codex.mjs' ? 'codex' : 'claude-code';
const args = process.argv.slice(2);
/** Whether it is talked to in lines, and not run once for what it prints */
const talks = args.includes('stream-json') || args[0] === 'app-server';

const note = (entry) => fs.appendFileSync(path.join(folder, 'journal.jsonl'), `${JSON.stringify({ pid: process.pid, ...entry })}\n`);

const { command, before, env, handsOn } = JSON.parse(fs.readFileSync(path.join(folder, 'tap.json'), 'utf8'))[agent];
for (const name of handsOn) if (process.env[name] !== undefined) env[name] = process.env[name];

// Codex's server has no folder of its own, so it would be in the one that the app is run in, which is the person's
const isInCase = process.cwd().startsWith(path.dirname(folder));
const cwd = isInCase ? process.cwd() : env.HOME;
note({ agent, args, cwd });
const program = spawn(command, [...before, ...args], { cwd, env, stdio: 'pipe' });
// The app tells this one to end, and it does once the program has
process.on('SIGTERM', () => program.kill('SIGTERM'));

/** What a line holds, or the line itself where it is no JSON */
function valueOf(line) {
  try {
    return JSON.parse(line);
  } catch {
    return line;
  }
}

/** Passes on all that comes, and notes it before: each line once it is whole, or all of it at its end */
async function pass(from, to, { inLines, noteText }) {
  // Nobody is there any more to take it. It is noted all the same
  to.on('error', () => {});
  const decoder = new TextDecoder();
  let rest = '';
  for await (const chunk of from) {
    rest += decoder.decode(chunk, { stream: true });
    if (inLines) {
      const lines = rest.split('\n');
      rest = lines.pop();
      for (const line of lines.filter(Boolean)) noteText(line);
    }
    to.write(chunk);
  }
  if (rest) noteText(rest);
}

pass(process.stdin, program.stdin, {
  inLines: talks,
  noteText: (text) => note(talks ? { told: valueOf(text) } : { asked: text }),
}).then(() => program.stdin.end());
const said = Promise.all([
  pass(program.stdout, process.stdout, {
    inLines: talks,
    noteText: (text) => note(talks ? { said: valueOf(text) } : { printed: text }),
  }),
  pass(program.stderr, process.stderr, { inLines: true, noteText: (text) => note({ complained: text }) }),
]);

program.on('exit', async (code, signal) => {
  await said;
  note({ ended: { code, signal } });
  process.exitCode = code;
  // The app may have no more to say, and not say so
  process.stdin.unref?.();
  if (!signal) return;
  process.removeAllListeners('SIGTERM');
  process.stdout.write('', () => process.kill(process.pid, signal));
});

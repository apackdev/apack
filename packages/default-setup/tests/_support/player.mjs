#!/usr/bin/env node
// A program that says again what an agent was recorded to say: each line once it is told the like of what the agent was told
// before that. The app starts it in the agent's place (`features/agents/be/_support/replay.ts`), with what it says beside it.
import * as fs from 'node:fs';
import { createInterface } from 'node:readline';

/** What a line that an agent is told is known by: the method it asks for, what it answers, or its type */
export const keyOf = ({ type, id, method, response }) => method ?? response?.request_id ?? (id === undefined ? type : String(id));

if (import.meta.main) play(JSON.parse(fs.readFileSync(new URL('played.json', import.meta.url), 'utf8')));

/** Says the lines, and ends as the agent did. What it is asked itself, it answers as the agent did, whenever that is */
function play({ lines, answers, end }) {
  const told = new Set();
  let isClosed = false;

  const say = (line) => process.stdout.write(`${JSON.stringify(line)}\n`);
  const goOn = () => {
    const isTold = ({ after }) => after === undefined || told.has(after) || isClosed;
    while (lines.length > 0 && isTold(lines[0])) say(lines.shift().line);
    if (lines.length === 0 && (end.byItself || isClosed)) process.stdout.write('', () => process.exit(end.code));
  };
  goOn();
  createInterface({ input: process.stdin })
    .on('line', (text) => {
      const line = JSON.parse(text);
      const { id, method, params } = line;
      if (id !== undefined && method !== undefined) {
        const result = answers[`${method} ${params?.threadId}`] ?? answers[method];
        say(result === undefined ? { id, error: { code: -32601, message: `${method} was not recorded` } } : { id, result });
      }
      told.add(keyOf(line));
      goOn();
    })
    .on('close', () => {
      isClosed = true;
      goOn();
    });
}

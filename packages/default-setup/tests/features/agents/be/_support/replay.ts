// What was recorded of an agent, said to the app once more by a program in its place (`tests/_support/player.mjs`): turn by
// turn, for the app to hear in it what is there.
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { expect, onTestFinished } from 'vitest';
import { onLog } from '@apackdev/sdk/events';
import type { AskedRequest } from '#features/agents/be/provider.ts';
import type { RequestAnswer } from '#features/agents/be/types.ts';
import { settingsOf } from '#generated/settings.ts';
import type { AgentId, JournalEntry } from '../../../../_support/agent-programs.ts';
import { keyOf, type Played } from '../../../../_support/player.mjs';
import { placeProgram } from '../../../../_support/programs.ts';
import { casesIn, recordedVersions, type RecordedCase } from '../../../../_support/recorded-agents.ts';
import type { HeardTurn } from './agents-at-work.ts';

export type Line = Record<string, unknown>;

/** What was recorded of an agent in one of its versions */
export interface Recording {
  agent: AgentId;
  version: string;
  folder: string;
  cases: RecordedCase[];
}

export const recordingsOf = (agent: AgentId): Recording[] =>
  recordedVersions(agent).map((folder) => ({ agent, version: basename(folder), folder, cases: casesIn(folder) }));

/** What went either way in each process of a case, in its order */
export const processesOf = ({ entries }: RecordedCase): JournalEntry[][] => [
  ...Map.groupBy(
    entries.filter(({ pid }) => pid !== undefined),
    ({ pid }) => pid,
  ).values(),
];

/** Has the agent be a program in `folder` that says this again */
export async function playing(agent: AgentId, folder: string, played: Played): Promise<void> {
  const program = join(folder, 'player.mjs');
  if (!existsSync(program)) placeProgram(new URL('../../../../_support/player.mjs', import.meta.url), program);
  await writeFile(join(folder, 'played.json'), JSON.stringify(played));
  settingsOf('agents').set({ path: ['agents', agent], value: { program } });
}

/** The lines it said, each after the last that it was told before. What it was told of `isTold` alone it is told again */
export function linesToSay(entries: JournalEntry[], isTold: (line: Line) => boolean): Played['lines'] {
  let after: string | undefined;
  return entries.flatMap(({ told, said }) => {
    if (told && isTold(told)) after = keyOf(told);
    return said ? [{ after, line: said }] : [];
  });
}

/** What the app heard of a turn, beside its words */
export const heardIn = async (heard: HeardTurn) => ({
  outcome: (await heard.ended).outcome,
  ref: heard.ref,
  tools: Object.fromEntries([...heard.tools].map(([id, { status }]) => [id, status])),
  late: heard.late,
});

/** Has nothing be logged as a line that could not be read, or was not answered */
export function hearsAllItReads(): string[] {
  const problems: string[] = [];
  onTestFinished(onLog(({ level, message, meta }) => void (level === 'warn' && problems.push(`${message}: ${JSON.stringify(meta)}`))));
  return problems;
}

/** Has these words be all that was heard, or be in it where one was too long to be kept as a whole */
export function expectWords(heard: string, words: string[]): void {
  const kept = words.map((each) => each.replace(/… \(\d+ characters\)$/, ''));
  if (kept.every((each, index) => each === words[index])) expect(heard).toBe(words.join('\n\n'));
  else for (const each of kept) expect(heard).toContain(each);
}

/** Answers what is asked as `recorded` says that it was answered, for as long as the turn goes on. What was not, is not */
export async function answerAsRecorded(
  heard: HeardTurn,
  recorded: (id: string, request: AskedRequest) => RequestAnswer | undefined,
): Promise<void> {
  for (;;) {
    const asked = await heard.asks().catch(() => undefined);
    if (!asked) return;
    const answer = recorded(asked.id, asked.request);
    if (answer) heard.running.answer(asked.id, answer);
  }
}

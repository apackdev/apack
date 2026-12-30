// Every turn that was recorded of Codex, said to the app once more: it has to hear in it what is there.
import { describe, expect, it } from 'vitest';
import { codexAgent } from '#features/agents/be/providers/codex/index.ts';
import { settingsOf } from '#features/agents/be/settings-schema.ts';
import type { JournalEntry } from '../../../../_support/agent-programs.ts';
import type { Played } from '../../../../_support/player.mjs';
import { agentsAtWork, listener, PLAIN_TURN } from '../_support/agents-at-work.ts';
import {
  answerAsRecorded,
  expectWords,
  heardIn,
  hearsAllItReads,
  linesToSay,
  playing,
  processesOf,
  recordingsOf,
  type Line,
} from '../_support/replay.ts';

interface Item {
  id: string;
  type: string;
  text?: string;
  summary?: string[];
  status?: string;
  exitCode?: number | null;
}

type Counts = Record<'totalTokens' | 'inputTokens' | 'cachedInputTokens' | 'outputTokens' | 'reasoningOutputTokens', number>;

/** What is said of a thread and its turns, as far as it is looked for here */
interface Params {
  threadId?: string;
  turn?: { id: string; status: string };
  item?: Item;
  /** What its model used in all, and for its last answer */
  tokenUsage?: { total: Counts; last: Counts };
  collaborationMode?: { mode: string };
}
const paramsOf = (line: Line) => (line.params ?? {}) as Params;
const isAnswer = ({ id, method }: Line) => id !== undefined && method === undefined;

type Decided = { decision?: string };

/** A turn as it was recorded. The app server does several one after the other, and is the same program for all of a case */
interface RecordedTurn {
  threadId: string;
  /** What it was asked for: to shorten the session, to make a plan, or anything else */
  kind: 'compact' | 'plan' | 'default';
  /** What was said of its own thread until it was over */
  said: Line[];
  /** What the app answered, by what it was asked */
  answers: Map<string, Decided>;
  /** What was said of all threads in that time */
  played: Played;
}

function turnsIn(entries: JournalEntry[]): RecordedTurn[] {
  const results = new Map(entries.flatMap(({ said }) => (said && isAnswer(said) ? [[said.id, said.result] as const] : [])));
  /** How each thread was opened, whichever way */
  const opened = new Map<string, unknown>();
  /** What it was not asked in every case: that nothing is set, and that it stops */
  const others: Played['answers'] = { 'config/read': { config: {}, layers: [] }, 'turn/interrupt': {} };
  for (const { told } of entries) {
    const result = (told && results.get(told.id)) as { thread?: { id: string } } | undefined;
    if (!told || !result) continue;
    if (told.method === 'initialize' || told.method === 'config/read') others[told.method] = result;
    else if (told.method === 'thread/read') others[`thread/read ${paramsOf(told).threadId}`] = result;
    else if (result.thread) opened.set(result.thread.id, result);
  }

  return entries.flatMap(({ told }, index) => {
    const compacts = told?.method === 'thread/compact/start';
    if (!told || !(compacts || told.method === 'turn/start')) return [];
    const { threadId = '', collaborationMode } = paramsOf(told);
    const rest = entries.slice(index).filter(({ said }) => !said || !isAnswer(said));
    const isIts = (said: Line | undefined): said is Line => said !== undefined && paramsOf(said).threadId === threadId;
    const { id } = paramsOf(rest.find(({ said }) => isIts(said) && said.method === 'turn/started')!.said!).turn!;
    const isOver = ({ said }: JournalEntry) => isIts(said) && said.method === 'turn/completed' && paramsOf(said).turn!.id === id;
    const during = rest.slice(0, rest.findIndex(isOver) + 1);
    const questions = new Set<unknown>(during.flatMap(({ said }) => said?.id ?? []));
    const isOfIt = (line: Line) => line === told || (isAnswer(line) && questions.has(line.id));
    const thread = opened.get(threadId);
    return [
      {
        threadId,
        kind: compacts ? 'compact' : collaborationMode?.mode === 'plan' ? 'plan' : 'default',
        said: during.flatMap(({ said }) => (isIts(said) ? [said] : [])),
        answers: new Map(
          during.flatMap(({ told: line }) => (line && isAnswer(line) ? [[String(line.id), line.result as Decided] as const] : [])),
        ),
        played: {
          lines: linesToSay(during, isOfIt),
          answers: { ...others, 'thread/start': thread, 'thread/resume': thread, [told.method as string]: results.get(told.id) },
          end: { code: 0, byItself: false },
        },
      },
    ];
  });
}

const OUTCOMES: Record<string, string> = { completed: 'done', interrupted: 'stopped', failed: 'failed' };
const TOOLS = ['commandExecution', 'fileChange', 'mcpToolCall'];

/** What is in its lines for the app to hear */
function inLines(said: Line[]) {
  const items = said.flatMap((line) => (line.method === 'item/completed' ? [paramsOf(line).item!] : []));
  const counts = said.flatMap((line) => paramsOf(line).tokenUsage ?? []);
  // It says them again where no answer came since
  const used = counts.filter(({ total }, index) => total.totalTokens !== counts[index - 1]?.total.totalTokens).map(({ last }) => last);
  const sumOf = (name: keyof Counts) => used.reduce((sum, each) => sum + each[name], 0);
  const [cacheRead, reasoning] = [sumOf('cachedInputTokens'), sumOf('reasoningOutputTokens')];
  const statusOf = ({ status, exitCode }: Item) =>
    status === 'declined' ? 'denied' : status === 'completed' && !exitCode ? 'ok' : 'error';
  return {
    outcome: OUTCOMES[paramsOf(said.at(-1)!).turn!.status],
    plan: items.findLast(({ type }) => type === 'plan')?.text?.trim(),
    texts: items.flatMap(({ type, text }) => (type === 'agentMessage' && text ? [text] : [])),
    thoughts: items.flatMap(({ summary = [] }) => summary),
    tools: Object.fromEntries(items.filter(({ type }) => TOOLS.includes(type)).map((item) => [item.id, statusOf(item)])),
    ...(used.length > 0 && {
      tokens: { input: sumOf('inputTokens') - cacheRead, output: sumOf('outputTokens'), cacheRead, ...(reasoning > 0 && { reasoning }) },
    }),
  };
}

const work = agentsAtWork();

describe.each(recordingsOf('codex'))('Codex $version', ({ cases }) => {
  const talks = cases.flatMap((each) => {
    const turns = processesOf(each).flatMap(turnsIn);
    return turns.length > 0 ? [[each.name, turns] as const] : [];
  });

  it.each(talks)('%s', async (_, turns) => {
    const problems = hearsAllItReads();
    for (const { threadId: ref, kind, said, answers, played } of turns) {
      await playing('codex', work.folder, played);
      const { outcome, plan, texts, thoughts, tools, tokens } = inLines(said);
      const { heard: hearing, sink } = listener();
      const settings = () => settingsOf(codexAgent.settings);
      const turn = { ...PLAIN_TURN, cwd: work.folder, text: 'a question', plan: kind === 'plan', settings };
      const running = await (kind === 'compact' ? codexAgent.compact({ ...turn, ref }, sink) : codexAgent.start(turn, sink));
      const heard = Object.assign(hearing, { running });
      await answerAsRecorded(heard, (id, request) => {
        // What the user says to a plan is told in a turn of its own
        if (request.kind === 'plan') {
          expect(request.plan).toBe(plan);
          running.stop();
          return undefined;
        }
        const answer = answers.get(id);
        if (!answer) return undefined;
        if (request.kind === 'permission') return { kind: 'permission', choice: answer.decision! };
        return request.kind === 'question' ? { kind: 'question', answers: {} } : { kind: 'input', values: {} };
      });

      const isAskedAbout = kind === 'plan' && plan !== undefined && outcome === 'done';
      expect(await heardIn(heard)).toEqual({ outcome: isAskedAbout ? 'stopped' : outcome, ref, tools, late: [] });
      expect(heard.usage.tokens).toEqual(tokens);
      expectWords(heard.text, texts);
      expectWords(heard.thinking, thoughts);
      codexAgent.close!();
    }
    expect(problems).toEqual([]);
  });
});

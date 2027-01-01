// What the stand-in for a model does next: the script in the message that its program was sent (`fake-agents/script.mjs`),
// acted out from where it is. It remembers nothing of a conversation, as no model does. A program sends all of it each time,
// and how far the script is stands in that: each tool is called by a name that says for which step.
import * as fs from 'node:fs';
import type { TurnImage } from '#features/agents/be/provider.ts';
import { fileIn, knownOf, scriptIn, sightOf, stepsIn } from '../fake-agents/script.mjs';

/** Something in the conversation that a program sends, but for what the model said and what the program says by itself */
export type Said =
  | { by: 'user'; text: string; images: TurnImage[] }
  | { by: 'model'; call: Call }
  | { by: 'tool'; answers: string; text: string; failed: boolean };

/** A tool that the model called */
export interface Call {
  /** Says for which step it was (`stepOf`) */
  id: string;
  tool: string;
}

/** What a program sends as it asks for the next thing to be said */
export interface Conversation {
  said: Said[];
  /** What its program told it, and whoever set that up */
  instructions: string;
  /** Whether there is a tool that it may use. A program asks for a line about a conversation without any */
  hasTools: boolean;
  /** Whether it is to sum all of it up */
  sumsUp: boolean;
  /** What its program put beside the last message: what a project has to say to it, a file that the message names, a skill */
  beside: string;
  /** The folder that its program works in */
  cwd: string;
}

export type Act =
  | { says: string }
  | { thinks: string }
  /** Says nothing until the spec has it go on */
  | { waits: string }
  /** Has its program use a tool, and says no more until it is told what came of that */
  | { uses: string; input: Record<string, unknown> | string; id: string }
  /** Gives this in the place of an answer: a status, or nothing at all */
  | { refuses: number | undefined; why: string }
  /** Says no more, though more is in the script */
  | { ends: true };

type Unnamed<Of> = Of extends { id: string } ? Omit<Of, 'id'> : Of;

/** A step that takes a tool: what is done of it once `before` was. It is over where no tool is among that */
export type Tooled = (step: { words: string; before: Call[]; answers: Array<{ text: string; failed: boolean }> }) => Array<Unnamed<Act>>;

/** How a kind of program is had to do what a script says, by the verbs that take a tool */
export type Tools = Readonly<Record<string, Tooled>>;

/** A step that is over once the tools it takes have answered */
export const once =
  (uses: (words: string) => Array<Unnamed<Act>>): Tooled =>
  ({ words, before }) =>
    before.length > 0 ? [] : uses(words);

/** What it does before its program is to do something */
export interface Round {
  acts: Act[];
  /** The conversation is about to be too long, which has its program shorten it */
  isFull: boolean;
}

export interface Playing {
  tools: Tools;
  /** What it does about whatever is no script, where it is not to say what it heard */
  answer: Extract<Act, { says: string } | { why: string }> | undefined;
  /** Whether it has refused to answer this before. From now on it has */
  hasRefused(what: string): boolean;
  /** Which of its conversations begins so. An agent that a program starts has one of its own */
  numberOf(beginning: string): number;
}

const only = (...acts: Act[]): Round => ({ acts, isFull: false });

export function playNext(at: Conversation, playing: Playing): Round {
  const from = at.said.findLastIndex((each) => scriptOf(each) !== undefined);
  const steps = from < 0 ? [] : stepsIn(scriptOf(at.said[from])!);
  const since = at.said.slice(from + 1);
  const calls = since.flatMap((each) => (each.by === 'model' ? [each.call] : []));
  const reached = Math.max(0, ...calls.map(stepOf));
  if (at.sumsUp) return sumUp(at, steps, reached);

  const last = at.said.findLast((each) => each.by === 'user')?.text ?? '';
  const heard = only(playing.answer ?? { says: `I heard: ${last.trim().split('\n').at(-1)}` });
  if (steps.length === 0 || !at.hasTools) return heard;
  if (!since.some(({ by }) => by === 'user')) return playFrom(reached, { steps, calls, at, playing });
  // Words of the user's that are no script are the word to do what was planned
  const plan = steps.findLastIndex(({ verb }) => verb === 'plan');
  return plan < 0 ? heard : playFrom(Math.max(reached, plan + 1), { steps, calls, at, playing });
}

/** The script in something that was said: in a message, or in the no that a plan is given, which says what to do instead */
const scriptOf = (said: Said) => (said.by === 'user' || (said.by === 'tool' && said.failed) ? scriptIn(said.text) : undefined);

/** What a tool is called by says for which step it was, and is said of no other in all that a model has a program do */
const CALLED = /_step(\d+)_/;
/** The step that a tool was called for */
const stepOf = ({ id }: Call) => Number(CALLED.exec(id)?.[1] ?? 0);

interface Under {
  steps: ReturnType<typeof stepsIn>;
  calls: Call[];
  at: Conversation;
  playing: Playing;
}

function playFrom(first: number, { steps, calls, at, playing }: Under): Round {
  const acts: Act[] = [];
  for (const [index, { verb, words }] of [...steps.entries()].slice(first)) {
    const isFirst = acts.length === 0;
    const refuses = (status: number | undefined, why: string) => {
      if (!isFirst) throw new Error(`A model can refuse only what it has not begun to answer: \`${verb}\` comes first or after a tool`);
      acts.push({ refuses: status, why });
      return only(...acts);
    };
    switch (verb) {
      case 'say':
        acts.push({ says: words });
        break;
      case 'think':
        acts.push({ thinks: words });
        break;
      case 'wait':
        acts.push({ waits: words });
        break;
      case 'recall':
        acts.push({ says: `I was told: ${toldIn(at.said).join(' | ')}` });
        break;
      case 'look':
        acts.push({ says: seenIn(at) });
        break;
      case 'rules':
        acts.push({ says: knownOf(words, `${at.instructions}\n${at.beside}`, textsIn(at.said)) });
        break;
      case 'shorten':
        // Its program was to have done that by now
        break;
      case 'hear':
        if (!at.beside.includes(NEWS)) return only(...acts);
        // It has said what comes before that
        acts.length = 0;
        break;
      case 'fail':
        return refuses(400, words);
      case 'again':
        if (playing.hasRefused(`${index} of ${at.said.length}`)) break;
        return refuses(words === 'nothing' ? undefined : Number(words), 'Ask me again');
      default: {
        const done = useTools(verb, { index, words, calls, at, playing });
        acts.push(...done);
        if (done.some((act) => 'uses' in act)) return { acts, isFull: steps[index + 1]?.verb === 'shorten' };
        if (done.some((act) => 'ends' in act)) return only(...acts);
      }
    }
  }
  return only(...acts);
}

function useTools(
  verb: string,
  {
    index,
    words,
    calls,
    at,
    playing: { tools, numberOf },
  }: { index: number; words: string; calls: Call[]; at: Conversation; playing: Playing },
): Act[] {
  const tooled = tools[verb];
  if (!tooled) throw new Error(`No program can be had to \`${verb}\` by its model`);
  const before = calls.filter((call) => stepOf(call) === index);
  const answers = before.flatMap(({ id }) => at.said.filter((each) => each.by === 'tool').filter((each) => each.answers === id));
  const conversation = numberOf(at.said.find((each) => each.by === 'user')!.text);
  return tooled({ words, before, answers }).map((act, nth) =>
    'uses' in act ? { ...act, id: `call_${conversation}_step${index}_${at.said.length}_${nth}` } : act,
  );
}

/** How Claude Code begins to tell its model what came of something that went on in the background */
const NEWS = '<task-notification>';

/** What a conversation is summed up as, by which it is known where it goes on from that */
export const SUMMARY = /A summary of \d+ messages/;

/** Sums a conversation up by how many messages it had, and what is still to be done where that is in the middle of a script */
function sumUp({ said }: Conversation, steps: Under['steps'], reached: number): Round {
  const next = steps.findIndex(({ verb }, index) => verb === 'shorten' && index > reached);
  const summary = `A summary of ${said.filter(({ by }) => by === 'user').length} messages`;
  if (next < 0) return only({ says: summary });
  const left = steps.slice(next + 1).map(({ verb, words }) => `${verb} ${words}`.trim());
  return only({ waits: 'shorten' }, { says: [summary, left.join(' then ')].filter(Boolean).join('\n') });
}

const textsIn = (said: Said[]): string[] => said.flatMap((each) => (each.by === 'user' ? [each.text] : []));

/** The messages of the user's, those from before the last summary as that */
function toldIn(said: Said[]): string[] {
  const texts = textsIn(said);
  const told = texts.slice(
    Math.max(
      0,
      texts.findLastIndex((text) => SUMMARY.test(text)),
    ),
  );
  return told.map((text) => SUMMARY.exec(text)?.[0] ?? scriptIn(text) ?? text.trim().split('\n').at(-1)!);
}

/** The images of the last message, and the files it names after an `@` whose words came along: its program has read them */
function seenIn({ said, beside, cwd }: Conversation): string {
  const { text, images } = said.findLast((each) => each.by === 'user')!;
  const named = [...text.matchAll(/(?:^|\s)@(\S+)/g)].map(([, file]) => file);
  const hasCome = (name: string) => {
    const { file } = fileIn(name, cwd);
    return fs.existsSync(file) && beside.includes(fs.readFileSync(file, 'utf8').trim());
  };
  return sightOf(images, named.filter(hasCome));
}

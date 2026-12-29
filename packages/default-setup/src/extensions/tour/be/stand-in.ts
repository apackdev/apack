// Who answers in place of an agent while somebody is shown around. A stand-in has the agent's name and settings, and a part
// for each thing the tour asks of it, which it plays at an agent's pace: it says what it does, changes the made-up project
// as it said, and asks what an agent would. It starts no program and has nobody's sign-in.
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { setTimeout as after } from 'node:timers/promises';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import type { AgentProvider, AskedRequest, OneOff, RunningTurn, ToolUse, TurnInput, TurnSink } from '#features/agents/be/provider.ts';
import type { RequestAnswer } from '#features/agents/be/types.ts';
import { MOON, PLAN, REQUEST } from '../story.ts';
import { MOON_CHANGE, projectIsThere, SEARCH_CHANGE, SEARCH_TEST_CHANGE, type Change } from './project.ts';

/** Between two words of a reply, as an agent's come */
const WORD_MS = 35;
/** What a tool takes when a part doesn't say */
const TOOL_MS = 700;
/** Until it has a short answer */
const ANSWER_MS = 1_500;

const PLAN_TEXT = `# ${PLAN}

\`search\` compares the letters as they are, and *á* is not *a*.

1. Compare both sides without accents and capitals, in \`src/search.ts\`
2. Add a test that types \`malaga\`

| Typed | Finds now | Finds then |
| --- | --- | --- |
| \`malaga\` | nothing | Málaga |
| \`BREST\` | nothing | Brest |
`;

/** Lets that many milliseconds go by, and throws as soon as `signal` stops it */
type Pause = (ms: number, signal?: AbortSignal) => Promise<unknown>;

/** What stands in for `agent`, in a tour */
export function standInFor(agent: AgentProvider, pause: Pause = (ms, signal) => after(ms, undefined, { signal })): AgentProvider {
  const { id, name, program, settings, bypass, towardsGoal, config } = agent;
  return {
    id,
    name,
    program,
    settings,
    bypass,
    towardsGoal,
    start: (turn, sink) => perform((stage) => partFor(turn)(stage, name), { turn, sink, pause }),
    compact: (session, sink) =>
      perform(({ say }) => say('A stand-in has nothing to shorten.'), {
        turn: { ...session, text: '', images: [], plan: false },
        sink,
        pause,
      }),
    // Whoever asks is then told the conversation again, which a stand-in doesn't read
    fork: async () => undefined,
    rollBack: async () => undefined,
    sessions: {
      list: async () => [],
      read: async () => undefined,
      rename: async () => {},
      nameOf: (ref) => ref,
      commandFor: () => 'echo "Only the agent itself can go on in a terminal. This was a stand-in."',
    },
    commands: {},
    config: { folders: config.folders, read: async () => undefined, write: async () => {} },
    async ask(question) {
      await pause(ANSWER_MS, question.signal);
      return answerTo(question, name);
    },
    account: async () => undefined,
  };
}

/** What a part is played with. Each thing takes as long as it would look, and none is done once the turn is to stop */
interface Stage {
  /** Whether nothing may be changed before a plan is approved */
  readonly plans: boolean;
  /** Says a paragraph, word by word */
  say(text: string): Promise<void>;
  think(text: string): Promise<void>;
  /** Uses a tool, which is shown while it is at `work` */
  use(tool: ShownTool, work?: () => Promise<unknown>): Promise<void>;
  /** Changes a file of the project */
  edit(change: Change): Promise<void>;
  /** Asks the person, and waits for what they answer */
  ask<Kind extends AskedRequest['kind']>(request: AskedRequest & { kind: Kind }): Promise<RequestAnswer & { kind: Kind }>;
}
type ShownTool = Pick<ToolUse, 'tool' | 'kind' | 'summary' | 'outputSummary'> & { ms?: number; output?: string };

type Part = (stage: Stage, name: string) => Promise<void>;

/** The parts, each by what the agent is then told. The plan is what a thread is told that was started to carry it out */
const PARTS: readonly [told: string, part: Part][] = [
  [PLAN, carryOutPlan],
  [REQUEST, fixSearch],
  [MOON.request, showMoon],
];

const partFor = ({ text }: TurnInput): Part => PARTS.find(([told]) => text.includes(told))?.[1] ?? sayWhoItIs;

/** Asked to make the search find a name without its accents */
async function fixSearch(stage: Stage): Promise<void> {
  await stage.think('Find out how the search compares names.');
  await stage.use({ tool: 'Grep', kind: 'search', summary: 'search( in src', outputSummary: '2 files' });
  await stage.use({ tool: 'Read', kind: 'read', summary: 'src/search.ts', outputSummary: '6 lines' });
  await stage.use({ tool: 'Read', kind: 'read', summary: 'src/search.test.ts', outputSummary: '10 lines' });
  await stage.say('Found it. The search compares names letter by letter, so `malaga` never matches `Málaga`.');
  if (stage.plans) {
    while ((await stage.ask({ kind: 'plan', plan: PLAN_TEXT })).decision !== 'approve')
      await stage.say("I'm a stand-in, so this is the only plan I have. In your own apack, the agent would change it as you asked.");
  }
  await carryOutPlan(stage);
}

async function carryOutPlan({ say, use, edit }: Stage): Promise<void> {
  await say("I'll change the search first, then add the test.");
  await edit(SEARCH_CHANGE);
  await edit(SEARCH_TEST_CHANGE);
  await use({ tool: 'Bash', kind: 'run', summary: 'npm test', outputSummary: '3 passed', output: 'Tests  3 passed (3)', ms: 2_200 });
  await say('Done. `malaga` finds **Málaga** now, and so does `MALAGA`. All three tests pass.');
}

/** Asked for the moon, which it can't show before it knows whose day is meant */
async function showMoon({ think, use, say, ask, edit }: Stage): Promise<void> {
  await think('Find out what is there of the moon already.');
  await use({ tool: 'Read', kind: 'read', summary: 'src/moon.ts', outputSummary: '5 lines' });
  await say('How much of it is lit is worked out already. A day begins at another hour elsewhere, so I need to know which one you mean.');
  const question = 'Whose clock should a day go by?';
  const options = [
    { id: 'station', label: MOON.answer, description: 'Right for whoever stands at the harbour' },
    { id: 'reader', label: "The reader's", description: 'The same day as on their own calendar' },
  ];
  const { answers } = await ask({ kind: 'question', questions: [{ id: 'clock', question, options }] });
  const chosen = options.find(({ id }) => answers.clock?.selected.includes(id));
  await say(chosen ? `${chosen.label} clock, then.` : 'Thanks, then I know.');
  await edit(MOON_CHANGE);
  await say('Done. `moonlightOn` in `src/moon.ts` says how much of the moon is lit on a day, by the clock you give it.');
}

/** Told anything else, by somebody who looks around on their own */
async function sayWhoItIs({ say }: Stage, name: string): Promise<void> {
  await say(
    `I'm only standing in for ${name} here, so I can't help with that. In your own apack, ${name} answers you, and works in the folder you choose.`,
  );
}

interface Performance {
  turn: TurnInput;
  /** Who is told of it, as of an agent's turn */
  sink: TurnSink;
  pause: Pause;
}

/** Has a part played */
async function perform(part: (stage: Stage) => Promise<void>, performance: Performance): Promise<RunningTurn> {
  await projectIsThere();
  const { turn, sink } = performance;
  const stopping = new AbortController();
  const answers = new Map<string, (answer: RequestAnswer) => void>();
  sink.session({ ref: turn.ref ?? randomUUID() });
  sink.turn(randomUUID());
  part(createStage(performance, answers, stopping.signal)).then(
    () => {
      sink.usage({ tokens: { input: 2_140, output: 612 }, window: { tokens: 18_400, max: 200_000, percentage: 9 } });
      sink.ended({ outcome: 'done' });
    },
    (error: unknown) => sink.ended(stopping.signal.aborted ? { outcome: 'stopped' } : { outcome: 'failed', error: errorMessage(error) }),
  );
  return { answer: (id, answer) => answers.get(id)?.(answer), stop: () => stopping.abort() };
}

/** What a part is played with until `signal` stops it. Who waits for the answer to what was asked is put into `answers`, by its id */
function createStage(
  { turn: { cwd, plan }, sink, pause }: Performance,
  answers: Map<string, (answer: RequestAnswer) => void>,
  signal: AbortSignal,
): Stage {
  let count = 0;
  const nextId = () => String(++count);
  const speak = (hear: TurnSink['text']) => async (text: string) => {
    const paragraph = nextId();
    for (const word of text.split(/(?<=\s)/)) {
      hear(word, paragraph);
      await pause(WORD_MS, signal);
    }
  };

  const use: Stage['use'] = async ({ ms = TOOL_MS, output, outputSummary, ...tool }, work) => {
    const id = nextId();
    sink.tool(id, { ...tool, status: 'running' });
    await pause(ms, signal);
    await work?.();
    sink.tool(id, { status: 'ok', durationMs: ms, outputSummary, ...(output !== undefined && { details: { output } }) });
  };

  return {
    plans: plan,
    say: speak((delta, part) => sink.text(delta, part)),
    think: speak((delta, part) => sink.thinking(delta, part)),
    use,
    edit: ({ file, from, to }) =>
      use({ tool: 'Edit', kind: 'edit', summary: file, outputSummary: 'Changed' }, async () => {
        const at = path.join(cwd, file);
        const text = await fs.readFile(at, 'utf8');
        // One that the person changed since stays theirs
        if (!text.includes(from)) return;
        await fs.writeFile(
          at,
          text.replace(from, () => to),
        );
        sink.changed([at]);
      }),
    ask: (request) => {
      const id = nextId();
      const answered = Promise.withResolvers<RequestAnswer>();
      answers.set(id, answered.resolve);
      signal.addEventListener('abort', () => answered.reject(signal.reason), { once: true });
      sink.request(id, request);
      // The runner takes no answer of another kind than what was asked
      return answered.promise as Promise<never>;
    },
  };
}

/** How the made-up threads stand, for the flow that asks */
const STANDS: Record<string, string> = {
  'Show the moon beside the tides': 'under way. The agent may have a question for you.',
  'Write the notes for version 0.4': 'waits for you to read the notes. The search is still to be added.',
  'Print a month of tides on one page': 'not started. It is about a day of work.',
};

/** What it answers outside a thread: how the threads stand that it is told of, what was changed for a commit, or who it is */
function answerTo({ text }: OneOff, name: string): string {
  if (text.includes('git commit message')) return 'fix(search): find a station however its name is typed';
  const threads = [...text.matchAll(/^# (.+)$/gm)].map(([, topic]) => topic);
  if (threads.length > 0) return threads.map((topic) => `- **${topic}**: ${STANDS[topic] ?? 'done, and yours to look at.'}`).join('\n');
  return `(${name} would answer this. A stand-in takes its place in the tour.)`;
}

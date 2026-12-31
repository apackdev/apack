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
import { MOON, PAGE, SEARCH, ZONES } from '../story.ts';
import { MOON_CHANGE, projectIsThere, SEARCH_CHANGE, SEARCH_TEST_CHANGE, WRONG_CHANGE, type Change } from './project.ts';

/** Between two words of a reply, as an agent's come */
const WORD_MS = 35;
/** What a tool takes when a part doesn't say */
const TOOL_MS = 900;
/** Until it has a short answer */
const ANSWER_MS = 1_500;

/** Lets that many milliseconds go by, and throws as soon as `signal` stops it */
type Pause = (ms: number, signal?: AbortSignal) => Promise<unknown>;

/** What stands in for `agent`, in a tour */
export function standInFor(agent: AgentProvider, pause: Pause = (ms, signal) => after(ms, undefined, { signal })): AgentProvider {
  const { id, name, program, settings, atOnce, modes, towardsGoal, doesWithout, config } = agent;
  return {
    id,
    name,
    program,
    settings,
    atOnce,
    modes,
    towardsGoal,
    // It goes by nothing there
    namedIn: async () => [],
    doesWithout,
    start: (turn, sink) => perform((stage) => partFor(turn)(stage, name), { agent: id, turn, sink, pause }),
    compact: (session, sink) =>
      perform(({ say }) => say('A stand-in has nothing to shorten.'), {
        agent: id,
        turn: { ...session, text: '', composed: false, images: [], files: [] },
        sink,
        pause,
      }),
    // Whoever asks is then told the conversation again, which a stand-in doesn't read
    fork: async () => undefined,
    sessions: {
      list: async () => [],
      read: async () => undefined,
      rename: async () => {},
      nameOf: (ref) => ref,
      commandFor: () => 'echo "Only the agent itself can go on in a terminal. This was a stand-in."',
    },
    skillsIn: async () => ({ skills: [] }),
    modelsIn: async () => ({ models: [] }),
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
  /** Says a paragraph, word by word */
  say(text: string): Promise<void>;
  /** Reads a file of the project */
  read(file: string): Promise<void>;
  /** Looks for words in the project, which are nowhere in it */
  lookFor(words: string): Promise<void>;
  /** Changes a file of the project. One that isn't as it was stays as it is */
  edit(change: Change): Promise<void>;
  /** Runs the tests of the project, so many of which pass */
  test(passed: number, how?: { zone?: string; ms?: number }): Promise<void>;
  /** Asks the person, and waits for what they answer */
  ask<Kind extends AskedRequest['kind']>(request: AskedRequest & { kind: Kind }): Promise<RequestAnswer & { kind: Kind }>;
}

type Part = (stage: Stage, name: string) => Promise<void>;

/** The parts, each by what the agent is then told */
const PARTS: readonly [told: string, part: Part][] = [
  [MOON.request, showMoon],
  [SEARCH.request, renameTown],
  [SEARCH.instead, ignoreAccents],
  [ZONES.request, testElsewhere],
];

const partFor = ({ text }: TurnInput): Part => PARTS.find(([told]) => text.includes(told))?.[1] ?? sayWhoItIs;

/** Asked to have the search find the town, it takes the short way, which is the wrong one */
async function renameTown({ read, say, edit, test }: Stage): Promise<void> {
  await read('src/search.ts');
  await read('src/stations.ts');
  await say("`malaga` never matches `Málaga`, so I'll write the town the way people type it.");
  await edit(WRONG_CHANGE);
  await test(2);
  await say('Done. The station is called `Malaga` now, so `malaga` finds it.');
}

/** Told what is to be done instead, whether or not what was done has been undone */
async function ignoreAccents({ read, say, edit, test }: Stage): Promise<void> {
  await say(SEARCH.begins);
  await read('src/search.ts');
  await edit({ ...WRONG_CHANGE, from: WRONG_CHANGE.to, to: WRONG_CHANGE.from });
  await edit(SEARCH_CHANGE);
  await edit(SEARCH_TEST_CHANGE);
  await test(3);
  await say('Done. `malaga` finds **Málaga** now, and so does `MALAGA`. I added a test for it, and all three pass.');
}

/** Asked for the moon, which it can't show before it knows whose day is meant */
async function showMoon({ read, lookFor, say, ask, edit, test }: Stage): Promise<void> {
  await read('src/moon.ts');
  await read('src/tides.ts');
  await lookFor('timeZone');
  await say('How much of it is lit is worked out already. But a day begins at another hour elsewhere.');
  const question = 'Whose clock should a day go by?';
  const options = [
    { id: 'station', label: MOON.answer, description: 'Right for whoever stands at the harbour' },
    { id: 'reader', label: "The reader's", description: 'The same day as on their own calendar' },
  ];
  const { answers } = await ask({ kind: 'question', questions: [{ id: 'clock', question, options }] });
  const chosen = options.find(({ id }) => answers.clock?.selected.includes(id));
  await say(chosen ? `${chosen.label} clock, then.` : 'Thanks, then I know.');
  await read('README.md');
  await edit(MOON_CHANGE);
  await test(2);
  await say('Done. `moonlightOn` in `src/moon.ts` says how much of the moon is lit on a day, by the clock you give it.');
}

/** Asked for what takes a while, and nobody has to watch */
async function testElsewhere({ say, test }: Stage): Promise<void> {
  await say("I'll run them as if this computer stood elsewhere.");
  for (const zone of ELSEWHERE) await test(2, { zone, ms: 3_000 });
  const rows = ELSEWHERE.map((zone) => `| ${zone.replace(/.*\//, '').replace('_', ' ')} | 2 passed |`).join('\n');
  await say(`They pass in all four, so version 0.4 can go out.\n\n| Time zone | Tests |\n| --- | --- |\n${rows}`);
}
const ELSEWHERE = ['America/New_York', 'Asia/Kolkata', 'Asia/Tokyo', 'Pacific/Auckland'];

/** Told anything else, by somebody who looks around on their own */
async function sayWhoItIs({ say }: Stage, name: string): Promise<void> {
  await say(
    `I'm only standing in for ${name} here, so I can't help with that. In your own apack, ${name} answers you, and works in the folder you choose.`,
  );
}

interface Performance {
  /** Whose part it is, by its id */
  agent: string;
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
  return { answer: (id, answer) => answers.get(id)?.(answer), retune: async () => {}, stop: () => stopping.abort() };
}

type ShownTool = Pick<ToolUse, 'tool' | 'kind' | 'summary'>;
/** What came of a tool, and how long it took */
interface Shown {
  summary: string;
  output?: string;
  ms?: number;
}

/** What each agent calls the tools it uses, as they are shown in its replies */
type Tools = Record<'read' | 'lookFor' | 'edit' | 'run', (what: string) => ShownTool>;
const CLAUDE_TOOLS: Tools = {
  read: (file) => ({ tool: 'Read', kind: 'read', summary: file }),
  lookFor: (words) => ({ tool: 'Grep', kind: 'search', summary: words }),
  edit: (file) => ({ tool: 'Edit', kind: 'edit', summary: file }),
  run: (command) => ({ tool: 'Bash', kind: 'run', summary: command }),
};
const CODEX_TOOLS: Tools = {
  read: (file) => ({ tool: 'command', kind: 'read', summary: `cat ${file}` }),
  lookFor: (words) => ({ tool: 'command', kind: 'search', summary: `rg ${words}` }),
  edit: (file) => ({ tool: 'file_change', kind: 'edit', summary: `update: ${file}` }),
  run: (command) => ({ tool: 'command', kind: 'run', summary: command }),
};

/** What a part is played with until `signal` stops it. Who waits for the answer to what was asked is put into `answers`, by its id */
function createStage(
  { agent, turn: { cwd }, sink, pause }: Performance,
  answers: Map<string, (answer: RequestAnswer) => void>,
  signal: AbortSignal,
): Stage {
  let count = 0;
  const nextId = () => String(++count);
  const contentOf = (file: string) => fs.readFile(path.join(cwd, file), 'utf8');

  /** Uses a tool, which is shown while it is at `work` */
  async function use(tool: ShownTool, { ms = TOOL_MS, summary: outputSummary, output }: Shown, work?: () => Promise<unknown>) {
    const id = nextId();
    sink.tool(id, { ...tool, status: 'running' });
    await pause(ms, signal);
    await work?.();
    sink.tool(id, { status: 'ok', durationMs: ms, outputSummary, ...(output !== undefined && { details: { output } }) });
  }
  const tools = agent === 'codex' ? CODEX_TOOLS : CLAUDE_TOOLS;

  return {
    async say(text) {
      const paragraph = nextId();
      for (const word of text.split(/(?<=\s)/)) {
        sink.text(word, paragraph);
        await pause(WORD_MS, signal);
      }
    },
    async read(file) {
      const lines = (await contentOf(file)).trimEnd().split('\n').length;
      await use(tools.read(file), { summary: `${lines} lines` });
    },
    lookFor: (words) => use(tools.lookFor(words), { summary: 'No matches' }),
    async edit({ file, from, to }) {
      const text = await contentOf(file);
      if (!text.includes(from)) return;
      await use(tools.edit(file), { summary: 'Changed' }, async () => {
        const at = path.join(cwd, file);
        await fs.writeFile(
          at,
          text.replace(from, () => to),
        );
        sink.changed([at]);
      });
    },
    test: (passed, { zone, ms = 1_400 } = {}) =>
      use(tools.run(`${zone ? `TZ=${zone} ` : ''}npm test`), {
        summary: `${passed} passed`,
        output: `Tests  ${passed} passed (${passed})`,
        ms,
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

const TO_THE_PAGE = `**On the page, where a height is shown, and nowhere before.**

What is worked out stays in metres, as the harbour tables have it, so the two can still be compared.

1. One function that writes a height, in metres or in feet
2. A setting for which of the two
3. Round once, as it is written: a tenth of a foot is 3 cm, which is finer than the tables are
`;

/** What it answers outside a thread: what a page asks, or who it is */
const answerTo = ({ text }: OneOff, name: string): string =>
  text.includes(PAGE.holds) ? TO_THE_PAGE : `(${name} would answer this. A stand-in takes its place in the tour.)`;

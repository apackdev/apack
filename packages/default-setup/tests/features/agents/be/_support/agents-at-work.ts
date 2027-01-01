// The agents a spec talks to, each a process of its own, and what one says of a turn, kept to be looked at. They are the fakes,
// and in a recording the programs that are installed (`tests/_support/real-agents`).
import { realpathSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, expect, inject, vi, type TestContext } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import type {
  AgentProvider,
  AskedRequest,
  RunningTurn,
  RunsOn,
  ToolUse,
  TurnEnd,
  TurnInput,
  TurnSink,
  WantedByServer,
} from '#features/agents/be/provider.ts';
import { agentProviders } from '#features/agents/be/providers/index.ts';
import { settingsOf } from '#features/agents/be/settings-schema.ts';
import { endAllTurns } from '#features/agents/be/turn.ts';
import type { TurnDelay } from '#features/agents/be/types.ts';
import { settingsOf as featureSettingsOf } from '#generated/settings.ts';
import type { AgentId, AgentPrograms } from '../../../../_support/agent-programs.ts';
import { installFakeAgents, type FakeAgents } from '../../../../_support/fake-agents/install.ts';
import type { RealAgents } from '../../../../_support/real-agents/install.ts';
import { fictionIn } from '../../../../_support/recorded-agents.ts';

export interface AgentsAtWork {
  agents: AgentPrograms;
  /** The folder their turns run in. The one it is in is the test's as well */
  folder: string;
  /** The fakes, for what they alone can be had to do: a case that needs that is left out of a recording */
  needsFakes(): FakeAgents;
  /** The real ones, for a case of a recording alone */
  needsReal(): RealAgents;
}

/** Has both agents there in each test of the file, with sessions of their own */
export function agentsAtWork(): AgentsAtWork {
  const real = inject('agents.real');
  const work = {} as AgentsAtWork;
  /** What clears up after a test, by its id, for each that it has not been done for */
  const left = new Map<string, () => Promise<void>>();
  let context: TestContext;
  let fakes: FakeAgents;
  let recorded: RealAgents | undefined;
  work.needsFakes = () => (real ? context.skip('A real agent can not be had to do this') : fakes);
  work.needsReal = () => recorded ?? context.skip('This is asked of the real agents alone');

  afterEach(({ task }) => left.get(task.id)?.());
  // A test that waits for good is failed, and its `afterEach` never comes
  const clearRest = async () => {
    for (const clearUp of left.values()) await clearUp();
  };
  beforeEach(clearRest);
  afterAll(clearRest);

  beforeEach(async (each) => {
    context = each;
    const { task } = each;
    const stage = realpathSync(await mkdtemp(join(real?.stages ?? tmpdir(), 'agents-')));
    work.folder = join(stage, 'project');
    await mkdir(work.folder);
    for (const [variable, name] of [
      ['CLAUDE_CONFIG_DIR', 'claude-home'],
      ['CODEX_HOME', 'codex-home'],
    ]) {
      await mkdir(join(stage, name));
      vi.stubEnv(variable, join(stage, name));
    }
    // The app reads nothing of the home folder that somebody has, and tells no agent of it
    for (const variable of ['HOME', 'USERPROFILE']) vi.stubEnv(variable, join(stage, 'home'));
    if (real) {
      const { installRealAgents } = await import('../../../../_support/real-agents/install.ts');
      work.agents = recorded = await installRealAgents(stage, real);
    } else {
      await mkdir(join(stage, 'home'));
      work.agents = fakes = installFakeAgents(join(stage, 'agents'));
    }
    const { agents } = work;
    for (const { id } of agentProviders()) {
      featureSettingsOf('agents').set({ path: ['agents', id], value: { program: agents.paths[id as AgentId] } });
    }
    const played = recorded;
    left.set(task.id, async () => {
      left.delete(task.id);
      endAllTurns();
      for (const provider of agentProviders()) provider.close?.();
      try {
        // One that it waited for in vain may not end by itself
        if (task.result?.state === 'fail') endAll(agents);
        await allGone(agents);
        if (played) played.record(task.fullTestName);
        else if (task.result?.state !== 'fail') expect(fictionIn(agents.journal()), 'what no real agent says, or takes').toEqual([]);
      } finally {
        vi.unstubAllEnvs();
        played?.close();
        await rm(stage, { recursive: true, force: true });
      }
    });
  });
  return work;
}

const runningOf = (agents: AgentPrograms) => agents.journal().filter(({ agent, pid }) => agent && isAlive(pid));

/** Has every agent end that was started */
function endAll(agents: AgentPrograms): void {
  for (const { pid } of runningOf(agents)) process.kill(pid);
}

/** Waits for every agent that was started to have ended */
export async function allGone(agents: AgentPrograms): Promise<void> {
  await settles(() => {
    const running = runningOf(agents).map(({ agent, args }) => `${agent} ${args?.join(' ')}`);
    if (running.length > 0) throw new Error(`still running: ${running.join(', ')}`);
  });
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Has Claude Code start an agent of its own, which acts out `script` in the background */
export const agentThat = (script: string) => using('Agent', { description: 'A step', prompt: script, subagent_type: 'general-purpose' });
/** Has it leave a command running: `hold <name>` is over once the spec lets it be (`release`) */
export const leftRunning = (command: string) => using('Bash', { command, description: 'A command', run_in_background: true });
/** A step in which it uses a tool. A script in the input is not to be taken for steps of its own */
const using = (tool: string, input: object) => `use ${tool} ${JSON.stringify(input).replaceAll(' then ', '\\u0020then ')}`;

/** What an agent was told in lines or by its arguments, as one text to look for something in */
export function toldTo(agents: AgentPrograms): string {
  return agents
    .journal()
    .map(({ args, told }) => JSON.stringify(told ?? args))
    .join('\n');
}

/** A turn as the app hears it */
export interface HeardTurn {
  running: RunningTurn;
  /** Every session it said it is in, the last being the one it ended in */
  sessions: Array<{ ref: string; cwd?: string }>;
  /** The last of those */
  readonly ref: string;
  /** What it said to run on, the last word on each part of that */
  runsOn: RunsOn;
  /** Every time it said to be in another mode than it is set to, with whether that is for it can't be in that one, and why */
  modes: Array<{ mode: string; refused?: { why?: string } }>;
  /** How often it said that it plans no longer, though nobody answered here */
  leftPlanning: number;
  /** What it had its user know beside the reply */
  warnings: string[];
  /** Every time it said that it starts a new session in place of the one it was to go on with, with why */
  startedOver: Array<string | undefined>;
  /** What the agent calls the turn */
  turn: string;
  /** The reply, each part a paragraph, and in how many pieces it came */
  readonly text: string;
  pieces: number;
  readonly thinking: string;
  tools: Map<string, ToolUse>;
  /** Every state each tool was in, in order */
  states: string[];
  changed: string[];
  withdrawn: string[];
  /** What a server wanted of its user and was told no */
  unasked: WantedByServer[];
  /** Each time it said why nothing comes for now, and nothing where it went on */
  delays: Array<TurnDelay | undefined>;
  usage: Parameters<TurnSink['usage']>[0];
  /** What was said after it had said that it ended, which is nothing where it does as it should */
  late: string[];
  ended: Promise<TurnEnd>;
  /** The next thing it asks that was not taken here yet. Rejects when the turn ends without it */
  asks(): Promise<{ id: string; request: AskedRequest }>;
}

/** One whose settings the spec may change while it runs */
export interface TunableTurn extends HeardTurn {
  /** Changes them, which it goes by once it is told so (`retune`), or answered */
  set(change: Record<string, unknown>): void;
}

type TurnOver = Partial<Omit<TurnInput, 'settings'>> & { settings?: Record<string, unknown> };

/** One pixel, as an image that a program looks into has to be one */
export const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

/** What a session or a turn has where nothing is said of it */
export const PLAIN_SESSION = { trustsRepository: true, trustsChanges: true, addDirs: [], filesAlone: [], allowedTools: [] };
export const PLAIN_TURN = { ...PLAIN_SESSION, composed: false, images: [], files: [] };

/** What an agent is set to that is put in one of its modes, which is named by its id */
export const inMode = ({ modes }: AgentProvider, mode: string): Record<string, unknown> => modes.find(({ id }) => id === mode)!.settings;

/** A listener, and what it has heard */
export function listener(): { heard: Omit<HeardTurn, 'running'>; sink: TurnSink } {
  const text = new Map<string, string>();
  const thinking = new Map<string, string>();
  const requests: Array<{ id: string; request: AskedRequest }> = [];
  const { promise: ended, resolve } = Promise.withResolvers<TurnEnd>();
  let over = false;
  let asked = Promise.withResolvers<void>();
  const heard: Omit<HeardTurn, 'running'> = {
    sessions: [],
    get ref() {
      return heard.sessions.at(-1)?.ref ?? '';
    },
    runsOn: {},
    modes: [],
    leftPlanning: 0,
    warnings: [],
    startedOver: [],
    turn: '',
    get text() {
      return [...text.values()].join('\n\n');
    },
    pieces: 0,
    get thinking() {
      return [...thinking.values()].join('\n\n');
    },
    tools: new Map(),
    states: [],
    changed: [],
    withdrawn: [],
    unasked: [],
    delays: [],
    usage: {},
    late: [],
    ended,
    async asks() {
      while (requests.length === 0) {
        if (over) throw new Error('The turn ended and asked nothing more');
        await asked.promise;
      }
      return requests.shift()!;
    },
  };
  const onTime =
    <Args extends unknown[]>(what: string, take: (...args: Args) => void) =>
    (...args: Args) => {
      if (over) heard.late.push(what);
      take(...args);
    };
  const wake = () => {
    asked.resolve();
    asked = Promise.withResolvers();
  };
  return {
    heard,
    sink: {
      session: onTime('session', (session) => heard.sessions.push(session)),
      begins: onTime('begins', () => {}),
      runsOn: onTime('runsOn', (on) => Object.assign(heard.runsOn, on)),
      startsOver: onTime('startsOver', (why) => heard.startedOver.push(why)),
      mode: onTime('mode', (mode, refused) => heard.modes.push({ mode, ...(refused && { refused }) })),
      leavesPlanning: onTime('leavesPlanning', () => {
        heard.leftPlanning++;
      }),
      warns: onTime('warns', (text) => heard.warnings.push(text)),
      turn: onTime('turn', (ref) => {
        heard.turn = ref;
      }),
      text: onTime('text', (delta, part) => {
        heard.pieces++;
        text.set(part, (text.get(part) ?? '') + delta);
      }),
      thinking: onTime('thinking', (delta, part) => thinking.set(part, (thinking.get(part) ?? '') + delta)),
      tool: onTime('tool', (id, use) => {
        const before = heard.tools.get(id);
        heard.tools.set(id, { ...before!, ...use, details: { ...before?.details, ...use.details } });
        if (use.status) heard.states.push(use.status);
      }),
      changed: onTime('changed', (paths) => heard.changed.push(...paths)),
      request: onTime('request', (id, request) => {
        requests.push({ id, request });
        wake();
      }),
      withdrawn: onTime('withdrawn', (id) => heard.withdrawn.push(id)),
      unasked: onTime('unasked', (wanted) => heard.unasked.push(wanted)),
      delayed: onTime('delayed', (by) => {
        if (by || heard.delays.at(-1)) heard.delays.push(by);
      }),
      usage: onTime('usage', (usage) => Object.assign(heard.usage, usage)),
      ended: onTime('ended', (end) => {
        over = true;
        resolve(end);
        wake();
      }),
    },
  };
}

/** Has the agent take a turn in the folder, told `text` */
export async function takeTurn(
  provider: AgentProvider,
  cwd: string,
  text: string,
  { settings, ...over }: TurnOver = {},
): Promise<TunableTurn> {
  const { heard, sink } = listener();
  const now = settingsOf(provider.settings, settings);
  const running = await provider.start({ ...PLAIN_TURN, cwd, text, settings: () => now, ...over }, sink);
  return Object.assign(heard, { running, set: (change: Record<string, unknown>) => void Object.assign(now, change) });
}

// The agents a spec talks to: the fakes, each a real process, and what one says of a turn, kept to be looked at.
import { realpathSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, vi } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import type { AgentProvider, AskedRequest, RunningTurn, ToolUse, TurnEnd, TurnInput, TurnSink } from '#features/agents/be/provider.ts';
import { agentProviders } from '#features/agents/be/providers/index.ts';
import { settingsOf } from '#features/agents/be/settings-schema.ts';
import { endAllTurns } from '#features/agents/be/turn.ts';
import type { TurnDelay } from '#features/agents/be/types.ts';
import { settingsOf as featureSettingsOf } from '#generated/settings.ts';
import { installFakeAgents, type FakeAgents } from '../../../../_support/fake-agents/install.ts';

export interface AgentsAtWork {
  agents: FakeAgents;
  /** The folder their turns run in */
  folder: string;
}

/** Has the fakes stand in for both agents in each test of the file, with sessions of their own */
export function agentsAtWork(): AgentsAtWork {
  const work = {} as AgentsAtWork;
  let home: string;

  beforeEach(async () => {
    home = realpathSync(await mkdtemp(join(tmpdir(), 'agents-')));
    work.folder = realpathSync(await mkdtemp(join(tmpdir(), 'project-')));
    work.agents = installFakeAgents(home);
    for (const [variable, name] of [
      ['CLAUDE_CONFIG_DIR', 'claude-home'],
      ['CODEX_HOME', 'codex-home'],
    ]) {
      await mkdir(join(home, name));
      vi.stubEnv(variable, join(home, name));
    }
    for (const { id } of agentProviders()) {
      const program = work.agents.paths[id as keyof FakeAgents['paths']];
      featureSettingsOf('agents').set({ path: ['agents', id], value: { program } });
    }
  });

  afterEach(async () => {
    endAllTurns();
    for (const provider of agentProviders()) provider.close?.();
    await allGone(work.agents);
    vi.unstubAllEnvs();
    await rm(home, { recursive: true, force: true });
    await rm(work.folder, { recursive: true, force: true });
  });
  return work;
}

/** Waits for every agent that was started to have ended */
export async function allGone(agents: FakeAgents): Promise<void> {
  await settles(() => {
    const left = agents.journal().filter(({ agent, pid }) => agent && isAlive(pid));
    if (left.length > 0) throw new Error(`still running: ${left.map(({ agent, args }) => `${agent} ${args?.join(' ')}`).join(', ')}`);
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

/** What an agent was told in lines or by its arguments, as one text to look for something in */
export function toldTo(agents: FakeAgents): string {
  return agents
    .journal()
    .map(({ args, told }) => JSON.stringify(told ?? args))
    .join('\n');
}

/** A turn as the app hears it */
export interface HeardTurn {
  running: RunningTurn;
  /** Every session it said it is in, the last being the one it ended in */
  sessions: Array<{ ref: string; cwd?: string; model?: string }>;
  /** The last of those */
  readonly ref: string;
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
  /** Each time it said why nothing comes for now, and nothing where it went on */
  delays: Array<TurnDelay | undefined>;
  usage: Parameters<TurnSink['usage']>[0];
  /** What was said after it had said that it ended, which is nothing where it does as it should */
  late: string[];
  ended: Promise<TurnEnd>;
  /** The next thing it asks that was not taken here yet. Rejects when the turn ends without it */
  asks(): Promise<{ id: string; request: AskedRequest }>;
}

type TurnOver = Partial<Omit<TurnInput, 'settings'>> & { settings?: Record<string, unknown> };

/** What a session or a turn has where nothing is said of it */
export const NOTHING_ALLOWED = { addDirs: [], allowedTools: [] };
export const PLAIN_TURN = { ...NOTHING_ALLOWED, composed: false, images: [], files: [], plan: false };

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
      startsOver: onTime('startsOver', (why) => heard.startedOver.push(why)),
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
): Promise<HeardTurn> {
  const { heard, sink } = listener();
  const turn = { ...PLAIN_TURN, cwd, text, settings: () => settingsOf(provider.settings, settings), ...over };
  return Object.assign(heard, { running: await provider.start(turn, sink) });
}

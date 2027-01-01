// What the windows read of the agents, live.
import { query } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { cliService } from '#features/code/be/services/cli.ts';
import { inOneLine } from '#features/threads/one-line.ts';
import { agentOfNewThreads, plansNext } from './defaults.ts';
import { agentProviders, providerOf } from './providers/index.ts';
import { sessionById, sessionsOf, turnsIn, turnsOf, turnsSince } from './repository.ts';
import { settingsNow } from './session-settings.ts';
import type { SettingsSchema } from './settings-schema.ts';
import { commandsOf } from './slash-commands.ts';
import type { Grants, OpenRequest, TurnUsage } from './types.ts';
import type { AgentSession } from '../entities.ts';
import { usageOf, usageSince, type Usage, type UsageSum } from './usage.ts';

/** An agent there is. What the user calls it, and whether it is turned off, the settings say */
export interface AgentInfo {
  id: string;
  name: string;
  /** What a thread may set for it */
  settings: SettingsSchema;
  /** Which of them a turn under way goes by as soon as they are changed. The others hold from the next one on */
  atOnce: string[];
  /** What may be typed for it after a slash */
  commands: Array<{ name: string; description: string; usage?: string }>;
  /** What installs it, typed in a terminal, and what signs a person in to it there */
  install: string;
  signIn: string;
}

/** A thread's session with an agent, as the panel shows it */
export interface SessionInfo
  extends Grants, Pick<AgentSession, 'id' | 'ref' | 'cwd' | 'worktreeOf' | 'distrusts' | 'model' | 'window' | 'goal'> {
  /** The agent, by its id */
  agent: string;
  /** What its next turn goes by */
  settings: Record<string, unknown>;
  /** Whether that turn plans, changing nothing until the plan is approved, whatever it may do by its settings. A goal's does not */
  plan: boolean;
  /** The settings that hold for as long as it works towards its goal, whatever the thread has set */
  fixed: string[];
  turns: number;
  /** Why the thread's last turn failed, where that was one of its */
  error?: string;
  /** The tokens of all its turns */
  usage: Required<TurnUsage>;
  /** What the agent said they cost, in US dollars; absent where it does not say */
  cost?: number;
  /** How long those that are over took, in ms */
  took: number;
  /** What goes on with it in a terminal, once the agent has it */
  terminal?: string;
}

/** Something an agent waits for the user to answer */
export interface WaitingRequest extends Omit<OpenRequest, 'id'> {
  threadId: IdOf;
  topic: string;
  /** The agent, by its id */
  agent: string;
  /** What it asks, in a line */
  title: string;
  /** Epoch ms */
  since: number;
}

/** What the agents took over the last days, with what its threads are called */
export interface UsageReport extends Omit<Usage, 'threads'> {
  threads: Array<UsageSum & { thread: IdOf; topic: string; shortCode: string }>;
}

export const agentViews = {
  agents: (): AgentInfo[] =>
    agentProviders().map((agent) => ({
      id: agent.id,
      name: agent.name,
      settings: agent.settings,
      atOnce: Object.keys(agent.bypass),
      commands: Object.entries(commandsOf(agent)).map(([name, { description, usage }]) => ({ name, description, usage })),
      install: agent.program.install,
      signIn: agent.program.signIn,
    })),

  /** What a chat that has not started is set to, and the folder it works in where none is chosen for it */
  newThread: (): { agent: string; plan: boolean; folder?: string } => ({
    agent: agentOfNewThreads().id,
    plan: plansNext(),
    folder: cliService.workingFolder(),
  }),

  /** A thread's session with each agent it has talked to, the first it talked to first */
  sessions: ({ threadId }: { threadId: IdOf }): SessionInfo[] => {
    const turns = turnsOf(threadId);
    const last = turns.at(-1);
    const plans = plansNext(query.ids(threadId).ofType('Thread').first(['plan']));
    return sessionsOf(threadId)
      .toSorted((a, b) => a.createdAt - b.createdAt)
      .map((session) => {
        const { id, provider, ref, cwd, worktreeOf, distrusts, addDirs = [], allowedTools = [], model, window, goal } = session;
        const agent = providerOf(provider);
        const own = turns.filter((turn) => turn.session === id);
        const costs = own.flatMap(({ cost }) => (cost === undefined ? [] : [cost]));
        return {
          id,
          agent: provider,
          ref,
          cwd,
          worktreeOf,
          distrusts,
          addDirs,
          allowedTools,
          model,
          window,
          goal,
          settings: settingsNow(session),
          plan: plans && goal?.state !== 'active',
          fixed: goal?.state === 'active' ? Object.keys(agent.towardsGoal ?? {}) : [],
          turns: own.length,
          ...(last?.session === id && last.error !== undefined && { error: last.error }),
          usage: totalOf(own.map(({ usage }) => usage)),
          ...(costs.length > 0 && { cost: costs.reduce((sum, cost) => sum + cost) }),
          took: own.reduce((sum, { startedAt, endedAt }) => (startedAt && endedAt ? sum + endedAt - startedAt : sum), 0),
          ...(ref !== undefined && { terminal: agent.sessions.commandFor(ref) }),
        };
      });
  },

  /** What waits for the user to answer, in whichever thread, the longest waiting first */
  waiting: (): WaitingRequest[] =>
    turnsIn('waiting')
      .flatMap(({ thread, session, requests }) => {
        const topic = query.ids(thread).ofType('Thread').first(['topic'])?.topic ?? '';
        const agent = sessionById(session)!.provider;
        return requests.map(({ kind, messageId, blockId }) => {
          const message = query.ids(messageId).ofType('Message').first(['text', 'timestamp']);
          const title = inOneLine(message?.text ?? '');
          return { threadId: thread, topic, agent, kind, messageId, blockId, title, since: message?.timestamp ?? 0 };
        });
      })
      .toSorted((a, b) => a.since - b.since),

  /** What the agents took in the days up to `today`, which is any moment of it: the window says, a view reads no clock */
  usage: ({ today }: { today: number }): UsageReport => {
    const turns = turnsSince(usageSince(today)).map((turn) => ({ ...turn, agent: sessionById(turn.session)!.provider }));
    const { threads, ...usage } = usageOf(turns, today);
    return {
      ...usage,
      threads: threads.map((sum) => {
        const { topic = '', shortCode = '' } = query.ids(sum.thread).ofType('Thread').first(['topic', 'shortCode']) ?? {};
        return { ...sum, topic, shortCode };
      }),
    };
  },
};

function totalOf(usages: Array<TurnUsage | undefined>): Required<TurnUsage> {
  const total = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 };
  for (const usage of usages) {
    if (!usage) continue;
    total.input += usage.input;
    total.output += usage.output;
    total.cacheRead += usage.cacheRead ?? 0;
    total.cacheWrite += usage.cacheWrite ?? 0;
    total.reasoning += usage.reasoning ?? 0;
  }
  return total;
}

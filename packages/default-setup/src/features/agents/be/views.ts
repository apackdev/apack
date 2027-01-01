// What the windows read of the agents, live.
import { query } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { inOneLine } from '#features/threads/one-line.ts';
import { sessionAt, type Where } from './agents.ts';
import { modelNow, modelsFor, type KnownModels, type ModelNow } from './models.ts';
import type { AgentMode } from './provider.ts';
import { agentProviders, providerOf } from './providers/index.ts';
import { latestTurnOf, sessionById, sessionsOf, turnsIn, turnsOf, turnsSince } from './repository.ts';
import { folderOf } from './session-input.ts';
import { placeOfWork } from './session-place.ts';
import { isHeldByGoal, modeNow, settingsNow } from './session-settings.ts';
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
  atOnce: readonly string[];
  /** The ways to work that it can be put in, in the order they are offered in */
  modes: ModeInfo[];
  /** What may be typed for it after a slash */
  commands: Array<{ name: string; description: string; usage?: string }>;
  /** What installs it, typed in a terminal, and what signs a person in to it there */
  install: string;
  signIn: string;
}

/** One of an agent's modes */
export interface ModeInfo extends Omit<AgentMode, 'settings' | 'plans'> {
  /** It changes nothing until the user has approved its plan */
  plans?: true;
  /** A turn under way goes by all of it at once. Otherwise it does so by a part at most, and the next one by all */
  atOnce: boolean;
}

/** What a message goes to that is written here: an agent, and how that one is to work */
export interface Chosen extends ModelNow {
  /** By its id */
  agent: string;
  /** The folder it works in: for a thread that is still to start, the one that Code is over, unless another was chosen */
  folder?: string;
  /** The mode it is in, by its id; absent where its settings are of none of them */
  mode?: string;
  /** Its goal has it be in that one, for as long as it works towards that */
  isModeHeld: boolean;
  /** It is in a turn, which goes on with what it began with, but for what holds at once (`atOnce`) */
  isInTurn: boolean;
  /** All that its next turn goes by */
  settings: Record<string, unknown>;
}

/** A thread's session with an agent, as the panel shows it */
export interface SessionInfo
  extends Grants, Pick<AgentSession, 'id' | 'ref' | 'cwd' | 'worktreeOf' | 'distrusts' | 'model' | 'window' | 'goal'> {
  /** The agent, by its id */
  agent: string;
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
      atOnce: agent.atOnce,
      modes: agent.modes.map(({ settings, plans, ...mode }) => ({
        ...mode,
        ...(plans && { plans: true as const }),
        atOnce: Object.keys(settings).every((name) => agent.atOnce.includes(name)),
      })),
      commands: Object.entries(commandsOf(agent)).map(([name, { description, usage }]) => ({ name, description, usage })),
      install: agent.program.install,
      signIn: agent.program.signIn,
    })),

  /** What a message goes to that is written there: in a thread, or in one that is started with it */
  chosen: (where: Where): Chosen => {
    const session = sessionAt(where);
    return {
      agent: session.provider,
      folder: folderOf(session),
      mode: modeNow(session)?.id,
      isModeHeld: isHeldByGoal(session),
      isInTurn: isInTurn(session.provider, where.threadId),
      settings: settingsNow(session),
      ...modelNow(session),
    };
  },

  /** The models that its agent has there, as that last said (`findModels`) */
  models: (where: Where): KnownModels => modelsFor(sessionAt(where)),

  /** A thread's session with each agent it has talked to, the first it talked to first */
  sessions: ({ threadId }: { threadId: IdOf }): SessionInfo[] => {
    const turns = turnsOf(threadId);
    const last = turns.at(-1);
    return sessionsOf(threadId)
      .toSorted((a, b) => a.createdAt - b.createdAt)
      .map((session) => {
        const { id, provider, ref, worktreeOf, distrusts, addDirs = [], allowedTools = [], model, window, goal } = session;
        const agent = providerOf(provider);
        const own = turns.filter((turn) => turn.session === id);
        const costs = own.flatMap(({ cost }) => (cost === undefined ? [] : [cost]));
        return {
          id,
          agent: provider,
          ref,
          cwd: placeOfWork(threadId, session).cwd,
          worktreeOf,
          distrusts,
          addDirs,
          allowedTools,
          model,
          window,
          goal,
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

/** Whether an agent goes on with what it began a turn with. One that waits for the folder it is to work in has not begun */
function isInTurn(agent: string, thread: IdOf | undefined): boolean {
  const turn = thread && latestTurnOf(thread);
  if (!turn || turn.startedAt === undefined || turn.endedAt !== undefined) return false;
  if (sessionById(turn.session)!.provider !== agent) return false;
  return !providerOf(agent).endsWithPlan || turn.requests.every(({ kind }) => kind !== 'plan');
}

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

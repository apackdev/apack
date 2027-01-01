import { bool, choice, entity, id, json, list, number, optional, type RowOf, text } from '@apackdev/sdk/define';
import type { FoundModels } from './be/provider.ts';
import type { AgentGoal, AllowedAlready, ContextWindow, OpenRequest, SessionCut, TurnDelay, TurnUsage } from './be/types.ts';

/**
 * A thread's session with one agent: the conversation as the agent keeps it on its own side, and what the thread
 * changed of the agent's settings. A thread has one for each agent it has talked to.
 */
export const AgentSession = entity(
  {
    thread: id(),
    /** The agent, by its id (`providers/index.ts`) */
    provider: text(),
    /** What the agent calls the conversation; absent until it has named one, and once it no longer has it */
    ref: optional(text()),
    /** What the agent called it before: one that was cut goes on in a copy, and the agent has the one before that still */
    former: optional(list(text())),
    /** What the agent is still to forget, the thread having been taken back since it took a turn */
    cut: optional(json<SessionCut>()),
    /** The folder its turns run in. One that took none yet may have no place of its own (`be/session-place.ts`) */
    cwd: optional(text()),
    /** The user is to be asked for it, once, before the app's own folder is taken */
    asksFolder: optional(bool()),
    /** Where that is a git worktree the agent made for itself: the folder it made it from */
    worktreeOf: optional(text()),
    /** The repository that its agent works without what that names, as the user chose for the thread: by what trust in it goes by */
    distrusts: optional(text()),
    /** Folders beside `cwd` it may use */
    addDirs: optional(list(text())),
    /** What it may use its tools for without asking, as the user allowed for the thread: each a rule of the agent's own */
    allowedTools: optional(list(text())),
    /** What the thread changed of the agent's settings, whose schema has the default of each of the others */
    settings: json<Record<string, unknown>>(),
    /**
     * What planning took the place of in `settings`: each as it was there, and `null` for one that was not. Its plan is meant to be
     * carried out with these. Absent where it planned from its start
     */
    beforePlanning: optional(json<Record<string, unknown>>()),
    /**
     * What the agent said its last turn ran on: the model, how much that thinks, and whether it was in its fast mode. The last two
     * are cleared once something else is chosen
     */
    model: optional(text()),
    effort: optional(text()),
    fast: optional(bool()),
    /** How full the conversation is, as the agent last said */
    window: optional(json<ContextWindow>()),
    /** How full the thread was last told it is, of the shares it is told at (`context-window.ts`) */
    alertedAt: optional(number()),
    goal: optional(json<AgentGoal>()),
  },
  {
    indexed: ['thread'],
  },
);
export type AgentSession = RowOf<typeof AgentSession>;

/** The models that an agent has, as it last said in a folder: one of these for each that it was asked in lately */
export const AgentModels = entity({
  /** The agent, by its id */
  provider: text(),
  /** That folder, by whose settings it goes too. Absent where it was asked in none */
  folder: optional(text()),
  found: json<FoundModels>(),
});
export type AgentModels = RowOf<typeof AgentModels>;

/** One go of an agent at a thread, from what it was told to its last word */
export const Turn = entity(
  {
    thread: id(),
    session: id(),
    /** Its place among the thread's turns */
    index: number(),
    /** `queued` waits for the thread's turn under way, and `waiting` for the user's answer. The last three are how one ends */
    state: choice({ options: ['queued', 'running', 'waiting', 'done', 'stopped', 'failed'] }),
    /** The user's message it answers; absent for one the app started, to go on with a goal or to compact the session */
    message: optional(id()),
    /** What the agent is told, where that is not what the user's message says */
    text: optional(text()),
    /** Its message is not one the user typed: a flow said it, or the app, which had it hold a plan an agent made */
    composed: optional(bool()),
    /** The mode that its message was sent with, by its id, until the session goes into that as it begins */
    mode: optional(text()),
    /** It shortens the session to a summary, which is not a reply */
    compacts: optional(bool()),
    /** Where that is to sum up only what was said from a message on, and leave the rest as it is: that message */
    compactsFrom: optional(id()),
    /** The last message it wrote */
    reply: optional(id()),
    /** What it waits for the user to answer */
    requests: list(json<OpenRequest>()),
    /** What the user allowed in the turn that this one takes up, which its agent asks for once more */
    allowed: optional(json<AllowedAlready>()),
    /** Why nothing comes of it, for as long as that is so */
    delay: optional(json<TurnDelay>()),
    /** What the agent calls it, for a fork or a revert to cut its session there; only its provider reads it */
    ref: optional(text()),
    usage: optional(json<TurnUsage>()),
    /** What the agent said it cost, in US dollars; absent where the agent does not say */
    cost: optional(number()),
    /** Why it failed */
    error: optional(text()),
    startedAt: optional(number()),
    endedAt: optional(number()),
  },
  {
    indexed: [['thread', 'index'], 'state'],
  },
);
export type Turn = RowOf<typeof Turn>;

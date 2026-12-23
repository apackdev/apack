// What the agents feature keeps: a thread's session with each agent it has talked to, and its turns, one after
// another. And what a turn may ask the user on its way, with the answer each kind of request takes.
import { type BaseEntity, EARS } from '#generated/ears.ts';
import type { BlockQuestion, QuestionAnswer } from '#features/threads/be/types.ts';

/**
 * A thread's session with one agent: the conversation as the agent keeps it on its own side, and what the thread
 * changed of the agent's settings. A thread has one for each agent it has talked to.
 */
export interface AgentSession extends BaseEntity {
  entityType: EARS.Entity.AgentSession;
  thread: EARS.EntityId;
  /** The agent, by its id (`providers/index.ts`) */
  provider: string;
  /** What the agent calls the conversation; absent until it has named one, and once it no longer has it */
  ref?: string;
  /** What the agent is still to forget, the thread having been taken back since it took a turn */
  cut?: SessionCut;
  /** The folder its turns run in */
  cwd?: string;
  /** Where that is a git worktree the agent made for itself: the folder it made it from */
  worktreeOf?: string;
  /** Folders beside `cwd` it may use */
  addDirs?: string[];
  /** What the thread changed of the agent's settings, whose schema has the default of each of the others */
  settings: Record<string, unknown>;
  /** The model the agent said its last turn ran on */
  model?: string;
  /** How full the conversation is, as the agent last said */
  window?: ContextWindow;
  /** How full the thread was last told it is, of the shares it is told at (`context-window.ts`) */
  alertedAt?: number;
  goal?: AgentGoal;
}

/** Where a session is cut, by what its agent calls its turns: those it keeps and those it drops, each oldest first */
export interface SessionCut {
  kept: string[];
  dropped: string[];
}

/** How much of what the model can hold a session has filled */
export interface ContextWindow {
  tokens: number;
  max: number;
  /** The share of it that is taken, of 100 */
  percentage: number;
  /** What takes it, where the agent says */
  categories?: Array<{ name: string; tokens: number; percentage: number }>;
  /** What some of those are made up of: the files it was given to remember, the skills it knows */
  lists?: Array<{ title: string; items: Array<{ name: string; tokens: number }> }>;
}

/** What an agent was told to work towards, turn after turn, until it says it is there */
export interface AgentGoal {
  text: string;
  /** `ended`: it had its turns (`goal.ts`) and did not say it was there */
  state: 'active' | 'paused' | 'reached' | 'ended';
  /** The turns it has had since it was set, or gone on with */
  turns: number;
  /** Its first turn, or the one under way as it was set. Taking the thread back past that takes the goal back too */
  first?: EARS.EntityId;
}

/**
 * How far a turn is. `queued` waits for the thread's turn under way; `waiting` for the user's answer. The other three
 * are how one ends.
 */
export type TurnState = 'queued' | 'running' | 'waiting' | 'done' | 'stopped' | 'failed';

/** One go of an agent at a thread, from what it was told to its last word */
export interface Turn extends BaseEntity {
  entityType: EARS.Entity.Turn;
  thread: EARS.EntityId;
  session: EARS.EntityId;
  /** Its place among the thread's turns */
  index: number;
  state: TurnState;
  /** The user's message it answers; absent for one the app started, to go on with a goal or to compact the session */
  message?: EARS.EntityId;
  /** What the agent is told, where that is not what the user's message says */
  text?: string;
  /** It plans, and changes nothing until the plan is approved */
  plan?: true;
  /** It shortens the session to a summary, which is not a reply */
  compacts?: true;
  /** Where that is to sum up only what was said from a message on, and leave the rest as it is: that message */
  compactsFrom?: EARS.EntityId;
  /** The last message it wrote */
  reply?: EARS.EntityId;
  /** What it waits for the user to answer */
  requests: OpenRequest[];
  /** What the agent calls it, for a fork or a revert to cut its session there; only its provider reads it */
  ref?: string;
  usage?: TurnUsage;
  /** What the agent said it cost, in US dollars; absent where the agent does not say */
  cost?: number;
  /** Why it failed */
  error?: string;
  startedAt?: number;
  endedAt?: number;
}

/** The tokens of a turn */
export interface TurnUsage {
  /** Read, and not from the cache */
  input: number;
  output: number;
  cacheRead?: number;
  cacheWrite?: number;
  /** What it thought with, which `output` counts too; absent where the agent does not say */
  reasoning?: number;
}

/** A request the user has not answered. What it asks is its block's, which keeps the answer beside it */
export interface OpenRequest {
  /** What the agent names it by */
  id: string;
  kind: AgentRequest['kind'];
  messageId: EARS.EntityId;
  blockId: EARS.EntityId;
}

/** What a block of type `request` holds */
export interface RequestBlockProps {
  request: AgentRequest;
  /** What the user answered, but for what is to be kept secret */
  answer?: RequestAnswer;
  /** Nothing waits for an answer any more: it was given, or the turn went on or ended without one */
  closed?: true;
}

/** Something a turn asks the user, which it cannot go on without. A block of type `request` shows it */
export type AgentRequest = PermissionRequest | PlanRequest | QuestionRequest | InputRequest | FolderRequest;

/** May it use this tool? */
export interface PermissionRequest {
  kind: 'permission';
  /** What it wants to do, in a line */
  title: string;
  /** What that is about in a few words: the command, the files, the host */
  about: string;
  /** Why it has to, where it says */
  reason?: string;
  tool: string;
  /** What it would call the tool with */
  input?: Record<string, unknown>;
  choices: PermissionChoice[];
}

export interface PermissionChoice {
  id: string;
  label: string;
  /** Whether the tool may be used. A choice that says no ends the turn: the user says what to do instead */
  allows: boolean;
  /** What of the session's settings the choice changes, for the turns that follow */
  settings?: Record<string, unknown>;
}

/** Shall it do what it planned? */
export interface PlanRequest {
  kind: 'plan';
  plan: string;
  /** What of the session's settings approving it changes, for it to be carried out without asking about each step */
  settings?: Record<string, unknown>;
  /** Where the plan is kept */
  artifactId: EARS.EntityId;
}

export interface QuestionRequest {
  kind: 'question';
  questions: BlockQuestion[];
}

/** Values the agent, or a server it uses, needs typed in. Those of a secret field are handed on and never kept */
export interface InputRequest {
  kind: 'input';
  title: string;
  fields: InputField[];
}

export interface InputField {
  id: string;
  label: string;
  description?: string;
  secret?: boolean;
  /** What it may be, where it is one of a few */
  options?: Array<{ id: string; label: string }>;
  required?: boolean;
}

/** Which folder shall it work in? Asked before a turn starts, where neither the thread nor the app has one */
export interface FolderRequest {
  kind: 'folder';
  /** The agent can work in a git worktree of its own there */
  worktree?: true;
}

/** What a request is answered with, by its kind */
export type RequestAnswer =
  | { kind: 'permission'; choice: string }
  /** `approve-afresh` has a thread of its own do it, which starts from the plan alone. `words` say what to change */
  | { kind: 'plan'; decision: 'approve' | 'approve-afresh' | 'revise' | 'deny'; words?: string }
  | { kind: 'question'; answers: Record<string, QuestionAnswer> }
  | { kind: 'input'; values: Record<string, string> }
  | { kind: 'folder'; path: string; worktree?: boolean };

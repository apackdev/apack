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
  goal?: AgentGoal;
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
  /** `ended`: it ran out of turns or of tokens before the agent said it was there */
  state: 'active' | 'paused' | 'reached' | 'ended';
  /** The turns it has taken so far */
  turns: number;
  /** The tokens it may take, and has taken */
  tokenBudget?: number;
  tokens?: number;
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
  state: TurnState;
  /** The user's message it answers; absent for one the app started: to go on with a goal, or to compact the session */
  message?: EARS.EntityId;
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
}

/** A request the user has not answered. What it asks is its block's, which keeps the answer beside it */
export interface OpenRequest {
  id: string;
  kind: AgentRequest['kind'];
  messageId: EARS.EntityId;
  blockId: EARS.EntityId;
}

/** Something a turn asks the user, which it cannot go on without. A block of type `request` shows it */
export type AgentRequest = PermissionRequest | PlanRequest | QuestionRequest | InputRequest | FolderRequest;

/** May it use this tool? */
export interface PermissionRequest {
  kind: 'permission';
  /** What it wants to do, in a line */
  title: string;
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
  /** The plan's artifact */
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
}

/** What a request is answered with, by its kind */
export type RequestAnswer =
  | { kind: 'permission'; choice: string }
  /** `approve-afresh` has a thread of its own do it, which starts from the plan alone. `words` say what to change */
  | { kind: 'plan'; decision: 'approve' | 'approve-afresh' | 'revise' | 'deny'; words?: string }
  | { kind: 'question'; answers: Record<string, QuestionAnswer> }
  | { kind: 'input'; values: Record<string, string> }
  | { kind: 'folder'; path: string; worktree?: boolean };

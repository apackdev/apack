// What the agents feature keeps: a thread's session with each agent it has talked to, and its turns, one after
// another. And what a turn may ask the user on its way, with the answer each kind of request takes.
import type { IdOf } from '@apackdev/sdk/define';
import type { BlockQuestion, QuestionAnswer } from '#features/threads/be/types.ts';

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
  first?: IdOf;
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

/** Why nothing comes of a turn for now. The times are in epoch ms */
export type TurnDelay =
  /** Its model could not be reached, or answered with this HTTP `status` alone. It is asked again, `at` that time where known */
  | { kind: 'retry'; status?: number; at?: number }
  /** The user's plan allows no more until then. `which` of its limits that is, in the agent's words */
  | { kind: 'limit'; which?: string; until: number }
  /** The conversation is being shortened to a summary, so that there is room in it */
  | { kind: 'compacting' };

/** A request the user has not answered. What it asks is its block's, which keeps the answer beside it */
export interface OpenRequest {
  /** What the agent names it by */
  id: string;
  kind: AgentRequest['kind'];
  messageId: IdOf;
  blockId: IdOf;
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
export type AgentRequest = PermissionRequest | PlanRequest | QuestionRequest | InputRequest | FolderRequest | RepositoryRequest;

/** May it use this tool? */
export interface PermissionRequest {
  kind: 'permission';
  /** What it wants to do, in a line */
  title: string;
  /** What that is about in a few words: the command, the files, the host */
  about: string;
  /** Why it has to, where it says */
  reason?: string;
  /** Its settings alone have it ask: under those that have it ask for as little as it can, it would not */
  bySettings?: true;
  tool: string;
  /** What the agent calls this use of it, among those that the reply lists */
  toolUse?: string;
  /** What it would call the tool with */
  input?: Record<string, unknown>;
  /** The first is the one nearest to hand */
  choices: PermissionChoice[];
}

/** Something the user has allowed, which they are not asked for again */
export interface AllowedAlready extends Pick<PermissionRequest, 'tool' | 'input'> {
  choice: string;
}

export interface PermissionChoice {
  id: string;
  label: string;
  /** Whether the tool may be used. A choice that says no ends the turn: the user says what to do instead */
  allows: boolean;
  /** What of the session's settings the choice changes, for the turns that follow */
  settings?: Record<string, unknown>;
  /** What it allows for the rest of the thread, where the app is to remember that and not the agent */
  grants?: Grants;
}

/** What an agent may do in a thread without asking, beside what it is set to */
export interface Grants {
  /** What it may use its tools for, each as the agent's own rules say it: `WebFetch(domain:example.com)` */
  allowedTools: string[];
  /** Folders beside its own */
  addDirs: string[];
}

/** Shall it do what it planned? */
export interface PlanRequest {
  kind: 'plan';
  plan: string;
  /**
   * The mode it is carried out in once it is approved, by its id, where the session still plans by then and no other is chosen. Absent
   * where the session was set to what no mode has before it planned, and is again then
   */
  mode?: string;
  /** Where the plan is kept */
  artifactId: IdOf;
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

/** May the agent go by what a repository names? Asked before a turn starts, until the user has said so of the repository */
export interface RepositoryRequest {
  kind: 'repository';
  /** What trust in it goes by (`sourceControl/be/trust.ts`) */
  repository: string;
  /** The folder it is checked out in, or the one the agent works in where that is in no repository */
  folder: string;
  isInRepository: boolean;
  names: NamedByRepository[];
  /** Git couldn't say what it would run there. What is answered is for the agents alone then, and Code asks for Git once it can */
  gitUnseen?: true;
  /** The agent makes a worktree of it first, whose files may name something else */
  makesWorktree?: true;
  /** What it does where the user doesn't trust it, in a sentence */
  without: string;
}

/** Something that the files of a repository have a program do by itself, which the user of it did not choose */
export interface NamedByRepository {
  /** What it is, and what it is called: `Hook SessionStart` */
  what: string;
  /** What that runs, or is set to */
  value: string;
  /** The file that says so, by its whole path */
  file: string;
  /** What else there is to know of it, in a sentence or two */
  note?: string;
}

/** What a request is answered with, by its kind */
export type RequestAnswer =
  | { kind: 'permission'; choice: string }
  /**
   * `approve-afresh` has a thread of its own do it, which starts from the plan alone. `mode` is the one it is done in, by its id, and
   * `words` say what to change
   */
  | { kind: 'plan'; decision: 'approve' | 'approve-afresh' | 'revise' | 'deny'; mode?: string; words?: string }
  | { kind: 'question'; answers: Record<string, QuestionAnswer> }
  | { kind: 'input'; values: Record<string, string> }
  | { kind: 'folder'; path: string; worktree?: boolean }
  /** Where it isn't trusted, the agent works without what it names, for the rest of the thread */
  | { kind: 'repository'; trusted: boolean };

/** What the user answers on a plan */
export type PlanAnswer = Extract<RequestAnswer, { kind: 'plan' }>;

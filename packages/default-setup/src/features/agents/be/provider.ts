// What an agent is to the app. A provider holds only what is its CLI's own: how it is started, spoken to and read.
// What is the same for every agent is the turn runner's (`turn.ts`): one turn at a time, what waits its turn, the
// folder, the reply's rows, what is asked of the user, how a turn ends and what comes after.
//
// A new agent is a folder beside the others and a line in `providers/index.ts`.
import type { ToolKind, ToolStatus } from '#features/threads/entities.ts';
import type { SettingsSchema } from './settings-schema.ts';
import type {
  ContextWindow,
  Grants,
  InputRequest,
  NamedByRepository,
  PermissionRequest,
  PlanRequest,
  QuestionRequest,
  RequestAnswer,
  SessionCut,
  TurnDelay,
  TurnUsage,
} from './types.ts';

export interface AgentProvider {
  /** What rows and settings name it by */
  readonly id: string;
  readonly name: string;
  readonly program: AgentProgram;
  /**
   * What a thread may set for it, and the default of each: the session panel is drawn from this. One called `worktree`
   * has a session made in a git worktree of its own, whose folder it says once it has it
   */
  readonly settings: SettingsSchema;
  /** Which of them a turn under way goes by as soon as they are changed. The others hold from the next one on */
  readonly atOnce: readonly string[];
  /**
   * The ways to work that a thread can have it in, from the one that asks about the most on. With every setting as it is by default
   * it is in one of them, which doesn't plan
   */
  readonly modes: readonly AgentMode[];
  /** The one it is in for as long as it works towards a goal, by its id, for an agent that would stop to ask about each step */
  readonly towardsGoal?: string;
  /** It is over with its own turn once it has made a plan. What the user answers begins another, which goes by all that is set by then */
  readonly endsWithPlan?: true;

  /**
   * What it would go by unasked, as it is started in a folder, that the user of the repository there did not choose: programs
   * that run by themselves, and settings that could do harm. Found with nothing of that started. Rejects where it can't be
   */
  namedIn(cwd: string): Promise<NamedByRepository[]>;
  /** The same of a folder that is added to a session, for an agent that takes more from one than its files */
  namedInAdded?(folder: string): Promise<NamedByRepository[]>;
  /** What else it does without, where it is started without that (`trustsRepository`): the rest of a sentence that begins with its name */
  readonly doesWithout: string;

  /**
   * Has it take up what it is told. Resolves once it has, and rejects when it could not be started at all; how the
   * turn goes from there, `sink` hears. A `ref` it no longer has is started afresh, told `turn.history` as well, and said
   * to be (`sink.startsOver`).
   */
  start(turn: TurnInput, sink: TurnSink): Promise<RunningTurn>;
  /** Has it shorten the session to a summary, which is the turn's text where it says it. `words` say what to keep */
  compact(session: SessionAt & { words?: string }, sink: TurnSink): Promise<RunningTurn>;

  /**
   * A copy of the session that holds what `cut` keeps, for another thread to go on with, or for this one where it was taken
   * back. Nothing where the agent has none of that, and is to be told it instead
   */
  fork(session: SessionAt, cut: SessionCut): Promise<SessionLeft | undefined>;
  /** Puts the files back as they were before the turn it calls `turnRef`, for one that can. Rejects with why it could not */
  rewindFiles?(session: SessionAt, turnRef: string): Promise<void>;

  readonly sessions: {
    /** Its sessions, the last used first; those of one folder where it is given */
    list(options: { cwd?: string; limit: number }): Promise<SessionSummary[]>;
    /** What was said in one, or nothing when it has none of that name */
    read(ref: string): Promise<SessionTranscript | undefined>;
    rename(ref: string, title: string): Promise<void>;
    /** What `list` calls the one a `ref` is of, which may say where in it to go on from as well */
    nameOf(ref: string): string;
    /** What goes on with one in a terminal */
    commandFor(ref: string): string;
  };
  /** How full the session is, for an agent that says so only when asked */
  readWindow?(session: SessionAt, signal: AbortSignal): Promise<ContextWindow | undefined>;

  /**
   * What of its own a message to it may begin with, after a slash: its user's skills and commands, those of the folder, and
   * those that come with it, but for what is of no use here. It is asked, and nothing runs for that which a folder names that
   * isn't trusted. Without a folder it has its user's alone
   */
  skillsIn(folder: SessionFolder | undefined, signal: AbortSignal): Promise<FoundSkills>;
  /** The models it can be set to there, and what it goes by where nobody chooses. It is asked in the same way */
  modelsIn(folder: SessionFolder | undefined, signal: AbortSignal): Promise<FoundModels>;
  /** What the user may type for the app to do that no other agent has, by name. What there is for each agent is in `slash-commands.ts` */
  readonly commands: Readonly<Record<string, AgentCommand>>;
  /** The user's own configuration of it, which holds wherever it is started */
  readonly config: AgentConfig;

  /** One answer, with no session and no tools */
  ask(question: OneOff): Promise<string>;
  /** Who is signed in to it, or nothing where nobody is; rejects with what is wrong when it can't be asked */
  account(): Promise<string | undefined>;
  /** Ends whatever it keeps running between turns */
  close?(): void;
}

/** A way for an agent to work: what it may change, whom it asks, and whether it plans first */
export interface AgentMode {
  readonly id: string;
  readonly label: string;
  /** What it does in it, and what it asks about: the rest of a sentence that begins with its name */
  readonly means: string;
  /** What it is made of. All of an agent's modes set the same of its settings, so none leaves anything of another behind */
  readonly settings: Readonly<Record<string, unknown>>;
  /** It changes nothing until the user has approved its plan: those of its settings that have it do so, whatever the others are */
  readonly plans?: Readonly<Record<string, unknown>>;
  /** It does all it can without asking */
  readonly unasked?: true;
}

export interface AgentCommand {
  readonly description: string;
  /** What may follow its name */
  readonly usage?: string;
  /** Does it, and answers what is said of it. `words` are what followed its name, and `folder` is where, if one is chosen by now */
  run(words: string[], folder: SessionFolder | undefined, signal: AbortSignal): Promise<string>;
}

/** One of an agent's own skills or commands, which it takes up as a message begins with a slash and its name */
export interface AgentSkill {
  readonly name: string;
  readonly description: string;
  /** What may follow its name */
  readonly usage?: string;
}

export interface FoundSkills {
  skills: AgentSkill[];
  /** Which others there may be, and why they are not among these: a sentence for the user */
  without?: string;
}

/**
 * A model that an agent can be set to. Every agent's settings have `model`, which is the id of one, `effort`, which is one of its
 * efforts, and `fast`. Whatever of these is not set, the agent decides
 */
export interface AgentModel {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  /** What a turn says that it runs on with this one, where that isn't the id: a short name may stand for whichever is the latest */
  readonly runs?: string;
  /** What the one is called that it stands for at present, where its label doesn't say which */
  readonly standsFor?: string;
  /** How much it can think before it answers, from the least on */
  readonly efforts: readonly string[];
  /** How much it thinks there where nobody says, as far as the agent tells */
  readonly effort?: string;
  /** What its fast mode gives and takes, where it has one: a sentence for the user */
  readonly fast?: string;
  /** It is in that there where nobody says */
  readonly isFast?: true;
}

export interface FoundModels {
  models: AgentModel[];
  /** The one it goes by there where nobody chose, by its id; absent where it doesn't say */
  own?: string;
  /** Why none of them can be in its fast mode there, whichever has one: a sentence for the user */
  withoutFast?: string;
  /** The modes that it can't work in there, by their ids, each with why: a sentence for the user */
  withoutModes?: Readonly<Record<string, string>>;
}

/** A key is a name in the configuration, or a path to one that is inside another: `sandbox.network` */
export interface AgentConfig {
  read(key: string, cwd?: string): Promise<unknown>;
  write(key: string, value: unknown): Promise<void>;
  /** The key of the folders it may use in every session that begins, beside the one it works in */
  readonly folders: string;
}

/** The program an agent is, and where it is looked for when the settings name no path */
export interface AgentProgram {
  readonly command: string;
  /** The places its installers put it, which may hold one `*` for a version. PATH is looked in after them */
  readonly places: Readonly<Record<'win32' | 'unix', readonly string[]>>;
  /** The oldest version that the app works with, which is the oldest that was recorded (`versions.ts`) */
  readonly oldest: string;
  /** What installs it with npm, typed in a terminal */
  readonly install: string;
  /** What signs a person in to it there */
  readonly signIn: string;
}

/** A session as the agent finds it, or the makings of one */
export interface SessionInput extends Grants {
  /** What the agent calls it; absent to start one */
  ref?: string;
  cwd: string;
  /** Whether it may go by what the repository there names (`trust.ts`). It is started without that otherwise */
  trustsRepository: boolean;
  /**
   * Whether it may go by what that comes to name while it works, too, as another branch of it does. Not where nobody was asked,
   * because it named nothing: its user is, before the next turn
   */
  trustsChanges: boolean;
  /** Those of `addDirs` that it is given for their files alone, as it may not go by what they name */
  filesAlone: string[];
  /** Added to the agent's own instructions */
  instructions?: string;
  /** What it is set to as of now: the user may change it while a turn runs */
  settings(): Record<string, unknown>;
}

export type SessionAt = SessionInput & { ref: string };

/** Where a session works, or would. What its agent has there depends on all of it */
export type SessionFolder = Pick<SessionInput, 'cwd' | 'trustsRepository' | 'addDirs' | 'filesAlone'>;

/** What is left of a session that was cut */
export interface SessionLeft {
  /** What the next turn goes on with it by */
  ref: string;
  /** The turns it has of those it was to keep. The others are to be told it again */
  kept: string[];
}

export interface TurnInput extends SessionInput {
  /** What the user said. One that begins with a slash and a name may call a command or a skill of the agent's own (`own-command.ts`) */
  text: string;
  /**
   * The user did not type `text`: a flow said it, say, or it holds what an agent said. What an agent does by itself with the
   * words of its user, such as to open a file they name or to run a command they begin with, it is not to do with these
   */
  composed: boolean;
  /** The text of what they attached: a page, say. It is as little typed as what was said before, and goes above `text` with that */
  attached?: string;
  images: TurnImage[];
  /** The files they attached, by path, which it may read wherever they are. Nothing else opens with them */
  files: string[];
  /** What was said in the thread that the session has not heard, which goes above all of it */
  unheard?: string;
  /** All that was said in the thread before, which goes there instead where the session is new, or turns out to be gone */
  history?: string;
}

export interface TurnImage {
  mimeType: string;
  /** Base64 */
  data: string;
}

/** A turn under way, for whoever has something to tell it */
export interface RunningTurn {
  /**
   * What the user answered to something it asked, which goes on with the turn: an answer that says no stops it instead.
   * What the answer changed of the settings holds from there on
   */
  answer(requestId: string, answer: RequestAnswer): void;
  /** Has it go by what it is now set to ask about. Rejects where it does so from its next turn on, and not before */
  retune(): Promise<void>;
  /** Has it stop where it is. The sink hears that it ended, once nothing of it runs any more */
  stop(): void;
}

/** What a request is as the agent asks it. Where a plan is kept, and what it is carried out in, the runner says */
export type AskedRequest = PermissionRequest | Omit<PlanRequest, 'artifactId' | 'mode'> | QuestionRequest | InputRequest;

/** Where a provider says what a turn does, as it does it. Nothing is heard after `ended` */
export interface TurnSink {
  /** The session the turn is in, once it is known, and again whenever the agent moves it */
  session(session: { ref: string; cwd?: string }): void;
  /**
   * It begins with what it is set to by now, as an agent says that goes on with that until it says so again, whatever else is chosen
   * meanwhile. Of any other the mode is the one that it is set to at the time
   */
  begins(): void;
  /** What answers in it, as far as the agent says */
  runsOn(on: RunsOn): void;
  /**
   * It starts a new session in place of the one it was to go on with, and is told what was said. `why` is what kept it
   * from that one, absent where it no longer has it
   */
  startsOver(why?: string): void;
  /** What the agent calls the turn, the last said counting: what `fork` and `rewindFiles` are given */
  turn(ref: string): void;
  /**
   * The mode it is in from here on, by its id, where that isn't the one it is set to: its model may have it plan first. Where it
   * can't be in the one it is set to, `refused` says so, and why if it knows
   */
  mode(id: string, refused?: { why?: string }): void;
  /** It plans no longer, though nobody answered here: a hook of the user's approved its plan. In which mode it goes on was not said */
  leavesPlanning(): void;
  /** Something it has its user know of the turn, which is none of the reply: in its own words */
  warns(text: string): void;
  /** More of the reply. Each `part` is a paragraph of its own */
  text(delta: string, part: string): void;
  thinking(delta: string, part: string): void;
  /** A tool it uses: all of it when it starts, then what is new */
  tool(id: string, use: Partial<ToolUse>): void;
  /** Files it changed, by path */
  changed(paths: string[]): void;
  /** Something the user has to answer before it goes on, by an id `answer` and `withdrawn` name it by */
  request(id: string, request: AskedRequest): void;
  /** It no longer waits for the answer */
  withdrawn(id: string): void;
  /** A server that it uses wanted something of the user that the chat can't ask, and was told no. `message` is how it asked */
  unasked(wanted: WantedByServer): void;
  /** Why nothing comes for now; and with nothing, that it goes on, however often that is said */
  delayed(by?: TurnDelay): void;
  usage(usage: { tokens?: TurnUsage; cost?: number; window?: ContextWindow }): void;
  ended(end: TurnEnd): void;
}

export interface WantedByServer {
  server: string;
  message: string;
}

/** What a turn runs on. What is left out was not said */
export interface RunsOn {
  /** The model, as the agent calls it */
  model?: string;
  /** How much that thinks */
  effort?: string;
  /** Whether it is in its fast mode */
  fast?: boolean;
  /** Why it isn't, though it is set to be: a sentence for the user */
  withoutFast?: string;
}

export type TurnEnd = { outcome: 'done' | 'stopped' } | { outcome: 'failed'; error: string };

export interface ToolUse {
  /** As the agent calls it */
  tool: string;
  /** What it does, where that is one of these */
  kind: ToolKind;
  /** What it was called with, in a line */
  summary: string;
  status: ToolStatus;
  durationMs: number;
  /** What came of it in a line, where the agent has one better than the start of what the tool gave */
  outputSummary: string;
  details: { input?: unknown; output?: string; error?: string };
}

export interface SessionSummary {
  ref: string;
  title: string;
  cwd?: string;
  /** Epoch ms */
  updatedAt?: number;
}

/** What was said in a session, turn by turn, as a thread shows it. A reply is empty where the agent only did things */
export interface SessionTranscript extends SessionSummary {
  /** The model that it was on last, as the agent calls it, which it goes on with */
  model?: string;
  turns: Array<{ ref: string; user: string; reply: string; at?: number }>;
}

/** A question to an agent outside any thread */
export interface OneOff {
  system: string;
  text: string;
  /** The folder it is asked in */
  cwd: string;
  signal?: AbortSignal;
}

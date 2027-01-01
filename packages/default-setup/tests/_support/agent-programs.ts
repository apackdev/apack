// What a spec has of the agents it talks to, whichever they are: the fakes (`fake-agents`), or in a recording the real
// programs (`real-agents`). Each is a process of its own, and all that is said to one is written down.
import * as fs from 'node:fs';

export const AGENT_IDS = ['claude-code', 'codex'] as const;
export type AgentId = (typeof AGENT_IDS)[number];

/** What a model is asked for an answer on: which one it is, and as far as it is said how much that is to think and how fast it is to be */
export interface AskedOn {
  model: string;
  effort?: string;
  speed?: string;
}

/** Something an agent was started with, or was told by the app, or said to it */
export interface JournalEntry {
  pid: number;
  /** On the entry of its start: which one it is, its arguments and its folder */
  agent?: AgentId;
  args?: string[];
  cwd?: string;
  env?: Record<string, string | undefined>;
  /** A line it was sent, and one that it said */
  told?: Record<string, unknown>;
  said?: Record<string, unknown>;
  /** What one that is no conversation printed */
  printed?: string;
  /** What a one-shot was asked on its standard input */
  asked?: string;
  /** What a case of a recording noted, by its own names */
  seen?: Record<string, unknown>;
  /** What a model was asked for an answer on */
  model?: { on?: AskedOn };
}

export interface AgentPrograms {
  /** Each one's program, as the settings name it */
  paths: Record<AgentId, string>;
  /** What both were started with and told so far, oldest first */
  journal(): JournalEntry[];
  /** Lets every `wait <name>` step go on, in the turns there are and the ones to come */
  release(name: string): void;
  /** Has the ones to come wait again, once `release` has let them go on */
  hold(name: string): void;
  /** What a one-shot is answered with from here on */
  answerOneShotsWith(answer: string): void;
  /** Has the model refuse to answer one from here on, and say why */
  refuseOneShotsWith(why: string): void;
  /** Has nobody be signed in to them any more */
  signOut(): void;
  /** A command that they ask about whatever they are set to, since it may take what can't be brought back */
  grave: string;
}

/** On what the agents' models were asked for each answer so far */
export const askedOn = (agents: AgentPrograms): AskedOn[] => agents.journal().flatMap(({ model }) => model?.on ?? []);

/** The entries of a journal, a line each */
export function readJournal<Entry = JournalEntry>(file: string): Entry[] {
  if (!fs.existsSync(file)) return [];
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  return lines.map((line) => JSON.parse(line) as Entry);
}

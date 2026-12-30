// The fake agents, installed for one run of the app or of a spec: a real process for each, so that what is tested is
// what the app starts, writes to it and reads from it. Neither is ever the agent of the machine it runs on.
import * as fs from 'node:fs';
import * as path from 'node:path';

/** Something a fake agent was started with, or was told by the app */
export interface JournalEntry {
  pid: number;
  /** On the entry of its start: which one it is, its arguments and its folder */
  agent?: 'claude-code' | 'codex';
  args?: string[];
  cwd?: string;
  env?: Record<string, string | undefined>;
  /** A line it was sent */
  told?: Record<string, unknown>;
  /** What a one-shot was asked on its standard input */
  asked?: string;
}

export interface FakeAgents {
  /** Each one's program, as the settings name it */
  paths: { 'claude-code': string; codex: string };
  /** What both were started with and told so far, oldest first */
  journal(): JournalEntry[];
  /** Lets every `wait <name>` step go on, in the turns there are and the ones to come */
  release(name: string): void;
  /** Has the ones to come wait again, once `release` has let them go on */
  hold(name: string): void;
  /** Has the Codex app server take until `release('start')` to answer as it starts */
  startSlowly(): void;
  /** What a one-shot is answered with from here on */
  answerOneShotsWith(answer: string): void;
  /** Has nobody signed in to them any more */
  signOut(): void;
  /** Has Claude Code end as it is started with a word for the mode that asks for the least, as it does for root */
  forbidBypass(): void;
  /** Has them be versions that can't be told in the middle of a turn what to ask about */
  beOlder(): void;
}

const SOURCES = ['script.mjs', 'claude.mjs', 'codex.mjs'];

/** Installs them in `directory`, which is theirs. They run on the Node this runs on, whatever starts them */
export function installFakeAgents(directory: string): FakeAgents {
  fs.mkdirSync(path.join(directory, 'released'), { recursive: true });
  for (const name of SOURCES) {
    const source = fs.readFileSync(new URL(name, import.meta.url), 'utf8').replace(/^#!.*/, `#!${process.execPath}`);
    fs.writeFileSync(path.join(directory, name), source, { mode: 0o700 });
  }
  const journalFile = path.join(directory, 'journal.jsonl');
  return {
    paths: { 'claude-code': path.join(directory, 'claude.mjs'), codex: path.join(directory, 'codex.mjs') },
    journal: () =>
      fs.existsSync(journalFile)
        ? fs
            .readFileSync(journalFile, 'utf8')
            .split('\n')
            .filter(Boolean)
            .map((line) => JSON.parse(line) as JournalEntry)
        : [],
    release: (name) => fs.writeFileSync(path.join(directory, 'released', name), ''),
    hold: (name) => fs.rmSync(path.join(directory, 'released', name)),
    startSlowly: () => fs.writeFileSync(path.join(directory, 'slow-start'), ''),
    answerOneShotsWith: (answer) => fs.writeFileSync(path.join(directory, 'one-shot-answer'), answer),
    signOut: () => fs.writeFileSync(path.join(directory, 'signed-out'), ''),
    forbidBypass: () => fs.writeFileSync(path.join(directory, 'no-bypass'), ''),
    beOlder: () => fs.writeFileSync(path.join(directory, 'old'), ''),
  };
}

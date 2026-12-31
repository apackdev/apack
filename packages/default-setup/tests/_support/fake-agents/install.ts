// The fake agents, installed for one run of the app or of a spec: a real process for each, so that what is tested is
// what the app starts, writes to it and reads from it. Neither is ever the agent of the machine it runs on.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { readJournal, type AgentPrograms } from '../agent-programs.ts';
import { placeProgram } from '../programs.ts';

/** With what they alone can be had to do */
export interface FakeAgents extends AgentPrograms {
  /** Has the Codex app server take until `release('start')` to answer as it starts */
  startSlowly(): void;
  /** Has Claude Code end as it is started with a word for the mode that asks for the least, as it does for root */
  forbidBypass(): void;
  /** Has them be this version from here on */
  be(version: string): void;
  /** Has them be without this, as a version may be: a request, an option, or a part of an answer */
  forget(what: string): void;
}

const SOURCES = ['script.mjs', 'claude.mjs', 'codex.mjs'];

/** Installs them in `directory`, which is theirs */
export function installFakeAgents(directory: string): FakeAgents {
  for (const name of ['released', 'forgotten']) fs.mkdirSync(path.join(directory, name), { recursive: true });
  for (const name of SOURCES) placeProgram(new URL(name, import.meta.url), path.join(directory, name));
  const journalFile = path.join(directory, 'journal.jsonl');
  return {
    paths: { 'claude-code': path.join(directory, 'claude.mjs'), codex: path.join(directory, 'codex.mjs') },
    journal: () => readJournal(journalFile),
    release: (name) => fs.writeFileSync(path.join(directory, 'released', name), ''),
    hold: (name) => fs.rmSync(path.join(directory, 'released', name)),
    answerOneShotsWith: (answer) => fs.writeFileSync(path.join(directory, 'one-shot-answer'), answer),
    refuseOneShotsWith: (why) => fs.writeFileSync(path.join(directory, 'one-shot-refusal'), why),
    grave: 'dangerously all of it',
    startSlowly: () => fs.writeFileSync(path.join(directory, 'slow-start'), ''),
    signOut: () => fs.writeFileSync(path.join(directory, 'signed-out'), ''),
    forbidBypass: () => fs.writeFileSync(path.join(directory, 'no-bypass'), ''),
    be: (version) => fs.writeFileSync(path.join(directory, 'version'), version),
    forget: (what) => fs.writeFileSync(path.join(directory, 'forgotten', what.replaceAll('/', '-')), ''),
  };
}

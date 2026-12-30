// What is kept of a case that the real programs played: every line, without what is of that run alone. So another recording of
// the same version is the same but for what it does otherwise, and nothing in it says who ran it, or where.
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { readJournal, type AgentId, type JournalEntry } from '../agent-programs.ts';
import { casesIn } from '../recorded-agents.ts';

/** Whoever runs a recording */
export interface Person {
  /** What they and their computer are called, none of which may be in it */
  names: string[];
  home: string;
  /** What their computer is to others, which a program says to whom it is there for */
  host: string;
}

export interface Played {
  /** What was said, as it was written down */
  journal: string;
  /** The folder that all of the case was in, and the address of the stand-in for a model */
  stage: string;
  model: string;
  versions: Record<AgentId, string>;
  person: Person;
  /** Where all of it goes, and what is kept of it: each in a folder by the agent and its version */
  raw: string;
  recorded: string;
}

/** Writes down what was said in a case, where an agent took part in it */
export function writeCase(name: string, { journal, versions, raw, recorded, ...at }: Played): void {
  const entries = readJournal<Partial<JournalEntry>>(journal);
  for (const agent of new Set(entries.flatMap((entry) => entry.agent ?? []))) {
    const folder = path.join(agent, versions[agent]);
    const file = path.join(folder, `${fileNameOf(name)}.jsonl`);
    const write = (to: string, into: string, text: string) => {
      fs.mkdirSync(path.dirname(path.join(to, into)), { recursive: true });
      fs.writeFileSync(path.join(to, into), text);
    };
    write(raw, file, fs.readFileSync(journal, 'utf8'));
    const lines = cleaned(entries, at).map((line) => {
      if (line.length <= LONGEST_LINE) return line;
      const { process, ...said } = JSON.parse(line) as { process: number };
      const text = `${JSON.stringify(said)}\n`;
      const long = path.join('long', `${hashOf(text)}.json`);
      write(recorded, path.join(folder, long), text);
      return JSON.stringify({ process, long });
    });
    write(recorded, file, `${lines.join('\n')}\n`);
  }
}

/** Removes the long lines in the folder of a version that no case has any more: one that was recorded anew may say something else */
export function dropUnnamed(folder: string): void {
  const long = path.join(folder, 'long');
  if (!fs.existsSync(long)) return;
  const named = new Set(casesIn(folder).flatMap((each) => each.long.map((file) => path.basename(file))));
  for (const file of fs.readdirSync(long)) if (!named.has(file)) fs.rmSync(path.join(long, file));
}

/** A name that a folder can have a file by, and no other case has */
function fileNameOf(name: string): string {
  const plain = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return plain.length <= 80 ? plain : `${plain.slice(0, 70)}-${hashOf(name)}`;
}

const hashOf = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 8);

/** The longest a text is kept, but for what the app reads as one: what an agent prints that is asked one thing */
const LONGEST = 500;
/** One that is longer is in a file of its own, which every case names that has it: so what an agent can do is kept once */
const LONGEST_LINE = 2_500;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-([0-9a-f])[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}/g;
/** A day, and a time of it, as they stand in a line or in the name of a file or a folder */
const DATE = /\b(20\d\d)([-/])(\d\d)\2(\d\d)(?:T(\d\d)([:-])(\d\d)\6(\d\d)(\.\d+)?(Z|[+-]\d\d:?\d\d)?)?/g;
/** What a value is called that says how long something took */
const DURATION = /(_ms|Ms|_seconds|[dD]uration)$/;
const DAY_MS = 86_400_000;

/** The lines of a recording. Throws where one of them would say who ran it */
export function cleaned(
  entries: Array<Partial<JournalEntry>>,
  { stage, model, person }: Pick<Played, 'stage' | 'model' | 'person'>,
  now = Date.now(),
): string[] {
  // What is in the stage before the stage itself
  const names = ['project', 'home', 'claude-home', 'codex-home', ''].flatMap((name) =>
    waysToSay(path.join(stage, name)).map((place) => [place, `<${name || 'stage'}>`]),
  );
  const ids = new Map<string, number>();
  const processes = new Map<number, number>();
  const nth = <Key>(numbers: Map<Key, number>, key: Key) => {
    if (!numbers.has(key)) numbers.set(key, numbers.size + 1);
    return numbers.get(key)!;
  };

  /** Whether it is about when this was played, and says nothing else */
  const isNow = (time: number) => Math.abs(time - now) < 2 * DAY_MS;
  const host = new RegExp(`\\b${escaped(person.host)}\\b`, 'g');
  const cleanText = (text: string, longest = LONGEST) => {
    const plain = names
      .reduce((named, [place, name]) => named.replaceAll(place, name), text.replaceAll(model, '<model>'))
      .replace(host, '<computer>')
      .replace(/\bMac OS [\d.]+; \w+/g, 'Mac OS')
      .replace(UUID, (id, version: string) => `00000000-0000-${version}000-8000-${String(nth(ids, id)).padStart(12, '0')}`)
      .replace(DATE, (date, year, dash, month, day, hours, colon, _minutes, _seconds, parts, zone = '') => {
        if (!isNow(Date.UTC(year, month - 1, day))) return date;
        const time = hours === undefined ? '' : `T00${colon}00${colon}00${parts === undefined ? '' : '.000'}${zone}`;
        return `2026${dash}01${dash}01${time}`;
      });
    return plain.length <= longest ? plain : `${plain.slice(0, longest)}… (${plain.length} characters)`;
  };
  const clean = (value: unknown, key = ''): unknown => {
    if (typeof value === 'string') return cleanText(value, key === 'printed' ? Infinity : LONGEST);
    if (typeof value === 'number') {
      if (DURATION.test(key)) return 0;
      if (key === 'pid') return 1;
      if (isNow(value * 1000)) return 1_767_225_600;
      return isNow(value) ? 1_767_225_600_000 : value;
    }
    if (Array.isArray(value)) return value.map((each) => clean(each, key));
    if (typeof value !== 'object' || value === null) return value;
    return Object.fromEntries(Object.entries(value).map(([name, each]) => [cleanText(name), clean(each, name)]));
  };

  const theirs = person.names.map((name) => new RegExp(`\\b${escaped(name)}\\b`, 'i'));
  const places = [person.home, path.dirname(stage)].flatMap(waysToSay);
  return entries.map(({ pid, ...entry }) => {
    const line = JSON.stringify({ ...(pid !== undefined && { process: nth(processes, pid) }), ...(clean(entry) as object) });
    const found = places.find((place) => line.includes(place)) ?? theirs.map((name) => name.exec(line)?.[0]).find(Boolean);
    if (found === undefined) return line;
    const index = line.indexOf(found);
    throw new Error(`"${found}" says who ran this: …${line.slice(Math.max(0, index - 80), index + 80)}…`);
  });
}

const escaped = (text: string) => text.replace(/[^\w\s]/g, '\\$&');

/** A place as the programs may say it: by its whole path, without what a Mac puts before some, and as the name of a folder */
function waysToSay(place: string): string[] {
  const short = place.replace(/^\/private(?=\/)/, '');
  return [...new Set([place, short].flatMap((each) => [each, each.replace(/[^a-zA-Z0-9]/g, '-')]))];
}

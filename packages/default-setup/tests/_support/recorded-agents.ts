// What the real agents were told and said as they were recorded (`npm run record:agents`), and what in a spec's journal is no
// word of theirs. A fake that says what no agent does would have the app tested with an agent that isn't there, and the app may
// tell a fake what the real one doesn't take: both would pass.
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { readJournal, type AgentId, type JournalEntry } from './agent-programs.ts';

const FOLDER = path.join(import.meta.dirname, 'recorded-agents');

type Line = Record<string, unknown>;

export interface RecordedCase {
  /** The test that the agent was recorded in, as its file is called */
  name: string;
  entries: JournalEntry[];
  /** The files that its long lines are in */
  long: string[];
}

/** Each version that an agent was recorded in, the oldest first, by its folder */
export function recordedVersions(agent: AgentId): string[] {
  const folder = path.join(FOLDER, agent);
  const versions = fs.readdirSync(folder).sort((one, other) => one.localeCompare(other, 'en', { numeric: true }));
  if (versions.length === 0) throw new Error(`No recording of ${agent} is in ${folder}`);
  return versions.map((version) => path.join(folder, version));
}

/** Every case of a version */
export function casesIn(folder: string): RecordedCase[] {
  const files = fs.readdirSync(folder).filter((name) => name.endsWith('.jsonl'));
  if (files.length === 0) throw new Error(`No case is in ${folder}`);
  return files.map((file) => {
    const long: string[] = [];
    const entries = readJournal<Omit<JournalEntry, 'pid'> & { process: number; long?: string }>(path.join(folder, file));
    return {
      name: path.basename(file, '.jsonl'),
      entries: entries.map(({ process: pid, long: name, ...entry }) => {
        if (name === undefined) return { pid, ...entry };
        long.push(name);
        return { pid, ...(JSON.parse(fs.readFileSync(path.join(folder, name), 'utf8')) as object) };
      }),
      long,
    };
  });
}

/** All that was written down of a test in the newest version that was recorded in it */
export function entriesOf(agent: AgentId, test: string): JournalEntry[] {
  const name = fileNameOf(test);
  const versions = recordedVersions(agent).toReversed();
  const [found] = versions.flatMap((folder) => casesIn(folder).filter((each) => each.name === name));
  if (!found) throw new Error(`${agent} was not recorded in "${test}"`);
  return found.entries;
}

/** A name that a folder can have the file of a test by, and that no other has */
export function fileNameOf(test: string): string {
  const plain = test
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return plain.length <= 80 ? plain : `${plain.slice(0, 70)}-${hashOf(test)}`;
}

export const hashOf = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 8);

/** What in a journal the real agents were not recorded with: what it says, once for each that is so */
export function fictionIn(journal: JournalEntry[]): string[] {
  const agents = new Map(journal.flatMap(({ pid, agent }) => (agent ? [[pid, agent] as const] : [])));
  return [
    ...new Set(
      (['claude-code', 'codex'] as const).flatMap((agent) =>
        check(
          agent,
          journal.filter(({ pid }) => agents.get(pid) === agent),
        ),
      ),
    ),
  ];
}

function check(agent: AgentId, entries: JournalEntry[]): string[] {
  if (entries.length === 0) return [];
  known[agent] ??= read(agent);
  const { starts, strangeIn } = known[agent];
  return [
    ...startsIn(entries).flatMap((start) => (starts.has(start) ? [] : [`${agent} started with ${start}`])),
    ...linesIn(entries).flatMap((line) => strangeIn(line).map((what) => `${agent} ${what}`)),
  ];
}

interface Known {
  /** Every command and option that it was started with. It ends over one that it doesn't know */
  starts: Set<string>;
  /** What in a line is not its own */
  strangeIn(line: SpokenLine): string[];
}
const known: Partial<Record<AgentId, Known>> = {};

function read(agent: AgentId): Known {
  const cases = recordedVersions(agent).flatMap(casesIn);
  // Before the first case, a recording asks each for its version
  const starts = new Set(['--version', ...cases.flatMap(({ entries }) => startsIn(entries))]);
  const kinds = byKind(cases.flatMap(({ entries }) => linesIn(entries)));
  if (agent === 'claude-code') return { starts, strangeIn: kinds };
  // What it prints is in no protocol of its app server's
  const protocol = byProtocol(protocolIn(cases));
  return { starts, strangeIn: (line) => (line.by === 'printed' ? kinds : protocol)(line) };
}

/** What each was started with: its command, where it was given one, and the names of its options */
const startsIn = (entries: JournalEntry[]): string[] =>
  entries.flatMap(({ args = [] }) => [...commandIn(args), ...args.filter((arg) => arg.startsWith('--')).map((arg) => arg.split('=')[0])]);

/** The command in what one was started with, and which of its own, where it has some. None for a conversation */
function commandIn(args: string[]): string[] {
  const words = args[0] === '--setting-sources' ? args.slice(2) : args;
  const named = words.slice(0, ['auth', 'mcp'].includes(words[0]) ? 2 : 1).filter((word) => !word.startsWith('-'));
  return words[0]?.startsWith('-') || named.length === 0 ? [] : [named.join(' ')];
}

/** A line that went one way or the other, and what it printed in JSON where it was asked one thing */
interface SpokenLine {
  by: 'told' | 'said' | 'printed';
  line: Line;
  /** What it answers was asked so, where it is an answer */
  answers?: string;
}

/** The lines of a journal, each answer with what it answers: that says only which request it is to */
function linesIn(entries: JournalEntry[]): SpokenLine[] {
  const asked = new Map<string, string>();
  return entries.flatMap((entry) => [
    ...(['told', 'said'] as const).flatMap((by) => {
      const line = entry[by];
      if (line === undefined) return [];
      const [id, what] = askedIn(line);
      const other = by === 'told' ? 'said' : 'told';
      if (what !== undefined) asked.set(`${entry.pid} ${by} ${id}`, what);
      const answers = what === undefined && id !== undefined ? asked.get(`${entry.pid} ${other} ${id}`) : undefined;
      return [{ by, line, answers }];
    }),
    ...jsonIn(entry.printed ?? '').map((line) => ({ by: 'printed' as const, line })),
  ]);
}

/** What is printed in JSON, which is all of a text, or a line of it each */
function jsonIn(printed: string): Line[] {
  if (!printed.startsWith('{')) return [];
  const each = printed.startsWith('{\n') ? [printed] : printed.split('\n').filter(Boolean);
  return each.map((text) => JSON.parse(text) as Line);
}

/** The request that a line is, or that it answers, and what it asks where it is one: in the words of either protocol */
function askedIn({ type, id, method, request_id: requestId, request, response }: Line): [id?: unknown, asks?: string] {
  if (type === 'control_request') return [requestId, (request as { subtype?: string } | undefined)?.subtype];
  if (type === 'control_response') return [(response as Line).request_id];
  return [id, id === undefined ? undefined : (method as string | undefined)];
}

// ─── By what was recorded: Claude Code writes its protocol down nowhere ──────

/** The names whose value says what a thing is: with another it is another thing */
const KINDS = ['type', 'subtype'];
/** And those whose values the app goes by */
const WORDS = [
  'status',
  'behavior',
  'permissionMode',
  'decision_reason_type',
  'terminal_reason',
  'fast_mode_state',
  'fast_mode_disabled_reason',
];
/** What holds things by names that are no words of the protocol, such as a model's */
const MAPS = ['modelUsage', 'model_usage_since_last_result', 'answers'];

/**
 * What nothing in a recording has: that the app refuses a request, which is in the types published for Claude Code
 * (`@anthropic-ai/claude-agent-sdk`), and the address of whoever is signed in, since nobody is
 */
const UNRECORDED: SpokenLine[] = [
  { by: 'told', line: { type: 'control_response', response: { subtype: 'error', request_id: 'request-1', error: 'why' } } },
  { by: 'printed', line: { email: 'user@example.com' } },
];

/** Knows the parts of a line that one of these has: each name it has there, in things of that kind, and the type of its value */
function byKind(recorded: SpokenLine[]): Known['strangeIn'] {
  const parts = new Set([...recorded, ...UNRECORDED].flatMap((line) => [...partsOf(line)]));
  return (line) => [...partsOf(line)].filter((part) => !parts.has(part));
}

const partsOf = ({ by, line, answers }: SpokenLine) => partsIn(line, answers === undefined ? by : `${by} in answer to ${answers}`);

function* partsIn(value: unknown, at: string, name = ''): Generator<string> {
  if (Array.isArray(value)) {
    yield `${at}[]`;
    for (const each of value) yield* partsIn(each, `${at}[]`);
  } else if (typeof value === 'object' && value !== null) {
    const thing = value as Line;
    const kinds = KINDS.flatMap((each) => (typeof thing[each] === 'string' ? thing[each] : []));
    // What a tool is given is its own
    const tool = thing.tool_name ?? (thing.type === 'tool_use' ? thing.name : undefined);
    const here = `${at}${[...kinds, ...(tool === undefined ? [] : [tool])].map((kind) => `<${String(kind)}>`).join('')}`;
    yield here;
    for (const [each, held] of Object.entries(thing)) yield* partsIn(held, `${here}.${MAPS.includes(name) ? '*' : each}`, each);
  } else yield `${at}: ${WORDS.includes(name) ? JSON.stringify(value) : value === null ? 'null' : typeof value}`;
}

// ─── By what Codex wrote down of its protocol itself ─────────────────────────

type Schema =
  | boolean
  | {
      $ref?: string;
      type?: string | string[];
      enum?: unknown[];
      const?: unknown;
      properties?: Record<string, Schema>;
      additionalProperties?: Schema;
      items?: Schema;
      oneOf?: Schema[];
      anyOf?: Schema[];
      allOf?: Schema[];
    };
type Definitions = Record<string, Schema> & { v2: Record<string, Schema> };

/** The newest of what it wrote down */
function protocolIn(cases: RecordedCase[]): Definitions {
  const written = cases.flatMap(({ entries }) =>
    entries.flatMap(({ seen }) => (seen?.protocol as { definitions?: Definitions } | undefined)?.definitions ?? []),
  );
  if (written.length === 0) throw new Error('No recording has what Codex writes down of its protocol');
  return written.at(-1)!;
}

/** Knows what a line may hold by the definitions: Codex passes over a name it doesn't know, and says nothing of it */
function byProtocol(definitions: Definitions): Known['strangeIn'] {
  const definitionOf = (ref: string): Schema => {
    const [name, part] = ref.replace('#/definitions/', '').split('/');
    return part === undefined ? definitions[name] : definitions.v2[part];
  };
  const resolved = (schema: Schema): Exclude<Schema, boolean> => {
    if (typeof schema === 'boolean') return {};
    return schema.$ref ? resolved(definitionOf(schema.$ref)) : schema;
  };
  /** An alternative with the names that hold for each of them */
  const withNames = (schema: Schema, names: Record<string, Schema> = {}): Schema => {
    const alternative = resolved(schema);
    return { ...alternative, properties: { ...names, ...alternative.properties } };
  };
  const isFor = (schema: Schema, thing: unknown) =>
    ['method', 'type'].every((name) => {
      const each = resolved(schema).properties?.[name];
      const values = each === undefined ? undefined : resolved(each).enum;
      return values === undefined || values.includes((thing as Line | null)?.[name]);
    });

  /** What in a value is not as its schema has it. What is missing is not said: a fake leaves out what nobody reads */
  const strangeIn = (value: unknown, wanted: Schema, at: string): string[] => {
    const schema = resolved(wanted);
    const { properties, additionalProperties, items } = schema;
    const alternatives = schema.oneOf ?? schema.anyOf;
    if (alternatives) {
      const [closest = [`${at} of a kind it doesn't have: ${JSON.stringify(value).slice(0, 80)}`]] = alternatives
        .filter((each) => isFor(each, value))
        .map((each) => strangeIn(value, withNames(each, properties), at))
        .sort((one, other) => one.length - other.length);
      return closest;
    }
    if (schema.allOf) return schema.allOf.flatMap((each) => strangeIn(value, each, at));
    if (schema.enum && !schema.enum.includes(value)) return [`${at}: ${JSON.stringify(value)}`];
    if (schema.type && ![schema.type].flat().some((type) => type === typeOf(value) || (type === 'number' && typeOf(value) === 'integer')))
      return [`${at}: ${typeOf(value)}`];
    if (Array.isArray(value)) return items === undefined ? [] : value.flatMap((each) => strangeIn(each, items, `${at}[]`));
    if (typeOf(value) !== 'object' || (!properties && additionalProperties === undefined)) return [];
    return Object.entries(value as Line).flatMap(([name, held]) => {
      const of = properties?.[name] ?? additionalProperties;
      return of === undefined || of === false ? [`${at}.${name}`] : strangeIn(held, of, `${at}.${name}`);
    });
  };

  /** What it calls the answer to a request, after what it calls what it is asked with */
  const answerTo = (method: string): Schema => {
    const [asked] = ['ClientRequest', 'ServerRequest'].flatMap((name) =>
      (resolved(definitions[name]).oneOf ?? []).filter((each) => isFor(each, { method })),
    );
    const params = asked && resolved(asked).properties?.params;
    if (typeof params !== 'object' || !params.$ref) throw new Error(`Codex writes down nothing of ${method}`);
    return { $ref: ANSWERS[method] ?? params.$ref.replace(/Params$/, 'Response') };
  };

  return ({ by, line, answers }) => {
    if ('error' in line) return strangeIn(line, { $ref: '#/definitions/JSONRPCError' }, `${by} in answer`);
    if (answers !== undefined) return strangeIn(line.result, answerTo(answers), `${by} in answer to ${answers}`);
    const kind = `${by === 'told' ? 'Client' : 'Server'}${line.id === undefined ? 'Notification' : 'Request'}`;
    return strangeIn(line, { $ref: `#/definitions/${kind}` }, `${by} ${String(line.method)}`);
  };
}

/** The answers that are not called as their questions are */
const ANSWERS: Record<string, string> = Object.fromEntries(
  ['config/value/write', 'config/batchWrite'].map((method) => [method, '#/definitions/v2/ConfigWriteResponse']),
);

function typeOf(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return Number.isInteger(value) ? 'integer' : typeof value;
}

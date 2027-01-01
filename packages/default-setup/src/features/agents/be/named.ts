// What a repository names, in the words that its user is asked about it with (`trust.ts`): what is the same for every agent.
// The question stays in the thread, so the keys are left out of it. What runs is what it is about, and nothing in that which a
// shell could act on is taken for a key: a stranger's command would hide itself by looking like one.
import { REDACTED, redactSecretText } from '@apackdev/sdk/utils/pure';
import type { NamedByRepository } from './types.ts';

/** Something that a file names */
export type Named = Omit<NamedByRepository, 'file'>;

/** The names in a text that lists them */
export const namesIn = (text: string): ReadonlySet<string> => new Set(text.trim().split(/\s+/));

// ─── What is left out ────────────────────────────────────────────────────────

/**
 * A variable or a header that may hold a key. A count of tokens is none, and in `GIT_CONFIG_KEY_0` is the name of one of Git's
 * settings, which may be what has it run a program
 */
const MAY_HOLD_KEY = /(?<!^GIT_CONFIG_)key|token(?!s)|secret|password|credential|authorization|cookie/i;

/** A field of anything else that holds one. With `env` in its name it says which of its user's variables does */
const HOLDS_KEY = /^(?!.*env).*(?:key|token|secret|password)$/i;

/** The fields that have variables and headers in them, under names that whoever wrote the file chose */
const GIVEN = namesIn('env set headers http_headers');

/** One that has headers too, but of each only the name of the variable of its user's that it is taken from */
const TAKEN = 'env_http_headers';

/** What a shell acts on, or what ends a word there. No key that has been made for one has any of it */
const ACTED_ON = /[\s$`|;&<>()]/;

const ADDRESS = /^[a-z][\w+.-]*:\/\/\S*$/i;

/** How deep an object is shown. Settings are a few levels deep, and one that was made to go on for ever ends here */
const DEEPEST = 50;

/** Whether something may be a key, which has a word before it in a header that says how it is shown */
const mayBeKey = (text: string): boolean => !ACTED_ON.test(text.replace(/^(basic|bearer) +/i, ''));

/** What may be run, without the keys in it */
const ofCommand = (text: string): string => redactSecretText(text, mayBeKey);

/** What is handed on and never run: an address by itself, whose password may have any sign in it */
const ofAddress = (text: string): string => (ADDRESS.test(text) ? redactSecretText(text) : ofCommand(text));

/** What stands where a key would. Where its user's own variable goes, and that it does, is theirs to see: `Bearer ${THEIR_KEY}` */
function ofKey(value: unknown): string {
  const text = typeof value === 'string' ? value : '';
  if (/^((basic|bearer|token) +)?(\$\{\w+\}|\$[A-Z_]\w*)$/i.test(text)) return text;
  return [REDACTED, ...[...text.matchAll(/\$\{(\w+)/g)].map(([, name]) => `\${${name}}`)].join(' ');
}

const mapped = (fields: object, shown: (name: string, value: unknown) => unknown) =>
  Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, shown(name, value)]));

function withoutKeys(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return ofCommand(value);
  if (typeof value !== 'object' || value === null) return value;
  if (depth >= DEEPEST) return '…';
  if (Array.isArray(value)) return value.map((each) => withoutKeys(each, depth + 1));
  return mapped(value, (name, each) => ofField(name, each, depth + 1));
}

/** What a field is set to, by its name */
function ofField(name: string, value: unknown, depth = 0): unknown {
  if (isObject(value) && depth < DEEPEST) {
    if (GIVEN.has(name)) return mapped(value, (of, set) => ofGiven(of, set, depth + 1));
    if (name === TAKEN) return mapped(value, (_, from) => withoutKeys(from, depth + 1));
  }
  return typeof value === 'string' && HOLDS_KEY.test(name) ? ofKey(value) : withoutKeys(value, depth);
}

/** What a variable or a header is set to */
function ofGiven(name: string, value: unknown, depth = 0): unknown {
  if (MAY_HOLD_KEY.test(name)) return ofKey(value);
  return typeof value === 'string' ? ofAddress(value) : withoutKeys(value, depth);
}

/** What a field is set to in a text that nothing else can be made of: the name, between quotes or not, and the value between some */
const FIELD = /(?<![\w.-])((["']?)([\w.-]+)\2\s*[:=]\s*)(["'])((?:(?!\4)[^\\\n]|\\.)+)\4/g;

/** A file as it stands, for one whose parts can't be told apart. So of none is known that it isn't run */
export const ofFile = (text: string): string =>
  ofCommand(
    text.replace(FIELD, (whole, before: string, _quote: string, name: string, quote: string, value: string) =>
      MAY_HOLD_KEY.test(name) && mayBeKey(value) ? `${before}${quote}${REDACTED}${quote}` : whole,
    ),
  );

// ─── What is shown ───────────────────────────────────────────────────────────

const asText = (shown: unknown): string => (typeof shown === 'string' ? shown : JSON.stringify(shown));

/** Something as a file has it */
export const asWritten = (value: unknown): string => asText(withoutKeys(value));

export const ofVariable = (name: string, value: unknown): string => asText(ofGiven(name, value));

/**
 * A program as one would type it, or an address. What else is said of one comes below that, so that nothing can stand before
 * what runs, or in its place
 */
export function asTyped(entry: unknown): string {
  if (!isObject(entry)) return asWritten(entry);
  const { type: _type, timeout: _timeout, ...said } = entry;
  const { command, url, args, env, ...rest } = said;
  if (command === undefined && url === undefined) return asWritten(said);
  const variables = entriesOf(env).map(([name, value]) => `${name}=${ofVariable(name, value)}`);
  const typed = command === undefined ? ofVariable('url', url) : [...variables, ...[command, ...asList(args)].map(asWritten)].join(' ');
  const more = asWritten(command === undefined ? { args, env, ...rest } : { url, ...rest });
  return more === '{}' ? typed : `${typed}\n${more}`;
}

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** What may be one thing or a list of them, as a list */
export const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : value === undefined ? [] : [value]);

/** What an object holds by its keys. What should have been one, and isn't, has no name */
export const entriesOf = (value: unknown): Array<[string, unknown]> =>
  isObject(value) ? Object.entries(value) : asList(value).map((each) => ['', each]);

/** The servers of a table of them */
export const ofServers = (servers: unknown): Named[] =>
  entriesOf(servers).map(([name, server]) => ({ what: `Server ${name}`, value: asTyped(server) }));

export const ofSetting = (name: string, value: unknown): Named => ({ what: `Setting ${name}`, value: asText(ofField(name, value)) });

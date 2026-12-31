// What a repository names, in the words that its user is asked about it with (`trust.ts`): what is the same for every agent.
import { REDACTED, redactSecrets } from '@apackdev/sdk/utils/pure';
import type { NamedByRepository } from './types.ts';

/** Something that a file names */
export type Named = Omit<NamedByRepository, 'file'>;

/**
 * A variable that may hold a key. A count of tokens is none, nor is the layout of a keyboard. In `GIT_CONFIG_KEY_0` is the name of
 * one of Git's settings, which may be what has it run a program
 */
const SECRET = /(?<!^GIT_CONFIG_)keys?(?![a-z])|token(?!s)|secret|password|credential/i;

/** The names in a text that lists them */
export const namesIn = (text: string): ReadonlySet<string> => new Set(text.trim().split(/\s+/));

/** A setting's value as a file has it */
export const asWritten = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(redactSecrets(value)));

export const ofVariable = (name: string, value: unknown): string => (SECRET.test(name) ? REDACTED : asWritten(value));

/** A program as one would type it, or an address. Where more than that is said of one, all of it */
export function asTyped(entry: unknown): string {
  if (!isObject(entry)) return asWritten(entry);
  const { type: _type, timeout: _timeout, ...rest } = entry;
  const { command, args, env, url, ...more } = rest;
  const isProgram = command !== undefined && url === undefined;
  const isAddress = url !== undefined && [command, args, env].every((each) => each === undefined);
  if (Object.keys(more).length > 0 || !(isProgram || isAddress)) return asWritten(rest);
  if (isAddress) return asWritten(url);
  const variables = entriesOf(env).map(([name, value]) => `${name}=${ofVariable(name, value)}`);
  return [...variables, asWritten(command), ...asList(args).map(asWritten)].join(' ');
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

export const ofSetting = (name: string, value: unknown): Named => ({ what: `Setting ${name}`, value: asWritten(value) });

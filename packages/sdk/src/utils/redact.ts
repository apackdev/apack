// Keeps API keys out of logs and error reports: a backstop for anything that writes text or data it didn't build
import { isError } from './is-error.ts';

/**
 * Strings shaped like the keys of model providers (OpenAI, Anthropic, Groq, Google) and the tokens of GitHub and GitLab, masked
 * or not, wherever they start after a character that isn't a letter or digit (`foo_sk-…` too). Mistral and Cohere keys have no
 * prefix: text can't tell them from other long tokens, so they're redacted as the values of credential fields below, and by
 * value once the app has used them (the app's `HostRuntime.redaction`).
 */
const KEY_SHAPED = /(?<![A-Za-z0-9])(?:sk-(?:ant-|proj-)?|gsk_|AIza|gh[pousr]_|github_pat_|glpat-)[A-Za-z0-9_\-*.…]{16,}/g;

/** Names of fields whose values are credentials, whatever they hold */
const SECRET_FIELD_NAMES =
  'api[-_]?key|apikey|secret|client[-_]?secret|token|access[-_]?token|refresh[-_]?token|password|authorization|x-api-key';
const SECRET_FIELDS = new RegExp(`^(?:${SECRET_FIELD_NAMES})$`, 'i');

/**
 * A credential field's quoted, non-empty string value in text: printed objects (`apiKey: '…'`, `'x-api-key': '…'`)
 * and JSON (`"apiKey":"…"`). Groups: what comes before the value, then its quote.
 */
const SECRET_FIELD_TEXT = new RegExp(
  String.raw`((?<![A-Za-z0-9_-])(['"]?)(?:${SECRET_FIELD_NAMES})\2\s*:\s*)(['"${'`'}])(?:(?!\3)[^\\\n]|\\.)+\3`,
  'gi',
);

/**
 * A password in an address (`postgres://user:…@host`), after what comes before it. It goes up to the last `@` before the path,
 * as an address is read, so one that holds an `@` itself is found whole. The user's name alone is none
 */
const PASSWORD_IN_ADDRESS = /(:\/\/[^\s/?#:'"`]*:)[^\s/?#"`]+(?=@)/g;

/** What lets whoever sends a header in, as a command says it (`Authorization: Bearer …`), after what comes before it. A word is none */
const IN_HEADER = /(\bauthorization\s*:\s*(?:basic|bearer)\s+)[\w.~+/=-]{16,}/gi;

export const REDACTED = '[redacted]';

/** Objects nested deeper than this are replaced by a marker */
const MAX_DEPTH = 50;

/** The shortest run worth checking against the values the app has used */
const MIN_RUN = 20;

/**
 * What the app says of the key values this process has used, by which redaction knows one in a text. The host owns the values
 * (its secrets store records each one it encrypts or decrypts) and binds this; the SDK only reads it, so nothing can install
 * its own and decide what counts as a secret.
 */
export interface SecretRedaction {
  /** How long the values are, each length once and the longest first: no text of another length is asked about */
  lengths(): readonly number[];
  /** Whether `text` from `from` to `to` is one of them */
  matchesSecret(text: string, from: number, to: number): boolean;
}

/** The app's `HostRuntime.redaction` */
let known: SecretRedaction | undefined;

/**
 * Takes what the app says of the key values it has used, so keys with no recognizable prefix (Mistral, Cohere) are masked
 * too. `bindHost` calls this with the app's `redaction`, and `unbindHost` clears it: the values belong to the host's secrets
 * store, and the only way to decide what counts as one is to be the app. This module is `@apackdev/sdk/utils/pure`, so it
 * reads the bound app through nothing — the binding pushes the check in, which also keeps the engine out of frontend bundles.
 *
 * @internal
 */
export function setSecretRedaction(redaction: SecretRedaction | undefined): void {
  known = redaction;
}

const isRunChar = (code: number): boolean =>
  (code >= 97 && code <= 122) || (code >= 65 && code <= 90) || (code >= 48 && code <= 57) || code === 95 || code === 45 || code === 46; // _ - .

const isSeparator = (code: number): boolean => code === 95 || code === 45 || code === 46;

/**
 * `text` with the key values this process has used replaced, wherever they're printed: a value is found on its own, as
 * part of a longer run (`<key>.`, `prefix_<key>`), and between separators. One pass over the text: from each place where one
 * may begin, only the pieces are looked at that are as long as a value is, so the time grows with the text and no faster,
 * whatever a stranger wrote in it.
 */
function maskKnownValues(text: string): string {
  const lengths = known?.lengths().filter((length) => length >= MIN_RUN) ?? [];
  if (!known || lengths.length === 0) return text;
  let out = '';
  let copiedTo = 0;
  for (let start = 0; start < text.length;) {
    if (!isRunChar(text.charCodeAt(start))) {
      start++;
      continue;
    }
    let end = start;
    while (end < text.length && isRunChar(text.charCodeAt(end))) end++;
    // The run itself, then the pieces its separators cut it into: a key keeps its own characters either way
    for (let from = start; from < end; from = isSeparator(text.charCodeAt(from)) ? from + 1 : nextSeparator(text, from, end)) {
      for (const length of lengths) {
        const to = from + length;
        if (to > end || (to < end && !isSeparator(text.charCodeAt(to))) || !known.matchesSecret(text, from, to)) continue;
        out += text.slice(copiedTo, from) + REDACTED;
        copiedTo = to;
        from = to;
        break;
      }
      if (from >= end) break;
    }
    start = end;
  }
  return copiedTo === 0 ? text : out + text.slice(copiedTo);
}

/** The next separator at or after `from`, else `end` */
function nextSeparator(text: string, from: number, end: number): number {
  let i = from;
  while (i < end && !isSeparator(text.charCodeAt(i))) i++;
  return i;
}

/**
 * `text` with key-shaped strings, the quoted values of credential fields printed in it, the passwords in addresses and headers,
 * and the key values this process has used (the app's `HostRuntime.redaction`), replaced. `isKey` may say of something that
 * stands where a key would that it is none, and it stays: for a text that somebody is to judge, and would have to see that in
 */
export function redactSecretText(text: string, isKey: (found: string) => boolean = () => true): string {
  const hidden = (found: string) => (isKey(found) ? REDACTED : found);
  const afterwards = (whole: string, before: string) => before + hidden(whole.slice(before.length));
  const masked = text
    .replace(SECRET_FIELD_TEXT, (whole, before: string, _nameQuote: string, quote: string) => {
      return `${before}${quote}${hidden(whole.slice(before.length + 1, -1))}${quote}`;
    })
    .replace(KEY_SHAPED, (whole) => hidden(whole))
    .replace(PASSWORD_IN_ADDRESS, afterwards)
    .replace(IN_HEADER, afterwards);
  return maskKnownValues(masked);
}

/**
 * A copy of `value` with key-shaped strings, and the values of credential fields, replaced. Errors become plain objects
 * keeping their name, message, stack, cause, `errors` and own fields (`code`, `errno`, …); a value that contains itself shows a
 * marker where it repeats (a value reached twice by other paths is copied each time), and values nested deeper than
 * `MAX_DEPTH` show a marker too, so deep input never overflows the stack.
 */
export function redactSecrets<T>(value: T): T {
  const ancestors = new WeakSet<object>();
  let depth = 0;
  const visit = (current: unknown): unknown => {
    if (typeof current === 'string') return redactSecretText(current);
    if (current === null || typeof current !== 'object') return current;
    if (current instanceof Date) return new Date(current.getTime());
    if (ancestors.has(current)) return '[Circular Reference]';
    if (depth === MAX_DEPTH) return '[Too deep]';
    ancestors.add(current);
    depth++;
    try {
      if (Array.isArray(current)) return current.map(visit);
      const fields = Object.fromEntries(
        Object.entries(current).map(([key, field]) => [
          key,
          SECRET_FIELDS.test(key) && field !== null && field !== undefined && field !== '' ? REDACTED : visit(field),
        ]),
      );
      if (!isError(current)) return fields;
      // cause, AggregateError.errors, and SuppressedError.error/suppressed are non-enumerable own fields
      const { cause, errors, error, suppressed } = current as Error & {
        cause?: unknown;
        errors?: unknown;
        error?: unknown;
        suppressed?: unknown;
      };
      return {
        name: current.name,
        message: redactSecretText(current.message),
        ...(current.stack && { stack: redactSecretText(current.stack) }),
        ...(cause !== undefined && { cause: visit(cause) }),
        ...(Array.isArray(errors) && { errors: visit(errors) }),
        ...(error !== undefined && { error: visit(error) }),
        ...(suppressed !== undefined && { suppressed: visit(suppressed) }),
        ...fields,
      };
    } finally {
      depth--;
      ancestors.delete(current);
    }
  };
  return visit(value) as T;
}

// Why nothing comes of a turn for now, as Codex says it.
import type { TurnDelay } from '../../types.ts';
import type { CodexErrorKind } from './protocol.ts';

/** What became of a request to its model that it makes again. When that is, it doesn't say */
export function delayOf(kind: CodexErrorKind | null | undefined): TurnDelay {
  const status = statusIn(kind);
  return { kind: 'retry', ...(status && { status }) };
}

/** What the model's API answered, where it did. Of an overload Codex has the name alone */
function statusIn(kind: CodexErrorKind | null | undefined): number | null | undefined {
  if (typeof kind === 'string') return kind === 'serverOverloaded' ? 503 : undefined;
  return kind && Object.values(kind)[0]?.httpStatusCode;
}

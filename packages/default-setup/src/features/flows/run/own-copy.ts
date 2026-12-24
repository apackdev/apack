// What an event carries, as a run's own. A script may change what it is given, while other runs read the same event and
// whoever sent it goes on with it.
import { formatPath } from '../model/paths.ts';
import type { FlowEvent } from './runner.ts';

type Keys = Array<string | number>;

/** Throws for an event that carries more than data, such as a function, naming the event and where in it that is */
export function ownCopy({ name, payload }: FlowEvent): unknown {
  try {
    return structuredClone(payload);
  } catch (error) {
    const { at, value } = findUncopied(payload, [], new Set());
    const kind = typeof value === 'object' ? Object.prototype.toString.call(value).slice('[object '.length, -1) : typeof value;
    throw new Error(`The data of "${name}" includes something that can't be copied: ${formatPath(['event', ...at])} (${kind})`, {
      cause: error,
    });
  }
}

/** The innermost value that can't be copied, in one that can't be for its sake. `seen` ends the search in one that holds itself */
function findUncopied(value: unknown, at: Keys, seen: Set<unknown>): { at: Keys; value: unknown } {
  seen.add(value);
  const held = typeof value === 'object' && value !== null ? Object.entries(value) : [];
  const found = held.find(([, each]) => !seen.has(each) && !isCopied(each));
  if (!found) return { at, value };
  const [key, inner] = found;
  return findUncopied(inner, [...at, Array.isArray(value) ? Number(key) : key], seen);
}

function isCopied(value: unknown): boolean {
  try {
    structuredClone(value);
    return true;
  } catch {
    return false;
  }
}

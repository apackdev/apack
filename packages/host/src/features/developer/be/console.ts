// The console's code, run where the data is: in the app's own process, with what every installed pack declares.
import { performance } from 'node:perf_hooks';
import { runInNewContext } from 'node:vm';
import { installedEars, runQueryCode, runTransactionCode } from '@apackdev/sdk/database-console';
import type { CodeAnswer, CodeRequest } from '../data.ts';

/** How long a query may take, in ms. The process does nothing else until it is done */
const QUERY_TIME = 10_000;
/** How much a limited answer may hold, in characters of JSON */
const ANSWER_LENGTH = 8_000_000;

/** A query was stopped, for holding up the app too long */
export class QueryTooLongError extends Error {
  constructor(ms: number) {
    super(`Stopped after ${ms / 1000} seconds, because everything else in apack waits while a query runs.`);
    this.name = 'QueryTooLongError';
  }
}

export async function runCode({ kind, code, isUnlimited = false, limit }: CodeRequest, queryTime = QUERY_TIME): Promise<CodeAnswer> {
  const scope = { EARS: installedEars() };
  const startedAt = performance.now();
  // A transaction has no limit: stopped inside a write, it would leave the engine believing that its unit is still open
  const result =
    kind === 'transaction'
      ? await runTransactionCode(code, scope)
      : await (isUnlimited ? runQueryCode(code, scope) : withinTime(queryTime, () => runQueryCode(code, scope)));
  const ms = performance.now() - startedAt;
  if (kind === 'query' && isUnrun(result)) {
    throw new Error("This query wasn't run. End it with what it should return: pickAll(), pick([…]), ids(), count() or explain().");
  }
  return { ...answerOf(result, limit), ms };
}

/** Runs `work`, and stops it when it takes too long before it first waits for something: V8 ends the code where it is */
function withinTime<T>(ms: number, work: () => T): T {
  try {
    // oxlint-disable-next-line apack/clock -- it holds this thread, so nothing else here can end it
    return runInNewContext('work()', { work }, { timeout: ms });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw new QueryTooLongError(ms);
    throw error;
  }
}

/** Whether a result is a query that was put together and never asked */
const isUnrun = (result: unknown) =>
  typeof result === 'object' && result !== null && 'pickAll' in result && typeof result.pickAll === 'function';

/** `result` as JSON holds it, and as much of it as fits when there is a `limit` */
function answerOf(result: unknown, limit = Infinity): Omit<CodeAnswer, 'ms'> {
  const most = limit === Infinity ? Infinity : ANSWER_LENGTH;
  const whole = result instanceof Set ? [...result] : result;
  if (!Array.isArray(whole)) {
    const text = JSON.stringify(whole, written);
    if (text === undefined) return {};
    return text.length > most ? { size: text.length } : { result: JSON.parse(text) };
  }
  const items: unknown[] = [];
  let length = 0;
  for (const item of whole.slice(0, limit)) {
    const text = JSON.stringify(item, written) ?? 'null';
    length += text.length;
    if (length > most) return items.length === 0 ? { count: whole.length, size: length } : { result: items, count: whole.length };
    items.push(JSON.parse(text));
  }
  return { result: items, count: whole.length };
}

/** What JSON has no form for: a very large whole number as its digits, a set as a list and a map as an object */
function written(_key: string, value: unknown): unknown {
  if (typeof value === 'bigint') return String(value);
  if (value instanceof Set) return [...value];
  return value instanceof Map ? Object.fromEntries(value) : value;
}

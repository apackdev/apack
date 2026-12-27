import { boundEars } from '@apackdev/sdk/ears';
import { setTestWriteUnitEnforcement, testCalls } from '@apackdev/sdk/testing';

/** Allow direct fixture seeding, then require production write units for the measured writer. */
export function enforceWriterUnits() {
  const previous = setTestWriteUnitEnforcement(true);
  return {
    [Symbol.dispose]() {
      setTestWriteUnitEnforcement(previous);
    },
  };
}

type Method = (...args: unknown[]) => unknown;

/** One read of the data, as it was asked and what it answered */
interface Read {
  /** The query's last step, or `get` or `getField` */
  name: string;
  args: readonly unknown[];
  answer: unknown;
  /** How the database runs what the query asks for, to be asked once nothing is counted any more */
  explain?: () => { rowsScanned: number };
}

/** The steps of a query that read. Every other one answers a query again */
const READS: readonly string[] = [
  'ids',
  'all',
  'first',
  'count',
  'exists',
  'groupBy',
  'groupCounts',
  'hits',
  'outEdges',
  'inEdges',
  'explain',
];

/**
 * Tells `heard` of each read there is until the function it answers is called. The pack's own functions look up what is
 * bound at each call, so what is put in its place here hears them all, whatever steps a query was made of.
 */
function hearReads(heard: (read: Read) => void): () => void {
  const ears = boundEars();
  const originals = Object.getOwnPropertyDescriptors(ears);
  let isInRead = false;
  // A read within another is part of it, as the call report has it
  const tell = (name: string, args: unknown[], ask: () => unknown, explain?: Read['explain']) => {
    if (isInRead) return ask();
    isInRead = true;
    let answer: unknown;
    try {
      return (answer = ask());
    } finally {
      isInRead = false;
      heard({ name, args, answer, explain });
    }
  };
  // Where a query starts, `ids` is what it starts from, and no read
  const query = (asked: object, reads: readonly string[] = READS): object =>
    new Proxy(asked, {
      get(target, name: string) {
        const step: Method = Reflect.get(target, name);
        if (typeof step !== 'function') return step;
        if (!reads.includes(name)) return (...args: unknown[]) => query(step(...args) as object);
        const explain: Read['explain'] = Reflect.get(target, 'explain');
        return (...args: unknown[]) => tell(name, args, () => step(...args), explain);
      },
    });
  const lookups = Object.fromEntries(
    (['get', 'getField'] as const).map((name) => {
      const read = ears[name] as Method;
      return [name, { ...originals[name], value: (...args: unknown[]) => tell(name, args, () => read(...args)) }];
    }),
  );
  Object.defineProperties(ears, { ...lookups, query: { ...originals.query, value: query(ears.query, []) } });
  return () => {
    Object.defineProperties(ears, { query: originals.query, get: originals.get, getField: originals.getField });
  };
}

/** Text as it is written down, in UTF-8 bytes: an answer's size, whichever of the forms a query answers in it has */
const bytesOf = (answer: unknown) => Buffer.byteLength(JSON.stringify(answer instanceof Map ? [...answer] : answer) ?? '');

/** What was heard is held against the call report, which counts for itself: a read that went past would be a free one. */
export function startStorage() {
  const calls = testCalls();
  const queries: NonNullable<Read['explain']>[] = [];
  let heard = 0;
  let answerBytes = 0;
  const off = hearReads(({ answer, explain }) => {
    heard++;
    answerBytes += bytesOf(answer);
    if (explain) queries.push(explain);
  });
  calls.start();
  return () => {
    off();
    const report = calls.stop();
    const { read, unit, write } = report.totals;
    if (heard !== read.calls) throw new Error(`The answers of ${read.calls - heard} of ${read.calls} reads are unavailable`);
    const work = { readCalls: read.calls, units: unit.calls, writeOps: unit.writes + write.writes, answerBytes };
    return { work, report, queries };
  };
}

export function measureStorage<T>(run: () => T) {
  const finish = startStorage();
  let answer: T;
  let result: ReturnType<typeof finish>;
  try {
    answer = run();
  } finally {
    result = finish();
  }
  return { answer, ...result };
}

interface QueryResults {
  /** Rows as they were answered, with the fields that were asked for: none for their ids alone, and `undefined` for all */
  rows(rows: { id: string }[], fields?: readonly string[]): void;
  edges?(edges: { relKind: string }[]): void;
}

/** Hands `results` the rows and the links that `run` reads, a row read twice both times. */
export function withQueryResults<T>(results: QueryResults, run: () => T): T {
  const rows = (found: unknown, fields?: unknown) => results.rows(found as { id: string }[], fields as string[] | undefined);
  const off = hearReads(({ name, args, answer }) => {
    if (answer === null || answer === undefined) return;
    if (name === 'all') rows(answer, args[0]);
    else if (name === 'first') rows([answer], args[0]);
    else if (name === 'get') rows([answer]);
    else if (name === 'getField') rows([{ id: args[0], [args[1] as string]: answer }], [args[1]]);
    else if (name === 'ids')
      rows(
        (answer as string[]).map((id) => ({ id })),
        [],
      );
    else if (name === 'outEdges' || name === 'inEdges') results.edges?.(answer as { relKind: string }[]);
  });
  try {
    return run();
  } finally {
    off();
  }
}

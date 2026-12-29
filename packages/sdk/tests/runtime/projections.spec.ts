// Projections run in the unit of a write that changes what they derive from, and catch up on anything else from what
// the database says changed since each last read: what's derived commits with what caused it, a failure undoes both, a
// write to anything else doesn't run them, and nothing but a first run, a new version or an unknowable answer derives
// everything again, a chunk per unit like any backlog.
// oxlint-disable-next-line apack/test-waits -- the other process has to write between two reads that are synchronous
import { execFileSync } from 'node:child_process';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createEarsEngine, EarsError } from '@elmdb/ears';
import { openDatabase } from '@elmdb/ears/database';
import {
  _openTestDatabase,
  _testData,
  catchUpTestProjections,
  resetTestData,
  startTestRuntime,
  testPacks,
} from '../../src/testing/index.ts';
// oxlint-disable-next-line apack/reserved -- what this tests
import { _installProjections } from '../../src/runtime/projections.ts';
import { destroy, untypedCreate, untypedLink, untypedQuery, untypedUpdate, type AppEars, type EARS } from '../../src/ears/index.ts';
import { _createEars, _factsOf, type UnitOptions } from '../../src/ears/create-ears.ts';
import { onLog } from '../../src/logger/logger.ts';

/** What a projection is made from */
const PAPER = {
  entityTypes: ['Paper'],
  rowRules: {
    Paper: { fields: { name: { type: 'string' }, description: { type: 'string', optional: true } } },
  } as const,
};
startTestRuntime({ ...PAPER, entityTypes: ['Paper', 'Clip'], relationKinds: ['cites'] });

const applied: string[][] = [];
let resets = 0;
let failing = false;
const projection: { from: string[]; version?: number; apply(ids: readonly string[]): void; reset(): void } = {
  from: ['Paper'],
  apply(ids) {
    if (failing) throw new Error('the projection failed');
    applied.push([...ids]);
  },
  reset() {
    if (failing) throw new Error('the projection failed');
    resets++;
  },
};

beforeEach(async () => {
  resetTestData();
  applied.length = 0;
  resets = 0;
  failing = false;
  delete projection.version;
  testPacks.projections.push({ name: 'test/feature/derived', projection });
  // Its first run, out of the way of what each case asks
  untypedCreate('Paper', { name: 'first' });
  await catchUpTestProjections();
  applied.length = 0;
  resets = 0;
});
afterEach(async () => {
  failing = false;
  await catchUpTestProjections();
  testPacks.projections.length = 0;
});

const aPaper = () => untypedCreate('Paper', { name: 'c' });
/** Writes as another process does, or anything else that no projection runs in */
const pastProjections = (write: () => void) => _testData().ears.transact(write, { runBeforeCommit: false });
const papers = () => untypedQuery.of('Paper');
const everyApplied = () => applied.flat();

it('derives everything on its first run, and only what changed after', async () => {
  const fresh: string[] = [];
  testPacks.projections.push({
    name: 'test/feature/fresh',
    projection: {
      ...projection,
      apply: (ids) => {
        fresh.push(...ids);
      },
      reset: () => {
        resets += 10;
      },
    },
  });
  const second = aPaper();
  expect(resets, 'a write applies its own, and leaves a first run to a catch-up').toBe(0);
  await catchUpTestProjections();
  expect(resets).toBe(10);
  expect(new Set(fresh), 'every one, the first included').toEqual(new Set(papers().ids()));
  applied.length = 0;
  untypedUpdate(second, { name: 'renamed' });
  expect(applied).toEqual([[second]]);
});

it('derives everything again a chunk per unit, and a write meanwhile applies its own and is met again', async () => {
  pastProjections(() => {
    for (let i = 0; i < 1200; i++) untypedCreate('Paper', { name: `held ${i}` });
  });
  await catchUpTestProjections();
  projection.version = 2;
  applied.length = 0;
  const passing = catchUpTestProjections();
  const mine = aPaper();
  await passing;
  await catchUpTestProjections();
  expect(resets).toBe(1);
  expect(
    applied.every((chunk) => chunk.length <= 500),
    'no unit applies more than a chunk',
  ).toBe(true);
  expect(new Set(everyApplied()), 'every one, and the write made during it').toEqual(new Set(papers().ids()));
  expect(everyApplied().filter((id) => id === mine).length, 'by the write, and again by the pass').toBeGreaterThanOrEqual(2);
});

it('applies, once through a pass, what changed during it: a destroy of one it had already derived included', async () => {
  pastProjections(() => {
    for (let i = 0; i < 1200; i++) untypedCreate('Paper', { name: `held ${i}` });
  });
  await catchUpTestProjections();
  const [earliest] = papers().ids() as [EARS.EntityId];
  projection.version = 2;
  applied.length = 0;
  const passing = catchUpTestProjections();
  // The pass's first unit resets, and its next applies the earliest chunk, before this runs
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(everyApplied(), 'already derived by the pass').toContain(earliest);
  expect(everyApplied().length, 'and not yet all').toBeLessThan(1000);
  const before = applied.length;
  pastProjections(() => {
    destroy(earliest);
  });
  await passing;
  await catchUpTestProjections();
  expect(applied.slice(before).flat(), 'its destroy, after the pass').toContain(earliest);
});

it('reaches the end of a pass once when it writes the type it derives from, applying each once', async () => {
  pastProjections(() => {
    for (let i = 0; i < 1200; i++) untypedCreate('Paper', { name: `held ${i}` });
  });
  await catchUpTestProjections();
  const count = papers().count();
  const writing: string[] = [];
  const rewriting = {
    from: ['Paper'],
    // What it derives is written back onto what it derives from, as notes write a note's link targets
    apply(ids: readonly string[]) {
      writing.push(...ids);
      if (writing.length > 3 * count) throw new Error('meeting its own writes again');
      for (const id of ids) untypedUpdate(id as EARS.EntityId, { description: 'derived' });
    },
  };
  testPacks.projections.push({ name: 'test/feature/rewriting', projection: rewriting });
  await catchUpTestProjections();
  expect(writing.length, 'each once').toBe(count);
  writing.length = 0;
  await catchUpTestProjections();
  expect(writing, 'and nothing after').toEqual([]);
});

/** Has `around` run each unit of the data while `during` does: a commit that is refused, or meets another process's */
async function withUnits(ears: AppEars, around: <T>(unit: (options?: UnitOptions) => T) => T, during: () => Promise<void>): Promise<void> {
  const { commit } = ears;
  const spy = vi.spyOn(ears, 'commit').mockImplementation((fn, given) => around((options = given) => commit(fn, options)));
  try {
    await during();
  } finally {
    spy.mockRestore();
  }
}

it("takes a chunk's unit for its own only once it commits, so a commit that takes its number after a refusal is applied", async () => {
  pastProjections(() => {
    for (let i = 0; i < 1200; i++) untypedCreate('Paper', { name: `backlog ${i}` });
  });
  let refuse = true;
  // The first chunk refused as it commits, as a full disk would
  const { ears } = _testData();
  await withUnits(
    ears,
    (unit) =>
      !refuse
        ? unit()
        : ears.transact(
            () => {
              refuse = false;
              // The unit around it says what runs before the commit
              unit({});
              throw new Error('the commit was refused');
            },
            { runBeforeCommit: false },
          ),
    () => catchUpTestProjections(),
  );
  expect(applied, 'the chunk ran, and was refused after it').toHaveLength(1);
  applied.length = 0;
  // The next commit takes the number the refused unit would have had
  let later: EARS.EntityId | undefined;
  pastProjections(() => {
    later = aPaper();
  });
  await catchUpTestProjections();
  expect(everyApplied(), "applied, not taken for the projection's own").toContain(later);
});

it('applies in the write what the write changed, and nothing for a write to anything else', () => {
  const second = aPaper();
  expect(applied).toEqual([[second]]);
  untypedCreate('Clip', { title: 'd' });
  expect(applied).toEqual([[second]]);
  expect(resets).toBe(0);
});

it('undoes the write when it fails', () => {
  failing = true;
  expect(() => aPaper()).toThrow('the projection failed');
  expect(papers().count()).toBe(1);
});

it('has nothing to catch up on after writes it ran in', async () => {
  aPaper();
  aPaper();
  applied.length = 0;
  await catchUpTestProjections();
  expect([resets, applied.length]).toEqual([0, 0]);
});

it('catches up on a backlog in chunks, and a write behind one applies only its own', async () => {
  pastProjections(() => {
    for (let i = 0; i < 1200; i++) untypedCreate('Paper', { name: `backlog ${i}` });
  });
  const mine = aPaper();
  expect(applied, 'its own, the backlog left to the catch-up').toEqual([[mine]]);
  applied.length = 0;
  await catchUpTestProjections();
  expect(resets).toBe(0);
  expect(
    applied.every((chunk) => chunk.length <= 500),
    'no unit applies more than a chunk',
  ).toBe(true);
  expect(new Set(everyApplied()).size).toBe(1201);
});

it('derives everything again when its version changes', async () => {
  projection.version = 2;
  await catchUpTestProjections();
  expect(resets).toBe(1);
  expect(everyApplied(), 'every one again').toEqual([...papers().ids()]);
  applied.length = 0;
  await catchUpTestProjections();
  expect([resets, applied.length], 'once').toEqual([1, 0]);
});

it('starts a full pass over that ended with its process, and one left to another process goes on there', async () => {
  const isolated = _openTestDatabase(PAPER);
  const make = (ears: AppEars, count: number) =>
    ears.transact(() => Array.from({ length: count }, (_, i) => ears.create('Paper', { name: `held ${i}` })), { runBeforeCommit: false });
  const ids = make(isolated.ears, 700);
  const first = _installProjections(isolated);
  const passing = first.catchUp();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect([resets, everyApplied().length], 'part of the way').toEqual([1, 500]);

  // Another engine over the same database, as another process has: it takes the pass over, from the start
  applied.length = 0;
  const again = createEarsEngine({ database: openDatabase({ path: isolated.engine.admin.path }) });
  const second = _installProjections({
    engine: again,
    ears: _createEars({ engine: again, rows: _factsOf({ entities: {}, relations: {} }) }),
  });
  const passingAgain = second.catchUp();
  await passing;
  expect([resets, everyApplied().length], 'the first leaves it alone').toEqual([2, 0]);
  await passingAgain;
  expect(resets).toBe(2);
  expect(new Set(everyApplied())).toEqual(new Set(ids));
  applied.length = 0;
  await first.catchUp();
  expect([resets, applied.length], 'and has nothing to do once it is done').toEqual([2, 0]);
  again.admin.close();
});

it('misses no commit of another process that comes while it reads what changed', async () => {
  const { engine } = _testData();
  const id = 'Paper-elsewhere';
  const elsewhere = () =>
    execFileSync(process.execPath, [
      '--input-type=module',
      '-e',
      `import { openEngine } from ${JSON.stringify(import.meta.resolve('@elmdb/ears/database'))};
       openEngine({ path: process.argv[1] }).create('Paper', { name: 'elsewhere', createdAt: 1, updatedAt: 1 }, ${JSON.stringify(id)});`,
      engine.admin.path,
    ]);
  pastProjections(() => {
    aPaper();
  });
  const { changedSince } = engine.admin;
  let isRead = false;
  const reading = vi.spyOn(engine.admin, 'changedSince').mockImplementation((...asked) => {
    const changed = changedSince(...asked);
    if (!isRead) elsewhere();
    isRead = true;
    return changed;
  });
  try {
    await catchUpTestProjections();
    await catchUpTestProjections();
  } finally {
    reading.mockRestore();
  }
  expect(papers().ids()).toContain(id);
  expect(everyApplied()).toContain(id);
});

it('keeps up with what it does not follow, so that it can be told what it missed later', async () => {
  const { engine, ears } = _testData();
  const behind = () =>
    engine.lastCommit() - (engine.admin.cursor('projection:test/feature/derived').value!.position as { sequence: number }).sequence;
  for (let i = 0; i < 1100; i++) ears.create('Clip', { title: 'd' });
  // By itself, once the writes gave the turn back
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(behind()).toBeLessThan(200);
  expect([resets, applied.length], 'without deriving anything').toEqual([0, 0]);
  const now = engine.lastCommit();
  await catchUpTestProjections();
  expect(engine.lastCommit(), 'and writes nothing when it is close').toBe(now);
});

it('hears a relation at either end, and a destroy', async () => {
  const [a, b] = [aPaper(), aPaper()];
  applied.length = 0;
  pastProjections(() => {
    untypedLink(a, 'cites', b);
  });
  await catchUpTestProjections();
  expect(everyApplied().sort()).toEqual([a, b].sort());
  applied.length = 0;
  pastProjections(() => {
    destroy(b);
  });
  await catchUpTestProjections();
  expect(everyApplied()).toContain(b);
});

it('keeps catching up the others when one fails, and its cursor where it was', async () => {
  const other = { ...projection, apply: () => {} };
  testPacks.projections.push({ name: 'test/feature/other', projection: other });
  failing = true;
  pastProjections(() => {
    aPaper();
  });
  await expect(catchUpTestProjections()).resolves.toBeUndefined();
  failing = false;
  applied.length = 0;
  await catchUpTestProjections();
  expect(applied.length, 'the one that failed still had it to apply').toBe(1);
});

/** What is logged as an error while `during` runs */
async function errorsOf(during: () => Promise<void>): Promise<string[]> {
  const logged: string[] = [];
  const offLog = onLog((event) => {
    if (event.level === 'error') logged.push(event.message);
  });
  const printed = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await during();
  } finally {
    offLog();
    printed.mockRestore();
  }
  return logged;
}

it('stops catching up without a word when the database is closed, at the first projection that finds it so', async () => {
  const isolated = _openTestDatabase(PAPER);
  const runner = _installProjections(isolated);
  testPacks.projections.push({ name: 'test/feature/second', projection: { ...projection } });
  let units = 0;
  const logged = await errorsOf(() =>
    withUnits(
      isolated.ears,
      (unit) => {
        units++;
        return unit();
      },
      async () => {
        isolated.engine.admin.close();
        await runner.catchUp();
      },
    ),
  );
  expect([units, logged]).toEqual([1, []]);
});

it('refuses installing projections twice on the same engine', () => {
  const isolated = _openTestDatabase(PAPER);
  _installProjections(isolated);
  expect(() => _installProjections(isolated)).toThrow(/already installed/i);
});

it('runs a chunk again at once when another process committed under it, and says nothing of it', async () => {
  const created = [aPaper(), aPaper()];
  applied.length = 0;
  pastProjections(() => {
    untypedUpdate(created[0]!, { name: 'retry-1' });
    untypedUpdate(created[1]!, { name: 'retry-2' });
  });
  const conflicts = (['CURSOR_MOVED', 'WRITE_CONFLICT'] as const).map((code) => new EarsError(code, `simulated ${code}`));
  const logged = await errorsOf(() =>
    withUnits(
      _testData().ears,
      (unit) => {
        const conflict = conflicts.shift();
        if (conflict) throw conflict;
        return unit();
      },
      () => catchUpTestProjections(),
    ),
  );
  expect([conflicts, logged]).toEqual([[], []]);
  expect(everyApplied()).toEqual(expect.arrayContaining(created));
});

it('gives a chunk up after eight conflicts in a row, says so once, and lets the other projections catch up', async () => {
  const otherApplied: string[] = [];
  testPacks.projections.push({
    name: 'test/feature/other',
    projection: { from: ['Paper'], apply: (ids) => void otherApplied.push(...ids) },
  });
  const item = aPaper();
  otherApplied.length = 0;
  pastProjections(() => untypedUpdate(item, { name: 'starved' }));
  let attempts = 0;
  const logged = await errorsOf(() =>
    withUnits(
      _testData().ears,
      (unit) => {
        if (attempts === 9) return unit();
        attempts++;
        throw new EarsError('CURSOR_MOVED', 'another process again');
      },
      () => catchUpTestProjections(),
    ),
  );
  expect(attempts, 'once, and eight times more').toBe(9);
  expect(logged).toHaveLength(1);
  expect(otherApplied).toContain(item);
});

it('hears in the same unit what the ones before it wrote, and not what those after it or itself did', () => {
  const heard: Record<string, string[][]> = { first: [], second: [] };
  const made: EARS.EntityId[] = [];
  testPacks.projections.length = 0;
  const making = (name: string) => ({
    name: `test/feature/${name}`,
    projection: {
      from: ['Paper'],
      apply(ids: readonly string[]) {
        heard[name]!.push([...ids]);
        if (heard[name]!.length === 1) made.push(untypedCreate('Paper', { name: `made by ${name}` }));
      },
    },
  });
  testPacks.projections.push(making('first'), making('second'));
  const written = aPaper();
  expect(heard).toEqual({ first: [[written]], second: [[written, made[0]]] });
});

it('preserves projection own-units when inWrite rolls back in beforeCommit and clears them only after commit', async () => {
  const seenByA: string[][] = [];
  let createdByA: EARS.EntityId | undefined;
  let failB = false;

  testPacks.projections.length = 0;
  // On its first pass, proj-a writes a paper (`createdByA`) in unit `here` while its cursor
  // lands at `{ sequence: began }` (< `here`) and `here` is recorded in proj-a's `own` set.
  testPacks.projections.push({
    name: 'test/feature/proj-a',
    projection: {
      from: ['Paper'],
      apply(ids) {
        seenByA.push([...ids]);
        if (!createdByA) {
          createdByA = untypedCreate('Paper', { name: 'written-by-proj-a' });
        }
      },
      reset() {},
    },
  });
  testPacks.projections.push({
    name: 'test/feature/proj-b',
    projection: {
      from: ['Paper'],
      apply() {
        if (failB) throw new Error('proj-b failed in beforeCommit');
      },
      reset() {},
    },
  });

  await catchUpTestProjections();
  expect(createdByA).toBeDefined();
  seenByA.length = 0;

  // Trigger a write where proj-a runs inWrite (skipping createdByA via `own` and deferring `own.clear()`)
  // and proj-b throws in the same beforeCommit, rolling back the transaction.
  failB = true;
  expect(() => {
    aPaper();
  }).toThrow('proj-b failed in beforeCommit');

  // After rollback, `own` must STILL contain `here` so proj-a does not re-apply `createdByA` on the next committed write.
  failB = false;
  seenByA.length = 0;
  const committed = aPaper();
  expect(seenByA.flat()).toContain(committed);
  expect(seenByA.flat(), 'own unit must survive rolled-back inWrite').not.toContain(createdByA);
});

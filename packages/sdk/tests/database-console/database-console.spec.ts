// The console's code runners, which the Developer page and `apack db query`/`exec` share
import * as os from 'node:os';
import { beforeEach, describe, expect, it } from 'vitest';
import { trash, untypedCreate, untypedLink, untypedQuery } from '@apackdev/sdk/ears';
import { onLog } from '../../src/logger/index.ts';
import {
  consoleEars,
  installedEars,
  READ_HELPER_NAMES,
  runQueryCode,
  runTransactionCode,
  WRITE_HELPER_NAMES,
} from '../../src/database-console/index.ts';
import { testPacks } from '../../src/testing/packs.ts';
import { resetTestData, startTestRuntime } from '../../src/testing/index.ts';

process.env.APACK_ENV ??= 'test';
process.env.APACK_USER_DATA_DIR ??= os.tmpdir();
const MEMO_ROWS = { Memo: { fields: { label: { type: 'string', optional: true } } } } as const;
startTestRuntime({ entityTypes: ['Memo'], relationKinds: ['contains'], rowRules: MEMO_ROWS });

beforeEach(() => resetTestData());

const labels = () =>
  untypedQuery
    .of('Memo')
    .all(['label'])
    .map(({ label }) => label);
const scope = { EARS: { Entity: { Memo: 'Memo' }, RelKind: {} } };
/** Every helper is an operation, but those that hold some */
const typeOf = (helper: string) => (['engineCalls', 'query'].includes(helper) ? 'object' : 'function');

describe('the helpers console code sees', () => {
  // Spelled out, so adding or moving one is a deliberate change: the Developer page and
  // `apack db query`/`exec` rest on what a query can and cannot reach
  it('gives a query these, and nothing that writes', async () => {
    expect([...READ_HELPER_NAMES].sort()).toEqual(['catalog', 'engineCalls', 'get', 'getField', 'query']);
    for (const name of READ_HELPER_NAMES) {
      await expect(runQueryCode(`return typeof ${name}`, scope), name).resolves.toBe(typeOf(name));
    }
  });

  it('gives a transaction the write helpers as well', async () => {
    expect([...WRITE_HELPER_NAMES].sort()).toEqual([
      'create',
      'destroy',
      'link',
      'restore',
      'trash',
      'unlink',
      'unlinkAll',
      'update',
      'upsert',
    ]);
    for (const name of [...READ_HELPER_NAMES, ...WRITE_HELPER_NAMES]) {
      await expect(runTransactionCode(`return typeof ${name}`, scope), name).resolves.toBe(typeOf(name));
    }
  });
});

describe('runQueryCode', () => {
  it("returns what the code returns, reading the app's data and the EARS it is given", async () => {
    untypedCreate('Memo', { id: 'Memo-1', label: 'Main' });
    await expect(runQueryCode('return query.of(EARS.Entity.Memo).all().map((f) => f.label)', scope)).resolves.toEqual(['Main']);
    await expect(runQueryCode('return get("Memo-1")?.label', scope)).resolves.toBe('Main');
  });

  it("can't write: every write helper is undefined, and the error is the code's", async () => {
    for (const name of WRITE_HELPER_NAMES) {
      await expect(runQueryCode(`return ${name}`, scope)).rejects.toThrow(new Error(`${name} is not defined`));
    }
    expect(untypedQuery.of('Memo').ids()).toEqual([]);
  });

  it('refuses blank code rather than answering undefined', async () => {
    // Whitespace alone is a function body that returns nothing, which would read as a query that found nothing
    for (const blank of ['', '   ', '\n\t ']) {
      await expect(runQueryCode(blank, scope)).rejects.toThrow('No code to run');
      await expect(runTransactionCode(blank, scope)).rejects.toThrow('No code to run');
    }
  });
});

describe('runTransactionCode', () => {
  it('writes with the write helpers and reads with the read helpers', async () => {
    const id = await runTransactionCode("const id = create(EARS.Entity.Memo, { label: 'New' }); return get(id)?.label", scope);
    expect(id).toBe('New');
    expect(untypedQuery.of('Memo').ids()).toHaveLength(1);
  });

  it('keeps none of its writes when it throws part way, and prefixes its error', async () => {
    await expect(runTransactionCode("create(EARS.Entity.Memo, { label: 'Lost' }); throw new Error('boom')", scope)).rejects.toThrow(
      'Transaction failed: boom\n  Nothing it wrote was kept: a transaction is undone as a whole.',
    );
    expect(untypedQuery.of('Memo').ids()).toEqual([]);
  });

  it('refuses code that would split the unit: an await, or a returned promise, keeping nothing', async () => {
    await expect(runTransactionCode("await 1; create(EARS.Entity.Memo, { label: 'Lost' })", scope)).rejects.toThrow(/^Transaction failed:/);
    await expect(runTransactionCode("create(EARS.Entity.Memo, { label: 'Lost' }); return Promise.resolve(3)", scope)).rejects.toThrow(
      /^Transaction failed: transaction code must be synchronous, and this returned a promise/,
    );
    expect(untypedQuery.of('Memo').ids()).toEqual([]);
  });

  describe('code that runs after its unit ended', () => {
    const MEMO = "{ label: 'Late' }";

    /** Runs `run`, lets what it left behind run, and answers the errors logged about it: none means nothing ran late */
    async function lateErrors(run: () => Promise<unknown>): Promise<string[]> {
      const errors: string[] = [];
      const stop = onLog((event) => {
        if (event.level === 'error' && event.source === 'database-console') errors.push(event.message);
      });
      await run().catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 0));
      stop();
      return errors;
    }

    it('writes nothing from a returned promise, and says so', async () => {
      const code = `return (async () => { create(EARS.Entity.Memo, { label: 'Early' }); await 0; create(EARS.Entity.Memo, ${MEMO}); })()`;
      const errors = await lateErrors(async () => {
        await expect(runTransactionCode(code, scope)).rejects.toThrow('this returned a promise.\n  Nothing it wrote was kept');
      });
      expect(errors).toEqual([expect.stringContaining('create ran after its transaction ended')]);
      expect(untypedQuery.of('Memo').ids()).toEqual([]);
    });

    it('writes nothing from an async function it did not return, whose code still succeeds', async () => {
      const errors = await lateErrors(async () => {
        await expect(
          runTransactionCode(`(async () => { await 0; create(EARS.Entity.Memo, ${MEMO}); })(); return 'ok'`, scope),
        ).resolves.toBe('ok');
      });
      expect(errors).toEqual([expect.stringContaining('create ran after its transaction ended')]);
      expect(untypedQuery.of('Memo').ids()).toEqual([]);
    });

    it('writes nothing from a timer, so "nothing was kept" is true of code that threw', async () => {
      const errors = await lateErrors(async () => {
        await expect(
          runTransactionCode(`setTimeout(() => create(EARS.Entity.Memo, ${MEMO}), 0); throw new Error('boom')`, scope),
        ).rejects.toThrow('Nothing it wrote was kept');
      });
      expect(errors).toEqual([expect.stringContaining('create ran after its transaction ended')]);
      expect(untypedQuery.of('Memo').ids()).toEqual([]);
    });

    it('writes nothing with any of the helpers, and answers nothing', async () => {
      const [from, to] = [untypedCreate('Memo', { label: 'From' }), untypedCreate('Memo', { label: 'To' })];
      untypedLink(from, 'contains', to);
      const code = `setTimeout(() => { globalThis.lateAnswers = [
        upsert('Memo', { id: '${from}', label: 'Late' }), update('${from}', { label: 'Late' }), trash('${from}'), restore('${from}'),
        destroy('${from}'), link('${to}', 'contains', '${from}'), unlink('${from}', 'contains', '${to}'), unlinkAll('${from}'),
      ]; }, 0); return 1`;
      const errors = await lateErrors(() => runTransactionCode(code, scope));
      expect(errors.map((message) => message.split(' ran after')[0])).toEqual(WRITE_HELPER_NAMES.filter((name) => name !== 'create'));
      expect((globalThis as { lateAnswers?: unknown[] }).lateAnswers).toEqual(Array.from({ length: 8 }));
      delete (globalThis as { lateAnswers?: unknown }).lateAnswers;
      expect(labels()).toEqual(['From', 'To']);
      expect(untypedQuery.ids([from, to]).outEdges('contains')).toMatchObject([{ sourceId: from, targetId: to }]);
    });
  });
});

describe('engineCalls', () => {
  it("refuses in an app that doesn't count its calls, naming what it is for", async () => {
    // The test runtime is no development app: it binds no diagnostics
    await expect(runQueryCode('return engineCalls.report()', scope)).rejects.toThrow(/development app/);
  });
});

describe('catalog', () => {
  it('counts the rows of each entity, those in the trash too, and names their fields and the links there may be', async () => {
    untypedCreate('Memo', { label: 'a' });
    trash(untypedCreate('Memo', { label: 'b' }));
    await expect(runQueryCode('return catalog()', scope)).resolves.toEqual({
      types: [{ name: 'Memo', count: 2, fields: ['createdAt', 'label', 'trashedAt', 'updatedAt'] }],
      relations: ['contains'],
    });
  });
});

// Console code queries the whole database, so it names every installed pack's entity types, whichever pack runs the
// console: the Developer page and `apack db` read the same names
describe('the EARS console code sees', () => {
  it('names the entity types and relation kinds that are declared', () => {
    expect(consoleEars({ entities: { Memo: 'Memo' }, relKinds: { MENTIONS: 'mentions' } })).toMatchObject({
      Entity: { Memo: 'Memo' },
      RelKind: { MENTIONS: 'mentions' },
    });
  });

  it("names a registered pack's entity type, not only the pack whose console it is", async () => {
    startTestRuntime({ entityTypes: ['Memo', 'Note'], rowRules: MEMO_ROWS });
    expect(() => (installedEars() as { Entity: Record<string, string> }).Entity.Memo).toThrow(/not an entity type/);

    // As the pack's registration declares it
    testPacks.earsEntities.set('Memo', 'Memo');
    untypedCreate('Memo', { id: 'Memo-1', label: 'theirs' });
    untypedCreate('Note', { id: 'Note-1' });

    await expect(runQueryCode('return EARS.Entity.Memo', { EARS: installedEars() })).resolves.toBe('Memo');
    await expect(runQueryCode('return query.of(EARS.Entity.Memo).ids()', { EARS: installedEars() })).resolves.toEqual(['Memo-1']);

    // `Note` has rows and no pack declares it. Read as `undefined` it would be an unknown type with no name in the
    // error, so the namespace refuses it by the name that was asked for
    await expect(runQueryCode('return query.of(EARS.Entity.Note).ids()', { EARS: installedEars() })).rejects.toThrow(
      '"Note" is not an entity type this database can account for',
    );
  });
});

describe('a name the database cannot account for', () => {
  beforeEach(() => {
    startTestRuntime({ entityTypes: ['Memo'] });
    testPacks.earsEntities.set('Memo', 'Memo');
    testPacks.earsRelKinds.set('MENTIONS', 'mentions');
  });

  const ears = () => installedEars() as Record<string, Record<string, string>>;

  it('says what is known, and what would supply the rest', () => {
    expect(() => ears().Entity.Bookmark).toThrow(/^"Bookmark" is not an entity type this database can account for\./);
    expect(() => ears().Entity.Bookmark).toThrow(/Known: .*\bMemo\b/);
    expect(() => ears().RelKind.REFERENCES).toThrow('"REFERENCES" is not a relation kind this database can account for');

    const withHint = consoleEars({ entities: { Memo: 'Memo' }, relKinds: {} }, { hint: 'Try --schema-from.' }) as Record<
      string,
      Record<string, string>
    >;
    expect(() => withHint.Entity.Bookmark).toThrow('Try --schema-from.');
  });

  // `db script` is handed this object raw, so everything a script does with it has to keep working
  it('can still be enumerated, spread and serialised', () => {
    const EARS_SCOPE = ears();
    expect(Object.keys(EARS_SCOPE.Entity)).toContain('Memo');
    expect({ ...EARS_SCOPE.Entity }.Memo).toBe('Memo');
    expect(JSON.parse(JSON.stringify(EARS_SCOPE.Entity)).Memo).toBe('Memo');
    expect(() => JSON.stringify(EARS_SCOPE)).not.toThrow();
    expect(Object.entries(EARS_SCOPE.RelKind).map(([name]) => name)).toContain('MENTIONS');
  });

  // Asking whether a name is there is a question, and awaiting a result must not look like asking for one
  it('answers a probe rather than throwing', async () => {
    expect('Bookmark' in ears().Entity).toBe(false);
    expect('Memo' in ears().Entity).toBe(true);
    await expect(Promise.resolve(ears().Entity)).resolves.toBeDefined();
  });
});

// services.runHistory: one implementation over the run history's database — the app's, opened by `openRunHistory`, and
// the test runtime's in a temporary directory — so every case runs against both, and the test double can't drift from
// what the app runs
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import {
  _bindEars,
  _registerWritingWork,
  afterCommit,
  transact,
  untypedCreate,
  untypedQuery,
  WriteInsideUnitError,
  WROTE_INSIDE_A_STEP,
  type EARS,
} from '@apackdev/sdk/ears';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import type { RunHistory, RunNode, RunNodeId, RunNodeStart } from '@apackdev/sdk/services';
import { _openTestRunHistory } from '@apackdev/sdk/testing';
import { openRunHistory, type OpenStore } from '../../src/database/open.ts';
import { createRunHistory, RUN_HISTORY_RETENTION_MS } from '../../src/services/run-history.ts';
import { openNotes } from '../_support/notes-database.ts';

/** What lets a plain Node process run this package's source */
const TSX = pathToFileURL(createRequire(import.meta.url).resolve('tsx/esm')).href;

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'run-history-'));
const open: Array<Pick<OpenStore, 'engine'>> = [];
afterEach(() => {
  _bindEars(undefined);
  for (const { engine } of open.splice(0)) engine.admin.close();
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

/** The app's run history at a directory of its own */
const onDisk = (dir = path.join(fs.mkdtempSync(path.join(root, 'case-')), 'run-history')): OpenStore => {
  const runs = openRunHistory(dir);
  open.push(runs);
  return runs;
};

/** The app's data at a directory of its own, beside the run history, bound as the app binds it */
function bindNotes(dir = path.join(fs.mkdtempSync(path.join(root, 'case-')), 'data')): void {
  const data = openNotes(dir);
  open.push(data);
  _bindEars(data.ears);
}
const notes = () =>
  untypedQuery
    .of('Note')
    .all()
    .map(({ title }) => title);

const STORES: Record<string, () => RunHistory> = {
  'on disk': () => createRunHistory(onDisk().ears),
  'of the test runtime': () => {
    const runs = _openTestRunHistory();
    open.push(runs);
    return createRunHistory(runs.ears);
  },
};

/** Starts a node and returns its id */
function node(history: RunHistory, fields: { kind: RunNode['kind'] } & Record<string, unknown>): RunNodeId {
  return history.start({ label: fields.kind, ...fields } as RunNodeStart).id;
}

let made = 0;
/** A node as a run long ago left it, written to the database directly: times a running app would never give it */
function recorded(
  runs: OpenStore,
  fields: { kind: RunNode['kind']; startedAt: number; parentId?: RunNodeId } & Record<string, unknown>,
): RunNodeId {
  const id = `RunNode-old${String(made++).padStart(6, '0')}` as RunNodeId;
  const parent = fields.parentId === undefined ? undefined : runs.ears.get(fields.parentId as unknown as EARS.EntityId);
  runs.ears.create('RunNode', {
    label: fields.kind,
    status: 'completed',
    ...fields,
    id: id as unknown as EARS.EntityId,
    rootId: (parent?.rootId as string | undefined) ?? id,
  });
  return id;
}

describe.each(Object.keys(STORES))('the run history %s', (where) => {
  const fresh = STORES[where];

  it('builds a tree with each node once, under its own parent', () => {
    const history = fresh();
    const session = node(history, { kind: 'flow' });
    const nested = node(history, { kind: 'flow', parentId: session });
    const s1 = node(history, { kind: 'step', parentId: nested });
    const s2 = node(history, { kind: 'step', parentId: s1 });
    const s3 = node(history, { kind: 'step', parentId: s2 });
    const shape = (tree: { id: string; children: unknown[] }): unknown => [tree.id, (tree.children as (typeof tree)[]).map(shape)];
    // A chain, not a fan: each node appears once, under the node it ran under
    expect(shape(history.tree(nested)!)).toEqual([nested, [[s1, [[s2, [[s3, []]]]]]]]);
    expect(history.get(s3)?.rootId).toBe(session);
  });

  it("lists a node's children in the order they began, and pages them", () => {
    const history = fresh();
    const parent = node(history, { kind: 'flow' });
    const children = Array.from({ length: 4 }, () => node(history, { kind: 'step', parentId: parent }));
    expect(history.findChildren(parent).map((child) => child.id)).toEqual(children);
    expect(history.findChildren(parent, { limit: 2, cursor: children[1] }).map((child) => child.id)).toEqual(children.slice(2));
    expect(history.findChildren(parent, { reverse: true, limit: 1 }).map((child) => child.id)).toEqual([children[3]]);
  });

  it('finds flow runs newest first, of one flow or of every flow', () => {
    const history = fresh();
    const first = node(history, { kind: 'flow', flowId: 'Flow-a' });
    node(history, { kind: 'step', parentId: first });
    const second = node(history, { kind: 'flow', flowId: 'Flow-b' });
    expect(history.findRuns({ flowId: 'Flow-a' }).map((run) => run.id)).toEqual([first]);
    expect(history.findRuns().map((run) => run.id)).toEqual([second, first]);
    // What a record carries only to be found by is not part of the node
    expect(Object.keys(history.get(first)!)).not.toContain('runOf');
  });

  it('finds of every flow the runs no other run started, as many as were asked for and from where the last page ended', () => {
    const history = fresh();
    const roots = Array.from({ length: 4 }, () => {
      const root = node(history, { kind: 'flow', flowId: 'my-pack/greet' });
      const step = node(history, { kind: 'step', parentId: root });
      for (let nested = 0; nested < 3; nested++) node(history, { kind: 'flow', flowId: 'my-pack/log', parentId: step });
      return root;
    }).reverse();
    expect(history.findRuns().map((run) => run.id)).toEqual(roots);
    expect(history.findRuns({ limit: 2 }).map((run) => run.id)).toEqual(roots.slice(0, 2));
    expect(history.findRuns({ limit: 2, cursor: roots[1] }).map((run) => run.id)).toEqual(roots.slice(2));
    expect(history.findRuns({ flowId: 'my-pack/log' })).toHaveLength(12);
  });

  it('finds the runs that go on, of every flow or of one, without the steps and the runs within them', () => {
    const history = fresh();
    const [over, going, other] = ['Flow-a', 'Flow-a', 'Flow-b'].map((flowId) => node(history, { kind: 'flow', flowId }));
    const step = node(history, { kind: 'step', parentId: going });
    const within = node(history, { kind: 'flow', flowId: 'Flow-b', parentId: step });
    history.finish(over!, 'completed');
    const found = (of: Parameters<RunHistory['findRuns']>[0]) => history.findRuns(of).map((run) => run.id);
    expect(found({ status: 'active' })).toEqual([other, going]);
    expect(found({ status: 'active', limit: 1 })).toEqual([other]);
    expect(found({ status: 'active', flowId: 'Flow-b' })).toEqual([within, other]);
    expect(found({ status: 'completed' })).toEqual([over]);
  });

  it('keeps what started a run and what a step said, answered or failed with', () => {
    const history = fresh();
    const run = history.start({
      kind: 'flow',
      label: 'Greet',
      flowId: 'my-pack/greet',
      triggerId: 'start',
      event: { name: 'thread.created', payload: { title: 'x'.repeat(20_000) } },
    });
    expect(run).toMatchObject({ event: { name: 'thread.created', payload: { title: { _truncated: true } } } });
    const [said, failed, stopped] = ['say', 'fail', 'wait'].map(
      (stepId) => history.start({ kind: 'step', label: stepId, stepId, type: 'action', parentId: run.id }).id,
    );
    history.update(said!, { input: { words: 'hi' }, progress: 'Half way' });
    history.finish(said!, 'completed', { result: 'Said hi' });
    history.finish(failed!, 'failed', { error: 'No voice' });
    history.finish(stopped!, 'stopped');
    // It ended: what comes after is nobody's
    history.update(said!, { progress: 'Still talking' });
    history.finish(stopped!, 'completed', { result: 'late' });
    expect(history.tree(run.id)!.children).toMatchObject([
      { stepId: 'say', status: 'completed', input: { words: 'hi' }, progress: 'Half way', result: 'Said hi' },
      { stepId: 'fail', status: 'failed', error: 'No voice' },
      { stepId: 'wait', status: 'stopped' },
    ]);
    expect(history.get(stopped!)).not.toHaveProperty('result');
  });

  it('runs a read of it again after a write that changes the answer', async () => {
    const history = fresh();
    const heard: string[][] = [];
    const watching = history.watch(
      () => history.findRuns().map((run) => run.label),
      (labels) => heard.push(labels),
    );
    await watching.caughtUp({ soon: true });
    const run = node(history, { kind: 'flow', label: 'Greet' });
    await watching.caughtUp({ soon: true });
    history.update(run, { progress: 'Half way' });
    await watching.caughtUp({ soon: true });
    expect(heard).toEqual([[], ['Greet']]);
    watching.stop();
  });

  // What a flow and a step do runs in the bus, which asks a unit of every write
  it('is written where a write has to be in a unit', () => {
    const history = STORES[where]!();
    const forget = _registerWritingWork(() => ({ needsUnits: true, isOver: false }));
    try {
      const run = node(history, { kind: 'flow' });
      history.update(run, { progress: 'half' });
      history.finish(run, 'completed');
      expect(history.get(run)).toMatchObject({ status: 'completed', progress: 'half' });
    } finally {
      forget();
    }
  });

  it('refuses by name each write inside a unit of the app’s data, and keeps none', () => {
    bindNotes();
    const history = fresh();
    const run = node(history, { kind: 'flow' });
    const writes: Partial<Record<keyof RunHistory, () => unknown>> = {
      start: () => history.start({ kind: 'flow', label: 'Another' }),
      update: () => history.update(run, { progress: 'half' }),
      finish: () => history.finish(run, 'completed'),
      stopActive: () => history.stopActive(),
      prune: () => history.prune({ before: Number.MAX_SAFE_INTEGER }),
    };
    for (const [name, write] of Object.entries(writes)) {
      expect(() => transact(write), name).toThrow(WriteInsideUnitError);
      expect(() => transact(() => transact(write)), name).toThrow(`${WROTE_INSIDE_A_STEP}: Cannot call runHistory.${name}()`);
    }
    expect(history.findRuns()).toEqual([history.get(run)]);
    expect(history.get(run)).toMatchObject({ status: 'active' });
    expect(history.get(run)).not.toHaveProperty('progress');
    // It can be read there, and written once the unit is over
    expect(transact(() => history.get(run)?.label)).toBe('flow');
    history.finish(run, 'completed');
    expect(history.get(run)?.status).toBe('completed');
  });

  it('has what waited for a unit of the app’s data to commit, and nothing of one that was undone', () => {
    bindNotes();
    const history = fresh();
    const record = (label: string) => {
      untypedCreate('Note', { title: label });
      afterCommit(() => history.start({ kind: 'flow', label }));
      expect(history.findRuns().map((run) => run.label)).not.toContain(label);
    };
    transact(() => record('kept'));
    expect(() =>
      transact(() => {
        record('undone');
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect([notes(), history.findRuns().map((run) => run.label)]).toEqual([['kept'], ['kept']]);
  });

  it('marks every node still active as stopped', () => {
    const history = fresh();
    const session = node(history, { kind: 'flow' });
    const done = node(history, { kind: 'step', parentId: session });
    history.finish(done, 'completed');
    history.stopActive();
    expect(history.get(session)).toMatchObject({ status: 'stopped', completedAt: expect.any(Number) });
    expect(history.get(done)?.status).toBe('completed');
  });

  it('drops a node whose parent it does not hold, and ignores a write to one it does not hold', () => {
    const history = fresh();
    const orphan = node(history, { kind: 'step', parentId: 'RunNode-missing' });
    expect(history.get(orphan)).toBeUndefined();
    history.update('RunNode-missing', { label: 'x' });
    history.finish('RunNode-missing', 'completed');
    expect(history.get('RunNode-missing')).toBeUndefined();
  });

  it("starts a node now and active, under its parent's root, and ends it now with its status", () => {
    const history = fresh();
    const session = history.start({ kind: 'flow', label: 'Session' });
    const step = history.start({
      kind: 'step',
      label: 'Step',
      type: 'model',
      parentId: session.id,
      input: { text: 'x'.repeat(20_000) },
    });
    // Returned as stored: bounded, as every read of it is — nothing runs on a run node
    expect(step).toEqual(history.get(step.id));
    expect(step).toMatchObject({
      status: 'active',
      rootId: session.id,
      startedAt: expect.any(Number),
      input: { text: { _truncated: true } },
    });
    history.finish(step.id, 'failed');
    expect(history.get(step.id)).toMatchObject({ status: 'failed', completedAt: expect.any(Number) });
  });

  it('bounds a long result once, however often the node is written after', () => {
    const history = fresh();
    const step = node(history, { kind: 'flow' });
    history.update(step, { result: { text: 'x'.repeat(20_000) } });
    history.update(step, { label: 'Renamed' });
    history.finish(step, 'completed');
    const text = (history.get(step)!.result as { text: { value: unknown; _truncated?: boolean } }).text;
    expect(text._truncated).toBe(true);
    expect(typeof text.value).toBe('string');
  });

  it('stores what a step returned in a form the store can hold', () => {
    const history = fresh();
    const step = node(history, { kind: 'flow' });
    history.update(step, { result: { count: 10n } });
    expect(history.get(step)).toMatchObject({ result: { count: '10' } });
  });
});

describe("the app's run history", () => {
  it('stops what the last session left active as it opens', () => {
    const dir = path.join(fs.mkdtempSync(path.join(root, 'case-')), 'run-history');
    const first = openRunHistory(dir);
    const left = node(createRunHistory(first.ears), { kind: 'flow' });
    first.close();

    expect(createRunHistory(onDisk(dir).ears).get(left)?.status).toBe('stopped');
  });

  it('has, after the app was killed, what was recorded by then as stopped, and nothing of the unit that was cut short', async () => {
    const dir = fs.mkdtempSync(path.join(root, 'case-'));
    const killed = new URL('../_support/killed-while-recording.ts', import.meta.url);
    const args = ['--conditions=@apackdev/source', '--import', TSX, fileURLToPath(killed), dir];
    await expect(execFileWhileWorking(process.execPath, args)).rejects.toMatchObject({ stderr: '' });

    bindNotes(path.join(dir, 'data'));
    expect(notes()).toEqual(['kept']);
    const history = createRunHistory(onDisk(path.join(dir, 'runs')).ears);
    const runs = history.findRuns();
    expect(runs).toMatchObject([{ label: 'Goes on', status: 'stopped' }]);
    expect(history.tree(runs[0]!.id)!.children).toMatchObject([
      { stepId: 'say', status: 'completed', result: 'Said' },
      { stepId: 'wait', status: 'stopped' },
    ]);
  });

  it('orders and pages by id when ids were not made in that order, as after the clock was set back', () => {
    const runs = onDisk();
    // Inserted newest id first, so the order the store holds them in is not the order of their ids
    const ids = ['RunNode-c', 'RunNode-b', 'RunNode-a'] as RunNodeId[];
    const parent = recorded(runs, { kind: 'flow', flowId: 'my-pack/count', startedAt: Date.now() });
    for (const id of ids) {
      runs.ears.create('RunNode', {
        id: id as unknown as EARS.EntityId,
        kind: 'flow',
        flowId: 'my-pack/count',
        label: 'flow',
        status: 'completed',
        startedAt: Date.now(),
        rootId: parent,
        parentId: parent,
      });
    }
    const history = createRunHistory(runs.ears);
    const pages = (find: (cursor?: RunNodeId) => RunNode[]) => {
      const seen: RunNodeId[] = [];
      for (let page = find(); page.length > 0; page = find(seen.at(-1))) seen.push(...page.map((each) => each.id));
      return seen;
    };
    expect(pages((cursor) => history.findChildren(parent, { limit: 1, cursor }))).toEqual(['RunNode-a', 'RunNode-b', 'RunNode-c']);
    // The parent's id, `RunNode-old…`, sorts after the others
    expect(pages((cursor) => history.findRuns({ flowId: 'my-pack/count', limit: 1, cursor }))).toEqual([
      parent,
      'RunNode-c',
      'RunNode-b',
      'RunNode-a',
    ]);
  });

  it('removes a session that ended past the retention period, with everything it ran', () => {
    const dir = path.join(fs.mkdtempSync(path.join(root, 'case-')), 'run-history');
    const runs = openRunHistory(dir);
    const old = Date.now() - RUN_HISTORY_RETENTION_MS - 60_000;
    const session = recorded(runs, { kind: 'flow', startedAt: old, completedAt: old });
    const step = recorded(runs, { kind: 'step', parentId: session, startedAt: old });
    const nested = recorded(runs, { kind: 'flow', parentId: step, startedAt: old });
    const its = recorded(runs, { kind: 'step', parentId: nested, startedAt: old });
    runs.close();

    const history = createRunHistory(onDisk(dir).ears);
    expect([session, step, nested, its].map((id) => history.get(id))).toEqual([undefined, undefined, undefined, undefined]);
  });

  it('keeps a running session and one that ended within the period whole, their oldest nodes included', () => {
    const dir = path.join(fs.mkdtempSync(path.join(root, 'case-')), 'run-history');
    const runs = openRunHistory(dir);
    const old = Date.now() - RUN_HISTORY_RETENTION_MS - 60_000;
    // A long session: it started before the period and ended within it, so what it ran first is as old as it is
    const ended = recorded(runs, { kind: 'flow', startedAt: old, completedAt: Date.now() });
    const endedStep = recorded(runs, { kind: 'step', parentId: ended, startedAt: old });
    const running = recorded(runs, { kind: 'flow', status: 'active', startedAt: old });
    const runningStep = recorded(runs, { kind: 'step', parentId: running, startedAt: old });
    runs.close();

    const history = createRunHistory(onDisk(dir).ears);
    expect([ended, endedStep, running, runningStep].every((id) => history.get(id) !== undefined)).toBe(true);
  });

  it('moves files it cannot read aside and starts a new history, rather than keeping the app from starting', () => {
    const dir = path.join(fs.mkdtempSync(path.join(root, 'case-')), 'run-history');
    // Files elmdb can't read where the history should be, as damage or another program's leave them
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'data'), Buffer.alloc(16384, 7));
    expect(() => openRunHistory(dir, { readOnly: true })).toThrow(expect.objectContaining({ code: 'NOT_A_DATABASE' }));

    const history = createRunHistory(onDisk(dir).ears);
    expect(history.get(node(history, { kind: 'flow' }))).toBeDefined();
    const aside = fs.readdirSync(path.dirname(dir)).filter((name) => name.startsWith('run-history.unreadable-'));
    expect(aside).toHaveLength(1);
    expect(fs.existsSync(path.join(path.dirname(dir), aside[0], 'data'))).toBe(true);
  });

  // A folder that this user may not read is no damage. Windows has no such mode to set
  it.skipIf(process.platform === 'win32')(
    'throws for a failure that says nothing about the files, and leaves the history where it is',
    () => {
      const dir = path.join(fs.mkdtempSync(path.join(root, 'case-')), 'run-history');
      openRunHistory(dir).close();
      fs.chmodSync(dir, 0);
      try {
        expect(() => openRunHistory(dir)).toThrow(expect.objectContaining({ code: 'IO' }));
        expect(fs.readdirSync(path.dirname(dir))).toEqual(['run-history']);
      } finally {
        fs.chmodSync(dir, 0o755);
      }
    },
  );
});

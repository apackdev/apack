// A pack's generated doors: each takes what the pack declares and refuses the rest where it is written, and at run time
// each reaches the app under the pack's own names. `mini` is a pack whose doors are as a build writes them.
import * as os from 'node:os';
import { system } from '@apackdev/state';
import { beforeEach, describe, expect, expectTypeOf, it } from 'vitest';
import type { IdOf } from '../../src/define/index.ts';
import { describePack, registrationOf } from '../../src/framework/index.ts';
import type { FeatureRef } from '../../src/ids/index.ts';
import type { SettingsTarget } from '../../src/types/settings.ts';
import { resetTestData, setTestWriteUnitEnforcement, startTestRuntime, testPacks, testRootEvents } from '../../src/testing/index.ts';
import { create, getAttr, newId, query, transact, update, upsert, write } from './mini/src/__generated__/ears.ts';
import { ask, broadcast, emitFlowEvent, sendToSurface, sendToWindow, tell } from './mini/src/__generated__/events.ts';
import { state as windowState, type PackNet } from './mini/src/__generated__/fe.ts';
import { ref } from './mini/src/__generated__/ref.ts';
import { packSettingsOf, settingsOf } from './mini/src/__generated__/settings.ts';
import { state } from './mini/src/__generated__/state.ts';
import { notesSystem } from './mini/src/features/notes/be/system.ts';
import pack from './mini/pack.ts';

process.env.APACK_ENV ??= 'test';
process.env.APACK_USER_DATA_DIR ??= os.tmpdir();

/** The settings writes the app was asked for, each with whether a write unit was open around it */
const settingsWrites: unknown[] = [];
const held = new Map<string, object>();
const keyOf = (target: SettingsTarget) => JSON.stringify(target);

const { ears } = registrationOf(pack, describePack(pack, { version: '1.0.0' }));
startTestRuntime({
  entityTypes: Object.values(ears!.entities),
  relationKinds: Object.values(ears!.relKinds),
  roles: Object.values(ears!.roles),
  rowRules: ears!.rowRules,
  rowDefaults: ears!.defaults,
  relationRules: ears!.relationRules,
  ranks: ears!.ranks,
  settings: new Proxy({} as never, {
    get: (_target, member) =>
      ({
        get: (target: SettingsTarget) => held.get(keyOf(target)),
        set: (target: SettingsTarget, path: readonly string[], value: unknown) => {
          // Bare writes are refused here, so this one would throw outside a unit
          create('Memo', { label: 'written beside the setting' });
          settingsWrites.push({ target, path, value });
        },
        reset: (target: SettingsTarget, path?: readonly string[]) => settingsWrites.push({ target, reset: path ?? 'all' }),
      })[member as string],
  }),
});

const note = 'Note-1' as IdOf<'Note'>;
const memo = 'Memo-1' as IdOf<'Memo'>;

beforeEach(() => {
  resetTestData();
  settingsWrites.length = 0;
  held.clear();
});

describe('data', () => {
  it('creates a row with what it is given and the defaults of the rest', () => {
    const id = create('Memo', { label: 'First' }).id();
    expectTypeOf(id).toEqualTypeOf<IdOf<'Memo'>>();
    expect(query.ids(id).pickOne()).toMatchObject({ label: 'First', category: 'General', shortCode: 'MEM-1' });
    expect(query.ids(create('Memo', { label: 'Second', category: 'Work' }).id()).pickOne()).toMatchObject({ category: 'Work' });
    // `null` is a value like another where the field takes it
    expect(query.ids(create('Note', { title: 'x' }).id()).pickOne()).toMatchObject({ status: 'open', position: 0, icon: null, meta: {} });
  });

  it('gives the defaults to a row an upsert creates, and leaves alone the one it finds', () => {
    upsert('Memo', { id: memo, label: 'First' });
    expect(query.ids(memo).pickOne()).toMatchObject({ category: 'General' });
    write(memo).set('category', 'Work');
    upsert('Memo', { id: memo, label: 'Renamed' });
    expect(query.ids(memo).pickOne()).toMatchObject({ label: 'Renamed', category: 'Work' });
  });

  it('changes the fields it is given, and clears one given as null', () => {
    const id = create('Memo', { label: 'First', schema: '{}' }).id();
    update(id, { label: 'Second', category: undefined });
    expect(query.ids(id).pickOne()).toMatchObject({ label: 'Second', category: 'General', schema: '{}' });
    update(id, { schema: null });
    expect(query.ids(id).pickOne()).not.toHaveProperty('schema');
  });

  it('keeps null in a field that takes it', () => {
    const id = create('Note', { title: 'x', icon: 'Star', pinned: true }).id();
    update(id, { icon: null, pinned: null });
    expect(query.ids(id).pickOne()).toMatchObject({ icon: null });
    expect(query.ids(id).pickOne()).not.toHaveProperty('pinned');
  });

  it('refuses what the pack does not declare', () => {
    expectTypeOf(getAttr<'Note', 'title'>).returns.toEqualTypeOf<string | undefined>();
    expectTypeOf(newId('Memo')).toEqualTypeOf<IdOf<'Memo'>>();
    const right = () => {
      expectTypeOf(query('Note').where('status', 'open').orderBy('title').pickAll()[0]!.shortCode).toEqualTypeOf<`NTE-${number}`>();
      query('Note').out('follows');
      expectTypeOf(query('Note').withRole('daily').ids()).toEqualTypeOf<IdOf<'Note'>[]>();
      query('Note').ranked('linked');
      write(note).link('follows', note, { weight: 2 });
      write(note).link('mentions', memo);
      write(note).grant('daily');
      update(memo, {});
    };
    const wrong = () => {
      // @ts-expect-error a field the entity doesn't have
      create('Memo', { label: 'x', nope: 1 });
      // @ts-expect-error a required field is missing
      create('Memo', { category: 'x' });
      // @ts-expect-error a row is needed where a field is
      create('Memo');
      // @ts-expect-error a wrong value
      create('Memo', { label: 1 });
      // @ts-expect-error a name no entity has
      create('Memoo', { label: 'x' });
      // @ts-expect-error a name no entity has
      query('Nota');
      // @ts-expect-error not a field
      query('Note').where('titel', 'x');
      // @ts-expect-error not one of its options
      write(note).set('status', 'opened');
      // @ts-expect-error a relation nobody declared
      write(note).link('follow', note);
      // @ts-expect-error a relation that carries no weight
      write(note).link('mentions', memo, { weight: 2 });
      // @ts-expect-error a role nobody declared
      write(note).grant('weekly');
      // @ts-expect-error in a query too
      query('Note').withRole('weekly');
      // @ts-expect-error a role that arrives as data may be none of them
      write(note).grantExclusive(String(note), []);
      // @ts-expect-error a rank nobody declared
      query('Note').ranked('link');
      // @ts-expect-error not a field
      update(note, { titel: 'x' });
      // @ts-expect-error a wrong value
      update(note, { title: 1 });
      // @ts-expect-error a field that is always there can't be cleared
      update(note, { title: null });
      // @ts-expect-error the engine's own
      update(note, { createdAt: 1 });
      // @ts-expect-error the engine's own
      update(note, { shortCode: 'NTE-1' });
    };
    expect([right, wrong]).toHaveLength(2);
  });
});

/** What one use of a door put on the bus, an ask as `[to, name, args]` */
async function sent(use: () => unknown): Promise<unknown[]> {
  const messages: unknown[] = [];
  const stops = [
    testRootEvents.onSystemSend((message) => messages.push(message)),
    testRootEvents.onSurfaceSend((message) => messages.push(message)),
    testRootEvents.onOutgoing((message) => messages.push(message)),
    testRootEvents.onAsk((to, name, args) => {
      messages.push([to, name, args]);
      return () => {};
    }),
  ];
  try {
    void use();
  } finally {
    for (const stop of stops) stop();
  }
  return messages;
}

describe('messages', () => {
  it("names the pack's own features by id and the host's by ref, and says which pack sent it", async () => {
    expect(await sent(() => tell('notes', { type: 'NOTE.OPEN', id: note }))).toEqual([
      { to: 'mini/notes', event: { type: 'NOTE.OPEN', id: note }, by: 'mini' },
    ]);
    expect(await sent(() => tell('host/bus', { type: 'PACK_CHANGED', packId: 'x' }))).toMatchObject([{ to: 'host/bus', by: 'mini' }]);
    expect(await sent(() => broadcast('notes', { type: 'NOTE.RENAMED', id: note }))).toMatchObject([{ to: 'mini/notes', by: 'mini' }]);
  });

  it('asks for a thing by its name, with what it takes beside it', async () => {
    expect(await sent(() => ask('memos', 'add', { label: 'x' }))).toEqual([['mini/memos', 'add', { label: 'x' }]]);
    expect(await sent(() => ask('notes', 'count'))).toEqual([['mini/notes', 'count', {}]]);
  });

  it('knows what each ask answers, and how it may fail', () => {
    type Always = 'failed' | 'abandoned' | 'unavailable' | 'disconnected';
    const uses = async () => {
      const renamed = await ask('notes', 'rename', { id: note, title: 'x' });
      if (renamed.ok) expectTypeOf(renamed.value.title).toEqualTypeOf<string>();
      else if (renamed.failure.kind === 'not-found') expectTypeOf(renamed.failure.id).toEqualTypeOf<string>();
      else expectTypeOf(renamed.failure.kind).toEqualTypeOf<Always>();
      const added = await ask('memos', 'add', { label: 'x' });
      if (added.ok) expectTypeOf(added.value).toEqualTypeOf<IdOf<'Memo'>>();
      const other = await ask('memos', 'rename', { id: memo, label: 'x' });
      if (!other.ok) expectTypeOf(other.failure.kind).toEqualTypeOf<'not-found' | Always>();
      const theirs = await ask('memos', 'notes');
      if (theirs.ok) expectTypeOf(theirs.value).toEqualTypeOf<number>();
      await ask('notes', 'export', { path: 'x' }, { heard: ({ done }) => done.toFixed(), signal: new AbortController().signal });
    };
    expect(uses).toBeTypeOf('function');
  });

  it('refuses what no feature takes', () => {
    const right = () => {
      tell({ role: 'flows' }, { type: 'ANYTHING' });
      broadcast('notes', { type: 'TAB.OPEN', tab: 'x' });
      sendToWindow('client', 'notes', { type: 'SHOW' });
      sendToSurface('host/settings', { type: 'HELP.OPEN', target: {} });
    };
    const wrong = () => {
      // @ts-expect-error no such feature
      void ask('note', 'count');
      // @ts-expect-error no such ask
      void ask('notes', 'cont');
      // @ts-expect-error a missing argument
      void ask('notes', 'rename', { id: note });
      // @ts-expect-error no arguments at all
      void ask('notes', 'rename');
      // @ts-expect-error an argument it doesn't take
      void ask('memos', 'add', { label: 'x', nope: 1 });
      // @ts-expect-error another entity's id
      void ask('memos', 'rename', { id: note, label: 'x' });
      // @ts-expect-error an event the system doesn't take
      tell('notes', { type: 'NOTE.OPENED' });
      // @ts-expect-error a field of the event is missing
      tell('notes', { type: 'NOTE.OPEN' });
      // @ts-expect-error the app's to send, not a pack's
      tell('notes', { type: 'FEATURE_SETTINGS_UPDATED', settings: {} });
      // @ts-expect-error a feature with commands alone takes no events
      tell('memos', { type: 'NOTE.OPEN', id: note });
      // @ts-expect-error an event no contract has
      broadcast('notes', { type: 'NOTE.OPEN', id: note });
      // @ts-expect-error a surface that takes nothing
      broadcast('memos', { type: 'SHOW' });
    };
    expect([right, wrong]).toHaveLength(2);
  });
});

describe('what flows start on', () => {
  const renamed = { note, title: 'x' };

  it('goes to the feature that runs them, once what it is said in is committed', async () => {
    testPacks.designations.set('flows', 'any/runner');
    expect(await sent(() => emitFlowEvent('note.renamed', renamed))).toEqual([
      { to: 'any/runner', event: { type: 'FLOW_EVENT', name: 'note.renamed', payload: renamed }, by: 'mini' },
    ]);
    const messages = await sent(() =>
      transact(() => {
        emitFlowEvent('notes.sorted');
        expect(create('Memo', { label: 'x' }).id()).toBeTruthy();
      }),
    );
    expect(messages).toMatchObject([{ event: { name: 'notes.sorted', payload: {} } }]);
    const undone = await sent(() =>
      expect(() =>
        transact(() => {
          emitFlowEvent('notes.sorted');
          throw new Error('changed its mind');
        }),
      ).toThrow('changed its mind'),
    );
    expect(undone).toEqual([]);
  });

  it('goes nowhere in an app without flows', async () => {
    testPacks.designations.clear();
    expect(await sent(() => emitFlowEvent('note.renamed', renamed))).toEqual([]);
  });

  it('refuses what no feature declares', () => {
    const right = () => emitFlowEvent('note.renamed', { note, title: 'x', was: 'y' });
    const wrong = () => {
      // @ts-expect-error no such event
      emitFlowEvent('note.rename', renamed);
      // @ts-expect-error something it carries is missing
      emitFlowEvent('note.renamed', { note });
      // @ts-expect-error it carries something
      emitFlowEvent('note.renamed');
      // @ts-expect-error another entity's id
      emitFlowEvent('note.renamed', { note: memo, title: 'x' });
    };
    expect([right, wrong]).toHaveLength(2);
  });
});

describe('settings', () => {
  it("reads a feature's and a group's by the pack's own names", () => {
    held.set(keyOf({ kind: 'feature', featureRef: 'mini/memos' as FeatureRef }), { sort: 'category' });
    held.set(keyOf({ kind: 'pack', packId: 'mini', groupId: 'assistant' }), { name: 'Ada' });
    const sort = settingsOf('memos').get().sort;
    expectTypeOf(sort).toEqualTypeOf<'label' | 'category'>();
    expect(sort).toBe('category');
    expect(packSettingsOf('assistant').get().name).toBe('Ada');
  });

  it('writes one in a unit of its own, or as part of the one it is in', () => {
    setTestWriteUnitEnforcement(true);
    settingsOf('notes').set({ path: ['chat', 'quick'], value: false });
    expect(settingsWrites).toEqual([{ target: { kind: 'feature', featureRef: 'mini/notes' }, path: ['chat', 'quick'], value: false }]);
    expect(query('Memo').count()).toBe(1);
    expect(() =>
      transact(() => {
        settingsOf('notes').set({ path: ['chat', 'quick'], value: true });
        throw new Error('changed its mind');
      }),
    ).toThrow('changed its mind');
    expect(query('Memo').count()).toBe(1);
  });

  it('resets all of them, or the one a path names', () => {
    const target = { kind: 'feature', featureRef: 'mini/notes' };
    settingsOf('notes').reset();
    settingsOf('notes').reset(['chat', 'quick']);
    expect(settingsWrites).toEqual([
      { target, reset: 'all' },
      { target, reset: ['chat', 'quick'] },
    ]);
  });

  it('refuses what no feature declares', () => {
    const wrong = () => {
      // @ts-expect-error no such setting
      void settingsOf('notes').get().recentLimt;
      // @ts-expect-error no such setting
      settingsOf('notes').reset(['recentLimt']);
      // @ts-expect-error a wrong value
      settingsOf('notes').set({ path: ['chat', 'quick'], value: 1 });
      // @ts-expect-error no such feature
      settingsOf('note');
      // @ts-expect-error no such group
      packSettingsOf('asistant');
    };
    expect(wrong).toBeTypeOf('function');
  });
});

describe('names', () => {
  it("answers a feature's ref", () => {
    expect(ref('notes')).toBe('mini/notes');
    // @ts-expect-error no such feature
    expect(ref('note')).toBe('mini/note');
  });
});

describe('machines', () => {
  it("in a window ask a feature for its commands and follow its views, by the pack's own names", () => {
    const reached: unknown[] = [];
    const window = system({ side: 'window' });
    window.attach({
      tell: () => {},
      ask: (to, name) => {
        reached.push([to, name]);
        return () => {};
      },
      follow: (feature, view, args) => {
        reached.push([feature, view, args]);
        return { stop: () => {} };
      },
    });
    window.start(
      'mini/reader',
      windowState<{ loads: { notes: 'single' } }, never>()({
        loads: (load) => ({ notes: load('memos', 'notes', { done: () => {} }) }),
        follows: (follow) => ({ memo: follow('memos', 'byId', { args: () => ({ id: memo }), updated: () => {} }) }),
      }),
    );
    expect(reached).toEqual(
      expect.arrayContaining([
        ['mini/memos', 'notes'],
        ['mini/memos', 'byId', { id: memo }],
      ]),
    );
    type Views = PackNet['views']['memos'];
    expectTypeOf<Views['byId']['args']>().toEqualTypeOf<{ id: IdOf<'Memo'> }>();
    expectTypeOf<Views['all']['args']>().toEqualTypeOf<{}>();
  });

  it("in the backend ask another feature's machine, by the pack's own names", async () => {
    const backend = system({ side: 'backend' });
    backend.start('mini/notes', notesSystem);
    const answer = await new Promise((resolve) => {
      backend.start(
        'mini/reader',
        state<{ loads: { count: 'single' } }, never>()({
          loads: (load) => ({ count: load('notes', 'count', { done: (outcome) => resolve(outcome) }) }),
        }),
      );
    });
    expect(answer).toEqual({ ok: true, value: 0 });
  });

  it('in the backend cannot name what no machine there answers', () => {
    const wrong = () => {
      state<{ calls: { rename: 'single' } }, never>()({
        // @ts-expect-error a command, which its feature answers and no machine
        calls: ({ single }) => ({ rename: single('memos', 'rename', { args: () => ({ id: memo, label: 'x' }), done: () => {} }) }),
      });
      state<{}, never>()({
        run: async (scope) => {
          // @ts-expect-error the same
          await scope.ask('memos', 'rename', { id: memo, label: 'x' });
        },
        failed: () => {},
      });
      state<{}, never>()({
        // @ts-expect-error a view, which windows follow
        follows: (follow) => ({ all: follow('memos', 'all', { updated: () => {} }) }),
      });
    };
    expect(wrong).toBeTypeOf('function');
  });
});

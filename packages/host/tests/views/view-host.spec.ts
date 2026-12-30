// The view host: each request runs the feature's view in the registered pack on the engine, subscribers asking for
// the same view and arguments share one engine watch, the last to leave stops it, and the registry changing is what
// a view's code changing is.
import { beforeEach, describe, expect, it } from 'vitest';
import type { EARS, OpenEars } from '@apackdev/sdk/ears';
import { testPack, type TestPack } from '@apackdev/host/testing';
import { defineFlow } from '@apackdev/sdk/define';
import { state } from '@apackdev/state';
import type { ViewUpdate, WatchedElsewhere } from '@apackdev/sdk/framework';
import { _openTestDatabase } from '@apackdev/sdk/testing';
import { createBus, type BackendBus } from '../../src/bus/index.ts';
import { createPackRegistry } from '../../src/packs/registry.ts';
import { createViewHost, feedView, hostView, type ViewHost } from '../../src/views/index.ts';

let engine: OpenEars['engine'];
let ears: OpenEars['ears'];
let packs: ReturnType<typeof createPackRegistry>;
let views: ViewHost;

beforeEach(() => {
  ({ engine, ears } = _openTestDatabase({ rowRules: { Note: { fields: { title: { type: 'string' } } } } }));
  packs = createPackRegistry();
  views = createViewHost({ ears: () => ears, packs });
  return () => views.close();
});

/** A pack as the user has one installed, whose build can be replaced by another */
const installed = (pack: TestPack) => ({ ...testPack(pack), dir: `packs/${pack.id}`, build: { revision: 'a build', files: {} } });

/** The notes pack, its views reading titles through the engine as a pack's repository would */
const notesPack = (prefix = '', more: TestPack['features'] = {}) =>
  installed({
    id: 'notes',
    features: {
      notes: {
        views: {
          titles: () =>
            ears.query
              .of('Note')
              .all(['title'])
              .map(({ title }) => `${prefix}${String(title)}`),
          byId: ({ id }: { id: EARS.EntityId }) => ears.getField(id, 'title') ?? null,
          found: ({ id }: { id: EARS.EntityId }) => ears.getField(id, 'title'),
          broken: () => {
            throw new Error('the view threw');
          },
        },
      },
      ...more,
    },
  });

/** A window's subscription: what it heard, and how to leave */
function subscribe(view: string, args?: unknown) {
  const heard: ViewUpdate[] = [];
  const sub = views.watch({ ref: 'notes/notes', view, ...(args === undefined ? {} : { args }) }, (update) => heard.push(update));
  return {
    heard,
    last: () => heard.at(-1),
    stop: () => sub.stop(),
    caughtUp: (soon = false) => new Promise<void>((resolve) => sub.caughtUp(resolve, soon)),
  };
}

/** Every commit before the call delivered, and the deliveries' own microtasks run */
const settled = async () => {
  await engine.watches.settledAsync();
  await new Promise((resolve) => setTimeout(resolve, 0));
};

describe('views', () => {
  it("hands each subscriber its own view's result, and each changed result after it", async () => {
    packs.registerPack(notesPack());
    const note = ears.create('Note', { title: 'one' });
    const list = subscribe('titles');
    const open = subscribe('byId', { id: note });
    await settled();
    expect(list.last()).toMatchObject({ ok: true, value: ['one'] });
    expect(open.last()).toMatchObject({ ok: true, value: 'one' });

    ears.create('Note', { title: 'two' });
    await settled();
    expect(list.last()).toMatchObject({ ok: true, value: ['one', 'two'], commit: ears.lastCommit() });
    expect(open.heard, 'a note the open view never read changes nothing it shows').toHaveLength(1);
  });

  it('tells that a view finds nothing any more, where a row it read is gone', async () => {
    packs.registerPack(notesPack());
    const note = ears.create('Note', { title: 'one' });
    const open = subscribe('found', { id: note });
    await settled();
    expect(open.last()).toMatchObject({ ok: true, value: 'one' });

    ears.destroy(note);
    await settled();
    expect(open.last()).toMatchObject({ ok: true, value: undefined });
  });

  it('shares one engine watch between subscribers asking for the same view and arguments, whatever their key order', async () => {
    packs.registerPack(notesPack());
    const note = ears.create('Note', { title: 'one' });
    const first = subscribe('byId', { id: note, extra: 1 });
    const second = subscribe('byId', { extra: 1, id: note });
    await settled();
    expect(views.stats()).toEqual({ views: 1, subscriptions: 2 });
    expect(engine.watches.activeCount).toBe(1);
    expect(first.last()).toMatchObject({ ok: true, value: 'one' });
    expect(second.last()).toMatchObject({ ok: true, value: 'one' });

    // One that joins a running watch is handed its last result rather than waiting for the next commit
    const late = subscribe('byId', { id: note, extra: 1 });
    await settled();
    expect(late.last()).toMatchObject({ ok: true, value: 'one' });
    expect(engine.watches.activeCount).toBe(1);
  });

  it('stops the engine watch when the last subscriber leaves, and not before', async () => {
    packs.registerPack(notesPack());
    const first = subscribe('titles');
    const second = subscribe('titles');
    await settled();
    first.stop();
    expect(engine.watches.activeCount).toBe(1);
    ears.create('Note', { title: 'after' });
    await settled();
    expect(first.heard, 'nothing reaches a subscriber that left').toHaveLength(1);
    expect(second.last()).toMatchObject({ ok: true, value: ['after'] });

    second.stop();
    expect(views.stats()).toEqual({ views: 0, subscriptions: 0 });
    expect(engine.watches.activeCount).toBe(0);
  });

  it("runs a pack's views again on its new code when the pack is replaced, and errors while it is gone", async () => {
    packs.registerPack(notesPack());
    ears.create('Note', { title: 'one' });
    const list = subscribe('titles');
    await settled();
    expect(list.last()).toMatchObject({ ok: true, value: ['one'] });

    packs.replacePack(notesPack('v2: '));
    await settled();
    expect(list.last()).toMatchObject({ ok: true, value: ['v2: one'] });

    packs.unregisterPack('notes');
    await settled();
    expect(list.last()).toMatchObject({ ok: false, error: expect.stringContaining(`pack "notes" isn't running`) });
    packs.registerPack(notesPack());
    await settled();
    expect(list.last()).toMatchObject({ ok: true, value: ['one'] });
    expect(engine.watches.activeCount).toBe(1);
  });

  it('reads every view again when any pack changes, since one may list what they all ship, and delivers what differs', async () => {
    packs.registerPack(notesPack('', { shelf: { views: { shipped: () => [...packs.flows().keys()] } } }));
    const titles = subscribe('titles');
    const shipped: ViewUpdate[] = [];
    views.watch({ ref: 'notes/shelf', view: 'shipped' }, (update) => shipped.push(update));
    await settled();

    packs.registerPack(testPack({ id: 'more', flows: [defineFlow({ id: 'greet', label: 'Greet', triggers: [] })] }));
    await settled();
    expect(shipped.map((update) => update.ok && update.value)).toEqual([[], ['more/greet']]);
    expect(titles.heard, 'a view that reads the same as before says nothing').toHaveLength(1);
  });

  it('reads a view of another database again when that one changes, numbered by the app’s own commits', async () => {
    const { ears: runs } = _openTestDatabase({ rowRules: { Run: { fields: { label: { type: 'string' } } } } });
    const labels = () =>
      runs.query
        .of('Run')
        .all(['label'])
        .map(({ label }) => label);
    packs.registerPack(
      testPack({
        id: 'notes',
        features: { notes: { views: { labels: Object.assign(labels, { watch: runs.watch } satisfies WatchedElsewhere) } } },
      }),
    );
    const list = subscribe('labels');
    await list.caughtUp(true);
    expect(list.last()).toMatchObject({ ok: true, value: [] });

    ears.create('Note', { title: 'one' });
    runs.create('Run', { label: 'first' });
    await list.caughtUp(true);
    expect(list.last()).toEqual({ ok: true, value: ['first'], commit: ears.lastCommit() });
  });

  it('delivers what a view threw, and why a request names no view, as errors that keep the subscription', async () => {
    packs.registerPack(notesPack());
    const broken = subscribe('broken');
    const missing = subscribe('nothing');
    const unaddressed = views.watch({ ref: 'not a ref', view: 'titles' }, () => {});
    await settled();
    expect(broken.last()).toMatchObject({ ok: false, error: 'the view threw' });
    expect(missing.last()).toMatchObject({ ok: false, error: expect.stringContaining('"titles", "byId", "found", "broken"') });
    expect(views.stats().views).toBe(3);
    unaddressed.stop();
  });

  it('exposes caughtUp(then, soon) backed by elmdb watches, late-join delivery, reload, and stop', async () => {
    packs.registerPack(notesPack());
    ears.create('Note', { title: 'one' });
    const list = subscribe('titles');
    await list.caughtUp(true);
    expect(list.last()).toMatchObject({ ok: true, value: ['one'] });

    // A write followed immediately by caughtUp(true) delivers the updated view before caughtUp resolves.
    ears.create('Note', { title: 'two' });
    await list.caughtUp(true);
    expect(list.last()).toMatchObject({ ok: true, value: ['one', 'two'] });

    // A late joiner receives its initial cached update before caughtUp resolves.
    const late = subscribe('titles');
    await late.caughtUp(false);
    expect(late.last()).toMatchObject({ ok: true, value: ['one', 'two'] });

    // Pack reload rewires caughtUp to the new watch.
    packs.replacePack(notesPack('v2: '));
    await list.caughtUp(true);
    expect(list.last()).toMatchObject({ ok: true, value: ['v2: one', 'v2: two'] });

    // Stopped subscriptions and error views resolve caughtUp cleanly without hanging.
    let stoppedSync = false;
    late.stop();
    const rawStopped = views.watch({ ref: 'notes/notes', view: 'titles' }, () => {});
    rawStopped.stop();
    rawStopped.caughtUp(() => {
      stoppedSync = true;
    }, true);
    expect(stoppedSync).toBe(true);

    const missing = subscribe('does-not-exist');
    await missing.caughtUp(true);
    expect(missing.last()).toMatchObject({ ok: false, error: expect.stringContaining('its views are') });
    missing.stop();
    list.stop();
  });

  it('shows what the host keeps outside the database within the call that changed it', async () => {
    let kept: string[] | undefined = ['a'];
    const listeners = new Set<() => void>();
    const keep = (next: string[] | undefined) => {
      kept = next;
      for (const changed of listeners) changed();
    };
    const read = () => {
      if (!kept) throw new Error('nothing is kept');
      return kept;
    };
    const onChange = (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    };
    packs.registerPack(testPack({ id: 'notes', features: { notes: { views: { kept: hostView(read, onChange) } } } }));

    const first = subscribe('kept');
    expect(first.heard).toEqual([]);
    await first.caughtUp();
    keep(['a', 'b']);
    expect(first.heard).toMatchObject([
      { ok: true, value: ['a'] },
      { ok: true, value: ['a', 'b'] },
    ]);
    keep(['a', 'b']);
    expect(first.heard).toHaveLength(2);
    keep(undefined);
    expect(first.last()).toMatchObject({ ok: false, error: 'nothing is kept' });

    // A change made before whoever has just begun to follow was shown anything is the first thing it is shown
    first.stop();
    const next = subscribe('kept');
    keep(['c']);
    expect(next.heard).toMatchObject([{ ok: true, value: ['c'] }]);
    await settled();
    expect(next.heard).toHaveLength(1);
    next.stop();
    expect([listeners.size, first.heard.length]).toEqual([0, 3]);
  });

  it('starts a feed once for each request, and lets it say what it shows until nobody follows it', async () => {
    interface Feed {
      from: number;
      show(value: unknown): void;
      fail(error: unknown): void;
      isOver: boolean;
    }
    const started: Feed[] = [];
    const counters = () =>
      installed({
        id: 'notes',
        features: {
          notes: {
            views: {
              counter: feedView<{ from: number }>(({ from }, { show, fail }) => {
                const feed: Feed = { from, show, fail, isOver: false };
                started.push(feed);
                return () => {
                  feed.isOver = true;
                };
              }),
            },
          },
        },
      });
    packs.registerPack(counters());
    const [one, beside, other] = [subscribe('counter', { from: 1 }), subscribe('counter', { from: 1 }), subscribe('counter', { from: 5 })];
    expect(started.map(({ from }) => from)).toEqual([1, 5]);
    // It may take as long as it likes: an answer that waits for what a window follows doesn't wait for this
    await other.caughtUp();
    expect(other.heard).toEqual([]);

    const [first, second] = started as [Feed, Feed];
    first.show([1]);
    first.show([1, 2]);
    first.fail(new Error('the file is gone'));
    first.show([1, 2, 3]);
    expect(one.heard).toMatchObject([
      { ok: true, value: [1] },
      { ok: true, value: [1, 2] },
      { ok: false, error: 'the file is gone' },
      { ok: true, value: [1, 2, 3], commit: ears.lastCommit() },
    ]);
    expect(beside.heard).toEqual(one.heard);
    expect(other.heard).toEqual([]);

    // The pack's code is replaced: its earlier code has nothing to say any more
    packs.replacePack(counters());
    expect([first.isOver, second.isOver, started.length]).toEqual([true, true, 4]);
    first.show('late');
    started[2]!.show('from the new code');
    expect(one.last()).toMatchObject({ ok: true, value: 'from the new code' });

    one.stop();
    expect(started[2]!.isOver).toBe(false);
    beside.stop();
    expect(started[2]!.isOver).toBe(true);
    started[2]!.show('to nobody');
    expect(one.heard).toHaveLength(5);
    other.stop();
    expect(views.stats()).toEqual({ views: 0, subscriptions: 0 });
  });
});

describe.each(['attention', 'underWay'])('what a feature has for the whole window as its %s', (offer) => {
  /** A bell that rings until it is answered: what it holds is the system's alone, and no row says anything of it */
  const machine = state<{ data: { ringing: string | null } }, { type: 'RING'; who: string } | { type: 'ANSWER' }>()({
    data: { ringing: null },
    on: {
      RING: ({ who }) => ({ data: { ringing: who } }),
      ANSWER: () => ({ data: { ringing: null } }),
    },
  });
  let bus: BackendBus;

  const ringing = ({ data }: { data: { ringing: string | null } }) => {
    // Somebody rings, and nobody has seen who
    if (data.ringing === '?') return undefined;
    const names = ears.query
      .of('Note')
      .all(['title'])
      .map(({ title }) => title);
    return data.ringing === null ? [] : [{ who: data.ringing, isKnown: names.includes(data.ringing) }];
  };
  const doorPack = testPack({
    id: 'door',
    features: {
      bell: {
        system: machine,
        [offer]: ringing as never,
        views: { args: (args: unknown) => args ?? 'none' },
      },
      post: { [offer]: ((system: object) => [{ system }]) as never },
    },
  });
  const follow = (ref: string, view = offer, args?: unknown) => {
    const heard: ViewUpdate[] = [];
    views.watch({ ref, view, ...(args === undefined ? {} : { args }) }, (update) => heard.push(update));
    return { heard, last: () => (heard.at(-1) as { value?: unknown } | undefined)?.value };
  };

  beforeEach(() => {
    views.close();
    packs.registerPack(doorPack);
    bus = createBus({ registry: packs, onOutgoing: () => {}, listen: () => () => {} });
    views = createViewHost({ ears: () => ears, packs, systems: bus });
    return () => bus.stop();
  });

  it("is told from its feature's system, again whenever that changes though nothing was written", async () => {
    bus.start();
    const bell = follow('door/bell');
    await settled();
    expect(bell.last()).toEqual([]);

    const before = ears.lastCommit();
    bus.getSystem('door/bell')!.send({ type: 'RING', who: 'Ada' });
    await settled();
    expect(bell.last()).toEqual([{ who: 'Ada', isKnown: false }]);
    expect(ears.lastCommit()).toBe(before);

    bus.getSystem('door/bell')!.send({ type: 'ANSWER' });
    await settled();
    expect(bell.heard.map((update) => update.ok && update.value)).toEqual([[], [{ who: 'Ada', isKnown: false }], []]);
  });

  it('is told from the rows too, with the system as it is by then', async () => {
    bus.start();
    const bell = follow('door/bell');
    bus.getSystem('door/bell')!.send({ type: 'RING', who: 'Ada' });
    await settled();
    ears.create('Note', { title: 'Ada' });
    await settled();
    expect(bell.last()).toEqual([{ who: 'Ada', isKnown: true }]);
    expect(engine.watches.activeCount, 'one watch, however often the system changed').toBe(1);
  });

  it('is nothing while the system is not running, and is told once it is', async () => {
    const bell = follow('door/bell');
    await settled();
    expect(bell.last()).toEqual([]);

    bus.start();
    bus.getSystem('door/bell')!.send({ type: 'RING', who: 'Ada' });
    await settled();
    expect(bell.last()).toEqual([{ who: 'Ada', isKnown: false }]);

    bus.send({ type: 'TEARDOWN_PACK', packId: 'door', systemIds: ['door/bell'] });
    await settled();
    expect(bell.last()).toEqual([]);
  });

  it('is told of nothing while the feature can’t say, and what it said before stays', async () => {
    bus.start();
    const ring = async (who: string) => {
      bus.getSystem('door/bell')!.send({ type: 'RING', who });
      await settled();
    };
    await ring('?');
    const first = follow('door/bell');
    await settled();
    expect(first.heard).toEqual([]);

    await ring('Ada');
    await ring('?');
    const later = follow('door/bell');
    await settled();
    for (const { heard } of [first, later]) expect(heard).toMatchObject([{ ok: true, value: [{ who: 'Ada' }] }]);
  });

  it('is asked of a feature without a system as well, and no other view is given one', async () => {
    bus.start();
    const [post, args, none] = [follow('door/post'), follow('door/bell', 'args', { id: 1 }), follow('door/bell', 'args')];
    bus.getSystem('door/bell')!.send({ type: 'RING', who: 'Ada' });
    await settled();
    expect([post.last(), args.last(), none.last()]).toEqual([[{ system: {} }], { id: 1 }, 'none']);
  });
});

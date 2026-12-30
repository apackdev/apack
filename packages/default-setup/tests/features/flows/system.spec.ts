// The flows as the app runs them: what starts one, what it does, and what a window sees of that.
import { definePack, type AttentionItem, type FlowDocument, type FlowStep, type FlowTrigger } from '@apackdev/sdk/define';
import { onLog } from '@apackdev/sdk/events';
import { services } from '@apackdev/sdk/services';
import { settles, takeSystemErrors } from '@apackdev/sdk/testing';
import { registerPack, startApp, unregisterPack, type TestApp } from '@apackdev/tools/testing/harness';
import { beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import { eventToTry, lastRuns, run, runs } from '#features/flows/run/history.ts';
import { flows } from '#features/flows/services.ts';
import { pagesService } from '#features/pages/service.ts';
import { create, query, transact } from '#generated/ears.ts';
import { ask } from '#generated/events.ts';
import { settingsOf } from '#generated/settings.ts';
import { answered, refused } from '../../_support/asks.ts';

let app: TestApp;
beforeEach(async () => {
  app = await startApp({ systems: ['flows'] });
});

const code = (id: string, text: string): FlowStep => ({ id, type: 'action', code: text });
/** Runs until it is stopped */
const endless = code('wait', "return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));");
const document = (label: string, steps: FlowStep[], on: FlowTrigger['on'] = { event: 'rang' }): FlowDocument => ({
  label,
  triggers: [{ id: 'start', on, steps }],
});
/** Makes a flow that is on, and waits until the app has seen it */
async function on(...flow: Parameters<typeof document>): Promise<string> {
  const id = create('Flow', { ...document(...flow), enabled: true });
  await seen();
  return id;
}
/** Waits until the flows that run are those that are stored now: one made last starts on an event */
async function seen(): Promise<void> {
  const probe = create('Flow', { ...document('Probe', [], { event: 'seen?' }), enabled: true });
  await settles(() => {
    flows.emit('seen?');
    expect(runs({ flow: probe, limit: 1 })).toHaveLength(1);
  });
  await answered(ask('flows', 'remove', { ids: [probe] }));
}
const of = (flow: string) => runs({ flow, limit: 200 }).map(({ status }) => status);

describe('something that happens', () => {
  it('starts the flows that wait for it, and what each step did can be read', async () => {
    const id = await on('Double', [code('twice', 'return { n: params.event.n * 2 };'), code('more', 'return params.last.n + 1;')]);
    flows.emit('rang', { n: 2 });
    await settles(() => expect(of(id)).toEqual(['completed']));
    const [ran] = runs({ flow: id, limit: 1 });
    expect(ran).toMatchObject({ flow: id, label: 'Double', event: { name: 'rang' } });
    expect(run({ id: ran!.id })).toMatchObject({
      triggerId: 'start',
      event: { name: 'rang', payload: { n: 2 } },
      result: 5,
      children: [
        { stepId: 'twice', type: 'action', label: 'Run code', status: 'completed', result: { n: 4 } },
        { stepId: 'more', status: 'completed', result: 5 },
      ],
    });
  });

  it('starts nothing when the unit it was told in is undone, wherever that was, and a run when it is kept', async () => {
    const id = await on('Listen', [code('from', 'return params.event.from;')]);
    /** What the runs so far heard from, the last first. They take turns, so what was told before the one waited for is here too */
    const heard = () => runs({ flow: id, limit: 9 }).map((ran) => run({ id: ran.id })!.result);
    // From a command, from a run's step and from neither, an event reaches the flows by another way each time
    const tellTwice = (from: string) => `
      const { data, flows } = services;
      try { data.transact(() => { flows.emit('rang', { from: '${from}, undone' }); throw new Error('boom'); }); } catch {}
      data.transact(() => flows.emit('rang', { from: '${from}' }));`;

    const script = { kind: 'action' as const, label: 'Tell', category: '', params: { type: 'object' as const, properties: {} } };
    await answered(ask('scripts', 'run', { script: { ...script, code: tellTwice('a command') }, params: {} }));
    await settles(() => expect(heard()).toContain('a command'));

    await on('Teller', [code('tell', tellTwice('a step'))], { event: 'called' });
    flows.emit('called');
    await settles(() => expect(heard()).toContain('a step'));

    expect(() =>
      transact(() => {
        flows.emit('rang', { from: 'neither, undone' });
        throw new Error('boom');
      }),
    ).toThrow('boom');
    transact(() => flows.emit('rang', { from: 'neither' }));
    await settles(() => expect(heard()).toContain('neither'));
    expect(heard()).toEqual(['neither', 'a step', 'a command']);
  });

  it('may be for one flow alone, by a script', async () => {
    const one = await on('One', []);
    const other = await on('Other', []);
    await on('Caller', [code('call', `services.flows.emit('rang', {}, { flow: '${one}' });`)], { event: 'called' });
    flows.emit('called');
    await settles(() => expect(of(one)).toEqual(['completed']));
    expect(of(other)).toEqual([]);
  });

  describe('by what a run of the same flow did', () => {
    /** What the flows say in the log */
    const logged = () => {
      const lines: string[] = [];
      onTestFinished(onLog(({ source, message }) => void (source === 'flows' && lines.push(message))));
      return lines;
    };

    it('starts it no more, so a page is added to each that is created, and the log says so', async () => {
      const lines = logged();
      const add: FlowStep = {
        id: 'add',
        type: 'action',
        action: 'default-setup/add-page',
        params: { title: 'Notes on {{ $.event.title }}' },
      };
      const id = await on('Take notes', [add], { event: 'page.created' });
      pagesService.add({ title: 'Plans' });
      await settles(() => expect(of(id)).toEqual(['completed']));
      expect(lines).toEqual([`"Take notes" doesn't start again on "page.created", which its own run led to`]);
      expect(query.of('Document').orderBy('title').all()).toMatchObject([{ title: 'Notes on Plans' }, { title: 'Plans' }]);
    });

    it('nor by an event that a script sent, though it went by way of another flow', async () => {
      const lines = logged();
      const ping = await on('Ping', [code('pong', "services.flows.emit('answered');")]);
      const pong = await on('Pong', [code('ping', "services.flows.emit('rang');")], { event: 'answered' });
      flows.emit('rang');
      await settles(() => expect([...of(ping), ...of(pong)]).toEqual(['completed', 'completed']));
      expect(lines).toEqual([`"Ping" doesn't start again on "rang", which its own run led to`]);
    });
  });

  it('fails a run with why, which is kept with it', async () => {
    const id = await on('Broken', [code('read', 'return params.event.a.b;')]);
    flows.emit('rang');
    await settles(() => expect(of(id)).toEqual(['failed']));
    expect(runs({ limit: 1 })[0]!.error).toMatch(/^Run code: .*reading 'b'\) \(line 1\)$/);
  });
});

it('an event that carries more than data fails what it would start, and the next one starts it again', async () => {
  const ids = [await on('One', []), await on('Other', [])];
  flows.emit('rang', { n: 1 });
  flows.emit('rang', { call: () => 1 });
  flows.emit('rang', { n: 2 });
  await settles(() => expect(ids.map(of)).toEqual([1, 2].map(() => ['completed', 'failed', 'completed'])));
  expect(ids.map((flow) => runs({ flow, limit: 2 })[1]!.error)).toEqual(
    ids.map(() => `The data of "rang" includes something that can't be copied: $.event.call (function)`),
  );
});

it('the app’s start is one, whatever windows open after', async () => {
  const id = await on('First thing', [], { event: 'app.started' });
  await app.connect();
  await app.connect();
  await settles(() => expect(of(id)).toEqual(['completed']));
});

describe('a flow that is going on', () => {
  it('ends when the flow is deleted, and no other does', async () => {
    const one = await on('One', [endless]);
    const two = await on('Two', [endless]);
    flows.emit('rang');
    await settles(() => expect([...of(one), ...of(two)]).toEqual(['active', 'active']));
    await answered(ask('flows', 'remove', { ids: [one] }));
    await settles(() => expect(of(one)).toEqual(['stopped']));
    expect(of(two)).toEqual(['active']);
  });

  it('ends before all of the data is replaced, and nothing starts one until that is over', async () => {
    const id = await on('Endless', [endless]);
    const first = await on('First thing', [], { event: 'app.started' });
    await app.connect();
    flows.emit('rang');
    await settles(() => expect([...of(id), ...of(first)]).toEqual(['active', 'completed']));

    await app.send('flows', { type: 'DATA_REPLACING' });
    await settles(() => expect(of(id)).toEqual(['stopped']));
    flows.emit('rang');
    const later = create('Flow', { ...document('Came with it', [endless]), enabled: true });

    await app.send('flows', { type: 'DATA_REPLACED', by: 'restore' });
    await app.connect();
    expect([...of(id), ...of(later), ...of(first)], 'the app was not started again').toEqual(['stopped', 'completed']);
    flows.emit('rang');
    await settles(() => expect([...of(id), ...of(later)]).toEqual(['active', 'stopped', 'active']));
  });

  it('ends with its pack, which starts nothing more', async () => {
    registerPack(definePack({ id: 'my-pack', name: 'Mine', features: {}, flows: [{ id: 'wait', ...document('Wait', [endless]) }] }));
    await answered(ask('flows', 'setEnabled', { id: 'my-pack/wait', enabled: true }));
    await seen();
    flows.emit('rang');
    await settles(() => expect(of('my-pack/wait')).toEqual(['active']));
    unregisterPack('my-pack');
    app.send('flows', { type: 'PACK_CHANGED', packId: 'my-pack' });
    flows.emit('rang');
    await settles(() => expect(of('my-pack/wait')).toEqual(['stopped']));
  });

  it('is held while flows are paused, until they go on', async () => {
    const id = await on('Held', [code('a', 'return 1;')]);
    settingsOf('flows').set({ path: ['isPaused'], value: true });
    flows.emit('rang');
    await settles(() => expect(of(id)).toEqual(['active']));
    expect(run({ id: runs({ flow: id, limit: 1 })[0]!.id })!.children).toEqual([]);
    settingsOf('flows').set({ path: ['isPaused'], value: false });
    await settles(() => expect(of(id)).toEqual(['completed']));
  });
});

describe('what a step says of how far it is', () => {
  it('goes with the unit it was said in when that is undone', async () => {
    const id = await on('Tries', [
      code(
        'try',
        `progress('Before');
        try { services.data.transact(() => { progress('Never happened'); throw new Error('boom'); }); } catch {}
        return 'over it';`,
      ),
    ]);
    flows.emit('rang');
    await settles(() => expect(of(id)).toEqual(['completed']));
    expect(run({ id: runs({ flow: id, limit: 1 })[0]!.id })!.children).toMatchObject([{ progress: 'Before', result: 'over it' }]);
  });

  it('is kept with it, said within a unit of its own too, or as it is stopped', async () => {
    const id = await on('Halves', [
      code('half', "services.data.transact(() => progress('Half of it')); return 'all';"),
      code('wait', "return new Promise(() => signal.addEventListener('abort', () => progress('Putting it back')));"),
    ]);
    flows.emit('rang');
    const steps = () => run({ id: runs({ flow: id, limit: 1 })[0]!.id })!.children;
    await settles(() => expect(['completed', 'failed']).toContain(steps()[0]!.status));
    expect(steps()[0]).toMatchObject({ status: 'completed', progress: 'Half of it', result: 'all' });
    await settles(() => expect(steps()[1]).toMatchObject({ status: 'active' }));
    await answered(ask('flows', 'stop', { run: runs({ flow: id, limit: 1 })[0]!.id }));
    await settles(() => expect(steps()[1]!.status).toBe('stopped'));
    expect(steps()[1]).toMatchObject({ progress: 'Putting it back' });
  });
});

describe('running one now', () => {
  it('runs what is on the screen, saved or not, and can be stopped', async () => {
    const id = create('Flow', document('Mine', []));
    const flow = { id, ...document('Mine', [code('say', 'return params.event.words;'), endless]) };
    const started = await answered(ask('flows', 'runNow', { flow, trigger: 'start', payload: { words: 'hi' } }));
    await settles(() => expect(run({ id: started })!.children).toMatchObject([{ result: 'hi' }, { status: 'active' }]));
    expect(await answered(ask('flows', 'stop', { run: started }))).toBe(true);
    await settles(() => expect(of(id)).toEqual(['stopped']));
    expect(await answered(ask('flows', 'stop', { run: started }))).toBe(false);
    expect(await ask('flows', 'runNow', { flow, trigger: 'gone', payload: {} })).toMatchObject({ failure: { kind: 'not-found' } });
  });

  it('answers once the run is in the history, and inside a unit says what is wrong, whether or not that is kept', async () => {
    const flow = { id: 'Flow-new' as const, ...document('Mine', [endless]) };
    const now = () => ask('flows', 'runNow', { flow, trigger: 'start', payload: {} });
    const inHistory = now().then((outcome) => outcome.ok && run({ id: outcome.value }));
    expect(await inHistory).toMatchObject({ label: 'Mine', status: 'active' });

    const asked: ReturnType<typeof now>[] = [];
    transact(() => void asked.push(now()));
    expect(() =>
      transact(() => {
        asked.push(now());
        throw new Error('boom');
      }),
    ).toThrow('boom');
    for (const outcome of asked) {
      expect(await refused(outcome)).toMatchObject({ kind: 'failed', message: expect.stringContaining('WROTE_INSIDE_A_STEP') });
    }
    // It is a mistake in the code that asks, so whoever wrote that reads of it in the log too
    expect(takeSystemErrors()).toHaveLength(2);
    expect(of(flow.id)).toEqual(['active']);
  });
});

it('says which flows end with the app: those that run, until they are over', async () => {
  const underWay = app.watchView<string[]>('flows', 'underWay');
  onTestFinished(() => underWay.stop());
  const says = (...lines: string[]) => settles(() => expect(underWay.updates.at(-1)).toMatchObject({ ok: true, value: lines }));
  const inner = create('Flow', document('Inner', [endless]));
  const id = await on('Outer', [{ id: 'inner', type: 'run-flow', flow: inner }]);
  await says();
  flows.emit('rang');
  await says('The flow “Outer”');
  await answered(ask('flows', 'stop', { run: runs({ flow: id, limit: 1 })[0]!.id }));
  await says();
});

describe('what needs the person', () => {
  const told = () => {
    const attention = app.watchView('flows', 'attention');
    onTestFinished(() => attention.stop());
    return () => {
      const last = attention.updates.at(-1);
      return last?.ok ? (last.value as readonly AttentionItem[]) : [];
    };
  };

  it('is what a step tells them, from wherever in the run, until they look at it', async () => {
    const list = told();
    const inner = create('Flow', document('Inner', [code('tell', "await 0; services.flows.notify('Inner done');")]));
    const id = await on('Outer', [
      code('tell', "services.flows.notify('Half way', 'So far');"),
      { id: 'inner', type: 'run-flow', flow: inner },
    ]);
    flows.emit('rang');
    await settles(() =>
      expect(list().map(({ title, detail }) => [title, detail])).toEqual([
        ['Half way', 'So far'],
        ['Inner done', undefined],
      ]),
    );
    const [ran] = runs({ flow: id, limit: 1 });
    expect(list().map(({ open }) => open)).toEqual([1, 2].map(() => ({ type: 'PAGE.GO', name: 'Run', params: { id: ran!.id } })));
    await answered(ask('flows', 'seen', { run: ran!.id }));
    await settles(() => expect(list()).toEqual([]));
  });

  it('is a flow that failed by itself, for as long as it is on', async () => {
    const list = told();
    const id = await on('Broken', [code('read', 'return params.event.a.b;')]);
    flows.emit('rang');
    await settles(() => expect(of(id)).toEqual(['failed']));
    flows.emit('rang');
    await settles(() => expect(of(id)).toEqual(['failed', 'failed']));
    await settles(() =>
      expect(list()).toMatchObject([{ reason: 'error', title: 'Broken', detail: expect.stringContaining("reading 'b'") }]),
    );
    await answered(ask('flows', 'setEnabled', { id, enabled: false }));
    await settles(() => expect(list()).toEqual([]));
  });

  it('is nothing of a run that went with the data it was in', async () => {
    const list = told();
    const titles = () => list().map(({ title }) => title);
    for (const title of ['Before', 'After']) {
      await on(title, [code('tell', `services.flows.notify('${title}');`)], { event: title });
      flows.emit(title);
      await settles(() => expect(titles()).toContain(title));
      // The first is of a run that a restore takes away, the other of one that the backup has
      if (title === 'Before') services.runHistory.prune({ before: Date.now() + 1 });
    }
    app.send('flows', { type: 'NOTICE', title: 'Of a script tried by itself', text: '' });
    await settles(() => expect(titles()).toHaveLength(3));

    await app.send('flows', { type: 'DATA_REPLACING' });
    await app.send('flows', { type: 'DATA_REPLACED', by: 'restore' });
    await settles(() => expect(titles()).toEqual(['After', 'Of a script tried by itself']));
  });
});

describe('what a window sees of the runs', () => {
  it('is the newest of all flows, and of one also those within another’s', async () => {
    const inner = await on('Inner', [], { event: 'never' });
    const outer = await on('Outer', [{ id: 'call', type: 'run-flow', flow: inner }]);
    const list = app.watchView('flows', 'runs', { limit: 2 });
    flows.emit('rang');
    await settles(() =>
      expect(list.updates.at(-1)).toMatchObject({ ok: true, value: [{ flow: outer, status: 'completed' }, { label: 'Probe' }] }),
    );
    const [ran] = runs({ flow: outer, limit: 1 });
    expect(runs({ flow: inner, limit: 5 })).toMatchObject([{ status: 'completed', within: { id: ran!.id, label: 'Outer' } }]);
    expect(lastRuns({ flows: [outer, inner, 'Flow-none'] })).toMatchObject({ [outer]: { flow: outer }, [inner]: { flow: inner } });
  });

  it('is also what a trigger last started on, whole again where the history kept a part', async () => {
    const id = await on('Long', []);
    const started = { flow: id, trigger: 'start', event: 'rang' };
    expect(eventToTry(started)).toBeNull();
    flows.emit('rang', { short: 'yes', long: { text: 'word '.repeat(5000) } });
    await settles(() => expect(of(id)).toEqual(['completed']));
    expect(eventToTry(started)).toEqual({
      payload: { short: 'yes', long: { text: expect.stringMatching(/^word word .*\.\.\.$/) } },
      isReal: true,
    });
    expect(eventToTry({ ...started, trigger: 'other' })).toBeNull();
    expect(eventToTry({ ...started, event: 'sang' })).toBeNull();
  });

  it('is an event about what the user worked on last, where the trigger has not started on one', () => {
    const waits = { flow: 'Flow-new', trigger: 'start', event: 'thread.status.changed' };
    expect(eventToTry(waits)).toEqual({ payload: { threadId: 'Thread id', status: 'Status' }, isReal: false });
    const thread = (status: string, updatedAt: number) =>
      create('Thread', { topic: 'Roof', instructions: '', status, timestamp: 1, updatedAt });
    const threadId = thread('Done', 2);
    thread('Open', 1);
    expect(eventToTry(waits)).toEqual({ payload: { threadId, status: 'Done' }, isReal: false });
  });
});

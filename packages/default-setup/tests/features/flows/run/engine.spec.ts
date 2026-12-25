import { AsyncResource } from 'node:async_hooks';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import type { FlowTrigger } from '@apackdev/sdk/define';
import { describe, expect, it, onTestFinished } from 'vitest';
import { createFlowEngine, type FailedRun } from '#features/flows/run/engine.ts';
import type { RunnableFlow } from '#features/flows/run/runner.ts';
import { flow, runLog, runToolsFor, steps, trigger, type Does } from '../../../_support/flow-runs.ts';
import { handClock, HOUR, MINUTE } from '../../../_support/hand-clock.ts';

/** Lets everything that waits on nothing but the code go on */
const rest = () => new Promise<void>((resolve) => setImmediate(resolve));

const off = (flow: RunnableFlow) => ({ ...flow, enabled: false });

/** An engine with these flows, each of them on unless it is `off` */
function engineOf(flows: RunnableFlow[], does: Does = {}) {
  const runs = runLog();
  const time = handClock('2026-12-23T08:58');
  const warnings: string[] = [];
  const failed: FailedRun[] = [];
  const engine = createFlowEngine({
    tools: runToolsFor(runs.log, does),
    clock: time.clock,
    warn: (message) => warnings.push(message),
    failed: (run) => failed.push(run),
  });
  const set = (...now: RunnableFlow[]) => engine.setFlows(now.map((flow) => ({ enabled: true, ...flow })));
  set(...flows);
  onTestFinished(() => engine.close());
  /** The events the runs so far started on, with how each run is */
  const started = () => runs.entries.filter(({ kind }) => kind === 'flow').map(({ event, state }) => `${String(event!.payload)} ${state}`);
  return {
    ...runs,
    engine,
    time,
    warnings,
    failed,
    started,
    set,
    ring: (payload: unknown, only?: string) => engine.emit({ name: 'rang', payload }, only),
  };
}

/** A step that is done when the spec says so, by what the event carried */
function heldStep() {
  const held = new Map<unknown, PromiseWithResolvers<void>>();
  const done = async (payload: unknown) => {
    held.get(payload)!.resolve();
    await rest();
  };
  const does: Does = {
    wait: ({ event }) => {
      held.set(event, Promise.withResolvers());
      return held.get(event)!.promise;
    },
  };
  return { does, done };
}

describe('an event', () => {
  it('starts each flow that waits for it, with what it carries', async () => {
    const run = engineOf([
      flow('A', [trigger(steps('a'))]),
      flow('B', [trigger(steps('b1')), trigger(steps('b2'), { id: 'again' })]),
      flow('Other', [trigger(steps('c'), { on: { event: 'called' } })]),
    ]);
    run.ring('one');
    await rest();
    expect(run.lines()).toEqual(['A completed', '  a completed', 'B completed', '  b1 completed', 'B completed', '  b2 completed']);
    expect(run.started()).toEqual(['one completed', 'one completed', 'one completed']);
  });

  it('may be for one flow alone', async () => {
    const run = engineOf([flow('A', [trigger(steps('a'))]), flow('B', [trigger(steps('b'))])]);
    run.ring('one', 'Flow-B');
    await rest();
    expect(run.lines()).toEqual(['B completed', '  b completed']);
  });

  it('starts nothing that is off, which a flow that is on can still run', async () => {
    const run = engineOf([
      flow('A', [trigger([{ id: 'b', type: 'run-flow', flow: 'Flow-B' }])]),
      off(flow('B', [trigger(steps('c'))])),
      off(flow('Daily', [trigger(steps('d'), { on: { schedule: '0 9 * * *' } })])),
    ]);
    run.ring('one');
    run.ring('two', 'Flow-B');
    run.time.pass(2 * MINUTE);
    await rest();
    expect(run.lines()).toEqual(['A completed', '  b completed', '    B completed', '      c completed']);
  });

  it('is the same for each of them, whatever another makes of it', async () => {
    const seen: unknown[] = [];
    const run = engineOf([flow('A', [trigger(steps('a'))]), flow('B', [trigger(steps('a'))])], {
      a: ({ event }) => {
        seen.push({ ...(event as object) });
        (event as { title: string }).title = 'Changed';
      },
    });
    const sent = { title: 'Milk' };
    run.ring(sent);
    await rest();
    expect(seen).toEqual([{ title: 'Milk' }, { title: 'Milk' }]);
    expect(sent).toEqual({ title: 'Milk' });
  });
});

describe('an event that can start no run', () => {
  const twoFlows = () => engineOf([flow('A', [trigger(steps('a'))]), flow('B', [trigger(steps('b'))])]);
  const BOTH_COMPLETED = ['A completed', '  a completed', 'B completed', '  b completed'];

  it('for what it carries fails in each flow, and the next one starts them', async () => {
    const run = twoFlows();
    run.ring({ call: () => 1 });
    run.ring('two');
    await rest();
    expect(run.lines()).toEqual(['A failed', 'B failed', ...BOTH_COMPLETED]);
    const why = `failed: The data of "rang" includes something that can't be copied: $.event.call (function)`;
    expect(run.warnings).toEqual([`"A" ${why}`, `"B" ${why}`]);
  });

  it('since none can be written down is told of for each flow, and the next one starts them', async () => {
    const run = twoFlows();
    const { start } = run.log;
    run.log.start = () => {
      throw new Error('The disk is full');
    };
    run.ring('one');
    run.log.start = start;
    run.ring('two');
    await rest();
    expect(run.lines()).toEqual(BOTH_COMPLETED);
    expect(run.warnings).toEqual(['"A" could not be started: The disk is full', '"B" could not be started: The disk is full']);
  });
});

describe('a run that nobody was looking at', () => {
  const breaks: Does = {
    a: () => {
      throw new Error('No key');
    },
  };

  it('is told of when it fails, with what went wrong and which run it was', async () => {
    const run = engineOf([flow('A', [trigger(steps('a'))]), flow('B', [trigger(steps('b'))])], breaks);
    run.ring('one');
    await rest();
    expect(run.failed).toEqual([{ flow: { id: 'Flow-A', label: 'A' }, trigger: 'start', error: 'a: No key', run: run.entries[0]!.id }]);
  });

  it('is not told of when the person ran it, or stopped it', async () => {
    const held = heldStep();
    const run = engineOf([flow('A', [trigger(steps('a'))]), flow('Wait', [trigger(steps('wait'), { on: { event: 'called' } })])], {
      ...breaks,
      ...held.does,
    });
    run.engine.runNow(flow('A', [trigger(steps('a'))]), trigger(steps('a')), 'by hand');
    run.engine.emit({ name: 'called', payload: 'one' });
    await rest();
    run.engine.stopAll();
    await rest();
    expect(run.lines()).toEqual(['A failed', '  a failed', 'Wait stopped', '  wait stopped']);
    expect(run.failed).toEqual([]);
  });
});

describe('an event that comes during the run it would start', () => {
  const ringTwice = async (overlap?: FlowTrigger['overlap']) => {
    const { does, done } = heldStep();
    const run = engineOf([flow('A', [trigger(steps('wait'), overlap && { overlap })])], does);
    for (const payload of ['one', 'two', 'three']) run.ring(payload);
    await rest();
    return { ...run, done };
  };

  it('waits for it to end, in the order they came', async () => {
    const run = await ringTwice();
    expect(run.started()).toEqual(['one running']);
    await run.done('one');
    expect(run.started()).toEqual(['one completed', 'two running']);
    await run.done('two');
    await run.done('three');
    expect(run.started()).toEqual(['one completed', 'two completed', 'three completed']);
  });

  it('is let go when the trigger skips', async () => {
    const run = await ringTwice('skip');
    await run.done('one');
    expect(run.started()).toEqual(['one completed']);
    run.ring('four');
    await rest();
    expect(run.started()).toEqual(['one completed', 'four running']);
  });

  it('starts another when they may run at once', async () => {
    const run = await ringTwice('parallel');
    expect(run.started()).toEqual(['one running', 'two running', 'three running']);
  });

  it('is told of when so many wait that it is let go', async () => {
    const { does } = heldStep();
    const run = engineOf([flow('A', [trigger(steps('wait'))]), flow('B', [trigger(steps('wait'), { overlap: 'parallel' })])], does);
    for (let n = 0; n <= 101; n++) run.ring(n);
    expect(run.warnings).toEqual([
      '"B" is 100 events behind, and missed one',
      '"A" is 100 events behind, and missed one',
      '"B" is 100 events behind, and missed one',
    ]);
  });

  it('starts a run after one that failed', async () => {
    const run = engineOf([flow('A', [trigger(steps('fail'))])], {
      fail: () => {
        throw new Error('No');
      },
    });
    run.ring('one');
    run.ring('two');
    await rest();
    expect(run.started()).toEqual(['one failed', 'two failed']);
    expect(run.warnings).toEqual(['"A" failed: fail: No', '"A" failed: fail: No']);
  });
});

describe('a flow that is changed', () => {
  it('runs as it is now from the next event on, and as it was in the run that is going on', async () => {
    const { does, done } = heldStep();
    const run = engineOf([flow('A', [trigger(steps('wait', 'old'))])], does);
    run.ring('one');
    run.ring('two');
    await rest();
    run.set(flow('A', [trigger(steps('new'))]));
    await done('one');
    expect(run.lines()).toEqual(['A completed', '  wait completed', '  old completed', 'A completed', '  new completed']);
  });

  it('lets what waits go when it is switched off, and its run end', async () => {
    const { does, done } = heldStep();
    const it = flow('A', [trigger(steps('wait'))]);
    const run = engineOf([it], does);
    run.ring('one');
    run.ring('two');
    await rest();
    run.set(off(it));
    run.ring('three');
    // On again before that run is over: it is still waited for
    run.set(it);
    run.ring('four');
    await rest();
    expect(run.started()).toEqual(['one running']);
    await done('one');
    expect(run.started()).toEqual(['one completed', 'four running']);
  });

  it('ends where it is when it is deleted, with what waits for it', async () => {
    const { does } = heldStep();
    const other = flow('B', [trigger(steps('wait'))]);
    const run = engineOf([flow('A', [trigger(steps('wait'))]), other], does);
    run.ring('one');
    run.ring('two');
    await rest();
    run.set(other);
    await rest();
    expect(run.lines()).toEqual(['A stopped', '  wait stopped', 'B running', '  wait running']);
    expect(run.warnings).toEqual([]);
  });
});

describe('a schedule', () => {
  const daily = flow('Daily', [trigger(steps('a'), { on: { schedule: '0 9 * * *' } })]);

  it('starts its flow with the time it came', async () => {
    const run = engineOf([daily]);
    run.time.pass(2 * MINUTE);
    await rest();
    const at = new Date('2026-12-23T09:00').getTime();
    expect(run.entries[0]).toMatchObject({
      state: 'completed',
      event: { name: 'schedule', payload: { at, date: '2026-12-23', time: '09:00' } },
    });
  });

  it('starts it once when the computer slept past it, however often it came', async () => {
    const run = engineOf([daily]);
    run.time.sleep(30 * HOUR);
    run.time.pass(MINUTE);
    await rest();
    expect(run.lines()).toEqual(['Daily completed', '  a completed']);
  });

  it('is missed while flows are paused, and by a flow that was switched off', async () => {
    const run = engineOf([daily]);
    run.engine.setPaused(true);
    run.time.pass(2 * MINUTE);
    run.engine.setPaused(false);
    run.set(off(daily));
    run.time.pass(25 * HOUR);
    await rest();
    expect(run.lines()).toEqual([]);
  });
});

describe('running a flow now', () => {
  it('runs it with what it is given, on or off, and answers which run it is', async () => {
    const it = flow('Off', [trigger(steps('a')), trigger(steps('b'), { id: 'other', on: { schedule: '0 9 * * *' } })]);
    const run = engineOf([off(it)]);
    const id = run.engine.runNow(it, it.triggers[1]!, 'mine');
    expect(run.find(id)).toMatchObject({
      state: 'running',
      triggerId: 'other',
      event: { name: 'schedule', payload: 'mine', isByHand: true },
    });
    await rest();
    expect(run.lines()).toEqual(['Off completed', '  b completed']);
  });

  it('does not wait for a run that is going on', async () => {
    const { does } = heldStep();
    const it = flow('A', [trigger(steps('wait'))]);
    const run = engineOf([it], does);
    run.ring('one');
    run.engine.runNow(it, it.triggers[0]!, 'mine');
    expect(run.started()).toEqual(['one running', 'mine running']);
  });
});

it('stops one run, and no run that is over', async () => {
  const { does, done } = heldStep();
  const run = engineOf([flow('A', [trigger(steps('wait'), { overlap: 'parallel' })])], does);
  run.ring('one');
  run.ring('two');
  await rest();
  expect(run.engine.stop('run-1')).toBe(true);
  await done('two');
  expect(run.started()).toEqual(['one stopped', 'two completed']);
  expect(run.engine.stop('run-1')).toBe(false);
  expect(run.engine.stop('run-2')).toBe(false);
});

it('a pause holds every run before its next step, and what happens meanwhile, until flows go on', async () => {
  const { does, done } = heldStep();
  const run = engineOf([flow('A', [trigger(steps('wait', 'b'))])], does);
  run.ring('one');
  run.ring('two');
  await rest();
  run.engine.setPaused(true);
  await done('one');
  expect(run.lines()).toEqual(['A running', '  wait completed']);
  run.engine.setPaused(false);
  await rest();
  expect(run.lines()).toEqual(['A completed', '  wait completed', '  b completed', 'A running', '  wait running']);
});

it('every run is stopped, with what waits for them, and the next event starts one again', async () => {
  const { does } = heldStep();
  const run = engineOf([flow('A', [trigger(steps('wait'))]), flow('B', [trigger(steps('wait'))])], does);
  run.ring('one');
  run.ring('two');
  await rest();
  run.engine.stopAll();
  await rest();
  expect(run.started()).toEqual(['one stopped', 'one stopped']);
  run.ring('three');
  expect(run.started()).toEqual(['one stopped', 'one stopped', 'three running', 'three running']);
});

it('a run can be stopped while flows are paused', async () => {
  const run = engineOf([flow('A', [trigger(steps('a'))])]);
  run.engine.setPaused(true);
  run.ring('one');
  await rest();
  run.engine.stop('run-1');
  await rest();
  expect(run.lines()).toEqual(['A stopped']);
});

describe('an event that a run itself made happen', () => {
  const LET_GO = `"Ping" doesn't start again on "rang", which its own run led to`;

  it('doesn’t start the same steps again, and the app is told so', async () => {
    const run = engineOf([flow('Ping', [trigger(steps('ring'))])], {
      ring: async () => {
        await Promise.resolve();
        run.ring('by itself');
      },
    });
    run.ring('one');
    await rest();
    expect(run.started()).toEqual(['one completed']);
    expect(run.warnings).toEqual([LET_GO]);
    run.ring('two');
    await rest();
    expect(run.started()).toEqual(['one completed', 'two completed']);
  });

  it('starts any others, of the same flow too, by which the first aren’t started again either', async () => {
    const answers = { on: { event: 'answered' } };
    const flows = [
      flow('Ping', [trigger(steps('answer')), trigger(steps('ring'), { id: 'more', ...answers })]),
      flow('Pong', [trigger(steps('ring'), answers)]),
    ];
    const run = engineOf(flows, {
      answer: () => run.engine.emit({ name: 'answered', payload: 'answer' }),
      ring: () => run.ring('ring'),
    });
    run.ring('one');
    await rest();
    expect(run.started()).toEqual(['one completed', 'answer completed', 'answer completed']);
    expect(run.warnings).toEqual([LET_GO, LET_GO]);
  });

  it('after it was over is taken for a new one, until that has come ten times in a row', async () => {
    const run = engineOf([flow('Ping', [trigger(steps('leave'))])], {
      // Nobody waits for it
      leave: () => void rest().then(() => run.ring('late')),
    });
    run.ring('one');
    for (let turn = 0; turn < 30; turn++) await rest();
    expect(run.started()).toEqual(['one completed', ...Array<string>(9).fill('late completed')]);
    expect(run.warnings).toEqual([LET_GO]);
  });

  it('was not, where a program tells it that a run was the first to need', async () => {
    let program: AsyncResource | undefined;
    const run = engineOf([flow('Ping', [trigger(steps('ask'))])], { ask: () => void (program ??= new AsyncResource('program')) });
    run.ring('one');
    await rest();
    for (let turn = 0; turn < 20; turn++) {
      program!.runInAsyncScope(() => run.ring('by the user'));
      await rest();
    }
    expect(run.started()).toHaveLength(21);
    expect(run.warnings).toEqual([]);
  });
});

describe('when the app closes', () => {
  it('every run ends as stopped, and nothing starts another', async () => {
    const { does } = heldStep();
    const run = engineOf(
      [flow('A', [trigger(steps('wait'))]), flow('Often', [trigger(steps('b'), { on: { schedule: '* * * * *' } })])],
      does,
    );
    run.ring('one');
    run.ring('two');
    await rest();
    await run.engine.close();
    run.ring('three');
    run.time.pass(5 * MINUTE);
    await rest();
    expect(run.lines()).toEqual(['A stopped', '  wait stopped']);
    expect(run.time.timers()).toBe(0);
  });
});

it('nothing of a run is kept once it is over', async () => {
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  let id = 0;
  const kept: WeakRef<object>[] = [];
  const engine = createFlowEngine({
    tools: {
      ...runToolsFor({ start: () => ({ id: `run-${++id}` }), update() {}, finish() {} }),
      perform: async (_step, data) => {
        const result = { large: true };
        kept.push(new WeakRef(data), new WeakRef(result));
        return result;
      },
    },
  });
  engine.setFlows([{ ...flow('A', [trigger(steps('a', 'b'))]), enabled: true }]);
  engine.emit({ name: 'rang', payload: { large: true } });
  await rest();
  collect();
  expect(kept.map((ref) => ref.deref())).toEqual([undefined, undefined, undefined, undefined]);
});

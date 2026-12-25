import type { FlowStep } from '@apackdev/sdk/define';
import { describe, expect, it } from 'vitest';
import { startRun, type FlowEvent, type RunnableFlow } from '#features/flows/run/runner.ts';
import { flow, runLog, runToolsFor, steps, trigger, type Does } from '../../../_support/flow-runs.ts';

const RANG: FlowEvent = { name: 'rang', payload: { times: 2 } };

interface Around {
  event?: FlowEvent;
  others?: RunnableFlow[];
  gate?: Promise<void>;
}

/** Runs a flow's first trigger. `gate` holds the run before each of its steps until it is opened */
function start(it: RunnableFlow, does: Does = {}, { event = RANG, others = [], gate }: Around = {}) {
  const runs = runLog();
  const stop = new AbortController();
  const tools = { ...runToolsFor(runs.log, does, others), gate: async () => gate };
  const { id, ended } = startRun(it, it.triggers[0]!, event, tools, stop.signal);
  // What a spec doesn't wait for is read from the log
  ended.catch(() => {});
  return { ...runs, id, ended, stop: () => stop.abort(new Error('Stopped')) };
}

describe('a run', () => {
  it('takes the steps in order, each with what the ones before answered', async () => {
    const run = start(flow('Greet', [trigger(steps('a', 'b', 'c'))]), {
      a: async ({ event }) => (event as { times: number }).times,
      b: ({ last }) => `b after ${String(last)}`,
      c: ({ steps: { a, b }, flow: { label } }) => [label, a, b],
    });
    expect(await run.ended).toEqual(['Greet', 2, 'b after 2']);
    expect(run.lines()).toEqual(['Greet completed', '  a completed', '  b completed', '  c completed']);
    expect(run.find(run.id)).toMatchObject({
      kind: 'flow',
      flowId: 'Flow-Greet',
      triggerId: 'start',
      event: RANG,
      result: ['Greet', 2, 'b after 2'],
    });
    expect(run.step('b')).toMatchObject({ kind: 'step', type: 'action', result: 'b after 2' });
  });

  it('is in the log before anything it does, with what each step was given and how far it is', async () => {
    const run = start(flow('Greet', [trigger(steps('a'))]), {
      a: (_data, { given, progress }) => {
        given({ to: 'you' });
        progress('Halfway');
        return new Promise(() => {});
      },
    });
    expect(run.lines()).toEqual(['Greet running']);
    await Promise.resolve();
    expect(run.step('a')).toMatchObject({ state: 'running', input: { to: 'you' }, progress: 'Halfway' });
  });

  it('of nothing ends at once', async () => {
    expect(await start(flow('Empty', [trigger([])])).ended).toBeUndefined();
  });
});

describe('a branch', () => {
  const branch = (more: Partial<Extract<FlowStep, { type: 'branch' }>> = {}): FlowStep => ({
    id: 'choose',
    type: 'branch',
    branches: [
      { label: 'Often', when: { all: [{ path: '$.event.times', op: 'greater', value: 5 }] }, steps: steps('often') },
      { when: { code: 'event.times === 2 && last === "a"' }, steps: steps('twice', 'more') },
      { when: { all: [{ path: '$.event.times', op: 'equals', value: 2 }] }, steps: steps('late') },
    ],
    ...more,
  });

  it('takes the first whose condition holds, and the flow goes on after it', async () => {
    const run = start(flow('Choose', [trigger([...steps('a'), branch(), ...steps('b')])]), {
      b: ({ last, steps: { choose } }) => [last, choose],
    });
    expect(await run.ended).toEqual(['more', { taken: 'Branch 2' }]);
    expect(run.lines()).toEqual([
      'Choose completed',
      '  a completed',
      '  choose completed',
      '    twice completed',
      '    more completed',
      '  b completed',
    ]);
  });

  it('that takes none does what is for otherwise, or nothing', async () => {
    const never = [{ when: { code: 'false' }, steps: steps('never') }];
    const otherwise = start(flow('Choose', [trigger([...steps('a'), branch({ branches: never, else: steps('other') })])]));
    expect(await otherwise.ended).toBe('other');
    expect(otherwise.step('choose')!.result).toEqual({ taken: 'Otherwise' });
    const named = start(flow('Choose', [trigger([branch({ branches: never, else: steps('other'), elseLabel: 'All the rest' })])]));
    await named.ended;
    expect(named.step('choose')!.result).toEqual({ taken: 'All the rest' });

    const nothing = start(flow('Choose', [trigger([...steps('a'), branch({ branches: never })])]));
    expect(await nothing.ended).toBe('a');
    expect(nothing.step('choose')!.result).toEqual({ taken: null });
  });

  it('whose condition can not be told fails, naming the branch', async () => {
    const run = start(
      flow('Choose', [
        trigger([
          branch({
            branches: [
              { when: { code: 'false' }, steps: [] },
              { when: { code: 'event.a.b' }, steps: [] },
            ],
          }),
        ]),
      ]),
    );
    await expect(run.ended).rejects.toThrow("choose: Branch 2: Cannot read properties of undefined (reading 'b') (line 1)");
  });
});

describe('a flow that a step runs', () => {
  const greet = flow('Greet', [trigger(steps('hello', 'bye')), trigger(steps('second'), { id: 'other' })]);
  const call = (more: object = {}): FlowStep => ({ id: 'call', type: 'run-flow', flow: greet.id, ...more });

  it('runs under the step, whose result is that of the last step it took', async () => {
    const run = start(
      flow('Outer', [trigger([call(), ...steps('after')])]),
      { after: ({ last }) => `after ${String(last)}` },
      { others: [greet] },
    );
    expect(await run.ended).toBe('after bye');
    expect(run.lines()).toEqual([
      'Outer completed',
      '  call completed',
      '    Greet completed',
      '      hello completed',
      '      bye completed',
      '  after completed',
    ]);
  });

  it('has what happened to the flow around it, or what the step gives it, and reads only its own steps', async () => {
    const seen: unknown[] = [];
    const does: Does = { hello: ({ event, steps: own }) => void seen.push(event, Object.keys(own)) };
    await start(flow('Outer', [trigger([...steps('a'), call()])]), does, { others: [greet] }).ended;
    await start(flow('Outer', [trigger([...steps('a'), call({ event: { said: '{{ $.last }}!' } })])]), does, { others: [greet] }).ended;
    expect(seen).toEqual([{ times: 2 }, [], { said: 'a!' }, []]);
  });

  it('takes the steps of the trigger that was chosen', async () => {
    expect(await start(flow('Outer', [trigger([call({ trigger: 'other' })])]), {}, { others: [greet] }).ended).toBe('second');
  });

  it.each([
    ['is gone', call(), [], 'call: The flow no longer exists'],
    ['was never chosen', call({ flow: undefined }), [greet], 'call: No flow is chosen'],
    ['has lost the trigger', call({ trigger: 'gone' }), [greet], 'call: "Greet" has no trigger to run'],
  ])('fails the step when it %s', async (_when, step, others, message) => {
    const run = start(flow('Outer', [trigger([step])]), {}, { others });
    await expect(run.ended).rejects.toThrow(message);
    expect(run.lines()).toEqual(['Outer failed', '  call failed']);
  });

  it('that fails, fails the step with why', async () => {
    const does: Does = {
      hello: () => {
        throw new Error('No voice');
      },
    };
    const run = start(flow('Outer', [trigger([call(), ...steps('after')])]), does, { others: [greet] });
    await expect(run.ended).rejects.toThrow(/^hello: No voice$/);
    expect(run.lines()).toEqual(['Outer failed', '  call failed', '    Greet failed', '      hello failed']);
  });

  it('that runs itself ends, naming how it got there', async () => {
    const itself = flow('Loop', [trigger([{ id: 'again', type: 'run-flow', flow: 'Flow-Loop' }])]);
    const run = start(itself, {}, { others: [itself] });
    await expect(run.ended).rejects.toThrow('Flows can run each other up to 10 levels deep, and "Loop" is one level more: Loop → Loop');
    expect(run.entries.filter(({ kind }) => kind === 'flow')).toHaveLength(10);
  });
});

describe('an event that carries more than data', () => {
  const holdsItself: Record<string, unknown> = { stop: () => {} };
  holdsItself.itself = holdsItself;

  it.each([
    ['a function', { title: 'Milk', call: () => 1 }, '$.event.call (function)'],
    [
      'a promise further in',
      { agents: [{ id: 'a' }, { 'id': 'b', 'is done': Promise.resolve() }] },
      '$.event.agents[1]["is done"] (Promise)',
    ],
    ['a function beside itself', { all: holdsItself }, '$.event.all.stop (function)'],
    ['nothing but a symbol', Symbol('it'), '$.event (symbol)'],
  ])('fails the run, saying where: %s', async (_what, payload, where) => {
    const run = start(flow('Greet', [trigger(steps('a'))]), {}, { event: { name: 'rang', payload } });
    await expect(run.ended).rejects.toThrow(`The data of "rang" includes something that can't be copied: ${where}`);
    expect(run.lines()).toEqual(['Greet failed']);
  });

  it('fails the flow that a step runs with it, and the step', async () => {
    const greet = flow('Greet', [trigger(steps('hello'))]);
    const call: FlowStep = { id: 'call', type: 'run-flow', flow: greet.id, event: { tool: '$.last' } };
    const run = start(flow('Outer', [trigger([...steps('make'), call])]), { make: () => () => 1 }, { others: [greet] });
    await expect(run.ended).rejects.toThrow('$.event.tool (function)');
    expect(run.lines()).toEqual(['Outer failed', '  make completed', '  call failed', '    Greet failed']);
  });
});

describe('a step that fails', () => {
  const does: Does = {
    b: () => {
      throw new Error('No luck');
    },
  };

  it('ends the run, with the error at the step', async () => {
    const run = start(flow('Try', [trigger(steps('a', 'b', 'c'))]), does);
    await expect(run.ended).rejects.toThrow('b: No luck');
    expect(run.lines()).toEqual(['Try failed', '  a completed', '  b failed']);
    expect(run.step('b')!.error).toBe('No luck');
    expect(run.find(run.id).error).toBe('b: No luck');
  });

  it('is gone past when it says so, and the next steps read what went wrong', async () => {
    const list: FlowStep[] = [{ id: 'b', type: 'action', onError: 'continue' }, ...steps('c')];
    const run = start(flow('Try', [trigger(list)]), { ...does, c: ({ last, steps: { b } }) => [last, b] });
    expect(await run.ended).toEqual([{ error: 'No luck' }, { error: 'No luck' }]);
    expect(run.lines()).toEqual(['Try completed', '  b failed', '  c completed']);
  });
});

describe('a run that is stopped', () => {
  it('ends at once, whatever its step is doing, and what that answers later is nobody’s', async () => {
    const slow = Promise.withResolvers<string>();
    let heard: AbortSignal | undefined;
    const run = start(flow('Slow', [trigger(steps('wait', 'after'))]), {
      wait: (_data, { signal }) => {
        heard = signal;
        return slow.promise;
      },
    });
    await Promise.resolve();
    run.stop();
    await expect(run.ended).rejects.toThrow('Stopped');
    expect(heard!.aborted).toBe(true);
    slow.resolve('late');
    await slow.promise;
    expect(run.lines()).toEqual(['Slow stopped', '  wait stopped']);
    expect(run.step('wait')).not.toHaveProperty('result');
  });

  it('stops everything it is inside of, even past a step that goes on when it fails', async () => {
    const inner = flow('Inner', [trigger(steps('wait'))]);
    const list: FlowStep[] = [
      {
        id: 'choose',
        type: 'branch',
        branches: [{ when: { code: 'true' }, steps: [{ id: 'call', type: 'run-flow', flow: inner.id, onError: 'continue' }] }],
      },
    ];
    const run = start(flow('Outer', [trigger(list)]), { wait: () => new Promise(() => {}) }, { others: [inner] });
    await expect.poll(() => run.step('wait')).toBeDefined();
    run.stop();
    await expect(run.ended).rejects.toThrow('Stopped');
    expect(run.lines()).toEqual(['Outer stopped', '  choose stopped', '    call stopped', '      Inner stopped', '        wait stopped']);
  });
});

it('a run takes no step while its gate is shut', async () => {
  const gate = Promise.withResolvers<void>();
  const run = start(flow('Held', [trigger(steps('a'))]), {}, { gate: gate.promise });
  await Promise.resolve();
  expect(run.lines()).toEqual(['Held running']);
  gate.resolve();
  expect(await run.ended).toBe('a');
});

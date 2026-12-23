// Code from a request in words: what the agent that writes it is told, what of its answer is taken for the code, and what a
// person is told when none comes of it
import { READ_HELPER_NAMES, WRITE_HELPER_NAMES } from '@apackdev/sdk/database-console';
import { createNativePackTestRegistry } from '@apackdev/host/testing';
import { boundEars, untypedCreate, untypedWrite } from '@apackdev/sdk/ears';
import { untypedAsk } from '@apackdev/sdk/events';
import type { CommandScope } from '@apackdev/sdk/framework';
import { resetTestData, startTestRuntime, takeSystemErrors } from '@apackdev/sdk/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HOST_ENTITY_TYPES } from '../../../src/app-state/index.ts';
import { createAppBus } from '../../../src/bus/index.ts';
import { createDeveloper, hostRegistration } from '../../../src/features/index.ts';
import { HOST } from '../../../src/refs.ts';

const registry = createNativePackTestRegistry();
startTestRuntime({ packs: registry, entityTypes: HOST_ENTITY_TYPES });

interface Asked {
  system: string;
  text: string;
}
/** An agent that gives short answers, as a pack has one */
const agent = vi.fn<(asked: Asked, scope: CommandScope) => string | Promise<string>>();
const registerAgent = () =>
  registry.registerPack({
    id: 'helpers',
    features: { helper: { designation: 'agents', commands: { ask: { refuses: ['no-answer'], run: agent } } } },
  });

const write = (kind: 'query' | 'transaction', words: string, options?: { signal: AbortSignal }) =>
  untypedAsk(HOST.developer, { type: 'writeCode', kind, words }, options);
/** What the agent was told before what it was asked */
const told = async (kind: 'query' | 'transaction') => {
  agent.mockReturnValueOnce('return 1');
  await write(kind, 'anything');
  return agent.mock.lastCall![0].system;
};

beforeEach(() => {
  resetTestData();
  agent.mockReset();
  registry.registerPack(hostRegistration({ developer: createDeveloper(registry) }));
  registerAgent();
  const bus = createAppBus(registry).start();
  return () => {
    bus.stop();
    registry.unregisterPack('host');
    if (registry.getPackRegistration('helpers')) registry.unregisterPack('helpers');
  };
});

it('is what the agent answered, without the Markdown it may put around it', async () => {
  for (const answer of ['return 1', '```js\nreturn 1\n```', '```\nreturn 1\n```\n', '\n  return 1  \n']) {
    agent.mockReturnValueOnce(answer);
    expect(await write('query', 'One'), answer).toEqual({ ok: true, value: 'return 1\n' });
  }
  expect(agent.mock.lastCall![0].text).toBe('One');
});

describe('the agent is told', () => {
  it('what the database holds: its types with their fields and a row of each', async () => {
    for (const name of ['Work', 'One', 'Two']) untypedCreate('Collection', { name, description: 'x'.repeat(500) });

    const system = await told('query');
    expect(system).toMatch(/^Collection, 3 rows\n {2}fields: .*\bname\b.*\n {2}one of them: \{.*"name":"Work".*\}$/m);
    expect(system, 'as much of a long text as shows what it is').not.toContain('x'.repeat(100));
  });

  it('which types each kind of link joins, from some rows of each, and how many links there are', async () => {
    const kinds = async () => (await told('query')).match(/^\w+ \(\d+\).*$/gm);
    expect(await kinds()).toBeNull();

    const prompt = (label: string) => untypedCreate('Prompt', { label, inputs: {}, templateFn: '' }).id();
    const work = untypedCreate('Collection', { name: 'Work' }).id();
    for (const name of ['One', 'Two']) untypedWrite(work).link('contains', untypedCreate('Document', { name, content: {} }).id());
    untypedWrite(work).link('contains', prompt('Summary'));
    const flow = untypedCreate('Flow', { label: 'Morning', flowType: 'sequence' }).id();
    untypedWrite(flow).link('contains', untypedCreate('Node', { nodeType: 'event', label: 'Start' }).id());
    const contains = 'contains (4): Collection → Document, Flow → Node, Collection → Prompt';
    expect(await kinds()).toEqual([contains]);

    // More rows without a link than it looks at, in front of the ones that have it
    for (let at = 0; at < 60; at++) prompt(`Prompt ${at}`);
    untypedWrite(prompt('First')).link('instance_of', prompt('Second'));
    expect(await kinds()).toEqual([contains, 'instance_of (1)']);
  });

  it('names that the code can call, and those that write only where it can', async () => {
    const { query, write: writeRow, create } = boundEars();
    const id = create('Collection', { name: 'Work' }).id();
    const answers = [query('Collection'), writeRow(id), [] as unknown[]];
    const called = (system: string) => {
      const [, names = ''] = /# What the code may call\n([\s\S]*?)\n# Examples/.exec(system)!;
      return { functions: [...names.matchAll(/(?<![.\w])(\w+)\(/g)], methods: [...names.matchAll(/\)?\s?\.(\w+)\(/g)] };
    };

    const reading = called(await told('query'));
    expect(reading.functions.length).toBeGreaterThan(3);
    for (const [, name] of reading.functions) expect(READ_HELPER_NAMES).toContain(name);
    const writing = called(await told('transaction'));
    for (const [, name] of writing.functions) expect([...READ_HELPER_NAMES, ...WRITE_HELPER_NAMES]).toContain(name);
    expect(writing.methods.length).toBeGreaterThan(reading.methods.length);
    for (const [, name] of [...reading.methods, ...writing.methods])
      expect(
        [...answers, query].some((answer) => name! in answer),
        name,
      ).toBe(true);
  });
});

describe('without code', () => {
  it('the words are why: those of the agent, that it answered with none, or that there is no agent', async () => {
    agent.mockImplementationOnce((_asked, { refuse }) => {
      throw refuse('no-answer', 'You are not signed in');
    });
    expect(await write('query', 'One')).toEqual({ ok: false, failure: { kind: 'no-answer', message: 'You are not signed in' } });

    agent.mockReturnValueOnce('```\n```');
    expect(await write('query', 'One')).toMatchObject({
      ok: false,
      failure: { kind: 'no-answer', message: expect.stringContaining('no code') },
    });

    registry.unregisterPack('helpers');
    expect(await write('query', 'One')).toMatchObject({
      ok: false,
      failure: { kind: 'no-answer', message: expect.stringContaining('no agent') },
    });
    expect(takeSystemErrors()).toEqual([]);
  });

  it('the agent stops when the person does', async () => {
    const stopping = new AbortController();
    agent.mockImplementationOnce(
      (_asked, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
    );
    const writing = write('query', 'One', { signal: stopping.signal });
    await vi.waitFor(() => expect(agent).toHaveBeenCalled());
    stopping.abort();
    await expect(writing).rejects.toBe(stopping.signal.reason);
    expect(agent.mock.lastCall![1].signal.aborted).toBe(true);
  });
});

// Code from a request in words: who writes it and what they are told, what of the answer is taken for the code, and what a
// person is told when none comes of it
import { READ_HELPER_NAMES, WRITE_HELPER_NAMES } from '@apackdev/sdk/database-console';
import { createNativePackTestRegistry } from '@apackdev/host/testing';
import { boundEars, untypedCreate, untypedWrite } from '@apackdev/sdk/ears';
import { untypedAsk } from '@apackdev/sdk/events';
import type { CommandScope } from '@apackdev/sdk/framework';
import { fakeInference, resetTestData, startTestRuntime, takeSystemErrors, type FakeInference } from '@apackdev/sdk/testing';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { createAppBus } from '../../../src/bus/index.ts';
import { createDeveloper, hostRegistration } from '../../../src/features/index.ts';
import { HOST } from '../../../src/refs.ts';
import { PAGES } from './pages.ts';

const registry = createNativePackTestRegistry();
/** The app's services that a case stands in for */
const standIns = new Map<string, unknown>();
startTestRuntime({
  packs: registry,
  serviceOverrides: standIns,
  ...PAGES,
  entityTypes: [...PAGES.entityTypes, 'Tag'],
  relationKinds: [...PAGES.relationKinds, 'mentions', 'replaces'],
});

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

const write = (kind: 'query' | 'transaction', words: string, options?: { signal?: AbortSignal; model?: string }) =>
  untypedAsk(HOST.developer, 'writeCode', { kind, words, model: options?.model }, { signal: options?.signal });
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

describe('a model that the request names', () => {
  /** Has the models answer with a text, and answers what they were asked */
  const answering = (text: string): FakeInference['calls'] => {
    const inference = fakeInference(text);
    standIns.set('inference', inference);
    onTestFinished(() => void standIns.delete('inference'));
    return inference.calls;
  };

  it('writes it in place of the agent, told the same', async () => {
    const system = await told('query');
    const asked = answering('```js\nreturn 2\n```');
    expect(await write('query', 'Two', { model: 'openai:gpt-5' })).toEqual({ ok: true, value: 'return 2\n' });
    expect(asked).toMatchObject([{ model: 'openai:gpt-5', instructions: system, messages: [{ role: 'user', text: 'Two' }] }]);
    expect(agent).toHaveBeenCalledOnce();
  });

  it('has to be one', async () => {
    const asked = answering('return 2');
    expect(await write('query', 'Two', { model: 'my cousin' })).toMatchObject({
      ok: false,
      failure: { kind: 'no-answer', message: expect.stringContaining("“my cousin” isn't a model") },
    });
    expect(asked).toEqual([]);
  });
});

describe('the agent is told', () => {
  it('what the database holds: its types with their fields and a row of each', async () => {
    for (const title of ['Work', 'One', 'Two']) untypedCreate('Document', { title, content: 'x'.repeat(500) });

    const system = await told('query');
    expect(system).toMatch(/^Document, 3 rows\n {2}fields: .*\btitle\b.*\n {2}one of them: \{.*"title":"Work".*\}$/m);
    expect(system, 'as much of a long text as shows what it is').not.toContain('x'.repeat(100));
  });

  it('which types each kind of link joins, from some rows of each, and how many links there are', async () => {
    const kinds = async () => (await told('query')).match(/^\w+ \(\d+\).*$/gm);
    expect(await kinds()).toBeNull();

    const page = (title: string) => untypedCreate('Document', { title }).id();
    const work = page('Work');
    for (const title of ['One', 'Two']) untypedWrite(work).link('has_page', page(title));
    untypedWrite(work).link('mentions', untypedCreate('Tag', { name: 'Urgent' }).id());
    untypedWrite(page('Home')).link('mentions', page('Garden'));
    const links = ['has_page (2): Document → Document', 'mentions (2): Document → Tag, Document → Document'];
    expect((await kinds())?.toSorted()).toEqual(links);

    // More rows without a link than it looks at, in front of the ones that have it
    const tag = (name: string) => untypedCreate('Tag', { name }).id();
    for (let at = 0; at < 60; at++) tag(`Tag ${at}`);
    untypedWrite(tag('First')).link('replaces', tag('Second'));
    expect((await kinds())?.toSorted()).toEqual([...links, 'replaces (1)']);
  });

  it('names that the code can call, and those that write only where it can', async () => {
    const { query, write: writeRow, create } = boundEars();
    const id = create('Document', { title: 'Work' }).id();
    const answers = [query('Document'), writeRow(id), [] as unknown[]];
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
      failure: { kind: 'no-answer', message: expect.stringContaining("didn't contain any code") },
    });

    registry.unregisterPack('helpers');
    expect(await write('query', 'One')).toMatchObject({
      ok: false,
      failure: { kind: 'no-answer', message: expect.stringContaining('No agent is available') },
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

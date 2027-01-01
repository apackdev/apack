// The actions that this pack ships, each run from its text as the app runs it.
import { mockInference, startApp } from '@apackdev/tools/testing/harness';
import { beforeEach, describe, expect, it } from 'vitest';
import { pagesService } from '#features/pages/service.ts';
import { scripts } from '#features/scripts/services.ts';
import { create, query } from '#generated/ears.ts';
import { packId } from '#generated/ref.ts';
import { agentsAtWork, toldTo } from '../agents/be/_support/agents-at-work.ts';

const work = agentsAtWork();
beforeEach(() => startApp({ systems: [] }));

const run = (id: string, params: Record<string, unknown>) => scripts.run(`${packId}/${id}`, params);
/** Each newer than the one before it, which the clock doesn't say of two rows of one millisecond */
const thread = (topic: string, more: { status?: string; archived?: boolean } = {}) =>
  create('Thread', { ...open, topic, createdAt: query.of('Thread').count() + 1, ...more });
/** What a new thread holds */
const open = { topic: 'Roof', instructions: '', status: 'Open', timestamp: 1 };
const topics = (found: unknown) => (found as { rows: { topic: string }[] }).rows.map(({ topic }) => topic);

describe('rows', () => {
  it('are found by what their fields hold, one that isn’t there among them', async () => {
    thread('Roof');
    thread('Garden', { status: 'Done' });
    thread('Cellar', { archived: true });
    thread('Attic', { archived: false });
    expect(await run('find-rows', { type: 'Thread', where: { status: 'Done' } })).toMatchObject({ rows: [{ topic: 'Garden' }], count: 1 });
    // One that doesn't say whether it is archived isn't
    expect(topics(await run('find-rows', { type: 'Thread', where: { status: 'Open', archived: false } }))).toEqual(['Attic', 'Roof']);
    expect(topics(await run('find-rows', { type: 'Thread', where: { archived: null }, isDescending: false }))).toEqual(['Roof', 'Garden']);
  });

  it('are in the order that is asked for, and no more than that', async () => {
    for (const topic of ['Roof', 'garden', 'Cellar']) thread(topic);
    expect(topics(await run('find-rows', { type: 'Thread', limit: 2 }))).toEqual(['Cellar', 'garden']);
    expect(topics(await run('find-rows', { type: 'Thread', sort: 'topic', isDescending: false }))).toEqual(['Cellar', 'garden', 'Roof']);
  });

  it('are found by words, the best first', async () => {
    pagesService.add({ title: 'House', content: 'A roof, among much else that a house has, such as walls and doors' });
    pagesService.add({ title: 'Roof', content: 'The roof' });
    pagesService.add({ title: 'Garden' });
    expect(await run('find-rows', { type: 'Document', search: 'roof' })).toMatchObject({ rows: [{ title: 'Roof' }, { title: 'House' }] });
  });

  it('are made and changed, and answered as they are then', async () => {
    const made = (await run('create-row', { type: 'Thread', fields: open })) as { id: string };
    expect(made).toMatchObject({ ...open, shortCode: 'THR-1' });
    expect(await run('change-row', { id: made.id, fields: { status: 'Done' } })).toMatchObject({
      id: made.id,
      topic: 'Roof',
      status: 'Done',
      updated: true,
    });
    await expect(run('create-row', { type: 'Threat', fields: {} })).rejects.toThrow("unknown type 'Threat'");
  });

  it('that aren’t there to be changed are what the flow says they are: a failure, nothing, or new', async () => {
    const [gone, fields] = ['Thread-gone', open];
    await expect(run('change-row', { id: gone, fields })).rejects.toThrow('There is no row with the ID Thread-gone');
    expect(await run('change-row', { fields, ifMissing: 'skip' })).toEqual({ updated: false });
    await expect(run('change-row', { fields, ifMissing: 'create' })).rejects.toThrow('Set the type');
    expect(await run('change-row', { id: gone, fields, ifMissing: 'create', type: 'Thread' })).toMatchObject({
      topic: 'Roof',
      updated: false,
      created: true,
    });
    expect(query.of('Thread').count()).toBe(1);
  });
});

describe('a question to the data', () => {
  it('is answered with what the agent’s query finds, and the query', async () => {
    thread('Roof');
    work.agents.answerOneShotsWith("return query.of('Thread').all(['topic'])");
    expect(await run('ask-data', { question: 'Which threads are there?' })).toEqual({
      query: "return query.of('Thread').all(['topic'])",
      rows: [{ id: query.of('Thread').ids()[0], topic: 'Roof' }],
    });
  });

  it('is put to a model where one is named', async () => {
    const { calls } = mockInference("return query.of('Thread').count()");
    expect(await run('ask-data', { question: 'How many threads?', model: 'openai:gpt-5' })).toMatchObject({ rows: 0 });
    expect(calls).toMatchObject([{ model: 'openai:gpt-5', messages: [{ text: 'How many threads?' }] }]);
  });

  it('says what was wrong with the query, and why one that writes is refused', async () => {
    mockInference("return create('Thread', { topic: 'x' })");
    await expect(run('ask-data', { question: 'Make one', model: 'openai:gpt-5' })).rejects.toThrow(
      /it would change data \(create\).*\n\nreturn create\('Thread'/,
    );
    mockInference("return query.of('Thread').nearby()");
    await expect(run('ask-data', { question: 'Any?', model: 'openai:gpt-5' })).rejects.toThrow(/nearby is not a function[^]*\.nearby\(\)/);
    await expect(run('ask-data', { question: 'Any?', model: 'my cousin' })).rejects.toThrow(
      "Couldn't write a query: “my cousin” isn't a model",
    );
  });
});

describe('a page', () => {
  it('is read by its id or its number, with the tasks under it', async () => {
    const id = pagesService.add({ title: 'Plans', content: 'For the roof', tags: ['house'] });
    pagesService.add({ title: 'Buy tiles', completed: false }, { target: id });
    const read = { id, title: 'Plans', tags: ['house'], text: expect.stringMatching(/For the roof\n\n- \[ \] Buy tiles/) };
    expect(await run('read-page', { page: id })).toEqual(read);
    expect(await run('read-page', { page: 'doc-1' })).toEqual(read);
    await expect(run('read-page', { page: 'DOC-9' })).rejects.toThrow('There is no page DOC-9');
  });

  it('is made at the end of the top, or under another', async () => {
    const under = (await run('add-page', { title: 'Plans' })) as { id: string };
    await run('add-page', { title: 'Roof', content: 'Tiles', under: under.id, tags: ['house'] });
    expect(pagesService.list().map(({ title }) => title)).toEqual(['Plans']);
    expect(pagesService.list(pagesService.find(under.id)!.id)).toMatchObject([{ title: 'Roof', content: 'Tiles', tags: ['house'] }]);
    await expect(run('add-page', { title: 'Lost', under: 'DOC-9' })).rejects.toThrow('There is no page DOC-9');
  });
});

it('an agent is asked, and told first who it is', async () => {
  work.agents.answerOneShotsWith('Thirty tiles');
  expect(await run('ask-agent', { request: 'How many tiles?', system: 'You are a roofer.' })).toEqual({ text: 'Thirty tiles' });
  expect(work.agents.journal().findLast((entry) => entry.asked)!.asked).toContain('How many tiles?');
  expect(toldTo(work.agents)).toContain('You are a roofer.');
});

import type { FlowDocument, FlowStep, FlowTrigger } from '@apackdev/sdk/define';
import { choice, json, list, nullable, number, object, optional, paramsSchema, text } from '@apackdev/sdk/define';
import { describe, expect, it } from 'vitest';
import { payloadOf } from '#features/flows/model/catalog.ts';
import { stepsBefore } from '#features/flows/model/document.ts';
import { parsePath, readPath, type FlowData } from '#features/flows/model/paths.ts';
import { dataTypes, mayHold, pathsFor, resultOf, sampleOf, typeOf } from '#features/flows/model/shapes.ts';
import { catalog } from '../../../_support/flow-catalog.ts';

const notify: FlowStep = { id: 'notify', type: 'action', action: 'my-pack/notify' };
const ask: FlowStep = { id: 'ask', type: 'model', prompt: 'my-pack/summary' };
const target: FlowStep = { id: 'target', type: 'action' };
const flow = (steps: FlowStep[], on: FlowTrigger['on'] = { event: 'page.created' }): FlowDocument => ({
  label: 'Mine',
  triggers: [{ id: 'start', on, steps }],
});
const branch = (...lists: FlowStep[][]): FlowStep => ({
  id: 'choose',
  type: 'branch',
  branches: lists.map((steps) => ({ when: { all: [] }, steps })),
});
const offered = (document: FlowDocument, id = 'target') =>
  pathsFor(document, catalog, id).map(({ path, isUnsure }) => (isUnsure ? `${path}?` : path));

describe('what a step is offered to read', () => {
  it('is what the event carries, and what each step before it answers', () => {
    expect(offered(flow([notify, ask, target]))).toEqual([
      '$.event',
      '$.event.page',
      '$.event.title',
      '$.event.by',
      '$.event.by.name',
      '$.event.tags',
      '$.steps.notify',
      '$.steps.notify.seen',
      '$.steps.ask',
      '$.steps.ask.text',
      '$.steps.ask.output',
      '$.steps.ask.output.points',
      '$.last',
    ]);
    expect(offered(flow([target, notify], { schedule: '0 9 * * *' }))).toEqual(['$.event', '$.event.date', '$.event.time', '$.event.at']);
  });

  it('says of each what it is and where it is from', () => {
    const [, page, title] = pathsFor(flow([target]), catalog, 'target');
    expect(page).toEqual({ path: '$.event.page', label: 'Page', from: 'A page was created', kind: 'text', description: 'Its id' });
    expect(title).toEqual({ path: '$.event.title', label: 'Title', from: 'A page was created', kind: 'text' });
  });

  it.each([{ event: 'page.created' }, { schedule: '0 9 * * *' }])('leads to something in a real run: %o', (on) => {
    const document = flow([notify, branch([ask]), target], on);
    const data: FlowData = {
      event: sampleOf(payloadOf(catalog, on)),
      steps: Object.fromEntries(stepsBefore(document, 'target').map(({ step }) => [step.id, sampleOf(resultOf(catalog, step))])),
      last: 'something',
      flow: { id: 'my/flow', label: 'Mine' },
    };
    const paths = pathsFor(document, catalog, 'target');
    expect(paths.length).toBeGreaterThan(5);
    for (const { path } of paths) expect(readPath(data, parsePath(path)!), path).toBeDefined();
  });

  it('leaves out other branches, and marks a step that may not have run', () => {
    const inBranch = flow([branch([notify], [ask, target])]);
    expect(offered(inBranch).filter((path) => path.startsWith('$.steps'))).toEqual([
      '$.steps.ask',
      '$.steps.ask.text',
      '$.steps.ask.output',
      '$.steps.ask.output.points',
    ]);
    const after = flow([branch([notify]), target]);
    expect(offered(after).slice(6)).toEqual([
      '$.steps.choose',
      '$.steps.choose.taken',
      '$.steps.notify?',
      '$.steps.notify.seen?',
      '$.last?',
    ]);
  });

  it('has the result before be that of whichever step ran last', () => {
    const lastOf = (...steps: FlowStep[]) => pathsFor(flow([...steps, target]), catalog, 'target').find(({ path }) => path === '$.last');
    expect(lastOf()).toBeUndefined();
    expect(lastOf(notify)).toMatchObject({ from: 'Notify me', kind: 'object' });
    expect(lastOf(notify, branch([ask]))).toMatchObject({ from: 'Whichever step ran last', kind: 'any' });
    expect(lastOf(notify, branch([ask]))).not.toHaveProperty('isUnsure');
  });
});

describe('the types a step’s code is written against', () => {
  it('are those of what it can read', () => {
    const types = dataTypes(flow([notify, branch([ask]), target]), catalog, 'target');
    const seen = '{ "seen": number }';
    const summary = '{ "text"?: string; "output"?: { "points": Array<string> } }';
    expect(types).toEqual({
      event: '{ "page": string; "title": string; "by": { "name": string }; "tags": Array<string> }',
      steps: `{ "notify": ${seen}; "choose": { "taken"?: string }; "ask"?: ${summary} }`,
      last: `${seen} | ${summary}`,
      flow: '{ id: string; label: string }',
    });
    expect(dataTypes(flow([target]), catalog, 'target')).toMatchObject({ steps: '{  }', last: 'undefined' });
  });

  it('say what each kind of value is', () => {
    const schema = paramsSchema({
      how: choice({ options: ['fast', 'slow'], default: 'slow' }),
      icon: nullable(text()),
      more: optional(json<unknown>()),
      list: list(object({ n: number() })),
    });
    expect(typeOf(schema)).toBe('{ "how": "fast" | "slow"; "icon": string | null; "more"?: any; "list": Array<{ "n": number }> }');
  });
});

it('a sample is a value as one could be', () => {
  const schema = paramsSchema({
    title: text({ label: 'Its title' }),
    how: choice({ options: ['fast', 'slow'] }),
    count: number({ min: 3 }),
    icon: nullable(text()),
    tags: list(text()),
    more: json<unknown>(),
  });
  expect(sampleOf(schema)).toEqual({ title: 'Its title', how: 'fast', count: 3, icon: 'Icon', tags: ['Tags'], more: null });
  expect(sampleOf({})).toBeNull();
});

it('a value may hold what is not known, and nothing else where everything is', () => {
  const { payload } = catalog.events[0]!;
  expect([['title'], ['by', 'name'], ['tags', 0], ['title', 'length'], []].map((keys) => mayHold(payload, keys))).not.toContain(false);
  expect([['data'], ['data', 'title'], ['by', 'title']].map((keys) => mayHold(payload, keys))).not.toContain(true);
  expect(mayHold({}, ['anything'])).toBe(true);
});

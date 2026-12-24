import type { FlowDocument, FlowStep, FlowTrigger } from '@apackdev/sdk/define';
import { choice, json, list, nullable, number, paramsSchema, text } from '@apackdev/sdk/define';
import { describe, expect, it } from 'vitest';
import { payloadOf } from '#features/flows/model/catalog.ts';
import { stepsBefore } from '#features/flows/model/document.ts';
import { parsePath, readPath, type FlowData } from '#features/flows/model/paths.ts';
import { dataTypes, findPath, mayHold, pathsFor, resultOf, sampleOf } from '#features/flows/model/shapes.ts';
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
    const from = 'A page was created';
    expect(page).toMatchObject({ path: '$.event.page', label: 'Page', from, schema: { type: 'string' }, description: 'Its id' });
    expect(title).toMatchObject({ path: '$.event.title', label: 'Title', from, schema: { type: 'string' } });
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
    expect(lastOf(notify)).toMatchObject({ description: 'Notify me', schema: { properties: { seen: { type: 'number' } } } });
    expect(lastOf(notify, branch([ask]))).toMatchObject({ description: 'Whichever ran last', schema: {} });
    expect(lastOf(notify, branch([ask]))).not.toHaveProperty('isUnsure');
  });

  it('has why it failed for a step that the flow goes on after', () => {
    const failing = flow([{ ...notify, onError: 'continue' }, { id: 'code', type: 'action', code: '', onError: 'continue' }, target]);
    expect(offered(failing).slice(6)).toEqual([
      '$.steps.notify',
      '$.steps.notify.seen',
      '$.steps.notify.error',
      '$.steps.code',
      '$.steps.code.error',
      '$.last',
    ]);
  });

  it('is what a step was seen to answer, where nobody says what that is', () => {
    const code: FlowStep = { id: 'code', type: 'action', code: 'return found;' };
    const seen: Record<string, unknown> = {
      code: { count: 2, rows: [{ title: 'A' }], by: { name: 'Ada' }, at: null },
      notify: { more: 1 },
    };
    const paths = pathsFor(flow([notify, code, target]), catalog, 'target', (step) => seen[step]);
    expect(paths.slice(6).map(({ path, label, schema: { type } }) => [path, label, type])).toEqual([
      ['$.steps.notify', 'Its result', 'object'],
      ['$.steps.notify.seen', 'Seen', 'number'],
      ['$.steps.code', 'Its result', 'object'],
      ['$.steps.code.count', 'Count', 'number'],
      ['$.steps.code.rows', 'Rows', 'array'],
      ['$.steps.code.by', 'By', 'object'],
      ['$.steps.code.by.name', 'Name', 'string'],
      ['$.steps.code.at', 'At', undefined],
      ['$.last', 'The result before', 'object'],
    ]);
  });

  it('can be gone on from by hand, and is still known by where it is from', () => {
    const paths = pathsFor(flow([notify, branch([{ id: 'code', type: 'action', code: '' }]), target]), catalog, 'target');
    const known = (path: string) => {
      const { label, from, isUnsure } = findPath(paths, path) ?? {};
      return [label, from, isUnsure ?? false];
    };
    expect(known('$.event.title')).toEqual(['Title', 'A page was created', false]);
    expect(known('$.steps.code.rows[0].title')).toEqual(['rows[0].title', 'Run code', true]);
    expect(known('$.event.tags[1]')).toEqual(['[1]', 'A page was created', false]);
    // `code` is the beginning of its name, and no step it could be a part of
    expect(findPath(paths, '$.steps.coder')).toBeUndefined();
  });
});

describe('the types a step’s code is written against', () => {
  it('are those of what it can read', () => {
    const types = dataTypes(flow([notify, branch([ask]), target]), catalog, 'target');
    const seen = '{ "seen": number }';
    const summary = '{ "text": string; "output": { "points": Array<string> } }';
    expect(types).toEqual({
      event: '{ "page": string; "title": string; "by": { "name": string }; "tags": Array<string> }',
      steps: `{ "notify": ${seen}; "choose": { "taken": string | null }; "ask"?: ${summary} }`,
      last: `${seen} | ${summary}`,
      flow: '{ id: string; label: string }',
    });
    expect(dataTypes(flow([target]), catalog, 'target')).toMatchObject({ steps: '{  }', last: 'undefined' });
    // One that failed has why in the place of what it answers
    expect(dataTypes(flow([{ ...notify, onError: 'continue' }, target]), catalog, 'target')).toMatchObject({
      last: '{ "seen"?: number; "error"?: string }',
    });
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

// The create and update steps write entities with the fields their mappings resolve, as a flow on the brain runs them
import { describe, expect, it } from 'vitest';
import { importFlows, startApp } from '@apackdev/testing/harness';
import { startTestRuntime } from '@apackdev/sdk/testing';
import { create, on, update } from '#extensions/steps/flow-helpers.ts';
import { create as createRow, query } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import * as createCompiler from '#extensions/steps/create/build.ts';
import * as updateCompiler from '#extensions/steps/update/build.ts';

const startBrain = () => startApp({ systems: ['brain'] });
const result = (step: { result?: unknown }) => step.result as Record<string, unknown>;
const errorMessage = (step: { result?: unknown }) => (result(step).error as { message: string }).message;

describe('create step', () => {
  it('creates an entity of its type with the mapped and literal fields, labelled from its title, and completes with the row', async () => {
    importFlows({
      Pages: {
        root: true,
        tracks: [
          on('page', [
            [
              create('Document', {
                label: 'add',
                map: { title: '$.event.data.payload.title' },
                params: { content: 'body', favorite: false },
              }),
            ],
          ]),
        ],
      },
    });
    const app = await startBrain();

    const run = await app.runFlow('Pages', { event: 'page', data: { title: 'Groceries' } });

    expect(run.steps.map((s) => [s.label, s.status])).toEqual([['add', 'completed']]);
    const created = result(run.steps[0]);
    expect(created).toMatchObject({ entityType: 'Document', title: 'Groceries', content: 'body', favorite: false, label: 'Groceries' });
    expect(query.ids(created.id as IdOf<'Document'>).pickOne()).toMatchObject({
      title: 'Groceries',
      content: 'body',
      label: 'Groceries',
    });
  });

  it("doesn't label the entity from its title when inferLabel is false", async () => {
    importFlows({
      Pages: {
        root: true,
        tracks: [on('page', [[create('Document', { label: 'add', map: { title: '$.event.data.payload' }, inferLabel: false })]])],
      },
    });
    const app = await startBrain();

    const run = await app.runFlow('Pages', { event: 'page', data: 'Groceries' });

    // Nothing invents one in its place: a page has no label unless the flow maps one
    expect(result(run.steps[0])).toMatchObject({ title: 'Groceries' });
    expect(result(run.steps[0]).label).toBeUndefined();
  });

  it("creates an entity type the running app registered that this pack's own facade doesn't know (another pack's)", async () => {
    // Another pack registers Memo with the running app (for the rest of this file)
    startTestRuntime({ entityTypes: ['Memo'] });
    importFlows({
      Memos: { root: true, tracks: [on('memo', [[create('Memo', { label: 'add', params: { title: 'From another pack' } })]])] },
    });
    const app = await startBrain();

    const run = await app.runFlow('Memos', { event: 'memo' });

    expect(run.steps.map((s) => [s.label, s.status])).toEqual([['add', 'completed']]);
    expect(result(run.steps[0])).toMatchObject({ entityType: 'Memo', title: 'From another pack' });
  });

  it("fails naming an entity type that isn't registered, and writes nothing", async () => {
    importFlows({ Pages: { root: true, tracks: [on('page', [[create('Nope', { label: 'add', params: { title: 'x' } })]])] } });
    const app = await startBrain();
    const before = query('Document').pickAll().length;

    const run = await app.runFlow('Pages', { event: 'page' });

    expect(run.steps.map((s) => [s.label, s.status])).toEqual([['add', 'failed']]);
    expect(errorMessage(run.steps[0])).toMatch(/Step "add"[\s\S]*"Nope"/);
    expect(query('Document').pickAll().length).toBe(before);
  });
});

describe('update step', () => {
  it("updates the entity the previous step created, by its result's id", async () => {
    importFlows({
      Pages: {
        root: true,
        tracks: [
          on('page', [
            [
              create('Document', { label: 'add', map: { title: '$.event.data.payload' } }),
              update('$.lastStep.result.id', {
                label: 'change',
                map: { content: '$.steps[label=add].result.title' },
                params: { favorite: true },
              }),
            ],
          ]),
        ],
      },
    });
    const app = await startBrain();

    const run = await app.runFlow('Pages', { event: 'page', data: 'Groceries' });

    expect(run.steps.map((s) => [s.label, s.status])).toEqual([
      ['add', 'completed'],
      ['change', 'completed'],
    ]);
    const id = result(run.steps[0]).id as IdOf<'Document'>;
    expect(result(run.steps[1])).toMatchObject({ id, updated: true, content: 'Groceries', favorite: true });
    expect(query.ids(id).pickOne()).toMatchObject({ title: 'Groceries', content: 'Groceries', favorite: true });
  });

  it('updates an entity by a literal id', async () => {
    const page = createRow('Document', { title: 'Page', content: 'original' }).id();
    importFlows({ Pages: { root: true, tracks: [on('edit', [[update(page, { label: 'change', params: { content: 'changed' } })]])] } });
    const app = await startBrain();

    await app.runFlow('Pages', { event: 'edit' });

    expect(query.ids(page).pickOne()).toMatchObject({ content: 'changed' });
  });

  describe('onMissing', () => {
    const missing = (onMissing: 'fail' | 'ignore' | 'create' | undefined, extra: Record<string, unknown> = {}) => {
      importFlows({
        Pages: {
          root: true,
          tracks: [
            on('edit', [
              [update('$.event.data.payload', { label: 'change', params: { title: 'Made' }, ...(onMissing && { onMissing }), ...extra })],
            ]),
          ],
        },
      });
      return startBrain().then((app) => app.runFlow('Pages', { event: 'edit', data: 'Document-missing' }));
    };

    it.each([
      ['no onMissing', undefined],
      ['fail', 'fail'],
    ] as const)('fails naming the id with %s', async (_, mode) => {
      const run = await missing(mode);
      expect(run.steps.map((s) => s.status)).toEqual(['failed']);
      expect(errorMessage(run.steps[0])).toMatch(/"change"[\s\S]*"Document-missing"/);
    });

    it('completes without writing with ignore', async () => {
      const before = query('Document').pickAll().length;
      const run = await missing('ignore');
      expect(run.steps.map((s) => [s.status, result(s)])).toEqual([['completed', { updated: false }]]);
      expect(query('Document').pickAll().length).toBe(before);
    });

    it('creates an entity of its entity type with create', async () => {
      const run = await missing('create', { entity: 'Document', params: { title: 'Made' } });
      expect(run.steps.map((s) => s.status)).toEqual(['completed']);
      const row = result(run.steps[0]);
      expect(row).toMatchObject({ entityType: 'Document', title: 'Made', updated: false, created: true });
      expect(query.ids(row.id as IdOf<'Document'>).pickOne()).toMatchObject({ title: 'Made' });
    });
  });
});

describe('create and update build', () => {
  const compileCtx = { actions: new Map(), prompts: new Map(), flows: new Map() };
  const roundTrip = (build: Pick<typeof createCompiler, 'compile' | 'decompile'>, dsl: Record<string, unknown>) =>
    build.decompile(build.compile(dsl, 'Node-1', 1, compileCtx).entity, { actionMap: new Map(), promptMap: new Map(), flowMap: new Map() });

  it("round-trips update's target, fields, onMissing and entity", () => {
    const dsl = update('$.lastStep.result.id', {
      label: 'change',
      map: { content: '$.event.data.payload' },
      params: { favorite: true },
      onMissing: 'create',
      entity: 'Document',
    });
    expect(updateCompiler.compile(dsl, 'Node-1', 1, compileCtx).entity).toMatchObject({ target: '$.lastStep.result.id' });
    expect(roundTrip(updateCompiler, dsl)).toEqual(dsl);
  });

  it("round-trips create's entity, fields and inferLabel", () => {
    const dsl = create('Document', {
      label: 'add',
      map: { title: '$.event.data.payload' },
      params: { content: 'body' },
      inferLabel: false,
    });
    expect(roundTrip(createCompiler, dsl)).toEqual(dsl);
  });

  it("rejects update's onMissing create without an entity type", () => {
    const ctx = {
      actions: new Set<string>(),
      prompts: new Set<string>(),
      flowNames: new Set<string>(),
      nodeLabels: new Set<string>(),
      path: 'p',
    };
    expect(updateCompiler.validate(update('$.lastStep.result.id', { onMissing: 'create' }), 'p', ctx)).toEqual([
      { path: 'p.entity', message: '"onMissing: \'create\'" needs "entity", the entity type to create' },
    ]);
    expect(updateCompiler.validate(update('Document-1', { onMissing: 'create', entity: 'Document' }), 'p', ctx)).toEqual([]);
  });
});

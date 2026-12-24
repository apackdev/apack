// What a user does with flows, asked as the app's windows ask it.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { defineAction, defineFeature, definePack, object, text, type FlowDefinition, type FlowDocument } from '@apackdev/sdk/define';
import { registerPack, startApp, unregisterPack } from '@apackdev/tools/testing/harness';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FlowItem } from '#features/flows/model/items.ts';
import { flowFile } from '#features/flows/model/transfer.ts';
import { all, byId, catalog } from '#features/flows/views.ts';
import { ask } from '#generated/events.ts';
import { answered } from '../../_support/asks.ts';

const document = (label: string, more: Partial<FlowDocument> = {}): FlowDocument => ({
  label,
  triggers: [{ id: 'start', on: { event: 'door.rang' }, steps: [{ id: 'say', type: 'action', action: 'my-pack/say' }] }],
  ...more,
});
const door = defineFeature({
  description: 'The door',
  flowEvents: { 'door.rang': object({ by: text() }, { label: 'Someone rang' }) },
});
const ship = (...flows: FlowDefinition[]) =>
  registerPack(
    definePack({
      id: 'my-pack',
      name: 'My pack',
      features: { door },
      flows,
      scripts: [defineAction({ id: 'say', label: 'Say it', category: 'Reach me', run: () => undefined })],
    }),
  );
const ANSWER = 'my-pack/answer';
/** The pack as an update leaves it */
const update = (...flows: FlowDefinition[]) => {
  unregisterPack('my-pack');
  ship(...flows);
};

const at = (id: string): FlowItem => byId({ id })!;
/** All but what the app's own pack ships */
const listed = () => all().filter(({ id }) => !id.startsWith('default-setup/'));
const mine = () => listed().filter(({ id }) => id !== ANSWER);
const save = (id: string, changed: FlowDocument, revision = at(id).revision) => ask('flows', 'save', { id, document: changed, revision });

beforeEach(async () => {
  ship({ id: 'answer', ...document('Answer the door') });
  await startApp({ systems: [] });
});
afterEach(() => unregisterPack('my-pack'));

describe('a flow of the user’s', () => {
  it('is made, off, then saved, copied and deleted', async () => {
    const id = await answered(ask('flows', 'add', { document: document('Mine', { description: 'One' }) }));
    expect(at(id)).toMatchObject({ origin: 'own', enabled: false, ...document('Mine', { description: 'One' }) });

    await answered(ask('flows', 'setEnabled', { id, enabled: true }));
    await answered(ask('flows', 'rename', { id, label: 'Mine still' }));
    expect(at(id)).toMatchObject({ enabled: true, ...document('Mine still', { description: 'One' }) });
    await answered(save(id, document('Mine too')));
    expect(at(id)).toMatchObject({ enabled: true, label: 'Mine too' });
    // What the document no longer has, the flow no longer has
    expect(at(id)).not.toHaveProperty('description');

    const copy = await answered(ask('flows', 'duplicate', { id }));
    expect(at(copy)).toMatchObject({ ...document('Mine too (copy)'), origin: 'own', enabled: false });

    await answered(ask('flows', 'remove', { ids: [id] }));
    expect(mine().map((flow) => flow.id)).toEqual([copy]);
    expect(await ask('flows', 'setEnabled', { id, enabled: true })).toMatchObject({ failure: { kind: 'not-found' } });
  });

  it('is not saved over what another window saved meanwhile', async () => {
    const id = await answered(ask('flows', 'add', { document: document('Mine') }));
    const { revision } = at(id);
    const saved = await answered(save(id, document('Theirs'), revision));
    expect(await save(id, document('Mine again'), revision)).toMatchObject({ failure: { kind: 'changed' } });
    expect(at(id)).toMatchObject({ label: 'Theirs', revision: saved });
    // Turning it on or off changes nothing that an editor holds
    await answered(ask('flows', 'setEnabled', { id, enabled: true }));
    await answered(save(id, document('Mine again'), saved));
    expect(at(id).label).toBe('Mine again');
  });
});

describe('a shipped flow', () => {
  it('is off until it is turned on, and goes on being what its pack ships', async () => {
    expect(at(ANSWER)).toMatchObject({ origin: 'shipped', enabled: false });
    await answered(ask('flows', 'setEnabled', { id: ANSWER, enabled: true }));
    update({ id: 'answer', ...document('Answer it') });
    expect(at(ANSWER)).toMatchObject({ origin: 'shipped', enabled: true, label: 'Answer it' });
  });

  it('is the user’s from the first change, under the id it had, until they reset it', async () => {
    await answered(ask('flows', 'setEnabled', { id: ANSWER, enabled: true }));
    const now = document('Answer it');
    update({ id: 'answer', ...now });
    const { revision } = at(ANSWER);
    await answered(save(ANSWER, document('My answer', { description: 'Mine' })));
    // Made of what was on the screen, not of what was there when it was turned on
    expect(at(ANSWER)).toMatchObject({ origin: 'edited', enabled: true, label: 'My answer', startedFrom: now, shipped: now });

    await answered(ask('flows', 'remove', { ids: [ANSWER] }));
    expect(at(ANSWER)).toMatchObject({ origin: 'shipped', enabled: true, label: 'Answer it' });
    expect(at(ANSWER)).not.toHaveProperty('description');
    expect(await save(ANSWER, document('Another'), revision)).toMatchObject({ failure: { kind: 'changed' } });

    await answered(save(ANSWER, document('My answer')));
    await answered(ask('flows', 'setEnabled', { id: ANSWER, enabled: false }));
    await answered(ask('flows', 'remove', { ids: [ANSWER] }));
    expect(at(ANSWER)).toEqual({ id: ANSWER, ...now, origin: 'shipped', enabled: false, revision: 0 });
  });

  it('can’t be deleted, only what the user made of it once its pack is off', async () => {
    await answered(ask('flows', 'setEnabled', { id: ANSWER, enabled: true }));
    await answered(ask('flows', 'remove', { ids: [ANSWER] }));
    expect(at(ANSWER)).toMatchObject({ origin: 'shipped', enabled: true });
    await answered(save(ANSWER, document('My answer')));
    update();
    expect(at(ANSWER)).toMatchObject({ origin: 'own', label: 'My answer' });
    await answered(ask('flows', 'remove', { ids: [ANSWER] }));
    expect(listed()).toEqual([]);
  });
});

describe('the list', () => {
  it('says what starts each, and what keeps it from working', async () => {
    const triggers: FlowDocument['triggers'] = [
      { id: 'start', on: { schedule: '0 * * * *' }, steps: [{ id: 'gone', type: 'action', action: 'my-pack/gone' }] },
      { id: 'run', on: { event: 'flow.run' }, steps: [] },
    ];
    await answered(ask('flows', 'add', { document: { label: 'Mine', triggers } }));
    expect(listed()).toMatchObject([
      { label: 'Answer the door', starts: ['Someone rang'], problems: [] },
      {
        label: 'Mine',
        starts: ['Every hour at :00', 'Run manually or by another flow'],
        problems: ['The action no longer exists. Choose another'],
      },
    ]);
  });

  it('has a catalog beside it, of what there is to build a flow from', async () => {
    const id = await answered(ask('flows', 'add', { document: document('Mine') }));
    const { events, actions, prompts, flows: others } = catalog();
    expect(events).toEqual(
      expect.arrayContaining([
        { name: 'flow.run', label: 'Run manually or by another flow', payload: {} },
        expect.objectContaining({ name: 'app.started', label: 'apack started' }),
        { name: 'door.rang', label: 'Someone rang', payload: expect.objectContaining({ properties: { by: { type: 'string' } } }) },
      ]),
    );
    expect(actions).toContainEqual(expect.objectContaining({ id: 'my-pack/say', kind: 'action', label: 'Say it' }));
    expect(prompts.map((prompt) => prompt.id)).not.toContain('my-pack/say');
    expect(others).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: ANSWER }),
        expect.objectContaining({ id, triggers: [{ id: 'start', on: { event: 'door.rang' } }] }),
      ]),
    );
  });
});

describe('importing files', () => {
  const file = (name: string, ...flows: object[]) => ({ name, text: JSON.stringify(flows.length === 1 ? flows[0] : flows) });
  const greet = { id: 'Flow-greet', ...document('Greet') };

  it('puts each back where it came from, however often, a new one off', async () => {
    const files = [file('a.json', greet), file('b.json', { id: ANSWER, ...document('Their answer') })];
    expect(await ask('flows', 'importFiles', { files })).toMatchObject({
      failure: { kind: 'would-replace', labels: ['Answer the door'] },
    });
    expect(mine()).toEqual([]);

    expect(await answered(ask('flows', 'importFiles', { files, replace: true }))).toEqual(['Flow-greet', ANSWER]);
    expect(at('Flow-greet')).toMatchObject({ origin: 'own', enabled: false, label: 'Greet' });
    expect(at(ANSWER)).toMatchObject({ origin: 'edited', enabled: false, label: 'Their answer' });

    // They are there as the files have them, so there is nothing to ask
    await answered(ask('flows', 'importFiles', { files }));
    expect(mine()).toHaveLength(1);
  });

  it('shows one that a pack ships which isn’t here, and the pack’s own beside it once it is', async () => {
    const theirs = { id: 'their-pack/greet', ...document('Greet') };
    await answered(ask('flows', 'importFiles', { files: [file('a.json', theirs)] }));
    expect(mine()).toMatchObject([{ id: 'their-pack/greet', origin: 'own', label: 'Greet' }]);
    registerPack(definePack({ id: 'their-pack', name: 'Theirs', features: {}, flows: [{ id: 'greet', ...document('Welcome') }] }));
    expect(at('their-pack/greet')).toMatchObject({ origin: 'edited', label: 'Greet', shipped: { label: 'Welcome' } });
    unregisterPack('their-pack');
  });

  it('takes in nothing when one of them can’t be read, and says which and why', async () => {
    const files = [file('a.json', greet), file('b.json', { ...greet, id: 'Flow-2', triggers: 'none' })];
    expect(await ask('flows', 'importFiles', { files })).toMatchObject({
      failure: { kind: 'unreadable', message: 'b.json: triggers should be a list' },
    });
    expect(mine()).toEqual([]);
  });
});

describe('exporting', () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'flows-'));
  afterAll(() => rmSync(folder, { recursive: true }));

  it('writes each as a file of its own, which can be imported again', async () => {
    const id = await answered(ask('flows', 'add', { document: document('Mine') }));
    await answered(ask('flows', 'exportTo', { ids: [id, ANSWER], folder }));
    expect(readdirSync(folder).toSorted()).toEqual(['answer-the-door.json', 'mine.json']);
    const text = readFileSync(path.join(folder, 'mine.json'), 'utf8');
    expect(text).toBe(flowFile(at(id)));
    await answered(ask('flows', 'remove', { ids: [id] }));
    await answered(ask('flows', 'importFiles', { files: [{ name: 'mine.json', text }] }));
    expect(at(id)).toMatchObject(document('Mine'));
  });

  it('says why where it can’t', async () => {
    expect(await ask('flows', 'exportTo', { ids: [ANSWER], folder: path.join(folder, 'gone') })).toMatchObject({
      failure: { kind: 'unwritable', message: expect.stringContaining('no such file or directory') },
    });
  });
});

import type { FlowDefinition, FlowDocument } from '@apackdev/sdk/define';
import { describe, expect, it } from 'vitest';
import { flowItems, type FlowRow } from '#features/flows/model/items.ts';

const document = (label: string, event = 'app.started'): FlowDocument => ({ label, triggers: [{ id: 'start', on: { event }, steps: [] }] });
const shipped = (label: string, event?: string): FlowDefinition => ({ id: `my-pack/${label}`, ...document(label, event) });
const row = (label: string, more: Partial<FlowRow> = {}): FlowRow => ({
  id: `Flow-${label}`,
  ...document(label),
  enabled: true,
  revision: 1,
  ...more,
});

describe('the flows there are', () => {
  it('are those the packs ship, off until they are turned on, and those the user made, by label', () => {
    expect(flowItems([shipped('notify'), shipped('ask')], [row('mine')])).toEqual([
      { id: 'my-pack/ask', ...document('ask'), origin: 'shipped', enabled: false, revision: 0 },
      { id: 'Flow-mine', ...document('mine'), origin: 'own', enabled: true, revision: 1, rowId: 'Flow-mine' },
      { id: 'my-pack/notify', ...document('notify'), origin: 'shipped', enabled: false, revision: 0 },
    ]);
  });

  it('go on following what the pack ships while all the user did was turn one on', () => {
    const turnedOn = row('notify', { overrides: { id: 'my-pack/notify', ...document('notify') } });
    const now = shipped('notify', 'page.created');
    expect(flowItems([now], [turnedOn])).toEqual([{ ...now, origin: 'shipped', enabled: true, revision: 1, rowId: 'Flow-notify' }]);
  });

  it('hold what the user made of a shipped one in its place, beside what it was and what it is now', () => {
    const edited = row('mine', { revision: 4, overrides: { id: 'my-pack/notify', ...document('notify') } });
    expect(flowItems([shipped('notify', 'page.created')], [edited])).toEqual([
      {
        id: 'my-pack/notify',
        ...document('mine'),
        origin: 'edited',
        enabled: true,
        revision: 4,
        rowId: 'Flow-mine',
        startedFrom: document('notify'),
        shipped: document('notify', 'page.created'),
      },
    ]);
  });

  it('keep an edited one when its pack is off, and not one that was only turned on', () => {
    const turnedOn = row('notify', { overrides: { id: 'my-pack/notify', ...document('notify') } });
    const edited = row('mine', { overrides: { id: 'my-pack/ask', ...document('ask') } });
    expect(flowItems([], [turnedOn, edited])).toMatchObject([{ id: 'my-pack/ask', label: 'mine', origin: 'own', rowId: 'Flow-mine' }]);
  });
});

import type { ScriptManifest } from '@apackdev/sdk/framework';
import { describe, expect, it } from 'vitest';
import { scriptItems, type ScriptRow } from '#features/scripts/model/items.ts';
import { NO_PARAMS } from '#features/scripts/model/params.ts';

const shipped = (id: string, more: Partial<ScriptManifest> = {}): ScriptManifest => ({
  id: `my-pack/${id}`,
  kind: 'action',
  label: id,
  category: 'General',
  params: NO_PARAMS,
  code: `return '${id}';`,
  ...more,
});
const row = (id: string, more: Partial<ScriptRow> = {}): ScriptRow => ({
  id: `Script-${id}`,
  kind: 'action',
  label: id,
  category: 'General',
  params: NO_PARAMS,
  code: '',
  ...more,
});

describe('the scripts there are', () => {
  it('are those the packs ship and those the user wrote, by label', () => {
    const items = scriptItems([shipped('notify'), shipped('ask')], [row('mine')]);
    expect(items.map(({ id, origin }) => `${id} ${origin}`)).toEqual(['my-pack/ask shipped', 'Script-mine own', 'my-pack/notify shipped']);
  });

  it('hold what the user made of a shipped one in its place, beside what it was and what it is now', () => {
    const edited = row('1', { label: 'Tell me', code: 'mine', overrides: { id: 'my-pack/notify', code: 'as it was' } });
    const { id: _id, ...now } = shipped('notify', { code: 'as it is now' });
    expect(scriptItems([{ id: 'my-pack/notify', ...now }], [edited])).toEqual([
      {
        id: 'my-pack/notify',
        kind: 'action',
        label: 'Tell me',
        category: 'General',
        params: NO_PARAMS,
        code: 'mine',
        origin: 'edited',
        rowId: 'Script-1',
        startedFrom: 'as it was',
        shipped: now,
      },
    ]);
  });

  it('keep an edited one whose pack is off, where the flows that use it find it', () => {
    const edited = row('1', { code: 'mine', overrides: { id: 'my-pack/notify', code: 'as it was' } });
    expect(scriptItems([], [edited])).toMatchObject([{ id: 'my-pack/notify', origin: 'own', rowId: 'Script-1', code: 'mine' }]);
  });
});

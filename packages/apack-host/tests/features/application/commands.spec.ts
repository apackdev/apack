import { afterAll, expect, it, vi } from 'vitest';
import { untypedCreate } from '@apackdev/sdk/ears';
import { weightOf, type Uses } from '../../../src/features/application/uses.ts';
import { registry } from '../../packs/runtime/test-host.ts';
import { runHostFeatures } from '../host-features.ts';

const host = runHostFeatures(registry);
afterAll(() => host[Symbol.dispose]());

it.each([
  ['an entity there is', () => untypedCreate('SavedQuery', { name: 'Here', kind: 'query', code: '' }).id(), true],
  ['one that is gone', () => 'SavedQuery-does-not-exist', false],
  ['what names no entity', () => 'nonsense', false],
  ['what is no id at all', () => 7, false],
])('says whether an entity exists: %s', async (_name, id, exists) => {
  expect(await host.ask('application', 'entityExists', { id: id() })).toEqual({ ok: true, value: exists });
});

it('counts what the person uses, and tells every window that follows it', async () => {
  const followed = host.follow('application', 'uses');
  for (const key of ['mine/board', 'mine/board/new', 'mine/board/new']) await host.ask('application', 'countUse', { key });
  const uses = () => followed.last() as Uses;
  await vi.waitFor(() => expect(Object.keys(uses())).toHaveLength(2));
  const weight = (key: string) => Math.round(weightOf(uses(), key, Date.now()));
  await vi.waitFor(() => expect([weight('mine/board'), weight('mine/board/new')]).toEqual([1, 2]));
  followed.stop();
});

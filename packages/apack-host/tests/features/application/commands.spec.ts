import { afterAll, expect, it } from 'vitest';
import { documentRepository } from '@apackdev/sdk/repositories';
import { registry } from '../../packs/runtime/test-host.ts';
import { runHostFeatures } from '../host-features.ts';

const host = runHostFeatures(registry);
afterAll(() => host[Symbol.dispose]());

it.each([
  ['an entity there is', () => documentRepository.create({ name: 'Here', content: [] }).id, true],
  ['one that is gone', () => 'Document-does-not-exist', false],
  ['what names no entity', () => 'nonsense', false],
  ['what is no id at all', () => 7, false],
])('says whether an entity exists: %s', async (_name, id, exists) => {
  expect(await host.ask('application', 'entityExists', { id: id() })).toEqual({ ok: true, value: exists });
});

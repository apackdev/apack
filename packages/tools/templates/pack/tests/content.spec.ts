import { expect, it } from 'vitest';
import { importContent } from '@apackdev/tools/testing/harness';
import { query } from '#generated/ears.ts';

it('adds the examples it ships', async () => {
  expect(await importContent()).toEqual({ examples: { created: 1, updated: 0, skipped: 0 } });
  expect(
    query
      .of('__ENTITY__')
      .all()
      .map((item) => item.title),
  ).toEqual(['Hello']);
});

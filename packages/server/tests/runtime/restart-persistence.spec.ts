// The app's data survives a restart: what a run of the app wrote, the next one started in its directory reads
import { transact, untypedCreate, untypedQuery } from '@apackdev/sdk/ears';
import { _getDatabasePath } from '@apackdev/sdk/utils';
import { expect, it } from 'vitest';
import { startApp } from '../../src/runtime/index.ts';
import { useDataDir } from '../_support/data-dir.ts';

const dataDir = useDataDir('restart-persistence');

it('reads what the previous run committed', async () => {
  const first = await startApp();
  expect(_getDatabasePath().startsWith(dataDir)).toBe(true);
  transact(() => untypedCreate('SavedQuery', { id: 'SavedQuery-restart', name: 'written before the restart', kind: 'query', code: '' }));
  await first.stop();

  await using second = await startApp();
  expect(second.data).not.toBe(first.data);
  expect(untypedQuery.of('SavedQuery').ids()).toEqual(['SavedQuery-restart']);
  expect(second.data.ears.getField('SavedQuery-restart', 'name')).toBe('written before the restart');
});

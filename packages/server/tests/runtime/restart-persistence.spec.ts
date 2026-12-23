// The app's data survives a restart: what a run of the app wrote, the next one started in its directory reads
import { transact, untypedCreate, untypedQuery } from '@apackdev/sdk/ears';
import { _getLmdbPath } from '@apackdev/sdk/utils';
import { expect, it } from 'vitest';
import { startApp } from '../../src/runtime/index.ts';
import { useDataDir } from '../_support/data-dir.ts';

const dataDir = useDataDir('restart-persistence');

it('reads what the previous run committed', async () => {
  const first = await startApp();
  expect(_getLmdbPath().startsWith(dataDir)).toBe(true);
  transact(() =>
    untypedCreate('Prompt', { id: 'Prompt-restart', label: 'written before the restart', inputs: {}, templateFn: 'return ""' }),
  );
  await first.stop();

  await using second = await startApp();
  expect(second.engine).not.toBe(first.engine);
  expect(untypedQuery.withTrashed('Prompt').ids()).toEqual(['Prompt-restart']);
  expect(second.engine.getRow('Prompt-restart')?.label).toBe('written before the restart');
});

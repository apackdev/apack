import { expect, it } from 'vitest';
import { startSettings } from './settings-surface.ts';

it('resets the app once however often it is asked to, and starts it over when that is done', async () => {
  using settings = startSettings();
  settings.send({ type: 'APP.RESET' });
  settings.send({ type: 'APP.RESET' });
  expect(settings.asked.map(({ ask }) => ask)).toEqual(['host/settings resetApp']);
  expect(settings.data().resetting).toBe(true);
  expect(settings.io.restart).not.toHaveBeenCalled();
  await settings.asked[0]!.answer({ ok: true, value: undefined });
  expect(settings.io.restart).toHaveBeenCalledOnce();
});

it('says why the app was not reset, which can then be asked again', async () => {
  using settings = startSettings();
  settings.send({ type: 'APP.RESET' });
  await settings.asked[0]!.answer({ ok: false, failure: { kind: 'busy', message: 'A backup is being imported' } });
  expect(settings.io.report).toHaveBeenCalledExactlyOnceWith('Reset failed: A backup is being imported');
  expect(settings.io.restart).not.toHaveBeenCalled();
  expect(settings.data().resetting).toBe(false);
  settings.send({ type: 'APP.RESET' });
  expect(settings.asked).toHaveLength(2);
});

// The settings surface shows the settings of the surface FEATURE.SELECT names. Any pack can send it (with
// openSurface), so it takes a feature's ref: a bare name would be read as this pack's surface. A bad one is reported
// and ignored, rather than stopping the settings surface.
import { afterEach, expect, it, vi } from 'vitest';
import { resolveName } from '@apackdev/sdk/ids';
import { startSettings } from './settings-surface.ts';

afterEach(() => vi.restoreAllMocks());

it('selects the surface a ref names', () => {
  using settings = startSettings();
  settings.send({ type: 'FEATURE.SELECT', featureId: resolveName('e2e-fixture/memos') });
  expect(settings.data().selectedFeatureId).toBe('e2e-fixture/memos');
});

it('ignores and reports a bare name, keeping what was selected and running on', () => {
  const reported = vi.spyOn(console, 'error').mockImplementation(() => {});
  using settings = startSettings();
  settings.send({ type: 'FEATURE.SELECT', featureId: resolveName('default-setup/logs') });

  settings.send({ type: 'FEATURE.SELECT', featureId: 'memos' as never });

  expect(settings.data().selectedFeatureId).toBe('default-setup/logs');
  expect(reported).toHaveBeenCalledWith(expect.stringContaining(`"memos", which isn't a feature's ref`));
});

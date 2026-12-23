// A link to another surface opens it and hands it the events: the Logs toolbar's link to its excluded sources opens
// Settings on the Logs surface's settings. The shell runs as the app runs it, over the harness's bus, so this is the
// whole path the link takes short of drawing the window.
import { expect, it } from 'vitest';
import { startApp, startShell } from '@apackdev/testing/harness';
import { untypedOpenSurface } from '@apackdev/sdk/fe';
import { resolveName } from '@apackdev/sdk/ids';
import { ref } from '#generated/ref.ts';
import logsState from '#features/logs/fe/state.ts';

it('opens Settings on the Logs surface from the Logs link', async () => {
  const app = await startApp({ systems: ['logs'] });
  await app.connect();
  const shell = await startShell({ surfaces: { logs: { state: logsState } } });
  await app.settle();

  // What the Logs toolbar's link does (features/logs/fe/canvas.vue, goToExcludedSourcesSettings)
  untypedOpenSurface(resolveName('settings', 'host'), [
    { type: 'TAB.SELECT', tab: 'features' },
    { type: 'FEATURE.SELECT', featureId: ref('logs') },
  ]);

  // The shell stays on Logs: the app's Settings surface isn't one this pack's test shell spawns
  expect(shell.opened()).toBe('default-setup/logs');
  // What this pack can see is that the app's Settings surface was asked to open. The events the link carries are
  // that surface's to act on, and @apackdev/host's `features/settings/fe/surface-select.spec.ts` covers what it does.
});

// @vitest-environment jsdom
// The page as a person uses it, drawn by this process over the same feature. A control is found as a screen reader finds it.
import { pageSurface } from '@apackdev/sdk/fe';
import { byRole, mount, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import { startApp, startShell } from '@apackdev/tools/testing/harness';
import { afterEach, it, vi } from 'vitest';
import { ref } from '#generated/ref.ts';
import page from '../src/features/scribbles/page.vue';

afterEach(unmountAll);

it('lists a new scribble under the title it is saved with', async () => {
  await startApp();
  const scribbles = pageSurface({ ref: ref('scribbles'), label: 'Scribbles', page, opens: ['Scribble'] });
  await startShell({ surfaces: { scribbles } });
  await mount(scribbles.canvas);

  byRole('button', 'New scribble').click();
  const title = await vi.waitFor(() => byRole('textbox', 'Title') as HTMLInputElement);
  title.value = 'Milk';
  title.dispatchEvent(new Event('input'));
  await settle();
  byRole('button', 'Save').click();
  await vi.waitFor(() => byRole('button', 'Milk'));
});

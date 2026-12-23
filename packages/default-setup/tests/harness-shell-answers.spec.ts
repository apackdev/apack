// The harness's window hears an answer after what it follows shows what was stored before it, as the app's windows do: a
// form that lets go of what was typed once its save is answered then shows what was saved, and not what was there before.
import { state } from '@apackdev/state';
import { settles } from '@apackdev/sdk/testing';
import { startApp, startShell } from '@apackdev/testing/harness';
import { effectScope } from 'vue';
import { expect, it } from 'vitest';
import { answerOf } from './_support/flows-pack.ts';
import { useFeature } from '#features/scripts/window.ts';

it('answers a command once the views it changed show it', async () => {
  await startApp({ systems: ['flows/flows'] });
  await startShell({ surfaces: { browser: { state: state<Record<string, never>, never>()({}) } } });
  const scope = effectScope();
  const { view, run } = scope.run(() => useFeature('scripts'))!;
  const all = scope.run(() => view.all())!;
  await settles(() => expect(all.data).toEqual([]));

  for (const label of ['One', 'Two', 'Three']) {
    await answerOf(run.add({ kind: 'action', label }));
    expect(all.data!.map((script) => script.label)).toContain(label);
  }
  scope.stop();
});

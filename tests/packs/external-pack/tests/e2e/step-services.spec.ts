import { test, expect } from '@apackdev/testing';
import { entry, stamp } from '#generated/flow-helpers.ts';

test('the running brain gives an external step its own service scope', async ({ app, appPage }) => {
  await app.waitForSurface('memos');
  await app.navigate('default-setup/flows');
  // A flow someone made in the app, of a trigger the app ships and this pack's step
  const imported = await app.ask('default-setup/flows', {
    type: 'IMPORT_DSL',
    dsl: { 'Stamp On Entry': [entry([stamp('step-owner service reached')])] },
  });
  if (!imported.ok) throw new Error(imported.failure.message);
  const [flowId] = (imported.value as { flowIds: string[] }).flowIds;
  if (!flowId) throw new Error('The flows system made no flow of the one imported');
  const originalRoot = await appPage.evaluate(
    () => (window as any).applicationState.readSurface('default-setup/flows').data.rootFlowId as string | undefined,
  );
  try {
    await app.send('default-setup/flows', { type: 'SET_ROOT_FLOW', flowId });
    await expect
      .poll(() => appPage.evaluate(() => (window as any).applicationState.readSurface('default-setup/flows').data.rootFlowId))
      .toBe(flowId);
    await app.send('default-setup/brain', { type: 'RESTART_BRAIN' });
    await app.navigate('memos');
    // The flow stamps as it starts. Only this pack owns memoStamp, so a brain that gave the step its own services
    // instead would refuse the lookup and write no memo.
    // Ask for fresh memo state after the step writes; writes through a repository do not push surface data.
    await expect(async () => {
      await app.send('memos', { type: 'SEND_STATE' });
      await expect(appPage.getByTestId('memo-list').getByText('step-owner service reached', { exact: true })).toBeVisible();
    }).toPass();
  } finally {
    await app.send('default-setup/flows', { type: 'SET_ROOT_FLOW', flowId: originalRoot ?? null });
    await app.send('default-setup/brain', { type: 'RESTART_BRAIN' });
  }
});

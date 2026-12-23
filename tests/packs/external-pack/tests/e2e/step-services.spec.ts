import { entry } from '@apackdev/sdk/build';
import { test, expect } from '@apackdev/testing';

test("a flow runs an external pack's step, which writes with the pack's own code", async ({ app, appPage }) => {
  await app.waitForSurface('memos');
  await app.navigate('default-setup/flows');
  // A flow someone made in the app, of a trigger the app ships and this pack's step
  const imported = await app.ask('default-setup/flows', {
    type: 'IMPORT_DSL',
    dsl: { 'Stamp On Entry': [entry([{ type: 'stamp', note: 'stamped by the step' }])] },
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
    // The flow stamps as it starts. Ask for fresh memo state after the step writes: a write alone tells the surface nothing
    await expect(async () => {
      await app.send('memos', { type: 'SEND_STATE' });
      await expect(appPage.getByTestId('memo-list').getByText('stamped by the step', { exact: true })).toBeVisible();
    }).toPass();
  } finally {
    await app.send('default-setup/flows', { type: 'SET_ROOT_FLOW', flowId: originalRoot ?? null });
    await app.send('default-setup/brain', { type: 'RESTART_BRAIN' });
  }
});

import { test, expect } from '@apackdev/testing';
import { togglePack } from './_support/pack-frontend.ts';

test("a flow runs an external pack's step, which writes with the pack's own code, for as long as the pack is on", async ({
  app,
  appPage,
}) => {
  await app.waitForSurface('memos');
  const made = await app.ask('default-setup/flows', {
    type: 'add',
    document: {
      label: 'Stamp by hand',
      enabled: true,
      triggers: [
        { id: 'hand', on: { event: 'flow.run' }, steps: [{ id: 'stamp', type: 'e2e-fixture/stamp', params: { note: 'by a flow' } }] },
      ],
    },
  });
  if (!made.ok) throw new Error(made.failure.message);

  await app.navigate('default-setup/flows');
  await appPage.getByText('Stamp by hand', { exact: true }).click();
  const card = appPage.getByText('Stamp a memo', { exact: true }).first();
  await expect(card).toBeVisible();
  await appPage.getByRole('button', { name: 'Run now' }).click();
  await app.navigate('memos');
  await expect(async () => {
    await app.send('memos', { type: 'SEND_STATE' });
    await expect(appPage.getByTestId('memo-list').getByText('by a flow', { exact: true })).toBeVisible();
  }).toPass();

  // The flow stays, and says what it lacks
  await togglePack(app, 'e2e-fixture');
  try {
    await app.navigate('default-setup/flows');
    await expect(appPage.getByText('The pack it comes from is off, or gone').first()).toBeVisible();
  } finally {
    await togglePack(app, 'e2e-fixture');
    await app.waitForSurface('e2e-fixture/memos');
  }
});

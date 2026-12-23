// A pack's surface runs under `<packId>/<featureId>`, so this pack's `pages` feature and
// default-setup's are two surfaces with two addresses, not one shadowing the other. Before that, the
// second pack to register a `pages` surface was dropped into the renderer console: it installed
// "successfully" with no UI, and every send to `pages` reached whichever pack registered first.
//
// **So this fixture's feature is named after a real default-setup one deliberately, and must stay.**
// Everywhere else a fictional feature takes a name no pack has (`memos`, `calendar`), because
// `features/pages` otherwise names an invention and a real feature at once. Here the collision is the
// subject: rename it and the suite still passes, over two addresses that were never going to clash.
import { test, expect } from '@apackdev/testing';

test('this pack and default-setup each get their own pages surface', async ({ app, appPage }) => {
  await app.waitForSurface('pages');

  const ids = await appPage.evaluate(() => {
    const surfaceIds: readonly string[] = (window as any).applicationState.read().data.surfaceIds;
    return surfaceIds.filter((id) => id.endsWith('/pages')).sort();
  });
  expect(ids).toEqual(['default-setup/pages', 'e2e-fixture/pages']);

  // Each address reaches its own surface's canvas, so neither is the other's
  await app.navigate('e2e-fixture/pages');
  await expect(appPage.getByTestId('fixture-pages-title')).toHaveText("the fixture's own pages");

  await app.navigate('default-setup/pages');
  await expect(appPage.getByTestId('fixture-pages-title')).toHaveCount(0);
});

// A spec names surfaces the way the pack it tests names them, so the short name is this pack's own
// feature even when a dependency has one too — the same rule `emit` and `broadcast` follow.
test("the short name is this pack's own surface, not its dependency's", async ({ app, appPage }) => {
  await app.navigate('pages');
  await expect(appPage.getByTestId('fixture-pages-title')).toBeVisible();
});

// The worked example in the app, and a pack that bundles its own @apackdev/ui (`build.bundleUi`): its editor shares the
// host's ProseMirror and tiptap core. Run via `npm run test:external-pack` from the repo root.
import { test, expect } from '@apackdev/testing';

test('keeps what is written in its bundled editor', async ({ appPage, app }) => {
  const errors: string[] = [];
  appPage.on('pageerror', (error) => errors.push(error.message));
  appPage.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await app.waitForSurface('scribbles');
  await app.navigate('scribbles');
  const add = appPage.getByRole('button', { name: 'New scribble' });
  const save = appPage.getByRole('button', { name: 'Save' });
  const editor = appPage.getByRole('textbox', { name: 'Text', exact: true });

  await add.click();
  await appPage.getByLabel('Title').fill('Shopping');
  await editor.fill('Bundled editor typed');
  await save.click();
  // Not the breadcrumb of the open one, which is a button of that name too
  const shopping = appPage.getByRole('navigation', { name: 'Scribbles', exact: true }).getByRole('button', { name: 'Shopping' });
  await expect(shopping).toBeVisible();
  await expect(save).toBeDisabled();

  await add.click();
  await expect(editor).not.toContainText('Bundled editor typed');
  await shopping.click();
  await expect(editor).toContainText('Bundled editor typed');
  // Two ProseMirror copies fail here ("Adding different instances of a keyed surface", instanceof checks)
  expect(errors).toEqual([]);
});

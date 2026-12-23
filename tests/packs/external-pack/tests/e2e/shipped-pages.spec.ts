// The pages this pack ships (`documents` in its `pack.ts`), in the app: they stand in the tree of Pages as their folders do,
// and one that is a slash command is offered in the chat.
import { test, expect } from '@apackdev/testing';

test("this pack's pages are among the user's, and its slash command in the chat", async ({ app, appPage }) => {
  await app.waitForSurface('default-setup/pages');
  await app.navigate('default-setup/pages');
  const tree = appPage.getByRole('tree', { name: 'Pages' });
  const folder = tree.getByRole('treeitem', { name: 'How memos are kept' });
  await folder.click();
  await expect(appPage.getByRole('textbox', { name: 'Text of the page' })).toHaveText('A memo is a line that you want to find again.');
  await tree.press('ArrowRight');
  await expect(tree.getByRole('treeitem', { name: 'memo-list' })).toHaveAttribute('aria-level', '2');

  const composer = appPage.locator('[data-onboarding-id="agent-chat-input"] .ProseMirror');
  await composer.click();
  await composer.pressSequentially('/memo-l');
  await expect(appPage.getByRole('option', { name: '/memo-list' })).toContainText('Lists the memos with a tag');
  await composer.press('Escape');
  await composer.fill('');
});

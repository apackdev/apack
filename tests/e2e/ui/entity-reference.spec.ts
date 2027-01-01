import { randomUUID } from 'node:crypto';
import { formatReferenceHref } from '@apackdev/sdk/framework';
import { test, expect } from '@apackdev/tools/testing';
import { PAGES, textOf, titleOf } from '../pages-window.ts';
import { importThreads, THREADS } from '../threads.ts';

test('a reference in a stored thread message opens its page in another feature', async ({ app, appPage }) => {
  const unique = randomUUID();
  const threadId = `Thread-reference-${unique}`;
  const title = `Reference destination ${unique}`;
  const body = `Stored page content ${unique}`;
  const label = `Saved reference ${unique}`;
  let pageId: string | undefined;
  let imported = false;
  try {
    await app.waitForSurface(PAGES);
    const added = await app.ask(PAGES, 'add', { page: { title, content: body } });
    if (!added.ok) throw new Error(added.failure.message);
    pageId = added.value as string;

    const timestamp = Date.now();
    await importThreads(app, {
      id: threadId,
      topic: `Stored reference ${unique}`,
      timestamp,
      messages: [{ sender: 'assistant', timestamp, text: `[${label}](${formatReferenceHref({ type: 'page', id: pageId })})` }],
    });
    imported = true;
    const reference = appPage.locator('.reference-pill').filter({ hasText: label });
    const openMessage = async () => {
      await app.sendEvent({ type: 'OPEN_ENTITY', id: threadId });
      await expect(appPage.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(`Stored reference ${unique}`);
      await appPage.getByRole('button', { name: 'Messages', exact: true }).click();
      await appPage.getByRole('button', { name: label, exact: true }).click();
      await expect(reference).toBeVisible();
    };
    await openMessage();

    // Reload the view from the backend before clicking: a preview is insufficient.
    await app.navigate(PAGES);
    await openMessage();
    await reference.click();
    await expect(titleOf(appPage)).toHaveValue(title);
    await expect(textOf(appPage)).toContainText(body);
  } finally {
    if (imported) await app.ask(THREADS, 'delete', { ids: [threadId] });
    if (pageId) await app.ask(PAGES, 'trash', { ids: [pageId] });
  }
});

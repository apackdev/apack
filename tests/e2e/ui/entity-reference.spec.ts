import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { formatReferenceHref } from '@apackdev/sdk/framework';
import { test, expect } from '@apackdev/tools/testing';
import { PAGES, textOf, titleOf } from '../pages-window.ts';

test('a reference in a stored thread message opens its page in another feature', async ({ app, appPage }) => {
  const unique = randomUUID();
  const threadId = `Thread-reference-${unique}`;
  const title = `Reference destination ${unique}`;
  const body = `Stored page content ${unique}`;
  const label = `Saved reference ${unique}`;
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-reference-message-')));
  let pageId: string | undefined;
  let imported = false;
  try {
    await app.waitForSurface(PAGES);
    const added = await app.ask(PAGES, 'add', { page: { title, content: body } });
    if (!added.ok) throw new Error(added.failure.message);
    pageId = added.value as string;

    // Use the public import operation to persist a message without running an inference turn.
    fs.writeFileSync(
      path.join(directory, 'exported-threads.json'),
      JSON.stringify({
        version: 2,
        threads: [
          {
            id: threadId,
            topic: `Stored reference ${unique}`,
            instructions: '',
            status: 'Backlog',
            tags: [],
            shortCode: '',
            timestamp: Date.now(),
            linkedThreads: [],
            artifacts: [],
            messages: [
              { sender: 'assistant', timestamp: Date.now(), text: `[${label}](${formatReferenceHref({ type: 'page', id: pageId })})` },
            ],
          },
        ],
      }),
    );
    expect(await app.ask('default-setup/threads', 'import', { directory })).toEqual({ ok: true, value: { count: 1, errors: [] } });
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
    if (imported) await app.ask('default-setup/threads', 'delete', { ids: [threadId] });
    if (pageId) await app.ask(PAGES, 'trash', { ids: [pageId] });
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

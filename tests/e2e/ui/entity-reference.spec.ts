import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { formatReferenceHref } from '@apackdev/sdk/framework';
import { test, expect } from '@apackdev/testing';

interface TestWindow {
  applicationState: {
    readSurface(id: string): { data: { notes?: Array<{ id: string; title: string }> } } | undefined;
  };
}

test('a reference in a stored thread message opens its note in another feature', async ({ app, appPage }) => {
  const unique = randomUUID();
  const threadId = `Thread-reference-${unique}`;
  const title = `Reference destination ${unique}`;
  const body = `Stored note content ${unique}`;
  const label = `Saved reference ${unique}`;
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-reference-message-')));
  let noteId: string | undefined;
  let imported = false;
  try {
    await app.waitForSurface('default-setup/notes');
    await app.navigate('default-setup/notes');
    await app.send('default-setup/notes', { type: 'CREATE_NOTE', title, content: body });
    await expect
      .poll(async () => {
        noteId = await appPage.evaluate(
          (title) =>
            (window as unknown as TestWindow).applicationState
              .readSurface('default-setup/notes')
              ?.data.notes?.find((note) => note.title === title)?.id,
          title,
        );
        return noteId;
      })
      .toBeTruthy();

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
              { sender: 'assistant', timestamp: Date.now(), text: `[${label}](${formatReferenceHref({ type: 'note', id: noteId! })})` },
            ],
          },
        ],
      }),
    );
    expect(await app.ask('default-setup/threads', { type: 'import', directory })).toEqual({ ok: true, value: { count: 1, errors: [] } });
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
    await app.navigate('default-setup/notes');
    await openMessage();
    await reference.click();
    const canvas = appPage.getByTestId('notes-canvas');
    await expect(canvas.getByPlaceholder('Untitled', { exact: true })).toHaveValue(title);
    await expect(canvas.locator('.tiptap')).toContainText(body);
  } finally {
    if (imported) await app.ask('default-setup/threads', { type: 'delete', ids: [threadId] });
    if (noteId) await app.send('default-setup/notes', { type: 'DELETE_NOTE', id: noteId });
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

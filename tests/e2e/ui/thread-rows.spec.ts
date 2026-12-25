import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test, expect } from '@apackdev/tools/testing';

const THREADS = 'default-setup/threads';

// Where a line breaks is a matter of layout, which only a real window works out
test('writes in one line when a thread was last used, with the year where it was another', async ({ app, appPage }) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-thread-rows-'));
  const timestamp = new Date(2023, 8, 27, 12).getTime();
  const thread = {
    id: 'Thread-used-in-another-year',
    topic: 'Used in another year',
    instructions: '',
    status: 'Backlog',
    tags: [],
    shortCode: '',
    timestamp,
    linkedThreads: [],
    artifacts: [],
    messages: [{ sender: 'user', timestamp, text: 'Hello' }],
  };
  await app.waitForSurface(THREADS);
  try {
    fs.writeFileSync(path.join(directory, 'exported-threads.json'), JSON.stringify({ version: 2, threads: [thread] }));
    expect(await app.ask(THREADS, 'import', { directory })).toMatchObject({ ok: true, value: { count: 1 } });
    await app.navigate(THREADS);
    await app.sendEvent({ type: 'SEND_TO_SURFACE', surface: THREADS, events: [{ type: 'VIEW_LIST' }] });

    const usedAt = appPage.getByRole('treeitem').filter({ hasText: thread.topic }).locator('time');
    await expect(usedAt).toContainText('2023');
    const lines = await usedAt.evaluate((element) => {
      const text = document.createRange();
      text.selectNodeContents(element);
      return new Set([...text.getClientRects()].map(({ top }) => top)).size;
    });
    expect(lines).toBe(1);
  } finally {
    await app.ask(THREADS, 'delete', { ids: [thread.id] });
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

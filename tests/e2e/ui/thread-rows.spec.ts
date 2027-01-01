import { test, expect } from '@apackdev/tools/testing';
import { importThreads, THREADS } from '../threads.ts';

// Where a line breaks is a matter of layout, which only a real window works out
test('writes in one line when a thread was last used, with the year where it was another', async ({ app, appPage }) => {
  const timestamp = new Date(2023, 8, 27, 12).getTime();
  const id = 'Thread-used-in-another-year';
  const topic = 'Used in another year';
  await app.waitForSurface(THREADS);
  await importThreads(app, { id, topic, timestamp, messages: [{ sender: 'user', timestamp, text: 'Hello' }] });
  try {
    await app.navigate(THREADS);
    await app.sendEvent({ type: 'SEND_TO_SURFACE', surface: THREADS, events: [{ type: 'VIEW_LIST' }] });

    const usedAt = appPage.getByRole('treeitem').filter({ hasText: topic }).locator('time');
    await expect(usedAt).toContainText('2023');
    const lines = await usedAt.evaluate((element) => {
      const text = document.createRange();
      text.selectNodeContents(element);
      return new Set([...text.getClientRects()].map(({ top }) => top)).size;
    });
    expect(lines).toBe(1);
  } finally {
    await app.ask(THREADS, 'delete', { ids: [id] });
  }
});

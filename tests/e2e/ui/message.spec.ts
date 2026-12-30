// How a message is laid out, which only a real window works out
import { expect, test } from '@apackdev/tools/testing';
import { importThreads, openChat, THREADS } from '../threads.ts';

test('has a table that is wider than the chat scroll to its last column', async ({ app, appPage }) => {
  const id = 'Thread-with-a-wide-table';
  const names = Array.from({ length: 40 }, (_, column) => `Column${column + 1}`);
  const row = (cells: string[]) => `| ${cells.join(' | ')} |`;
  const text = [names, names.map(() => '---'), names.map((name) => `under ${name}`)].map(row).join('\n');
  const timestamp = Date.now();
  await app.waitForSurface(THREADS);
  await importThreads(app, { id, topic: 'A wide table', timestamp, messages: [{ sender: 'assistant', timestamp, text }] });
  try {
    await openChat(app, id);
    const first = appPage.getByRole('cell', { name: names[0], exact: true });
    const last = appPage.getByRole('cell', { name: names.at(-1), exact: true });
    await expect(first).toBeInViewport({ ratio: 1 });
    await expect(last).not.toBeInViewport();

    // With the wheel, for a script can scroll what is only cut off too
    await first.hover();
    await appPage.mouse.wheel(20_000, 0);
    await expect(last).toBeInViewport({ ratio: 1 });
  } finally {
    await app.ask(THREADS, 'delete', { ids: [id] });
  }
});

// A thread a flow opens is news every window hears; one a window opens is that window's alone, and all the others hear is
// that it was visited. What starts a thread is the agents' (`features/agents/be/commands.spec.ts`).
import { expect, it, onTestFinished } from 'vitest';
import { testRootEvents } from '@apackdev/sdk/testing';
import { startApp } from '@apackdev/tools/testing/harness';
import { threadCommands } from '#features/threads/be/repository/index.ts';
import { chatService } from '#features/threads/be/services/chat.ts';
import type { ThreadList } from '#features/threads/be/thread-list.ts';

/** The app, and what is sent to the surface with the connection it goes to, which is absent where it is every window's */
async function openApp() {
  const app = await startApp({ systems: ['threads'] });
  await app.connect();
  const sent: Array<{ type: string; client?: string }> = [];
  onTestFinished(
    testRootEvents.onOutgoing(({ to, event }, client) => {
      if (to === 'default-setup/threads') sent.push({ type: event.type, client });
    }),
  );
  return { app, sent };
}

it('shows a thread a flow opens to every window', async () => {
  const { app, sent } = await openApp();
  chatService.showThread(threadCommands.create({ topic: 'Opened by an action', instructions: '' }).id);
  await app.settle();
  expect(sent).toEqual([{ type: 'SHOW_THREAD', client: undefined }]);
});

it("tells no window of one that another opened, and every window's recent list follows the visit", async () => {
  const { app, sent } = await openApp();
  const older = threadCommands.create({ topic: 'Older', instructions: '' }).id;
  threadCommands.markAsVisited(threadCommands.create({ topic: 'Newer', instructions: '' }).id);
  const recent = app.watchView('threads', 'threads', { filter: { archived: false }, order: 'visited', limit: 7 });
  const first = (update: { ok: boolean; value?: unknown }) => (update.value as ThreadList).threads[0].topic;
  expect(first(await recent.next())).toBe('Newer');

  await app.send('threads', { type: 'VIEW_THREAD', threadId: older });
  expect(first(await recent.next())).toBe('Older');
  await app.settle();
  expect(sent).toEqual([]);
});

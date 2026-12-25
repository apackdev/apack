import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Message from '#features/threads/fe/chat/message.vue';
import { button, focused, mount, press, pressMenuKey, unmountAll } from '../../../_support/page.ts';

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
});

it("the menu key on a message's revert button offers to restore the files too", async () => {
  const turnBack = vi.fn();
  const message = { id: 'Message-1', sender: 'user', text: 'Try it', blocks: [], timestamp: 1 };
  await mount(Message, { message, threadId: 'Thread-1', isTail: true, onTurnBack: turnBack });
  button('Revert (right-click for options)').focus();

  await pressMenuKey();
  expect(focused()).toBe('Revert and restore files');
  await press('Escape');
  await vi.waitFor(() => expect(focused()).toBe('Revert (right-click for options)'));

  await pressMenuKey();
  await press('Enter');
  await vi.waitFor(() => expect(turnBack).toHaveBeenCalledExactlyOnceWith('restore'));
});

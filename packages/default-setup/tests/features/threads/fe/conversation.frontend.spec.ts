// What was said in a thread, as the chat draws it. How it scrolls is held in the app: tests/e2e/ui/conversation-paging.spec.ts
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { h } from 'vue';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing/fe';
import type { AgentThreadData, ShownMessage } from '#features/threads/be/types.ts';
import Conversation from '#features/threads/fe/chat/Conversation.vue';
import { defaultChatThread } from '#features/threads/fe/state/shared.ts';
import { mount, unmountAll } from '../../../_support/page.ts';

beforeEach(() => {
  startFeTestRuntime();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
  stopFeTestRuntime();
});

const said = (id: `Message-${number}`, sender: ShownMessage['sender'], text: string) =>
  ({ id, sender, text, timestamp: 1 }) as unknown as ShownMessage;

const ASKED = said('Message-1', 'user', 'Look at the tides');

/** A conversation in its place in the window, and what went wrong in it, by which the window would take it down */
async function conversation(
  turn?: Partial<NonNullable<AgentThreadData['turn']>>,
  messages: ShownMessage[] = [ASKED],
  given: Record<string, unknown> = {},
) {
  const failures: unknown[] = [];
  const thread = { ...defaultChatThread, id: 'Thread-1', turn } as AgentThreadData;
  const pagination = { hasMore: false, isLoading: false };
  await mount({
    errorCaptured(failure: unknown) {
      failures.push(failure);
      return false;
    },
    render: () => h(Conversation, { thread, messages, isComplete: true, pagination, isWorking: true, quote: 'Say something', ...given }),
  });
  return { failures, text: () => document.body.textContent! };
}

it('says what its agent does for as long as nothing of it is to be seen', async () => {
  expect((await conversation({ state: 'running' })).text()).toContain('Thinking…');
  unmountAll();
  expect((await conversation({ state: 'running', compacts: true })).text()).toContain('Compacting…');
  unmountAll();
  expect((await conversation({ state: 'running', compacts: true, compactsFrom: ASKED.id })).text()).toContain('Summarizing…');
  unmountAll();

  const reply = said('Message-2', 'assistant', 'High water');
  const replying = await conversation({ state: 'running', reply: reply.id }, [ASKED, reply]);
  expect(replying.text()).toContain('High water');
  expect(replying.text()).not.toContain('Thinking…');
});

it('has the quote where nothing was said, and not while that is still to be read', async () => {
  expect((await conversation(undefined, [])).text()).toContain('Say something');
  unmountAll();

  const reading = await conversation(undefined, [], { isComplete: false });
  expect(reading.text()).toContain('Loading the messages');
  expect(reading.text()).not.toContain('Say something');
  unmountAll();

  const onReadAgain = vi.fn();
  const failed = await conversation(undefined, [], { failure: 'The data is being replaced', onReadAgain });
  expect(document.querySelector('[role=alert]')?.textContent).toMatch(/Couldn't load the messages.*The data is being replaced/);
  expect(failed.text()).not.toContain('Say something');
  document.querySelector<HTMLButtonElement>('[role=alert] button')!.click();
  expect(onReadAgain).toHaveBeenCalledOnce();
  unmountAll();

  expect((await conversation(undefined, [ASKED], { failure: 'The data is being replaced' })).text()).toContain('Look at the tides');
  expect(document.querySelector('[role=alert]')?.textContent).toContain("Couldn't load the messages again: The data is being replaced");
});

it('leaves out what a summary stands for', async () => {
  const summary = said('Message-2', 'system', 'It was about tides');
  const { text } = await conversation(undefined, [{ ...ASKED, compacted: true }, summary]);
  expect(text()).toContain('It was about tides');
  expect(text()).not.toContain('Look at the tides');
});

it('takes a scroll that the browser tells of once it was taken down', async () => {
  const { failures } = await conversation();
  const box = document.querySelector('.overflow-y-auto')!;
  unmountAll();
  box.dispatchEvent(new Event('scroll'));
  expect(failures).toEqual([]);
});

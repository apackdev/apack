// An agent's sessions in a list, as `/sessions` and `/resume` answer with
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { byRole, mount, settle, startFeTestRuntime, stopFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import SessionListBlock from '../../../src/extensions/blocks/display/SessionListBlock.vue';
import type { SessionSummary } from '../../../src/features/agents/be/provider.ts';

const writeText = vi.fn(async (_text: string) => {});
beforeEach(() => {
  startFeTestRuntime({});
  vi.stubGlobal('navigator', { clipboard: { writeText } });
});
afterEach(() => {
  unmountAll();
  stopFeTestRuntime();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  writeText.mockClear();
});

const HOUR = 3_600_000;
const sessions: SessionSummary[] = [
  { ref: '0190a1b2-3c4d-7e5f-8a9b-0c1d2e3f4a5b', title: 'Fix the leak', cwd: '/projects/release', updatedAt: Date.now() - 3 * HOUR },
  { ref: '77ff00aa-1111-4222-8333-444455556666', title: 'Read the notes' },
];

it('says what each is called, where it works and when it was last at work', async () => {
  await mount(SessionListBlock, { sessions });
  const [first, second] = Array.from(document.querySelectorAll('li'), (row) => row.textContent);
  for (const said of ['Fix the leak', '0190a1b2', '/projects/release', '3h ago']) expect(first).toContain(said);
  // Its agent said neither where nor when
  expect(second?.trim()).toBe('Read the notes77ff00aa');
});

it('says it anew as the time goes on', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  await mount(SessionListBlock, { sessions });
  vi.advanceTimersByTime(2 * HOUR);
  await nextTick();
  expect(document.querySelector('li')?.textContent).toContain('5h ago');
});

it('copies the whole id of one, which is what it is taken up again by', async () => {
  await mount(SessionListBlock, { sessions });
  byRole('button', 'Copy the id of Read the notes').click();
  await settle();
  expect(writeText).toHaveBeenCalledExactlyOnceWith('77ff00aa-1111-4222-8333-444455556666');
});

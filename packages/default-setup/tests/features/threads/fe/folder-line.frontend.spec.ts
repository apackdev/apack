// The folder a chat's agent works in is drawn over the page, at the upper edge of the box messages are written in. The page
// above the chat is another one's as the chat is folded away, which cuts that box off from above.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { byRole, mount, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import FolderLine from '#features/threads/fe/chat/FolderLine.vue';

/** Says how much of the box is in sight, as a browser does: jsdom lays nothing out */
let sees: (seen: { top: number; height: number }) => Promise<void>;
const BOX = { top: 500, left: 100, right: 700, height: 80 };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(tell: (entries: unknown[]) => void) {
        sees = async (seen) => {
          tell([{ isIntersecting: true, intersectionRect: seen, boundingClientRect: BOX }]);
          vi.advanceTimersToNextFrame();
          await settle();
        };
      }
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const isShown = () => [...document.querySelectorAll('button')].some((button) => button.textContent?.trim() === '…/work/apps/tideline');

it('stands at the edge of the box, and goes as soon as that is cut off', async () => {
  const anchor = document.createElement('div');
  anchor.getBoundingClientRect = () => BOX as DOMRect;
  await mount(FolderLine, { folder: '/Users/someone/work/apps/tideline', anchor });
  expect(isShown()).toBe(false);

  await sees({ top: 500, height: 80 });
  expect(isShown()).toBe(true);
  expect(byRole('button', '…/work/apps/tideline').style).toMatchObject({ top: '488px', maxWidth: '360px' });

  await sees({ top: 540, height: 40 });
  expect(isShown(), 'its foot alone is in sight').toBe(false);

  await sees({ top: 500, height: 80 });
  // Folded away, it still touches what cuts it off
  await sees({ top: 580, height: 0 });
  expect(isShown()).toBe(false);
});

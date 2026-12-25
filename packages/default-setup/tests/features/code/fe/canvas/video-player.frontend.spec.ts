// A video goes on where it was left when its tab is shown again, which draws another player.
import { afterEach, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { mount, unmountAll } from '../../../../_support/page.ts';

// The player's own elements, which jsdom cannot run: what stands in their place holds the time it is set to
vi.mock('vidstack/player', () => ({}));
vi.mock('vidstack/player/layouts/default', () => ({}));
vi.mock('vidstack/player/ui', () => ({}));

const { default: VideoPlayer } = await import('#features/code/fe/canvas/VideoPlayer.vue');

afterEach(unmountAll);

/** Shows a video as its tab does, and answers the player once it can play */
async function shown(filePath: string): Promise<HTMLElement & { currentTime?: number }> {
  await mount(VideoPlayer, { filePath });
  const player = document.querySelector<HTMLElement & { currentTime?: number }>('media-player')!;
  player.dispatchEvent(new Event('can-play'));
  await nextTick();
  return player;
}

it('goes on from where this video was left, and starts another one at its beginning', async () => {
  (await shown('/films/a.mp4')).currentTime = 42;
  unmountAll();

  expect((await shown('/films/b.mp4')).currentTime).toBeUndefined();
  unmountAll();
  expect((await shown('/films/a.mp4')).currentTime).toBe(42);
});

it('is called by the last name in its path, on Windows too', async () => {
  expect((await shown('/films/a.mp4')).title).toBe('a.mp4');
  unmountAll();
  expect((await shown('C:\\films\\a.mp4')).title).toBe('a.mp4');
});

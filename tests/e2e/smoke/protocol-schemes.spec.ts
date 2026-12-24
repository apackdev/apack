// What each custom scheme's privileges grant, in a real window: only Electron's registration and Chromium's checks can
// answer this, and a scheme losing its privileges fails in silence, images still loading while `fetch` is refused. Copying
// an image reads its `media://` URL with `fetch`; a video on the disk has to seek.
import * as path from 'node:path';
import { test, expect } from '@apackdev/tools/testing';

const CLIP = path.join(import.meta.dirname, 'fixtures/clip.mp4');

test.describe('custom schemes', () => {
  test('a window reads a picture it added with fetch', async ({ appPage }) => {
    const read = await appPage.evaluate(async () => {
      const address = await window.electronAPI!.media.upload('schemes', btoa('what is in the picture'), 'image/png');
      const response = await fetch(address);
      return { address, type: response.headers.get('Content-Type'), text: await response.text() };
    });
    expect(read).toEqual({
      address: expect.stringMatching(/^media:\/\/schemes\/.+\.png$/),
      type: 'image/png',
      text: 'what is in the picture',
    });
  });

  test('a video on the disk seeks', async ({ appPage }) => {
    const seek = await appPage.evaluate(
      async (src) => {
        const video = document.createElement('video');
        video.muted = true;
        video.src = src;
        await new Promise((resolve, reject) => {
          video.onloadedmetadata = resolve;
          video.onerror = () => reject(new Error(`${src}: ${video.error?.message}`));
        });
        const seekableEnd = video.seekable.length ? video.seekable.end(0) : 0;
        video.currentTime = 3;
        await new Promise((resolve) => {
          video.onseeked = resolve;
        });
        return { seekableEnd, landed: video.currentTime };
      },
      `local-file://file?path=${encodeURIComponent(CLIP)}`,
    );
    expect(seek.seekableEnd).toBeGreaterThan(3);
    expect(seek.landed).toBeCloseTo(3, 0);
  });
});

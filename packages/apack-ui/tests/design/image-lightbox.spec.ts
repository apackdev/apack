// @vitest-environment jsdom
// A picture over the window, and what a person may take of it
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { byRole, fakePrompts, mountHeld, press, settle, startFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import ImageLightbox from '../../src/design/ImageLightbox.vue';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

const prompts = fakePrompts();
const written: Blob[] = [];
const downloads: { name: string; picture: Blob }[] = [];
let stop: () => void;

beforeEach(() => {
  stop = startFeTestRuntime({ prompts });
  prompts.notices.length = 0;
  written.length = 0;
  downloads.length = 0;
  vi.stubGlobal(
    'ClipboardItem',
    class {
      kinds: Record<string, Blob>;
      constructor(kinds: Record<string, Blob>) {
        this.kinds = kinds;
      }
    },
  );
  const write = async ([item]: [{ kinds: Record<string, Blob> }]) => void written.push(...Object.values(item.kinds));
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write } });
  const made = new Map<string, Blob>();
  URL.createObjectURL = (picture: Blob) => {
    const address = `blob:${made.size}`;
    made.set(address, picture);
    return address;
  };
  URL.revokeObjectURL = () => {};
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push({ name: this.download, picture: made.get(this.href)! });
  });
});
afterEach(() => {
  unmountAll();
  stop();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const show = (imageSrc: string) => mountHeld(ImageLightbox, { modelValue: true, imageSrc });

async function choose(name: string) {
  byRole('button', name).focus();
  await press('Enter');
  await settle();
}

/** What `fetch` answers for a picture of this kind */
const answers = (type: string) => async () => new Response('x', { headers: { 'content-type': type } });

it('copies the picture, and says so', async () => {
  await show(PNG);
  await choose('Copy image');
  await vi.waitFor(() => expect(written.map(({ type }) => type)).toEqual(['image/png']));
  expect(byRole('button', 'Copied')).toBeTruthy();
});

it('copies a picture of another kind as a PNG, which is all a clipboard takes', async () => {
  vi.stubGlobal('fetch', answers('image/jpeg'));
  const drawn: string[] = [];
  Object.defineProperty(HTMLImageElement.prototype, 'decode', { configurable: true, value: async () => {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: (image: HTMLImageElement) => void drawn.push(image.src),
  } as unknown as CanvasRenderingContext2D & ImageBitmapRenderingContext);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done, type = 'image/png') => done(new Blob(['x'], { type })));
  await show('media://images/a.jpg');
  await choose('Copy image');
  await vi.waitFor(() => expect(written.map(({ type }) => type)).toEqual(['image/png']));
  expect(drawn).toEqual(['blob:0']);
});

it('saves the picture under its own name, or as what it is', async () => {
  vi.stubGlobal('fetch', answers('image/jpeg'));
  for (const [src, name] of [
    ['media://images/a%20diagram.jpg?size=2', 'a diagram.jpg'],
    ['https://example.com/pictures/42', 'image.jpeg'],
    ['data:image/jpeg;base64,/9j/a.b', 'image.jpeg'],
  ]) {
    await show(src);
    await choose('Download image');
    await vi.waitFor(() => expect(downloads.at(-1)?.name).toBe(name));
    expect(downloads.at(-1)!.picture.type).toBe('image/jpeg');
    unmountAll();
  }
});

it('says so when there is nothing to copy or to save', async () => {
  vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
  await show('media://images/gone.png');
  await choose('Copy image');
  await choose('Download image');
  await vi.waitFor(() => expect(prompts.notices).toHaveLength(2));
  expect(prompts.notices.map(({ title, text }) => `${title}: ${text}`)).toEqual([
    "Couldn't copy: The server answered with an error (404)",
    "Couldn't download the image: The server answered with an error (404)",
  ]);
});

it('opens a picture of the web in the browser, and no other', async () => {
  const openExternal = vi.fn();
  vi.stubGlobal('electronAPI', { shell: { openExternal } });
  const { changes } = await show('https://example.com/a.png');
  await choose('Open in browser');
  expect(openExternal).toHaveBeenCalledExactlyOnceWith('https://example.com/a.png');
  expect(changes).toEqual([['modelValue', false]]);
  unmountAll();

  await show(PNG);
  expect([...document.querySelectorAll('button')].map((button) => button.ariaLabel)).toEqual(['Copy image', 'Download image', 'Close']);
});

it('offers the same in a menu, which closes without it', async () => {
  const { changes } = await show(PNG);
  document.querySelector('img')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  await settle();
  const menu = byRole('menu', 'Image');
  expect([...menu.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent!.trim())).toEqual(['Copy image', 'Download image']);
  await press('Escape');
  await settle();
  expect(document.querySelector('[role="menu"]')).toBeNull();
  expect(changes).toEqual([]);
  await press('Escape');
  expect(changes).toEqual([['modelValue', false]]);
});

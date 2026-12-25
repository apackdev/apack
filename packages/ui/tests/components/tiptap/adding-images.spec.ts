// @vitest-environment jsdom
// The images a person pastes or drops into a text: they are in it, or the person is told why they aren't
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Editor } from '@tiptap/vue-3';
import { fakePrompts, mount, settle, startFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import TiptapEditor from '../../../src/components/tiptap/TiptapEditor.vue';

const TOO_LARGE = 'Images can be up to 10 MB.';
const OTHER_KIND = 'Only PNG, JPEG, GIF and WebP images can be added.';

const prompts = fakePrompts();
/** Keeps an image with the entity it is for, as the main process does: where it is shown from */
const upload = vi.fn<(entityId: string, base64: string, type: string) => Promise<string>>();
let stop: () => void;

beforeEach(() => {
  stop = startFeTestRuntime({ prompts, packs: { textEditor: () => [], onChanged: () => () => {} } as never });
  prompts.notices.length = 0;
  let stored = 0;
  upload.mockReset().mockImplementation(async (entityId) => `media://${entityId}/${++stored}`);
  vi.stubGlobal('electronAPI', { media: { upload } });
  URL.createObjectURL = () => 'blob:preview';
  URL.revokeObjectURL = () => {};
});
afterEach(() => {
  unmountAll();
  stop();
  vi.unstubAllGlobals();
});

const image = (type = 'image/png', size = 4) => new File([new Uint8Array(size)], 'image', { type });
const large = () => image('image/png', 10 * 1024 * 1024 + 1);

async function openPage() {
  const root = await mount(TiptapEditor, { mode: 'editor', entityId: 'page', modelValue: 'Hello' });
  await settle();
  const text = root.querySelector<HTMLElement & { editor: Editor }>('.ProseMirror')!;
  // Nothing is laid out here, so what is under the pointer has to be given, and where the text is that it scrolls to
  vi.spyOn(text.editor.view, 'posAtCoords').mockReturnValue({ pos: 1, inside: -1 });
  vi.spyOn(text.editor.view, 'coordsAtPos').mockReturnValue({ left: 100, right: 100, top: 400, bottom: 420 });
  const give = async (type: 'paste' | 'drop', transfer: object) => {
    const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { clientX: 0, clientY: 0, ...transfer });
    text.dispatchEvent(event);
    await settle();
    return event.defaultPrevented;
  };
  return {
    paste: (...files: File[]) =>
      give('paste', { clipboardData: { items: files.map((file) => ({ type: file.type, getAsFile: () => file })), getData: () => '' } }),
    drop: (...files: File[]) => give('drop', { dataTransfer: { files, getData: () => '' } }),
    shown: () => Array.from(text.querySelectorAll('img'), ({ src }) => src).toSorted(),
  };
}

it.each(['paste', 'drop'] as const)('has an image in the text after a %s, and says nothing of it', async (way) => {
  const page = await openPage();
  expect(await page[way](image())).toBe(true);
  expect(upload.mock.calls).toEqual([['page', 'AAAAAA==', 'image/png']]);
  expect(page.shown()).toEqual(['media://page/1']);
  expect(prompts.notices).toEqual([]);
});

it.each([
  ['is too large', large, TOO_LARGE],
  ['is of another kind', () => image('image/heic'), OTHER_KIND],
])('says why an image that %s is not added', async (_what, made, text) => {
  const page = await openPage();
  await page.paste(made());
  expect(prompts.notices).toEqual([{ kind: 'warning', title: "Couldn't add the image", text }]);
  expect([upload.mock.calls, page.shown()]).toEqual([[], []]);
});

it('says once how many of several are not added, and each reason once', async () => {
  const page = await openPage();
  await page.drop(large(), image(), image('image/tiff'), image('image/webp'), large());
  expect(page.shown()).toEqual(['media://page/1', 'media://page/2']);
  expect(prompts.notices).toEqual([{ kind: 'warning', title: "Couldn't add 3 of 5 images", text: `${TOO_LARGE} ${OTHER_KIND}` }]);
});

it('says that images could not be saved', async () => {
  upload.mockRejectedValue(new Error("Error invoking remote method 'media:upload': Error: ENOSPC"));
  const page = await openPage();
  await page.paste(image(), image());
  expect(page.shown()).toEqual([]);
  expect(prompts.notices).toEqual([{ kind: 'warning', title: "Couldn't add 2 images", text: 'Reading or saving failed. Try again.' }]);
});

it('says that the text was closed before its image was saved', async () => {
  const { promise, resolve } = Promise.withResolvers<string>();
  upload.mockReturnValue(promise);
  const page = await openPage();
  await page.paste(image());
  expect(page.shown()).toEqual(['blob:preview']);
  unmountAll();
  expect(prompts.notices).toEqual([]);

  resolve('media://page/1');
  await settle();
  expect(prompts.notices).toMatchObject([{ title: "Couldn't add the image", text: expect.stringContaining('The text was closed') }]);
});

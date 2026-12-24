// A file of Markdown edited as what it says: which place a line of the file is there, and who has the keys once it is
// gone to. Over the kit's own editor and the surface's real states.
import type { TiptapEditorHTMLElement } from '@tiptap/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { settles, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { byRole } from '@apackdev/sdk/testing/fe';
import RichText from '#features/code/fe/canvas/RichText.vue';
import { provide } from '#generated/fe.ts';
import { mount, unmountAll } from '../../../../_support/page.ts';
import { openPopover } from '../../../../_support/popover.ts';
import { startCode, type CodeSurface } from '../_support/code-surface.ts';

vi.mock('#features/code/fe/utils/terminal-pool.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#features/code/fe/utils/terminal-pool.ts')>()),
  terminalPool: { dispose: vi.fn(), syncProcesses: vi.fn(), disposeAll: vi.fn(), setCopyOnSelect: vi.fn(), setViewSettings: vi.fn() },
}));

// jsdom lays nothing out, and the editor asks where its cursor is
Object.assign(Range.prototype, { getClientRects: () => [], getBoundingClientRect: () => new DOMRect() });

const NOTES = '/work/notes.md';
const TEXT = 'The first line\n\nThe second, which is looked for\n';

let h: CodeSurface;
beforeEach(async () => {
  localStorage.clear();
  startFeTestRuntime();
  h = await startCode({ baseDirectory: '/work' });
});
afterEach(() => {
  unmountAll();
  h.stop();
  stopFeTestRuntime();
});

const field = () => byRole('textbox', 'notes.md') as TiptapEditorHTMLElement;
const cursor = () => {
  const { editor } = field();
  return editor!.state.doc.textBetween(editor!.state.selection.from, editor!.state.doc.content.size);
};
/** The file is read, and drawn then, as its tab does it */
async function landed() {
  await h.landed(NOTES, TEXT);
  await mount(RichText, { id: h.tab(NOTES).id, name: 'notes.md' }, (app) => provide(app, h.sys));
}

it('goes to where the text of a line is, and takes the keys there', async () => {
  h.click(NOTES, { at: { line: 3, column: 1, text: '  The second, which is looked for' } });
  await landed();
  await settles(() => expect(cursor()).toBe('The second, which is looked for'));
  await settles(() => expect(document.activeElement).toBe(field()));
  expect(h.held(NOTES).goTo).toBeUndefined();

  // It is there already
  h.click(NOTES, { at: { line: 1, column: 1, text: 'first line' } });
  await settles(() => expect(cursor()).toMatch(/^first line/));
});

it('leaves the keys in what was opened over the window while the file was read', async () => {
  h.click(NOTES, { at: { line: 3, column: 1, text: 'The second' } });
  const over = await openPopover();
  await landed();
  await settles(() => expect(cursor()).toBe('The second, which is looked for'));
  // The editor takes them a frame after it is told to
  for (let frame = 0; frame < 3; frame += 1) await new Promise(requestAnimationFrame);
  expect(over.hasKeys()).toBe(true);
});

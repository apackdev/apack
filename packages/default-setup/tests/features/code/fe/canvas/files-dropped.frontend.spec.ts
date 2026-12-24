// Where a file let go on the canvas goes: on a terminal, its path is typed there, and anywhere else the file is opened.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { provide as providePackState } from '#generated/fe.ts';
import { mount, unmountAll } from '../../../../_support/page.ts';
import { startCode, type CodeSurface } from '../_support/code-surface.ts';

const nothing = vi.hoisted(() => () => ({ default: { render: () => null } }));
vi.mock('#features/code/fe/canvas/TextEditor.vue', nothing);
vi.mock('@apackdev/ui/design/DiffEditor', nothing);
vi.mock('@apackdev/ui/components/tiptap/TiptapEditor', nothing);
vi.mock('@apackdev/terminal-view', async () => (await import('../_support/terminal-view.ts')).viewModule());

const { lastView, views } = await import('../_support/terminal-view.ts');
const { terminalPool, loadDrawing } = await import('#features/code/fe/utils/terminal-pool.ts');
await loadDrawing();
const { default: Canvas } = await import('#features/code/fe/canvas/canvas.vue');

const SHELL = {
  at: 'running.connected',
  data: { surfaceIds: [], activeSurfaceId: '', surfaceVisibility: {}, commands: [], panelSizes: {} },
};
let h: CodeSurface;

beforeEach(async () => {
  localStorage.clear();
  views.length = 0;
  startFeTestRuntime({ stateSystem: { read: () => SHELL, subscribe: () => () => {}, send() {} } as never });
  Element.prototype.scrollIntoView = () => {};
  vi.stubGlobal('CSS', { escape: (text: string) => text });
  vi.stubGlobal('electronAPI', { fileUtils: { getPathForFile: (file: File) => `/notes/${file.name}` } });
  h = await startCode({ baseDirectory: '/work' });
  await h.openTerminal('t-drop');
  await h.listTerminals('t-drop');
  await mount(Canvas, {}, (app) => providePackState(app, h.sys));
  await nextTick();
});
afterEach(() => {
  unmountAll();
  h.stop();
  terminalPool.dispose('t-drop');
  stopFeTestRuntime();
  vi.unstubAllGlobals();
});

async function drag(type: 'dragenter' | 'dragleave' | 'drop', target: Element) {
  const file = new File(['text'], 'today.txt', { type: 'text/plain' });
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', {
    value: { types: ['Files'], files: [file], items: [{ kind: 'file', type: file.type, getAsFile: () => file }] },
  });
  target.dispatchEvent(event);
  await nextTick();
}
/** Goes from one place to another, of which a browser says what is entered before what is left */
async function carry(from: Element, to: Element) {
  await drag('dragenter', to);
  await drag('dragleave', from);
}
const terminal = () => lastView().element;
const tabs = () => document.querySelector('[role="tablist"]')!;
const offersToOpen = () => document.body.textContent?.includes('Drop to open file');
const opened = () => h.asksOf('readFile').map(({ event }) => event.path);

it('types the path of a file let go on a terminal, and does not open it', async () => {
  await drag('dragenter', tabs());
  expect(offersToOpen()).toBe(true);
  await carry(tabs(), terminal());
  expect(offersToOpen(), 'over the terminal').toBe(false);

  await drag('drop', terminal());

  expect(lastView().pasted).toEqual(["'/notes/today.txt'"]);
  expect(opened()).toEqual([]);
});

it('opens a file let go beside the terminal, also when it came over it', async () => {
  await drag('dragenter', terminal());
  await carry(terminal(), tabs());
  expect(offersToOpen()).toBe(true);

  await drag('drop', tabs());

  expect(opened()).toEqual(['/notes/today.txt']);
  expect(lastView().pasted).toEqual([]);
  expect(offersToOpen()).toBe(false);
});

// What is let go on a terminal: files are pasted as their paths, quoted for the shell it runs, and text is left to the
// browser. Neither takes the keys.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { showTerminal } from '../../_support/terminals.ts';
import { lastView } from '../../_support/terminal-view.ts';

/** Where each file is, which the bridge says of one that is dragged from another program */
let paths: Map<File, string>;
const fileAt = (path: string): File => {
  const file = new File(['text'], path.split(/[\\/]/).at(-1)!);
  paths.set(file, path);
  return file;
};

beforeEach(() => {
  paths = new Map();
  vi.stubGlobal('electronAPI', { fileUtils: { getPathForFile: (file: File) => paths.get(file) ?? '' } });
});
afterEach(() => vi.unstubAllGlobals());

/** Drags these over the terminal's rows, or lets them go there, as Chromium tells it */
function drag(type: 'dragover' | 'drop', types: string[], files: File[] = []) {
  const event = new Event(type, { bubbles: true, cancelable: true }) as Event & { dataTransfer: { dropEffect: string } };
  Object.defineProperty(event, 'dataTransfer', { value: { types, files, dropEffect: 'none' } });
  lastView().element.dispatchEvent(event);
  return event;
}

describe('files that are let go on a terminal', () => {
  it('are pasted as their paths, each quoted, with a space between them and no newline after', async () => {
    await showTerminal({ shell: '/bin/zsh' });
    const event = drag('drop', ['Files'], [fileAt('/Users/me/My Docs/a.txt'), fileAt("/Users/me/it's here.md")]);
    expect(lastView().pasted).toEqual(["'/Users/me/My Docs/a.txt' '/Users/me/it'\\''s here.md'"]);
    expect(event.defaultPrevented, 'the window opens the file in place of the app').toBe(true);
    expect(lastView().focused, 'a drop took the keys from what the person was doing').toBe(0);
  });

  it('are not pasted into a shell that is not known to be quoted for, nor opened by the window', async () => {
    await showTerminal({ shell: 'cmd.exe' });
    const event = drag('drop', ['Files'], [fileAt('C:\\a.txt')]);
    expect(lastView().pasted).toEqual([]);
    expect(event.defaultPrevented).toBe(true);
  });

  it('are taken as a copy while they are dragged over it', async () => {
    await showTerminal();
    const event = drag('dragover', ['Files']);
    expect([event.defaultPrevented, event.dataTransfer.dropEffect]).toEqual([true, 'copy']);
  });
});

it('leaves text that is dragged over it or let go there to the browser', async () => {
  await showTerminal();
  expect(drag('dragover', ['text/plain']).defaultPrevented).toBe(false);
  expect(drag('drop', ['text/plain']).defaultPrevented).toBe(false);
  expect(lastView().pasted).toEqual([]);
});

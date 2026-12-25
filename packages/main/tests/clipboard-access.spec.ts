// What a program may put on the clipboard: text, and no more than one write holds. The write is the main process's, so
// it is checked here without a window: the test reads what reached the clipboard, not whether a call was made.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clipboard, resetElectronStub } from './electron-stub.ts';
import { MAX_CLIPBOARD_TEXT, clipboardTextProblem, writeClipboardText } from '../src/modules/clipboard-access.ts';

beforeEach(() => resetElectronStub());

describe('what a program may put on the clipboard', () => {
  it('writes text, and says it did', async () => {
    expect(await writeClipboardText('hello world')).toBe(true);
    expect(clipboard.written).toEqual(['hello world']);
  });

  it('writes an empty text, which is a text the program meant to put there', async () => {
    expect(await writeClipboardText('')).toBe(true);
    expect(clipboard.written).toEqual(['']);
  });

  it('refuses what is not text, and writes nothing for it', async () => {
    for (const value of [undefined, null, 42, { text: 'x' }, ['x']]) {
      expect(await writeClipboardText(value), String(value)).toBe(false);
    }
    expect(clipboard.written).toEqual([]);
  });

  it('refuses a text longer than one write holds, rather than cutting it', async () => {
    const long = 'x'.repeat(MAX_CLIPBOARD_TEXT + 1);
    expect(clipboardTextProblem(long)).toMatch(/longer than/);
    expect(await writeClipboardText(long)).toBe(false);
    expect(clipboard.written).toEqual([]);
  });

  it('writes a text of exactly the most one write holds', async () => {
    const full = 'x'.repeat(MAX_CLIPBOARD_TEXT);
    expect(await writeClipboardText(full)).toBe(true);
    expect(clipboard.written).toEqual([full]);
  });

  it('says a text was written once it is on the clipboard, and passes on that it could not be', async () => {
    const writeText = vi.spyOn(clipboard, 'writeText').mockRejectedValue(new Error('the clipboard is in use'));
    await expect(writeClipboardText('copied by a program')).rejects.toThrow('the clipboard is in use');
    writeText.mockRestore();
  });
});

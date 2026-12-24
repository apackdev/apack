// The explorer used from the keyboard, over its own state
import { beforeEach, describe, expect, it } from 'vitest';
import { settle } from '@apackdev/sdk/testing/fe';
import { announced, press, pressMenuKey } from '../../../../../_support/page.ts';
import { offered } from '../../../../../_support/pointer.ts';
import { names, openExplorer, selected, tree, type Explorer } from './_support/explorer.ts';

const FILES = ['src/a.ts', 'a.ts', 'b.ts', 'c.ts'];
let h: Explorer;
/** The row the tree says the keys are on, by the name it shows */
const current = () => document.getElementById(tree().getAttribute('aria-activedescendant') ?? '')?.textContent?.trim();

beforeEach(async () => {
  h = await openExplorer({ files: FILES });
  tree().focus();
});

it('says which row the keys are on, from the first one, and opens a file with Space', async () => {
  expect([current(), selected()], 'nothing is selected by going to the tree').toEqual(['src', []]);
  await press('ArrowDown');
  expect([current(), selected()]).toEqual(['a.ts', ['a.ts']]);
  await press(' ');
  expect(h.asksOf('readFile').map((ask) => ask.event.path)).toEqual(['/work/a.ts']);
});

it('clears the selection on Escape, and leaves Escape to the rest of the window when nothing is selected', async () => {
  await press('ArrowDown');
  expect(await press('Escape')).toBe(true);
  expect(selected()).toEqual([]);
  expect(await press('Escape')).toBe(false);
});

it('unfolds and folds a folder with Space, and with the arrows', async () => {
  await press(' ');
  await h.read(FILES);
  expect(names()).toEqual(['src', '  a.ts', 'a.ts', 'b.ts', 'c.ts']);
  await press(' ');
  expect(names()).toEqual(FILES.with(0, 'src'));
  await press('ArrowRight');
  expect(names(), 'at once: what is in it is known').toContain('  a.ts');
  await press('ArrowLeft');
  expect(names()).toEqual(FILES.with(0, 'src'));
});

it('edits a name with Enter, and with F2', async () => {
  await press('ArrowDown');
  await press('Enter');
  expect(document.activeElement).toBe(tree().querySelector('input[aria-label="Name of a.ts"]'));
  await press('Escape');
  expect([document.activeElement, tree().querySelector('input')]).toEqual([tree(), null]);
  await press('F2');
  expect(tree().querySelector('input')).not.toBeNull();
});

it('selects several with Shift and with Cmd, and moves them into a folder from their menu', async () => {
  await press('ArrowDown');
  await press('ArrowDown', { shiftKey: true });
  await press('ArrowDown', { shiftKey: true });
  expect([selected(), current(), announced()]).toEqual([['a.ts', 'b.ts', 'c.ts'], 'c.ts', '3 selected']);
  await press('ArrowUp', { shiftKey: true });
  expect(selected()).toEqual(['a.ts', 'b.ts']);

  await press('ArrowUp', { metaKey: true });
  await press('Enter', { metaKey: true });
  expect([selected(), current()], 'taken out, with the keys still on it').toEqual([['b.ts'], 'a.ts']);
  await press('Enter', { metaKey: true });
  expect([selected(), current()]).toEqual([['a.ts', 'b.ts'], 'a.ts']);

  await pressMenuKey();
  await expect.poll(offered).toContain('Move to');
  expect(document.activeElement?.textContent?.trim()).toBe('Move to');
  await press('ArrowRight');
  await expect.poll(() => document.activeElement?.textContent?.trim()).toBe('src');
  await press('Enter');
  await settle();
  expect(h.latestAsk('moveFiles').event).toMatchObject({ paths: ['/work/a.ts', '/work/b.ts'], folder: '/work/src' });
});

describe('Delete', () => {
  const question = () => {
    const { title, text, danger } = h.prompts.confirmations.at(-1)!;
    expect(danger).toBe(true);
    return `${title} ${text}`;
  };
  const deleted = () => h.asksOf('deleteFile').map(({ event }) => event.path);

  it('asks about the row the keys are on, or about all that is selected with it, and does nothing when it is refused', async () => {
    await press('ArrowDown');
    await press('Delete');
    expect(question()).toBe("Delete file? “a.ts” will be permanently deleted. This can't be undone.");

    await press('ArrowDown', { shiftKey: true });
    await press('Backspace');
    expect(question()).toBe("Delete 2 items? “a.ts” and “b.ts” will be permanently deleted. This can't be undone.");

    // Beside what is selected
    await press('ArrowDown', { metaKey: true });
    expect([selected(), current()]).toEqual([['a.ts', 'b.ts'], 'c.ts']);
    await press('Delete');
    expect(question()).toContain('Delete file? “c.ts”');
    expect(deleted()).toEqual([]);
  });

  /** Opens files and types into the ones in `edited`, and then goes to the first row: the tree shows each file as it is opened */
  async function open(paths: string[], edited: string[]) {
    for (const path of paths) await h.open(path);
    for (const path of edited) h.type(path, 'typed');
    tree().focus();
    await press('Home');
  }

  it('names the files of a folder that are open with text nobody saved', async () => {
    await open(
      ['/work/src/a.ts', '/work/src/deep/a.ts', '/work/src/b.ts', '/work/srcs.ts'],
      ['/work/src/a.ts', '/work/src/deep/a.ts', '/work/srcs.ts'],
    );
    await press('Delete');
    expect(question()).toBe(
      "Delete folder? “src” and everything in it will be permanently deleted. This can't be undone. "
        + '2 files are open with unsaved changes, which will be lost too: src/a.ts and src/deep/a.ts.',
    );
  });

  it('says nothing of tabs when every one is saved, and names the one that isn’t', async () => {
    await open(['/work/a.ts', '/work/b.ts'], ['/work/b.ts']);
    await press('ArrowDown');
    await press('Delete');
    expect(question()).toContain('“a.ts”');
    expect(question()).not.toContain('unsaved');
    await press('ArrowDown');
    await press('Delete');
    expect(question()).toContain('“b.ts” is open with unsaved changes, which will be lost too.');
  });
});

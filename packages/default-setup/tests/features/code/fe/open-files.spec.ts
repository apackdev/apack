// The files open in the code surface against what happens to them: opened again, saved while more is typed, changed or
// moved on disk, and closed with text nobody saved. The surface's children are the real ones, so what a case answers is
// what the backend is asked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RepositoryChange } from '@apackdev/git';
import { fakePrompts, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { FOLDER, startCode, type CodeSurface } from './_support/code-surface.ts';

vi.mock('#features/code/fe/utils/terminal-pool.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#features/code/fe/utils/terminal-pool.ts')>()),
  terminalPool: { dispose: vi.fn(), syncProcesses: vi.fn(), disposeAll: vi.fn(), setCopyOnSelect: vi.fn(), setViewSettings: vi.fn() },
}));

let h: CodeSurface;
let prompts: ReturnType<typeof fakePrompts>;
beforeEach(async () => {
  localStorage.clear();
  prompts = fakePrompts();
  startFeTestRuntime({ prompts });
  h = await startCode();
});
afterEach(() => {
  h.stop();
  stopFeTestRuntime();
});

const save = () => h.send({ type: 'SAVE_ACTIVE_FILE' });
const writes = () => h.asksOf('writeFile').map(({ event }) => event);
const isUnsaved = (named: string) => h.tab(named).isUnsaved === true;
const isBehind = (named: string) => h.tab(named).isBehind === true;
const gone = { kind: 'file', code: 'NOT_FOUND' };
const locked = { kind: 'file', code: 'PERMISSION_DENIED' };

const showAction = async (code = 'one') => {
  h.send({ type: 'codeActions.OPEN_ACTION', actionId: 'Action-1' });
  await h.latestAsk('readScript').answer({ name: 'Greet', code, params: {} });
};
const showPrompt = async (code = 'one') => {
  h.send({ type: 'codePrompts.OPEN_PROMPT', promptId: 'Prompt-1' });
  await h.latestAsk('readScript').answer({ name: 'Ask', code, params: {} });
};

type Diff = { originalContent?: string; modifiedContent: string; isImage?: boolean; isOtherEncoding?: boolean };
const diffRead = (path: string, diff: Diff) => h.latestOf('readDiff', path).answer({ path, staged: false, originalContent: '', ...diff });
const openDiff = async (path: string, diff: Diff) => {
  h.send({ type: 'OPEN_DIFF', folder: FOLDER, path, isStaged: false });
  await diffRead(path, diff);
};
const NOTHING = { status: false, diffs: false, history: false, stashes: false, worktrees: false, refs: false };
const diffChanged = (directory: string, ...files: string[]) =>
  h.send({ type: 'repository.CHANGED', directory, changed: { ...NOTHING, diffs: true, files } as RepositoryChange });

it('counts the first thing typed into a file as a change, however it is edited, and the first after a save', async () => {
  for (const editorMode of ['richText', 'plainText'] as const) {
    const path = `/work/${editorMode}.md`;
    h.click(path, { editorMode });
    await h.landed(path, '# One\n');

    h.type(path, '# One typed');
    expect(h.held(path).text).toMatchObject({ text: '# One typed', base: '# One\n' });
    expect(h.tab(path)).toMatchObject({ isUnsaved: true, isPreview: false });

    save();
    await h.latestAsk('writeFile').answer(undefined);
    expect(isUnsaved(path)).toBe(false);
    await h.landed(path, '# One typed');
    h.type(path, '# One typed again');
    expect(h.held(path).text).toMatchObject({ text: '# One typed again', base: '# One typed' });
    expect(isUnsaved(path)).toBe(true);
  }
});

describe('saving a tab that does not hold the text of a file', () => {
  const IMAGE = 'data:image/png;base64,AA==';

  it.each([
    { of: 'an image', path: '/work/logo.png', kind: 'image', content: IMAGE },
    { of: 'an image of a rarer kind', path: '/work/scan.bmp', kind: 'image', content: 'data:image/bmp;base64,AA==' },
    { of: 'a video', path: '/work/film.mp4', kind: 'video', content: '' },
    { of: 'another binary file', path: '/work/program', kind: 'binary', content: '' },
    { of: 'a binary file named as Markdown', path: '/work/odd.md', kind: 'binary', content: '' },
    { of: 'a file that is not UTF-8', path: '/work/old.md', kind: 'other-encoding', content: 'caf\uFFFD' },
  ] as const)('writes nothing over $of, and takes no typing into it', async ({ path, kind, content }) => {
    h.click(path, { editorMode: 'richText' });
    await h.landed(path, content, kind);
    expect(h.held(path)).toMatchObject({ kind, content });

    h.type(path, 'typed');
    save();

    expect(writes()).toEqual([]);
    expect(h.held(path).text).toBeUndefined();
  });

  it('writes nothing over a file that is not UTF-8 any more, nor lets it be typed into', async () => {
    h.click('/work/a.md', { editorMode: 'richText' });
    await h.landed('/work/a.md', '# One\n');
    await h.changedOnDisk('/work/a.md');
    await h.landed('/work/a.md', 'caf\uFFFD', 'other-encoding');

    h.type('/work/a.md', 'typed');
    save();

    expect(h.held('/work/a.md')).toMatchObject({ kind: 'other-encoding', content: 'caf\uFFFD', text: undefined });
    expect(writes()).toEqual([]);
  });

  it('writes nothing over a file that was text and has been given the name of an image', async () => {
    await h.open('/work/logo.txt', 'text\n');
    h.tell('explorer', { type: 'explorer.RENAME_FILE', oldPath: '/work/logo.txt', newPath: '/work/logo.png' });
    await h.latestAsk('renameFile').answer(undefined);
    await h.landed('/work/logo.png', IMAGE, 'image');
    expect(h.inFront()).toBe('logo.png');

    save();

    expect(writes()).toEqual([]);
  });

  it.each([
    { of: 'an image', path: 'logo.png', diff: { modifiedContent: IMAGE, isImage: true } },
    { of: 'another binary file', path: 'program', diff: { modifiedContent: 'a\0\uFFFD' } },
    { of: 'a file that is not UTF-8', path: 'old.txt', diff: { modifiedContent: 'caf\uFFFD', isOtherEncoding: true } },
  ])('writes nothing over $of from the change of it that is not staged, which is only read', async ({ path, diff }) => {
    await openDiff(path, diff);
    h.type(path, 'typed');

    save();

    expect(writes()).toEqual([]);
    expect(h.held(path).text).toBeUndefined();
  });

  it('writes nothing over a file from what is staged of it', async () => {
    h.send({ type: 'OPEN_DIFF', folder: FOLDER, path: 'a.ts', isStaged: true });
    await h.latestAsk('readDiff').answer({ path: 'a.ts', staged: true, originalContent: '', modifiedContent: 'staged\n' });
    h.type('a.ts', 'typed');

    save();

    expect(writes()).toEqual([]);
  });

  it('writes what was typed into the change of a file that is not UTF-8 since, which is asked about as any change on disk', async () => {
    await openDiff('a.ts', { modifiedContent: 'one\n' });
    h.type('a.ts', 'one\ntwo\n');
    diffChanged(FOLDER, 'a.ts');
    await diffRead('a.ts', { modifiedContent: 'caf\uFFFD', isOtherEncoding: true });
    expect(h.held('a.ts').text?.text).toBe('one\ntwo\n');
    expect(isBehind('a.ts')).toBe(true);

    save();

    expect(writes()).toMatchObject([{ path: 'a.ts', content: 'one\ntwo\n' }]);
  });

  it('makes no file of a terminal, nor of one that was deleted', async () => {
    await h.openTerminal('Terminal-1');
    expect(h.inFront()).toBe('zsh');
    save();
    h.send({ type: 'OPEN_FILE_TAB', file: { path: 'a.ts', status: 'deleted', staged: false } });
    expect(h.tab('a.ts').kind).toBe('deleted');
    save();

    expect(writes()).toEqual([]);
  });

  it('writes what was typed over a file that is text no longer, which is asked about as any other change on disk', async () => {
    await h.open('/work/a.ts', 'one\n');
    h.type('/work/a.ts', 'one\ntwo\n');
    await h.changedOnDisk('/work/a.ts');
    await h.landed('/work/a.ts', '', 'binary');
    expect(h.held('/work/a.ts').text?.text).toBe('one\ntwo\n');
    expect(isBehind('/work/a.ts')).toBe(true);

    save();

    expect(writes()).toMatchObject([{ path: '/work/a.ts', content: 'one\ntwo\n' }]);
  });
});

describe('opening a file that is open already', () => {
  it('goes to its tab and keeps what was typed into it', async () => {
    await h.open('/work/a.ts');
    h.type('/work/a.ts', 'typed, not saved\n');
    await h.open('/work/b.ts');

    h.click('/work/a.ts');
    await h.landed('/work/a.ts', 'on disk\n');

    expect(h.held('/work/a.ts').text).toMatchObject({ text: 'typed, not saved\n', base: 'on disk\n' });
    expect(isUnsaved('/work/a.ts')).toBe(true);
    expect(h.inFront()).toBe('a.ts');
    expect(h.names()).toEqual(['a.ts', 'b.ts']);
  });

  it('leaves the line a search hit asked for to be shown in it', async () => {
    await h.open('/work/a.ts');
    h.type('/work/a.ts', 'typed, not saved\n');

    h.click('/work/a.ts', { at: { line: 3, column: 1 } });
    await h.landed('/work/a.ts', 'on disk\n');

    expect(h.held('/work/a.ts')).toMatchObject({ goTo: { line: 3 }, text: { text: 'typed, not saved\n' } });
  });

  it('takes what is on disk when nothing was typed into it', async () => {
    await h.open('/work/a.ts', 'one\n');

    h.click('/work/a.ts');
    await h.landed('/work/a.ts', 'two\n');

    expect(h.held('/work/a.ts').text).toMatchObject({ text: 'two\n', base: 'two\n' });
    expect(isUnsaved('/work/a.ts')).toBe(false);
  });

  it('keeps the tab of an edited file that is gone from disk, and says it could not be read', async () => {
    await h.open('/work/a.ts');
    h.type('/work/a.ts', 'typed, not saved\n');

    h.click('/work/a.ts');
    await h.latestOf('readFile', '/work/a.ts').refuse('File not found', gone);

    expect(h.held('/work/a.ts')).toMatchObject({ text: { text: 'typed, not saved\n' }, failure: 'File not found' });
  });

  it('takes the version on disk when that is what was asked for', async () => {
    await h.open('/work/a.ts', 'one\n');
    h.type('/work/a.ts', 'typed, not saved\n');
    await h.changedOnDisk('/work/a.ts');
    await h.landed('/work/a.ts', 'two\n');
    expect(isBehind('/work/a.ts')).toBe(true);

    h.send({ type: 'TAKE_FROM_DISK', id: h.tab('/work/a.ts').id });

    expect(h.held('/work/a.ts').text).toMatchObject({ text: 'two\n', base: 'two\n' });
    expect(h.tab('/work/a.ts')).toMatchObject({ isUnsaved: false, isBehind: false });
  });

  it('stays in the editor its text was typed in, unless the other one is asked for', async () => {
    h.click('/work/a.md', { editorMode: 'richText' });
    await h.landed('/work/a.md', '# One\n');
    h.type('/work/a.md', '# Typed\n');

    h.click('/work/a.md');
    expect(h.tab('/work/a.md')).toMatchObject({ isRichText: true });
    h.click('/work/a.md', { editorMode: 'plainText' });
    expect(h.tab('/work/a.md')).toMatchObject({ isRichText: false });
  });
});

describe('two files opened one after the other', () => {
  it('stays on the one opened last when the first is slow to arrive', async () => {
    h.send({ type: 'FEATURE_SETTINGS_UPDATED', settings: { enablePreview: false } as never });
    h.click('/work/slow.ts');
    h.click('/work/quick.ts');
    await h.landed('/work/quick.ts', 'quick\n');

    await h.landed('/work/slow.ts', 'slow\n');

    expect(h.inFront()).toBe('quick.ts');
    expect(h.names(), 'the first is open all the same').toEqual(['slow.ts', 'quick.ts']);
    expect(h.held('/work/slow.ts').text?.text).toBe('slow\n');
  });

  it('does not have the slow one keep the preview, nor be waited for without a tab', async () => {
    h.click(`${FOLDER}/slow.ts`);
    h.click(`${FOLDER}/quick.ts`);
    await h.landed(`${FOLDER}/quick.ts`, 'quick\n');

    expect(h.latestOf('readFile', `${FOLDER}/slow.ts`).stopped).toBe(true);
    await h.landed(`${FOLDER}/slow.ts`, 'slow\n');

    expect(h.names()).toEqual(['quick.ts']);
    expect(h.watched()).toEqual([`${FOLDER}/quick.ts`]);
    expect(h.revealed()).toBe(`${FOLDER}/quick.ts`);
  });
});

describe('a file that can’t be read', () => {
  it('says why in its tab, and is read when it is tried again', async () => {
    h.click('/work/locked.ts');
    await h.latestOf('readFile', '/work/locked.ts').refuse('Permission denied', locked);

    expect(h.inFront()).toBe('locked.ts');
    expect(h.held('/work/locked.ts')).toMatchObject({ kind: undefined, failure: 'Permission denied' });

    h.click('/work/locked.ts');
    await h.landed('/work/locked.ts', 'one\n');
    expect(h.held('/work/locked.ts')).toMatchObject({ failure: undefined, text: { text: 'one\n' } });
  });

  it('is read again once it is written, where it could be read before', async () => {
    await h.open('/work/a.ts', 'one\n');
    await h.changedOnDisk('/work/a.ts');
    await h.latestOf('readFile', '/work/a.ts').refuse('File not found', gone);
    expect(h.held('/work/a.ts')).toMatchObject({ failure: 'File not found', text: { text: 'one\n' } });

    await h.changedOnDisk('/work/a.ts');
    await h.landed('/work/a.ts', 'two\n');
    expect(h.held('/work/a.ts')).toMatchObject({ failure: undefined, text: { text: 'two\n' } });
  });
});

describe('a file that changed on disk', () => {
  it('is read again where its tab is, leaving the one in front in front', async () => {
    await h.open(`${FOLDER}/a.ts`, 'one\n');
    await h.open(`${FOLDER}/b.ts`);

    await h.changedOnDisk(`${FOLDER}/a.ts`);
    await h.landed(`${FOLDER}/a.ts`, 'two\n');

    expect(h.held(`${FOLDER}/a.ts`).text).toMatchObject({ text: 'two\n', base: 'two\n' });
    expect(h.tab(`${FOLDER}/a.ts`)).not.toMatchObject({ isUnsaved: true });
    expect(h.inFront()).toBe('b.ts');
    expect(h.revealed()).toBe(`${FOLDER}/b.ts`);
  });

  it('opens nothing when its tab was closed while it was read', async () => {
    await h.open('/work/a.ts', 'one\n');
    await h.changedOnDisk('/work/a.ts');
    h.close('/work/a.ts');

    await h.landed('/work/a.ts', 'two\n');

    expect(h.names()).toEqual([]);
  });

  it('keeps what was typed into it, and says the file changed under that', async () => {
    await h.open('/work/a.ts', 'one\n');
    h.type('/work/a.ts', 'typed, not saved\n');

    await h.changedOnDisk('/work/a.ts');
    await h.landed('/work/a.ts', 'two\n');

    expect(h.held('/work/a.ts').text?.text).toBe('typed, not saved\n');
    expect(h.tab('/work/a.ts')).toMatchObject({ isUnsaved: true, isBehind: true });
  });

  it('has not changed under what was typed when the change is what this window saved', async () => {
    await h.open('/work/a.ts', 'one\n');
    h.type('/work/a.ts', 'saved\n');
    save();
    h.type('/work/a.ts', 'saved\nand more\n');
    await h.changedOnDisk('/work/a.ts');
    await h.landed('/work/a.ts', 'saved\n');
    await h.latestAsk('writeFile').answer(undefined);
    await h.landed('/work/a.ts', 'saved\n');

    expect(h.held('/work/a.ts').text?.text).toBe('saved\nand more\n');
    expect(isUnsaved('/work/a.ts')).toBe(true);
    expect(isBehind('/work/a.ts')).toBe(false);
  });
});

describe('typing while a save is on its way', () => {
  it('leaves the file edited, against the text that was written', async () => {
    await h.open('/work/a.ts', 'one\n');
    h.type('/work/a.ts', 'two\n');
    save();
    h.type('/work/a.ts', 'two\nthree\n');

    await h.latestAsk('writeFile').answer(undefined);

    expect(h.held('/work/a.ts').text).toMatchObject({ text: 'two\nthree\n', base: 'two\n' });
    expect(isUnsaved('/work/a.ts')).toBe(true);
  });

  it('writes one save after the other, so that the last is what the disk ends with', async () => {
    await h.open('/work/a.ts', 'one\n');
    h.type('/work/a.ts', 'two\n');
    save();
    h.type('/work/a.ts', 'three\n');
    save();
    expect(writes().map(({ content }) => content)).toEqual(['two\n']);

    await h.latestAsk('writeFile').answer(undefined);
    expect(writes().map(({ content }) => content)).toEqual(['two\n', 'three\n']);
    await h.latestAsk('writeFile').answer(undefined);
    expect(isUnsaved('/work/a.ts')).toBe(false);
  });

  it('leaves an action and a prompt edited, too', async () => {
    await showAction();
    h.type('Action-1', 'two');
    save();
    h.type('Action-1', 'three');
    expect(h.latestAsk('saveScript').event).toMatchObject({ of: 'action', id: 'Action-1', code: 'two' });
    await h.latestAsk('saveScript').answer(undefined);
    expect(h.held('Action-1').text?.text).toBe('three');
    expect(isUnsaved('Action-1')).toBe(true);

    await showPrompt();
    h.type('Prompt-1', 'two');
    save();
    h.type('Prompt-1', 'three');
    expect(h.latestAsk('saveScript').event).toMatchObject({ of: 'prompt', id: 'Prompt-1', code: 'two' });
    await h.latestAsk('saveScript').answer(undefined);
    expect(isUnsaved('Prompt-1')).toBe(true);
  });

  it('keeps the tab and its text when the save fails, and says why', async () => {
    await h.open('/work/a.ts', 'one\n');
    h.type('/work/a.ts', 'two\n');
    save();

    await h.latestAsk('writeFile').refuse('File not found', gone);

    expect(h.held('/work/a.ts').text?.text).toBe('two\n');
    expect(isUnsaved('/work/a.ts')).toBe(true);
    expect(prompts.notices).toMatchObject([{ kind: 'error', title: 'Could not save a.ts', text: 'File not found' }]);
  });
});

describe('closing an edited tab', () => {
  const edited = async (path: string) => {
    await h.open(path);
    h.type(path, 'typed, not saved\n');
  };
  const asked = () => h.data().closing;

  it("asks first, by its own close and by the active tab's", async () => {
    await edited('/work/a.ts');

    for (const close of [() => h.close('/work/a.ts'), () => h.send({ type: 'CLOSE_ACTIVE_TAB' })]) {
      close();
      expect(asked()).toMatchObject({ ids: [h.tab('/work/a.ts').id], saving: [] });
      h.send({ type: 'CANCEL_CLOSING' });
      expect(asked()).toBeNull();
      expect(h.held('/work/a.ts').text?.text).toBe('typed, not saved\n');
    }
  });

  it('closes one with nothing typed into it without asking', async () => {
    await h.open('/work/a.ts');
    h.close('/work/a.ts');
    expect(asked()).toBeNull();
    expect(h.names()).toEqual([]);
  });

  it('drops the text when that is the answer', async () => {
    await edited('/work/a.ts');
    h.close('/work/a.ts');

    h.send({ type: 'DISCARD_CLOSING' });

    expect(asked()).toBeNull();
    expect(h.names()).toEqual([]);
    expect(writes()).toEqual([]);
    expect(h.watched()).toEqual([]);
  });

  it('closes once what was typed is saved, and not before', async () => {
    await edited('/work/a.ts');
    h.close('/work/a.ts');

    h.send({ type: 'SAVE_CLOSING' });
    expect(writes()).toMatchObject([{ path: '/work/a.ts', content: 'typed, not saved\n' }]);
    expect(h.names()).toEqual(['a.ts']);

    await h.latestAsk('writeFile').answer(undefined);
    expect(h.names()).toEqual([]);
    expect(asked()).toBeNull();
  });

  it('closes once a save that was under way already is done', async () => {
    await edited('/work/a.ts');
    save();
    h.close('/work/a.ts');
    expect(asked()).toMatchObject({ saving: [] });

    await h.latestAsk('writeFile').answer(undefined);

    expect(h.names()).toEqual([]);
    expect(asked()).toBeNull();
  });

  it('asks again about what was typed while it was being saved', async () => {
    await edited('/work/a.ts');
    h.close('/work/a.ts');
    h.send({ type: 'SAVE_CLOSING' });
    h.type('/work/a.ts', 'and more\n');

    await h.latestAsk('writeFile').answer(undefined);

    expect(h.names()).toEqual(['a.ts']);
    expect(asked()).toMatchObject({ ids: [h.tab('/work/a.ts').id], saving: [] });
  });

  it('stays open, still asking and saying why, when the save fails', async () => {
    await edited('/work/a.ts');
    h.close('/work/a.ts');
    h.send({ type: 'SAVE_CLOSING' });

    await h.latestAsk('writeFile').refuse('Permission denied', locked);

    expect(h.held('/work/a.ts').text?.text).toBe('typed, not saved\n');
    expect(asked()).toMatchObject({ saving: [], failure: 'Could not save a.ts: Permission denied' });
  });

  it('asks about an edited action, and closes it once it is saved', async () => {
    await showAction();
    h.type('Action-1', 'two');
    h.close('Action-1');
    expect(asked()).toMatchObject({ ids: ['Action-1'] });

    h.send({ type: 'SAVE_CLOSING' });
    await h.latestAsk('saveScript').answer(undefined);

    expect(h.names()).toEqual([]);
  });

  it('asks about every edited tab of a group being closed, and closes them once all are saved', async () => {
    for (const path of ['/work/a.ts', '/work/b.ts']) await edited(path);
    await h.open('/work/c.ts');
    await h.open('/work/other.ts');

    h.close('/work/a.ts', '/work/b.ts', '/work/c.ts');
    expect(asked()).toMatchObject({ saving: [] });
    expect(h.names()).toHaveLength(4);

    h.send({ type: 'SAVE_CLOSING' });
    const [first, second] = h.asksOf('writeFile');
    expect(writes().map(({ path }) => path)).toEqual(['/work/a.ts', '/work/b.ts']);
    await first.answer(undefined);
    expect(h.names()).toHaveLength(4);
    await second.answer(undefined);

    expect(h.names()).toEqual(['other.ts']);
    expect(asked()).toBeNull();
  });

  it('drops what was typed with the tab, which is opened again as its file is', async () => {
    await edited('/work/a.ts');
    h.close('/work/a.ts');
    h.send({ type: 'DISCARD_CLOSING' });

    h.send({ type: 'REOPEN_TAB' });
    await h.landed('/work/a.ts', 'on disk\n');

    expect(h.inFront()).toBe('a.ts');
    expect(h.held('/work/a.ts').text?.text).toBe('on disk\n');
    expect(isUnsaved('/work/a.ts')).toBe(false);
  });
});

describe('an open file whose place on disk changed', () => {
  const pathSaved = () => {
    save();
    return h.latestAsk('writeFile').event.path;
  };
  const paths = () => h.data().tabs.tabs.map((tab) => 'path' in tab && tab.path);
  const move = async (from: string, into: string, to: string) => {
    h.tell('explorer', { type: 'explorer.MOVE_ITEMS', sourcePaths: [from], targetDir: into });
    await h.latestAsk('moveFiles').answer([{ from, to }]);
  };

  it('is saved where it was moved to', async () => {
    await h.open('/work/a.ts');
    h.type('/work/a.ts', 'typed, not saved\n');

    await move('/work/a.ts', '/work/into', '/work/into/a.ts');

    expect(paths()).toEqual(['/work/into/a.ts']);
    expect(h.held('/work/into/a.ts').text?.text).toBe('typed, not saved\n');
    expect(h.tab('/work/into/a.ts').id).toBe(h.data().tabs.active);
    expect(pathSaved()).toBe('/work/into/a.ts');
  });

  it('follows a folder it is in, however deep, when that is renamed or moved', async () => {
    await h.open('/work/old/deep/a.ts');
    await h.open('/work/older/b.ts');

    h.tell('explorer', { type: 'explorer.RENAME_FILE', oldPath: '/work/old', newPath: '/work/new' });
    await h.latestAsk('renameFile').answer(undefined);
    expect(paths(), 'and a folder whose name only begins the same is another folder').toEqual(['/work/new/deep/a.ts', '/work/older/b.ts']);

    await move('/work/new', '/work/into', '/work/into/new');
    expect(paths()).toEqual(['/work/into/new/deep/a.ts', '/work/older/b.ts']);
  });

  it('is waited for where it is now, and no longer where it was', async () => {
    await h.open('/work/a.ts', 'one\n');

    h.tell('explorer', { type: 'explorer.RENAME_FILE', oldPath: '/work/a.ts', newPath: '/work/b.ts' });
    await h.latestAsk('renameFile').answer(undefined);
    await h.landed('/work/b.ts', 'one\n');

    expect(h.watched()).toEqual(['/work/b.ts']);
    expect(paths()).toEqual(['/work/b.ts']);
  });

  it('is closed with the folder it was in when that is deleted, and can’t be opened again', async () => {
    await h.open('/work/old/deep/a.ts');
    await h.open('/work/old/b.ts');
    await h.open('/work/older/b.ts');
    h.close('/work/old/b.ts');

    h.tell('explorer', { type: 'explorer.DELETE_FILE', path: '/work/old' });
    await h.latestAsk('deleteFile').answer(undefined);

    expect(paths()).toEqual(['/work/older/b.ts']);
    expect(h.watched()).toEqual(['/work/older/b.ts']);
    expect(h.data().tabs.closed).toEqual([]);
  });
});

describe('a file git names, with a folder inside its checkout open', () => {
  const PATH = 'packages/app/a.ts';
  const open = () => openDiff(PATH, { originalContent: 'in the index\n', modifiedContent: 'one\n' });

  it('is saved from its diff as git names it, over the folder the diff was opened in', async () => {
    await open();
    h.type(PATH, 'two\n');
    h.tell('explorer', { type: 'explorer.SET_BASE_DIRECTORY', path: '/elsewhere' });

    save();

    expect(h.latestAsk('writeFile').event).toMatchObject({ path: PATH, content: 'two\n', checkoutOf: FOLDER });
    h.type(PATH, 'two\nthree\n');
    await h.latestAsk('writeFile').answer(undefined);
    expect(h.held(PATH).text).toMatchObject({ text: 'two\nthree\n', base: 'two\n' });
    expect(isUnsaved(PATH)).toBe(true);
  });

  it('is opened as git names it, from the commit panel and from a pull request', async () => {
    h.send({ type: 'OPEN_FILE_TAB', file: { path: PATH, status: 'modified', staged: false } });
    expect(h.latestOf('resolvePath', PATH).event).toMatchObject({ checkoutOf: FOLDER });
    await h.latestOf('resolvePath', PATH).answer('/work/packages/app/a.ts');
    await h.landed('/work/packages/app/a.ts', 'one\n');
    expect(h.held('/work/packages/app/a.ts').text?.text).toBe('one\n');

    h.send({ type: 'PR_OPEN_FILE', path: 'packages/app/b.ts', checkoutOf: FOLDER });
    expect(h.latestOf('resolvePath', 'packages/app/b.ts').event).toMatchObject({ checkoutOf: FOLDER });
  });

  it('keeps what was typed into its diff when the diff is opened again', async () => {
    await open();
    h.type(PATH, 'typed, not saved\n');

    await open();

    expect(h.held(PATH).text?.text).toBe('typed, not saved\n');
    expect(h.tab(PATH)).toMatchObject({ isUnsaved: true, isBehind: false });
  });

  it('takes the file as it is now into its diff when that is what was asked for', async () => {
    await open();
    h.type(PATH, 'typed, not saved\n');
    diffChanged(FOLDER, PATH);
    await diffRead(PATH, { modifiedContent: 'two\n' });
    expect(isBehind(PATH)).toBe(true);

    h.send({ type: 'TAKE_FROM_DISK', id: h.tab(PATH).id });

    expect(h.held(PATH).text).toMatchObject({ text: 'two\n', base: 'two\n' });
    expect(h.tab(PATH)).toMatchObject({ isUnsaved: false, isBehind: false });
    expect(h.asksOf('readFile')).toEqual([]);
  });

  it("is not read again for a file of that name in another folder's repository", async () => {
    await open();
    h.type(PATH, 'typed, not saved\n');
    h.tell('explorer', { type: 'explorer.SET_BASE_DIRECTORY', path: '/elsewhere' });

    diffChanged('/elsewhere', PATH);

    expect(h.asksOf('readDiff')).toHaveLength(1);
    expect(h.held(PATH)).toMatchObject({ text: { text: 'typed, not saved\n' }, diff: { modifiedContent: 'one\n' } });
  });
});

describe('an open change', () => {
  it('shows the file as it is now, where the tab is', async () => {
    await openDiff('a.ts', { modifiedContent: 'first edit\n' });
    h.send({ type: 'KEEP_TAB', id: h.tab('a.ts').id });
    await h.open('/src/other.ts');

    diffChanged(FOLDER, 'a.ts');
    await diffRead('a.ts', { originalContent: 'staged since\n', modifiedContent: 'second edit\n' });

    expect(h.held('a.ts')).toMatchObject({ text: { text: 'second edit\n' }, diff: { originalContent: 'staged since\n' } });
    expect(isUnsaved('a.ts')).toBe(false);
    expect(h.inFront(), 'and the tab being looked at stays the one in front').toBe('other.ts');
  });

  it('is read again for its file and for a folder that is in, and for no other', async () => {
    await openDiff('src/a.ts', { modifiedContent: 'one\n' });
    const reads = () => h.asksOf('readDiff').length;

    diffChanged(FOLDER, 'src/b.ts', 'src/a');
    expect(reads()).toBe(1);
    diffChanged(FOLDER, 'src/');
    expect(reads()).toBe(2);
  });

  it('has nothing to settle when the index alone moved under what was typed', async () => {
    await openDiff('a.ts', { modifiedContent: 'first edit\n' });
    h.type('a.ts', 'typed, not saved\n');

    diffChanged(FOLDER, 'a.ts');
    await diffRead('a.ts', { originalContent: 'staged since\n', modifiedContent: 'first edit\n' });

    expect(h.held('a.ts')).toMatchObject({ text: { text: 'typed, not saved\n' }, diff: { originalContent: 'staged since\n' } });
    expect(h.tab('a.ts')).toMatchObject({ isUnsaved: true, isBehind: false });
  });

  it('is opened in no tab once it was closed', async () => {
    await openDiff('a.ts', { modifiedContent: 'first edit\n' });
    diffChanged(FOLDER, 'a.ts');
    h.close('a.ts');

    await diffRead('a.ts', { modifiedContent: 'second edit\n' });

    expect(h.names()).toEqual([]);
  });

  it('of what is staged and of what is not is a tab each', async () => {
    await openDiff('a.ts', { modifiedContent: 'one\n' });
    h.send({ type: 'KEEP_TAB', id: h.tab('a.ts').id });
    h.send({ type: 'OPEN_DIFF', folder: FOLDER, path: 'a.ts', isStaged: true });

    expect(h.names()).toEqual(['a.ts (unstaged)', 'a.ts (staged)']);
    expect(h.latestAsk('readDiff').event).toMatchObject({ path: 'a.ts', staged: true });
  });

  it('says in its tab why it could not be read, and in Source Control, which knows what can be done about it', async () => {
    h.send({ type: 'OPEN_DIFF', folder: FOLDER, path: 'a.ts', isStaged: false });
    await h.latestAsk('readDiff').refuse('not a diff anyone can read', { kind: 'git' });

    expect(h.held('a.ts').failure).toBe('not a diff anyone can read');
    expect(h.child('commit')).toMatchObject({ data: { gitError: 'not a diff anyone can read' } });
  });

  it('has a piece of it staged, and is without that piece until it is read again', async () => {
    await openDiff('a.ts', { modifiedContent: 'one\n' });
    const { id } = h.tab('a.ts');
    const change = () => h.child('diff', id) as { data: { applied: string[] }; pending: { hunk: boolean } };

    h.tell('diff', { type: 'APPLY_HUNK', hunk: 'a piece' }, id);
    expect(h.latestAsk('applyHunk').event).toMatchObject({ directory: FOLDER, path: 'a.ts', staged: false, hunk: 'a piece' });
    expect(change().pending.hunk).toBe(true);
    await h.latestAsk('applyHunk').answer(undefined);
    expect(change()).toMatchObject({ pending: { hunk: false }, data: { applied: ['a piece'] } });

    diffChanged(FOLDER, 'a.ts');
    await diffRead('a.ts', { modifiedContent: 'one\n' });
    expect(change().data.applied).toEqual([]);
  });

  it('says why git would not take a piece, in Source Control and in a notice where that is not shown', async () => {
    const CHANGED = 'The file has changed since this change was read.';
    await openDiff('a.ts', { modifiedContent: 'one\n' });
    const refused = async () => {
      h.tell('diff', { type: 'APPLY_HUNK', hunk: 'a piece' }, h.tab('a.ts').id);
      await h.latestAsk('applyHunk').refuse(CHANGED, { kind: 'git' });
      expect(h.child('commit')).toMatchObject({ data: { gitError: CHANGED } });
    };
    h.send({ type: 'SELECT_PANEL', panel: 'commit' });
    await refused();
    expect(prompts.notices).toEqual([]);

    h.send({ type: 'SELECT_PANEL', panel: 'explorer' });
    await refused();
    expect(prompts.notices).toMatchObject([{ title: 'Could not stage a change of a.ts', text: CHANGED }]);
  });

  it('that both sides of a merge made has one side taken in its own folder', async () => {
    await openDiff('a.ts', { modifiedContent: '<<<<<<< ours\n' });
    h.tell('explorer', { type: 'explorer.SET_BASE_DIRECTORY', path: '/elsewhere' });

    h.tell('diff', { type: 'RESOLVE', strategy: 'ours' }, h.tab('a.ts').id);

    expect(h.latestAsk('resolveConflict').event).toMatchObject({ directory: FOLDER, path: 'a.ts', strategy: 'ours' });
  });
});

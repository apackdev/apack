// The files open in the code surface against what happens to them: opened again, saved while more is typed, changed or
// moved on disk, and closed with text nobody saved. The surface's children are the real ones, so what a case answers is
// what the code system is asked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpenFile } from '#features/code/fe/contract.ts';
import { startMachine } from './_support/asks.ts';

vi.mock('#features/code/fe/utils/terminal-pool.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#features/code/fe/utils/terminal-pool.ts')>()),
  terminalPool: { dispose: vi.fn(), syncProcesses: vi.fn(), disposeAll: vi.fn(), setCopyOnSelect: vi.fn(), setViewSettings: vi.fn() },
}));
vi.mock('#features/code/fe/utils/terminal-events.ts', () => ({
  terminalEventBus: { emit: vi.fn(), clearOutput: vi.fn(), prunePersistedOutputs: vi.fn() },
}));

const { default: codeState, isEditableDiff } = await import('#features/code/fe/state.ts');

const FOLDER = '/work/packages/app';

const started = () => startMachine(codeState, { id: 'default-setup/code' });

let h: ReturnType<typeof started>;
beforeEach(async () => {
  localStorage.clear();
  h = started();
  h.send({ type: 'SURFACE_STARTED', ownsAppLayout: true });
  await h.latestAsk('GET_CODE_START').answer({ baseDirectory: FOLDER });
});
afterEach(() => h.stop());

const data = () => h.read().data;
const paths = () => data().openFiles.map((file) => file.path);
const tab = (path: string) => {
  const open = data().openFiles.find((file) => file.path === path);
  if (!open) throw new Error(`${path} is not open; open are ${paths().join(', ')}`);
  return open as OpenFile;
};
const explorer = (event: { type: string; [field: string]: unknown }) => h.sys.send(h.childHandle('explorer') as never, event as never);
const type = (path: string, content: string) => h.send({ type: 'UPDATE_TAB_CONTENT', path, content });
const click = (path: string, more: object = {}) => explorer({ type: 'explorer.OPEN_FILE', path, ...more });
const readOf = (path: string) => {
  const asked = h
    .asksOf('explorer.READ_FILE')
    .filter(({ event }) => event.path === path)
    .at(-1);
  if (!asked) throw new Error(`${path} was not read`);
  return asked;
};
const landed = (path: string, content: string) => readOf(path).answer({ path, content, encoding: 'utf-8', size: content.length });
/** Opens a file as a click in the tree does, and has it stay */
async function open(path: string, content = 'on disk\n') {
  click(path);
  await landed(path, content);
  h.send({ type: 'PROMOTE_PREVIEW_TAB', path });
}
const changedOnDisk = (path: string) =>
  h.send({ type: 'explorer.FILE_CHANGED_EXTERNALLY', data: { path, changeType: 'change', modifiedAt: new Date(0) } });
const showAction = () =>
  h.send({
    type: 'CODE_ACTIONS_SHOW_TAB',
    tab: { path: 'action:Action-1', content: 'one', modified: false, isAction: true, actionEntity: { id: 'Action-1', label: 'Greet' } },
  } as never);
const showPrompt = () =>
  h.send({
    type: 'CODE_PROMPTS_SHOW_TAB',
    tab: { path: 'prompt:Prompt-1', content: 'one', modified: false, isPrompt: true, promptEntity: { id: 'Prompt-1', label: 'Ask' } },
  } as never);

it('counts the first thing typed into a file as a change, however it is edited, and the first after a save', async () => {
  for (const editorMode of ['richText', 'plainText']) {
    const path = `/work/${editorMode}.md`;
    click(path, { editorMode });
    await landed(path, '# One\n');

    type(path, '# One typed');
    expect(tab(path)).toMatchObject({ content: '# One typed', originalContent: '# One\n', modified: true });

    h.send({ type: 'SAVE_TAB', path });
    await h.latestAsk('explorer.WRITE_FILE').answer({ path });
    changedOnDisk(path);
    await landed(path, '# One typed');
    type(path, '# One typed again');
    expect(tab(path)).toMatchObject({ content: '# One typed again', originalContent: '# One typed', modified: true });
  }
});

describe('saving a tab that does not hold the text of a file', () => {
  const IMAGE = 'data:image/png;base64,AA==';
  const save = () => h.send({ type: 'SAVE_ACTIVE_FILE' });

  it.each([
    { of: 'an image', file: { path: '/work/logo.png', content: IMAGE, encoding: 'base64', size: 1 } },
    {
      of: 'an image of a rarer kind',
      file: { path: '/work/scan.bmp', content: 'data:image/bmp;base64,AA==', encoding: 'base64', size: 1 },
    },
    { of: 'a video', file: { path: '/work/film.mp4', content: '', encoding: 'utf-8', size: 1, isVideo: true } },
    { of: 'another binary file', file: { path: '/work/program', content: '', encoding: 'utf-8', size: 1, isBinary: true } },
    { of: 'a binary file named as Markdown', file: { path: '/work/odd.md', content: '', encoding: 'utf-8', size: 1, isBinary: true } },
    {
      of: 'a file that is not UTF-8',
      file: { path: '/work/old.md', content: 'caf\uFFFD', encoding: 'utf-8', size: 4, isOtherEncoding: true },
    },
  ])('writes nothing over $of, and takes no typing into it', async ({ file }) => {
    click(file.path, { editorMode: 'richText' });
    await readOf(file.path).answer(file);
    expect(data().activeFilePath).toBe(file.path);

    save();

    expect(h.asksOf('explorer.WRITE_FILE')).toEqual([]);
    expect(tab(file.path)).toMatchObject({ isRichText: false });
  });

  it('writes nothing over a file that is not UTF-8 any more, nor lets it be typed into as rich text', async () => {
    await open('/work/a.md', '# One\n');
    h.send({ type: 'FEATURE_SETTINGS_UPDATED', settings: { mdEditorDefault: true } } as never);
    click('/work/a.md');
    await landed('/work/a.md', '# One\n');
    expect(tab('/work/a.md')).toMatchObject({ isRichText: true });

    changedOnDisk('/work/a.md');
    await readOf('/work/a.md').answer({ path: '/work/a.md', content: 'caf\uFFFD', encoding: 'utf-8', size: 4, isOtherEncoding: true });
    save();

    expect(tab('/work/a.md')).toMatchObject({ content: 'caf\uFFFD', isOtherEncoding: true, isRichText: false });
    expect(h.asksOf('explorer.WRITE_FILE')).toEqual([]);
  });

  it('writes nothing over a file that was text and has been given the name of an image', async () => {
    await open('/work/logo.txt', 'text\n');
    explorer({ type: 'explorer.RENAME_FILE', oldPath: '/work/logo.txt', newPath: '/work/logo.png' });
    await h.latestAsk('explorer.RENAME_FILE').answer({ oldPath: '/work/logo.txt', newPath: '/work/logo.png' });
    await readOf('/work/logo.png').answer({ path: '/work/logo.png', content: IMAGE, encoding: 'base64', size: 1 });
    expect(data().activeFilePath).toBe('/work/logo.png');

    save();

    expect(h.asksOf('explorer.WRITE_FILE')).toEqual([]);
  });

  it.each([
    { of: 'an image', diff: { path: 'logo.png', modifiedContent: IMAGE, isImage: true } },
    { of: 'another binary file', diff: { path: 'program', modifiedContent: 'a\0\uFFFD' } },
    { of: 'a file that is not UTF-8', diff: { path: 'old.txt', modifiedContent: 'caf\uFFFD', isOtherEncoding: true } },
  ])('writes nothing over $of from the change of it that is not staged, which is only read', ({ diff }) => {
    h.send({ type: 'OPEN_DIFF_TAB', diff: { staged: false, originalContent: '', ...diff } });
    const path = `diff:${diff.path}:unstaged`;
    expect(data().activeFilePath).toBe(path);

    save();

    expect(h.asksOf('explorer.WRITE_FILE')).toEqual([]);
    expect(isEditableDiff(tab(path))).toBe(false);
  });

  it('writes what was typed into the change of a file that is not UTF-8 since, which is asked about as any change on disk', () => {
    const diff = { path: 'a.ts', staged: false, originalContent: '', modifiedContent: 'one\n' };
    h.send({ type: 'OPEN_DIFF_TAB', diff });
    type('diff:a.ts:unstaged', 'one\ntwo\n');
    h.send({ type: 'REFRESH_DIFF_TAB', diff: { ...diff, modifiedContent: 'caf\uFFFD', isOtherEncoding: true } });
    expect(tab('diff:a.ts:unstaged')).toMatchObject({ content: 'one\ntwo\n', pendingSaveConflict: true });

    save();

    expect(h.asksOf('explorer.WRITE_FILE').map(({ event }) => event)).toMatchObject([{ path: 'a.ts', content: 'one\ntwo\n' }]);
  });

  it('makes no file of a terminal, nor of one that was deleted', async () => {
    h.send({ type: 'TERMINAL_OPEN_TAB_REQUEST', terminalInfo: { id: 'Terminal-1', title: 'app', cwd: FOLDER } } as never);
    expect(data().activeFilePath).toBe('terminal:Terminal-1');
    save();
    h.send({ type: 'OPEN_FILE_TAB', file: { path: 'a.ts', status: 'deleted', staged: false } });
    expect(data().activeFilePath).toBe('deleted:a.ts');
    save();

    expect(h.asksOf('explorer.WRITE_FILE')).toEqual([]);
  });

  it('writes what was typed over a file that is text no longer, which is asked about as any other change on disk', async () => {
    await open('/work/a.ts', 'one\n');
    type('/work/a.ts', 'one\ntwo\n');
    changedOnDisk('/work/a.ts');
    await readOf('/work/a.ts').answer({ path: '/work/a.ts', content: '', encoding: 'utf-8', size: 1, isBinary: true });
    expect(tab('/work/a.ts')).toMatchObject({ content: 'one\ntwo\n', pendingSaveConflict: true });

    save();

    expect(h.asksOf('explorer.WRITE_FILE').map(({ event }) => event)).toMatchObject([{ path: '/work/a.ts', content: 'one\ntwo\n' }]);
  });
});

describe('opening a file that is open already', () => {
  it('goes to its tab and keeps what was typed into it', async () => {
    await open('/work/a.ts');
    type('/work/a.ts', 'typed, not saved\n');
    await open('/work/b.ts');

    click('/work/a.ts');
    await landed('/work/a.ts', 'on disk\n');

    expect(tab('/work/a.ts')).toMatchObject({ content: 'typed, not saved\n', originalContent: 'on disk\n', modified: true });
    expect(data().activeFilePath).toBe('/work/a.ts');
  });

  it('leaves the line a search hit asked for to be shown in it', async () => {
    await open('/work/a.ts');
    type('/work/a.ts', 'typed, not saved\n');

    click('/work/a.ts');
    h.send({ type: 'REVEAL_LINE', filePath: '/work/a.ts', line: 3, column: 1 });
    await landed('/work/a.ts', 'on disk\n');

    expect(data().pendingRevealLine).toMatchObject({ filePath: '/work/a.ts', line: 3 });
    expect(tab('/work/a.ts').content).toBe('typed, not saved\n');
  });

  it('takes what is on disk when nothing was typed into it', async () => {
    await open('/work/a.ts', 'one\n');

    click('/work/a.ts');
    await landed('/work/a.ts', 'two\n');

    expect(tab('/work/a.ts')).toMatchObject({ content: 'two\n', originalContent: 'two\n', modified: false });
  });

  it('keeps the tab of an edited file that is gone from disk, and says it could not be read', async () => {
    await open('/work/a.ts');
    type('/work/a.ts', 'typed, not saved\n');

    click('/work/a.ts');
    await readOf('/work/a.ts').refuse('File not found', { kind: 'file', code: 'NOT_FOUND', path: '/work/a.ts' });

    expect(tab('/work/a.ts').content).toBe('typed, not saved\n');
    expect(data().error).toBe('File not found');
  });

  it('takes the version on disk when that is what was asked for', async () => {
    await open('/work/a.ts', 'one\n');
    type('/work/a.ts', 'typed, not saved\n');
    changedOnDisk('/work/a.ts');
    await landed('/work/a.ts', 'two\n');
    expect(tab('/work/a.ts').pendingSaveConflict).toBe(true);

    h.send({ type: 'LOAD_EXTERNAL_CHANGES' });
    await landed('/work/a.ts', 'two\n');

    expect(tab('/work/a.ts')).toMatchObject({ content: 'two\n', modified: false, pendingSaveConflict: false, externallyModified: false });
  });
});

describe('two files opened one after the other', () => {
  it('stays on the one opened last when the first is slow to arrive', async () => {
    h.send({ type: 'FEATURE_SETTINGS_UPDATED', settings: { enablePreview: false } } as never);
    click('/work/slow.ts');
    click('/work/quick.ts');
    await landed('/work/quick.ts', 'quick\n');

    await landed('/work/slow.ts', 'slow\n');

    expect(data().activeFilePath).toBe('/work/quick.ts');
    expect(paths().sort(), 'the first is open all the same').toEqual(['/work/quick.ts', '/work/slow.ts']);
  });

  it('does not have the slow one take the preview tab, nor be watched for a tab it has not got', async () => {
    click('/work/slow.ts');
    click('/work/quick.ts');
    await landed('/work/quick.ts', 'quick\n');

    await landed('/work/slow.ts', 'slow\n');

    expect(paths()).toEqual(['/work/quick.ts']);
    expect(h.tellsOf('explorer.CLOSE_FILE').map(({ event }) => event.path)).toEqual(['/work/slow.ts']);
    expect((h.child('explorer') as any).data.revealPath).toBe('/work/quick.ts');
  });

  it('goes to the first when it is the last that could not be read', async () => {
    click('/work/slow.ts');
    click('/work/locked.ts');
    await readOf('/work/locked.ts').refuse('Permission denied', { kind: 'file', code: 'PERMISSION_DENIED', path: '/work/locked.ts' });

    await landed('/work/slow.ts', 'slow\n');

    expect(data().activeFilePath).toBe('/work/slow.ts');
  });
});

describe('a file that changed on disk', () => {
  it('is read again where its tab is, leaving the one in front in front', async () => {
    await open('/work/a.ts', 'one\n');
    await open('/work/b.ts');

    changedOnDisk('/work/a.ts');
    await landed('/work/a.ts', 'two\n');

    expect(tab('/work/a.ts')).toMatchObject({ content: 'two\n', modified: false, externallyModified: false });
    expect(data().activeFilePath).toBe('/work/b.ts');
    expect((h.child('explorer') as any).data.revealPath).toBe('/work/b.ts');
  });

  it('opens nothing when its tab was closed while it was read', async () => {
    await open('/work/a.ts', 'one\n');
    changedOnDisk('/work/a.ts');
    h.send({ type: 'CLOSE_TAB', path: '/work/a.ts' });

    await landed('/work/a.ts', 'two\n');

    expect(paths()).toEqual([]);
  });

  it('keeps what was typed into it, and says the file changed under that', async () => {
    await open('/work/a.ts', 'one\n');
    type('/work/a.ts', 'typed, not saved\n');

    changedOnDisk('/work/a.ts');
    await landed('/work/a.ts', 'two\n');

    expect(tab('/work/a.ts')).toMatchObject({
      content: 'typed, not saved\n',
      modified: true,
      pendingSaveConflict: true,
      externallyModified: true,
    });
  });

  it('has not changed under what was typed when the change is what this window saved', async () => {
    await open('/work/a.ts', 'one\n');
    type('/work/a.ts', 'saved\n');
    h.send({ type: 'SAVE_ACTIVE_FILE' });
    await h.latestAsk('explorer.WRITE_FILE').answer({ path: '/work/a.ts' });
    type('/work/a.ts', 'saved\nand more\n');

    changedOnDisk('/work/a.ts');
    await landed('/work/a.ts', 'saved\n');

    expect(tab('/work/a.ts')).toMatchObject({ content: 'saved\nand more\n', modified: true });
    expect(tab('/work/a.ts').pendingSaveConflict).toBeFalsy();
  });
});

describe('typing while a save is on its way', () => {
  it('leaves the file edited, against the text that was written', async () => {
    await open('/work/a.ts', 'one\n');
    type('/work/a.ts', 'two\n');
    h.send({ type: 'SAVE_ACTIVE_FILE' });
    type('/work/a.ts', 'two\nthree\n');

    await h.latestAsk('explorer.WRITE_FILE').answer({ path: '/work/a.ts' });

    expect(tab('/work/a.ts')).toMatchObject({ content: 'two\nthree\n', originalContent: 'two\n', modified: true });
  });

  it('leaves an action and a prompt edited, too', async () => {
    showAction();
    type('action:Action-1', 'two');
    h.send({ type: 'SAVE_ACTIVE_FILE' });
    type('action:Action-1', 'three');
    await h.latestAsk('codeActions.SAVE_ACTION').answer({ id: 'Action-1', label: 'Greet' });
    expect(tab('action:Action-1')).toMatchObject({ content: 'three', modified: true });

    showPrompt();
    type('prompt:Prompt-1', 'two');
    h.send({ type: 'SAVE_ACTIVE_FILE' });
    type('prompt:Prompt-1', 'three');
    await h.latestAsk('codePrompts.SAVE_PROMPT').answer({ id: 'Prompt-1', label: 'Ask' });
    expect(tab('prompt:Prompt-1')).toMatchObject({ content: 'three', modified: true });
  });

  it('keeps the tab and its text when the save fails, and says why', async () => {
    await open('/work/a.ts', 'one\n');
    type('/work/a.ts', 'two\n');
    h.send({ type: 'SAVE_ACTIVE_FILE' });

    await h.latestAsk('explorer.WRITE_FILE').refuse('File not found', { kind: 'file', code: 'NOT_FOUND', path: '/work/a.ts' });

    expect(tab('/work/a.ts')).toMatchObject({ content: 'two\n', modified: true });
    expect(data().error).toContain('File not found');
  });
});

describe('closing an edited tab', () => {
  const edited = async (path: string) => {
    await open(path);
    type(path, 'typed, not saved\n');
  };

  it("asks first, by its own close and by the active tab's", async () => {
    await edited('/work/a.ts');

    for (const close of [{ type: 'CLOSE_TAB', path: '/work/a.ts' }, { type: 'CLOSE_ACTIVE_TAB' }] as const) {
      h.send(close);
      expect(data().pendingEditedClose).toMatchObject({ edited: ['/work/a.ts'] });
      expect(tab('/work/a.ts').content).toBe('typed, not saved\n');
      h.send({ type: 'CANCEL_CLOSE_EDITED' });
      expect(data().pendingEditedClose).toBeNull();
      expect(tab('/work/a.ts').content).toBe('typed, not saved\n');
    }
  });

  it('closes one with nothing typed into it without asking', async () => {
    await open('/work/a.ts');
    h.send({ type: 'CLOSE_TAB', path: '/work/a.ts' });
    expect(data().pendingEditedClose).toBeNull();
    expect(paths()).toEqual([]);
  });

  it('drops the text when that is the answer', async () => {
    await edited('/work/a.ts');
    h.send({ type: 'CLOSE_TAB', path: '/work/a.ts' });

    h.send({ type: 'DISCARD_CLOSE_EDITED' });

    expect(data().pendingEditedClose).toBeNull();
    expect(paths()).toEqual([]);
    expect(h.asksOf('explorer.WRITE_FILE')).toEqual([]);
    expect(h.tellsOf('explorer.CLOSE_FILE').map(({ event }) => event.path)).toEqual(['/work/a.ts']);
  });

  it('closes once what was typed is saved, and not before', async () => {
    await edited('/work/a.ts');
    h.send({ type: 'CLOSE_TAB', path: '/work/a.ts' });

    h.send({ type: 'SAVE_CLOSE_EDITED' });
    expect(h.latestAsk('explorer.WRITE_FILE').event).toMatchObject({ path: '/work/a.ts', content: 'typed, not saved\n' });
    expect(paths()).toEqual(['/work/a.ts']);

    await h.latestAsk('explorer.WRITE_FILE').answer({ path: '/work/a.ts' });
    expect(paths()).toEqual([]);
    expect(data().pendingEditedClose).toBeNull();
  });

  it('stays open, still asking and saying why, when the save fails', async () => {
    await edited('/work/a.ts');
    h.send({ type: 'CLOSE_TAB', path: '/work/a.ts' });
    h.send({ type: 'SAVE_CLOSE_EDITED' });

    await h.latestAsk('explorer.WRITE_FILE').refuse('Permission denied', { kind: 'file', code: 'PERMISSION_DENIED', path: '/work/a.ts' });

    expect(tab('/work/a.ts').content).toBe('typed, not saved\n');
    expect(data().pendingEditedClose).toMatchObject({
      edited: ['/work/a.ts'],
      saving: [],
      failure: expect.stringContaining('Permission denied'),
    });
  });

  it('asks about an edited action, and closes it once it is saved', async () => {
    showAction();
    type('action:Action-1', 'two');
    h.send({ type: 'CLOSE_TAB', path: 'action:Action-1' });
    expect(data().pendingEditedClose).toMatchObject({ edited: ['action:Action-1'] });

    h.send({ type: 'SAVE_CLOSE_EDITED' });
    await h.latestAsk('codeActions.SAVE_ACTION').answer({ id: 'Action-1', label: 'Greet' });

    expect(paths()).toEqual([]);
  });

  it('asks about every edited tab of a group being closed, and closes the group once all are saved', async () => {
    for (const path of ['/work/a.ts', '/work/b.ts']) await edited(path);
    await open('/work/c.ts');
    await open('/work/other.ts');
    h.send({ type: 'CREATE_GROUP', name: 'Work', tabPaths: ['/work/a.ts', '/work/b.ts', '/work/c.ts'] });
    const groupId = data().tabGroups[0]!.id;

    h.send({ type: 'DELETE_GROUP', groupId, closeTabsInGroup: true });
    expect(data().pendingEditedClose).toMatchObject({ edited: ['/work/a.ts', '/work/b.ts'] });
    expect(paths()).toHaveLength(4);

    h.send({ type: 'SAVE_CLOSE_EDITED' });
    const writes = h.asksOf('explorer.WRITE_FILE');
    expect(writes.map(({ event }) => event.path)).toEqual(['/work/a.ts', '/work/b.ts']);
    await writes[0]!.answer({ path: '/work/a.ts' });
    expect(paths()).toHaveLength(4);
    await writes[1]!.answer({ path: '/work/b.ts' });

    expect(paths()).toEqual(['/work/other.ts']);
    expect(data().tabGroups).toEqual([]);
    expect(data().pendingEditedClose).toBeNull();
  });

  it('takes a group apart without asking, since its tabs stay', async () => {
    await edited('/work/a.ts');
    h.send({ type: 'CREATE_GROUP', name: 'Work', tabPaths: ['/work/a.ts'] });
    h.send({ type: 'DELETE_GROUP', groupId: data().tabGroups[0]!.id });
    expect(data().pendingEditedClose).toBeNull();
    expect(tab('/work/a.ts').content).toBe('typed, not saved\n');
  });
});

describe('an open file whose place on disk changed', () => {
  const saved = () => {
    h.send({ type: 'SAVE_ACTIVE_FILE' });
    return h.latestAsk('explorer.WRITE_FILE').event.path;
  };

  it('is saved where it was moved to', async () => {
    await open('/work/a.ts');
    type('/work/a.ts', 'typed, not saved\n');

    explorer({ type: 'explorer.MOVE_ITEMS', sourcePaths: ['/work/a.ts'], targetDir: '/work/into' });
    await h
      .latestAsk('explorer.MOVE_FILES')
      .answer({ sourcePaths: ['/work/a.ts'], targetDir: '/work/into', movedPaths: ['/work/into/a.ts'] });

    expect(paths()).toEqual(['/work/into/a.ts']);
    expect(tab('/work/into/a.ts').content).toBe('typed, not saved\n');
    expect(data().activeFilePath).toBe('/work/into/a.ts');
    expect(saved()).toBe('/work/into/a.ts');
  });

  it('follows a folder it is in, however deep, when that is renamed or moved', async () => {
    await open('/work/old/deep/a.ts');
    await open('/work/older/b.ts');

    explorer({ type: 'explorer.RENAME_FILE', oldPath: '/work/old', newPath: '/work/new' });
    await h.latestAsk('explorer.RENAME_FILE').answer({ oldPath: '/work/old', newPath: '/work/new' });
    expect(paths(), 'and a folder whose name only begins the same is another folder').toEqual(['/work/new/deep/a.ts', '/work/older/b.ts']);

    explorer({ type: 'explorer.MOVE_ITEMS', sourcePaths: ['/work/new'], targetDir: '/work/into' });
    await h
      .latestAsk('explorer.MOVE_FILES')
      .answer({ sourcePaths: ['/work/new'], targetDir: '/work/into', movedPaths: ['/work/into/new'] });
    expect(paths()).toEqual(['/work/into/new/deep/a.ts', '/work/older/b.ts']);
  });

  it('is watched for changes where it is now, and no longer where it was', async () => {
    await open('/work/a.ts', 'one\n');
    h.reset();

    explorer({ type: 'explorer.RENAME_FILE', oldPath: '/work/a.ts', newPath: '/work/b.ts' });
    await h.latestAsk('explorer.RENAME_FILE').answer({ oldPath: '/work/a.ts', newPath: '/work/b.ts' });

    expect(h.tellsOf('explorer.CLOSE_FILE').map(({ event }) => event.path)).toEqual(['/work/a.ts']);
    expect(
      h.asksOf('explorer.READ_FILE').map(({ event }) => event.path),
      'reading a file is what has it watched',
    ).toEqual(['/work/b.ts']);
  });

  it('is closed with the folder it was in when that is deleted', async () => {
    await open('/work/old/deep/a.ts');
    await open('/work/older/b.ts');

    explorer({ type: 'explorer.DELETE_FILE', path: '/work/old' });
    await h.latestAsk('explorer.DELETE_FILE').answer({ path: '/work/old' });

    expect(paths()).toEqual(['/work/older/b.ts']);
    expect(h.tellsOf('explorer.CLOSE_FILE').map(({ event }) => event.path)).toEqual(['/work/old/deep/a.ts']);
  });
});

describe('a file git names, with a folder inside its checkout open', () => {
  const diff = (modifiedContent: string) => ({
    path: 'packages/app/a.ts',
    staged: false,
    originalContent: 'in the index\n',
    modifiedContent,
  });
  const DIFF = 'diff:packages/app/a.ts:unstaged';

  it('is saved from its diff as git names it, over the folder the diff was opened in', async () => {
    h.send({ type: 'OPEN_DIFF_TAB', diff: diff('one\n') });
    type(DIFF, 'two\n');
    explorer({ type: 'explorer.SET_BASE_DIRECTORY', path: '/elsewhere' });

    h.send({ type: 'SAVE_ACTIVE_FILE' });

    expect(h.latestAsk('explorer.WRITE_FILE').event).toMatchObject({ path: 'packages/app/a.ts', content: 'two\n', checkoutOf: FOLDER });
    type(DIFF, 'two\nthree\n');
    await h.latestAsk('explorer.WRITE_FILE').answer({ path: '/work/packages/app/a.ts' });
    expect(tab(DIFF)).toMatchObject({ content: 'two\nthree\n', originalContent: 'two\n', modified: true });
  });

  it('is opened as git names it, from the commit panel and from a pull request', async () => {
    h.send({ type: 'OPEN_FILE_TAB', file: { path: 'packages/app/a.ts', status: 'modified', staged: false } });
    expect(readOf('packages/app/a.ts').event).toMatchObject({ checkoutOf: FOLDER });
    await readOf('packages/app/a.ts').answer({ path: '/work/packages/app/a.ts', content: 'one\n', encoding: 'utf-8', size: 4 });
    expect(paths()).toEqual(['/work/packages/app/a.ts']);

    h.reset();
    h.sys.send(h.childHandle('pr') as never, { type: 'pr.OPEN_FILE', file: { path: 'packages/app/b.ts' } } as never);
    expect(readOf('packages/app/b.ts').event).toMatchObject({ checkoutOf: FOLDER });
  });

  it('keeps what was typed into its diff when the diff is opened again', () => {
    h.send({ type: 'OPEN_DIFF_TAB', diff: diff('one\n') });
    type(DIFF, 'typed, not saved\n');

    h.send({ type: 'OPEN_DIFF_TAB', diff: diff('one\n') });

    expect(tab(DIFF)).toMatchObject({ content: 'typed, not saved\n', modified: true });
  });

  it('takes the file as it is now into its diff when that is what was asked for', () => {
    h.send({ type: 'OPEN_DIFF_TAB', diff: diff('one\n') });
    type(DIFF, 'typed, not saved\n');
    h.send({ type: 'REFRESH_DIFF_TAB', diff: diff('two\n') });
    expect(tab(DIFF).pendingSaveConflict).toBe(true);

    h.send({ type: 'LOAD_EXTERNAL_CHANGES' });

    expect(tab(DIFF)).toMatchObject({ content: 'two\n', originalContent: 'two\n', modified: false, pendingSaveConflict: false });
    expect(h.asksOf('explorer.READ_FILE')).toEqual([]);
  });

  it("leaves what was typed into a diff of another folder's file as it is", () => {
    h.send({ type: 'OPEN_DIFF_TAB', diff: diff('one\n') });
    type(DIFF, 'typed, not saved\n');
    explorer({ type: 'explorer.SET_BASE_DIRECTORY', path: '/elsewhere' });

    h.send({ type: 'REFRESH_DIFF_TAB', diff: diff('another file of that name\n') });

    expect(tab(DIFF)).toMatchObject({ content: 'typed, not saved\n', checkoutOf: FOLDER });
    expect(tab(DIFF).gitDiff?.modifiedContent).toBe('one\n');
  });
});

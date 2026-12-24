// What is drawn for the tab in front: one editor for every text, one for each change while it is in front, and what is
// said of a file that is no text or can't be read. Over a stand-in for Monaco (`_support/monaco.ts`) and the surface's
// real states.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { provide as providePackState } from '#generated/fe.ts';
import { fake } from '../../../../_support/monaco.ts';
import { button, mount, unmountAll } from '../../../../_support/page.ts';
import { startCode, type CodeSurface } from '../_support/code-surface.ts';

vi.mock('monaco-editor', async () => (await import('../../../../_support/monaco.ts')).monaco);
vi.mock('#features/code/fe/features/terminal/TerminalHost.vue', () => ({ default: { render: () => null } }));
vi.mock('@apackdev/ui/components/tiptap/TiptapEditor', async () => {
  const { h: element } = await import('vue');
  return { default: { render: () => element('div', { 'data-rich-text': '' }) } };
});
vi.mock('#features/code/fe/utils/terminal-pool.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#features/code/fe/utils/terminal-pool.ts')>()),
  terminalPool: { dispose: vi.fn(), syncProcesses: vi.fn(), disposeAll: vi.fn(), setCopyOnSelect: vi.fn(), setViewSettings: vi.fn() },
}));
const { default: TabContent } = await import('#features/code/fe/canvas/TabContent.vue');

const FOLDER = '/work';
const NOTES = '/work/notes.md';
const CODE = '/work/src/index.ts';
const OTHER_ENCODING = "This file isn't UTF-8 text, so it's read-only here. Saving it would change its contents.";

let h: CodeSurface;
beforeEach(async () => {
  localStorage.clear();
  startFeTestRuntime();
  fake.empty();
  h = await startCode({ baseDirectory: FOLDER });
});
afterEach(() => {
  unmountAll();
  h.stop();
  stopFeTestRuntime();
});

const settle = async () => {
  for (let i = 0; i < 4; i += 1) await nextTick();
};
const draw = async () => {
  await mount(TabContent, {}, (app) => providePackState(app, h.sys));
  await settle();
};
const show = async (named: string) => {
  h.send({ type: 'SELECT_TAB', id: h.tab(named).id });
  await settle();
};
const note = () => document.querySelector('[role="note"]')?.textContent?.trim();
const said = () => document.querySelector('[role="alert"]')?.textContent?.trim();
const page = () => document.body.textContent ?? '';

type Diff = {
  originalContent?: string;
  modifiedContent?: string;
  isImage?: boolean;
  isOtherEncoding?: boolean;
  hunks?: object[];
  conflict?: object;
};
/** Opens a change as Source Control does, in a tab that stays */
async function openChange(path: string, isStaged: boolean, diff: Diff = {}) {
  h.tell('commit', { type: 'commit.VIEW_DIFF', path, staged: isStaged });
  await h.latestAsk('readDiff').answer({ path, staged: isStaged, originalContent: 'old', modifiedContent: 'code', ...diff });
  const { id } = h.data().tabs.tabs.find((tab) => tab.kind === 'diff' && tab.path === path && tab.isStaged === isStaged)!;
  h.send({ type: 'KEEP_TAB', id });
  await settle();
  return id;
}
const showId = async (id: string) => {
  h.send({ type: 'SELECT_TAB', id });
  await settle();
};
const textEditor = async () => {
  await vi.waitFor(() => expect(fake.editors).toHaveLength(1));
  await settle();
  return fake.editors[0];
};

describe('texts and changes', () => {
  it('keeps the texts and what can be undone in them while a change is in front', async () => {
    await h.open(NOTES, 'notes');
    await draw();
    const editor = await textEditor();
    const notes = editor.model!;
    notes.type('!');
    editor.line = 40;

    await openChange('src/index.ts', true);
    await vi.waitFor(() => expect(fake.diffs).toHaveLength(1));
    expect(notes.disposed).toBe(false);

    await show(NOTES);
    expect(fake.diffs[0].disposed).toBe(true);
    expect(fake.editors).toEqual([editor]);
    expect(editor.model).toBe(notes);
    expect(editor.line).toBe(40);
    expect(notes.undone).toEqual(['notes']);
  });

  it('opens a file from its change at the place the change was read at, and another file at its own', async () => {
    await h.open(CODE, 'code');
    await h.open(NOTES, 'notes');
    const change = await openChange('src/index.ts', true);
    await draw();
    await vi.waitFor(() => expect(fake.diffs).toHaveLength(1));
    await settle();
    fake.diffs[0].modified.line = 120;
    await show(CODE);
    const editor = await textEditor();
    expect(editor.line).toBe(120);

    await showId(change);
    await vi.waitFor(() => expect(fake.diffs).toHaveLength(2));
    await settle();
    fake.diffs[1].modified.line = 7;
    await show(NOTES);
    expect(editor.line).toBe(1);
  });

  it('has the editor on the page again before a line is gone to, which its size puts in the middle', async () => {
    await h.open(NOTES, 'notes');
    await draw();
    const editor = await textEditor();
    const isHidden = () => editor.field.closest('[style*="display: none"]') !== null;
    const wasHidden: boolean[] = [];
    vi.spyOn(editor, 'layout').mockImplementation(() => void wasHidden.push(isHidden()));

    h.click(CODE, { at: { line: 48, column: 3 } });
    await settle();
    expect(isHidden(), 'while the file is read').toBe(true);
    await h.landed(CODE, 'code');
    await settle();
    expect(wasHidden).toEqual([false]);
    expect(editor.line).toBe(48);
  });

  it('types into the change that is not staged, and only reads the one that is', async () => {
    const unstaged = await openChange('src/index.ts', false);
    await draw();
    await vi.waitFor(() => expect(fake.diffs).toHaveLength(1));
    await settle();
    expect(fake.diffs[0].options).toMatchObject({ readOnly: false });
    fake.diffs[0].modified.model!.type('!');
    expect((h.child('diff', unstaged) as { data: { text: object } }).data.text).toMatchObject({ text: 'code!', base: 'code' });

    await openChange('src/index.ts', true);
    await vi.waitFor(() => expect(fake.diffs).toHaveLength(2));
    await settle();
    expect(fake.diffs[1].options).toMatchObject({ readOnly: true });
    expect(fake.models.at(-1)).toMatchObject({ language: 'typescript' });
  });

  it('only reads the change of a file that is no text, though it is not staged, and says why of one that is not UTF-8', async () => {
    await openChange('src/program', false, { modifiedContent: 'a\0b' });
    await draw();
    await vi.waitFor(() => expect(fake.diffs).toHaveLength(1));
    expect(fake.diffs[0].options).toMatchObject({ readOnly: true });
    expect(note()).toBeUndefined();

    await openChange('old.txt', false, { modifiedContent: 'caf\uFFFD', isOtherEncoding: true });
    await vi.waitFor(() => expect(fake.diffs).toHaveLength(2));
    expect(fake.diffs[1].options).toMatchObject({ readOnly: true });
    expect(note()).toBe(OTHER_ENCODING);
  });

  it('offers the pieces of a change that are not staged yet, and none while text is typed into it', async () => {
    const piece = (id: string, line: number) => ({
      id,
      oldStart: line,
      oldLines: 1,
      newStart: line,
      newLines: 1,
      patch: '@@ -1 +1 @@\n-a\n+b\n',
    });
    const id = await openChange('src/index.ts', false, { hunks: [piece('first', 1), piece('second', 9)] });
    await draw();
    const pieces = () => document.querySelector('[data-testid="diff-hunks"]')?.textContent ?? '';
    const apply = () => document.querySelector<HTMLButtonElement>('[data-testid="apply-hunk"]');
    expect(pieces()).toContain('Change 1 of 2');

    apply()!.click();
    await settle();
    expect(apply()!.disabled).toBe(true);
    expect(h.latestAsk('applyHunk').event).toMatchObject({ directory: FOLDER, path: 'src/index.ts', hunk: 'first' });
    await h.latestAsk('applyHunk').answer(undefined);
    await settle();
    expect(pieces()).toContain('Change 1 of 1');

    h.tell('diff', { type: 'TYPED', text: 'typed' }, id);
    await settle();
    expect(apply()).toBeNull();
    expect(pieces()).toContain('Save the file');
  });

  it('draws the three sides of a file that both sides of a merge changed, and takes one of them', async () => {
    await openChange('a.ts', false, { conflict: { base: 'base', ours: 'our text', theirs: null } });
    await draw();
    expect(page()).toContain('our text');
    expect(page()).toContain('This side deleted the file.');

    document.querySelector<HTMLButtonElement>('[data-testid="take-ours"]')!.click();
    expect(h.latestAsk('resolveConflict').event).toMatchObject({ directory: FOLDER, path: 'a.ts', strategy: 'ours' });
  });
});

describe('a file', () => {
  const opened = async (path: string, kind: 'image' | 'video' | 'binary' | 'other-encoding', content = '') => {
    h.click(path);
    await h.landed(path, content, kind);
    await settle();
  };

  it('that is not UTF-8 is only read, and says why while it is in front', async () => {
    await h.open(NOTES, 'notes');
    await opened('/work/old.txt', 'other-encoding', 'caf\uFFFD');
    await draw();
    const editor = await textEditor();
    expect(editor.options).toMatchObject({ readOnly: true });
    expect(note()).toBe(OTHER_ENCODING);

    await show(NOTES);
    expect(editor.options).toMatchObject({ readOnly: false });
    expect(note()).toBeUndefined();
  });

  it('that is a picture is drawn, one that is neither text, picture nor video is said to be', async () => {
    await opened('/work/logo.png', 'image', 'data:image/png;base64,AA==');
    await draw();
    expect(document.querySelector('img')).toMatchObject({ alt: 'logo.png', src: 'data:image/png;base64,AA==' });
    await opened('C:\\work\\logo.png', 'image', 'data:image/png;base64,AA==');
    expect(document.querySelector('img')).toMatchObject({ alt: 'logo.png' });

    await opened('/work/program', 'binary');
    expect(page()).toContain("Binary files can't be shown");
    await opened('/work/film.avi', 'video');
    expect(page()).toContain("This video format can't be played in apack");
  });

  it('that can’t be read says why, and is read when it is tried again', async () => {
    h.click('/work/locked.ts');
    await draw();
    expect(page()).toContain('Loading locked.ts');
    await h.latestAsk('readFile').refuse('Permission denied', { kind: 'file', code: 'PERMISSION_DENIED' });
    await settle();
    expect(said()).toContain("Couldn't load locked.ts");
    expect(said()).toContain('Permission denied');

    button('Try again').click();
    await h.landed('/work/locked.ts', 'one\n');
    const editor = await textEditor();
    expect(editor.model!.getValue()).toBe('one\n');
    expect(said()).toBeUndefined();
  });

  it('of Markdown is edited as rich text where that is chosen, unless it is long', async () => {
    h.click(NOTES, { editorMode: 'richText' });
    await h.landed(NOTES, '# Notes\n');
    await draw();
    const rich = () => document.querySelector('[data-rich-text]');
    expect(rich()).not.toBeNull();

    h.click('/work/long.md', { editorMode: 'richText' });
    await h.latestOf('readFile', '/work/long.md').answer({ ...h.fileOf('# Long\n'), size: 400 * 1024 });
    await settle();
    expect(rich()).toBeNull();
    expect((await textEditor()).model!.getValue()).toBe('# Long\n');
  });
});

describe("a pull request's change", () => {
  const of = { folder: FOLDER, path: 'a.ts', originalPath: 'was.ts', baseBranch: 'main', headBranch: 'feature-a', prNumber: 1 };
  const missing = () => document.querySelector('[data-testid="pr-content-missing"]');
  beforeEach(async () => {
    h.send({ type: 'PR_OPEN_DIFF', of });
    await draw();
  });

  it('is drawn and only read', async () => {
    await h.latestAsk('readFileDiff').answer({ path: 'a.ts', staged: false, originalContent: 'old', modifiedContent: 'new' });
    await vi.waitFor(() => expect(fake.diffs).toHaveLength(1));
    expect(fake.diffs[0].options).toMatchObject({ readOnly: true });
  });

  it('offers to download what the clone was not given, and asks again, allowed to fetch, when that is taken up', async () => {
    await h
      .latestAsk('readFileDiff')
      .refuse("This clone doesn't have the version of a.ts that is needed here", { kind: 'content-missing' });
    await settle();
    expect(missing()?.textContent).toContain("a.ts hasn't been downloaded");

    document.querySelector<HTMLButtonElement>('[data-testid="pr-fetch-missing"]')!.click();
    const { folder: directory, ...where } = of;
    expect(h.latestAsk('readFileDiff').event).toEqual({ type: 'readFileDiff', directory, ...where, fetchMissing: true });
    await h.latestAsk('readFileDiff').answer({ path: 'a.ts', staged: false, originalContent: 'old', modifiedContent: 'new' });
    await settle();
    expect(missing()).toBeNull();
  });

  it('says why it could not be read, and is read again', async () => {
    await h.latestAsk('readFileDiff').refuse('There is no branch main', { kind: 'git' });
    await settle();
    expect(said()).toContain('There is no branch main');

    button('Try again').click();
    expect(h.asksOf('readFileDiff')).toHaveLength(2);
    expect(h.latestAsk('readFileDiff').event).not.toHaveProperty('fetchMissing');
  });
});

// The explorer used with the pointer: what it shows of the folder that is open, and what can be done with a file from its
// row, its menu, or by dragging it. The keys have a spec of their own.
import { nextTick } from 'vue';
import { describe, expect, it } from 'vitest';
import { byRole, press, settle } from '@apackdev/sdk/testing/fe';
import { unmountAll } from '../../../../../_support/page.ts';
import { choose, click, drag, dropFiles, offered, openMenu } from '../../../../../_support/pointer.ts';
import { FOLDER, names, openExplorer, pressRow, rowOf, selected, tree } from './_support/explorer.ts';

const FILES = ['lib/deep/c.ts', 'src/b.ts', 'src/notes.md', 'a.ts', 'film.mp4'];
const said = () => document.body.textContent!.replace(/\s+/g, ' ').trim();
const nameField = () => tree().querySelector('input');

async function writeName(name: string): Promise<void> {
  nameField()!.value = name;
  nameField()!.dispatchEvent(new Event('input', { bubbles: true }));
  await press('Enter');
  await settle();
}

describe('the folder that is open', () => {
  it('says that it is read, and why it can’t be, until it is', async () => {
    const h = await openExplorer();
    expect(said()).toContain('Loading the folder');

    await h.refuse('listFolder', 'Permission denied');
    expect(said()).toContain("Couldn't load the folder");
    expect(said()).toContain('Permission denied');
    click(byRole('button', 'Try again'));
    await h.read(FILES);

    expect(names()).toEqual(['lib', 'src', 'a.ts', 'film.mp4']);
    expect(said()).not.toContain("Couldn't load");
  });

  it('says that it is empty, and so of a folder in it', async () => {
    const h = await openExplorer({ files: [] });
    expect(said()).toContain('This folder is empty');

    click(byRole('button', 'Refresh'));
    await h.read(['src/']);
    expect(said()).not.toContain('This folder is empty');
    await pressRow('src');
    await h.read(['src/']);
    expect(said()).toContain('This folder is empty');
  });

  it('reads a folder in it as that is opened, and says in its place why it can’t', async () => {
    const h = await openExplorer({ files: FILES });
    await pressRow('src');
    expect(h.reading()).toEqual(['/work/src']);
    await h.refuse('listFolder', 'Permission denied');
    expect(said()).toContain('Permission denied');
    expect(names()).toEqual(['lib', 'src', 'a.ts', 'film.mp4']);

    await pressRow('src');
    await pressRow('src');
    await h.read(FILES);
    expect(names()).toEqual(['lib', 'src', '  b.ts', '  notes.md', 'a.ts', 'film.mp4']);
    expect(h.codeData().tabs.tabs, 'no tab is opened of a folder').toEqual([]);
  });

  it('is read again as it is shown, as the window is come back to, and when it is asked for', async () => {
    const h = await openExplorer({ files: FILES });
    unmountAll();
    window.dispatchEvent(new Event('focus'));
    expect(h.reading(), 'nothing while it isn’t shown').toEqual([]);

    await h.show();
    expect(h.reading()).toEqual([FOLDER]);
    await h.read(['new.ts']);
    expect(names()).toEqual(['new.ts']);

    window.dispatchEvent(new Event('focus'));
    expect(h.reading()).toEqual([FOLDER]);
    await h.read(['newer.ts']);
    click(byRole('button', 'Refresh'));
    expect(h.reading()).toEqual([FOLDER]);
  });
});

describe('a file', () => {
  it('is opened by a press, where it can be seen, and its tab stays after a second one', async () => {
    const h = await openExplorer({ files: FILES });
    await pressRow('a.ts');
    await h.landed('/work/a.ts', 'text');
    await settle();
    expect(h.names()).toEqual(['a.ts']);
    expect(h.tab('/work/a.ts')).toMatchObject({ isPreview: true });
    expect(h.toShell, 'the main area is there when the chat had its place').toContain('RESTORE_CHAT');
    expect(rowOf('a.ts').getAttribute('aria-current')).toBe('true');

    rowOf('a.ts').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(h.tab('/work/a.ts')).not.toMatchObject({ isPreview: true });
  });

  it('is shown once it was opened elsewhere, with its folders open, and again when the panel is', async () => {
    const h = await openExplorer({ files: FILES });
    h.scrolledTo.length = 0;
    h.tell('explorer', { type: 'explorer.REVEAL_IN_TREE', path: '/work/lib/deep/c.ts' });
    await nextTick();
    expect(h.scrolledTo, 'its row isn’t there yet').toEqual([]);

    await h.read(FILES);
    expect(names()).toEqual(['lib', '  deep', '    c.ts', 'src', 'a.ts', 'film.mp4']);
    expect([selected(), h.scrolledTo.at(-1)]).toEqual([['c.ts'], 'c.ts']);
    expect(h.data().revealPath).toBeNull();

    unmountAll();
    h.scrolledTo.length = 0;
    await h.show();
    expect(h.scrolledTo.at(-1)).toBe('c.ts');
  });
});

describe('a name', () => {
  it('is another once it was typed, and can be neither that of another there nor a path', async () => {
    const h = await openExplorer({ files: FILES });
    await choose(rowOf('a.ts'), 'Rename');
    expect(nameField()!.value).toBe('a.ts');
    await writeName('src');
    expect(nameField()!.getAttribute('aria-description')).toBe('“src” already exists here');
    await writeName('src/a.ts');
    expect(nameField()!.getAttribute('aria-description')).toBe("A name can't contain / or \\");
    expect(h.asksOf('renameFile')).toEqual([]);

    await writeName('z.ts');
    expect(h.latestAsk('renameFile').event).toEqual({ type: 'renameFile', path: '/work/a.ts', to: '/work/z.ts' });
    expect(nameField()).toBeNull();
  });

  it('is typed for a folder that was made: in the selected folder, beside the selected file, or in the one that is open', async () => {
    const h = await openExplorer({ files: FILES });
    const make = () => {
      click(byRole('button', 'New folder'));
      return h.latestAsk('createFolder').event.folder;
    };
    expect(make()).toBe('/work');
    await pressRow('src');
    await h.read(FILES);
    expect(make()).toBe('/work/src');
    await pressRow('b.ts');
    expect(make()).toBe('/work/src');

    await h.answer('createFolder', '/work/src/New folder');
    await h.read([...FILES, 'src/New folder/']);
    expect(nameField()!.value).toBe('New folder');
    expect(nameField()!.closest('[role="treeitem"]')!.getAttribute('aria-selected')).toBe('true');
    await writeName('parts');
    expect(h.latestAsk('renameFile').event).toMatchObject({ path: '/work/src/New folder', to: '/work/src/parts' });
  });

  it('is no longer typed once another panel is shown', async () => {
    const h = await openExplorer({ files: FILES });
    await choose(rowOf('a.ts'), 'Rename');
    unmountAll();
    expect(h.data().renamingPath).toBeNull();
  });
});

describe('the menu', () => {
  it('of a folder has what is done in it, with it and with its project', async () => {
    const h = await openExplorer({ files: FILES, projects: [{ name: 'Harbor', directories: ['/work'], color: '#2563eb' }] });
    const inIt = ['New folder', 'Open terminal here', 'Search in folder'];
    const withIt = ['Rename', 'Move to', 'Copy path', 'Copy relative path', 'Show in folder'];
    const withItsProject = ['New project from folder', 'Add to project', 'Manage projects…'];
    expect(await openMenu(rowOf('src'))).toEqual([...inIt, ...withIt, ...withItsProject, 'Delete…']);

    await choose(rowOf('src'), 'New folder');
    expect(h.latestAsk('createFolder').event.folder).toBe('/work/src');
    await choose(rowOf('src'), 'Open terminal here');
    expect(h.latestAsk('CREATE').event).toMatchObject({ cwd: '/work/src' });
    expect(h.toShell).toContain('RESTORE_CHAT');
    await choose(rowOf('src'), 'Search in folder');
    expect(h.codeData().selectedPanel).toBe('search');
  });

  it('of a file has where it is, and the other ways to open it', async () => {
    const h = await openExplorer({ files: FILES, settings: { mdEditorDefault: true } });
    const always = ['Rename', 'Move to', 'Copy path', 'Copy relative path', 'Show in folder', 'Delete…'];
    expect(await openMenu(rowOf('a.ts'))).toEqual(always);
    expect(await openMenu(rowOf('film.mp4'))).toEqual(['Open in video player', ...always]);
    await choose(rowOf('film.mp4'), 'Open in video player');
    expect(h.system.shell.openPath.mock.calls).toEqual([['/work/film.mp4']]);

    await pressRow('src');
    await h.read(FILES);
    await choose(rowOf('b.ts'), 'Copy path');
    await choose(rowOf('b.ts'), 'Copy relative path');
    expect(h.system.clipboard.writeText.mock.calls).toEqual([['/work/src/b.ts'], ['src/b.ts']]);
    await choose(rowOf('b.ts'), 'Show in folder');
    expect(h.system.shell.showItemInFolder.mock.calls).toEqual([['/work/src/b.ts']]);

    await choose(rowOf('notes.md'), 'Open as plain text');
    expect(h.tab('/work/src/notes.md')).toMatchObject({ isRichText: false });
    h.settings.set({ features: { 'default-setup/code': { mdEditorDefault: false } } });
    await choose(rowOf('notes.md'), 'Open as rich text');
    expect(h.tab('/work/src/notes.md')).toMatchObject({ isRichText: true });
  });

  it('offers to move something to every other folder that is shown, but not to where it is or into itself', async () => {
    const h = await openExplorer({ files: FILES });
    /** What is offered further in than the row's own menu */
    const placesFor = async (name: string) => {
      const own = await openMenu(rowOf(name));
      await press('Escape');
      await settle();
      await choose(rowOf(name), 'Move to');
      return offered().filter((label) => !own.includes(label));
    };
    expect(await placesFor('a.ts'), 'not to where it is').toEqual(['lib', 'src']);
    expect(await placesFor('lib'), 'nor into itself').toEqual(['src']);

    await pressRow('lib');
    await pressRow('src');
    await h.read(FILES);
    await choose(rowOf('a.ts'), 'Move to', 'lib/deep');
    expect(h.latestAsk('moveFiles').event).toMatchObject({ paths: ['/work/a.ts'], folder: '/work/lib/deep' });
    await choose(rowOf('b.ts'), 'Move to', 'work');
    expect(h.latestAsk('moveFiles').event).toMatchObject({ paths: ['/work/src/b.ts'], folder: '/work' });

    await pressRow('lib');
    expect(await placesFor('a.ts'), 'nor to one whose folder is shut').toEqual(['lib', 'src']);
  });

  it('of several is about them all', async () => {
    const h = await openExplorer({ files: FILES, confirm: true });
    await pressRow('a.ts');
    await pressRow('film.mp4', { metaKey: true });
    expect(selected()).toEqual(['a.ts', 'film.mp4']);
    expect(await openMenu(rowOf('film.mp4'))).toEqual(['Move to', 'Copy paths', 'Copy relative paths', 'Delete…']);
    expect(said()).toContain('2 selected');

    await choose(rowOf('a.ts'), 'Copy relative paths');
    expect(h.system.clipboard.writeText.mock.calls).toEqual([['a.ts\nfilm.mp4']]);
    await choose(rowOf('a.ts'), 'Move to', 'src');
    expect(h.latestAsk('moveFiles').event).toMatchObject({ paths: ['/work/a.ts', '/work/film.mp4'], folder: '/work/src' });
    await choose(rowOf('a.ts'), 'Delete…');
    expect(h.asksOf('deleteFile').map(({ event }) => event.path)).toEqual(['/work/a.ts', '/work/film.mp4']);
  });

  it('of a folder and something in it moves and deletes the folder alone, with which that goes', async () => {
    const h = await openExplorer({ files: FILES, confirm: true });
    await pressRow('src');
    await h.read(FILES);
    await pressRow('b.ts', { metaKey: true });
    expect(selected()).toEqual(['src', 'b.ts']);

    await choose(rowOf('b.ts'), 'Move to', 'lib');
    expect(h.latestAsk('moveFiles').event).toMatchObject({ paths: ['/work/src'], folder: '/work/lib' });
    await choose(rowOf('b.ts'), 'Delete…');
    expect(h.prompts.confirmations.at(-1)?.title).toBe('Delete folder?');
    expect(h.asksOf('deleteFile').map(({ event }) => event.path)).toEqual(['/work/src']);
  });

  it('of the space under the files is about the folder that is open', async () => {
    const h = await openExplorer({ files: FILES });
    expect(await openMenu(tree())).toEqual(['New folder', 'Refresh']);
    await choose(tree(), 'New folder');
    expect(h.latestAsk('createFolder').event.folder).toBe('/work');
    await choose(tree(), 'Refresh');
    expect(h.reading()).toEqual(['/work']);
  });
});

describe('dragging', () => {
  it('moves all that is selected, and carries their paths to where text is written', async () => {
    const h = await openExplorer({ files: FILES });
    await pressRow('a.ts');
    await pressRow('film.mp4', { metaKey: true });
    expect(drag(rowOf('film.mp4'), rowOf('src'))).toEqual({ 'text/plain': '/work/a.ts\n/work/film.mp4' });
    expect(h.latestAsk('moveFiles').event).toMatchObject({ paths: ['/work/a.ts', '/work/film.mp4'], folder: '/work/src' });
  });

  it('copies files from outside the app to where they are let go: into a folder, beside a file, or into the open folder', async () => {
    const h = await openExplorer({ files: FILES });
    await pressRow('src');
    await h.read(FILES);
    const picture = new File([''], 'photo.png');
    const copied = () => h.latestAsk('copyFiles').event;

    dropFiles([picture, new File([''], 'plan.pdf')], rowOf('lib'), 0.5);
    expect(copied()).toMatchObject({ paths: ['/outside/photo.png', '/outside/plan.pdf'], folder: '/work/lib' });
    dropFiles([picture], rowOf('b.ts'), 0.5);
    expect(copied()).toMatchObject({ folder: '/work/src' });
    dropFiles([picture], tree(), 0.5);
    expect(copied()).toMatchObject({ folder: '/work' });

    // What a browser gives is on no disk
    dropFiles([new File([''], 'a picture from a page')], rowOf('lib'), 0.5);
    expect(h.asksOf('copyFiles')).toHaveLength(3);
  });
});

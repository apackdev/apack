// The page of one thread, where what is changed is saved as it is written, and the form of a new one
import {
  choose,
  leaveNothing,
  menuOf,
  names,
  openThreads,
  pick,
  row,
  stored,
  storedAs,
  thread,
  writeIn,
} from '../../../_support/threads-window.ts';
import { settles, takeSystemErrors } from '@apackdev/sdk/testing';
import { byRole, settle } from '@apackdev/sdk/testing/fe';
import type { TiptapEditorHTMLElement } from '@tiptap/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ThreadDetail from '#features/threads/fe/canvas/ThreadDetail.vue';
import { threadQueries, threadCommands, chatCommands } from '#features/threads/be/repository/index.ts';
import { button, focused, input, press } from '../../../_support/page.ts';

afterEach(leaveNothing);

const editor = () => document.querySelector<TiptapEditorHTMLElement>('.ProseMirror')!.editor!;
const writeInstructions = (text: string) => editor().commands.setContent(text, { emitUpdate: true });
const alert = () => document.querySelector('[role="alert"]')?.textContent?.trim();
const linksOf = (id: ReturnType<typeof thread>) => threadQueries.detail(id)!.linkedThreads ?? [];
const lists = (expected: string[]) => settles(() => expect(names()).toEqual(expected));

/** The page of a thread, once it is read */
async function openPage(id: string) {
  const window = await openThreads(ThreadDetail);
  window.send({ type: 'SELECT_THREAD', id });
  await settles(() => input('Name'));
  return window;
}

describe('a new thread', () => {
  async function openForm(event: { type: string } = { type: 'SHOW_CREATE_FORM' }) {
    const window = await openThreads(ThreadDetail);
    window.send(event);
    await settles(() => expect(focused()).toBe('Name'));
    return window;
  }

  it('has to have a name, and is made as it was written, and is then in the list', async () => {
    const { view } = await openForm();
    button('Create').focus();
    button('Create').click();
    await settle();
    expect([view(), focused()]).toEqual(['create', 'Name']);

    await writeIn(input('Name'), 'Release');
    await pick('Status', 'Open');
    writeInstructions('Ship it');
    await writeIn(byRole('combobox', 'Tags') as HTMLInputElement, 'bug');
    await press('Enter');
    button('Create').click();
    await settles(() => expect(view()).toBe('list'));
    expect(storedAs('Release')).toMatchObject({ status: 'Open', instructions: 'Ship it', tags: ['Bug'] });
  });

  it('is begun from the page of the one it is to stand under, and leads back there', async () => {
    const parent = thread('Parent');
    const { view } = await openPage(parent);
    button('New child thread').click();
    await settles(() => expect(focused()).toBe('Name'));
    await writeIn(input('Name'), 'Child');
    button('Create').click();
    await settles(() => expect(view()).toBe('view'));
    await lists(['Child threads', 'Child']);
    expect(linksOf(parent)).toMatchObject([{ relation: 'parent_of', id: storedAs('Child').id }]);
  });

  it('keeps what was written while the page is left, but for Cancel', async () => {
    const { send, view } = await openForm();
    await writeIn(input('Name'), 'Begun');
    button('All threads').click();
    expect(view()).toBe('list');
    send({ type: 'SHOW_CREATE_FORM' });
    await settles(() => expect(input('Name').value).toBe('Begun'));
    button('Cancel').click();
    expect(view()).toBe('list');
    send({ type: 'SHOW_CREATE_FORM' });
    await settles(() => expect(input('Name').value).toBe(''));
  });

  it('is what the window opens with when it was left at it, under the same thread, and the list once it was left', async () => {
    const parent = thread('Parent');
    const first = await openPage(parent);
    button('New child thread').click();
    await settles(() => expect(focused()).toBe('Name'));
    await first.close();

    const second = await openThreads(ThreadDetail);
    expect(second.view()).toBe('create');
    await writeIn(input('Name'), 'Child');
    button('Create').click();
    await settles(() => expect(second.view()).toBe('view'));
    expect(linksOf(parent)).toMatchObject([{ relation: 'parent_of', id: storedAs('Child').id }]);
    second.send({ type: 'SHOW_CREATE_FORM' });
    await settles(() => expect(focused()).toBe('Name'));
    button('All threads').click();
    await second.close();

    expect((await openThreads(ThreadDetail)).view()).toBe('list');
  });

  it.each(['Create', 'Cancel'])('is not what the window opens with once %s led back to the thread it stands under', async (way) => {
    const parent = thread('Parent');
    const window = await openThreads(ThreadDetail);
    window.send({ type: 'VIEW_KANBAN' });
    window.send({ type: 'SELECT_THREAD', id: parent });
    await settles(() => input('Name'));
    button('New child thread').click();
    await settles(() => expect(focused()).toBe('Name'));
    await writeIn(input('Name'), 'Child');
    button(way).click();
    await settles(() => expect(window.view()).toBe('view'));
    await window.close();

    expect((await openThreads(ThreadDetail)).view(), 'but the view before').toBe('kanban');
  });
});

describe('the page of a thread', () => {
  it('saves what is changed in it', async () => {
    const id = thread('Relase', { tags: ['work'] });
    await openPage(id);
    await writeIn(input('Name'), 'Release');
    await settles(() => expect(stored(id).topic).toBe('Release'));
    writeInstructions('Ship it');
    await settles(() => expect(stored(id).instructions).toBe('Ship it'));
    await pick('Status', 'Done');
    await settles(() => expect(stored(id).status).toBe('Done'));
    button('Remove work').click();
    await settles(() => expect(stored(id).tags).toEqual([]));
  });

  it('saves what was written last when it is left at once', async () => {
    const id = thread('Relase');
    const { send } = await openPage(id);
    await writeIn(input('Name'), 'Release');
    send({ type: 'VIEW_LIST' });
    await settles(() => expect(stored(id).topic).toBe('Release'));
  });

  it('puts its name back where it was emptied', async () => {
    const id = thread('Release');
    await openPage(id);
    await writeIn(input('Name'), ' ');
    input('Name').blur();
    await settles(() => expect(input('Name').value).toBe('Release'));
    expect(stored(id).topic).toBe('Release');
  });

  it('says why something wasn’t saved, and has it still, to save with what is written next', async () => {
    const id = thread('Relase');
    await openPage(id);
    vi.spyOn(threadCommands, 'update').mockImplementation(() => {
      throw new Error('The disk is full');
    });
    await writeIn(input('Name'), 'Release');
    await settles(() => expect(alert()).toMatch(/Couldn't save the thread.*The disk is full/));
    expect(input('Name').value).toBe('Release');

    vi.restoreAllMocks();
    takeSystemErrors();
    writeInstructions('Ship it');
    await settles(() => expect(stored(id)).toMatchObject({ topic: 'Release', instructions: 'Ship it' }));
    await settles(() => expect(alert()).toBeUndefined());
  });

  it('links it with others by what they are to it, and says what can’t be', async () => {
    const [other, id] = [thread('Other'), thread('Release')];
    await openPage(id);
    const link = async (relation: string, name: string) => {
      await pick('Relationship', relation);
      button('Choose thread').click();
      await settle();
      await writeIn(document.activeElement as HTMLInputElement, name);
      await press('Enter');
    };
    button('Link thread').click();
    await settle();
    await link('Blocks', 'Other');
    await lists(['Blocks', 'Other']);
    expect(linksOf(id)).toMatchObject([{ relation: 'blocks', id: other }]);

    await menuOf(await row('Other'));
    await choose('Remove link');
    await lists([]);
    expect(linksOf(id)).toEqual([]);

    threadCommands.addLinks(other, [{ relation: 'parent_of', id }]);
    await settle();
    await link('Child', 'Other');
    await settles(() => expect(alert()).toBeTruthy());
    expect(linksOf(id).filter(({ relation }) => relation === 'parent_of')).toEqual([]);
  });

  it('has what was said in it, a line to a message until it is opened', async () => {
    const id = thread('Release');
    for (const text of ['# Plan for [the notes](/notes)\nFirst this', 'Then **that**'])
      chatCommands.addMessage({ threadId: id, text, sender: 'user' });
    await openPage(id);
    const shown = () => Array.from(document.querySelectorAll('button[aria-expanded]'), (one) => one.getAttribute('aria-label'));
    button('Messages').click();
    await settles(() => expect(shown()).toEqual(expect.arrayContaining(['Plan for the notes', 'Then that'])));
    expect(document.body.textContent).not.toContain('First this');
    button('Plan for the notes').click();
    await settles(() => expect(document.body.textContent).toContain('First this'));
  });

  it('has a menu with what is done to a thread, but for what the page shows already', async () => {
    const id = thread('Release');
    const { view } = await openPage(id);
    button('More actions').click();
    await settle();
    const offered = Array.from(document.querySelectorAll('[role="menuitem"] .truncate'), (label) => label.textContent?.trim());
    expect(offered).toEqual(['Open artifacts', 'Copy short code', 'Pin', 'Archive…', 'Delete…']);
    await choose('Pin');
    await settles(() => expect(stored(id).pinned).toBe(true));
    button('Open chat').click();
    await settles(() => expect(view()).toBe('dashboard'));
  });

  it('leads to the list once the thread is gone', async () => {
    const id = thread('Release');
    const { view } = await openPage(id);
    threadCommands.delete(id);
    await settles(() => expect(view()).toBe('list'));
  });
});

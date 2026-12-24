// Threads in a window, over the backend they have in the app: what a list shows is what its view answers, and what a person
// does to a thread is its command. For a spec in jsdom, which imports this before anything of the backend's.
import './backend-in-jsdom.ts';
import '../setup.ts';
import { vi } from 'vitest';
import type { Component } from 'vue';
import type { PackCatalogView } from '@apackdev/sdk/framework';
import { settles } from '@apackdev/sdk/testing';
import { byRole, fakePrompts, settle } from '@apackdev/sdk/testing/fe';
import { startApp, startShell, type TestShell } from '@apackdev/testing/harness';
import { threads } from '#features/threads/feature.ts';
import threadsState from '#features/threads/fe/state.ts';
import { query, transact, write } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { threadCommands, threadQueries } from '#features/threads/be/repository/index.ts';
import { addSession, addTurn } from '#features/agents/be/repository.ts';
import type { Turn } from '#features/agents/entities.ts';
import { provide } from '#generated/fe.ts';
import type { ThreadEntity } from '#features/threads/be/types.ts';
import { mount, press, unmountAll } from './page.ts';

type Sent = Parameters<TestShell['sendToSurface']>[1];
type Answers = NonNullable<Parameters<typeof fakePrompts>[0]>;
type Stored = Partial<
  Pick<
    ThreadEntity,
    'instructions' | 'status' | 'tags' | 'pinned' | 'archived' | 'timestamp' | 'lastVisitedTimestamp' | 'lastMessageTimestamp'
  >
>;

/** That no pack declares anything: what an agent makes is shown as text then */
const catalog: PackCatalogView = {
  status: () => 'ready',
  references: () => [],
  frontend: () => [],
  artifacts: () => [],
  blocks: () => [],
  dsl: () => [],
  events: () => [],
  subscribe: () => () => {},
};

/** Draws a part of the threads as a window has it, the app's main one but where it isn't, with who answers what it asks */
export async function openThreads(component: Component, props: Record<string, unknown> = {}, answers: Answers = {}, isMain = true) {
  const app = await startApp({ systems: ['threads'] });
  await app.connect();
  const prompts = fakePrompts(answers);
  const { palette } = threads.definition.surface!;
  const shell = await startShell({ surfaces: { threads: { state: threadsState, palette } }, prompts, catalog, isMain });
  const send = (event: Sent) => shell.sendToSurface('threads', event);
  await mount(component, props, (page) => provide(page, shell.stateSystem));
  await settle();
  return {
    prompts,
    /** The window's own state, by which it is laid out */
    shell,
    /** Says something to the threads of this window, as a part of it that isn't drawn here does */
    send,
    /** Which of its views the window is on */
    view: () => shell.readSurface('threads').at,
    async close() {
      unmountAll();
      shell.stop();
      await app.stop();
    },
  };
}

/** For after each spec: takes the page away, with what the window kept and what was made to fail */
export function leaveNothing(): void {
  unmountAll();
  localStorage.clear();
  vi.restoreAllMocks();
}

let made = 0;

/**
 * A thread that is there, later than the ones before it but long ago, with what is stored of it, and how far its agent is. A
 * turn that is under way as the app starts is over, so one is made once the window is open
 */
export function thread(topic: string, fields: Stored & { under?: IdOf; turn?: Turn['state'] } = {}): IdOf {
  const { under, turn, ...stored } = fields;
  return transact(() => {
    const { id } = threadCommands.create({ topic, instructions: '' });
    if (turn) {
      const session = addSession({ thread: id, provider: 'codex' });
      write(id).set('turn', addTurn({ thread: id, session, state: turn, requests: [] }));
    }
    write(id).setMany({ timestamp: ++made, lastMessageTimestamp: made, ...stored });
    if (under) threadCommands.addLinks(under, [{ relation: 'parent_of', id }]);
    return id;
  });
}

export const stored = (id: IdOf) => threadQueries.byId(id)!;

/** The one thread there is of this name, as it is stored */
export function storedAs(topic: string) {
  const all = query('Thread').pickAll();
  const found = all.filter((one) => one.topic === topic);
  if (found.length !== 1)
    throw new Error(`${found.length} threads are called "${topic}", of ${JSON.stringify(all.map((one) => one.topic))}`);
  return found[0];
}

const rowsNow = () => Array.from(document.querySelectorAll<HTMLElement>('[role="treeitem"]'));
const nameOf = (row: HTMLElement) => row.querySelector('.truncate')?.textContent?.trim();

/** The threads that are listed, by name, and the headings between them */
export const names = () => rowsNow().map(nameOf);

/** The one element among `all` that is called `name` */
function called(name: string, all: () => HTMLElement[], calledOf: (element: HTMLElement) => string | undefined): Promise<HTMLElement> {
  return settles(() => {
    const found = all().filter((one) => calledOf(one) === name);
    if (found.length !== 1) throw new Error(`${found.length} are called "${name}", of ${JSON.stringify(all().map(calledOf))}`);
    return found[0];
  });
}

/** The row of a thread, or of a heading, once it is there */
export const row = (name: string) => called(name, rowsNow, nameOf);

/** Where the name of a thread is edited in its row */
export const nameField = () => document.querySelector<HTMLInputElement>('[role="tree"] input')!;

const menuRows = () => Array.from(document.querySelectorAll<HTMLElement>('[role^="menuitem"]'));
const labelOf = (item: HTMLElement) => item.querySelector('.truncate')?.textContent?.trim();

/** What the open menu offers, by label */
export const offered = () => menuRows().map(labelOf);

/** Right clicks something and answers what its menu offers */
export async function menuOf(element: HTMLElement): Promise<(string | undefined)[]> {
  element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  await settle();
  return offered();
}

/** Chooses from the open menu, and in the menus that opens */
export async function choose(...labels: string[]): Promise<void> {
  for (const label of labels) {
    const item = await called(label, menuRows, labelOf);
    item.focus();
    item.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }));
    item.click();
    await settle();
  }
}

/** Closes the open menu, as a person who wants none of it does */
export async function closeMenu(): Promise<void> {
  document.querySelector<HTMLElement>('[role="menu"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await settle();
}

/** Chooses from the list that opens under a field, by its keys */
export async function pick(field: string, option: string): Promise<void> {
  byRole('combobox', field).focus();
  await press('ArrowDown');
  await settle();
  await press('Home');
  await settles(async () => {
    await settle();
    const at = document.querySelector('[role="option"][data-highlighted]')?.textContent ?? '';
    if (at.includes(option)) return;
    await press('ArrowDown');
    throw new Error(`"${option}" isn't reached yet, and "${at}" is`);
  });
  await press('Enter');
  await settle();
}

/** Writes in a field, in place of what it says */
export async function writeIn(field: HTMLInputElement | HTMLTextAreaElement, text: string): Promise<void> {
  field.focus();
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
}

/** Drags one thing onto another */
export async function drag(from: Element, onto: Element): Promise<void> {
  const given: Record<string, string> = {};
  const dataTransfer = {
    setData: (type: string, data: string) => (given[type] = data),
    getData: (type: string) => given[type] ?? '',
    setDragImage() {},
    get types() {
      return Object.keys(given);
    },
  };
  const send = (type: string, on: Element) =>
    on.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true }), { dataTransfer }));
  send('dragstart', from);
  await settle();
  send('dragover', onto);
  await settle();
  send('drop', onto);
  send('dragend', from);
  await settle();
}

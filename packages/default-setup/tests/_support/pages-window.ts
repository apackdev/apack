// The page of Pages in a window, over the feature as the app runs it, used as a person uses it.
import type { TiptapEditorHTMLElement } from '@tiptap/core';
import { pageSurface } from '@apackdev/sdk/fe';
import { resolveName } from '@apackdev/sdk/define';
import { fakePrompts } from '@apackdev/sdk/testing';
import { byRole, mount, press, settle } from '@apackdev/sdk/testing/fe';
import { startShell } from '@apackdev/tools/testing/harness';
import { expect } from 'vitest';
import type { Component } from 'vue';
import page from '#features/pages/page.vue';
import { startPages } from './pages.ts';

// jsdom lays nothing out, and the text editor asks where its cursor is
Object.assign(Range.prototype, { getClientRects: () => [], getBoundingClientRect: () => new DOMRect() });

/** Opens a window at the page's start. `answers` is what the person says to `confirm` and `ask` */
export async function openWindow(answers?: Parameters<typeof fakePrompts>[0]) {
  localStorage.clear();
  // What the spec asks goes the way of what the page does: this process is the window's, so no other is answered from it
  const app = await startPages({});
  const prompts = fakePrompts(answers);
  const surface = pageSurface({ ref: resolveName('pages', 'default-setup'), label: 'Pages', page, opens: ['Document'] });
  const shell = await startShell({ surfaces: { pages: surface }, prompts });
  await mount(surface.canvas as Component);
  await expect.poll(shown, { message: 'the pages are read' }).not.toBe('');
  return {
    ...app,
    prompts,
    /** Sends the page what a link to a page does, or an entry of the palette */
    send: (event: { type: string; [field: string]: unknown }) => shell.sendToSurface('pages', event),
    /** What it was asked to do, for as long as nothing in it has done that */
    waiting: () => shell.readSurface<{ command?: { name: string } }>('pages').data.command,
    /** What the header says of where the page is */
    crumbs: () =>
      (surface.chrome as unknown as { breadcrumb(of: object): readonly { label: string }[] })
        .breadcrumb(shell.readSurface('pages'))
        .map(({ label }) => label),
  };
}

export const canvas = (): HTMLElement => document.querySelector('[data-testid="page-canvas"]')!;
/** What the page says beside the tree */
export const shown = (): string => canvas().textContent!.replace(/\s+/g, ' ').trim();

export const rows = (tree = 'Pages'): HTMLElement[] => [...byRole('tree', tree).querySelectorAll<HTMLElement>('[role="treeitem"]')];
/** What a row in a folder on disk tells of its file beside the name */
export const factsOf = (row: HTMLElement): string[] =>
  [...row.querySelectorAll('[data-testid="file-facts"] > span')].map((fact) => fact.textContent!);
const nameOf = (row: HTMLElement) => row.textContent!.slice(0, row.textContent!.length - factsOf(row).join('').length).trim();
/** The names in a tree, each as deep as it stands: `Plans`, `  Now` */
export const names = (tree?: string): string[] =>
  rows(tree).map((row) => `${'  '.repeat(Number(row.getAttribute('aria-level')) - 1)}${nameOf(row)}`);
export function rowOf(name: string, tree?: string): HTMLElement {
  const row = rows(tree).find((element) => nameOf(element) === name);
  if (!row) throw new Error(`There is no row “${name}” among ${names(tree).join(', ')}`);
  return row;
}

export const click = (element: Element, given: MouseEventInit = {}): boolean =>
  element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, ...given }));

const menuItems = () => [...document.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
const labelOf = (item: HTMLElement) => item.textContent!.trim();

/** Opens the menu of a button, of a row in a tree, or of the space beside its rows, and answers what it has */
export async function openMenu(from: HTMLElement): Promise<string[]> {
  if (from.matches('[role="treeitem"], [role="tree"]'))
    from.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  else {
    from.focus();
    await press('Enter');
  }
  await settle();
  return menuItems().map(labelOf);
}

/** Chooses something from a menu, and from the ones within it, once it is there */
export async function choose(from: HTMLElement, ...labels: string[]): Promise<void> {
  await openMenu(from);
  for (const label of labels) {
    await expect.poll(() => menuItems().map(labelOf)).toContain(label);
    menuItems()
      .find((item) => labelOf(item) === label)!
      .focus();
    await press('Enter');
    await settle();
  }
}

/** Drops files from outside the app on a row, this far down it: 0 is its top, 1 its bottom */
export function dropFiles(files: File[], onto: HTMLElement, part: number): void {
  onto.getBoundingClientRect = () => new DOMRect(0, 0, 100, 20);
  for (const type of ['dragover', 'drop']) {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientY: part * 20 });
    onto.dispatchEvent(Object.assign(event, { dataTransfer: { types: ['Files'], files } }));
  }
}

/** Drags a row, with all that is chosen beside it, and lets go in the middle of another */
export function drag(from: HTMLElement, onto: HTMLElement): void {
  const dataTransfer = { types: [], files: [], setDragImage: () => {} };
  onto.getBoundingClientRect = () => new DOMRect(0, 0, 100, 20);
  for (const [type, element] of [
    ['dragstart', from],
    ['dragover', onto],
    ['drop', onto],
    ['dragend', from],
  ] as const) {
    element.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientY: 10 }), { dataTransfer }));
  }
}

/** The button that says this, among other things */
export function buttonOf(text: string, within: ParentNode = document): HTMLButtonElement {
  const found = [...within.querySelectorAll('button')].filter((button) => button.textContent!.includes(text));
  if (found.length !== 1) throw new Error(`${found.length} buttons say “${text}”`);
  return found[0];
}

export const titleField = () => byRole('textbox', 'Title') as HTMLInputElement;
export function type(field: HTMLInputElement | HTMLTextAreaElement, text: string): void {
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
}
/** The editor of the text that is open, once there is one */
export const textField = (name = 'Page text') => byRole('textbox', name) as TiptapEditorHTMLElement;

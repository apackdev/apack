// What a person does on a page with the pointer: presses, menus, and dragging, from outside the app too.
import { press, settle } from '@apackdev/sdk/testing/fe';
import { expect } from 'vitest';

export const click = (element: Element, given: MouseEventInit = {}): boolean =>
  element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, ...given }));

const menuItems = () => [...document.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
// One that says more of itself is called by its label alone
const labelOf = (item: HTMLElement) => item.getAttribute('aria-label') ?? item.textContent!.trim();
/** What the menus that are open offer, by its label */
export const offered = (): string[] => menuItems().map(labelOf);
/** What of it is on, and what can not be chosen */
export const checked = (): string[] => labelsWith('aria-checked');
export const disabled = (): string[] => labelsWith('aria-disabled');
const labelsWith = (state: string) =>
  menuItems()
    .filter((item) => item.getAttribute(state) === 'true')
    .map(labelOf);
/** What each of it says more of itself */
export const descriptions = (): string[] =>
  menuItems().map((item) => document.getElementById(item.getAttribute('aria-describedby') ?? '')?.textContent?.trim() ?? '');

/** Opens the menu of a button, of a row in a tree, or of the space beside its rows, and answers what it has */
export async function openMenu(from: HTMLElement): Promise<string[]> {
  if (from.matches('[role="treeitem"], [role="tree"]'))
    from.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  else {
    from.focus();
    await press('Enter');
  }
  await settle();
  return offered();
}

/** Opens the menu of a right click on something, and answers what it has */
export async function rightClick(from: HTMLElement): Promise<string[]> {
  from.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  await settle();
  return offered();
}

/** Chooses something from a menu, and from the ones within it, once it is there */
export async function choose(from: HTMLElement, ...labels: string[]): Promise<void> {
  await openMenu(from);
  await take(...labels);
}

/** Chooses something from the menu that is open, and from the ones within it */
export async function take(...labels: string[]): Promise<void> {
  for (const label of labels) {
    await expect.poll(offered).toContain(label);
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

/** Drags a row, with all that is chosen beside it, and lets go in the middle of another. Answers what it carried, by its type */
export function drag(from: HTMLElement, onto: HTMLElement): Record<string, string> {
  const carried: Record<string, string> = {};
  const setData = (type: string, data: string) => void (carried[type] = data);
  const dataTransfer = { types: [], files: [], setData, setDragImage: () => {} };
  onto.getBoundingClientRect = () => new DOMRect(0, 0, 100, 20);
  for (const [type, element] of [
    ['dragstart', from],
    ['dragover', onto],
    ['drop', onto],
    ['dragend', from],
  ] as const) {
    element.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientY: 10 }), { dataTransfer }));
  }
  return carried;
}

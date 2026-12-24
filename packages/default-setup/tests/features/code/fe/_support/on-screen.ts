// What a panel of Code shows, and what a person does on it: its rows, its buttons and its fields are found as a person finds
// them, by their names.
import { settle } from '@apackdev/sdk/testing/fe';
import { button } from '../../../../_support/page.ts';

/** What is said on the page, with its spaces as they are seen */
export const said = () => (document.body.textContent ?? '').replace(/\s+/g, ' ').trim();
/** What one part of the page says, or nothing where it isn't there */
export const saidBy = (id: string) => byTestId(id)?.textContent?.replace(/\s+/g, ' ').trim();
export const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);

/** Presses a button, and waits until what that does is drawn */
export async function pressButton(name: string): Promise<void> {
  button(name).click();
  await settle();
}

const rowsOf = (tree: string) => [...document.querySelectorAll<HTMLElement>(`[role="tree"][aria-label="${tree}"] [role="treeitem"]`)];
const nameOf = (row: HTMLElement) => row.querySelector('.truncate')?.textContent?.trim();

/** What the rows under a name are called, in their order */
export const rows = (tree: string) => rowsOf(tree).map(nameOf);

export function row(tree: string, name: string): HTMLElement {
  const found = rowsOf(tree).filter((one) => nameOf(one) === name);
  if (found.length !== 1) throw new Error(`${found.length} rows of ${tree} are called "${name}", of ${JSON.stringify(rows(tree))}`);
  return found[0]!;
}

/** A button at the end of a row */
export function buttonOf(tree: string, name: string, label: string): HTMLButtonElement {
  const buttons = [...row(tree, name).querySelectorAll('button')];
  const found = buttons.find((one) => one.getAttribute('aria-label') === label);
  if (!found)
    throw new Error(`"${name}" offers ${JSON.stringify(buttons.map((one) => one.getAttribute('aria-label')))}, and not "${label}"`);
  return found;
}

const menuItems = () => [...document.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
const labelOf = (item: HTMLElement) => item.querySelector('.truncate')?.textContent?.trim();

/** What the open menu offers */
export const offered = () => menuItems().map(labelOf);

/** Right clicks a row, and answers what its menu offers */
export async function menuOf(tree: string, name: string): Promise<(string | undefined)[]> {
  row(tree, name).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  await settle();
  return offered();
}

/** Chooses from the open menu */
export async function choose(label: string): Promise<void> {
  const item = menuItems().find((one) => labelOf(one) === label);
  if (!item) throw new Error(`the menu offers ${JSON.stringify(offered())}, and not "${label}"`);
  item.click();
  await settle();
}

/** Writes in a field, in place of what it says */
export async function writeIn(field: HTMLElement | null, text: string): Promise<void> {
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) throw new Error('there is no such field');
  field.focus();
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
}

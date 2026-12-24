// The surface of Pages as a person meets it: its tree and the page that is open.
import type { Locator, Page } from '@playwright/test';

export const PAGES = 'default-setup/pages';

/** The part of the window that Pages has, over the chat */
export const canvasOf = (page: Page): Locator => page.getByRole('region', { name: 'Pages Canvas', exact: true });
/** What stands beside the page that is open: the tree, a button for a new page and the trash */
export const panelOf = (page: Page): Locator => page.getByRole('navigation', { name: 'Pages', exact: true });
export const treeOf = (page: Page): Locator => page.getByRole('tree', { name: 'Pages' });
export const rowOf = (page: Page, name: string): Locator => treeOf(page).getByRole('treeitem', { name });
/** How far the tree ends above the end of the panel, in pixels. It is under 0 where it ends below, out of sight */
export const roomUnderTree = (page: Page): Promise<number> =>
  treeOf(page).evaluate((tree) => {
    let panel = tree.parentElement!;
    while (getComputedStyle(panel).overflowY !== 'auto') panel = panel.parentElement!;
    return Math.round(panel.getBoundingClientRect().bottom - tree.getBoundingClientRect().bottom);
  });
export const titleOf = (page: Page): Locator => page.getByRole('textbox', { name: 'Title', exact: true });
export const textOf = (page: Page): Locator => page.getByRole('textbox', { name: 'Text of the page', exact: true });

// The surface of Pages as a person meets it: its tree and the page that is open.
import type { Locator, Page } from '@playwright/test';

export const PAGES = 'default-setup/pages';

/** What stands beside the page that is open: the tree, a button for a new page and the trash */
export const panelOf = (page: Page): Locator => page.getByRole('navigation', { name: 'Pages', exact: true });
export const treeOf = (page: Page): Locator => page.getByRole('tree', { name: 'Pages' });
export const rowOf = (page: Page, name: string): Locator => treeOf(page).getByRole('treeitem', { name });
export const titleOf = (page: Page): Locator => page.getByRole('textbox', { name: 'Title', exact: true });
export const textOf = (page: Page): Locator => page.getByRole('textbox', { name: 'Text of the page', exact: true });

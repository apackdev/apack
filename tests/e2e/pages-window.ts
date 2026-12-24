// The surface of Pages as a person meets it: its tree and the page that is open.
import type { Locator, Page } from '@playwright/test';

export const PAGES = 'default-setup/pages';

export const treeOf = (page: Page): Locator => page.getByRole('tree', { name: 'Pages' });
export const rowOf = (page: Page, name: string): Locator => treeOf(page).getByRole('treeitem', { name });
export const titleOf = (page: Page): Locator => page.getByRole('textbox', { name: 'Title', exact: true });
export const textOf = (page: Page): Locator => page.getByRole('textbox', { name: 'Text of the page', exact: true });

// Flows and Scripts as a person uses them in the real app: an example that is turned on and tried, a flow of their own made with
// the keyboard alone, and a shipped action that is tried, changed, seen beside what ships, and put back.
import type { Locator, Page } from '@playwright/test';
import { test, expect, type AppDriver } from '@apackdev/tools/testing';

const SCRIPTS = 'default-setup/scripts';

const flowOf = (page: Page, name: string) => page.getByRole('tree', { name: 'Flows' }).getByRole('treeitem', { name });
/** A card of the flow that is open. Its name goes on with how it went, once it ran */
const card = (page: Page, name: string) => page.locator('button[aria-keyshortcuts]').filter({ hasText: name });
/** Which run the cards show, and how it went */
const ran = (page: Page) => page.getByRole('status').filter({ hasText: 'Open run' });
/** What opens the menu of the flow or the script that is open. The window's header has one of that name too */
const moreActions = (page: Page, name: string) =>
  page.getByRole('region', { name, exact: true }).getByRole('button', { name: 'More actions' });

/** Opens a script from the list. The page is where it was left, which is a script where another file had one open */
async function openScript(app: AppDriver, page: Page, name: string) {
  await app.navigate(SCRIPTS);
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('button', { name: 'Scripts' }).click();
  await page
    .getByRole('tree', { name: 'Scripts' })
    .getByRole('treeitem', { name: new RegExp(`^${name}`) })
    .click();
}

/** Chooses a command by its name, as somebody does who sees no button for it. It is listed with whose it is */
async function command(page: Page, name: string, of?: string) {
  await page.keyboard.press('ControlOrMeta+k');
  await expect(page.getByRole('combobox', { name: 'Search everything' })).toBeFocused();
  await page.keyboard.type(name);
  await expect(page.getByRole('option').first()).toHaveAccessibleName(of ? `${name}, ${of}` : name);
  await page.keyboard.press('Enter');
}

/** Goes on with Tab until this has the keyboard, as somebody without a mouse gets to it */
async function tabTo(page: Page, field: Locator) {
  await expect(field).toBeVisible();
  for (let stops = 0; stops < 40; stops++) {
    if (await field.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  await expect(field, 'Tab gets there').toBeFocused();
}

test('an example is turned on, and tried with what may happen: each of its steps says what it did', async ({ appPage }) => {
  await command(appPage, 'Go to Flows');
  const example = flowOf(appPage, 'Tell me when an agent fails');
  await example.getByRole('switch').click();
  await expect(example.getByRole('switch')).toBeChecked();
  await example.click();

  await appPage.getByRole('button', { name: 'Run now' }).click();
  const asked = appPage.getByRole('dialog', { name: 'Run now' });
  await asked.getByRole('combobox', { name: 'Outcome' }).click();
  await appPage.getByRole('option', { name: 'Failed' }).click();
  await asked.getByRole('textbox', { name: 'Error' }).fill('No tokens are left');
  await asked.getByRole('button', { name: 'Run', exact: true }).click();

  await expect(ran(appPage)).toContainText('Done');
  await expect(ran(appPage)).toContainText('Run manually');
  // The cards are longer than their place, and are followed to the last one that was taken
  await expect(card(appPage, 'Tell me')).toBeInViewport();
  const panel = appPage.getByRole('complementary', { name: 'Step details' });
  await card(appPage, 'How did it end?').click();
  await expect(panel).toContainText('It failed');
  await card(appPage, 'Tell me').click();
  await expect(panel).toContainText('No tokens are left');
  await appPage.getByRole('switch', { name: 'Enabled' }).click();
  await expect(appPage.getByRole('switch', { name: 'Enabled' })).not.toBeChecked();
});

test('a flow is made with the keyboard alone, and says at its step why it can’t go on', async ({ app, appPage }) => {
  const { keyboard } = appPage;
  /** Finds one of a list by what it is called */
  const pick = async (words: string) => {
    await keyboard.press('Enter');
    await expect(appPage.getByRole('option').first()).toBeVisible();
    await keyboard.type(words);
    await keyboard.press('Enter');
  };
  const field = (name: string) => appPage.getByRole('textbox', { name, exact: true });

  await app.navigate('default-setup/pages');
  await command(appPage, 'New flow', 'Flows');
  await expect(field('Name')).toBeFocused();
  await keyboard.type('Greet who writes');

  await tabTo(appPage, appPage.getByRole('combobox', { name: 'Event' }));
  await pick('you sent a message');
  await keyboard.press('Escape');
  await tabTo(appPage, appPage.getByRole('button', { name: 'Add a step after You sent a message' }));
  await pick('branch');
  await keyboard.press('Enter');
  await expect(field('Branch 1 name')).toBeFocused();
  await keyboard.type('Hello');
  await tabTo(appPage, appPage.getByRole('combobox', { name: 'Value to compare' }));
  await pick('text');
  await tabTo(appPage, field('Compared with'));
  await keyboard.type('hello');
  await keyboard.press('Escape');
  await tabTo(appPage, appPage.getByRole('button', { name: 'Add a step to Hello' }));
  await pick('model');
  await keyboard.press('Enter');
  await tabTo(appPage, field('What to ask'));
  await keyboard.type('Greet them');
  await keyboard.press('ControlOrMeta+s');
  await expect(appPage.getByRole('button', { name: 'Save' })).toBeDisabled();

  await keyboard.press('ControlOrMeta+Enter');
  const asked = appPage.getByRole('dialog', { name: 'Run now' });
  await tabTo(appPage, asked.getByRole('textbox', { name: 'Text', exact: true }));
  await keyboard.press('ControlOrMeta+a');
  await keyboard.type('hello');
  await tabTo(appPage, asked.getByRole('button', { name: 'Run', exact: true }));
  await keyboard.press('Enter');
  // Nobody gave the app a key for this model
  await expect(ran(appPage)).toContainText('Failed');

  await moreActions(appPage, 'Greet who writes').click();
  await appPage.getByRole('menuitem', { name: 'Delete…' }).click();
  await appPage.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(flowOf(appPage, 'Tell me when an agent fails')).toBeVisible();
  await expect(flowOf(appPage, 'Greet who writes')).toHaveCount(0);
});

test('an action is tried, and its answer can be seen below a form that is longer than its place', async ({ app, appPage }) => {
  await openScript(app, appPage, 'Find rows');
  const tryIt = appPage.getByRole('button', { name: 'Run', exact: true });
  const side = appPage.getByRole('complementary', { name: 'Run', exact: true });
  await tryIt.click();
  await side.getByRole('combobox', { name: 'Type' }).click();
  await appPage.getByRole('option').first().click();
  await tryIt.click();
  await expect(side.getByText(/^Done after/)).toBeInViewport();
});

test('a shipped action is changed, seen beside what ships, and put back', async ({ app, appPage }) => {
  await openScript(app, appPage, 'Notify');
  /** What stands beside the name of the script that is open: the list behind it says the same, unseen */
  const origin = (words: string) => appPage.getByText(words, { exact: true }).filter({ visible: true });
  await expect(origin('Built-in')).toBeVisible();
  await appPage.getByRole('textbox', { name: 'Code of Notify' }).focus();
  await appPage.keyboard.press('ControlOrMeta+a');
  await appPage.keyboard.insertText("services.flows.notify(params.title.toUpperCase(), 'Mine');");
  await appPage.keyboard.press('ControlOrMeta+s');
  await expect(origin('Edited')).toBeVisible();

  await appPage.getByRole('button', { name: 'Changes' }).click();
  const diff = appPage.locator('.monaco-diff-editor');
  await expect(diff).toContainText('params.text');
  await expect(diff).toContainText('toUpperCase');

  await moreActions(appPage, 'Notify').click();
  await appPage.getByRole('menuitem', { name: 'Reset…' }).click();
  await appPage.getByRole('alertdialog').getByRole('button', { name: 'Reset' }).click();
  await expect(origin('Built-in')).toBeVisible();
  await expect(appPage.locator('.editor-frame .view-lines').first()).toContainText('params.text');
});

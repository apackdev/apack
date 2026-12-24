// What shows only once something was pressed or typed: a page inside a surface, a panel with something in it. What says that
// it opens a menu, a list or a popover, or ends with "…", needs no line here. One for a surface the app hasn't is passed over.
import type { Page } from '@playwright/test';
import { composerIn, type LookData } from './data.ts';

export interface Scene {
  /** The surface it is on, a page of Settings (`settings/<page>`), or `everywhere` */
  at: string;
  name: string;
  /** From the surface or the page as it opens */
  open(page: Page, data: LookData): Promise<unknown>;
  /** Whether what it shows has menus of its own to look at */
  opensMore?: boolean;
  /** It is about the chat, which has the whole window then */
  isChat?: boolean;
  /** Ends what Escape doesn't */
  leave?(page: Page): Promise<unknown>;
}

/** As long as something is waited for that is on its way, on a machine with other work */
export const SOON = { timeout: 15_000 };

type Name = string | RegExp;

/** What has this name and can be pressed. The first of several, which is the surface's: the chat comes after it */
const press = (page: Page, name: Name) =>
  page
    .getByRole('button', { name, exact: true })
    .or(page.getByRole('radio', { name, exact: true }))
    .first()
    .click(SOON);

/** A row of a list or of a tree, whichever the screen has */
const rowOf = (page: Page, name: Name) => page.getByRole('row', { name }).or(page.getByRole('treeitem', { name })).first();

/** Opens a row as its keys do: a press that opens some rows only chooses others */
async function openRow(page: Page, name: Name) {
  await rowOf(page, name).click(SOON);
  await page.keyboard.press('Enter');
}

/** Types into a field, in the place of what it says */
async function type(page: Page, name: Name, text: string) {
  const field = page
    .getByRole('textbox', { name })
    .or(page.getByRole('searchbox', { name }))
    .or(page.getByRole('combobox', { name }))
    .first();
  await field.fill('', SOON);
  await field.pressSequentially(text);
}

async function palette(page: Page, text: string, keys = 'ControlOrMeta+k') {
  await page.keyboard.press(keys);
  await page.getByRole('dialog').waitFor(SOON);
  await page.keyboard.type(text);
}

/** Loads the window again, which greets whoever has not been through the first start. Nobody has in a fresh app */
async function startAgain(page: Page) {
  await page.reload();
  await page.getByRole('dialog').waitFor({ timeout: 60_000 });
}

/** Leaves the first start as it is, for the next window to begin again */
const endFirstStart = (page: Page) => page.evaluate(() => (window as unknown as { __disableOnboardingUI(): void }).__disableOnboardingUI());

/** What the app says in the corner of the window */
const notices = (page: Page) => page.getByRole('region', { name: 'Notifications' });

const CONVERSATION = 'Find a station however its name is typed';

/** Shows a conversation in the chat, by what its thread is about, and waits for what was said in it */
async function openChat(page: Page, topic: string, said = topic) {
  await press(page, 'List');
  await rowOf(page, topic).click(SOON);
  await page.locator('[data-message-id]').filter({ hasText: said }).first().waitFor(SOON);
}
const openConversation = (page: Page) => openChat(page, CONVERSATION, 'finds nothing');

/** Shows the threads that are open as tabs over the chat, or puts them away again */
async function showTabs(page: Page) {
  await page.getByRole('button', { name: /show its artifacts$/ }).click({ ...SOON, button: 'right' });
  await page.getByRole('menuitemcheckbox', { name: 'Tabs over the chat' }).click(SOON);
}

/** Writes in the message that comes next */
async function write(page: Page, text: string) {
  await composerIn(page).click(SOON);
  await page.keyboard.type(text);
}
const emptyMessage = (page: Page) => composerIn(page).fill('');

/** Words of a text that can be written in. A message in the chat is one that can't, and may hold the same words */
const inText = (page: Page, words: string) => page.locator('.ProseMirror[contenteditable="true"]').getByText(words);

/** Opens a page from the tree beside it */
async function openPage(page: Page, title: string, holds: string) {
  await page.getByRole('treeitem', { name: title }).click(SOON);
  await inText(page, holds).waitFor(SOON);
}
const openText = (page: Page) => openPage(page, 'How a tide is worked out', 'harmonic constants');

/** Opens the page with a picture, and chooses the picture */
async function choosePicture(page: Page) {
  await openPage(page, 'What the harbour office said', 'chart datum');
  await page.locator('.ProseMirror img').first().click(SOON);
  await page.getByRole('button', { name: 'View image' }).waitFor(SOON);
}

/** Opens a file of the project from Code's explorer, in a tab that stays */
async function openFile(page: Page, folder: string, file: string) {
  await press(page, 'Explorer');
  const row = page.getByRole('treeitem', { name: file });
  if (!(await row.isVisible())) {
    await page.getByRole('treeitem', { name: folder }).first().click(SOON);
    await page.keyboard.press('ArrowRight');
  }
  await row.dblclick(SOON);
  await page.locator('.monaco-editor, .ProseMirror').first().waitFor(SOON);
}

/** Opens a step of the flow that is shown. Of a tall one only some are in sight */
async function openStep(page: Page) {
  const steps = page.locator('.vue-flow__node');
  await steps.first().waitFor(SOON);
  const inSight = await steps.evaluateAll((all) =>
    all.findIndex((step) => {
      const { left, top, width, height } = step.getBoundingClientRect();
      return step.contains(document.elementFromPoint(left + width / 2, top + height / 2));
    }),
  );
  await steps.nth(Math.max(inSight, 0)).dblclick(SOON);
}

/** Shows everything about the first of the rows that Developer has of the actions */
async function openFirstRow(page: Page) {
  await openRow(page, /^Action/);
  await page.getByRole('grid').getByRole('row').nth(1).click(SOON);
}

/** Opens the page made for it in the in-app browser, which draws it over the window: a picture has what is around it */
async function openSite(page: Page, data: LookData) {
  await type(page, /address/i, data.page);
  await page.keyboard.press('Enter');
  await page.getByText('Tides at Brest').first().waitFor(SOON);
}

/** Opens a terminal in Code's panel, and answers what draws it once it can be typed into */
async function openTerminal(page: Page) {
  // The panel goes on drawing the one it has until the new one is there
  const drawn = await page.locator('[data-apack-terminal]').evaluateAll((all) => all.map((one) => one.getAttribute('data-apack-terminal')));
  await press(page, 'New Terminal');
  const others = drawn.map((id) => `:not([data-apack-terminal="${id}"])`).join('');
  const terminal = page.locator(`[data-apack-terminal][data-terminal-drawn]${others}`);
  await terminal.locator('textarea').focus(SOON);
  return terminal;
}

/** Has a program in a terminal say that it waits for the person, who goes to see what does */
async function haveProgramWait(page: Page) {
  await openTerminal(page);
  const says = (state: string) => `printf "\\033]7501;state=${state}\\033\\\\"`;
  await page.keyboard.type(`sh -c '${says('blocked:kind=permission')}; read go; ${says('working')}'\n`);
  await page.getByRole('button', { name: /^Needs you: \d+ waiting/ }).click(SOON);
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /permission/i })
    .first()
    .waitFor(SOON);
}

/** Lets it go on, after which it waits no more */
async function goOn(page: Page) {
  await page.keyboard.press('Escape');
  await page.locator('[data-apack-terminal][data-terminal-drawn]').last().locator('textarea').focus(SOON);
  await page.keyboard.press('Enter');
  await foldTerminals(page);
}

/** In a narrow window an open terminal leaves the lists over it no height */
const foldTerminals = (page: Page) => press(page, 'TERMINAL');

/** Gives a command other keys, on the page that lists them */
async function record(page: Page, command: string, keys: string) {
  await press(page, new RegExp(`^${command}: `));
  await page.keyboard.press(keys);
}

/** Has a shell write in each of the sixteen colours, and on eight of them */
const ALL_COLORS = `sh -c 'for c in 0 1 2 3 4 5 6 7; do printf "\\033[3%smplain %s \\033[9%smbright %s \\033[4%smground %s\\033[0m\\n" $c $c $c $c $c $c; done'`;

export const SCENES: readonly Scene[] = [
  { at: 'everywhere', name: 'palette', open: (page) => palette(page, '') },
  { at: 'everywhere', name: 'palette, something found', open: (page) => palette(page, 'station') },
  { at: 'everywhere', name: 'palette, commands', open: (page) => palette(page, '>') },
  { at: 'everywhere', name: 'palette, nothing found', open: (page) => palette(page, 'xyzzy') },
  { at: 'everywhere', name: 'first start', open: startAgain, leave: endFirstStart },
  {
    at: 'everywhere',
    name: 'first start, after the letter',
    async open(page) {
      await startAgain(page);
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ ...SOON, state: 'detached' });
    },
    leave: endFirstStart,
  },

  { at: 'default-setup/threads', name: 'board', open: (page) => press(page, 'Board'), opensMore: true },
  { at: 'default-setup/threads', name: 'dashboard', open: (page) => press(page, 'Dashboard'), opensMore: true },
  { at: 'default-setup/threads', name: 'new', open: (page) => press(page, 'New thread'), opensMore: true },
  {
    at: 'default-setup/threads',
    name: 'one',
    async open(page) {
      const row = rowOf(page, CONVERSATION);
      await row.hover(SOON);
      await row.getByRole('button', { name: 'Details' }).click(SOON);
    },
    opensMore: true,
  },
  { at: 'default-setup/threads', name: 'conversation', open: openConversation, isChat: true, opensMore: true },
  {
    at: 'default-setup/threads',
    name: 'conversation, its artifacts',
    async open(page) {
      await openConversation(page);
      await page
        .getByRole('button', { name: /show its artifacts$/ })
        .first()
        .click(SOON);
    },
    isChat: true,
    opensMore: true,
  },
  {
    at: 'default-setup/threads',
    name: 'conversation, all threads beside it',
    async open(page) {
      await openConversation(page);
      await press(page, 'Threads beside the chat');
      // Its headings are shut at first, and stay as they were left
      for (const name of ['Today', 'Pinned']) {
        await page.getByRole('treeitem', { name }).first().waitFor(SOON);
        const shut = page.getByRole('treeitem', { name, expanded: false }).first();
        if (await shut.isVisible()) await shut.click(SOON);
      }
    },
    isChat: true,
    opensMore: true,
    leave: (page) => press(page, 'Threads beside the chat'),
  },
  {
    at: 'default-setup/threads',
    name: 'conversation, tabs over it',
    async open(page) {
      await openConversation(page);
      await showTabs(page);
    },
    isChat: true,
    opensMore: true,
    leave: showTabs,
  },
  {
    at: 'default-setup/threads',
    name: 'a flow asks',
    open: (page) => openChat(page, 'Add the station of Roscoff', 'May it be added'),
    isChat: true,
  },
  {
    at: 'default-setup/threads',
    name: 'a flow was answered',
    open: (page) => openChat(page, 'Add the station of Concarneau', 'May it be added'),
    isChat: true,
  },
  ...Object.entries({
    'agent asks to run a command': 'read src/search.ts',
    'agent asks a question': 'ask Which name',
    'agent hands over a plan': 'plan Fold both',
    'agent at work': 'think Two names',
  }).map(([name, topic]): Scene => ({ at: 'default-setup/threads', name, open: (page) => openChat(page, topic), isChat: true })),

  { at: 'default-setup/threads', name: 'message, commands', open: (page) => write(page, '/'), leave: emptyMessage },
  { at: 'default-setup/threads', name: 'message, references', open: (page) => write(page, 'Look at #'), leave: emptyMessage },

  ...Object.entries({
    explorer: 'Explorer',
    search: 'Search',
    'source control': /^Commit/,
    'pull request': /^Pull Request/,
    prompts: 'Prompts',
    actions: 'Actions',
  }).map(([name, panel]): Scene => ({ at: 'default-setup/code', name, open: (page) => press(page, panel), opensMore: true })),
  {
    at: 'default-setup/code',
    name: 'search, something found',
    async open(page) {
      await press(page, 'Search');
      await type(page, 'Search in files', 'station');
      await page
        .getByText(/^\d+ results?/)
        .first()
        .waitFor(SOON);
    },
  },
  { at: 'default-setup/code', name: 'file', open: (page) => openFile(page, 'src', 'stations.ts'), opensMore: true },
  {
    at: 'default-setup/code',
    name: 'file, find',
    async open(page) {
      await openFile(page, 'src', 'stations.ts');
      await page.locator('.monaco-editor').first().click(SOON);
      await page.keyboard.press('ControlOrMeta+f');
      await page.keyboard.type('name');
    },
  },
  { at: 'default-setup/code', name: 'markdown', open: (page) => openFile(page, 'docs', 'design.md'), opensMore: true },
  {
    at: 'default-setup/code',
    name: 'changes of a file',
    async open(page) {
      await press(page, /^Commit/);
      // In the panel: the file may be open in a tab, too
      await page.getByRole('complementary').getByText('design.md').first().click(SOON);
      await page.locator('.monaco-diff-editor').waitFor(SOON);
    },
    opensMore: true,
  },
  ...['COMMITS', 'STASHES', 'WORKTREES'].map((section): Scene => ({
    at: 'default-setup/code',
    name: `source control, ${section.toLowerCase()}`,
    async open(page) {
      await press(page, /^Commit/);
      await press(page, new RegExp(`^${section}`));
    },
    opensMore: true,
    leave: (page) => press(page, new RegExp(`^${section}`)),
  })),
  {
    at: 'default-setup/code',
    name: 'terminal',
    async open(page) {
      const terminal = await openTerminal(page);
      await page.keyboard.type(`git --no-pager log --oneline --graph --all --color; ${ALL_COLORS}\n`);
      await terminal
        .getByText('plain 7')
        .last()
        .waitFor({ ...SOON, state: 'attached' });
    },
    leave: foldTerminals,
  },
  { at: 'default-setup/code', name: 'go to a file', open: (page) => palette(page, 'station', 'ControlOrMeta+p') },
  { at: 'default-setup/code', name: 'needs you', open: haveProgramWait, leave: goOn },

  { at: 'default-setup/browser', name: 'page', open: openSite, opensMore: true },
  {
    at: 'default-setup/browser',
    name: 'address',
    async open(page, data) {
      await openSite(page, data);
      await page.getByRole('combobox', { name: 'Address' }).click(SOON);
    },
  },
  {
    at: 'default-setup/browser',
    name: 'find',
    async open(page, data) {
      await openSite(page, data);
      await page.keyboard.press('ControlOrMeta+f');
      await page.keyboard.type('high');
    },
  },

  {
    at: 'default-setup/flows',
    name: 'one',
    async open(page) {
      await page.getByText('Command Listener', { exact: true }).first().dblclick(SOON);
      await page.locator('.vue-flow__node').first().waitFor(SOON);
    },
    opensMore: true,
  },
  {
    at: 'default-setup/flows',
    name: 'step',
    async open(page) {
      await page.getByText('Command Listener', { exact: true }).first().dblclick(SOON);
      await openStep(page);
    },
    opensMore: true,
  },
  { at: 'default-setup/actions', name: 'one', open: (page) => page.locator('tbody tr button').first().click(SOON), opensMore: true },
  { at: 'default-setup/actions', name: 'new', open: (page) => press(page, 'New Action'), opensMore: true },
  { at: 'default-setup/prompts', name: 'one', open: (page) => page.locator('tbody tr button').first().click(SOON), opensMore: true },
  { at: 'default-setup/prompts', name: 'new', open: (page) => press(page, 'New Prompt'), opensMore: true },

  { at: 'default-setup/pages', name: 'one', open: openText, opensMore: true },
  {
    at: 'default-setup/pages',
    name: 'one, a word chosen',
    async open(page) {
      await openText(page);
      await inText(page, 'harmonic constants').dblclick(SOON);
      await page.getByRole('button', { name: 'Bold' }).waitFor(SOON);
    },
    opensMore: true,
  },
  {
    at: 'default-setup/pages',
    name: 'one, find',
    async open(page) {
      await openText(page);
      await inText(page, 'harmonic constants').click(SOON);
      await page.keyboard.press('ControlOrMeta+f');
      await page.keyboard.type('station');
    },
  },
  { at: 'default-setup/pages', name: 'picture', open: choosePicture },
  {
    at: 'default-setup/pages',
    name: 'picture, in full',
    async open(page) {
      await choosePicture(page);
      await press(page, 'View image');
      await page.getByRole('dialog').waitFor(SOON);
    },
  },
  {
    at: 'default-setup/pages',
    name: 'search',
    async open(page) {
      await page.getByRole('searchbox', { name: 'Search pages' }).first().click(SOON);
      await page.keyboard.type('station');
      await page.locator('mark').first().waitFor(SOON);
    },
  },
  { at: 'default-setup/pages', name: 'new', open: (page) => press(page, 'New page'), opensMore: true },
  {
    at: 'default-setup/pages',
    name: 'menu of the space under them',
    async open(page) {
      const tree = page.getByRole('tree', { name: 'Pages' });
      const { height } = (await tree.boundingBox(SOON))!;
      await tree.click({ ...SOON, button: 'right', position: { x: 60, y: height - 8 } });
      await page.getByRole('menuitem', { name: 'Page', exact: true }).waitFor(SOON);
    },
  },

  { at: 'host/developer', name: 'rows', open: (page) => openRow(page, /^Action/), opensMore: true },
  { at: 'host/developer', name: 'one row', open: openFirstRow },
  {
    at: 'host/developer',
    name: 'one row, a notice',
    async open(page) {
      await openFirstRow(page);
      await press(page, 'Copy the ID');
      await notices(page).getByRole('button', { name: 'Dismiss' }).waitFor(SOON);
    },
    // It may have gone by itself
    leave: (page) =>
      notices(page)
        .getByRole('button', { name: 'Dismiss' })
        .click({ timeout: 1_000 })
        .catch(() => {}),
  },
  { at: 'host/developer', name: 'query', open: (page) => press(page, 'Query'), opensMore: true },
  {
    at: 'host/developer',
    name: 'query, what it returned',
    async open(page) {
      await press(page, 'Query');
      await press(page, /^Run/);
      await page.getByRole('grid').waitFor(SOON);
    },
  },
  { at: 'host/developer', name: 'transaction', open: (page) => press(page, 'Transaction') },
  { at: 'host/developer', name: 'logs', open: (page) => press(page, 'Logs'), opensMore: true },

  { at: 'settings/application', name: 'search', open: (page) => type(page, 'Search settings', 'terminal') },
  { at: 'settings/application', name: 'search, nothing found', open: (page) => type(page, 'Search settings', 'xyzzy') },
  {
    at: 'settings/shortcuts',
    name: 'search',
    open: (page) => type(page, 'Search commands and keys', 'tab'),
    leave: (page) => type(page, 'Search commands and keys', ''),
  },
  { at: 'settings/shortcuts', name: 'recording', open: (page) => press(page, /^Go to a file: /) },
  {
    at: 'settings/shortcuts',
    name: 'the same keys twice',
    open: (page) => record(page, 'Go to a file', 'ControlOrMeta+s'),
    leave: (page) => record(page, 'Go to a file', 'ControlOrMeta+p'),
  },
  { at: 'settings/packs', name: 'one', open: (page) => press(page, /^Default/), opensMore: true },
  {
    at: 'settings/help',
    name: 'one',
    open: (page) => page.locator('[data-settings-page]').getByRole('listitem').getByRole('button').first().click(SOON),
    leave: (page) => press(page, 'Back'),
  },
];

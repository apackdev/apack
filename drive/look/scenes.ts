// What shows only once something was pressed or typed: a page inside a surface, a panel with something in it. What says that
// it opens a menu, a list or a popover, or ends with "…", needs no line here. One for a surface the app hasn't is passed over.
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { composerIn, dismiss, notices, type LookData } from './data.ts';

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
  leave?(page: Page, data: LookData): Promise<unknown>;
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

/** Opens the palette, types into it, and waits for what it finds of some features */
async function palette(page: Page, text: string, { keys = 'ControlOrMeta+k', finds = [] as string[] } = {}) {
  await page.keyboard.press(keys);
  await page.getByRole('dialog').waitFor(SOON);
  await page.keyboard.type(text);
  for (const name of finds) await page.getByRole('dialog').getByRole('group', { name, exact: true }).waitFor(SOON);
}

/** What is between the surface and the chat. A press on it shuts the chat */
const divider = (page: Page) => page.getByRole('separator', { name: 'Resize main area' });

/** Loads the window again, which greets whoever has not been through the first start. Nobody has in a fresh app */
async function startAgain(page: Page) {
  await page.reload();
  await page.getByRole('dialog').waitFor({ timeout: 60_000 });
}

/** Leaves the first start as it is, for the next window to begin again */
const endFirstStart = (page: Page) => page.evaluate(() => (window as unknown as { __disableOnboardingUI(): void }).__disableOnboardingUI());

/** A tab by its name, after which some say more: that it is pinned, or not saved */
const tabOf = (page: Page, name: string) => page.getByRole('tab', { name: new RegExp(`^${name}(,|$)`) }).first();

/** Does something with a tab from its menu, or from a menu in that one */
async function fromTab(page: Page, tab: string, ...rows: string[]) {
  await tabOf(page, tab).click({ ...SOON, button: 'right' });
  for (const name of rows) {
    const row = page.getByRole('menuitem', { name, exact: true }).or(page.getByRole('menuitemcheckbox', { name, exact: true }));
    await row.click(SOON);
  }
}

/** Puts a tab in a group of its own, and gives it a name */
async function startGroup(page: Page, tab: string, name: string) {
  await fromTab(page, tab, 'Add to group', 'New group');
  await page.getByRole('textbox', { name: 'Group name' }).fill(name, SOON);
  await page.keyboard.press('Enter');
  await page
    .getByRole('menu')
    .first()
    .waitFor({ ...SOON, state: 'detached' });
}

/** Closes every tab the surface has, and drops what was typed into it. The chat may have tabs as well */
async function closeTabs(page: Page) {
  const tab = page.locator('[role="tab"][data-tab]:not(section[aria-label="Chat"] *)').first();
  while (await tab.isVisible()) {
    const id = await tab.getAttribute('data-tab');
    const isUnsaved = (await tab.getAttribute('aria-label'))?.includes('not saved');
    await tab.focus(SOON);
    await page.keyboard.press('Delete');
    if (isUnsaved) await dropWhatWasTyped(page);
    await page.locator(`[role="tab"][data-tab="${id}"]`).waitFor({ ...SOON, state: 'detached' });
  }
}
const dropWhatWasTyped = (page: Page) => page.getByRole('alertdialog').getByRole('button', { name: "Don't save" }).click(SOON);

const CONVERSATION = 'Find a station however its name is typed';

/** Shows a conversation in the chat, by what its thread is about, and waits for what was said in it */
async function openChat(page: Page, topic: string, said = topic) {
  await press(page, 'List');
  await rowOf(page, topic).click(SOON);
  await page.locator('[data-message-id]').filter({ hasText: said }).first().waitFor(SOON);
}
const openConversation = (page: Page) => openChat(page, CONVERSATION, 'finds nothing');

/** Shows something over the chat or beside it, or puts it away. Whichever it is already it stays, as after a scene that didn't come */
async function showInChat(page: Page, what: 'Show tabs above the chat' | 'Show artifacts beside the chat', isShown: boolean) {
  await page.getByRole('button', { name: /, open artifacts$/ }).click({ ...SOON, button: 'right' });
  const row = page.getByRole('menuitemcheckbox', { name: what });
  if ((await row.getAttribute('aria-checked', SOON)) === String(isShown)) await page.keyboard.press('Escape');
  else await row.click(SOON);
}

/** Shows all threads beside the chat, or puts them away */
async function showThreads(page: Page, isShown: boolean) {
  const button = page.getByRole('button', { name: 'Thread sidebar' });
  if ((await button.getAttribute('aria-pressed', SOON)) !== String(isShown)) await button.click(SOON);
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

/** Folds what the pages have under them, or unfolds it: in a small window the tree leaves no space under itself otherwise */
async function foldPages(page: Page, isOpen: boolean) {
  for (const name of ['Before the next version', 'docs']) {
    const row = page.getByRole('tree', { name: 'Pages' }).getByRole('treeitem', { name, expanded: !isOpen });
    if (await row.isVisible()) await row.locator('[data-tree-chevron]').click(SOON);
  }
}

/** Opens the page with a picture, and chooses the picture */
async function choosePicture(page: Page) {
  await openPage(page, 'What the harbour office said', 'chart datum');
  await page.locator('.ProseMirror img').first().click(SOON);
  await page.getByRole('button', { name: 'View image' }).waitFor(SOON);
}

/** Opens a folder in Code's explorer, unless it is open: a press on one that is closes it */
async function showInFolder(page: Page, folder: string, file: string) {
  if (!(await page.getByRole('treeitem', { name: file }).isVisible())) await rowOf(page, folder).click(SOON);
  await page.getByRole('treeitem', { name: file }).waitFor(SOON);
}

/** Selects files of the project in the explorer, without opening them */
async function selectFiles(page: Page, folder: string, ...files: string[]) {
  await press(page, 'Explorer');
  await showInFolder(page, folder, files[0]!);
  // Lets go of what is selected still
  await page.getByRole('tree', { name: 'Files' }).focus(SOON);
  await page.keyboard.press('Escape');
  for (const file of files) await page.getByRole('treeitem', { name: file }).click({ ...SOON, modifiers: ['ControlOrMeta'] });
}

/** Opens a file of the project from Code's explorer, in a tab that stays, and waits for what it is drawn with */
async function openFile(page: Page, folder: string, file: string, drawnWith = '.monaco-editor .view-line') {
  await press(page, 'Explorer');
  await showInFolder(page, folder, file);
  await page.getByRole('treeitem', { name: file }).dblclick(SOON);
  await tabOf(page, file).and(page.locator('[aria-selected="true"]')).waitFor(SOON);
  await page.locator(drawnWith).first().waitFor(SOON);
}

/** Opens a file and types in it, which isn't saved then */
async function changeFile(page: Page) {
  await openFile(page, 'src', 'tides.ts');
  await page.locator('.monaco-editor .view-line').first().click(SOON);
  await page.keyboard.type('// ');
  await page.getByRole('tab', { name: 'tides.ts, not saved' }).waitFor(SOON);
}

/** Opens some files, of which one is pinned and two are in a group */
async function arrangeFiles(page: Page) {
  await openFile(page, 'docs', 'design.md', '.ProseMirror');
  await fromTab(page, 'design.md', 'Pin');
  for (const file of ['stations.ts', 'search.ts', 'tides.ts']) await openFile(page, 'src', file);
  await startGroup(page, 'stations.ts', 'Search');
  await fromTab(page, 'search.ts', 'Add to group', 'Search');
}

/** Searches in the files of the project, and waits for what is said of it */
async function searchFiles(page: Page, text: string, { finds }: { finds: Name }) {
  await press(page, 'Search');
  await type(page, 'Search in files', text);
  await page.getByText(finds).first().waitFor(SOON);
}

/** Opens a script or a flow from the list of them, and waits for the page it has */
async function openNamed(page: Page, name: string) {
  await page.getByRole('treeitem', { name }).click(SOON);
  await page.getByRole('region', { name, exact: true }).waitFor(SOON);
}

const FLOW = 'Say what the week is like';

/** Opens a flow, and one of its cards by how it begins */
async function openCard(page: Page, card: string, flow = FLOW) {
  await openNamed(page, flow);
  await press(page, new RegExp(`^${card}`));
}

/** Runs a flow, whose last run the cards show then, until it is over or as far as it says something */
async function runIt(page: Page, flow: string, until: string) {
  await openNamed(page, flow);
  await press(page, 'Run now');
  await page.getByRole('status').filter({ hasText: until }).first().waitFor(SOON);
}

/** Turns every flow off for a while, or on again */
async function pauseFlows(page: Page, row: 'Pause all flows' | 'Resume all flows') {
  await press(page, 'Pause, import and export');
  await page.getByRole('menuitem', { name: row }).click(SOON);
}

/** Runs a script with what its form begins with, and waits for what it returned */
async function runScript(page: Page) {
  await openNamed(page, 'Read the heights of a station');
  await press(page, 'Run');
  await page.getByText(/^Done after/).waitFor(SOON);
}

/** The way to source control, which says how much is changed */
const SOURCE_CONTROL = /^Source control/;

/** Opens what changed in a file from source control's lists. The first is what is staged of it, if anything is */
async function openChange(page: Page, file: string) {
  await press(page, SOURCE_CONTROL);
  await page
    .getByRole('treeitem')
    .filter({ has: page.getByText(file, { exact: true }) })
    .first()
    .click(SOON);
}

/** Has source control list the worktrees, which it leaves out until somebody asks for them, or leaves them out again */
async function showWorktrees(page: Page) {
  await press(page, 'Sections');
  await page.getByRole('menuitemcheckbox', { name: 'Worktrees' }).click(SOON);
  await page.keyboard.press('Escape');
}

/** Shows everything about the first of the rows that Developer has of the pages */
async function openFirstRow(page: Page) {
  await openRow(page, /^Document/);
  await page.getByRole('grid').getByRole('row').nth(1).click(SOON);
}

/** Opens the page made for it in the in-app browser, which draws it over the window: a picture has what is around it */
async function openSite(page: Page, data: LookData) {
  await type(page, /address/i, data.page);
  await page.keyboard.press('Enter');
  await page.getByText('Tides at Brest').first().waitFor(SOON);
}

/** The menu of the line over the terminals in Code's panel, which is the button after this one: others have one of its name */
const terminalsMenu = (page: Page) =>
  page.getByRole('button', { name: 'New terminal', exact: true }).locator('xpath=following-sibling::button');
/** The terminals in the list, of which a new one is the last */
const terminalRows = (page: Page) => page.getByRole('tree', { name: 'Terminals', exact: true }).getByRole('treeitem');

/** Opens a terminal in Code's panel, and answers what draws it once it can be typed into */
async function openTerminal(page: Page, target?: string) {
  // The panel goes on drawing the one it has until the new one is there
  const drawn = await page.locator('[data-apack-terminal]').evaluateAll((all) => all.map((one) => one.getAttribute('data-apack-terminal')));
  if (target) await chooseFrom(terminalsMenu(page), `New terminal on ${target}`);
  else await press(page, 'New terminal');
  const others = drawn.map((id) => `:not([data-apack-terminal="${id}"])`).join('');
  const terminal = page.locator(`[data-apack-terminal][data-terminal-drawn]${others}`);
  // Until its shell is there the panel may still put it elsewhere, which takes the focus from it
  await terminal
    .locator('[data-terminal-text]')
    .filter({ hasText: /\S/ })
    .waitFor({ ...SOON, state: 'attached' });
  await terminal.locator('textarea').focus(SOON);
  return terminal;
}

/** Chooses from the menu of a button, or from the one a row has for a right click. One with a shortcut is called by that too */
async function chooseFrom(from: Locator, what: string, button: 'left' | 'right' = 'left') {
  await from.click({ ...SOON, button });
  const page = from.page();
  await page
    .getByRole('menuitem')
    .filter({ has: page.getByText(what, { exact: true }) })
    .click(SOON);
}

/** Opens what can be done with the last commit of the branch that is checked out */
async function showCheckedOut(page: Page) {
  await press(page, SOURCE_CONTROL);
  await press(page, 'Commits');
  const commits = page.getByRole('tree', { name: 'Commits' });
  await commits.getByRole('treeitem', { name: 'Say how many stations there are' }).click({ ...SOON, button: 'right' });
}

async function foldCommits(page: Page) {
  await page.keyboard.press('Escape');
  await press(page, 'Commits');
}

/** Opens a terminal, and has it write its colors under the commits of the project */
async function writeInTerminal(page: Page) {
  const terminal = await openTerminal(page);
  await page.keyboard.type(`git --no-pager log --oneline --graph --all --color; ${ALL_COLORS}\n`);
  await terminal
    .getByText('plain 7')
    .last()
    .waitFor({ ...SOON, state: 'attached' });
  return terminal;
}

/** Pastes lines into what has the keys, without the clipboard, which is the person's whose machine this is */
const paste = (page: Page, text: string) =>
  page.evaluate((pasted) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', pasted);
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, text);

/** Begins to rename the terminal that was opened last, and answers the field its name is typed in */
async function renameTerminal(page: Page) {
  await chooseFrom(terminalRows(page).last(), 'Rename', 'right');
  const field = terminalRows(page).getByRole('textbox');
  await field.waitFor(SOON);
  return field;
}

/** Opens terminals as there may be after a while: one with a name of its own, one in a tab, one whose shell is gone, one elsewhere */
async function openTerminals(page: Page) {
  // They are still there if something that was opened over them led to another surface
  await closeTerminals(page);
  await openTerminal(page);
  const field = await renameTerminal(page);
  await field.fill('server');
  await field.press('Enter');
  await openTerminal(page);
  await chooseFrom(terminalRows(page).last(), 'Open in tab', 'right');
  // In its tab, and the one before it in the panel once more
  await page.locator('[data-apack-terminal][data-terminal-drawn]').nth(1).waitFor(SOON);
  await openTerminal(page);
  await page.keyboard.type('exit 3\n');
  await terminalRows(page)
    .getByRole('img', { name: /^The shell exited with code 3/ })
    .waitFor(SOON);
  await openTerminal(page, 'staging');
}

/** Ends them all, which leaves none for the next picture, and folds their part, which in a narrow window takes the lists' height */
async function closeTerminals(page: Page) {
  if (!(await terminalRows(page).first().isVisible())) return;
  await chooseFrom(terminalsMenu(page), 'Close all terminals…');
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: /^Close (all|terminal)$/ })
    .click(SOON);
  await terminalRows(page)
    .first()
    .waitFor({ ...SOON, state: 'detached' });
  await press(page, 'Terminal');
}

/** Shows what needs the person, once that is among it */
async function openAttention(page: Page, what: Name) {
  await page.getByRole('button', { name: /^Needs you: \d+ waiting/ }).click(SOON);
  await page.getByRole('dialog').getByRole('button', { name: what }).first().waitFor(SOON);
}

/** Has a program write what tells the terminal something and is not on its screen */
const tells = (what: string) => `printf "\\033]${what}\\033\\\\"`;
/** Has it say what it is doing */
const says = (state: string) => tells(`7501;state=${state}`);

/** Has a program in a terminal say that it waits for the person, who goes to see what does */
async function haveProgramWait(page: Page) {
  await openTerminal(page);
  await page.keyboard.type(`sh -c '${says('blocked:kind=permission')}; read go; ${says('working')}'\n`);
  await openAttention(page, /permission/i);
}

/** Opens some terminals whose programs say something each, once another is shown: to look at one is to have seen it */
async function openSpeakingTerminals(page: Page) {
  const all = [says('blocked:kind=permission'), `${says('working')}; ${tells('9;4;1;40')}`, says('done'), 'printf "\\a"'];
  for (const what of all) {
    await openTerminal(page);
    await page.keyboard.type(`sh -c 'sleep 6; ${what}; read rest'\n`);
  }
  await openTerminal(page);
  await page.getByRole('img', { name: 'Rang the bell' }).first().waitFor(SOON);
}

/** Lets it go on, after which it waits no more */
async function goOn(page: Page) {
  await page.keyboard.press('Escape');
  await page.locator('[data-apack-terminal][data-terminal-drawn]').last().locator('textarea').focus(SOON);
  await page.keyboard.press('Enter');
  await closeTerminals(page);
}

/** Gives a command other keys, on the page that lists them */
async function record(page: Page, command: string, keys: string) {
  await press(page, new RegExp(`^${command}: `));
  await page.keyboard.press(keys);
}

/** Has a shell write in each of the sixteen colours, and on eight of them */
const ALL_COLORS = `sh -c 'for c in 0 1 2 3 4 5 6 7; do printf "\\033[3%smplain %s \\033[9%smbright %s \\033[4%smground %s\\033[0m\\n" $c $c $c $c $c $c; done'`;

export const SCENES: readonly Scene[] = [
  { at: 'everywhere', name: 'palette', open: (page) => palette(page, '') },
  {
    at: 'everywhere',
    name: 'palette, something found',
    open: (page) => palette(page, 'search', { finds: ['Commands', 'Code', 'Threads', 'Pages'] }),
  },
  { at: 'everywhere', name: 'palette, commands', open: (page) => palette(page, '>') },
  { at: 'everywhere', name: 'palette, nothing found', open: (page) => palette(page, 'xyzzy') },
  {
    at: 'everywhere',
    name: 'needs you',
    async open(page, { flows }) {
      await flows!.fail();
      await openAttention(page, 'Say what the week is like');
    },
  },
  { at: 'everywhere', name: 'chat shut', open: (page) => divider(page).click(SOON) },
  { at: 'everywhere', name: 'divider under the pointer', open: (page) => divider(page).hover(SOON) },
  { at: 'everywhere', name: 'divider moved by its keys', open: (page) => divider(page).press('ArrowUp', SOON) },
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
  {
    at: 'everywhere',
    name: 'the tour',
    async open(page) {
      await palette(page, 'Take the tour');
      await page.getByRole('option', { name: /^Take the tour/ }).click(SOON);
      await page.getByRole('dialog', { name: 'Tour' }).waitFor(SOON);
    },
  },

  {
    at: 'default-setup/threads',
    name: 'nothing found',
    open: (page) => type(page, 'Search threads', 'xyzzy'),
    leave: (page) => type(page, 'Search threads', ''),
  },
  { at: 'default-setup/threads', name: 'board', open: (page) => press(page, 'Board'), opensMore: true },
  { at: 'default-setup/threads', name: 'artifacts', open: (page) => press(page, 'Artifacts'), opensMore: true },
  ...Object.entries({ 'a plan': CONVERSATION, 'changed files': 'Changes', 'a text': 'What was measured' }).map(([kind, title]): Scene => ({
    at: 'default-setup/threads',
    name: `artifacts, ${kind}`,
    async open(page) {
      await openConversation(page);
      await press(page, 'Artifacts');
      await page.getByRole('navigation', { name: 'Artifacts' }).getByRole('button', { name: title }).click(SOON);
    },
    opensMore: true,
  })),
  { at: 'default-setup/threads', name: 'new', open: (page) => press(page, 'New thread'), opensMore: true },
  {
    at: 'default-setup/threads',
    name: 'one',
    async open(page) {
      const row = rowOf(page, CONVERSATION);
      await row.hover(SOON);
      await row.getByRole('button', { name: 'Open details' }).click(SOON);
    },
    opensMore: true,
  },
  { at: 'default-setup/threads', name: 'conversation', open: openConversation, isChat: true, opensMore: true },
  {
    at: 'default-setup/threads',
    name: 'conversation, its artifacts beside it',
    async open(page) {
      await openConversation(page);
      await showInChat(page, 'Show artifacts beside the chat', true);
    },
    isChat: true,
    opensMore: true,
    leave: (page) => showInChat(page, 'Show artifacts beside the chat', false),
  },
  {
    at: 'default-setup/threads',
    name: 'its session with an agent',
    async open(page) {
      await openChat(page, 'then say A station');
      await press(page, /, open artifacts$/);
      await page.getByRole('heading', { name: 'Context window' }).waitFor(SOON);
    },
    opensMore: true,
  },
  {
    at: 'default-setup/threads',
    name: 'conversation, all threads beside it',
    async open(page) {
      await openConversation(page);
      await showThreads(page, true);
      // Its headings are shut at first, and stay as they were left
      for (const name of ['Today', 'Pinned']) {
        await page.getByRole('treeitem', { name }).first().waitFor(SOON);
        const shut = page.getByRole('treeitem', { name, expanded: false }).first();
        if (await shut.isVisible()) await shut.click(SOON);
      }
    },
    isChat: true,
    opensMore: true,
    leave: (page) => showThreads(page, false),
  },
  {
    at: 'default-setup/threads',
    name: 'conversation, tabs over it',
    async open(page) {
      await openConversation(page);
      await showInChat(page, 'Show tabs above the chat', true);
    },
    isChat: true,
    opensMore: true,
    leave: (page) => showInChat(page, 'Show tabs above the chat', false),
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
    'agent asks to run a command': 'then say The specs',
    'agent asks a question': 'ask Which name',
    'agent hands over a plan': 'plan Fold both',
    'agent at work': 'think Two names',
    'agent has answered': 'then say A station',
    'agent is not here': 'Which stations have no datum',
  }).map(([name, topic]): Scene => ({ at: 'default-setup/threads', name, open: (page) => openChat(page, topic), isChat: true })),

  { at: 'default-setup/threads', name: 'message, commands', open: (page) => write(page, '/'), leave: emptyMessage },
  { at: 'default-setup/threads', name: 'message, references', open: (page) => write(page, 'Look at #'), leave: emptyMessage },

  ...Object.entries({
    explorer: 'Explorer',
    search: 'Search',
    'source control': SOURCE_CONTROL,
    'pull request': 'Pull request',
  }).map(([name, panel]): Scene => ({ at: 'default-setup/code', name, open: (page) => press(page, panel), opensMore: true })),
  {
    at: 'default-setup/code',
    name: 'explorer, several selected',
    async open(page) {
      await selectFiles(page, 'src', 'search.ts', 'stations.ts');
      await page.getByRole('treeitem', { name: 'stations.ts' }).click({ ...SOON, button: 'right' });
      await page.getByRole('menuitem', { name: 'Copy paths' }).waitFor(SOON);
    },
  },
  {
    at: 'default-setup/code',
    name: 'explorer, a name is typed',
    async open(page) {
      await selectFiles(page, 'src', 'stations.ts');
      await page.keyboard.press('F2');
      await page.keyboard.type('tides');
      await page.keyboard.press('Enter');
      await page.getByRole('textbox', { name: 'Name of stations.ts' }).waitFor(SOON);
    },
  },
  {
    at: 'default-setup/code',
    name: 'explorer, a file is to be deleted',
    async open(page) {
      await changeFile(page);
      await selectFiles(page, 'src', 'tides.ts', 'stations.ts');
      await page.keyboard.press('Delete');
      await page.getByRole('alertdialog').waitFor(SOON);
    },
    async leave(page) {
      await page.keyboard.press('Escape');
      await closeTabs(page);
    },
  },
  {
    at: 'default-setup/code',
    name: 'search, something found',
    open: (page) => searchFiles(page, 'station', { finds: /^\d+ results?/ }),
    opensMore: true,
  },
  {
    at: 'default-setup/code',
    name: 'search, in some files',
    async open(page) {
      await searchFiles(page, 'the', { finds: /^\d+ results?/ });
      await type(page, 'Include', '*.md, docs');
      await type(page, 'Exclude', 'src');
      await press(page, 'Match case');
      await page.getByText(/ in 2 files$/).waitFor(SOON);
    },
    async leave(page) {
      await press(page, 'Match case');
      for (const name of ['Include', 'Exclude']) await type(page, name, '');
    },
  },
  {
    at: 'default-setup/code',
    name: 'search, nothing found',
    open: (page) => searchFiles(page, 'xyzzy', { finds: 'Nothing matches “xyzzy”' }),
  },
  {
    at: 'default-setup/code',
    name: 'search, not a pattern',
    async open(page) {
      await press(page, 'Search');
      await press(page, 'Use regular expression');
      await searchFiles(page, 'station(', { finds: /isn't a valid regular expression/ });
    },
    leave: (page) => press(page, 'Use regular expression'),
  },
  { at: 'default-setup/code', name: 'file', open: (page) => openFile(page, 'src', 'stations.ts'), opensMore: true, leave: closeTabs },
  {
    at: 'default-setup/code',
    name: 'file, the chat shut',
    async open(page) {
      await openFile(page, 'src', 'stations.ts');
      await divider(page).click(SOON);
    },
    leave: closeTabs,
  },
  { at: 'default-setup/code', name: 'the main area shut', open: (page) => press(page, 'Explorer'), isChat: true },
  {
    at: 'default-setup/code',
    name: 'file, find',
    async open(page) {
      await openFile(page, 'src', 'stations.ts');
      await page.locator('.monaco-editor').first().click(SOON);
      await page.keyboard.press('ControlOrMeta+f');
      await page.keyboard.type('name');
    },
    leave: closeTabs,
  },
  { at: 'default-setup/code', name: 'file, not saved', open: changeFile, leave: closeTabs },
  {
    at: 'default-setup/code',
    name: 'file, closed and not saved',
    async open(page) {
      await changeFile(page);
      await tabOf(page, 'tides.ts').focus(SOON);
      await page.keyboard.press('Delete');
      await page.getByRole('alertdialog').waitFor(SOON);
    },
    async leave(page) {
      await dropWhatWasTyped(page);
      await tabOf(page, 'tides.ts').waitFor({ ...SOON, state: 'detached' });
    },
  },
  {
    at: 'default-setup/code',
    name: 'file, changed on the disk too',
    async open(page, { project }) {
      await changeFile(page);
      fs.appendFileSync(path.join(project, 'src/tides.ts'), '\n');
      await page.getByRole('img', { name: 'Changed on disk' }).waitFor(SOON);
    },
    async leave(page, { project }) {
      await closeTabs(page);
      const file = path.join(project, 'src/tides.ts');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').trimEnd() + '\n');
    },
  },
  ...Object.entries({
    'markdown': ['design.md', '.ProseMirror'],
    'picture': ['pier.svg', 'img[alt="pier.svg"]'],
    'file, not UTF-8': ['heights-1987.txt', '[role="note"]'],
    'file, no text': ['tables.bin', "text=Binary files can't be shown"],
  }).map(([name, [file, drawnWith]]): Scene => ({
    at: 'default-setup/code',
    name,
    open: (page) => openFile(page, 'docs', file, drawnWith),
    opensMore: name === 'markdown',
    leave: closeTabs,
  })),
  { at: 'default-setup/code', name: 'tabs, one pinned and a group', open: arrangeFiles, leave: closeTabs },
  {
    at: 'default-setup/code',
    name: 'tabs, menu of a group',
    async open(page) {
      await arrangeFiles(page);
      await page.getByRole('button', { name: 'Search, 2 tabs' }).click({ ...SOON, button: 'right' });
      await page.getByRole('textbox', { name: 'Group name' }).waitFor(SOON);
    },
    async leave(page) {
      await page.keyboard.press('Escape');
      await closeTabs(page);
    },
  },
  {
    at: 'default-setup/code',
    name: 'changes of a file',
    async open(page) {
      await openChange(page, 'design.md');
      await page.locator('.monaco-diff-editor').waitFor(SOON);
    },
    opensMore: true,
    leave: closeTabs,
  },
  {
    at: 'default-setup/code',
    name: 'conflict of a merge',
    async open(page, data) {
      await data.show('merge');
      await openChange(page, 'tides.ts');
      await page.getByRole('button', { name: 'Accept ours' }).first().waitFor(SOON);
    },
    async leave(page, data) {
      await closeTabs(page);
      await data.show('project');
    },
  },
  {
    at: 'default-setup/code',
    name: 'source control, a message',
    async open(page) {
      await press(page, SOURCE_CONTROL);
      const said = 'Find a station however its name is typed\n\nCo-authored-by: Ines Moreau <ines@example.org>\nRefs: 14';
      await page.getByRole('textbox', { name: 'Commit message' }).fill(said, SOON);
      await page.getByRole('list', { name: 'Message trailers' }).waitFor(SOON);
    },
    leave: (page) => page.getByRole('textbox', { name: 'Commit message' }).fill('', SOON),
  },
  ...Object.entries({
    'a repository to trust': ['borrowed', 'Trust this repository'],
    'no repository': ['no repository', 'No Git repository'],
    'no folder': ['nothing', 'No folder open'],
  } as const).map(([name, [what, says]]): Scene => ({
    at: 'default-setup/code',
    name: `source control, ${name}`,
    async open(page, data) {
      await data.show(what);
      await press(page, SOURCE_CONTROL);
      await page.getByText(says).first().waitFor(SOON);
    },
    leave: (_page, data) => data.show('project'),
  })),
  ...['Commits', 'Stashes', 'Worktrees'].map((section): Scene => ({
    at: 'default-setup/code',
    name: `source control, ${section.toLowerCase()}`,
    async open(page) {
      await press(page, SOURCE_CONTROL);
      if (section === 'Worktrees') await showWorktrees(page);
      await press(page, section);
    },
    opensMore: true,
    async leave(page) {
      await press(page, section);
      if (section === 'Worktrees') await showWorktrees(page);
    },
  })),
  // The commits that are not under the branch that is checked out come first, and are given less to do
  {
    at: 'default-setup/code',
    name: 'source control, commits, one that is checked out',
    async open(page) {
      await showCheckedOut(page);
      await page.getByRole('menuitem', { name: 'Reword this commit…' }).waitFor(SOON);
    },
    leave: foldCommits,
  },
  {
    at: 'default-setup/code',
    name: 'source control, commits, one to reword',
    async open(page) {
      await showCheckedOut(page);
      await page.getByRole('menuitem', { name: 'Reword this commit…' }).click(SOON);
      await page.getByRole('dialog').waitFor(SOON);
    },
    leave: foldCommits,
  },
  {
    at: 'default-setup/code',
    name: 'terminal',
    open: writeInTerminal,
    leave: closeTerminals,
  },
  {
    at: 'default-setup/code',
    name: 'terminal, in a tab',
    async open(page) {
      await writeInTerminal(page);
      await chooseFrom(terminalRows(page).last(), 'Open in tab', 'right');
      await page.getByRole('main').locator('[data-apack-terminal][data-terminal-drawn]').waitFor(SOON);
    },
    leave: closeTerminals,
  },
  {
    at: 'default-setup/code',
    name: 'terminal, find',
    async open(page) {
      await writeInTerminal(page);
      await page.keyboard.press('ControlOrMeta+f');
      await page.keyboard.type('station');
      await page
        .getByRole('search', { name: 'Find in terminal' })
        .getByText(/^\d+ of \d+$/)
        .waitFor(SOON);
    },
    leave: closeTerminals,
  },
  {
    at: 'default-setup/code',
    name: 'terminal, lines to paste',
    async open(page) {
      const terminal = await openTerminal(page);
      // The shell takes a paste as one text, and nobody is asked about it. What just reads would have it line by line
      await page.keyboard.type('echo Reading; cat\n');
      await terminal
        .getByText('Reading', { exact: true })
        .last()
        .waitFor({ ...SOON, state: 'attached' });
      await paste(page, 'npm test\nnpm run build -- --mode production\n');
      await page.getByRole('alertdialog', { name: 'Paste this text?' }).waitFor(SOON);
    },
    async leave(page) {
      await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click(SOON);
      await closeTerminals(page);
    },
  },
  {
    at: 'default-setup/code',
    name: 'terminal, its shell ended',
    async open(page) {
      await writeInTerminal(page);
      await page.keyboard.type('exit 3\n');
      await terminalRows(page)
        .getByRole('img', { name: /^The shell exited with code 3/ })
        .waitFor(SOON);
    },
    leave: closeTerminals,
  },
  {
    at: 'default-setup/code',
    name: 'terminal, looked back through',
    async open(page) {
      await chooseFrom(await writeInTerminal(page), 'Rewind…', 'right');
      await page.getByRole('slider', { name: 'Time in the recording' }).waitFor(SOON);
    },
    async leave(page) {
      await press(page, 'Back to now');
      await closeTerminals(page);
    },
  },
  {
    at: 'default-setup/code',
    name: 'scripts to run',
    open: (page) => press(page, 'Run script'),
  },
  { at: 'default-setup/code', name: 'terminals', open: openTerminals, opensMore: true, leave: closeTerminals },
  {
    at: 'default-setup/code',
    name: 'terminals, a name being typed',
    async open(page) {
      await openTerminal(page);
      await renameTerminal(page);
    },
    async leave(page) {
      await page.keyboard.press('Escape');
      await closeTerminals(page);
    },
  },
  { at: 'default-setup/code', name: 'terminals that say something', open: openSpeakingTerminals, leave: closeTerminals },
  {
    at: 'default-setup/code',
    name: 'scripts being written',
    async open(page) {
      await press(page, 'Run script');
      await press(page, 'Edit scripts');
    },
  },
  { at: 'default-setup/code', name: 'go to a file', open: (page) => palette(page, 'station', { keys: 'ControlOrMeta+p' }) },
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
    at: 'default-setup/browser',
    name: 'tabs, two in a group',
    async open(page, data) {
      await openSite(page, data);
      await startGroup(page, 'Tides at Brest', 'Tides');
      await press(page, 'New tab');
      await openSite(page, data);
      await page
        .getByRole('tab', { name: 'Tides at Brest' })
        .last()
        .click({ ...SOON, button: 'right' });
      await page.getByRole('menuitem', { name: 'Add to group' }).click(SOON);
      await page.getByRole('menuitemcheckbox', { name: 'Tides', exact: true }).click(SOON);
      await press(page, 'New tab');
    },
    leave: closeTabs,
  },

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
    leave: (page) => type(page, 'Search pages', ''),
  },
  {
    at: 'default-setup/pages',
    name: 'new',
    open: (page) => press(page, 'New page'),
    opensMore: true,
    // It would be one more in every picture after this one
    async leave(page) {
      await press(page, 'Page actions');
      await page.getByRole('menuitem', { name: 'Delete' }).click(SOON);
      await dismiss(page);
    },
  },
  {
    at: 'default-setup/pages',
    name: 'tasks',
    async open(page) {
      await page.getByRole('treeitem', { name: 'Before the next version' }).click(SOON);
      await page
        .getByRole('tree', { name: 'Tasks in Before the next version' })
        .getByRole('treeitem', { name: /^Ask Brest/ })
        .click(SOON);
    },
    opensMore: true,
  },
  {
    at: 'default-setup/pages',
    name: 'folder on disk',
    async open(page) {
      await page.getByRole('treeitem', { name: 'docs' }).click(SOON);
      await page
        .getByRole('tree', { name: 'Files in docs' })
        .getByRole('treeitem', { name: /^design\.md/ })
        .waitFor(SOON);
    },
    opensMore: true,
  },
  {
    at: 'default-setup/pages',
    name: 'file on disk',
    async open(page) {
      await page.getByRole('treeitem', { name: 'docs' }).click(SOON);
      await page
        .getByRole('tree', { name: 'Files in docs' })
        .getByRole('treeitem', { name: /^design\.md/ })
        .click(SOON);
      await inText(page, 'harmonic constants').waitFor(SOON);
    },
    opensMore: true,
  },
  { at: 'default-setup/pages', name: 'trash', open: (page) => press(page, /^Trash/) },
  {
    at: 'default-setup/pages',
    name: 'menu of the space under them',
    async open(page) {
      await foldPages(page, false);
      const tree = page.getByRole('tree', { name: 'Pages' });
      const { height } = (await tree.boundingBox(SOON))!;
      await tree.click({ ...SOON, button: 'right', position: { x: 60, y: height - 8 } });
      await page.getByRole('menuitem', { name: 'Page', exact: true }).waitFor(SOON);
    },
    async leave(page) {
      await page.keyboard.press('Escape');
      await foldPages(page, true);
    },
  },

  {
    at: 'default-setup/flows',
    name: 'nothing found',
    open: (page) => type(page, 'Search flows', 'xyzzy'),
    leave: (page) => type(page, 'Search flows', ''),
  },
  {
    at: 'default-setup/flows',
    name: 'paused',
    open: (page) => pauseFlows(page, 'Pause all flows'),
    leave: (page) => pauseFlows(page, 'Resume all flows'),
  },
  { at: 'default-setup/flows', name: 'one', open: (page) => openNamed(page, FLOW), opensMore: true },
  ...Object.entries({
    'what starts it': 'apack started',
    'an action': 'Read the heights',
    'branches': 'Are there any',
    'a model': 'Describe a week',
    'code': 'Put it on the page',
  }).map(([name, card]): Scene => ({
    at: 'default-setup/flows',
    name: `one, ${name}`,
    open: (page) => openCard(page, card),
    opensMore: true,
  })),
  {
    at: 'default-setup/flows',
    name: 'one, on a schedule',
    open: (page) => openCard(page, 'Every Monday', 'Look at the tables on Mondays'),
  },
  { at: 'default-setup/flows', name: 'one, not ready', open: (page) => openCard(page, 'Action not set', 'Greet a new thread') },
  {
    at: 'default-setup/flows',
    name: 'one, run now',
    async open(page) {
      await openNamed(page, FLOW);
      await press(page, 'Run now');
      await page.getByRole('dialog').waitFor(SOON);
    },
  },
  {
    at: 'default-setup/flows',
    name: 'one, at work',
    open: (page) => runIt(page, "Read next year's tables", 'Running'),
    leave: (page) => press(page, 'Stop'),
  },
  {
    at: 'default-setup/flows',
    name: 'one, it was run',
    async open(page) {
      await runIt(page, 'Look at the tables on Mondays', 'Done');
      await press(page, /^Read the heights/);
    },
  },
  {
    at: 'default-setup/flows',
    name: 'one, what failed',
    async open(page) {
      await openNamed(page, FLOW);
      await page.getByRole('region', { name: 'Runs' }).getByRole('button').first().click(SOON);
      await press(page, /^Describe a week/);
    },
  },
  { at: 'default-setup/flows', name: 'runs', open: (page) => press(page, 'Runs') },
  {
    at: 'default-setup/flows',
    name: 'a run that failed',
    async open(page) {
      await press(page, 'Runs');
      await press(page, new RegExp(FLOW));
      await page.getByRole('tree', { name: 'Steps' }).waitFor(SOON);
    },
  },

  {
    at: 'default-setup/scripts',
    name: 'nothing found',
    open: (page) => type(page, 'Search scripts', 'xyzzy'),
    leave: (page) => type(page, 'Search scripts', ''),
  },
  { at: 'default-setup/scripts', name: 'action', open: (page) => openNamed(page, 'Read the heights of a station'), opensMore: true },
  { at: 'default-setup/scripts', name: 'action, what it returned', open: runScript },
  {
    at: 'default-setup/scripts',
    name: 'action, faults in its code',
    async open(page) {
      await openNamed(page, 'Send a page to the harbour office');
      await page.locator('.squiggly-error').nth(1).waitFor(SOON);
    },
  },
  { at: 'default-setup/scripts', name: 'prompt', open: (page) => openNamed(page, 'Describe a week of tides') },
  {
    at: 'default-setup/scripts',
    name: 'prompt, beside what the app ships',
    async open(page) {
      await openNamed(page, 'Commit message');
      await press(page, 'Changes');
      await page.locator('.monaco-diff-editor .view-line').first().waitFor(SOON);
    },
  },

  { at: 'host/developer', name: 'rows', open: (page) => openRow(page, /^Document/), opensMore: true },
  { at: 'host/developer', name: 'one row', open: openFirstRow },
  {
    at: 'host/developer',
    name: 'one row, a notice',
    async open(page) {
      await openFirstRow(page);
      await press(page, 'Copy ID');
      await notices(page).getByRole('button', { name: 'Dismiss' }).waitFor(SOON);
    },
    leave: dismiss,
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
  {
    at: 'host/developer',
    name: 'query, one of what it returned',
    async open(page) {
      await press(page, 'Query');
      await press(page, /^Run/);
      await page.getByRole('grid').getByRole('row').nth(1).click(SOON);
      await page.getByRole('region', { name: 'Selected result' }).waitFor(SOON);
    },
  },
  {
    at: 'host/developer',
    name: 'query, asked of an agent',
    async open(page) {
      await press(page, 'Query');
      await press(page, 'Ask an agent');
      await page.getByRole('textbox', { name: 'Describe what you want to see' }).waitFor(SOON);
    },
    leave: (page) => press(page, 'Ask an agent'),
  },
  { at: 'host/developer', name: 'transaction', open: (page) => press(page, 'Transaction') },
  { at: 'host/developer', name: 'logs', open: (page) => press(page, 'Logs'), opensMore: true },
  {
    at: 'host/developer',
    name: 'logs, one line open',
    async open(page) {
      await press(page, 'Logs');
      await press(page, 'Details');
    },
    leave: (page) => press(page, 'Details'),
  },

  { at: 'settings/application', name: 'search', open: (page) => type(page, 'Search settings', 'terminal') },
  { at: 'settings/application', name: 'search, nothing found', open: (page) => type(page, 'Search settings', 'xyzzy') },
  {
    at: 'settings/shortcuts',
    name: 'search',
    open: (page) => type(page, 'Search commands and keys', 'tab'),
    leave: (page) => type(page, 'Search commands and keys', ''),
  },
  { at: 'settings/shortcuts', name: 'recording', open: (page) => press(page, /^Go to file: /) },
  {
    at: 'settings/shortcuts',
    name: 'the same keys twice',
    open: (page) => record(page, 'Go to file', 'ControlOrMeta+s'),
    leave: (page) => record(page, 'Go to file', 'ControlOrMeta+p'),
  },
  { at: 'settings/packs', name: 'one', open: (page) => press(page, /^Default/), opensMore: true },
  {
    at: 'settings/features/default-setup/agents',
    name: 'looked for',
    async open(page) {
      for (const name of ['Claude Code', 'Codex']) await press(page, `Check ${name}`);
      await page.getByText('Signed in').nth(1).waitFor(SOON);
    },
  },
  {
    at: 'settings/features/default-setup/agents',
    name: 'one is not here',
    async open(page, data) {
      await data.hideAgent(true);
      await press(page, 'Check Claude Code');
      await page.locator('[data-settings-page]').getByText("wasn't found").waitFor(SOON);
    },
    leave: (_page, data) => data.hideAgent(false),
  },
  {
    at: 'settings/help',
    name: 'one',
    open: (page) => page.locator('[data-settings-page]').getByRole('listitem').getByRole('button').first().click(SOON),
    leave: (page) => press(page, 'Back'),
  },
];

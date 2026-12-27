// The editors with the Monaco the app ships. Their unit specs give them a stand-in, which draws nothing, checks no
// script and has no keys of its own: what is held here is what only the real one can show.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { test, expect, waitForAppReady, type AppDriver } from '@apackdev/tools/testing';

const CODE = 'default-setup/code';
const DEVELOPER = 'host/developer';

let folder: string;
test.beforeEach(() => {
  folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-editors-')));
});
test.afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

const write = (name: string, text: string) => fs.writeFileSync(path.join(folder, name), text);
const read = (name: string) => fs.readFileSync(path.join(folder, name), 'utf-8');
const git = (...args: string[]) =>
  execFileWhileWorking('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd: folder });

/** Sends this window's code surface an event, as another surface would */
const tellCode = (page: Page, event: Record<string, unknown>) =>
  page.evaluate(([surface, sent]) => (window as any).applicationState.sendToSurface(surface, sent), [CODE, event] as const);

async function openFolder(app: AppDriver, page: Page) {
  await app.navigate(CODE);
  await tellCode(page, { type: 'explorer.SET_BASE_DIRECTORY', path: folder });
}

async function openFile(page: Page, name: string) {
  await tellCode(page, { type: 'SELECT_PANEL', panel: 'explorer' });
  await page.getByRole('treeitem', { name, exact: true }).click();
}

/** Shows how a file differs from what was committed */
async function openChange(page: Page, name: string) {
  await tellCode(page, { type: 'SELECT_PANEL', panel: 'commit' });
  await page.getByRole('tree', { name: 'Changes' }).getByText(name, { exact: true }).click();
}

/** The console for queries, whose editor is the app's own and no pack's */
async function openConsole(app: AppDriver, page: Page) {
  await app.navigate(DEVELOPER);
  await page.getByRole('radio', { name: 'Query', exact: true }).check();
}

/** Types over everything an editor holds */
async function typeOver(page: Page, label: RegExp, text: string) {
  await page.getByRole('textbox', { name: label }).focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(text);
}

/** What Monaco has found wrong with the text of the editors on the page, by line */
const problems = (page: Page) =>
  page.evaluate(async () => {
    const { editor } = await (await import('@apackdev/ui/monaco/load')).loadMonaco();
    return editor.getModelMarkers({}).map((marker) => `${marker.startLineNumber}: ${marker.message}`);
  });

test('a file is typed in, saved, and shown against what was committed', async ({ app, appPage }) => {
  write('greeting.txt', 'hello\n');
  await git('init', '--quiet');
  await git('add', '.');
  await git('commit', '--quiet', '-m', 'Greet');
  await openFolder(app, appPage);
  await openFile(appPage, 'greeting.txt');

  const text = appPage.locator('.editor-frame .view-lines').first();
  await expect(text).toHaveText('hello');
  await typeOver(appPage, /^Editor content/, 'bonjour');
  await expect(appPage.getByRole('tab', { name: 'greeting.txt, not saved' })).toBeVisible();
  await appPage.keyboard.press('ControlOrMeta+s');
  await expect.poll(() => read('greeting.txt')).toBe('bonjour');

  await openChange(appPage, 'greeting.txt');
  const diff = appPage.locator('.monaco-diff-editor');
  await expect(diff).toContainText('hello');
  await expect(diff).toContainText('bonjour');
  // Monaco leaves the strip beside a diff unpainted: what shows there is as light or as dark as the text's own background
  const background = (part: Locator) => part.evaluate((element) => getComputedStyle(element).backgroundColor);
  expect(await background(appPage.locator('.editor-frame', { has: diff }))).toBe(
    await background(diff.locator('.monaco-editor-background').last()),
  );

  // The file is where it was left: what was typed before the diff was opened can still be undone
  await openFile(appPage, 'greeting.txt');
  await expect(text).toHaveText('bonjour');
  await appPage.getByRole('textbox', { name: /^Editor content/ }).focus();
  await appPage.keyboard.press('ControlOrMeta+z');
  await expect(text).toHaveText('hello');
});

test('a script is checked by what it is given, and a file only for what does not parse', async ({ app, appPage }) => {
  await app.navigate('default-setup/scripts');
  await appPage.getByRole('button', { name: 'New', exact: true }).click();
  await appPage.getByRole('menuitem', { name: 'Action' }).click();
  await typeOver(appPage, /^Code of/, 'const { threadId } = params;\nservices.flows.noti');
  await appPage.keyboard.press('Control+Space');
  await appPage
    .locator('.suggest-widget')
    .getByRole('option', { name: /^notify/ })
    .click();
  await appPage.keyboard.insertText("('Started', threadId);\nreturn started;");
  await expect(appPage.locator('.editor-frame .view-lines').first()).toContainText('services.flows.notify');
  // It takes nothing yet, and says so of what it was asked for
  await expect
    .poll(() => problems(appPage))
    .toEqual(["1: Property 'threadId' does not exist on type '{}'.", "3: Cannot find name 'started'."]);

  // A file's folder says how it is checked and what it depends on, which the app doesn't know
  write('loose.ts', "import { gone } from './gone';\nexport const same = (value) => gone(value);\nconst broken = ;\n");
  await openFolder(app, appPage);
  await openFile(appPage, 'loose.ts');
  await expect.poll(() => problems(appPage)).toEqual(['3: Expression expected.']);
});

test('a query is offered what there is to ask for, and runs from its editor', async ({ app, appPage }) => {
  await openConsole(app, appPage);
  await typeOver(appPage, /^Query/, "return query.of('Thr");
  await appPage.keyboard.press('Control+Space');
  await expect(appPage.locator('.suggest-widget').getByRole('option', { name: /^Thread/ })).toBeVisible();
  await appPage.keyboard.press('Escape');

  await typeOver(appPage, /^Query/, 'return 6 * 7;');
  await appPage.keyboard.press('ControlOrMeta+Enter');
  await expect(appPage.getByText('42', { exact: true })).toBeVisible();
});

/** The parts of the page with an editor in them, remembered so that a case can ask whether they are still in memory */
const remember = (page: Page) =>
  page.evaluate(() => {
    const seen = ((window as any).seenEditors ??= []) as WeakRef<Element>[];
    seen.push(...Array.from(document.querySelectorAll('.editor-frame'), (frame) => new WeakRef(frame)));
  });

/** Does something on the page that shows the kit */
async function onTheKitsPage(page: Page, look: () => Promise<void>) {
  const app = page.url();
  await page.goto(new URL('gallery.html', app).href);
  try {
    await look();
  } finally {
    // The cases after this one go on in this window, whatever was found here
    await page.goto(app);
    await waitForAppReady(page);
  }
}

// Whether its text is in the part of it that is seen, which only a page with its stylesheets as they are built can say
test('an editor that is given a height shows its text in it', async ({ appPage }) => {
  await onTheKitsPage(appPage, async () => {
    const editors = appPage.locator('#editors .editor-frame');
    await expect(editors).toHaveCount(3);
    for (const editor of await editors.all()) {
      await editor.scrollIntoViewIfNeeded();
      // A diff holds two editors, the last with the text as it is now. A line that doesn't wrap is a million pixels wide, so
      // what has to be seen is the words in it
      await expect(editor.locator('.monaco-editor').last().locator('.view-line > span').nth(1)).toBeInViewport({ ratio: 1 });
    }
  });
});

test('what a diff in one column says was removed has the colors of its language, in either theme', async ({ appPage }) => {
  await onTheKitsPage(appPage, async () => {
    const diff = appPage.locator('#editors .monaco-diff-editor').first();
    /** Drawn apart from the text that is there now, and drawn anew when the theme changes */
    const removed = diff.locator('.view-zones .view-lines').first();
    /** The colors of a comment that was removed, of the one in its place, and of a name, which has none of its own */
    const colors = () =>
      diff.evaluate((element) => {
        const colorOf = (part: string, text: string) => {
          const words = [...element.querySelectorAll(`${part} span`)].filter((span) => !span.childElementCount);
          return getComputedStyle(words.find((span) => span.textContent!.includes(text))!).color;
        };
        return { removed: colorOf('.view-zones', 'Adds'), added: colorOf('.view-lines', 'What'), name: colorOf('.view-lines', 'open') };
      });
    const areRight = async () => {
      const { removed, added, name } = await colors();
      return removed === added && added !== name;
    };
    await removed.waitFor();
    await expect.poll(areRight).toBe(true);

    const drawn = await removed.elementHandle();
    await appPage.getByRole('radio', { name: 'Light' }).check();
    await expect.poll(() => drawn!.evaluate((lines) => lines.isConnected)).toBe(false);
    await expect.poll(areRight).toBe(true);
  });
});

// Monaco drops both names as it makes a diff, and in one column still has a field for the text before, of no width
test('a diff names its two sides, and Tab stops only where one has a place', async ({ appPage }) => {
  await onTheKitsPage(appPage, async () => {
    await appPage.setViewportSize({ width: 1500, height: 900 });
    const diffs = appPage.locator('#editors .monaco-diff-editor');
    const stops = (at: number) =>
      diffs
        .nth(at)
        .getByRole('textbox')
        .evaluateAll((fields) => fields.map((field) => `${field.getAttribute('aria-label')} (${field.getAttribute('tabindex')})`));
    await expect.poll(() => stops(0), 'in one column').toEqual(['Changes: before (-1)', 'Changes (0)']);
    await expect.poll(() => stops(1), 'side by side').toEqual(['Changes: before (0)', 'Changes (0)']);
  });
});

test('an editor that was closed is let go of', async ({ app, appPage }) => {
  write('greet.ts', "export const greeting = 'hello';\n");
  await git('init', '--quiet');
  await git('add', '.');
  await git('commit', '--quiet', '-m', 'Greet');
  write('greet.ts', "export const greeting = 'bonjour';\n");
  await openFolder(app, appPage);

  const text = appPage.locator('.editor-frame .view-lines').first();
  const rounds = 4;
  for (let round = 0; round < rounds; round++) {
    await openFile(appPage, 'greet.ts');
    await expect(text).toContainText('greeting');
    await remember(appPage);

    await openChange(appPage, 'greet.ts');
    await expect(appPage.locator('.monaco-diff-editor').getByRole('button', { name: /^Revert Block/ })).toBeVisible();
    await remember(appPage);

    await openConsole(app, appPage);
    await expect(appPage.getByRole('textbox', { name: /^Query/ })).toBeVisible();
    await remember(appPage);
    await app.navigate(CODE);
  }
  await app.openSettings('packs');

  const cdp = await appPage.context().newCDPSession(appPage);
  const held = async () => {
    await cdp.send('HeapProfiler.collectGarbage');
    return appPage.evaluate(() => ((window as any).seenEditors as WeakRef<Element>[]).filter((frame) => frame.deref()).length);
  };
  expect(await appPage.evaluate(() => (window as any).seenEditors.length)).toBeGreaterThanOrEqual(3 * rounds);
  await expect.poll(held).toBe(0);
});

test('an editor that can not be loaded says so, and comes with the window loaded again', async ({ app, appPage }) => {
  // The files that hold Monaco are in one folder. The window starts again without them, since it may have them by now
  const monaco = /\/assets\/monaco\/[^/]*\.js$/;
  await appPage.route(monaco, (route) => route.abort());
  await appPage.reload();
  await waitForAppReady(appPage);
  await app.waitForSurface(DEVELOPER);
  await openConsole(app, appPage);
  await expect(appPage.getByRole('alert').filter({ hasText: "Couldn't load the editor" })).toBeVisible();

  await appPage.unroute(monaco);
  const loaded = appPage.waitForEvent('domcontentloaded');
  await appPage.getByRole('button', { name: 'Reload window' }).click();
  await loaded;
  await waitForAppReady(appPage);
  await expect(appPage.getByRole('textbox', { name: /^Query/ })).toBeVisible();
});

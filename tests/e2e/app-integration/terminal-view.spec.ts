// A terminal in the real app: drawn from rows its broker sends, typed into through the view, and read back
// off the page.
//
// Everything below the window is proven in the broker's and the view's own suites. What only this proves
// is that they meet: a window reaches the broker itself, the screen a shell draws arrives as rows and is
// painted, and what is typed into the view reaches the shell — with the API process carrying none of it.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { createRequire } from 'node:module';
import { test, expect } from '@apackdev/tools/testing';
import { CODE, openTerminal, screen, type, type DrivenWindow } from '../terminal.ts';

let workDir: string | undefined;
test.afterEach(() => {
  if (workDir) fs.rmSync(workDir, { recursive: true, force: true });
  workDir = undefined;
});

test.beforeEach(async ({ app }) => {
  workDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-terminal-view-')));
  await app.navigate(CODE);
  await app.send(CODE, { type: 'SET_BASE_DIRECTORY', path: workDir });
});

test('a shell is drawn, and what is typed into it runs', async ({ appPage }) => {
  const terminalId = await openTerminal(appPage);

  // Arithmetic, so what is waited for is the command's output and not the echo of what was typed
  await type(appPage, terminalId, 'echo vi$((40+2))ew\n');
  await expect.poll(() => screen(appPage, terminalId)).toContain('vi42ew');
});

/**
 * A program asks the terminal where the cursor is and reads what comes back. One terminal answers: the
 * broker's. A window that interpreted the same bytes answered too, and the program read the report twice.
 */
test('a program that asks the terminal a question is answered once', async ({ appPage }) => {
  const terminalId = await openTerminal(appPage);
  // Ask, give a late second answer a full second to arrive, then read everything waiting, as hex
  await type(
    appPage,
    terminalId,
    `stty raw -echo min 0 time 10; printf '\\033[6n'; sleep 1; printf 'REPLY=[%s]\\n' "$(dd bs=64 count=1 2>/dev/null | xxd -p | tr -d '\\n')"; stty sane\n`,
  );

  let hex: string | undefined;
  await expect
    .poll(async () => (hex = /REPLY=\[([0-9a-f]+)\]/.exec((await screen(appPage, terminalId)).replace(/\n/g, ''))?.[1]))
    .toBeDefined();
  const read = Buffer.from(hex!, 'hex').toString('latin1');
  const reports = read.match(new RegExp(`${String.fromCharCode(27)}\\[\\d+;\\d+R`, 'g')) ?? [];

  expect(reports, `the program read ${JSON.stringify(read)}`).toHaveLength(1);
});

/**
 * Pasted text holding the marker that ends a bracketed paste would close the bracket early, and what
 * followed would run as if typed. The broker refuses such a paste until the person has seen it.
 */
test('a paste that could run a command is shown to the person, and runs nothing unless they say so', async ({ appPage }) => {
  const terminalId = await openTerminal(appPage);
  await type(appPage, terminalId, 'echo rea$((1+1))dy\n');
  await expect.poll(() => screen(appPage, terminalId)).toContain('rea2dy');

  const paste = (text: string) =>
    appPage.evaluate(
      ({ id, text }) => {
        const field = document.querySelector<HTMLElement>(`[data-apack-terminal="${id}"] textarea`)!;
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', text);
        field.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
      },
      { id: terminalId, text },
    );

  await paste('echo held\x1b[201~\recho IN$((40+2))J\r');
  const asking = appPage.getByRole('alertdialog', { name: 'Paste this text?' });
  await expect(asking).toBeVisible();
  await expect(asking).toContainText('echo held');
  await asking.getByRole('button', { name: 'Cancel' }).click();
  await expect(asking).toHaveCount(0);

  // Something after it, so there is an end to wait for
  await type(appPage, terminalId, 'echo aft$((2+1))er\n');
  await expect.poll(() => screen(appPage, terminalId)).toContain('aft3er');
  expect(await screen(appPage, terminalId), 'the refused paste ran').not.toContain('IN42J');
});

/**
 * What a program prints is drawn from its session and is no event. What it *does* — here, asking for text
 * on the clipboard — is one, and reaches the surface from the system.
 */
test('what a program asks of the world outside its screen reaches the surface', async ({ appPage }) => {
  await appPage.evaluate((code) => {
    const win = window as unknown as DrivenWindow & {
      __asked?: string[];
      applicationState: { onEvent(observer: (record: { to: string; event: { type: string; data?: { text?: string } } }) => void): void };
    };
    win.__asked = [];
    win.applicationState.onEvent(({ to, event }) => {
      if (to === code && event.type === 'terminal.CLIPBOARD') {
        win.__asked!.push(event.data?.text ?? '');
      }
    });
  }, CODE);
  const terminalId = await openTerminal(appPage);

  await type(appPage, terminalId, `printf '\\033]52;c;${Buffer.from('copied-by-a-program').toString('base64')}\\007'\n`);

  await expect
    .poll(() => appPage.evaluate(() => (window as unknown as { __asked?: string[] }).__asked ?? []))
    .toContain('copied-by-a-program');
});

/** The text a recording being looked back through shows, which is drawn by a view of its own */
const lookedBackAt = (appPage: Page): Promise<string> =>
  appPage
    .getByRole('region', { name: /^Recording of / })
    .locator('[data-terminal-text] > div')
    .allTextContents()
    .then((rows) => rows.join('\n'));

/**
 * The shell is started with a hook that marks each command, the broker reads the marks, and the window is
 * told the commands. Nothing in the app parses a prompt: an action that needs a finished command is
 * offered exactly when the shell has reported one.
 */
test('the commands a shell runs are marked, and text on its screen is found', async ({ appPage }) => {
  const terminalId = await openTerminal(appPage);
  const terminal = appPage.locator(`[data-apack-terminal="${terminalId}"]`);
  await type(appPage, terminalId, 'echo mar$((1+1))ked\n');
  await expect.poll(() => screen(appPage, terminalId)).toContain('mar2ked');

  const copyOutput = appPage.getByRole('menuitem', { name: 'Copy last command output' });
  await expect(async () => {
    await terminal.click({ button: 'right' });
    await expect(copyOutput).toBeVisible();
    await expect(copyOutput, 'no finished command reached the window').toBeEnabled();
  }).toPass();

  await appPage.getByRole('menuitem', { name: 'Find…' }).click();
  const find = appPage.getByRole('search', { name: 'Find in terminal' });
  await find.getByRole('searchbox').fill('mar2ked');
  await expect(find.getByText(/^1 of \d+$/)).toBeVisible();
  await find.getByRole('searchbox').press('Escape');
  await expect(find).toHaveCount(0);
});

/**
 * A terminal is recorded, so the shell that replaces one starts under what the last one printed, and what
 * it printed can be looked back through.
 */
test('a terminal keeps its screen when its shell is replaced, and can be looked back through', async ({ appPage }) => {
  const terminalId = await openTerminal(appPage);
  const terminal = appPage.locator(`[data-apack-terminal="${terminalId}"]`);
  await type(appPage, terminalId, 'echo bef$((1+1))ore\n');
  await expect.poll(() => screen(appPage, terminalId)).toContain('bef2ore');

  await terminal.click({ button: 'right' });
  await appPage.getByRole('menuitem', { name: 'Rewind…' }).click();
  const lookingBack = appPage.getByRole('region', { name: /^Recording of / });
  await expect(lookingBack).toBeVisible();
  await expect.poll(() => lookedBackAt(appPage)).toContain('bef2ore');
  // The first moment the recording holds is before anything was typed
  const moment = lookingBack.getByRole('slider', { name: 'Time in the recording' });
  await expect(moment).toBeFocused();
  await moment.press('Home');
  await expect.poll(() => lookedBackAt(appPage)).not.toContain('bef2ore');
  await moment.press('End');
  await expect.poll(() => lookedBackAt(appPage)).toContain('bef2ore');
  await lookingBack.getByRole('button', { name: 'Back to now' }).click();
  await expect(lookingBack).toHaveCount(0);
  // Whoever comes back goes on in the terminal
  await expect(terminal.locator('textarea')).toBeFocused();

  await terminal.click({ button: 'right' });
  await appPage.getByRole('menuitem', { name: 'Restart terminal' }).click();
  const isNew = appPage.getByText(/^New shell \(pid \d+\)\. The previous session ended\./);
  await expect(isNew).toBeVisible();
  // The new shell is typed at, under what the old one printed
  await type(appPage, terminalId, 'echo aft$((1+2))er\n');
  await expect(isNew).toHaveCount(0);
  await expect.poll(() => screen(appPage, terminalId)).toContain('aft3er');
  expect(await screen(appPage, terminalId), 'the shell that replaced it started on an empty screen').toContain('bef2ore');
});

/**
 * Selecting is the view's, and what a word is is the broker's: a double click asks the session where the
 * word under it ends, and copying asks it for the text. Driven with the real pointer, whose events are
 * not the ones a page can make up.
 */
test('a double click selects the word under it, and copying puts it on the clipboard', async ({ appPage, electronApp }) => {
  const terminalId = await openTerminal(appPage);
  await type(appPage, terminalId, 'echo; echo sel$((40+2))ected-word here\n');
  await expect.poll(() => screen(appPage, terminalId)).toContain('sel42ected-word here');

  // Where the word was printed: its row among the rows on screen, and its column in that row
  const rows = (await screen(appPage, terminalId)).split('\n');
  const row = rows.findIndex((text) => text.startsWith('sel42ected-word'));
  const canvas = appPage.locator(`[data-apack-terminal="${terminalId}"] canvas`);
  const box = (await canvas.boundingBox())!;
  const cellHeight = box.height / rows.length;
  // Well inside the word, whatever a cell's width is: the grid starts at the gutter's edge
  const x = box.x + 8 + 30;
  const y = box.y + (row + 0.5) * cellHeight;

  await appPage.mouse.dblclick(x, y);
  // The word is selected once the broker has said where it ends, which only the canvas shows. A copy made before that is
  // of the one cell under the pointer, so copying goes on until it is of the word
  const copied = async () => {
    await appPage.keyboard.press(process.platform === 'darwin' ? 'Meta+c' : 'Control+Shift+c');
    return electronApp.evaluate(({ clipboard }) => clipboard.readText());
  };
  await expect.poll(copied).toBe('sel42ected-word');
});

/**
 * A program that paints colors of its own chooses them by the ground it is told of. The computer's theme is known to main
 * alone, so this is what shows that it comes as far as a shell.
 */
test('a shell is told the theme of the computer where the app follows it', async ({ app, appPage, electronApp }) => {
  // What the computer would be set to, and `system` gives it back its own say
  const computerIs = (theme: 'light' | 'dark' | 'system') =>
    electronApp.evaluate(({ nativeTheme }, source) => void (nativeTheme.themeSource = source), theme);
  const appearance = async (value: string) =>
    expect(await app.ask('host/settings', 'update', { target: { kind: 'app' }, path: ['appearance'], value })).toMatchObject({ ok: true });
  const toldToAShell = async () => {
    const terminalId = await openTerminal(appPage);
    await type(appPage, terminalId, 'echo "ground=[$COLORFGBG]"\n');
    let told: string | undefined;
    await expect.poll(async () => (told = /ground=\[([\d;]+)\]/.exec(await screen(appPage, terminalId))?.[1])).toBeDefined();
    return told;
  };
  await appearance('system');
  try {
    // The theme and what asks for a terminal reach the backend by two ways, and the second may be there first
    await computerIs('light');
    await expect.poll(toldToAShell).toBe('0;15');
    await computerIs('dark');
    await expect.poll(toldToAShell).toBe('15;0');
  } finally {
    await computerIs('system');
    await appearance('dark');
  }
});

/**
 * A target is a broker somewhere else, reached through a command. Here it is a second broker on this
 * machine, reached through the broker's own proxy — everything `ssh host apack-terminal proxy …` is but
 * the transport — and the window draws its terminal from the socket the app puts in front of that command.
 */
test('a terminal on a target is drawn and typed at like any other', async ({ app, appPage }) => {
  // The one the app runs: a build that is named, or else the package's
  const { brokerBinary } = createRequire(import.meta.url)('@apackdev/terminal') as { brokerBinary(): string | undefined };
  const broker = process.env.APACK_TERMINAL_BINARY || brokerBinary();
  test.skip(broker === undefined || process.platform === 'win32', 'needs the broker @apackdev/terminal installs');
  const far = path.join(workDir!, 'far.sock');
  // Named where a person names one
  await app.openSettings({ kind: 'feature', featureRef: 'default-setup/terminal' });
  const target = appPage.getByRole('group', { name: 'Add to Targets' });
  await target.getByLabel('Name').fill('elsewhere');
  await target.getByLabel('Command').fill(`"${broker}" proxy --socket "${far}"`);
  await target.getByLabel('Command').press('Enter');
  await expect(appPage.getByRole('button', { name: 'Remove elsewhere' })).toBeVisible();
  await app.navigate(CODE);

  const drawn = appPage.locator('[data-apack-terminal]');
  const ids = (): Promise<string[]> => drawn.evaluateAll((all) => all.map((el) => (el as HTMLElement).dataset.apackTerminal!));
  const before = await ids();
  // The line's own menu is the button after this one: others have a button of its name too
  await appPage.getByRole('button', { name: 'New terminal', exact: true }).locator('xpath=following-sibling::button').click();
  await appPage.getByRole('menuitem', { name: 'New terminal on elsewhere' }).click();
  let terminalId: string | undefined;
  await expect.poll(async () => (terminalId = (await ids()).find((id) => !before.includes(id)))).toBeTruthy();
  await expect(appPage.locator(`[data-apack-terminal="${terminalId!}"][data-terminal-drawn]`)).toBeVisible();
  await expect(appPage.getByRole('tree', { name: 'Terminals' }).getByRole('treeitem').last()).toContainText('elsewhere');

  await type(appPage, terminalId!, 'echo fa$((1+1))r\n');
  await expect.poll(() => screen(appPage, terminalId!)).toContain('fa2r');
  // The broker the command reached is one of its own, listening where the command said
  expect(fs.existsSync(far), 'no broker was started where the target said').toBe(true);
});

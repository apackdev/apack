/**
 * Takes a picture of everything the app draws, in both themes and at two widths: each surface, each page of Settings, and
 * what opens over them. The app is filled with data first that looks like somebody's (`look/data.ts`). The kit comes last, as
 * its own page shows it, part by part.
 *
 *     npm run dev:drive -- drive/look.ts
 *     LOOK_ONLY=settings,code-file LOOK_THEMES=light LOOK_WIDTHS=1400 npm run dev:drive -- drive/look.ts
 *
 * What there is comes from the app itself: its surfaces, the pages that Settings lists, whatever says it opens a menu, a
 * list or a popover, and what is named with "…" at its end, which asks something before it acts. What shows only once
 * something else was pressed is a line of `look/scenes.ts`.
 *
 * The pictures are in `.apack/drive/screenshots/look`, side by side in its `index.html`. The report beside them has the
 * texts that are too faint to read, what scrolls though all of it would nearly fit, and what could not be drawn, of which
 * `not-drawn` has a picture as far as it came.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { drive, type AppDriver } from '@apackdev/tools/testing';
import { fill } from './look/data.ts';
import {
  faintTexts,
  findOpeners,
  outOfSight,
  settled,
  slightScrolls,
  type FaintText,
  type Opener,
  type SlightScroll,
} from './look/on-screen.ts';
import { SCENES, SOON } from './look/scenes.ts';

const listOf = (variable: string, otherwise: string[]) => process.env[variable]?.split(',').filter(Boolean) ?? otherwise;
const THEMES = listOf('LOOK_THEMES', ['dark', 'light']);
/** The first is what most screens have. What opens over a screen looks the same at any other, so it is taken at the first */
const WIDTHS = listOf('LOOK_WIDTHS', ['1400', '1000']).map(Number);
/** Parts of the pictures' files to take, such as `code-file`. All, when there are none */
const ONLY = listOf('LOOK_ONLY', []);
const fileOf = (name: string) => name.replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '');
const isWanted = (name: string) => ONLY.length === 0 || ONLY.some((part) => fileOf(name).includes(part));

/** What may be open over the screen, the last being what opened it, for lists of any other kind */
const OPEN = '[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [aria-haspopup][aria-expanded="true"]';
/** How much of the window a surface has, the chat having the rest, and a page of Settings, which is shown whole */
const SHARE = { surface: 72, settings: 95 };

interface Picture {
  name: string;
  theme: string;
  width: number;
  file: string;
}

/** A surface or a page of Settings, and the way there */
interface Place {
  at: string;
  arrive(): Promise<void>;
}

drive('look at everything', async ({ app, appPage: page, electronApp }) => {
  await keepToTheWindow(electronApp);
  const data = await fill(app, page);
  const pictures: Picture[] = [];
  /** What could not be drawn, with why */
  const failed = new Map<string, string>();
  const faint: Found<FaintText & { theme: string }> = new Map();
  const slight: Found<SlightScroll> = new Map();

  const { surfaceIds } = await app.getContext();
  const surfaces = surfaceIds.filter((id) => id !== 'host/settings').map((at): Place => ({ at, arrive: () => openSurface(app, page, at) }));
  const places = [...surfaces, ...(await settingsPages(app, page))];

  const takeAs = async (theme: string, width: number, name: string) => {
    await page.evaluate(settled);
    const file = `${theme}-${width}/${fileOf(name)}`;
    await app.screenshot(`look/${file}`);
    pictures.push({ name, theme, width, file: `${file}.png` });
    for (const text of await page.evaluate(faintTexts))
      note(faint, `${theme} ${text.color} ${text.on} ${text.element}`, { ...text, theme }, name);
    for (const scroll of await page.evaluate(slightScrolls)) note(slight, `${scroll.way} ${scroll.element}`, scroll, name);
  };

  for (const [theme, width] of THEMES.flatMap((theme) => WIDTHS.map((width) => [theme, width] as const))) {
    await inTheme(app, page, theme);
    /** What was opened in this theme: it opens the same wherever it is met again, unless it is another surface's */
    const opened = new Set<string>();
    const take = (name: string) => takeAs(theme, width, name);

    /**
     * Does what a person does for a picture, and leaves what it opened. What can't be done is said, with a picture of where it
     * came to a stand, and not tried in the other theme or at the other width: the rest goes on
     */
    const attempt = async (name: string, act: () => Promise<unknown>, leave?: () => Promise<unknown>) => {
      if (failed.has(name)) return;
      const before = await page.locator(OPEN).count();
      const tryTo = async (what: string, step: () => Promise<unknown>) => {
        try {
          await step();
          return true;
        } catch (error) {
          failed.set(what, inShort(error));
          await app.screenshot(`look/not-drawn/${theme}-${width}/${fileOf(what)}`);
          return false;
        }
      };
      const isDrawn = await tryTo(name, act);
      // What didn't come can't be left either
      if (leave) await (isDrawn ? tryTo(`${name}, leaving it`, leave) : leave().catch(() => {}));
      for (let i = 0; i < 6 && (await page.locator(OPEN).count()) > before; i++) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(250);
      }
    };

    /** Opens one thing, and answers whether anything came: what asks the system for a folder shows nothing here */
    const open = async ({ selector, name, by }: Opener): Promise<boolean> => {
      const before = await page.locator(OPEN).count();
      const opener = page.locator(selector);
      // Some can be pressed only once the pointer is over what they belong to, which Tailwind calls their group
      const group = opener.locator('xpath=ancestor::*[contains(concat(" ", @class, " "), " group ")][1]');
      if ((await group.count()) > 0) await group.hover({ ...SOON, force: true });
      await opener.click(by === 'press' ? SOON : { ...SOON, button: 'right', position: { x: 12, y: 10 } });
      return hasOpened(before, name);
    };
    const hasOpened = async (before: number, name: string): Promise<boolean> => {
      const opened = page.waitForFunction((was) => document.querySelectorAll(was.open).length > was.before, { open: OPEN, before }, SOON);
      if (!name.endsWith('…')) await opened;
      return opened.then(
        () => true,
        () => false,
      );
    };

    /**
     * Everything the screen says it can open, once each, and what the rows of a menu ask before they act. `again` draws the
     * screen anew: what was opened before may have taken an opener away, as the bar over a chosen word goes with the choice
     */
    const openEach = async (at: string, on: string, again: () => Promise<unknown>) => {
      if (width !== WIDTHS[0]) return;
      const taken = new Set<string>();
      const named = new Map<string, number>();
      // The rows of a list have one menu, whatever each is called. What a name counts is no part of what it opens
      const isNew = ({ isAround, by, kind, name }: Opener) => {
        const known = [isAround ? '' : at, kind, by === 'press' ? name : ''].join().replace(/\d+/g, '#');
        if (opened.has(known)) return false;
        opened.add(known);
        return true;
      };
      // With the pointer over none of them: a row shows some of its buttons only under it, and has them in its menu too
      const drawnNow = async () => {
        await page.mouse.move(1, 1);
        return page.evaluate(findOpeners);
      };
      let openers = (await drawnNow()).filter(isNew);
      const drawAgain = async () => {
        await again();
        const drawn = await drawnNow();
        // A row whose menu was open is a selected one now, and drawn as such
        openers = openers.map(
          (one) => drawn.find(({ kind }) => kind === one.kind) ?? drawn.find(({ by, name }) => by === one.by && name === one.name) ?? one,
        );
      };
      let hasLedAway = false;
      for (let index = 0; index < openers.length; index++) {
        const opener = openers[index];
        /** Once more, over a screen that is drawn anew where what was chosen before has led away from it, or covers it */
        const openIt = async () => {
          if (hasLedAway || !(await page.locator(openers[index].selector).isVisible())) await drawAgain();
          hasLedAway = false;
          return open(openers[index]);
        };
        // Without the time of day and this run's own folder, which some rows name, a picture is called the same in every run
        const name = opener.name.replace(/\d+:\d\d(:\d\d)?( [AP]M)?|apack-look-\w+/g, '').trim();
        const words = opener.by === 'press' ? name.slice(0, 40) : `menu of ${name.slice(0, 24)}`;
        // Two can begin alike, as the row of a thread does and the name of the same thread under the message
        const time = (named.get(words) ?? 0) + 1;
        named.set(words, time);
        const picture = `${on}, ${words}${time > 1 ? ` (${time})` : ''}`;
        let asking: string[] = [];
        await attempt(picture, async () => {
          if (!(await openIt())) return;
          const shown = (await page.locator(OPEN).last().innerText()) || picture;
          if (taken.has(shown) || !isWanted(picture)) return;
          taken.add(shown);
          await take(picture);
          const rows = await page.locator('[role="menuitem"]:not([aria-disabled="true"])').allInnerTexts();
          asking = rows.flatMap((row) => /.*…/.exec(row)?.[0] ?? []);
        });
        for (const row of asking)
          await attempt(`${picture}, ${row}`, async () => {
            const before = await page.locator(OPEN).count();
            await openIt();
            await page.getByRole('menuitem', { name: row }).click(SOON);
            await page
              .locator('[role="menu"]')
              .first()
              .waitFor({ ...SOON, state: 'detached' });
            if (await hasOpened(before, row)) await take(`${picture}, ${row}`);
            else hasLedAway = true;
          });
      }
    };

    for (const { at, arrive } of [...places, { at: 'everywhere', arrive: places[0].arrive }]) {
      const name = nameOf(at);
      const isSettings = at.startsWith('settings/');
      const goThere = async () => {
        await page.setViewportSize({ width, height: Math.round(width * 0.7) });
        // In a corner with nothing under it: a row shows what can be done with it while the pointer is over it, and no longer
        await page.mouse.move(1, 1);
        await app.sendEvent({ type: 'RESTORE_CHAT' });
        await app.sendEvent({ type: 'RESIZE_PANEL', panel: 'canvas', size: isSettings ? SHARE.settings : SHARE.surface });
        await arrive();
        if (isSettings) await growToHold(page, '[data-settings-page]');
      };
      if (at !== 'everywhere' && isWanted(name))
        await attempt(name, async () => {
          await goThere();
          await take(name);
          await openEach(at, name, goThere);
        });
      for (const scene of SCENES.filter((one) => one.at === at)) {
        const picture = at === 'everywhere' ? scene.name : `${name}, ${scene.name}`;
        if (!isWanted(picture)) continue;
        const draw = async () => {
          await goThere();
          await scene.open(page, data);
          if (scene.isChat) await app.sendEvent({ type: 'MAXIMIZE_CHAT' });
        };
        const leave = async () => scene.leave?.(page, data);
        await attempt(
          picture,
          async () => {
            await draw();
            await take(picture);
            if (scene.opensMore) await openEach(at, picture, () => leave().then(draw));
          },
          leave,
        );
      }
    }
  }

  // It has no app behind it, and takes the place of the window's page, so nothing can come after it
  if (isWanted('the kit'))
    for (const theme of THEMES) {
      await page.goto(new URL(`gallery.html?theme=${theme}`, page.url()).href);
      for (const part of await page.locator('main > section').all()) {
        const { height } = (await part.boundingBox())!;
        await page.setViewportSize({ width: WIDTHS[0], height: Math.ceil(height) + 96 });
        await part.evaluate((section) => section.scrollIntoView());
        await takeAs(theme, WIDTHS[0], `the kit, ${await part.getByRole('heading').first().innerText()}`);
      }
    }

  data.remove();
  writeIndex(pictures);
  await app.report('look', {
    pictures: pictures.length,
    'not in the app': data.missing,
    'not drawn': Object.fromEntries(failed),
    'too faint': [...faint.values()].sort((a, b) => a.contrast - b.contrast),
    'scrolls by less than a row': [...slight.values()],
  });
});

/** What is wrong on some of the pictures, once each, with the names of those it is on */
type Found<T> = Map<string, T & { in: string[] }>;

function note<T>(found: Found<T>, key: string, what: T, picture: string) {
  const known = found.get(key);
  if (!known) found.set(key, { ...what, in: [picture] });
  else if (!known.in.includes(picture)) known.in.push(picture);
}

/** What went wrong, and what was waited for, which is the third line of what Playwright says */
const inShort = (error: unknown) =>
  (error instanceof Error ? error.message : String(error))
    .split('\n')
    .slice(0, 3)
    .filter((line) => !line.startsWith('Call log'))
    .map((line) => line.trim())
    .join(' ');

/** What the system would show on the screen of whoever is at this machine, and wait for there, is called off */
async function keepToTheWindow(electronApp: ElectronApplication) {
  await electronApp.evaluate(({ dialog, shell }) => {
    dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
    dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false });
    shell.openExternal = async () => {};
    shell.openPath = async () => '';
    shell.showItemInFolder = () => {};
  });
}

/** What the pictures of a place are called: a surface by its feature, a page of Settings by its own path */
const nameOf = (place: string) => place.replace(/^default-setup\//, '').replaceAll('/', ' ');

/** Has the app drawn in a theme as its setting does it */
async function inTheme(app: AppDriver, page: Page, theme: string) {
  const outcome = await app.ask('host/settings', 'update', { target: { kind: 'app' }, path: ['appearance'], value: theme });
  if (!outcome.ok) throw new Error(`The app has no theme "${theme}": ${outcome.failure.message}`);
  await page.waitForFunction((name) => document.documentElement.dataset.theme === name, theme);
}

/** Shows a surface as it opens. It keeps the page it was left on, from which its first breadcrumb leads back */
async function openSurface(app: AppDriver, page: Page, id: string) {
  await app.navigate(id);
  const trail = page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('listitem').getByRole('button');
  if ((await trail.count()) > 1) await trail.first().click(SOON);
}

/** Makes the window as tall as it takes for what scrolls around `inside` to be seen whole */
async function growToHold(page: Page, inside: string) {
  const { width, height } = page.viewportSize()!;
  const more = await page.evaluate(outOfSight, inside);
  if (more > 0) await page.setViewportSize({ width, height: height + Math.ceil(more / (SHARE.settings / 100)) + 8 });
}

/** The pages that Settings lists, each named `settings/<what it is called when it is open>` */
async function settingsPages(app: AppDriver, page: Page): Promise<Place[]> {
  // The button beside some of them, for the toolbar, is the one that has a label
  const rows = page.getByTestId('settings-pages').locator('button:not([aria-label])');
  await app.navigate('host/settings');
  await rows.first().waitFor();
  const pages: Place[] = [];
  for (const [index, row] of (await rows.all()).entries()) {
    await row.click();
    const id = await page.locator('[data-settings-page]').getAttribute('data-settings-page');
    pages.push({
      at: `settings/${id}`,
      async arrive() {
        await app.navigate('host/settings');
        await rows.nth(index).click();
        await page.locator(`[data-settings-page="${id}"]`).waitFor(SOON);
      },
    });
  }
  return pages;
}

/** All pictures on one page, each beside itself in the other theme and at the other width */
function writeIndex(pictures: Picture[]) {
  const rows = [...new Set(pictures.map(({ name }) => name))].map((name) => {
    const cells = pictures
      .filter((picture) => picture.name === name)
      .map(({ file, theme, width }) => {
        const picture = `<a href="${file}"><img loading="lazy" src="${file}" alt=""></a>`;
        return `<figure>${picture}<figcaption>${theme}, ${width}</figcaption></figure>`;
      });
    return `<h2>${name.replace(/[<&]/g, ' ')}</h2>\n<div>${cells.join('')}</div>`;
  });
  const style = [
    'body { margin: 16px; background: #888; color: #fff; font: 13px system-ui }',
    'div { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; align-items: start }',
    'figure { margin: 0 } img { display: block; width: 100% } h2 { margin: 20px 0 6px; font-size: 14px }',
  ];
  const head = `<!doctype html><meta charset="utf-8"><title>What the app draws</title><style>${style.join(' ')}</style>`;
  const folder = path.resolve(process.env.E2E_SCREENSHOT_DIR ?? '.apack/drive/screenshots', 'look');
  fs.writeFileSync(path.join(folder, 'index.html'), `${[head, ...rows].join('\n')}\n`);
}

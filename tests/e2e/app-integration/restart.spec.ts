// What Chromium keeps for the app's pages, over a restart that is asked for right after it was stored: the choices of a window,
// what a site in the in-app browser knows the person by, what that site has cached, and its zoom. Chromium writes some of it only
// after the app has quit, so an app whose process is ended too soon starts without it (`packages/main/src/modules/app-end.ts`).
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect, test } from '@playwright/test';
import { launchApp, removeDataDir, waitForAppReady, type LaunchedApp } from '@apackdev/tools/testing';
import { BROWSER, openLink, serveSite } from '../site-in-browser.ts';

let folder: string;
let site: Awaited<ReturnType<typeof serveSite>>;
let app: LaunchedApp | undefined;

test.beforeEach(async () => {
  // Each close is bounded by the app's work rather than this clock (`launchApp`'s, which is `closeApp`)
  test.setTimeout(0);
  folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-restart-')));
  site = await serveSite('<p>a site</p>');
});
test.afterEach(async () => {
  await app?.close({ keepProfile: false });
  app = undefined;
  await site.close();
  await removeDataDir(folder);
});

/** Starts the app over what the one before it left, with the site in its browser */
async function start() {
  app = await launchApp({ userDataDir: path.join(folder, 'data'), logFile: test.info().outputPath('app.log') });
  await waitForAppReady(app.page);
  await openLink(app.page, site.url);
  const { app: electron, page } = app;
  /** Answers with what `code` comes to in the site's page, once that is there */
  const inSite = (code: string) =>
    electron.evaluate(
      async ({ webContents }, [url, script]) => {
        const found = webContents.getAllWebContents().find((contents) => contents.getURL() === url && !contents.isLoading());
        return found?.executeJavaScript(script);
      },
      [site.url, code] as const,
    );
  const zoom = () =>
    electron.evaluate(({ webContents }, url) => {
      const found = webContents.getAllWebContents().find((contents) => contents.getURL() === url);
      return found?.getZoomFactor();
    }, site.url);
  await expect.poll(() => inSite('document.body.textContent')).toBe('a site');
  return { electron, page, inSite, zoom };
}

test('starts again with what a window and a site stored a moment before', async () => {
  const { electron, page, inSite, zoom } = await start();
  // What is started in its place only says so: an app would be nobody's to close
  const started = path.join(folder, 'started');
  await electron.evaluate(
    ({ app: main }, [execPath, script]) => {
      const relaunch = main.relaunch.bind(main);
      main.relaunch = () => relaunch({ execPath, args: ['-e', script] });
    },
    [process.execPath, `require('fs').writeFileSync(${JSON.stringify(started)}, '')`] as const,
  );
  await page.evaluate(
    ([browser, url]) => {
      const tabs: { id: string; url: string }[] = (window as any).applicationState.readSurface(browser).data.tabs;
      window.electronAPI!.browser.setZoom(tabs.find((tab) => tab.url === url)!.id, 1.5);
    },
    [BROWSER, site.url] as const,
  );
  await expect.poll(zoom).toBe(1.5);
  await inSite(`(async () => {
    localStorage.setItem('kept', 'by the site');
    document.cookie = 'signed-in=yes; max-age=3600';
    await (await caches.open('site')).put('/kept', new Response('in its cache'));
  })()`);
  await page.evaluate(() => {
    localStorage.setItem('kept', 'by the window');
    void window.electronAPI!.apiStatus.relaunch();
  });
  await expect.poll(() => fs.existsSync(started)).toBe(true);

  const again = await start();
  const found = await again.inSite(`(async () => [
    localStorage.getItem('kept'), document.cookie, await (await caches.match('/kept'))?.text(),
  ])()`);
  expect(found).toEqual(['by the site', 'signed-in=yes', 'in its cache']);
  expect(await again.zoom()).toBe(1.5);
  expect(await again.page.evaluate(() => localStorage.getItem('kept'))).toBe('by the window');
});

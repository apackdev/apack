// What a window's page may do, asked of the real one: a sandbox flag and a policy are text until Chromium enforces them.
import * as fs from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ElectronApplication, Page } from '@playwright/test';
import { test, expect, waitForAppReady } from '@apackdev/tools/testing';

/** What the policy refused in any window since the app started, which Chromium says on the console and the app logs */
async function refusals(page: Page): Promise<string[]> {
  const log = await page.evaluate(async () => (await window.electronAPI!.apiStatus.getStatus()).rendererLogPath!);
  return fs
    .readFileSync(log, 'utf-8')
    .split('\n')
    .filter((line) => line.includes('Content Security Policy'));
}

async function popOut(electronApp: ElectronApplication, page: Page): Promise<Page> {
  const opened = electronApp.waitForEvent('window');
  await page.evaluate(() => window.electronAPI!.surfaces.popout('default-setup/pages'));
  const popout = await opened;
  await expect(popout.getByTestId('page-canvas')).toBeVisible();
  return popout;
}

// First in the file: the case below has a policy refuse things on purpose
test('every surface opens, in the window and out of it, without asking for what the policy refuses', async ({
  app,
  appPage,
  electronApp,
}) => {
  const { surfaceIds } = await app.getContext();
  expect(surfaceIds.length).toBeGreaterThan(0);
  for (const surface of surfaceIds) {
    await app.navigate(surface);
    // Where a screen reader goes for what a surface draws. A page has one, so none may bring another
    await expect(appPage.getByRole('main'), surface).toHaveCount(1);
  }
  const popout = await popOut(electronApp, appPage);
  await popout.close();
  expect(await refusals(appPage)).toEqual([]);
});

test('a window runs no script that its content brought, whatever way it came', async ({ appPage, electronApp }) => {
  // Over http on this machine, as a dev server is. Only the development environment lets one in
  const elsewhere = http.createServer((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/javascript', 'Access-Control-Allow-Origin': '*' });
    response.end('window.__ran.push("another origin")');
  });
  await new Promise<void>((resolve) => elsewhere.listen(0, '127.0.0.1', resolve));
  const address = `http://127.0.0.1:${(elsewhere.address() as AddressInfo).port}/script.js`;
  const popout = await popOut(electronApp, appPage);
  try {
    for (const page of [appPage, popout]) {
      const { ran, refused } = await page.evaluate(async (address) => {
        const scope = window as typeof window & { __ran?: string[] };
        const ran: string[] = (scope.__ran = []);
        const refused: string[] = [];
        document.addEventListener('securitypolicyviolation', (event) => refused.push(`${event.effectiveDirective} ${event.blockedURI}`));
        const content = document.body.appendChild(document.createElement('div'));
        const loads = (element: HTMLElement) =>
          new Promise((resolve) => {
            element.onload = element.onerror = resolve;
            content.append(element);
          });

        content.append(Object.assign(document.createElement('script'), { textContent: 'window.__ran.push("inline")' }));
        content.insertAdjacentHTML('beforeend', '<button onclick="window.__ran.push(\'attribute\')"></button>');
        content.querySelector('button')!.click();
        content.insertAdjacentHTML('beforeend', '<a href="javascript:window.__ran.push(\'link\')"></a>');
        content.querySelector('a')!.click();
        await loads(Object.assign(document.createElement('script'), { src: address }));
        await loads(Object.assign(document.createElement('script'), { src: address, type: 'module' }));
        await loads(Object.assign(document.createElement('script'), { src: 'data:text/javascript,window.__ran.push("data")' }));
        // From a timer: what the debugger evaluates, this function among it, may make code of text
        await new Promise<void>((resolve) => {
          setTimeout(() => {
            try {
              new Function('window.__ran.push("text")')();
            } catch {
              /* refused */
            }
            resolve();
          });
        });
        // Said on a later turn than the one that refused
        await new Promise((resolve) => setTimeout(resolve));
        content.remove();
        return { ran, refused };
      }, address);

      expect(ran).toEqual([]);
      expect(refused).toEqual([
        'script-src-elem inline',
        'script-src-attr inline',
        'script-src-elem inline',
        `script-src-elem ${address}`,
        `script-src-elem ${address}`,
        'script-src-elem data',
        'script-src eval',
      ]);
    }
    // What the case above reads to find nothing in
    expect((await refusals(appPage)).length).toBeGreaterThan(0);
  } finally {
    await popout.close();
    elsewhere.close();
  }
});

test('a window has no Node, and runs in the operating system’s sandbox', async ({ appPage, electronApp }) => {
  const popout = await popOut(electronApp, appPage);
  try {
    for (const page of [appPage, popout]) {
      expect(await page.evaluate(() => ['require', 'process', 'module', 'Buffer', 'global'].filter((name) => name in window))).toEqual([]);
      const window = await electronApp.browserWindow(page);
      expect(
        await window.evaluate(({ webContents }) => {
          const { sandbox, contextIsolation, nodeIntegration, webviewTag } = webContents.getLastWebPreferences()!;
          return { sandbox, contextIsolation, nodeIntegration, webviewTag };
        }),
      ).toEqual({ sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false });
    }
  } finally {
    await popout.close();
  }
  // Electron says it of a process on macOS and Windows
  const pages = await electronApp.evaluate(({ app }) => app.getAppMetrics().filter((process) => process.type === 'Tab'));
  expect(pages.length).toBeGreaterThan(0);
  if (process.platform !== 'linux') expect(pages.filter((page) => !page.sandboxed)).toEqual([]);
});

/**
 * Has `page` go to another site, as what it shows could have it do, and answers whether the app refused and where the
 * page is then.
 *
 * Playwright waits for a navigation it saw begin until the page has had another one, and the app is shared by every
 * spec of the worker. So the page is sent to its own address after it, whatever came of the first.
 */
async function sentElsewhere(electronApp: ElectronApplication, page: Page): Promise<{ refused: boolean | undefined; at: string }> {
  const address = page.url();
  const window = await electronApp.browserWindow(page);
  const answer = await window.evaluateHandle(({ webContents }) => {
    const answer: { refused?: boolean } = {};
    webContents.once('will-navigate', (event: { defaultPrevented: boolean }) => (answer.refused = event.defaultPrevented));
    return answer;
  });
  try {
    await page.evaluate(() => {
      location.href = 'https://elsewhere.invalid/';
    });
    const read = () => answer.evaluate(({ refused }) => refused);
    await expect.poll(read).toBeDefined();
    return { refused: await read(), at: page.url() };
  } finally {
    await page.goto(address);
    await waitForAppReady(page);
  }
}

test('a window stays on its page, opens no other, and has only the permissions the app uses', async ({ appPage, electronApp }) => {
  // Where a link goes, in place of the browser of whoever runs this
  await electronApp.evaluate(({ shell }) => {
    const main = globalThis as typeof globalThis & { __followed?: string[] };
    main.__followed = [];
    shell.openExternal = async (url) => void main.__followed!.push(url);
  });
  const popout = await popOut(electronApp, appPage);
  try {
    for (const page of [appPage, popout]) {
      const address = page.url();
      expect(await sentElsewhere(electronApp, page)).toEqual({ refused: true, at: address });

      expect(await page.evaluate(() => open('https://elsewhere.invalid/followed'))).toBeNull();

      const permissions = await page.evaluate(async () => {
        const names = ['clipboard-read', 'clipboard-write', 'notifications', 'geolocation', 'camera', 'microphone', 'midi', 'local-fonts'];
        const states = names.map(async (name) => [name, (await navigator.permissions.query({ name: name as PermissionName })).state]);
        return Object.fromEntries(await Promise.all(states)) as Record<string, string>;
      });
      expect(permissions).toEqual({
        'clipboard-read': 'granted',
        'clipboard-write': 'granted',
        notifications: 'denied',
        geolocation: 'denied',
        camera: 'denied',
        microphone: 'denied',
        midi: 'denied',
        'local-fonts': 'denied',
      });
    }
    const followed = await electronApp.evaluate(() => (globalThis as typeof globalThis & { __followed?: string[] }).__followed);
    expect(followed).toEqual(['https://elsewhere.invalid/followed', 'https://elsewhere.invalid/followed']);
  } finally {
    await popout.close();
  }
});

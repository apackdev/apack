// A site of its own for a spec to have in the in-app browser
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';
import type { AppDriver } from '@apackdev/tools/testing';

export const BROWSER = 'default-setup/browser';

/** Serves `html` until it is closed */
export async function serveSite(html: string): Promise<{ url: string; close(): Promise<void> }> {
  const site = http.createServer((_request, response) => {
    response.setHeader('content-type', 'text/html');
    response.end(html);
  });
  await new Promise<void>((resolve) => {
    site.listen(0, '127.0.0.1', resolve);
  });
  return {
    url: `http://127.0.0.1:${(site.address() as AddressInfo).port}/`,
    async close() {
      await new Promise((resolve) => {
        site.close(resolve);
        site.closeAllConnections();
      });
    },
  };
}

/** Opens `url` as a link anywhere in the app does, which shows the browser with its tab up */
export async function openLink(page: Page, url: string): Promise<void> {
  await page.evaluate(([to, link]) => (window as any).applicationState.sendToSurface(to, { type: 'LINK.OPEN', url: link }), [
    BROWSER,
    url,
  ] as const);
}

/**
 * Serves `html` and opens it as a link. A tab the backend is asked for stays behind the one that is up, which any test before
 * in the same app may have left.
 */
export async function openSite(app: AppDriver, page: Page, html: string): Promise<{ url: string; close(): Promise<void> }> {
  const { url, close } = await serveSite(html);
  await openLink(page, url);

  return {
    url,
    async close() {
      const ids = await page.evaluate(
        ([of, address]) => {
          const tabs: { id: string; url: string }[] = (window as any).applicationState.readSurface(of).data.tabs;
          return tabs.filter((tab) => tab.url === address).map((tab) => tab.id);
        },
        [BROWSER, url] as const,
      );
      await app.ask(BROWSER, 'close', { ids });
      await close();
    },
  };
}

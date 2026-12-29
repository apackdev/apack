import type { Page } from '@playwright/test';
import { waitForAppReady } from '@apackdev/tools/testing';

/** Does something on the page that shows every component of the kit (`packages/renderer/src/boot/gallery.ts`) */
export async function onTheKitsPage(page: Page, look: () => Promise<void>) {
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

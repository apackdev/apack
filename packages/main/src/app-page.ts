import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import type { AppInitConfig } from './AppInitConfig.ts';
import { getAppEnvironment } from './app-environment.ts';

/**
 * Loads the app's page into a window. The query tells the page what it is for: a pop-out, and of which surface.
 *
 * **A checkout's build has a second page, for the development environment**, whose policy lets in the servers that
 * serve a pack's frontend as it is edited (`packages/renderer/content-security-policy.ts`). A packaged app is never in
 * that environment and has no such page.
 */
export async function loadAppPage(
  window: BrowserWindow,
  renderer: AppInitConfig['renderer'],
  query: Record<string, string> = {},
): Promise<void> {
  if (renderer instanceof URL) {
    const url = new URL(renderer);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    await window.loadURL(url.href);
  } else {
    const page = getAppEnvironment().env === 'development' ? 'index.development.html' : 'index.html';
    await window.loadFile(join(renderer.directory, page), { query });
  }
}

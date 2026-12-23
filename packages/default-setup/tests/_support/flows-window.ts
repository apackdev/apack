// Flows and Scripts in a window, over the backend they have in the app: what a page shows is what its views answer, and a
// button does what its command does. For a spec in jsdom, which imports this before anything of the backend's.
import './backend-in-jsdom.ts';
import * as path from 'node:path';
import { definePack } from '@apackdev/sdk/define';
import { pageSurface } from '@apackdev/sdk/fe';
import { resolveName } from '@apackdev/sdk/ids';
import { byRole, fakePrompts, mount, settle } from '@apackdev/sdk/testing/fe';
import { setupPackTests, startApp, startShell } from '@apackdev/testing/harness';
import { vi } from 'vitest';
import { shallowRef, type Component } from 'vue';

vi.mock('@apackdev/ui/design/CodeEditor', () => import('./code-editor.ts'));
vi.mock('@apackdev/ui/design/DiffEditor', () => import('./diff-editor.ts'));
// What the code editor completes from is what the app's packs declare, which this window has none of
vi.mock('@apackdev/ui/monaco/scripts', () => ({ useDslLibs: () => shallowRef() }));

/** The shell shows the pages as this pack's. What they ask goes to the pack of the two features */
const SHOWN_AS = 'window';
await setupPackTests({
  pack: definePack({ id: SHOWN_AS, name: 'Window', features: {} }),
  packDir: path.resolve(import.meta.dirname, '../..'),
});
await import('./flows-pack.ts');

// Loaded here rather than by the first test that opens one: what a page is made of takes a while to be compiled
const PAGES = {
  scripts: { opens: ['Script'], page: (await import('#features/scripts/page.vue')).default },
  flows: { opens: ['Flow'], page: (await import('#features/flows/page.vue')).default },
};

type Answers = NonNullable<Parameters<typeof fakePrompts>[0]>;

/** Opens the page of a feature as the app does, with who answers what it asks */
export async function openPage(feature: keyof typeof PAGES, answers: Answers = {}) {
  const { page, opens } = PAGES[feature];
  const surface = pageSurface({ ref: resolveName(feature, SHOWN_AS), label: feature, page, opens });
  const app = await startApp({ systems: ['flows/flows'] });
  const prompts = fakePrompts(answers);
  const shell = await startShell({ surfaces: { [feature]: surface }, prompts });
  const root = await mount(surface.canvas as Component);
  return { app, shell, prompts, root };
}

/** Goes to a field, and writes in place of what it says */
export async function write(field: HTMLElement, text: string): Promise<void> {
  field.focus();
  Object.assign(field, { value: text });
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
}

/** Presses a button that opens a menu, and then a row of it */
export async function choose(button: HTMLElement, row: string): Promise<void> {
  button.click();
  await settle();
  byRole('menuitem', row).click();
  await settle();
}

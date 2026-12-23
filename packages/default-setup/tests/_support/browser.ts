// The browser's rows as a window has them: what it asks of them, and what it then follows
import { startApp } from '@apackdev/testing/harness';
import type { browserCommands } from '#features/browser/be/commands.ts';
import type { browserViews } from '#features/browser/be/views.ts';
import type { BrowserWindow } from '#features/browser/be/types.ts';

type Commands = typeof browserCommands;
type Views = typeof browserViews;

export async function startBrowser() {
  const app = await startApp({ systems: [] });
  const run = async <Name extends keyof Commands>(name: Name, ...[args]: Parameters<Commands[Name]['run']>) => {
    const ended = await app.ask('browser', { type: name, ...args });
    if (!ended.ok) throw new Error(`${name}: ${ended.failure.message}`);
    return ended.value as ReturnType<Commands[Name]['run']>;
  };
  const follow = <Name extends keyof Views>(name: Name, ...args: Parameters<Views[Name]>) =>
    app.watchView<ReturnType<Views[Name]>>('browser', name, args[0]);
  const read = async <Name extends keyof Views>(name: Name, ...args: Parameters<Views[Name]>) => {
    const view = follow(name, ...args);
    const first = await view.next();
    view.stop();
    if (!first.ok) throw new Error(`${name} could not be read`);
    return first.value;
  };
  return {
    app,
    run,
    follow,
    read,
    /** A window's tabs as its strip has them: each by its address, with the name of the group it is in */
    strip: async (window: BrowserWindow = 'main') => {
      const { tabs, groups } = await read('tabs', { window });
      return tabs.map(({ url, group }) => (group ? `${url} in ${groups.find(({ id }) => id === group)?.name}` : url));
    },
  };
}

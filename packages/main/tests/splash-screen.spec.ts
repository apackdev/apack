// What stands on the screen until the main window does. It is the app's only window for a while, so what matters is that
// it stays until the app takes it away, goes when it does, and never keeps the app from quitting.
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

interface TestWindow extends EventEmitter {
  destroyed: number;
  shown: number;
  scripts: string[];
}
const electron = vi.hoisted(() => ({ windows: [] as TestWindow[] }));
vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events');
  class BrowserWindow extends EventEmitter {
    destroyed = 0;
    shown = 0;
    scripts: string[] = [];
    webContents = { executeJavaScript: async (script: string) => void this.scripts.push(script) };
    constructor() {
      super();
      electron.windows.push(this as never);
    }
    loadFile = async () => {};
    isDestroyed = () => this.destroyed > 0;
    setOpacity = () => {};
    show = () => void this.shown++;
    destroy = () => void this.destroyed++;
  }
  return { BrowserWindow };
});
const { SplashScreen } = await import('../src/modules/splash-screen/SplashScreen.ts');

let app: EventEmitter & { getVersion: () => string };
let splash: InstanceType<typeof SplashScreen>;
const window = () => electron.windows[0]!;
beforeEach(() => {
  vi.stubEnv('PLAYWRIGHT_TEST', '');
  electron.windows.length = 0;
  app = Object.assign(new EventEmitter(), { getVersion: () => '0.4.0' });
  splash = new SplashScreen(app as never);
  splash.show();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

/** What its page says in the element `id`, after the scripts it was sent */
function says(id: string): string | undefined {
  const page = new Map<string, { textContent?: string }>();
  const document = { getElementById: (name: string) => page.get(name) ?? page.set(name, {}).get(name)! };
  for (const script of window().scripts) new Function('document', script)(document);
  return page.get(id)?.textContent;
}

/** Whether the person can close it now */
function closes(): boolean {
  const preventDefault = vi.fn();
  window().emit('close', { preventDefault });
  return preventDefault.mock.calls.length === 0;
}

it('appears once it is drawn, with the version, and says what it is told to the letter', () => {
  expect(window().shown).toBe(0);
  window().emit('ready-to-show');
  expect(window().shown).toBe(1);
  expect(says('version')).toBe('v0.4.0');
  splash.updateStatus('It can’t start: "\\" isn\'t a path\n');
  expect(says('status')).toBe('It can’t start: "\\" isn\'t a path\n');
});

it('is not the person’s to close, unless the app is quitting', () => {
  expect(closes()).toBe(false);
  app.emit('before-quit');
  expect(closes()).toBe(true);
});

it('goes once, whether or not it ever appeared', async () => {
  const going = Promise.all([splash.close(), splash.close()]);
  // Drawn only now, as it goes
  window().emit('ready-to-show');
  await going;
  await splash.close();
  expect(window().shown).toBe(0);
  expect(window().destroyed).toBe(1);
  splash.updateStatus('too late');
  expect(window().scripts).toEqual([]);
});

it('stays off the screen in a test run', () => {
  vi.stubEnv('PLAYWRIGHT_TEST', 'true');
  window().emit('ready-to-show');
  expect(window().shown).toBe(0);
});

// The page a window shows once it has failed is markup in index.html and a script beside it, so what runs here is the
// two together: a button renamed in one and not in the other is a button that does nothing.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const read = (file: string) => fs.readFileSync(path.join(import.meta.dirname, '..', file), 'utf-8');

const APP_API = { rendererReady: vi.fn(), apiStatus: { reload: vi.fn(), relaunch: vi.fn(), openLogFile: vi.fn() } };

interface FailingWindow extends EventTarget {
  __showErrorPage(title: string, detail?: string | { message: string; stack?: string }): void;
  __hideErrorPage(title: string): void;
  electronAPI?: typeof APP_API;
  location: { reload: () => void };
}

/** A window with the app's page in it, and what its error page's script did to it */
function openPage({ electronAPI }: { electronAPI?: typeof APP_API } = { electronAPI: APP_API }) {
  const page = new DOMParser().parseFromString(read('index.html'), 'text/html');
  const target = Object.assign(new EventTarget(), { electronAPI, location: { reload: vi.fn() } }) as unknown as FailingWindow;
  const copied = vi.fn(async (_text: string) => {});
  new Function('window', 'document', 'navigator', read('public/error-page.js'))(target, page, { clipboard: { writeText: copied } });
  const at = (id: string) => page.getElementById(id)!;
  return {
    window: target,
    at,
    copied,
    shown: () => at('error-page').style.display === 'flex' && at('app').style.display === 'none',
    /** Rejects a promise nobody handles, as the browser says so */
    async reject(reason: unknown) {
      const event = Object.assign(new Event('unhandledrejection', { cancelable: true }), { reason });
      target.dispatchEvent(event);
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
  };
}

afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe('the page of a window that failed', () => {
  it('shows a rejection nobody handled, and none that the app handled after the page saw it', async () => {
    const { window, at, shown, reject } = openPage();
    const handled = (event: Event) => event.preventDefault();
    window.addEventListener('unhandledrejection', handled);
    await reject(new Error('vendor cancellation'));
    expect(shown()).toBe(false);

    window.removeEventListener('unhandledrejection', handled);
    await reject(new Error('startup failed'));
    expect(shown()).toBe(true);
    expect(at('error-detail').textContent).toContain('startup failed');
  });

  it('says what went wrong, and folds the stack away where there is none', () => {
    const { window, at } = openPage();
    window.__showErrorPage('The backend stopped', { message: 'It was killed' });
    expect(at('error-title').textContent).toBe('The backend stopped');
    expect(at('error-subtitle').textContent).toBe('It was killed');
    expect(at('error-detail').closest('details')!.style.display).toBe('none');

    window.__hideErrorPage('The backend stopped');
    window.__showErrorPage('Something went wrong', 'Error: at main.ts');
    expect(at('error-subtitle').textContent).toBe('The application encountered an unexpected error.');
    expect(at('error-detail').textContent).toBe('Error: at main.ts');
    expect(at('error-detail').closest('details')!.style.display).toBe('');
  });

  it('has its window shown, which a page that is starting has hidden until it is ready', () => {
    const inApp = openPage();
    expect(APP_API.rendererReady).not.toHaveBeenCalled();
    inApp.window.__showErrorPage('Something went wrong');
    expect(APP_API.rendererReady).toHaveBeenCalledOnce();

    const inBrowser = openPage({});
    inBrowser.window.__showErrorPage('Something went wrong');
    expect(inBrowser.shown()).toBe(true);
  });

  it('keeps the first failure, and is taken down only by the one it shows', () => {
    const { window, at, shown } = openPage();
    window.__showErrorPage('First');
    window.__showErrorPage('Second');
    expect(at('error-title').textContent).toBe('First');
    window.__hideErrorPage('Second');
    expect(shown()).toBe(true);
    window.__hideErrorPage('First');
    expect(shown()).toBe(false);
    expect(at('app').style.display).toBe('');
  });

  it('copies the message and the stack, and says that it did', async () => {
    vi.useFakeTimers();
    const { window, at, copied } = openPage();
    window.__showErrorPage('Failed', { message: 'It was killed', stack: 'Error: at main.ts' });
    at('error-subtitle').click();
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    at('copy-stack-btn').dispatchEvent(click);
    // The click would fold the stack that is being copied
    expect(click.defaultPrevented).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(copied.mock.calls).toEqual([['It was killed'], ['Error: at main.ts']]);
    expect(at('copy-stack-btn').textContent).toBe('Copied!');
    await vi.advanceTimersByTimeAsync(1500);
    expect(at('copy-stack-btn').textContent).toBe('Copy');
  });

  it('reloads, restarts and opens the log through the app, and reloads the page where there is no app', () => {
    const inApp = openPage();
    inApp.at('error-reload').click();
    inApp.at('error-restart').click();
    inApp.at('error-logs').click();
    expect(APP_API.apiStatus.reload).toHaveBeenCalledOnce();
    expect(APP_API.apiStatus.relaunch).toHaveBeenCalledOnce();
    expect(APP_API.apiStatus.openLogFile).toHaveBeenCalledOnce();
    expect(inApp.window.location.reload).not.toHaveBeenCalled();

    const inBrowser = openPage({});
    inBrowser.at('error-reload').click();
    expect(inBrowser.window.location.reload).toHaveBeenCalledOnce();
  });
});

/**
 * The whole of a live drive session, for a shim that has a page and wants to be driven.
 *
 * Everything it needs it already has from the fixture — the app is launched, onboarding bypassed, the
 * viewport pinned and the output captured — so this adds the channel and the waiting, and nothing about
 * launching an app. `attachedSession` below assembles the same four pieces over a page nobody here
 * launched, which is what lets `createSession` not know which it was given.
 *
 * **It returns when the session ends**, which is the one structural requirement. The fixture's teardown
 * is the code after `await use(...)`: a body that never returns skips `app.close()`, the listener
 * removal and the data-dir policy. So `/close` resolves this, and a signal resolves this, rather than
 * either killing the process where it stands.
 */
import * as fs from 'node:fs';
import type { Page } from '@playwright/test';
import { _appDirOf } from '@apackdev/sdk/utils';
import { createSession, type EngineSession, type SessionPage } from './session.ts';
import { createAppDriver, waitForAppReady } from '../index.ts';
import { connectApiClient } from './api-client.ts';

/** The `AppDriver` members the engine serves, taken whole rather than one callback at a time */
export type EngineAppDriver = {
  readonly screenshot: (name: string) => Promise<unknown>;
  readonly waitForState: (check: string, timeoutMs?: number) => Promise<unknown>;
  readonly waitForSurface: (surfaceId: string, timeoutMs?: number) => Promise<unknown>;
};

/**
 * The real window, for a session someone is looking at.
 *
 * One method, because one act needs it: a viewport Playwright sets is emulated *inside* the window, so in
 * a shown run it letterboxes the app against the desktop. Given this port, `/set-viewport` moves the
 * window itself and what the agent sees is what a user would; given none, it sets the emulated viewport,
 * which is what keeps a suite's layout deterministic. `src/launch-env.ts`'s `pinsViewport` is the one
 * decision of which run is which. An attached session has no window at all, and takes the emulated one.
 */
export type EngineWindow = {
  /** Resizes the window and answers with the size it actually took, which need not be the one asked for */
  readonly setContentSize: (width: number, height: number) => Promise<{ width: number; height: number }>;
};

/** The app's state value as the window exposes it, which is all these waits read */
type AppWindow = {
  applicationState?: { read(): { at?: string } | undefined };
  __disableOnboardingUI?: () => void;
};

async function reloadWindow(page: Page): Promise<void> {
  await page.reload();
  await page.waitForFunction(
    () => {
      const app = window as unknown as AppWindow;
      const value = app.applicationState?.read()?.at;
      if (typeof value !== 'string') return false;
      // The fixture dismisses onboarding once, as the app launches, so a reloaded window comes back sitting
      // in it. Dismissed from inside the poll because it can arrive at any point during the boot
      if (value.startsWith('onboarding.')) app.__disableOnboardingUI?.();
      return value === 'running.connected';
    },
    null,
    // oxlint-disable-next-line apack/clock -- Playwright gives a wait nothing else
    { timeout: 60_000 },
  );
}

export const asSessionPage = (page: Page, app: EngineAppDriver, window?: EngineWindow): SessionPage => ({
  evaluateExpression: (source) => page.evaluate(source),
  // Playwright's argument type is `Unboxed<A>`, which unwraps a `JSHandle` into what it points at. The
  // engine never passes one — every argument here is a plain JSON value from a request body — so the two
  // are the same type at every call, and the cast is where that is stated rather than inferred
  evaluateWith: (fn, arg) => page.evaluate(fn as (value: unknown) => unknown, arg as unknown),
  exposeFunction: (name, callback) => page.exposeFunction(name, callback),
  reload: () => reloadWindow(page),
  click: (selector) => page.click(selector),
  fill: (selector, text) => page.fill(selector, text),
  press: (key, selector) => (selector === undefined ? page.keyboard.press(key) : page.press(selector, key)),
  ariaSnapshot: () => page.locator('body').ariaSnapshot(),
  setViewport: async (width, height) => {
    // An emulated viewport is applied exactly, and `setViewportSize` resolves once it has been; a real
    // window clamps, so only it can say what the answer is
    if (window === undefined) {
      await page.setViewportSize({ width, height });
      return { width, height };
    }
    return window.setContentSize(width, height);
  },
  screenshot: (name) => app.screenshot(name),
  waitForState: (check, timeoutMs) => app.waitForState(check, timeoutMs),
  waitForSurface: (surfaceId, timeoutMs) => app.waitForSurface(surfaceId, timeoutMs),
});

/**
 * Runs `work` with an unwind stack, closing any registered handles in reverse order if it throws.
 *
 * **A handle left open does not fail, it hangs.** Node keeps running while one is, so a step that failed with the CDP
 * connection open would print its reason and then sit there for ever, which reads as the verb hanging. Every handle
 * opened during attach is registered as soon as it is acquired, so a failure rethrows unchanged while closing
 * everything already open.
 *
 * **A failure in the cleanup must not replace the one being cleaned up after.** `close` here is a socket
 * and a CDP connection, either of which can throw on a connection that has already gone — and letting that
 * through would hand the caller an error about tidying up in place of the one it needs. So each close is attempted and
 * its own failure dropped; the work's error is always what is rethrown.
 *
 * @internal
 */
export async function _attachRollback<T>(work: (deferClose: (close: () => Promise<void> | void) => void) => Promise<T>): Promise<T> {
  await using unwind = new AsyncDisposableStack();
  const result = await work((close) => {
    unwind.defer(async () => {
      // Dropped, never rethrown: see above — a close that fails must not become the reason the caller is given
      try {
        await close();
      } catch {
        /* the handle is gone, which is what closing wanted */
      }
    });
  });
  unwind.move();
  return result;
}

export async function attachedSession(options: AttachedSessionOptions): Promise<AttachedSession> {
  const { attachToApp } = await import('./cdp-page.ts');
  return _attachRollback(async (deferClose) => {
    const { page, detach } = await attachToApp({ debugPort: options.debugPort });
    deferClose(detach);
    await waitForAppReady(page);

    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(`[page error] ${error.stack ?? error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(`[console.error] ${message.text()}`);
    });

    const sessionPage = asSessionPage(page, createAppDriver(page, options.screenshotDir));

    const api = await connectApiClient({ appDir: _appDirOf(options.dataDir) });
    deferClose(() => api.close());

    const session = createSession({
      page: sessionPage,
      api,
      takeErrors: () => errors.splice(0, errors.length),
      // Read per call, as the launched session does: the app writes to it for as long as it is up
      readLog: () => (options.logPath !== undefined && fs.existsSync(options.logPath) ? fs.readFileSync(options.logPath, 'utf-8') : ''),
    });
    await session.ready();

    return {
      session,
      // Lets go without closing: the app was not this connection's to open and is not its to end
      detach: async () => {
        await api.close();
        await detach();
      },
    };
  });
}

export interface AttachedSessionOptions {
  /** From the app's session file — the port it published */
  readonly debugPort: number;
  /** The running app's userData directory (where `apack/api-runtime.json` lives). */
  readonly dataDir: string;
  /** Where `/screenshot` writes */
  readonly screenshotDir: string;
  /** The app's log, which `/logs` reads. Absent means `/logs` answers empty rather than guessing */
  readonly logPath?: string;
}

export interface AttachedSession {
  readonly session: EngineSession;
  readonly detach: () => Promise<void>;
}

export type { EngineResult, EngineSession, SessionApi, SessionPage } from './session.ts';

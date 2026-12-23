import type { SettingsRecovery, SettingsSnapshot, SettingsTarget } from '@apackdev/sdk/types';
export type { SettingsTarget } from '@apackdev/sdk/types';

/**
 * The verbs a drive session answers, over one already-open page. `packages/apack-testing/CLAUDE.md` says
 * why the engine exists at all.
 *
 * **Nothing here touches Playwright's types.** The page arrives as `SessionPage` and the app's API as
 * `SessionApi`, so every verb is exercised in process against a fake — a session spec that had to launch
 * Electron would be an E2E test, where the subject here is the behaviour rather than the app.
 *
 * **Ending anything is not here.** The page, the connection and the app belong to whoever opened them, which is
 * what lets a question be asked of an app somebody else is holding. A session knows only how to do things to an app.
 */

/**
 * What every verb returns, and why a failure is a value rather than a throw.
 *
 * A verb is asked for an answer, so a throw tells the asker only that something went wrong and loses
 * which verb and why. `ok: false` with the message keeps the session usable: a bad query is an answer, and
 * the next verb can still be asked.
 */
export type EngineResult = { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly error: string };

/**
 * What a verb needs from a page — and the two kinds of evaluation are separate methods on purpose.
 *
 * Playwright reads a **string** as an expression and a **function** as something to serialise and call
 * with an argument; a string plus an argument silently drops the argument. One method taking either
 * would make that mistake available at every call site, so the port names which is which. The string
 * form is also what `/eval` needs: an expression goes through CDP, where a renderer CSP that forbids
 * `unsafe-eval` cannot reach it, which an in-page `new Function` would not survive.
 */
export interface SessionPage {
  /** Evaluate a source expression in the page; no argument, because a string form cannot receive one */
  evaluateExpression: (source: string) => Promise<unknown>;
  /** Evaluate a function in the page with one serialisable argument */
  evaluateWith: <A>(fn: (arg: A) => unknown, arg: A) => Promise<unknown>;
  exposeFunction: (name: string, callback: (payload: unknown) => void) => Promise<void>;
  screenshot: (name: string) => Promise<unknown>;
  /** Clicks what `selector` matches, waiting for it as Playwright's own click does */
  click: (selector: string) => Promise<unknown>;
  /** Replaces what `selector` matches with `text` */
  fill: (selector: string, text: string) => Promise<unknown>;
  /** A key, to `selector` when given and to the page otherwise */
  press: (key: string, selector?: string) => Promise<unknown>;
  /**
   * The page's accessibility tree, as text.
   *
   * What a screenshot is for a person, this is for an agent: readable, diffable, and costing no image
   * tokens. It is also the only one of the two that says what a thing *is* rather than where it is.
   */
  ariaSnapshot: () => Promise<string>;
  /**
   * Resizes what the app renders into.
   *
   * **A port method rather than `page.setViewportSize` at the call site**, because the right act depends on
   * whether anyone is looking at the window. Playwright's viewport is an emulation *inside* the real
   * window, so in a visible run it draws the app into a corner and leaves the desktop showing through the
   * rest — which is the defect `pinsViewport` (`src/launch-env.ts`) was written for, and which asking for a
   * viewport would otherwise reintroduce by hand. So a shown window is resized for real and a hidden one
   * gets the emulation, and the session says what it wants rather than how.
   *
   * Reading the size needs no method of its own: `window.innerWidth` is true whichever of the two happened.
   *
   * It answers with the size that was *taken*, which need not be the size asked for — a window has a minimum
   * and clamps to it.
   */
  setViewport: (width: number, height: number) => Promise<{ width: number; height: number }>;
  /**
   * Reloads the window and returns when it is usable again, onboarding included.
   *
   * It is the only thing that makes every surface re-read its data: a surface's state is what its system sent
   * it, so a write made outside that system — `/transact`, the database console, `apack db exec` — is invisible
   * to the view until something asks again. Navigating between surfaces does not, because the actor
   * survives; a new connection does, because the bus asks every system to publish and each one
   * answers with its startup data.
   *
   * Returning *usable* rather than merely reloaded is what an implementation owes: the fixture dismisses
   * onboarding once, as the app launches, so a reloaded window comes back sitting in it.
   */
  reload: () => Promise<unknown>;
  /**
   * The fixture's own waits, which are what `/wait` is for.
   *
   * They come from the `AppDriver` rather than being rebuilt here: a `page.waitForFunction` over the
   * snapshot already exists, handles a dotted state path, and resolves on the state arriving. Without a
   * verb for them an agent has only `/state` to re-request in a loop, which is the polling this repo
   * avoids wherever something event-driven exists — and here it does.
   */
  waitForState: (check: string, timeoutMs?: number) => Promise<unknown>;
  waitForSurface: (surfaceId: string, timeoutMs?: number) => Promise<unknown>;
}

/**
 * What a verb needs from the app's API, kept as narrow as `SessionPage` so every verb stays testable in process
 * against a fake. `api-client.ts` is the real one. Each rejects with why: a refusal, a failure, an app that has gone.
 */
export interface SessionApi {
  /** Asks a feature by name and resolves with its answer */
  ask: <Answer = unknown>(to: string, name: string, args: object) => Promise<Answer>;
  /** Sends a system an event, resolving once the app took it */
  send: (to: string, event: { type: string; [key: string]: unknown }) => Promise<void>;
  /** What one of a feature's views shows now */
  read: <Value = unknown>(feature: string, view: string) => Promise<Value>;
}

/** What the session needs besides the page: its own connection, the fixture's diagnostics, and how to end */
export interface SessionDeps {
  readonly page: SessionPage;
  /** The drive session's own connection to the app, which `system`, `query`, `transact` and the settings verbs travel over */
  readonly api: SessionApi;
  /** Renderer errors the fixture collected, read and cleared — see `drainErrors` */
  readonly takeErrors: () => readonly string[];
  /**
   * The app's own log, as text.
   *
   * A function rather than the text, because a session outlives any one reading of it. Reading the file
   * is the caller's: the session takes ports, and `node:fs` in here would be the first of them to need a
   * real filesystem to test against.
   */
  readonly readLog: () => string;
}

/** An event a surface or the shell was given, as the in-page bridge reports it */
export interface SeenEvent {
  readonly to?: string;
  readonly type: string;
  readonly event: Record<string, unknown>;
}

/**
 * The name the in-page bridge calls, and the flag that stops it being installed twice.
 *
 * Exported so a spec asserts against the same string the page is given rather than a copy of it.
 */
export const BRIDGE_FUNCTION = '__driveEngineEmit';
export const BRIDGE_FLAG = '__driveEngineBridge';

/**
 * How many captured events the session holds before it starts dropping the oldest.
 *
 * The bridge sees every event in the app, and an idle session still emits a steady
 * stream — so a buffer nobody drains grows for as long as the session is open. Dropping the oldest keeps the
 * ones an agent asking "what just happened" wants, and `dropped` says how many it missed.
 */
export const MAX_SEEN_EVENTS = 1_000;

/** The feature that runs query and transaction code against the live engine */
export const DEVELOPER = 'host/developer';

const SETTINGS = 'host/settings';

/**
 * Runs a verb and turns any throw into the failure half of `EngineResult`.
 *
 * The message is kept whole and prefixed with the verb: `Error.message` alone loses which verb failed
 * and, for a page evaluation, the in-page detail that says where.
 */
const attempt = async (what: string, run: () => Promise<unknown>): Promise<EngineResult> => {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    return { ok: false, error: `${what}: ${error instanceof Error ? error.message : String(error)}` };
  }
};

/**
 * Wraps an agent's expression so a result that cannot cross the process boundary is described instead.
 *
 * `page.evaluate` can only return a structured-cloneable value, which is why the fixture's `getState`
 * returns `snapshot.value` and never the snapshot: a live snapshot carries non-serializable references and
 * functions. Without this, asking for one gets an opaque Playwright failure. Attempting the clone in the
 * page keeps `/eval` total — every expression gets an answer — and leaves `JSON.stringify` in the body
 * as the way to ask for more.
 */
export const evalSource = (body: string): string => `(async () => {
  const value = await (async function () { ${body} }).call(window);
  try {
    structuredClone(value);
    return { cloneable: true, value };
  } catch {
    return {
      cloneable: false,
      described: Object.prototype.toString.call(value),
      keys: value && typeof value === 'object' ? Object.keys(value).slice(0, 40) : [],
    };
  }
})()`;

type Evaluated = { cloneable: true; value: unknown } | { cloneable: false; described: string; keys: readonly string[] };

/** What `wait` waits for: a dotted state path, or a surface arriving. Exactly one, never both */
export type WaitTarget = { readonly state: string } | { readonly surface: string };

export interface EngineSession {
  evaluate: (body: string) => Promise<EngineResult>;
  send: (event: Record<string, unknown>) => Promise<EngineResult>;
  system: (to: string, event: Record<string, unknown>) => Promise<EngineResult>;
  query: (code: string) => Promise<EngineResult>;
  transact: (code: string) => Promise<EngineResult>;
  state: () => Promise<EngineResult>;
  wait: (target: WaitTarget, timeoutMs?: number) => Promise<EngineResult>;
  navigate: (surfaceId: string) => Promise<EngineResult>;
  screenshot: (name: string) => Promise<EngineResult>;
  /** A surface's published state, or one dotted path into it */
  surface: (ref: string, path?: string) => Promise<EngineResult>;
  click: (selector: string) => Promise<EngineResult>;
  fill: (selector: string, text: string) => Promise<EngineResult>;
  press: (key: string, selector?: string) => Promise<EngineResult>;
  snapshot: () => Promise<EngineResult>;
  /** What the app is rendering into, in CSS pixels */
  viewport: () => Promise<EngineResult>;
  /** Resizes it — the real window where one is shown, the emulated viewport where none is */
  setViewport: (width: number, height: number) => Promise<EngineResult>;
  /** The settings as stored */
  settings: () => Promise<EngineResult>;
  /** Writes one setting relative to an explicit app, pack/group or feature owner. */
  setSetting: (target: SettingsTarget, path: string, value: unknown) => Promise<EngineResult>;
  /** The app's own log lines, newest last; fails when `since` names a line the log does not hold */
  logs: (options: { since?: string; source?: string }) => Promise<EngineResult>;
  /** Reloads the window and returns once it is connected again, with the in-page bridge back */
  reload: () => Promise<EngineResult>;
  drainEvents: () => EngineResult;
  drainDrops: () => Promise<EngineResult>;
  drainErrors: () => EngineResult;
  /**
   * Installs the in-page bridge, which `drainEvents` answers from; a caller awaits it before asking anything. The page
   * keeps it once the session has ended: nothing undoes an `exposeFunction`
   */
  ready: () => Promise<void>;
}

export function createSession({ page, api, takeErrors, readLog }: SessionDeps): EngineSession {
  const seen: SeenEvent[] = [];
  let dropped = 0;

  /** Puts an event in the buffer `/events` drains, oldest dropped past the cap */
  const record = (event: SeenEvent): void => {
    seen.push(event);
    if (seen.length > MAX_SEEN_EVENTS) {
      seen.shift();
      dropped += 1;
    }
  };

  /**
   * Sends to the window's root actor, which is all `/send` and `/navigate` each do.
   *
   * `/navigate` does not then wait for the surface to arrive, unlike `AppDriver.navigate`: a session has `/wait`
   * for that, and pairing them here would make the cheap verb pay for the slow one.
   */
  const sendToApp = (message: Record<string, unknown>): Promise<unknown> =>
    page.evaluateWith((event: Record<string, unknown>) => {
      (window as unknown as { applicationState: { send: (event: unknown) => void } }).applicationState.send(event);
      return null;
    }, message);

  /** `isUnlimited`: whoever drives an app waits for its answer, where a person at the console is asked first */
  const runCode = (kind: 'query' | 'transaction', code: string): Promise<unknown> =>
    api.ask<{ result?: unknown }>(DEVELOPER, 'runCode', { kind, code, isUnlimited: true }).then(({ result }) => result);

  /**
   * Hooks the app's actor inspection up to `BRIDGE_FUNCTION`, which is a callback into this process rather
   * than a buffer the engine reads back: what was seen outlives the document it was seen in.
   *
   * Idempotent through a flag on `window`, and called again after a reload, where a fresh document has
   * dropped both the hook and the flag.
   *
   * **The hook outlives the session that installed it**: nothing in the page can be told a session ended, so
   * after one exits the hook keeps calling a function no process serves, and the next session to attach is
   * handed those calls before its own `exposeFunction` lands — Playwright refuses each, as a rejected promise.
   * In the app's window an unhandled rejection is fatal (its error page), so every call is settled here: an
   * event no session is listening for is one nobody asked about.
   */
  const installBridge = () =>
    page.evaluateExpression(`(() => {
    const win = window;
    if (win.${BRIDGE_FLAG}) return null;
    win.${BRIDGE_FLAG} = true;
    const emit = (payload) => {
      try {
        win.${BRIDGE_FUNCTION}?.(payload)?.catch?.(() => {});
      } catch {
        // The function is absent, or threw before answering: the same event nobody is listening for
      }
    };
    win.applicationState?.onEvent?.((record) => {
      const event = record?.event;
      if (!event || typeof event.type !== 'string') return;
      const to = record.to;
      let copy;
      try {
        copy = JSON.parse(JSON.stringify(event));
      } catch {
        // An event that will not serialise still happened, and that it did is worth reporting
        copy = {};
      }
      emit({ to, type: event.type, event: copy });
    });
    return null;
  })()`);

  return {
    ready: async () => {
      await page.exposeFunction(BRIDGE_FUNCTION, (payload) => record(payload as SeenEvent));
      await installBridge();
    },

    reload: () =>
      attempt('reload', async () => {
        // The port returns when the window is usable again, so there is nothing to wait for here
        await page.reload();
        // A fresh document dropped the inspector and the flag that guards it; `exposeFunction` survives
        await installBridge();
        return null;
      }),

    evaluate: (body) =>
      attempt('eval', async () => {
        const result = (await page.evaluateExpression(evalSource(body))) as Evaluated;
        if (result.cloneable) return result.value;
        throw new Error(
          `the result is not serialisable (${result.described}`
            + `${result.keys.length > 0 ? `, keys: ${result.keys.join(', ')}` : ''})`
            + ' — return JSON.stringify(...) or a projection of it instead',
        );
      }),

    send: (event) => attempt('send', () => sendToApp(event)),

    system: (to, event) => attempt('system', () => api.send(to, event as { type: string }).then(() => null)),

    query: (code) => attempt('query', () => runCode('query', code)),
    transact: (code) => attempt('transact', () => runCode('transaction', code)),

    state: () =>
      attempt('state', () =>
        page.evaluateExpression(`(() => {
      const snap = window.applicationState?.read();
      return {
        value: snap?.at,
        surface: snap?.data?.activeSurfaceId ?? '',
        surfaces: [...(snap?.data?.surfaceIds ?? [])],
      };
    })()`),
      ),

    /** The fixture's wait, so a reply arrives when the state does rather than when something asks again */
    wait: (target, timeoutMs) =>
      attempt('wait', async () => {
        if ('state' in target) await page.waitForState(target.state, timeoutMs);
        else await page.waitForSurface(target.surface, timeoutMs);
        return target;
      }),

    navigate: (surfaceId) => attempt('navigate', () => sendToApp({ type: 'SELECT_SURFACE', surface: surfaceId })),

    /**
     * A surface's published state, which is what a view is actually showing.
     *
     * Over `evaluateExpression` rather than a port method of its own: the shell already holds every
     * running surface's actor, so this is a read of the page and not a new capability. Before it existed
     * the same expression was written out by hand at every call site, which is four chances to get the
     * ref or the optional chain wrong.
     */
    surface: (ref, at) =>
      attempt('surface', () =>
        page.evaluateExpression(`(() => {
      const snap = window.applicationState?.readSurface?.(${JSON.stringify(ref)});
      if (!snap) return { running: false };
      const data = snap.data ?? {};
      const at = ${JSON.stringify(at ?? '')};
      // No path asked for: the whole data, which is what a surface publishes
      if (!at) return { running: true, state: data };
      const value = at.split('.').reduce((held, key) => (held == null ? held : held[key]), data);
      return { running: true, state: value ?? null };
    })()`),
      ),

    click: (selector) =>
      attempt('click', async () => {
        await page.click(selector);
        return selector;
      }),
    fill: (selector, text) =>
      attempt('fill', async () => {
        await page.fill(selector, text);
        return selector;
      }),
    press: (key, selector) =>
      attempt('press', async () => {
        await page.press(key, selector);
        return key;
      }),
    snapshot: () => attempt('snapshot', () => page.ariaSnapshot()),

    /**
     * What the app is rendering into, asked of the window rather than of Playwright.
     *
     * `page.viewportSize()` answers `null` until something has set one, and a resized *window* never moves
     * it at all — so it reports the emulation and not the app. `window.innerWidth` is the size the layout
     * actually has, which is the question.
     */
    viewport: () => attempt('viewport', () => page.evaluateExpression('({ width: window.innerWidth, height: window.innerHeight })')),

    /**
     * Answers with the size that was taken, not the size that was asked for.
     *
     * It echoed its argument at first, on the reasoning that measuring after a real window moved would
     * sometimes read the size before it. That race could not be reproduced — 12 set-then-read cycles, none
     * stale — and the echo is wrong in a case that does occur: the main window has a 900x600 minimum, so
     * `/set-viewport {400,300}` answered `{400,300}` while the window sat at `{900,600}`. The port asks
     * whoever applied the size what it became, which costs no extra round trip either way.
     */
    setViewport: (width, height) => attempt('setViewport', () => page.setViewport(width, height)),

    /** The settings as they apply, with their lifecycle status and what declares them */
    settings: () =>
      attempt('settings', async () => {
        const shown = await api.read<{ snapshot: SettingsSnapshot } | { recovery: SettingsRecovery }>(SETTINGS, 'snapshot');
        if ('recovery' in shown) throw new Error('the settings need repair before they can be read; open the app to repair them');
        return shown.snapshot;
      }),

    setSetting: (target, at, value) =>
      attempt('setSetting', async () => {
        await api.ask(SETTINGS, 'update', { target, path: at.split('.'), value });
      }),

    logs: ({ since, source }) =>
      attempt('logs', async () => {
        const lines = readLog().split('\n').filter(Boolean);
        const at = since === undefined ? -1 : lines.findIndex((line) => line.includes(since));
        // A marker nobody can find is a failure, not an empty filter: answering with the whole log would be
        // read as "everything here is new", which is the same bytes as a right answer and a wrong meaning
        if (since !== undefined && at === -1) {
          throw new Error(`no line contains ${JSON.stringify(since)}, so there is nothing to answer "since"`);
        }
        const after = lines.slice(at + 1);
        return source === undefined ? after : after.filter((line) => line.includes(source));
      }),

    screenshot: (name) =>
      attempt('screenshot', async () => {
        await page.screenshot(name);
        return name;
      }),

    /**
     * Read and cleared, so each call answers "since you last asked" rather than "since the session began".
     *
     * `dropped` rather than a bare array: a session the agent has not asked in a while has lost its
     * oldest events, and a reader comparing counts needs to know that happened.
     */
    drainEvents: () => {
      const value = { events: seen.splice(0, seen.length), dropped };
      dropped = 0;
      return { ok: true, value };
    },

    /**
     * The dropped sends, read **and cleared**, which is what lets a long session end cleanly.
     *
     * The fixture reads `window.__droppedSends` after the drive body and throws if it is not empty — a
     * check written for a test, where a drop should fail the thing that caused it. A session running for
     * an hour would collect every drop and fail at the very end, naming them all and blaming the
     * session. Clearing here hands them to whoever asked instead.
     */
    drainDrops: () =>
      attempt('drops', () =>
        page.evaluateExpression(`(() => {
      const win = window;
      const dropped = win.__droppedSends ?? [];
      win.__droppedSends = [];
      return dropped;
    })()`),
      ),

    /** The same bargain as `drainDrops`, for the renderer errors the fixture accumulates without bound */
    drainErrors: () => ({ ok: true, value: takeErrors() }),
  };
}

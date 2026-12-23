// The verbs a live drive session answers, against a fake page and a fake connection to the app. What is checked is that
// every verb answers rather than throws, and what each asks of the page or the app.
import { describe, expect, it, vi } from 'vitest';
import {
  BRIDGE_FLAG,
  BRIDGE_FUNCTION,
  createSession,
  DEVELOPER,
  evalSource,
  MAX_SEEN_EVENTS,
  type EngineResult,
  type SeenEvent,
  type SessionApi,
  type SessionPage,
} from '../../src/engine/session.ts';
import { asSessionPage } from '../../src/engine/index.ts';
import type { Page } from '@playwright/test';

/** A page that records what it was asked and lets a test answer for it, plus the bridge's own callback */
function fakePage() {
  let emit: ((payload: unknown) => void) | undefined;
  let reloaded = false;
  /** What the page was asked to do, in order, so a verb's effect is what the assertions see */
  const acted: string[] = [];
  const expressions: string[] = [];
  const evaluateExpression = vi.fn(async (source: string): Promise<unknown> => {
    expressions.push(source);
    return null;
  });
  const evaluateWith = vi.fn(async (fn: (arg: never) => unknown, arg: unknown): Promise<unknown> => {
    void fn;
    void arg;
    return null;
  });
  const page: SessionPage = {
    evaluateExpression,
    evaluateWith: evaluateWith as SessionPage['evaluateWith'],
    exposeFunction: vi.fn(async (name: string, callback: (payload: unknown) => void) => {
      expect(name, 'the page is given the exported name, not a copy of it').toBe(BRIDGE_FUNCTION);
      emit = callback;
    }),
    screenshot: vi.fn(async () => Buffer.from('')),
    click: vi.fn(async (selector: string) => {
      acted.push(`click ${selector}`);
    }),
    fill: vi.fn(async (selector: string, text: string) => {
      acted.push(`fill ${selector}=${text}`);
    }),
    press: vi.fn(async (key: string, selector?: string) => {
      acted.push(`press ${key}${selector ? ` @${selector}` : ''}`);
    }),
    ariaSnapshot: vi.fn(async () => '- button "Send"'),
    // Clamps to 900x600 as the real window does, so what the session answers with is visibly not its argument
    setViewport: vi.fn(async (width: number, height: number) => {
      acted.push(`viewport ${width}x${height}`);
      return { width: Math.max(width, 900), height: Math.max(height, 600) };
    }),
    // A real reload drops the page's globals; the flag the bridge guards itself with goes with them
    reload: vi.fn(async () => {
      reloaded = true;
      return undefined;
    }),
    waitForState: vi.fn(async () => undefined),
    waitForSurface: vi.fn(async () => undefined),
  };
  return {
    page,
    expressions,
    evaluateExpression,
    evaluateWith,
    acted,
    reload: page.reload as ReturnType<typeof vi.fn>,
    didReload: () => reloaded,
    waitForState: page.waitForState as ReturnType<typeof vi.fn>,
    waitForSurface: page.waitForSurface as ReturnType<typeof vi.fn>,
    emit: (event: SeenEvent) => emit?.(event),
  };
}

/** The app as a session reaches it: records what it was asked, and answers as a test says */
function fakeApi() {
  const ask = vi.fn(async (_to: string, _name: string, _args: object): Promise<unknown> => undefined);
  const send = vi.fn(async (_to: string, _event: { type: string }) => {});
  const read = vi.fn(async (_feature: string, _view: string): Promise<unknown> => undefined);
  return { api: { ask, send, read } as SessionApi, ask, send, read };
}

const sessionWith = (overrides: Partial<SessionPage> = {}) => {
  const fake = fakePage();
  const client = fakeApi();
  const errors = ['renderer blew up'];
  const log = ['[api] boot', '[brain] started a flow', '[api] a thing happened'].join('\n');
  const session = createSession({
    page: { ...fake.page, ...overrides },
    api: client.api,
    takeErrors: () => errors.splice(0, errors.length),
    readLog: () => log,
  });
  return { ...fake, ...client, session };
};

/** `drainEvents` answers with the batch and what it had to drop */
const drained = (result: { ok: boolean; value?: unknown }) => (result as { value: { events: SeenEvent[]; dropped: number } }).value;

describe('a verb always answers', () => {
  it('reports a value as ok', async () => {
    const { session } = sessionWith({ evaluateExpression: async () => ({ cloneable: true, value: 7 }) });
    await expect(session.evaluate('return 7')).resolves.toEqual({ ok: true, value: 7 });
  });

  /**
   * A throw would be a 500 and the agent would learn only that something went wrong. The verb's name is
   * in the message because a bare `Error.message` does not say which call produced it.
   */
  it('reports a throw as ok false, naming the verb', async () => {
    const { session } = sessionWith({
      evaluateExpression: async () => {
        throw new Error('page is gone');
      },
    });
    const result = await session.evaluate('return 1');

    expect(result.ok).toBe(false);
    expect(result).toMatchObject({ error: 'eval: page is gone' });
  });

  it('reports a non-Error throw too, rather than losing it', async () => {
    const { session } = sessionWith({
      evaluateExpression: async () => {
        throw 'just a string';
      },
    });
    await expect(session.evaluate('return 1')).resolves.toEqual({ ok: false, error: 'eval: just a string' });
  });
});

/**
 * The case that would otherwise cost an agent a confusing Playwright failure.
 *
 * `page.evaluate` returns only structured-cloneable values, and the first thing anyone asks for is the
 * state machine — which carries actor refs and functions. The clone is attempted in the page so the
 * answer is a description and an instruction, not a dropped request.
 */
describe('a result that cannot cross the boundary', () => {
  it('is described, with the keys and what to do instead', async () => {
    const { session } = sessionWith({
      evaluateExpression: async () => ({
        cloneable: false,
        described: '[object Object]',
        keys: ['send', 'getSnapshot'],
      }),
    });
    const result = await session.evaluate('return window.applicationState');

    expect(result.ok).toBe(false);
    expect(result).toMatchObject({ error: expect.stringContaining('not serialisable') });
    expect(result).toMatchObject({ error: expect.stringContaining('send, getSnapshot') });
    expect(result, 'and says how to ask for it').toMatchObject({
      error: expect.stringContaining('JSON.stringify'),
    });
  });

  it('leaves out the key list when there is none', async () => {
    const { session } = sessionWith({
      evaluateExpression: async () => ({ cloneable: false, described: '[object Function]', keys: [] }),
    });
    const result = await session.evaluate('return () => 1');

    expect(result).toMatchObject({ error: expect.stringContaining('[object Function])') });
    expect(result).not.toMatchObject({ error: expect.stringContaining('keys:') });
  });

  it('wraps the body as a call rather than splicing it into an expression', () => {
    // The body is a function body — `return` has to be legal in it, which an expression wrapper breaks
    expect(evalSource('return 1')).toContain('return 1');
    expect(evalSource('return 1')).toContain('structuredClone');
  });
});

describe('the in-page bridge', () => {
  it('installs the collector behind a flag, so a reconnect does not double it', async () => {
    const { session, expressions } = sessionWith();
    await session.ready();

    const installed = expressions.find((source) => source.includes(BRIDGE_FLAG));
    expect(installed, 'the flag guards the install').toContain(`if (win.${BRIDGE_FLAG}) return null;`);
    expect(installed).toContain(BRIDGE_FUNCTION);
  });

  it('collects what the page emits, and a drain empties it', async () => {
    const { session, emit } = sessionWith();
    await session.ready();

    emit({ type: 'SELECT_SURFACE', event: { surface: 'default-setup/notes' } });
    emit({ type: 'SOMETHING_ELSE', event: {} });

    expect(drained(session.drainEvents()).events.map((e) => e.type)).toEqual(['SELECT_SURFACE', 'SOMETHING_ELSE']);
    expect(drained(session.drainEvents()).events, 'read and cleared').toEqual([]);
  });

  /**
   * The inspector sees all of the app's traffic, not only replies, so a session nobody drains would
   * grow for as long as it is open. The oldest go, and the count of them is reported.
   */
  it('caps the buffer, keeps the newest and says how many it dropped', async () => {
    const { session, emit } = sessionWith();
    await session.ready();

    for (let n = 0; n < MAX_SEEN_EVENTS + 5; n += 1) emit({ type: `E${n}`, event: {} });
    const first = drained(session.drainEvents());

    expect(first.events).toHaveLength(MAX_SEEN_EVENTS);
    expect(first.events[0]?.type, 'the oldest five went').toBe('E5');
    expect(first.events.at(-1)?.type, 'the newest stayed').toBe(`E${MAX_SEEN_EVENTS + 4}`);
    expect(first.dropped).toBe(5);
    expect(drained(session.drainEvents()).dropped, 'the count resets with the read').toBe(0);
  });

  /**
   * The hook stays in the page after its session exits, and the next session to attach is handed its calls
   * before its own function is exposed: Playwright refuses each with a rejected promise, which in the app's
   * window is fatal. The installed source runs here over a window of its own, whose function refuses, throws
   * or is not there. A refusal is unhandled exactly when nothing attached a rejection handler to it, which the
   * refusing promise records as it happens, so nothing waits for the runtime to report one.
   */
  it('settles every call the page makes, so one no session serves is not an unhandled rejection', async () => {
    const { session, expressions } = sessionWith();
    await session.ready();
    const installed = expressions.find((source) => source.includes(BRIDGE_FLAG))!;
    /** Each refusal the page was handed, and whether it attached a handler to it */
    const refusals: Array<{ handled: boolean }> = [];
    const refuse = () => {
      const refusal = Promise.reject(new Error(`Function "${BRIDGE_FUNCTION}" is not exposed`));
      const seen = { handled: false };
      refusals.push(seen);
      return Object.assign(refusal, {
        catch: (onRejected: (reason: unknown) => unknown) => {
          seen.handled = true;
          return Promise.prototype.catch.call(refusal, onRejected);
        },
      });
    };

    for (const bridge of [
      refuse,
      () => {
        throw new Error('threw before answering');
      },
      undefined,
    ]) {
      let observe: ((record: unknown) => void) | undefined;
      const win: Record<string, unknown> = {
        [BRIDGE_FUNCTION]: bridge,
        applicationState: {
          onEvent: (observer: typeof observe) => {
            observe = observer;
          },
        },
      };
      new Function('window', `return ${installed}`)(win);
      const circular: Record<string, unknown> = { type: 'CIRCULAR' };
      circular.self = circular;
      expect(() => {
        observe!({ event: { type: 'PING' }, to: 'x' });
        observe!({ event: circular, to: 'x' });
      }).not.toThrow();
    }

    expect(refusals, 'the page was refused, once for each event').toHaveLength(2);
    expect(
      refusals.map((refusal) => refusal.handled),
      'and handled every refusal',
    ).toEqual([true, true]);
  });

  it('hands the page every event, one that will not serialise as an empty one', async () => {
    const { session, expressions } = sessionWith();
    await session.ready();
    const installed = expressions.find((source) => source.includes(BRIDGE_FLAG))!;
    const delivered: unknown[] = [];
    let observe: ((record: unknown) => void) | undefined;
    const win = {
      [BRIDGE_FUNCTION]: async (payload: unknown) => {
        delivered.push(payload);
      },
      applicationState: {
        onEvent: (observer: typeof observe) => {
          observe = observer;
        },
      },
    };
    new Function('window', `return ${installed}`)(win);
    const circular: Record<string, unknown> = { type: 'CIRCULAR' };
    circular.self = circular;
    observe!({ event: { type: 'PING', n: 1 }, to: 'a' });
    observe!({ event: circular, to: 'b' });
    observe!({ event: { type: 42 }, to: 'c' });

    expect(delivered).toEqual([
      { to: 'a', type: 'PING', event: { type: 'PING', n: 1 } },
      { to: 'b', type: 'CIRCULAR', event: {} },
    ]);
  });
});

/**
 * Reloading is the one thing that makes a surface re-read its data, so the verb has to leave the session
 * usable. The port returns when the window is usable again — waiting, and dismissing the onboarding a
 * reload brings back, belong to the implementation that knows Playwright. What is left here is the half
 * the session owns: a reload that forgot the bridge would leave `/events` deaf for the rest of the
 * session, over a document that no longer carries the hook.
 */
describe('reload', () => {
  it('reloads and puts the bridge back over the fresh document', async () => {
    const { session, didReload, expressions } = sessionWith();
    await session.ready();
    const before = expressions.filter((source) => source.includes(BRIDGE_FLAG)).length;

    const result = await session.reload();

    expect(result.ok).toBe(true);
    expect(didReload(), 'the page was reloaded').toBe(true);
    expect(
      expressions.filter((source) => source.includes(BRIDGE_FLAG)).length,
      'the bridge is installed again over the fresh document',
    ).toBe(before + 1);
  });

  it('answers rather than throwing when the page will not come back', async () => {
    const { session } = sessionWith({
      reload: async () => {
        throw new Error('window is gone');
      },
    });
    await session.ready();

    expect(await session.reload()).toEqual({ ok: false, error: 'reload: window is gone' });
  });
});

/**
 * The verbs that were missing, and why each one is a verb rather than something to spell out with `/eval`.
 *
 * Driving used to mean sending bus events and evaluating expressions — there was no way to press a button
 * a user presses, and reading what a view held took a hand-written expression that the session adding
 * these wrote out four times for one question.
 */
describe('reading and using the page', () => {
  it("answers with a surface's published state, and says when it is not running", async () => {
    const { session } = sessionWith({
      evaluateExpression: async () => ({ running: true, state: { notes: ['welcome'] } }),
    });

    expect(await session.surface('default-setup/notes')).toEqual({ ok: true, value: { running: true, state: { notes: ['welcome'] } } });
  });

  it('reads one path into that state when asked for one', async () => {
    const { session, expressions } = sessionWith();
    await session.surface('default-setup/notes', 'notes.length');

    const read = expressions.at(-1)!;
    expect(read, 'the ref is quoted into the expression rather than interpolated raw').toContain('"default-setup/notes"');
    expect(read).toContain('"notes.length"');
  });

  it('clicks, fills and presses', async () => {
    const { session, acted } = sessionWith();

    await session.click('button.send');
    await session.fill('input.title', 'a note');
    await session.press('Enter');
    await session.press('Escape', 'input.title');

    expect(acted).toEqual(['click button.send', 'fill input.title=a note', 'press Enter', 'press Escape @input.title']);
  });

  it('answers with the page as a tree rather than a picture', async () => {
    const { session } = sessionWith();

    expect(await session.snapshot()).toEqual({ ok: true, value: '- button "Send"' });
  });

  it('answers a verb that throws with the failure, rather than throwing', async () => {
    const { session } = sessionWith({
      click: async () => {
        throw new Error('no such element');
      },
    });

    expect(await session.click('button.missing')).toEqual({ ok: false, error: 'click: no such element' });
  });
});

describe('settings', () => {
  it('answers with the settings as they apply', async () => {
    const { session, read } = sessionWith();
    const snapshot = { runId: 'run', revision: 1, values: { app: { personal: { name: 'Ada' } } } };
    read.mockResolvedValue({ snapshot });

    expect(await session.settings()).toEqual({ ok: true, value: snapshot });
    expect(read).toHaveBeenCalledWith('host/settings', 'snapshot');
  });

  it('says so when they need repair, since there is nothing that applies', async () => {
    const { session, read } = sessionWith();
    read.mockResolvedValue({ recovery: { problems: [] } });

    expect(await session.settings()).toEqual({ ok: false, error: expect.stringContaining('need repair') });
  });

  it.each([
    { kind: 'app' },
    { kind: 'pack', packId: 'default-setup', groupId: 'assistant' },
    { kind: 'feature', featureRef: 'default-setup/code' },
  ] as const)("writes one of a $kind's settings, by a dotted path", async (target) => {
    const { session, ask } = sessionWith();

    expect(await session.setSetting(target, 'personal.name', 'Ada')).toEqual({ ok: true, value: undefined });
    expect(ask).toHaveBeenCalledWith('host/settings', 'update', { target, path: ['personal', 'name'], value: 'Ada' });
  });

  // `ok: true` for a write the store would not take is the answer that costs an hour
  it('answers with why a write was refused', async () => {
    const { session, ask } = sessionWith();
    ask.mockRejectedValue(new Error('first reason; second reason'));

    expect(await session.setSetting({ kind: 'app' }, 'personal.name', 7)).toEqual({
      ok: false,
      error: 'setSetting: first reason; second reason',
    });
  });
});

describe('the viewport', () => {
  it('answers with what the app is rendering into, read from the window', async () => {
    const { session, evaluateExpression } = sessionWith();
    evaluateExpression.mockResolvedValueOnce({ width: 1400, height: 900 });

    expect(await session.viewport()).toEqual({ ok: true, value: { width: 1400, height: 900 } });
    // `innerWidth` rather than Playwright's `viewportSize()`, which answers null until something sets one
    // and never moves when the window itself is resized
    expect(String(evaluateExpression.mock.calls.at(-1)?.[0])).toContain('window.innerWidth');
  });

  it('resizes through the port, so a shown window is moved rather than drawn into', async () => {
    const { session, acted } = sessionWith();

    expect(await session.setViewport(1200, 800)).toEqual({ ok: true, value: { width: 1200, height: 800 } });
    expect(acted).toEqual(['viewport 1200x800']);
  });

  /**
   * The answer is the size that was *taken*. A window has a minimum and clamps to it — the main window's is
   * 900x600 — so echoing the request reported a resize that had not happened, and `/viewport` immediately
   * afterwards disagreed with it.
   */
  it('answers with the size the window took, not the size it was asked for', async () => {
    const { session, acted } = sessionWith();

    expect(await session.setViewport(400, 300)).toEqual({ ok: true, value: { width: 900, height: 600 } });
    expect(acted, 'it still asked for what it was told to ask for').toEqual(['viewport 400x300']);
  });

  /**
   * The decision the port exists for, asserted at the adapter: a run whose window someone can see resizes
   * the window, and a run nobody is watching sets the emulated viewport.
   *
   * Both directions, because each is wrong in the other's run. Emulating inside a shown window draws the
   * app into its top-left corner and leaves the desktop showing through the rest — what `npm run dev:drive`
   * looked like before `pinsViewport` — and moving a hidden window buys nothing while making a suite's
   * layout depend on whatever size the window happened to open at.
   */
  it('sets the emulated viewport for a window nobody is watching, and moves one someone is', async () => {
    const acted: string[] = [];
    const page = {
      setViewportSize: async ({ width, height }: { width: number; height: number }) => {
        acted.push(`emulated ${width}x${height}`);
      },
      locator: () => ({ ariaSnapshot: async () => '' }),
    } as unknown as Page;
    const app = { screenshot: async () => null, waitForState: async () => null, waitForSurface: async () => null };

    // An emulated viewport is applied exactly, so the adapter answers with what it asked for
    expect(await asSessionPage(page, app).setViewport(1000, 700)).toEqual({ width: 1000, height: 700 });
    // A real window clamps, and only it can say what it took
    expect(
      await asSessionPage(page, app, {
        setContentSize: async (width, height) => {
          acted.push(`window ${width}x${height}`);
          return { width: Math.max(width, 900), height: Math.max(height, 600) };
        },
      }).setViewport(400, 300),
    ).toEqual({ width: 900, height: 600 });

    expect(acted).toEqual(['emulated 1000x700', 'window 400x300']);
  });
});

describe('the app log', () => {
  const lines = async (result: Promise<EngineResult>) => ((await result) as { value: string[] }).value;

  it('answers with every line', async () => {
    const { session } = sessionWith();

    expect((await lines(session.logs({}))).length).toBe(3);
  });

  it('answers with what followed a line the caller already saw', async () => {
    const { session } = sessionWith();

    // `since` names a line rather than a time: what a reader wants is "after the thing I just did"
    expect(await lines(session.logs({ since: 'boot' }))).toEqual(['[brain] started a flow', '[api] a thing happened']);
  });

  it('narrows to one source', async () => {
    const { session } = sessionWith();

    expect(await lines(session.logs({ source: '[brain]' }))).toEqual(['[brain] started a flow']);
  });

  /**
   * Answering with the whole log would be the same bytes as a right answer and a different meaning: a
   * reader asking "what happened since X" would take every line before X as new.
   */
  it('fails when `since` names a line the log does not hold, rather than answering with all of it', async () => {
    const { session } = sessionWith();

    expect(await session.logs({ since: 'a line nobody wrote' })).toEqual({
      ok: false,
      error: 'logs: no line contains "a line nobody wrote", so there is nothing to answer "since"',
    });
  });
});

describe('asking the app', () => {
  it.each([
    ['query', 'query'],
    ['transact', 'transaction'],
  ] as const)('runs code for %s in the app, for as long as it takes, and answers with its result', async (verb, kind) => {
    const { session, ask } = sessionWith();
    ask.mockResolvedValue({ result: 42 });

    expect(await session[verb]('return 42')).toEqual({ ok: true, value: 42 });
    expect(ask).toHaveBeenCalledWith(DEVELOPER, 'runCode', { kind, code: 'return 42', isUnlimited: true });
  });

  it('answers with what was wrong with the code, and goes on serving', async () => {
    const { session, ask } = sessionWith();
    ask.mockRejectedValueOnce(new Error('boom is not defined')).mockResolvedValue({ result: 'still here' });

    expect(await session.query('return boom')).toEqual({ ok: false, error: 'query: boom is not defined' });
    expect(await session.query('return 1')).toEqual({ ok: true, value: 'still here' });
  });

  it('gives each of two questions at once its own answer', async () => {
    const { session, ask } = sessionWith();
    const answers = new Map<string, (answer: unknown) => void>();
    ask.mockImplementation((_to, _name, args) => new Promise((resolve) => answers.set((args as { code: string }).code, resolve)));

    const [slow, quick] = [session.query('slow'), session.query('quick')];
    answers.get('quick')!({ result: 'the quick one' });
    answers.get('slow')!({ result: 'the slow one' });
    expect([await slow, await quick]).toEqual([
      { ok: true, value: 'the slow one' },
      { ok: true, value: 'the quick one' },
    ]);
  });

  it('sends a system an event, and answers with why the app would not take it', async () => {
    const { session, send } = sessionWith();

    expect(await session.system('default-setup/notes', { type: 'CREATE_NOTE' })).toEqual({ ok: true, value: null });
    expect(send).toHaveBeenCalledWith('default-setup/notes', { type: 'CREATE_NOTE' });

    send.mockRejectedValue(new Error('No "default-setup/gone" system is running'));
    expect(await session.system('default-setup/gone', { type: 'X' })).toEqual({
      ok: false,
      error: 'system: No "default-setup/gone" system is running',
    });
  });
});

describe('the drains', () => {
  it('hands over the renderer errors and clears them', () => {
    const { session } = sessionWith();

    expect(session.drainErrors()).toEqual({ ok: true, value: ['renderer blew up'] });
    expect(session.drainErrors(), 'cleared, so a long session does not re-report them').toEqual({
      ok: true,
      value: [],
    });
  });

  /**
   * The fixture throws on any dropped send left after the drive body. A session that ran for an hour
   * would fail at the end over drops the agent had already been told about, so the read clears — and it
   * has to clear in the *page*, where the fixture will look, not in a copy here.
   */
  it('hands over the dropped sends and empties them in the page', async () => {
    const asked: string[] = [];
    const { session } = sessionWith({
      evaluateExpression: async (source: string) => {
        asked.push(source);
        return ['one drop'];
      },
    });

    await expect(session.drainDrops()).resolves.toEqual({ ok: true, value: ['one drop'] });
    expect(asked[0], 'cleared where the fixture reads it').toContain('win.__droppedSends = []');
  });
});

/**
 * `/wait` exists so an agent does not have to re-request `/state` in a loop.
 *
 * The fixture already has the event-driven wait; the verb hands it over. Which of the two it reaches is
 * the whole decision, since they wait on different things.
 */
describe('wait', () => {
  it('waits on a state path, passing the timeout through', async () => {
    const { session, waitForState, waitForSurface } = sessionWith();
    const result = await session.wait({ state: 'running.connected' }, 2_000);

    expect(result).toEqual({ ok: true, value: { state: 'running.connected' } });
    expect(waitForState).toHaveBeenCalledWith('running.connected', 2_000);
    expect(waitForSurface, 'the other wait is not the one for a state').not.toHaveBeenCalled();
  });

  it('waits on a surface arriving instead, when that is what was asked', async () => {
    const { session, waitForState, waitForSurface } = sessionWith();
    await session.wait({ surface: 'default-setup/notes' });

    expect(waitForSurface).toHaveBeenCalledWith('default-setup/notes', undefined);
    expect(waitForState).not.toHaveBeenCalled();
  });

  it('reports a wait that timed out rather than throwing', async () => {
    const { session } = sessionWith({
      waitForState: async () => {
        throw new Error('Timeout 10000ms exceeded.');
      },
    });

    await expect(session.wait({ state: 'never.happens' })).resolves.toEqual({
      ok: false,
      error: 'wait: Timeout 10000ms exceeded.',
    });
  });
});

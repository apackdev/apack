// What the one bridge between a window and the main process does, asked of the object it hands over.
//
// **Why this package has a suite at all.** It is the narrowest layer in the repo and the only one a
// renderer — and every pack's frontend, which runs in the same window — can reach directly, so a mistake
// here is reachable by code the app did not write. The claims below are the ones nothing else holds: what
// the window is never given, that what is said crosses as it was said, and that every subscription can be
// undone. Which channel carries what is `src/ipc.ts`, held by the compiler on both sides.
import { describe, expect, it, vi } from 'vitest';
import type { _ApiStatusEvent, TerminalViewStream } from '@apackdev/sdk/fe';
import type { contextBridge as Bridge, ipcRenderer as Renderer } from '../tests/electron-stub';

/**
 * The bridge runs its side effect on import and reads `process.argv` as it does, so each case loads it
 * fresh with the arguments it wants to ask about.
 *
 * **The stub comes out of the same fresh registry as the module**, which is the trap `@app/main`'s guide
 * records: `vi.resetModules()` hands the module a new copy of every import, so a stub taken at the top of
 * this file is a different object from the one the bridge just called and every case reads an empty map.
 */
async function load(argv: string[] = []): Promise<{
  api: Record<string, any>;
  bridge: typeof Bridge;
  renderer: typeof Renderer;
}> {
  process.argv = ['electron', 'app', ...argv];
  vi.resetModules();
  const { contextBridge, ipcRenderer } = await import('../tests/electron-stub');
  await import('../src/index.ts');
  return {
    api: contextBridge.exposed.get('electronAPI') as Record<string, any>,
    bridge: contextBridge,
    renderer: ipcRenderer,
  };
}

describe('host transport isolation', () => {
  it('exposes backendPort and never exposes apiPort or apiToken to the window', async () => {
    const { api } = await load(['--api-port=3099', '--api-token=secret']);

    expect(api.backendPort).toBeDefined();
    expect(typeof api.backendPort.connect).toBe('function');
    expect('apiPort' in api).toBe(false);
    expect('apiToken' in api).toBe(false);
  });
});

describe('what is said between the window and the main process', () => {
  it('goes to main as the page gave it, and main’s answer comes back', async () => {
    const { api, renderer } = await load();
    const invoke = vi.spyOn(renderer, 'invoke').mockResolvedValue(true);

    expect(await api.notify.show('Terminal', 'Rang the bell', 'bell:1')).toBe(true);
    api.windowControls.close();
    api.browser.navigate(3, 'https://example.com');

    expect(invoke.mock.calls).toEqual([['notify:show', 'Terminal', 'Rang the bell', 'bell:1']]);
    expect(renderer.sent).toEqual([
      { channel: 'window:close', args: [] },
      { channel: 'browser:navigate', args: [3, 'https://example.com'] },
    ]);
  });

  it('reaches the page as main said it, and without the event that carried it', async () => {
    const { api, renderer } = await load();
    const heard: unknown[][] = [];
    api.apiStatus.onEvent((...each: unknown[]) => heard.push(each));
    api.browser.onTabUpdated((...each: unknown[]) => heard.push(each));
    const say = (channel: string, ...told: unknown[]) => {
      for (const listener of renderer.listeners.get(channel) ?? []) listener({ sender: renderer }, ...told);
    };

    const failed: _ApiStatusEvent = { type: 'api:fatal', message: 'database unreadable', source: 'setupBackend' };
    say('api:status', failed);
    say('browser:tab-updated', 3, { title: 'Example' });

    expect(heard).toEqual([[failed], [3, { title: 'Example' }]]);
  });
});

describe('every subscription', () => {
  /**
   * A listener left behind after its component has gone is a leak that only shows as a callback into a dead view.
   * What `ipcRenderer` answers to a listener's removal is itself, the window's whole reach into the main process, so
   * an unsubscribe answers nothing.
   */
  it('can be undone, which leaves no listener behind and answers the page nothing', async () => {
    const { api, renderer } = await load();
    const listening = (): number => [...renderer.listeners.values()].reduce((total, each) => total + each.length, 0);
    const subscriptions: [string, () => void][] = [
      ['speechRecognition.onEvent', api.speechRecognition.onEvent(() => {})],
      ['apiStatus.onEvent', api.apiStatus.onEvent(() => {})],
      ['protocolAction.onAction', api.protocolAction.onAction(() => {})],
      ['browser.onTabCreated', api.browser.onTabCreated(() => {})],
      ['browser.onTabRemoved', api.browser.onTabRemoved(() => {})],
      ['browser.onTabUpdated', api.browser.onTabUpdated(() => {})],
      ['browser.onActiveTabChanged', api.browser.onActiveTabChanged(() => {})],
      ['browser.onFocusAddressBar', api.browser.onFocusAddressBar(() => {})],
      ['backendPort.connect', api.backendPort.connect(() => {})],
    ];
    // The subject is not empty, which is the half that keeps failing: a renamed member would otherwise
    // leave this asserting that nothing leaks nothing
    expect(listening()).toBeGreaterThanOrEqual(subscriptions.length);

    for (const [name, unsubscribe] of subscriptions) {
      expect(typeof unsubscribe, name).toBe('function');
      expect(unsubscribe(), name).toBeUndefined();
    }

    expect(listening()).toBe(0);
  });
});

describe('what reaches the window', () => {
  /**
   * One global, so there is one surface to reason about. A second name exposed here would be a second
   * thing every pack frontend in the window can reach, and nothing outside this file would say so.
   */
  it('is one named object and nothing else', async () => {
    const { bridge } = await load();

    expect([...bridge.exposed.keys()]).toEqual(['electronAPI']);
  });
});

describe("a window's connection to the terminal broker", () => {
  /** A connection as the page holds it, and the other end of its port, which the main process joins to the broker */
  async function connected(target?: string) {
    const { api, renderer } = await load();
    const stream = api.terminal.views(target) as TerminalViewStream;
    const [asked] = renderer.posted.splice(0);
    const [port] = asked!.ports as [MessagePort];
    const heard: string[] = [];
    const woken = new Set<() => void>();
    const hear = (what: string) => {
      heard.push(what);
      for (const wake of woken) wake();
    };
    /** Resolves once `enough` holds of what the page heard, in order: bytes as text, and `closed` */
    const until = (enough: () => boolean) =>
      new Promise<void>((resolve) => {
        const check = () => {
          if (!enough()) return;
          woken.delete(check);
          resolve();
        };
        woken.add(check);
        check();
      });
    return { asked: asked!, stream, port, heard, hear, until };
  }
  const bytes = (text: string) => new TextEncoder().encode(text);
  const text = (chunk: Uint8Array) => new TextDecoder().decode(chunk);

  it('is asked for with the target the page named, and a port to carry it', async () => {
    const { asked, port } = await connected('0123456789ab');
    expect(asked).toMatchObject({ channel: 'terminal:views', message: '0123456789ab' });
    expect(asked.ports).toHaveLength(1);
    port.close();
  });

  it('hands the page what arrives, as long as it listens, and carries what the page sends from the first moment', async () => {
    const { stream, port, heard, hear, until } = await connected();
    // Sent before anything has read the other end, which is where a page's first message is while main finds the broker
    stream.send(bytes('attach'));
    const stop = stream.onData((chunk) => hear(`first ${text(chunk)}`));
    stream.onData((chunk) => hear(`second ${text(chunk)}`));
    const received = new Promise<Uint8Array>((resolve) => {
      port.addEventListener('message', (event) => resolve(event.data as Uint8Array));
    });
    port.start();
    expect(text(await received)).toBe('attach');

    port.postMessage(bytes('A'));
    await until(() => heard.length === 2);
    stop();
    port.postMessage(bytes('B'));
    await until(() => heard.length === 3);
    expect(heard).toEqual(['first A', 'second A', 'second B']);
    port.close();
  });

  it('is over for the page once, after the last bytes, when main closes it', async () => {
    const { stream, port, heard, hear, until } = await connected();
    stream.onData((chunk) => hear(text(chunk)));
    stream.onClose(() => hear('closed'));
    port.postMessage(bytes('last'));
    port.close();
    await until(() => heard.includes('closed'));
    stream.close();
    expect(heard).toEqual(['last', 'closed']);

    // A page that starts listening late is told all the same
    stream.onClose(() => hear('closed, late'));
    await until(() => heard.length === 3);
  });

  it('is over for main when the page closes it, and nothing the page sends after that arrives', async () => {
    const { stream, port, heard, hear, until } = await connected();
    const arrived: string[] = [];
    stream.onClose(() => hear('closed'));
    port.addEventListener('message', (event) => arrived.push(text(event.data as Uint8Array)));
    const over = new Promise<void>((resolve) => {
      port.addEventListener('close', () => resolve());
    });
    port.start();
    stream.send(bytes('typed'));
    stream.close();
    stream.send(bytes('too late'));
    await over;
    await until(() => heard.length > 0);
    expect(heard).toEqual(['closed']);
    expect(arrived).toEqual(['typed']);
  });
});

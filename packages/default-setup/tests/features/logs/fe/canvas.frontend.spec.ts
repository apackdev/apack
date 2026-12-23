// The logs list as it is drawn: how much of it shows grows as it is scrolled, and what is logged meanwhile leaves the
// reader where they are.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import { system } from '@apackdev/state';
import { fakeSettings, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { bindSettings } from '#generated/settings-fe.ts';
import { provide as providePackState } from '#generated/state-fe.ts';
import logsState, { type LogEntry } from '#features/logs/fe/state.ts';
import LogsCanvas from '#features/logs/fe/canvas.vue';

let app: App | undefined;
let sys: ReturnType<typeof system>;
const startLogs = () => sys.start('default-setup/logs', logsState);
let logs: ReturnType<typeof startLogs>;
let settings: { dispose(): void };
/** The end of what is drawn coming into view, as scrolling down to it brings it */
let reachEnd: () => void;

const entry = (number: number, level: LogEntry['level'] = 'info'): LogEntry => ({
  id: `log-${number}`,
  timestamp: number,
  level,
  message: `line ${number}`,
});
const send = async (event: object) => {
  sys.send(logs, event as never);
  await nextTick();
};
/** How many logs the list says it shows; its rows are no count of that, since one that goes fades out first */
const shown = () => Number(/Showing (\d+) of/.exec(document.body.textContent!)?.[1]);

beforeEach(async () => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(seen: (entries: { isIntersecting: boolean }[]) => void) {
        reachEnd = () => seen([{ isIntersecting: true }]);
      }
      observe() {}
      disconnect() {}
    },
  );
  startFeTestRuntime();
  const bound = bindSettings(fakeSettings({ features: { 'default-setup/logs': { maxLogs: 1000, excludedSources: [] } } }));
  bound.activate();
  settings = bound;
  sys = system({ side: 'window' });
  logs = startLogs();
  for (let number = 0; number < 350; number++)
    sys.send(logs, { type: 'LOG_ADDED', log: entry(number, number % 2 ? 'info' : 'warn') } as never);

  app = createApp({ render: () => h(LogsCanvas) });
  providePackState(app, sys);
  app.mount(document.body.appendChild(document.createElement('div')));
  await nextTick();
});
afterEach(() => {
  app?.unmount();
  sys.stop();
  settings.dispose();
  stopFeTestRuntime();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it('stays as far down as it was scrolled when a line is logged', async () => {
  expect(shown()).toBe(100);
  reachEnd();
  reachEnd();
  await nextTick();
  expect(shown()).toBe(300);

  await send({ type: 'LOG_ADDED', log: entry(1000) });

  expect(shown()).toBe(300);
});

it('starts from the top again when what it is filtered by changes', async () => {
  for (const filter of [
    { type: 'SET_SEARCH', search: 'line' },
    { type: 'SET_FILTER_LEVEL', level: 'info' },
  ]) {
    reachEnd();
    await nextTick();
    expect(shown()).toBeGreaterThan(100);

    await send(filter);
    expect(shown()).toBe(100);
  }
});

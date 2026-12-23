import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { system } from '@apackdev/state';
import { fakeSettings, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { provide as providePackState } from '#generated/state-fe.ts';
import logsState from '#features/logs/fe/state.ts';
import LogsCanvas from '#features/logs/fe/canvas.vue';
import { button, focused, mount, press, pressMenuKey, unmountAll } from '../../../_support/page.ts';

let sys: ReturnType<typeof system>;

beforeEach(async () => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  startFeTestRuntime({ settings: fakeSettings({ features: { 'default-setup/logs': { maxLogs: 1000, excludedSources: [] } } }) });
  sys = system({ side: 'window' });
  const logs = sys.start('default-setup/logs', logsState);
  sys.send(logs, {
    type: 'LOG_ADDED',
    log: { id: 'log-1', timestamp: 1, level: 'info', message: 'started', source: 'brain', meta: { port: 4242 } },
  } as never);
  await mount(LogsCanvas, {}, (app) => providePackState(app, sys));
});
afterEach(() => {
  unmountAll();
  sys.stop();
  stopFeTestRuntime();
  vi.unstubAllGlobals();
});

it("shows a log's details and hides them again", async () => {
  const details = button('Log details');
  details.focus();

  await press('Enter');
  expect(details.getAttribute('aria-expanded')).toBe('true');
  expect(document.body.textContent).toContain('4242');

  await press('Enter');
  expect(details.getAttribute('aria-expanded')).toBe('false');
});

it("opens the menu of a log's source, and gives the focus back when it closes", async () => {
  const source = button('brain');
  source.focus();

  await press('Enter');
  expect(document.activeElement).toBe(button("Exclude 'brain'"));
  expect(button('Log details').getAttribute('aria-expanded')).toBe('false');

  await press('Escape');
  expect(document.body.textContent).not.toContain("Exclude 'brain'");
  expect(document.activeElement).toBe(source);
});

it('opens that menu with the menu key as well', async () => {
  button('brain').focus();

  await pressMenuKey();
  expect(focused()).toBe("Exclude 'brain'");

  await press('Escape');
  expect(focused()).toBe('brain');
});

import { EventEmitter } from 'node:events';
import { afterEach, expect, it, vi } from 'vitest';
import { ApiServer } from '../src/modules/api-server/ApiServer.ts';
import { ProcessManager } from '../src/modules/api-server/process-manager.ts';
import { logError } from '../src/modules/api-server/logger.ts';
import { openAppWindow } from './app-window.ts';

const environment = vi.hoisted(() => ({ isTour: false, urlScheme: 'apack' }));
vi.mock('../src/app-environment.ts', () => ({ getAppEnvironment: () => environment }));
vi.mock('../src/modules/api-server/logger.ts', () => ({
  logInfo: vi.fn(),
  logError: vi.fn(),
  logWarn: vi.fn(),
  logPaths: vi.fn(),
  logStartupBanner: vi.fn(),
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

function application() {
  const events = new EventEmitter();
  const attempts: { preventDefault: ReturnType<typeof vi.fn> }[] = [];
  const app = Object.assign(events, {
    isPackaged: false,
    relaunch: vi.fn(),
    quit: vi.fn(() => {
      const event = { preventDefault: vi.fn() };
      attempts.push(event);
      events.emit('before-quit', event);
    }),
  });
  new ApiServer().start(app as unknown as Electron.App);
  return { app, attempts };
}

it('defers quit until API exit and lets the resumed quit proceed', async () => {
  let exited!: () => void;
  const stop = vi.spyOn(ProcessManager.prototype, 'stop').mockReturnValue(
    new Promise((resolve) => {
      exited = resolve;
    }),
  );
  const { app, attempts } = application();
  app.quit();
  app.quit();
  expect(attempts.every((event) => event.preventDefault.mock.calls.length === 1)).toBe(true);
  expect(stop).toHaveBeenCalledTimes(1);
  expect(app.quit).toHaveBeenCalledTimes(2);
  exited();
  await vi.waitFor(() => expect(app.quit).toHaveBeenCalledTimes(3));
  expect(attempts[2]!.preventDefault).not.toHaveBeenCalled();
  expect(stop).toHaveBeenCalledTimes(1);
});

/**
 * A quit that was asked for finishes. Its cancellation is a wait for the API, and a wait that fails must not
 * become a refusal: nothing asks again — not a test harness, which asks once, and not a quit the OS sent — so the
 * app would stay up, idle, with no window to quit it from. An API left running is a utility process, which ends
 * itself once the app that started it is gone.
 */
it('finishes the quit, saying so, when stopping the API fails', async () => {
  const stop = vi.spyOn(ProcessManager.prototype, 'stop').mockRejectedValue(new Error('API still alive'));
  const { app, attempts } = application();
  app.quit();
  await vi.waitFor(() => expect(app.quit).toHaveBeenCalledTimes(2));
  expect(logError).toHaveBeenCalledWith('[MAIN] API shutdown failed; quitting without it:', expect.any(Error));
  expect(attempts[0]!.preventDefault).toHaveBeenCalledOnce();
  expect(attempts[1]!.preventDefault).not.toHaveBeenCalled();
  expect(stop).toHaveBeenCalledTimes(1);
});

it.each([
  ['starts again', false, 1],
  ['only ends where it is a tour, whose data is deleted with it', true, 0],
])('%s when a window asks for a restart', async (_what, isTour, relaunches) => {
  environment.isTour = isTour;
  vi.spyOn(ProcessManager.prototype, 'stop').mockResolvedValue();
  const { app } = application();
  await openAppWindow().ask('app:relaunch');
  expect(app.relaunch).toHaveBeenCalledTimes(relaunches);
  expect(app.quit).toHaveBeenCalled();
});

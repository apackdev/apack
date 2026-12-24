// The app reports every uncaught renderer error as fatal, and Monaco's diff view throws one it recovers from.
// Suppressing that one depends on registration order (listeners on a target fire in the order they were added),
// which is why `installGlobalErrorHandling` registers the filter and the reporter together: the behaviour is
// checked here by dispatching both kinds of error, rather than by reading main.ts's source for the call order.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handleVueError, installGlobalErrorHandling, reportRendererError } from '@/boot/errors';

const write = vi.fn().mockResolvedValue(undefined);

beforeEach(() => {
  write.mockClear();
  (window as unknown as { electronAPI: unknown }).electronAPI = { rendererLog: { write }, startupId: 'test' };
});

/** Dispatches an uncaught error the way the browser does, and answers what was reported for it */
function uncaught(message: string): Array<Record<string, unknown>> {
  window.dispatchEvent(new ErrorEvent('error', { error: new Error(message), message, cancelable: true }));
  return write.mock.calls.map(([entry]) => entry);
}

/** What Monaco throws to whatever waited for work it gives up */
const cancellation = () => Object.assign(new Error('Canceled'), { name: 'Canceled' });

describe("the renderer's global error handling", () => {
  it('reports an uncaught error as fatal', () => {
    installGlobalErrorHandling();

    expect(uncaught('boom')).toEqual([expect.objectContaining({ source: 'window.error', message: 'boom', fatal: true })]);
  });

  it("doesn't report the diff-range error Monaco recovers from", () => {
    installGlobalErrorHandling();

    expect(uncaught('startLineNumber 5 cannot be after endLineNumberExclusive 3')).toEqual([]);
  });

  it("doesn't report a line that a diff asks for in a text that has just got shorter, but one that anybody else asks for", () => {
    installGlobalErrorHandling();
    const message = 'Illegal value for lineNumber';

    expect(uncaught(`${message}\n\nError: ${message}\n    at TextModel.getLineMaxColumn (editor.main.js:248:144)`)).toEqual([]);
    uncaught(message);
    expect(write).toHaveBeenCalledWith(expect.objectContaining({ source: 'window.error', message, fatal: true }));
  });

  it('ignores the work Monaco cancels as an editor goes, and no error that only says so', () => {
    installGlobalErrorHandling();
    const error = cancellation();
    const event = new ErrorEvent('error', { error, message: error.message, cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(write).not.toHaveBeenCalled();
    uncaught('Canceled');
    expect(write).toHaveBeenCalledWith(expect.objectContaining({ source: 'window.error', message: 'Canceled', fatal: true }));
  });

  it('stops handled Monaco promise rejections before the fatal reporter', () => {
    installGlobalErrorHandling();
    const event = new Event('unhandledrejection', { cancelable: true });
    Object.defineProperty(event, 'reason', { value: cancellation() });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(write).not.toHaveBeenCalled();
  });

  it('keeps the page when an editor cancels its work as Vue takes it away, and shows any other error Vue hands on', () => {
    const show = vi.fn();
    window.__showErrorPage = show;
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    handleVueError(cancellation(), 'beforeUnmount hook');
    expect(write).not.toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
    const error = new Error('Canceled');
    handleVueError(error, 'beforeUnmount hook');
    expect(write).toHaveBeenCalledWith(expect.objectContaining({ source: 'vue', message: 'Canceled', fatal: true }));
    expect(show).toHaveBeenCalledWith('Something went wrong', error.stack);
    log.mockRestore();
    delete window.__showErrorPage;
  });
});

it('reports an attributed contribution failure without classifying it as fatal', () => {
  reportRendererError('pack.component', new Error('Broken form'), { packId: 'fixture', area: 'settings form' }, false);
  expect(write).toHaveBeenCalledWith(
    expect.objectContaining({
      source: 'pack.component',
      fatal: false,
      meta: expect.objectContaining({ detail: { packId: 'fixture', area: 'settings form' } }),
    }),
  );
});

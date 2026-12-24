// A search runs for as long as whoever asked for it waits: stopping the ask stops the search, and what the search
// finds on the way reaches its asker and nobody else.
import { startApp } from '@apackdev/tools/testing/harness';
import * as fileSearch from '#features/code/be/file-search.ts';
import type { SearchResult } from '#features/code/be/types.ts';

/** A search under way: the signal it was handed, how it says what it found, and how to end it */
interface Running {
  signal: AbortSignal;
  found(result: SearchResult): void;
  finish(): void;
}

let app: Awaited<ReturnType<typeof startApp>> | undefined;

/** The app, whose searches run until the spec ends them */
async function searching() {
  const running: Running[] = [];
  vi.spyOn(fileSearch, 'searchFiles').mockImplementation(
    (_search, found, signal) =>
      new Promise((resolve) => {
        running.push({ signal, found, finish: () => resolve({ complete: true }) });
      }),
  );
  const started = await startApp({ systems: [] });
  app = started;
  await started.connect();
  const search = (query: string, options: { signal?: AbortSignal; heard?: (update: unknown) => void } = {}) =>
    started.ask('code', 'searchFiles', { query, folder: '/work' }, { client: 'c-main', ...options });
  return { running, search };
}

afterEach(async () => {
  await app?.stop();
  app = undefined;
  vi.restoreAllMocks();
});

describe('the search', () => {
  it('stops when whoever asked for it stops waiting', async () => {
    const { running, search } = await searching();
    const stopping = new AbortController();
    const asked = search('only', { signal: stopping.signal });
    await vi.waitFor(() => expect(running).toHaveLength(1));
    expect(running[0].signal.aborted).toBe(false);

    stopping.abort(new Error('the panel moved on'));
    await expect(asked).rejects.toThrow('the panel moved on');
    await vi.waitFor(() => expect(running[0].signal.aborted).toBe(true));
  });

  it('leaves another search running when one is stopped', async () => {
    const { running, search } = await searching();
    const stopping = new AbortController();
    void search('first', { signal: stopping.signal }).catch(() => {});
    const second = search('second');
    await vi.waitFor(() => expect(running).toHaveLength(2));

    stopping.abort();
    await vi.waitFor(() => expect(running[0].signal.aborted).toBe(true));
    expect(running[1].signal.aborted).toBe(false);
    running[1].finish();
    expect(await second).toEqual({ ok: true, value: { complete: true } });
  });

  it("tells whoever asked each file's matches as they are found, before the answer", async () => {
    const { running, search } = await searching();
    const heard: unknown[] = [];
    const asked = search('needle', {
      heard: (update) => {
        heard.push(update);
      },
    });
    await vi.waitFor(() => expect(running).toHaveLength(1));

    const result: SearchResult = { path: 'a.ts', matches: [{ line: 1, column: 1, lineText: 'needle', ranges: [{ start: 0, end: 6 }] }] };
    running[0].found(result);
    await vi.waitFor(() => expect(heard).toEqual([result]));
    running[0].finish();
    expect(await asked).toEqual({ ok: true, value: { complete: true } });
  });
});

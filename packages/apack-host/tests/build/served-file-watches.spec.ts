// The plugin through its hooks, as Vite calls them, over real files and an `fs.watch` that reports what a case has it
// report. What the system reports of a save differs, and so each system's part is held to it on whichever one this is. With
// the system's own reports: `packages/apack-cli/tests/build/fe-bundler-dev-server.integration.spec.ts`.
import type { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { servedFileWatchesPlugin } from '../../src/build/served-file-watches.ts';

interface Watch {
  readonly target: string;
  readonly report: (event: 'change' | 'rename', name: string) => void;
  readonly watcher: EventEmitter;
  isOpen: boolean;
}

const { watches, reads } = vi.hoisted(() => ({ watches: [] as Watch[], reads: [] as Promise<unknown>[] }));

vi.mock('node:fs', async (importOriginal) => {
  const { EventEmitter } = await import('node:events');
  const actual = await importOriginal<typeof import('node:fs')>();
  const stat = (file: string) => {
    const read = actual.promises.stat(file);
    reads.push(read.catch(() => {}));
    return read;
  };
  const watch = vi.fn((target: string, _options: unknown, report: Watch['report']) => {
    // As the system refuses what isn't there
    actual.statSync(target);
    const opened: Watch = {
      target,
      report,
      watcher: Object.assign(new EventEmitter(), { close: () => void (opened.isOpen = false) }),
      isOpen: true,
    };
    watches.push(opened);
    return opened.watcher;
  });
  return { ...actual, promises: { ...actual.promises, stat }, watch };
});

let folder: string;
beforeEach(() => {
  folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'served-')));
  watches.length = 0;
  vi.mocked(fs.watch).mockClear();
});
afterEach(() => {
  fs.rmSync(folder, { recursive: true, force: true });
});

const source = (name: string, text = '0'): string => {
  const file = path.join(folder, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};
/** Where it is in the folder, written the same on each system */
const named = (target: string): string => path.relative(folder, target).split(path.sep).join('/') || '.';
const openWatches = (): string[] => watches.filter(({ isOpen }) => isOpen).map(({ target }) => named(target));

/** A dev server with the plugin, on `platform`: what it tells its window, which asks for a file with `load` */
function serverOn(platform: NodeJS.Platform) {
  const told: string[] = [];
  const warnings: string[] = [];
  const environment = { moduleGraph: { fileToModulesMap: new Map() } };
  const plugin = servedFileWatchesPlugin(platform);
  /** What Vite does with a report, whoever it is from: a hook may say that there is nothing to tell */
  const report = async (event: 'change' | 'unlink', file: string) => {
    await Promise.resolve();
    const type = event === 'change' ? 'update' : 'delete';
    if (!plugin.hotUpdate.handler.call({ environment }, { type, file })) told.push(`${event} ${named(file)}`);
  };
  plugin.configureServer({
    environments: { client: environment },
    watcher: { emit: (event, file) => void report(event, file) },
    middlewares: { use() {} },
    config: { logger: { warn: (message) => void warnings.push(message) } },
  });
  return {
    warnings,
    report,
    load: (file: string) => plugin.load.handler.call({ environment }, file),
    close: () => plugin.closeBundle.call({ environment }),
    /** What the window was told since it was last asked, once nothing is left to look at */
    async told(): Promise<string[]> {
      do {
        await Promise.all(reads.splice(0));
        await new Promise((resolve) => void setImmediate(resolve));
      } while (reads.length > 0);
      return told.splice(0);
    },
  };
}

describe('on Linux', () => {
  /** What inotify reports of an entry of a folder that is watched, as libuv hands it on: a name, and one of two events */
  const inotify = (entry: string, ...events: ('change' | 'rename')[]) => {
    for (const event of events) {
      for (const watch of watches.filter(({ target, isOpen }) => isOpen && target === path.dirname(entry))) {
        watch.report(event, path.basename(entry));
      }
    }
  };
  /** The folder itself was removed or moved, which its watch says under the folder's own name, and nothing after */
  const inotifyEnd = (ended: string) => {
    for (const watch of watches.filter(({ target, isOpen }) => isOpen && target === ended)) watch.report('rename', path.basename(ended));
  };
  // Each save is of another length than what was there: on Windows two in a row can be of the same time
  let texts = 1;
  const SAVES = {
    'written over'(file: string) {
      fs.writeFileSync(file, `${(texts += 1)}`.repeat(texts));
      inotify(file, 'change', 'change');
    },
    replaced(file: string) {
      fs.writeFileSync(`${file}.next`, `${(texts += 1)}`.repeat(texts));
      fs.renameSync(`${file}.next`, file);
      inotify(`${file}.next`, 'rename', 'change', 'rename');
      inotify(file, 'rename');
    },
    'deleted and written anew'(file: string) {
      fs.rmSync(file);
      fs.writeFileSync(file, `${(texts += 1)}`.repeat(texts));
      inotify(file, 'rename', 'rename', 'change');
    },
  };

  it('watches the folder of the files it served, once, and lets go of it with the server', async () => {
    const server = serverOn('linux');
    for (const file of [source('src/a.ts'), source('src/b.ts'), source('src/deep/c.ts')]) server.load(file);
    expect(openWatches()).toEqual(['src', 'src/deep']);
    expect(await server.told()).toEqual([]);

    server.close();
    expect(openWatches()).toEqual([]);
  });

  // The one watch is all that reports the second save: a watch on the file ended with the first
  it.each(Object.keys(SAVES) as (keyof typeof SAVES)[])('tells once of a file %s, and of the save after it', async (save) => {
    const server = serverOn('linux');
    const file = source('a.ts');
    server.load(file);
    for (const _ of ['a save', 'the save after it']) {
      SAVES[save](file);
      expect(await server.told()).toEqual(['change a.ts']);
    }
    expect(fs.watch).toHaveBeenCalledTimes(1);
  });

  // Vite's own watcher says nothing in this: it has lost the file to an earlier save
  it('tells that a file is gone, and of it again once it is back, as it was too', async () => {
    const server = serverOn('linux');
    const file = source('a.ts');
    server.load(file);
    fs.renameSync(file, `${file}.aside`);
    inotify(file, 'rename');
    expect(await server.told()).toEqual(['unlink a.ts']);
    inotify(file, 'rename');
    expect(await server.told()).toEqual([]);

    fs.renameSync(`${file}.aside`, file);
    inotify(file, 'rename');
    expect(await server.told()).toEqual(['change a.ts']);
  });

  it("tells of a file that is back as it was, when it was Vite's own watcher that told that it is gone", async () => {
    const server = serverOn('linux');
    const file = source('a.ts');
    server.load(file);
    fs.renameSync(file, `${file}.aside`);
    await server.report('unlink', file);
    expect(await server.told()).toEqual(['unlink a.ts']);

    fs.renameSync(`${file}.aside`, file);
    inotify(file, 'rename');
    expect(await server.told()).toEqual(['change a.ts']);
  });

  it("tells once of a save that Vite's own watcher reports as well, whichever comes first", async () => {
    const server = serverOn('linux');
    const file = source('a.ts');
    server.load(file);
    SAVES.replaced(file);
    await server.report('change', file);
    expect(await server.told()).toEqual(['change a.ts']);

    fs.writeFileSync(file, 'and again');
    await server.report('change', file);
    inotify(file, 'change', 'change');
    expect(await server.told()).toEqual(['change a.ts']);
  });

  it('watches a folder again that was removed and is back', async () => {
    const server = serverOn('linux');
    const [file, beside] = [source('src/a.ts'), source('src/b.ts')];
    for (const served of [file, beside]) server.load(served);
    fs.rmSync(path.dirname(file), { recursive: true });
    for (const served of [file, beside]) source(path.relative(folder, served), 'made anew');
    inotifyEnd(path.dirname(file));
    expect((await server.told()).toSorted()).toEqual(['change src/a.ts', 'change src/b.ts']);

    SAVES['written over'](beside);
    expect(await server.told()).toEqual(['change src/b.ts']);
    expect(openWatches()).toEqual(['src']);
  });

  it('tells that a file is gone with its folder, and of what is there once the window asks for it again', async () => {
    const server = serverOn('linux');
    const file = source('src/a.ts');
    server.load(file);
    fs.rmSync(path.dirname(file), { recursive: true });
    inotify(file, 'rename');
    inotifyEnd(path.dirname(file));
    expect(await server.told()).toEqual(['unlink src/a.ts']);
    server.load(file);
    expect(await server.told()).toEqual([]);

    source('src/a.ts', 'made anew');
    server.load(file);
    expect(await server.told()).toEqual(['change src/a.ts']);
    SAVES['written over'](file);
    expect(await server.told()).toEqual(['change src/a.ts']);
  });
});

describe('on macOS', () => {
  /** What kqueue reports of the file a watch was opened on, whatever is at its path by now */
  const kqueue = (watch: Watch | undefined, event: 'change' | 'rename') => {
    if (watch?.isOpen) watch.report(event, path.basename(watch.target));
  };

  it('opens a watch on the file that took the place of another', async () => {
    const server = serverOn('darwin');
    const file = source('a.ts');
    server.load(file);
    for (const text of ['replaced', 'replaced again']) {
      fs.writeFileSync(`${file}.next`, text);
      fs.renameSync(`${file}.next`, file);
      kqueue(watches.at(-1), 'rename');
      expect(await server.told()).toEqual(['change a.ts']);
      expect(openWatches()).toEqual(['a.ts']);
    }
    expect(watches).toHaveLength(3);
  });

  it('tells of a save made before its watch was armed', async () => {
    const server = serverOn('darwin');
    const file = source('a.ts');
    server.load(file);
    fs.writeFileSync(file, 'saved, and nothing reports it');
    expect(await server.told()).toEqual(['change a.ts']);
  });

  // Nothing there reports that it is back, so the window is given a reason to ask
  it('tells that a file is gone, and of what is there once the window asks for it again', async () => {
    const server = serverOn('darwin');
    const file = source('a.ts');
    server.load(file);
    await server.told();
    fs.rmSync(file);
    kqueue(watches.at(-1), 'rename');
    expect(await server.told()).toEqual(['unlink a.ts']);
    expect(openWatches()).toEqual([]);

    fs.writeFileSync(file, 'back');
    server.load(file);
    expect(await server.told()).toEqual(['change a.ts']);
    expect(openWatches()).toEqual(['a.ts']);
  });
});

describe.each(['linux', 'darwin'] as const)('on %s', (platform) => {
  it('says so once and tells what Vite reports when no more can be watched', async () => {
    const server = serverOn(platform);
    const [first, second] = [source('one/a.ts'), source('two/b.ts')];
    server.load(first);
    vi.mocked(fs.watch).mockImplementationOnce(() => {
      throw Object.assign(new Error('no more watches'), { code: 'ENOSPC' });
    });
    server.load(second);
    server.load(source('three/c.ts'));
    expect(server.warnings).toEqual([expect.stringContaining('no more watches')]);
    expect(openWatches()).toEqual([]);

    await server.report('change', first);
    expect(await server.told()).toEqual(['change one/a.ts']);
  });

  it('takes a file or a folder that vanished as it was to be watched for one that is gone', async () => {
    const server = serverOn(platform);
    const file = source('src/a.ts');
    vi.mocked(fs.watch).mockImplementationOnce(() => {
      throw Object.assign(new Error('no such file or directory'), { code: 'ENOENT' });
    });
    server.load(file);
    expect(server.warnings).toEqual([]);

    server.load(file);
    expect(openWatches()).toHaveLength(1);
  });
});

it('watches nothing on Windows', () => {
  const server = serverOn('win32');
  server.load(source('a.ts'));
  expect(watches).toEqual([]);
});

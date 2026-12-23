/**
 * A watch on each file a dev server has served, so that a save reaches the window when macOS's folder events don't.
 *
 * Vite learns of saves from chokidar, which on macOS learns of them from FSEvents, and those come hours late or never at
 * times, for every process at once (docs/issues/ISSUE-dev-loop-file-watching.md). A watch on a single file doesn't go that
 * way: the kernel tells this process itself (kqueue). chokidar can be set to use such watches (`useFsEvents: false`), but the
 * version in Vite then loses a file once a save replaces it, which is how git, agents and some editors save: it goes on
 * watching the file that is gone.
 *
 * So Vite's own watcher stays as it is, and is what notices new files, deleted ones and folders. Beside it, **a watch's
 * event only asks for a look, and what the file is says whether it was saved**: a replaced file gets a new watch, and a save
 * that both of them report reaches the window once.
 */
import * as fs from 'node:fs';

/** What a save changes of a file: which file it is when the save replaces it, its time and size when it is written over */
type Identity = Pick<fs.Stats, 'ino' | 'mtimeMs' | 'size'>;

const identityOf = (file: string): Identity | undefined => fs.statSync(file, { throwIfNoEntry: false });

const isSame = (one: Identity | undefined, other: Identity | undefined): boolean =>
  one?.ino === other?.ino && one?.mtimeMs === other?.mtimeMs && one?.size === other?.size;

/** The part of Vite's dev server this uses, so Vite doesn't have to be a dependency of this package */
interface DevServer {
  readonly environments: { readonly client: { readonly moduleGraph: { readonly fileToModulesMap: ReadonlyMap<string, unknown> } } };
  readonly watcher: { emit(event: 'change', file: string): unknown };
  readonly middlewares: {
    use(handler: (request: unknown, response: { once(event: 'finish', listener: () => void): unknown }, next: () => void) => void): unknown;
  };
  readonly config: { readonly logger: { warn(message: string): void } };
}

interface ServedFile {
  /** None while there is no file, as in the middle of a save that deletes it and writes it anew */
  watch?: fs.FSWatcher;
  ino?: number;
  /** What the file was when the window was last given it, or told that it had changed */
  told: Identity | undefined;
}

function watchServedFiles(server: DevServer) {
  const files = new Map<string, ServedFile>();
  let refused = false;

  /**
   * Looks at a file once the event loop has polled. That is what arms a watch that has just opened or just reported, so
   * a save before it has no event and is seen by this look, and one after it has its own.
   */
  const lookOncePolled = (file: string): void =>
    void fs.promises.stat(file).then(
      () => look(file),
      () => look(file),
    );

  function open(file: string): fs.FSWatcher | undefined {
    try {
      const watch = fs.watch(file, { persistent: false }, () => lookOncePolled(file));
      watch.on('error', refuse);
      lookOncePolled(file);
      return watch;
    } catch (error) {
      refuse(error);
      return undefined;
    }
  }

  function look(file: string): void {
    const served = files.get(file);
    if (!served) return;
    const now = identityOf(file);
    if (now?.ino !== served.ino) {
      served.watch?.close();
      served.ino = now?.ino;
      served.watch = now && open(file);
    }
    if (now && !isSame(now, served.told)) server.watcher.emit('change', file);
  }

  /** Too many open files, say: the saves that folders report still arrive */
  function refuse(error: unknown): void {
    if (refused) return;
    refused = true;
    close();
    server.config.logger.warn(`Stopped watching files one by one (${String(error)}); a save is now seen only through its folder's events`);
  }

  function close(): void {
    for (const { watch } of files.values()) watch?.close();
    files.clear();
  }

  function follow(file: string): void {
    const served = files.get(file);
    if (served?.watch) return;
    if (served) return look(file);
    // As Vite's own watcher leaves out what is installed. An id with a null character names no file
    if (refused || file.includes('\0') || file.includes('/node_modules/')) return;
    const told = identityOf(file);
    if (!told) return;
    files.set(file, { told });
    look(file);
  }

  return {
    follow,
    followAll: () => {
      for (const file of server.environments.client.moduleGraph.fileToModulesMap.keys()) follow(file);
    },
    /** Whether a reported save is one the window hasn't been told of. It is told of it now */
    isNews: (file: string): boolean => {
      const served = files.get(file);
      if (!served) return true;
      const now = identityOf(file);
      if (isSame(now, served.told)) return false;
      served.told = now;
      return true;
    },
    close,
  };
}

interface HookContext {
  readonly environment: object;
}

/** The Vite plugin, for a server that serves source. It does nothing where a file's watch is no better than its folder's */
export function servedFileWatchesPlugin(platform: NodeJS.Platform = process.platform) {
  /** By the client environment of the server they are for: one that restarts makes the next before it closes */
  const watches = new WeakMap<object, ReturnType<typeof watchServedFiles>>();
  return {
    name: 'apack:served-file-watches',
    configureServer(server: DevServer): void {
      if (platform !== 'darwin') return;
      const served = watchServedFiles(server);
      watches.set(server.environments.client, served);
      // What a stylesheet is made from, which no window may have loaded, is known once the stylesheet was sent
      server.middlewares.use((_request, response, next) => {
        response.once('finish', served.followAll);
        next();
      });
    },
    load: {
      order: 'pre' as const,
      // Before Vite reads the file, so a save after that is told from what was read
      handler(this: HookContext, id: string): void {
        watches.get(this.environment)?.follow(id.replace(/[?#].*$/, ''));
      },
    },
    hotUpdate: {
      order: 'pre' as const,
      handler(this: HookContext, { type, file }: { readonly type: string; readonly file: string }): never[] | undefined {
        return type === 'update' && watches.get(this.environment)?.isNews(file) === false ? [] : undefined;
      },
    },
    closeBundle(this: HookContext): void {
      watches.get(this.environment)?.close();
    },
  };
}
